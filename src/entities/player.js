// The player: on-foot kinematic character controller, vehicle entry/exit and driving input, health/stamina,
// plus the third-person camera rig (orbit + collision + vehicle chase + aim).
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { Character, PLAYER_LOOKS } from './character.js';
import { clamp, clamp01, lerp, damp, dampAngle, angleDiff, wrapAngle } from '../core/util.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = { x: 0, y: 0, z: 0 };
const Q_CHASE = ((0xffff) << 16) | 3;   // what blocks the chase camera: ground and buildings (CG.GROUND | CG.STATIC), not other cars
export const WALK = 1.65, JOG = 3.5, SPRINT = 6.6, CROUCH = 1.4;
// On-foot feel. acc / dec: how fast speed is gained and lost (1/s; decRun while still above a jog, so a sprint takes a stride to pull up), lin: the steady rate that finishes the change (m/s2), air: steering in the air.
// jump: take-off speed, gUp / gDown: gravity going up and coming down, buffer / coyote: how early or late a jump press still counts (s), turn: how fast the body turns to the way it is going.
export const FOOT = { acc: 13, dec: 17, decRun: 10, lin: 9, air: 2.5, jump: 4.7, gUp: 14.5, gDown: 19, buffer: 0.14, coyote: 0.11, turn: 13 };

