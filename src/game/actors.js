// Scripted characters: mission cast, hired muscle and Meath Patrol officers on foot. They share the Character
// model with the player and pedestrians but are driven by simple orders (idle, go to, follow, attack, flee, ride).
import * as THREE from 'three';
import { Character, randomLook } from '../entities/character.js';
import { GROUPS } from '../physics/physics.js';
import { clamp, clamp01, damp, dampAngle, angleDiff, mulberry32 } from '../core/util.js';
import { WEAPONS, weaponMesh } from './weapons.js';

const _v = new THREE.Vector3(); let aid = 1;
const DIRS = [0, 0.75, -0.75, 1.5, -1.5];

export class Actor {
  constructor(mgr, o) {
    this.mgr = mgr; this.game = mgr.game; this.kind = 'actor'; this.id = aid++; this.name = o.name || ''; this.team = o.team || 'neutral'; this.role = o.role || 'shopper';
    const look = o.look || randomLook(mgr.rng, this.role); this.char = new Character(look); this.game.scene.add(this.char.group); this.height = look.height;
    this.x = o.x; this.z = o.z; this.y = 0.02; this.heading = o.heading || 0; this.vx = 0; this.vz = 0; this.health = o.health ?? 100; this.invulnerable = !!o.invulnerable; this.keep = !!o.keep;
    this.weapon = WEAPONS.fists; this.held = null; if (o.weapon) this.arm(o.weapon); this.skill = o.skill ?? 0.5; this.walk = o.walk ?? 1.5; this.run = o.run ?? 4.7;
    this.order = { type: 'idle' }; this.state = 'up'; this.fall = 0; this.t = 0; this.cool = 0.4 + Math.random(); this.hitT = -1; this.aimT = 0; this.losT = 0; this.los = false; this.vehicle = null; this.seat = 0; this.side = 1; this.sideT = 0; this.stuckT = 0; this.talkT = 0; this.removed = false; this.onDown = o.onDown || null; this.onHit = o.onHit || null; this.speed = 0; this.hands = 0;
    this.place();
  }
  get down() { return this.state === 'down'; }
  get alive() { return this.health > 0 && !this.removed; }
  get pos() { return _v.set(this.x, this.y, this.z); }
  arm(id) { if (this.held) { this.held.parent?.remove(this.held); this.held = null; } this.weapon = WEAPONS[id] || WEAPONS.fists; if (id && id !== 'fists') { this.held = weaponMesh(id); this.char.handR.add(this.held); } }
  // ----- orders -----
  idle(face) { this.order = { type: 'idle', face: face || null }; return this; }
  goTo(x, z, run = false, onArrive = null, stop = 0.5) { this.order = { type: 'goto', x, z, run, onArrive, stop }; return this; }
  follow(target, dist = 2.2) { this.order = { type: 'follow', target, dist }; return this; }
  attack(target) { this.order = { type: 'attack', target }; return this; }
  flee(from) { this.order = { type: 'flee', from }; return this; }
  enter(v, seat = 1) { this.vehicle = v; this.seat = seat; const c = this.char; v.vis.body.add(c.group); v.seatLocal(seat, _v); c.group.position.set(_v.x, _v.y - c.hipY, _v.z); c.group.rotation.set(0, 0, 0); c.sit = 1; c.speed = 0; c.aim = 0; this.speed = 0; (v.riders || (v.riders = [])).push(this); }
  exit() { const v = this.vehicle; if (!v) return; v.doorWorld(this.seat, _v); if (v.riders) v.riders = v.riders.filter(a => a !== this); this.vehicle = null; this.x = _v.x; this.z = _v.z; this.heading = v.heading; this.game.scene.add(this.char.group); this.char.sit = 0; this.place(); }
  say(sec = 2.5) { this.talkT = sec; }
  place() { const g = this.char.group; g.position.set(this.x, this.y + this.fall * 0.18, this.z); g.rotation.set(-this.fall * 1.45, this.heading, 0, 'YXZ'); }