export class Player {
  constructor(game, sex = 'male') {
    this.game = game; this.sex = sex; this.kind = 'player'; this.look = sex === 'male' && game.params?.get('lead') === 'classic' ? PLAYER_LOOKS.classic : PLAYER_LOOKS[sex]; this.char = new Character(this.look); this.char.onStep = () => this.footstep(); game.scene.add(this.char.group);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.facing = 0; this.vy = 0; this.grounded = true; this.state = 'foot'; this.stateT = 0;
    this.health = 100; this.stamina = 100; this.staminaLock = 0; this.lastDamage = -99; this.damageFlash = 0; this.crouching = false; this.aiming = false; this.moveSpeed = 0; this.safe = new THREE.Vector3(); this.safeT = 0; this.invuln = 0;
    this.vehicle = null; this.lastVehicle = null; this.seat = 0; this.nearVehicle = null; this.nearT = 0; this.control = true; this.airT = 0;
    const W = game.physics.world; this.body = W.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.86, 0));
    this.collider = W.createCollider(RAPIER.ColliderDesc.capsule(0.56, 0.28).setCollisionGroups(GROUPS.player), this.body); game.physics.register(this.collider, this);
    const cc = this.cc = W.createCharacterController(0.025); cc.setUp({ x: 0, y: 1, z: 0 }); cc.enableAutostep(0.4, 0.12, true); cc.enableSnapToGround(0.3); cc.setMaxSlopeClimbAngle(0.9); cc.setMinSlopeSlideAngle(1.0); cc.setApplyImpulsesToDynamicBodies(false);
  }
  get x() { return this.pos.x; } get z() { return this.pos.z; }
  get inVehicle() { return this.state === 'driving'; }
  get heading() { return this.vehicle && this.state === 'driving' ? this.vehicle.heading : this.facing; }
  get speed() { return this.vehicle && this.state === 'driving' ? Math.abs(this.vehicle.speed) : this.moveSpeed; }

  // the lowest the ground can be here: 0, except inside the dig site
  get low() { return this.game.dig?.low(this.pos.x, this.pos.z) || 0; }
  teleport(x, z, facing = 0) { if (this.vehicle) this.leaveVehicleInstant(); this.pos.set(x, 0.02, z); this.vel.set(0, 0, 0); this.vy = 0; this.facing = facing; this.body.setTranslation({ x, y: 0.88, z }, true); this.safe.set(x, 0, z); this.char.group.position.copy(this.pos); this.char.group.rotation.set(0, facing, 0); this.state = 'foot'; }
  footstep() { if (this.state !== 'foot' || !this.grounded) return; const wet = this.game.env.wetness > 0.4; this.game.audio.playOneShot(wet ? 'footstep_wet' : this.onGrass ? 'footstep_grass' : 'footstep', { volume: this.crouching ? 0.25 : clamp(0.35 + this.moveSpeed * 0.08, 0.3, 0.9) }); }

  damage(amount, src) {
    if (this.state === 'dead' || this.invuln > 0 || this.game.cheats?.god) return; this.health = Math.max(0, this.health - amount); this.lastDamage = this.game.time; this.damageFlash = Math.min(1, this.damageFlash + amount / 25); this.char.flinch = 1;
    if (this.health <= 0) { this.state = 'dead'; this.stateT = 0; if (this.vehicle) { this.vehicle.in.drive = 0; this.vehicle.in.handbrake = true; } this.game.onPlayerDown?.(src); }
  }
  heal(n) { this.health = Math.min(100, this.health + n); }
  knockdown(vx, vz, dmg) { if (this.state !== 'foot' || this.invuln > 0) return; this.damage(dmg, 'vehicle'); if (this.state === 'dead') return; this.state = 'ko'; this.stateT = 0; this.vel.set(vx, 0, vz); this.vy = 3; this.grounded = false; this.game.audio.playOneShot('punch_hit', { volume: 0.9 }); }

  // ----- vehicles -----
  findVehicle() { const p = this.pos; let best = null, bd = 1e9; for (const v of this.game.vehicles.list) { if (v.sinking || v.dead || v.noEnter) continue; const dx = p.x - v.x, dz = p.z - v.z; if (dx * dx + dz * dz > 49) continue; const h = v.hitsPoint(p.x, p.z, 1.5); if (!h) continue; const d = Math.hypot(dx, dz) + (v.health > 0 ? 0 : 100);   /* a burnt-out wreck is only offered when nothing that runs is in reach */ if (d < bd && Math.abs(v.speed) < 4) { bd = d; best = v; } } return best; }
  enterVehicle(v, instant = false) {
    if (!v) return; this.vehicle = v; this.seat = 0; if (v.ai) this.game.traffic?.onJacked(v, this); else if (!v.stolen && v.owner !== 'player') { v.stolen = true; this.game.onCrime?.('theft', v.pos, 0.6); }
    if (v.parked) { v.parked.car = null; v.parked.empty = true; v.parked = null; } v.loose = true; v.owner = 'player';
    if (instant) { this.sitIn(v); return; } this.state = 'entering'; this.stateT = 0; v.doorWorld(0, _v); this.enterFrom = this.pos.clone(); this.doorPos = _v.clone(); this.game.audio.playOneShot('door_open', { position: _v, volume: 0.7 });
  }
  sitIn(v) {
    this.state = 'driving'; v.playerDriven = true; v.in.handbrake = false; v.body.wakeUp(); if (v.mode !== 'sim') v.setMode('sim'); const c = this.char; c.sit = 1; c.speed = 0; c.crouch = 0; c.air = 0; c.aim = 0;
    v.vis.body.add(c.group); v.seatLocal(0, _v); c.group.position.set(_v.x, _v.y - c.hipY, _v.z); c.group.rotation.set(0, 0, 0); c.update(0.016, true);
    if (v.health > 0) { v.engineOn = true; if (v.spec.electric) this.game.audio.playOneShot('ui_select', { volume: 0.35, pitch: v.fuel > 0 ? 1.3 : 0.6 }); else this.game.audio.playOneShot(v.fuel > 0 ? 'engine_start' : 'engine_stall', { volume: 0.7 }); } if (!v.engineSound) v.engineSound = this.game.audio.createEngine({ type: v.spec.engine }); else { v.engineSound.dispose(); v.engineSound = this.game.audio.createEngine({ type: v.spec.engine }); }
    this.lastVehicle = v; this.game.onEnterVehicle?.(v); this.game.audio.playOneShot('door_close', { volume: 0.6 });
  }
  exitVehicle() {
    const v = this.vehicle; if (!v) return; const P = this.game.physics;
    // pick a clear side: driver door, else passenger door, else roof
    let out = null; for (const i of [0, 1]) { v.doorWorld(i, _v); const h = P.castRay(v.x, v.y + 0.9, v.z, _v.x - v.x, 0, _v.z - v.z, 1, GROUPS.qSolid, v.body); if (!h && !this.game.world.isWater(_v.x, _v.z)) { out = _v.clone(); break; } }
    if (!out) out = new THREE.Vector3(v.x, v.y + v.spec.hgt + 0.1, v.z);
    this.detach(v); this.pos.copy(out); this.pos.y = Math.max(this.low + 0.02, out.y); this.facing = v.heading; this.body.setTranslation({ x: out.x, y: this.pos.y + 0.86, z: out.z }, true); this.vel.set(0, 0, 0); this.vy = 0; this.state = 'foot'; this.invuln = 0.6;
    this.game.audio.playOneShot('door_close', { position: out, volume: 0.7 }); this.game.onExitVehicle?.(v);
  }
  detach(v) { v.playerDriven = false; v.in.drive = 0; v.in.steer = 0; v.in.handbrake = true; v.engineOn = false; v.engineSound?.dispose(); v.engineSound = null; this.game.audio.setSkid(0); this.game.audio.setRoadNoise(0); const c = this.char; this.game.scene.add(c.group); c.sit = 0; c.group.rotation.set(0, v.heading, 0); this.vehicle = null; }
  leaveVehicleInstant() { const v = this.vehicle; if (!v) return; this.detach(v); this.state = 'foot'; }

  update(dt) {
    const g = this.game, I = g.input, c = this.char; this.stateT += dt; this.invuln = Math.max(0, this.invuln - dt); this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);
    const ctl = this.control && !g.inputBlocked;
    // regen
    if (this.state !== 'dead' && g.time - this.lastDamage > 7 && this.health < 50) this.health = Math.min(50, this.health + dt * 2.5);
    switch (this.state) {
      case 'foot': this.updateFoot(dt, ctl); break;
      case 'entering': {
        const v = this.vehicle, t = this.stateT; if (!v || v.disposed || v.sinking) { this.vehicle = null; this.state = 'foot'; break; }
        v.doorWorld(0, _v); if (t < 0.32) { this.pos.lerpVectors(this.enterFrom, _v, t / 0.32); this.facing = dampAngle(this.facing, Math.atan2(v.x - this.pos.x, v.z - this.pos.z), 14, dt); c.speed = 2; }
        else { c.speed = 0; c.sit = clamp01((t - 0.32) / 0.3); v.seatLocal(0, _v2).applyQuaternion(v.vis.group.quaternion).add(v.vis.group.position); this.pos.lerpVectors(_v, _v2, clamp01((t - 0.32) / 0.33)); this.pos.y = lerp(_v.y, _v2.y - c.hipY, c.sit); this.facing = dampAngle(this.facing, v.heading, 12, dt); }
        c.group.position.copy(this.pos); c.group.rotation.y = this.facing; if (t >= 0.66) this.sitIn(v); break; }
      case 'driving': this.updateDriving(dt, ctl); break;
      case 'ko': {
        this.vy -= 12 * dt; this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y = Math.max(this.low + 0.02, this.pos.y + this.vy * dt); this.vel.multiplyScalar(1 - Math.min(1, dt * 2.5)); const t = this.stateT; const down = t < 1.5 ? clamp01(t / 0.25) : clamp01(1 - (t - 1.5) / 0.5);
        c.group.position.copy(this.pos); c.group.position.y += down * 0.18; c.group.rotation.set(-down * 1.45, this.facing, 0, 'YXZ'); c.speed = 0; c.air = 0; this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.86, z: this.pos.z });
        if (t > 2) { this.state = 'foot'; c.group.rotation.set(0, this.facing, 0); this.invuln = 0.8; } break; }
      case 'dead': { const down = clamp01(this.stateT / 0.5); if (!this.vehicle) { c.group.position.copy(this.pos); c.group.position.y = this.pos.y + down * 0.18; c.group.rotation.set(-down * 1.45, this.facing, 0, 'YXZ'); } c.speed = 0; break; }
    }
    c.update(dt);
    if (this.vehicle && this.state === 'driving') { this.pos.set(this.vehicle.x, this.vehicle.y, this.vehicle.z); this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 30, z: this.pos.z }); }
  }

  updateFoot(dt, ctl) {
    const g = this.game, I = g.input, c = this.char, cam = g.cam; const combat = g.combat;
    let mx = 0, mz = 0; if (ctl) { mx = I.axis('KeyA', 'KeyD'); mz = I.axis('KeyS', 'KeyW'); }
    const yaw = cam.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx; let dx = fx * mz + rx * mx, dz = fz * mz + rz * mx; const len = Math.hypot(dx, dz); const moving = len > 0.01; if (moving) { dx /= len; dz /= len; }
    const carrying = !!g.kidA?.carrying;   // with KidA in your arms: no sprinting, crouching or aiming
    if (ctl && I.pressed('KeyC') && !carrying) this.crouching = !this.crouching;
    this.aiming = ctl && !carrying && I.mouseDown(2) && !!combat?.canAim();
    const wantSprint = ctl && !carrying && I.down('ShiftLeft') && moving && !this.aiming && this.stamina > 0 && this.staminaLock <= 0 && mz >= 0;
    if (wantSprint) { this.crouching = false; this.stamina -= dt * 13; if (this.stamina <= 0) { this.stamina = 0; this.staminaLock = 2.5; } } else { this.staminaLock -= dt; this.stamina = Math.min(100, this.stamina + dt * (moving ? 7 : 13)); }
    const top = !moving ? 0 : this.crouching ? CROUCH : this.aiming ? WALK * 1.15 : wantSprint ? SPRINT : (ctl && (I.down('ControlLeft') || I.down('AltLeft'))) ? WALK : JOG;
    // Speed changes quickly at first and finishes at a steady rate, so the player is at pace in about a fifth of a second and
    // stops dead instead of gliding the last few centimetres. In the air there is only a little steering.
    { const ex = dx * top - this.vel.x, ez = dz * top - this.vel.z, el = Math.hypot(ex, ez); if (el > 1e-4) { const k = this.grounded ? (moving ? FOOT.acc : el > 4.5 ? FOOT.decRun : FOOT.dec) : FOOT.air, st = Math.min(el, Math.max(el * (1 - Math.exp(-k * dt)), (this.grounded ? FOOT.lin : 1.5) * dt)) / el; this.vel.x += ex * st; this.vel.z += ez * st; } }
    // jump + gravity. A press just before landing still jumps, and so does one just after walking off an edge.
    this.jumpBuf = ctl && I.pressed('Space') ? FOOT.buffer : Math.max(0, (this.jumpBuf || 0) - dt);
    if (this.grounded) { this.vy = -1; this.airT = 0; this.jumped = false; } else { this.vy -= (this.vy > 0 ? FOOT.gUp : FOOT.gDown) * dt; this.airT += dt; }
    if (this.jumpBuf > 0 && (this.grounded || (this.airT < FOOT.coyote && !this.jumped)) && this.stamina > 6 && !this.crouching) { this.vy = FOOT.jump; this.grounded = false; this.jumped = true; this.jumpBuf = 0; this.stamina -= 7; g.audio.playOneShot('jump', { volume: 0.5 }); }
    _m.x = this.vel.x * dt; _m.y = this.vy * dt; _m.z = this.vel.z * dt; this.cc.computeColliderMovement(this.collider, _m, undefined, GROUPS.qPlayer); const mv = this.cc.computedMovement(); const wasAir = !this.grounded; this.grounded = this.cc.computedGrounded() && this.vy <= 0.01;
    if (wasAir && this.grounded && this.airT > 0.25) g.audio.playOneShot('land', { volume: 0.5 });
    this.pos.x += mv.x; this.pos.y = Math.max(this.low, this.pos.y + mv.y); this.pos.z += mv.z; if (this.pos.y < this.low + 0.03 && this.vy < 0) this.grounded = true;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.86, z: this.pos.z }); this.moveSpeed = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);
    // facing
    const attackFacing = combat?.facingLock > 0; if (this.aiming || attackFacing) this.facing = dampAngle(this.facing, yaw, 22, dt); else if (moving) this.facing = dampAngle(this.facing, Math.atan2(dx, dz), FOOT.turn, dt);
    // animation
    c.speed = damp(c.speed, this.moveSpeed, 18, dt); c.crouch = damp(c.crouch, this.crouching ? 1 : 0, 10, dt); c.air = damp(c.air, this.grounded ? 0 : 1, 12, dt); c.sit = 0;
    c.group.position.copy(this.pos); c.group.rotation.set(0, this.facing, 0);
    // surroundings
    this.nearT -= dt; if (this.nearT <= 0) { this.nearT = 0.15; this.nearVehicle = this.findVehicle(); this.onGrass = !g.world.graph.onRoad(this.pos.x, this.pos.z, 5); }
    this.safeT -= dt; if (this.safeT <= 0) { this.safeT = 0.5; if (g.world.isWater(this.pos.x, this.pos.z)) { this.fellInWater(); return; } if (this.grounded) this.safe.copy(this.pos); }
    if (ctl && I.pressed('KeyF') && this.nearVehicle) { if (this.nearVehicle.health > 0) this.enterVehicle(this.nearVehicle); else g.ui.toast('That one is burnt out', 'info'); }
  }
  fellInWater() { const g = this.game; g.audio.playOneShot('splash', { volume: 0.9 }); g.onPlayerSwim?.(); }

  updateDriving(dt, ctl) {
    const g = this.game, I = g.input, v = this.vehicle; if (!v || v.disposed) { this.vehicle = null; this.state = 'foot'; g.scene.add(this.char.group); this.char.sit = 0; return; }
    if (v.sinking) { if (v.sinking > 1.2) { const s = this.safe.clone(); this.detach(v); this.state = 'foot'; this.pos.copy(s); g.onPlayerSwim?.(true); } return; }
    const st = ctl ? I.axis('KeyD', 'KeyA') : 0, dr = ctl ? I.axis('KeyS', 'KeyW') : 0; v.in.drive = dr; v.in.steer = st; v.in.handbrake = ctl ? I.down('Space') : true; v.in.brake = 0;
    if (ctl && I.pressed('KeyH')) v.lightsOn = !v.lightsOn; if (ctl && I.pressed('KeyQ')) { v.hornAt(); g.onHorn?.(v); }
    this.char.steer = damp(this.char.steer, v.steer / 0.5, 10, dt);
    // audio
    const a = g.audio, wet = g.env.wetness; v.engineSound?.update({ rpm: v.running ? v.rpm : 0, throttle: v.running ? v.throttle || 0 : 0, shift: v.shiftT > 0 ? 1 : 0 }); a.setSkid(v.skid > 0.3 ? v.skid : 0, wet); a.setRoadNoise(Math.abs(v.speed), wet);
    if (v.grounded && Math.abs(v.speed) > 1) this.safeCheck(dt, v);
    if (ctl && I.pressed('KeyF')) { if (Math.abs(v.speed) < 7) this.exitVehicle(); else g.ui.toast('Slow down before you get out', 'info'); }
  }
  safeCheck(dt, v) { this.safeT -= dt; if (this.safeT <= 0) { this.safeT = 0.6; if (v.onRoad && !this.game.world.isWater(v.x, v.z)) this.safe.set(v.x, 0, v.z); } }
  dispose() { const W = this.game.physics.world; this.game.physics.unregister(this.collider); W.removeCharacterController(this.cc); W.removeRigidBody(this.body); this.char.group.parent?.remove(this.char.group); this.char.dispose(); }
}