  damage(amount, dx = 0, dz = 0, source = null) {
    if (this.invulnerable || this.removed || this.health <= 0) return; this.health = Math.max(0, this.health - amount); this.char.flinch = 1; this.onHit?.(this, source, amount);
    const l = Math.hypot(dx, dz) || 1; if (this.vehicle) { if (this.health <= 0) this.health = 1; return; }
    if (this.health <= 0 || amount >= 34) { this.state = 'down'; this.t = 0; this.vx = dx / l * 2.4; this.vz = dz / l * 2.4; this.char.aim = 0; this.game.audio.playOneShot('npc_gasp', { position: this.pos, volume: 0.8 }); if (this.health <= 0) { this.onDown?.(this, source); this.game.onActorDown?.(this, source); } }
    else { this.vx += dx / l * 1.6; this.vz += dz / l * 1.6; this.char.play('hit', 0.3); this.cool = Math.max(this.cool, 0.6); this.hitT = -1; }
  }
  targetPos(t, out) { if (t.vehicle && (t.state === 'driving' || t.kind === 'actor')) { out.x = t.vehicle.x; out.z = t.vehicle.z; out.v = t.vehicle; } else { out.x = t.x; out.z = t.z; out.v = null; } return out; }
  // steer towards a point, feeling round obstacles
  move(tx, tz, speed, dt) {
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz); if (d < 0.05) { this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt); return d; }
    const P = this.game.physics; let ang = Math.atan2(dx, dz), ok = false; this.sideT -= dt;
    for (const off of DIRS) { const a = ang + off * this.side; const hit = P.castRay(this.x, 0.75, this.z, Math.sin(a), 0, Math.cos(a), Math.min(1.25, d), GROUPS.qSolid); if (!hit) { ang = a; ok = true; if (off !== 0 && this.sideT <= 0) this.sideT = 1.2; break; } }
    if (!ok) { if (this.sideT <= 0) { this.side = -this.side; this.sideT = 1.5; } speed = 0; }
    this.vx = damp(this.vx, Math.sin(ang) * speed, 9, dt); this.vz = damp(this.vz, Math.cos(ang) * speed, 9, dt); if (speed > 0.2) this.heading = dampAngle(this.heading, ang, 9, dt); return d;
  }
  face(x, z, dt) { this.heading = dampAngle(this.heading, Math.atan2(x - this.x, z - this.z), 8, dt); }
  halt(dt) { this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt); }

  update(dt) {
    const g = this.game, c = this.char, p = g.player; this.t += dt; this.cool -= dt;
    if (this.vehicle) { if (this.vehicle.disposed) { this.vehicle = null; g.scene.add(c.group); c.sit = 0; this.place(); } else { this.x = this.vehicle.x; this.z = this.vehicle.z; c.sit = 1; c.speed = 0; c.talk = this.talkT > 0 ? 1 : 0; this.talkT -= dt; c.update(dt); } return; }
    if (this.state === 'down') {
      this.fall = Math.min(1, this.fall + dt * 3.2); this.x += this.vx * dt; this.z += this.vz * dt; this.vx *= 1 - Math.min(1, dt * 3); this.vz *= 1 - Math.min(1, dt * 3); c.speed = 0; c.aim = 0;
      if (this.health > 0 && this.t > 1.7) { this.state = 'getup'; this.t = 0; } this.place(); c.update(dt); return;
    }
    if (this.state === 'getup') { this.fall = Math.max(0, this.fall - dt * 2.2); if (this.fall <= 0) this.state = 'up'; this.place(); c.update(dt); return; }
    const o = this.order; let aim = 0;
    switch (o.type) {
      case 'goto': { const d = this.move(o.x, o.z, o.run ? this.run : this.walk, dt); if (d < (o.stop || 0.5)) { const cb = o.onArrive; this.order = { type: 'idle' }; cb?.(this); } break; }
      case 'follow': { const T = this.targetPos(o.target, TP); const d = Math.hypot(T.x - this.x, T.z - this.z); if (d > o.dist) this.move(T.x, T.z, d > o.dist + 3.5 ? this.run : this.walk * 1.15, dt); else { this.halt(dt); this.face(T.x, T.z, dt); }
        if (d > 45 && !this.mgr.inView(this.x, this.z)) { const a = p.heading + Math.PI + (Math.random() - 0.5); this.x = T.x + Math.sin(a) * 7; this.z = T.z + Math.cos(a) * 7; } break; }
      case 'flee': { const f = o.from; const dx = this.x - f.x, dz = this.z - f.z, d = Math.hypot(dx, dz) || 1; if (d < 60) this.move(this.x + dx / d * 8, this.z + dz / d * 8, this.run, dt); else this.halt(dt); c.handsUp = 0; break; }
      case 'attack': aim = this.fight(o, dt); break;
      default: this.halt(dt); if (o.face) { const T = this.targetPos(o.face, TP); if (Math.hypot(T.x - this.x, T.z - this.z) < 12) this.face(T.x, T.z, dt); }
    }
    // resolve a swing in progress
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.land(); }
    // physics-lite: knocked by vehicles, pushed apart from the player
    this.x += this.vx * dt; this.z += this.vz * dt; this.speed = Math.hypot(this.vx, this.vz);
    if (p && p.state === 'foot') { const dx = this.x - p.x, dz = this.z - p.z, d = Math.hypot(dx, dz); if (d < 0.62 && d > 0.001) { this.x += dx / d * (0.62 - d) * 0.5; this.z += dz / d * (0.62 - d) * 0.5; } }
    if ((this.id + g.frame) % 3 === 0) for (const v of g.vehicles.list) { const sp = Math.abs(v.speed); if (sp < 2.4 || (v.x - this.x) ** 2 + (v.z - this.z) ** 2 > 36 || !v.hitsPoint(this.x, this.z, 0.3)) continue; const fx = Math.sin(v.heading) * Math.sign(v.speed), fz = Math.cos(v.heading) * Math.sign(v.speed); const dmg = (sp - 1.5) * 7.5; if (v.playerDriven && this.team !== 'enemy') g.onCrime?.(this.team === 'police' ? 'hitOfficer' : 'hitPed', { x: this.x, y: 1, z: this.z }, clamp(dmg / 80, 0.3, 1)); this.damage(Math.max(dmg, 46), fx, fz, v); this.vx = fx * sp * 0.6; this.vz = fz * sp * 0.6; g.audio.playOneShot('punch_hit', { position: this.pos, volume: 0.9 }); break; }
    c.speed = damp(c.speed, this.speed, 12, dt); c.aim = damp(c.aim, aim, 10, dt); c.twoHand = this.weapon.twoHand ? 1 : 0; c.handsUp = damp(c.handsUp, this.hands, 8, dt); this.talkT -= dt; c.talk = this.talkT > 0 ? 1 : 0; this.place(); c.update(dt);
  }
  fight(o, dt) {
    const g = this.game, W = this.weapon, t = o.target; if (!t || t.removed || t.state === 'dead' || (t.kind === 'actor' && t.health <= 0)) { this.halt(dt); return 0; }
    const T = this.targetPos(t, TP), dx = T.x - this.x, dz = T.z - this.z, d = Math.hypot(dx, dz);
    if (W.melee) {
      let tx = T.x, tz = T.z, reach = W.reach; if (T.v) { T.v.doorWorld(0, _v); tx = _v.x; tz = _v.z; reach = 1.3; if (Math.abs(T.v.speed) > 6) { this.halt(dt); this.face(T.x, T.z, dt); return 0; } }
      const dd = Math.hypot(tx - this.x, tz - this.z); if (dd > reach * 0.82) this.move(tx, tz, this.run, dt); else { this.halt(dt); this.face(T.x, T.z, dt); const turn = t.kind !== 'player' || this.mgr.swingT <= 0; if (this.cool <= 0 && this.hitT <= 0 && turn) { if (t.kind === 'player') this.mgr.swingT = 1.0; const a = W.anims[Math.floor(Math.random() * W.anims.length)]; this.char.play(a, W.animT); this.hitT = W.animT * 0.45; this.cool = W.rate * 1.5 + 0.55 + Math.random() * (1.6 - this.skill); g.audio.playOneShot('punch_swing', { position: this.pos, volume: 0.5 }); } }
      return 0;
    }
    // firearm: close to a sensible range, hold a line of sight, then fire in a measured rhythm
    this.losT -= dt; if (this.losT <= 0) { this.losT = 0.3; this.los = d < W.range * 0.7 && !g.physics.castRay(this.x, 1.4, this.z, dx / d, 0, dz / d, d - 0.5, GROUPS.qSight); }
    if (!this.los || d > 24) { this.move(T.x, T.z, this.run, dt); this.aimT = 0; return 0; }
    if (d < 5 && !T.v) this.move(this.x - dx, this.z - dz, this.walk, dt); else this.halt(dt); this.face(T.x, T.z, dt); this.aimT += dt;
    if (this.aimT > 0.9 && this.cool <= 0) { this.cool = Math.max(W.rate * 2.2, 0.55) + Math.random() * 0.9; this.shoot(t, T, d); }
    return 1;
  }
  land() {
    const g = this.game, W = this.weapon, o = this.order; if (o.type !== 'attack' || !o.target) return; const t = o.target, T = this.targetPos(t, TP);
    if (T.v) { T.v.doorWorld(0, _v); if (Math.hypot(_v.x - this.x, _v.z - this.z) < 1.8) { T.v.damage(W.dmg * 0.0009); g.audio.playOneShot('crash_small', { position: this.pos, volume: 0.5 }); } return; }
    const dx = T.x - this.x, dz = T.z - this.z, d = Math.hypot(dx, dz); if (d > W.reach + 0.3) return; if (Math.abs(angleDiff(this.heading, Math.atan2(dx, dz))) > 1.1) return;
    g.audio.playOneShot('punch_hit', { position: this.pos, volume: 0.85 }); if (t.kind === 'player') { t.damage(W.dmg * (0.35 + this.skill * 0.3), 'melee'); g.cam.addShake(0.35); } else t.damage?.(W.dmg, dx, dz, this);
  }
  shoot(t, T, d) {
    const g = this.game, W = this.weapon; this.char.bonePos('handR', _v); const mx = _v.x, my = _v.y, mz = _v.z; g.audio.playOneShot(W.sound, { position: _v, volume: 0.9 }); g.peds?.alarm(this.x, this.z, 40, 'gunshot');
    const ts = t.speed || 0; const chance = clamp(0.3 + this.skill * 0.45 - d * 0.018 - ts * 0.035 - (T.v ? 0.12 : 0), 0.05, 0.8); const hit = Math.random() < chance; const ty = T.v ? 0.9 : 1.2; const off = hit ? 0.1 : 0.9 + Math.random();
    const ex = T.x + (Math.random() - 0.5) * off * 2, ey = ty + (Math.random() - 0.5) * off, ez = T.z + (Math.random() - 0.5) * off * 2; g.combat?.tracers.fire(mx, my, mz, ex, ey, ez);
    if (!hit) return; if (T.v) { T.v.damage(0.012 * W.dmg / 30); g.fx.sparks.emit(ex, ey, ez, 0, 1.5, 0, 0.25, 0.1, 0, 1, 0.8, 0.4, 1, 6, 1); if (t.kind === 'player' && Math.random() < 0.25) t.damage(W.dmg * 0.15, 'gun'); }
    else if (t.kind === 'player') { t.damage(W.dmg * 0.3, 'gun'); g.cam.addShake(0.3); } else t.damage?.(W.dmg, T.x - this.x, T.z - this.z, this);
  }
}
const TP = { x: 0, z: 0, v: null };