// Third-person camera rig.
export class CameraRig {
  constructor(game) { this.game = game; this.cam = game.camera; this.yaw = 0; this.pitch = -0.15; this.dist = 3.6; this.target = new THREE.Vector3(); this.idle = 9; this.shake = 0; this.fov = game.settings.fov; this.aimBlend = 0; this.behind = 0; this.vehBlend = 0; this.rigV = null; this.ox = 0; this.oz = 0; this.ovx = 0; this.ovz = 0; this.pvx = 0; this.pvz = 0; this.camY = 0; this.lead = 0; this.punch = 0; }
  snap(yaw) { this.yaw = yaw; this.pitch = -0.12; this.dist = 3.6; }
  addShake(a) { this.shake = Math.min(1, this.shake + a); }
  update(dt) {
    const g = this.game, I = g.input, p = g.player, s = g.settings; if (!p) return;
    if (this.cine) { const c = this.cine, k = this.cineOn ? 1 - Math.exp(-5 * dt) : 1; this.cineOn = true; this.cam.position.lerp(c.pos, k); (this.cineLook || (this.cineLook = new THREE.Vector3())).lerp(c.look, k); this.cam.lookAt(this.cineLook); if (Math.abs(this.fov - 42) > 0.05) { this.fov = damp(this.fov, 42, 6, dt); this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); } this.cam.getWorldDirection(_v); this.lookX = _v.x; this.lookY = _v.y; this.lookZ = _v.z; return; } this.cineOn = false;
    const sens = 0.0022 * s.mouseSensitivity * (p.aiming ? 0.6 : 1); const look = !g.inputBlocked && (I.locked || I.touch);
    if (look && (I.dx || I.dy)) { this.yaw = wrapAngle(this.yaw - I.dx * sens); this.pitch = clamp(this.pitch + I.dy * sens * (s.invertY ? 1 : -1), -1.25, 1.2); this.idle = 0; } else this.idle += dt;
    const v = p.vehicle && (p.state === 'driving') ? p.vehicle : null; this.vehBlend = damp(this.vehBlend, v ? 1 : 0, 6, dt); this.aimBlend = damp(this.aimBlend, p.aiming && !v ? 1 : 0, 14, dt);
    let want, tx, ty, tz, shoulder;
    if (v) {
      const sp = Math.abs(v.speed); const lookBack = look && I.down('KeyC'); const rev = v.reversing && v.speed < -1.5; this.behind = damp(this.behind, rev ? 1 : 0, 3, dt);
      if (lookBack) { this.yaw = wrapAngle(v.heading + Math.PI); this.pitch = -0.16; this.idle = 0; }
      else if (this.idle > 0.9 && sp > 1.5) {
        // Follows the car a touch late and looks a little way into the bend; in a slide it leans towards where the car is going.
        const yr = v.body.angvel().y, lvc = v.body.linvel(), fwd = this.behind < 0.5 && v.speed > 4, hx = Math.sin(v.heading), hz = Math.cos(v.heading);
        const drift = fwd ? clamp(Math.atan2(lvc.x * hz - lvc.z * hx, Math.max(3, lvc.x * hx + lvc.z * hz)), -0.5, 0.5) : 0;
        this.lead = damp(this.lead, fwd ? clamp(yr * 0.42, -0.3, 0.3) * clamp(sp / 9, 0, 1) + drift * 0.45 : 0, 4.5, dt);
        const targetYaw = v.heading + (this.behind > 0.5 ? Math.PI : 0) + this.lead; this.yaw = dampAngle(this.yaw, targetYaw, 3.4 + Math.min(3.2, sp * 0.09), dt); this.pitch = damp(this.pitch, -0.17 + 0.045 * clamp01((sp - 15) / 35), 2.5, dt); }   // at speed it flattens a little, so more of the road ahead is in view
      // The camera hangs off the car on a spring: it drops back under power, closes up under braking, swings wide in a bend
      // and does not snap up and down with every kerb.
      { const lvc = v.body.linvel(); if (this.rigV !== v) { this.rigV = v; this.ox = this.oz = this.ovx = this.ovz = 0; this.pvx = lvc.x; this.pvz = lvc.z; this.camY = v.y; this.lead = 0; }
        const idt = dt > 1e-4 ? 1 / dt : 0, ax = clamp((lvc.x - this.pvx) * idt, -13, 13), az = clamp((lvc.z - this.pvz) * idt, -13, 13); this.pvx = lvc.x; this.pvz = lvc.z; const n = Math.min(5, Math.ceil(dt * 60)), h = dt / n;
        for (let i = 0; i < n; i++) { this.ovx += (-17 * this.ox - 7.2 * this.ovx - ax) * h; this.ox += this.ovx * h; this.ovz += (-17 * this.oz - 7.2 * this.ovz - az) * h; this.oz += this.ovz * h; }
        const ol = Math.hypot(this.ox, this.oz); if (ol > 0.95) { this.ox *= 0.95 / ol; this.oz *= 0.95 / ol; } this.camY = Math.abs(v.y - this.camY) > 1.5 ? v.y : damp(this.camY, v.y, 7, dt);
        this.punch = damp(this.punch, clamp((v.aLong || 0) * 0.35, -1, 2.2), 3, dt); }
      want = v.spec.len * 1.05 + 2.4 + Math.min(2.2, sp * 0.035); tx = v.x + this.ox; ty = this.camY + v.spec.hgt * 0.72 + 0.45; tz = v.z + this.oz; shoulder = 0;
    } else { const k = p.char.k, py = p.pos.y; this.footY = this.rigV || this.footY === undefined || Math.abs(py - this.footY) > 1.2 ? py : damp(this.footY, py, p.grounded ? 14 : 30, dt); this.rigV = null;   // a kerb or a step is taken by the eye over a few frames, not in one
      want = lerp(g.interiors?.in || g.homes?.cur ? 2.3 : 3.5, 1.75, this.aimBlend); tx = p.pos.x; ty = this.footY + (1.56 - p.char.crouch * 0.42) * k; tz = p.pos.z; shoulder = lerp(0.42, 0.62, this.aimBlend); }
    const cp = Math.cos(this.pitch), lx = Math.sin(this.yaw) * cp, ly = Math.sin(this.pitch), lz = Math.cos(this.yaw) * cp; const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
    // shoulder offset (checked against walls)
    if (shoulder) { const free = g.physics.sweepSphere(tx, ty, tz, rx, 0, rz, shoulder + 0.15, GROUPS.qCamera); const so = Math.max(0, Math.min(shoulder, free - 0.12)); tx += rx * so; tz += rz * so; }
    this.target.set(tx, ty, tz);
    const free = g.physics.sweepSphere(tx, ty, tz, -lx, -ly, -lz, want + 0.2, v ? Q_CHASE : GROUPS.qCamera, v ? v.body : null); const d = Math.max(0.35, Math.min(want, free - 0.08));
    // Something in the way pulls the camera in at once on foot or when parked; on the move it closes up over a few frames, so a
    // lamp post or a gate pier flicking past behind the car does not make the view jump.
    this.dist = d < this.dist ? (v && Math.abs(v.speed) > 6 ? damp(this.dist, d, 16, dt) : d) : damp(this.dist, d, 6, dt);
    { const hide = !v && this.dist < (this.hidP ? 0.85 : 0.7) && p.state === 'foot'; if (hide !== !!this.hidP) { this.hidP = hide; p.char.group.visible = !hide; } }   // backed against a wall, the camera is inside the player's head: show the room, not the head
    let cx = tx - lx * this.dist, cy = ty - ly * this.dist, cz = tz - lz * this.dist; { const lo = (g.dig?.low(cx, cz) || 0) + 0.25; if (cy < lo) cy = lo; }
    if (this.shake > 0.001) { const a = this.shake * this.shake * 0.25, t = g.time * 37; cx += Math.sin(t) * a; cy += Math.sin(t * 1.3 + 1) * a; cz += Math.cos(t * 0.9) * a; this.shake = Math.max(0, this.shake - dt * 2.2); }
    this.cam.position.set(cx, cy, cz); _v.set(cx + lx * 20, cy + ly * 20, cz + lz * 20); this.cam.lookAt(_v);
    const sp = v ? Math.abs(v.speed) : 0; const fov = s.fov + (Math.min(14, sp * 0.26) + (v ? this.punch : 0)) * this.vehBlend - 14 * this.aimBlend + (v ? 0 : 4 * clamp01((p.moveSpeed - 4.2) / 2)); if (Math.abs(fov - this.fov) > 0.05) { this.fov = damp(this.fov, fov, v ? 3.5 : 6, dt); this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
    this.lookX = lx; this.lookY = ly; this.lookZ = lz;
  }
}