export class Actors {
  constructor(game) { this.game = game; this.list = []; this.rng = mulberry32(977); this.swingT = 0; }
  spawn(o) { const a = new Actor(this, o); this.list.push(a); return a; }
  remove(a) { if (!a || a.removed) return; a.removed = true; if (a.vehicle?.riders) a.vehicle.riders = a.vehicle.riders.filter(x => x !== a); a.char.group.parent?.remove(a.char.group); a.char.dispose(); const i = this.list.indexOf(a); if (i >= 0) this.list.splice(i, 1); }
  clear() { for (const a of this.list.slice()) this.remove(a); }
  inView(x, z) { const c = this.game.camera; _v.set(x, 1, z).project(c); return _v.z < 1 && Math.abs(_v.x) < 1.05 && Math.abs(_v.y) < 1.1; }
  near(x, z, r, out = []) { out.length = 0; for (const a of this.list) if (!a.vehicle && (a.x - x) ** 2 + (a.z - z) ** 2 <= r * r) out.push(a); return out; }
  // ray against upright capsules; returns { actor, t, x, y, z, part }
  raycast(ox, oy, oz, dx, dy, dz, maxT = 200) {
    let best = null, bt = maxT; const a2 = dx * dx + dz * dz; if (a2 < 1e-6) return null;
    for (const a of this.list) { if (a.vehicle || a.down) continue; const cx = a.x - ox, cz = a.z - oz; const b = (cx * dx + cz * dz) / a2; if (b < 0 || b > bt + 1) continue; const px = cx - dx * b, pz = cz - dz * b, r = 0.3; const q = px * px + pz * pz; if (q > r * r) continue; const t = b - Math.sqrt((r * r - q) / a2); if (t < 0 || t >= bt) continue; const y = oy + dy * t - a.y; if (y < 0 || y > a.height + 0.05) continue; bt = t; best = { actor: a, t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, part: y > a.height * 0.86 ? 'head' : 'body' }; }
    return best;
  }
  update(dt) { this.swingT -= dt; for (let i = this.list.length - 1; i >= 0; i--) { const a = this.list[i]; if (!a || a.removed) continue; a.update(dt); if (a.removed) continue; // a hit can end a mission and remove its cast mid-loop
      if (a.health <= 0 && !a.keep && a.t > 45 && !this.inView(a.x, a.z)) this.remove(a); } }
}
