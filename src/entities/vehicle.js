// Vehicles: raycast-suspension physics on a Rapier rigid body, visuals, damage, lights, and the vehicle manager
// (spawning, pooling, parked cars). AI traffic runs vehicles in cheap kinematic "rail" mode and hands them to the
// full simulation the moment something hits them.
import { plateFor, setPlate } from './plates.js';
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { VEHICLES, createVehicleVisual, setVehicleLod, paintMaterial, PAINTS } from './vehiclemodels.js';
import { clamp, clamp01, lerp, damp, pick, mulberry32, hash2 } from '../core/util.js';

const F = { x: 0, y: 0, z: 1 }, U = { x: 0, y: 1, z: 0 }, Lf = { x: 1, y: 0, z: 0 };
const _imp = { x: 0, y: 0, z: 0 }, _tq = { x: 0, y: 0, z: 0 }, _p = { x: 0, y: 0, z: 0 }, _rot = { x: 0, y: 0, z: 0, w: 1 };
const _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function qrot(q, x, y, z, o) {
  const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
  o.x = ix * q.w - iw * q.x - iy * q.z + iz * q.y; o.y = iy * q.w - iw * q.y - iz * q.x + ix * q.z; o.z = iz * q.w - iw * q.z - ix * q.y + iy * q.x; return o;
}
const G = 9.81;
// Keyboard steering and yaw steadying, shared by every car (the per-car numbers are in VEHICLES).
//  vOn: speed (m/s) at which the lock goes on at half its standing rate.  ret: how much quicker it comes off than it goes on.  vCtr: the same for opposite lock.
//  slipLo / slipHi: lock on offer beyond what the grip-limited turn needs, in peak slip angles, in town and at speed.
//  yaw: how hard rotation beyond what the tyres can turn into cornering is damped (1/s per unit of `esc`).  yawIn: share of that left while the key is held into the turn.
export const SK = { vOn: 28, ret: 1.35, retMin: 4.5, vCtr: 60, slipLo: 0.6, slipHi: 0.2, yaw: 4, yawIn: 0.35, yawV0: 8, yawV1: 22, yawInV0: 20, yawInV1: 36 };
export const SPAWN_WEIGHTS = [['hatch', 26], ['saloon', 20], ['estate', 12], ['van', 11], ['suv', 14], ['fourx4', 6], ['luxury', 5], ['sports', 3], ['citycar', 12]];
// Bigger vehicles join in on the road only (never in parking bays), as an extra share of moving traffic.
export const ROAD_WEIGHTS = [...SPAWN_WEIGHTS, ['tractor', 5], ['bus', 3]];
export function randomVehicleKey(r, W = SPAWN_WEIGHTS) { let t = 0; for (const w of W) t += w[1]; let x = r * t; for (const w of W) { x -= w[1]; if (x <= 0) return w[0]; } return 'hatch'; }
let uid = 1;

const TANKS = { hatch: 42, saloon: 55, estate: 60, van: 70, suv: 65, fourx4: 80, luxury: 75, sports: 62, police: 60, citycar: 35, tractor: 160, bus: 220, eqb: 66 };   // litres; kilowatt-hours for an electric car
export class Vehicle {
  get running() { return this.engineOn && this.health > 0 && this.fuel > 0; }
  constructor(mgr, key, vis, x, z, heading, opts = {}) {
    this.mgr = mgr; this.game = mgr.game; this.key = key; this.id = uid++; const S = this.spec = VEHICLES[key]; this.vis = vis; this.model = vis.model; this.kind = 'vehicle';
    this.name = S.name; this.mass = S.mass; this.health = opts.health ?? 1; this.tank = TANKS[key] ?? 50; this.fuel = opts.fuel ?? 0.4 + ((this.id * 0.6180339887) % 1) * 0.55;   /* fuel: fraction of a tank; only the car the player drives burns it */ this.engineOn = false; this.lightsOn = false; this.siren = false; this.locked = false;
    this.in = { drive: 0, steer: 0, brake: 0, handbrake: false }; this.steer = 0; this.speed = 0; this.gear = 0; this.gearName = 'N'; this.rpm = 0.12; this.shiftT = 0; this.skid = 0; this.spin = 0; this.grounded = 4; this.thr = 0; this.brk = 0; this.aLong = 0; this.aLat = 0; this.pitchV = 0; this.rollV = 0; this.scrubT = 0; this.deflT = 0; this.surfWet = 0; this.tail = 0;
    this.driver = null; this.passengers = []; this.playerDriven = false; this.ai = null; this.parked = null; this.owner = opts.owner || null; this.tag = opts.tag || null; this.age = 0; this.flipT = 0; this.sinking = 0; this.surfMu = 1; this.surfDrag = 0; this.surfT = Math.random() * 0.3; this.smokeT = 0; this.dead = false; this.stolen = false; this.lastHit = 0; this.touched = false;
    // derived physics constants
    const R = S.wheelR, w2 = Math.PI * 2 * S.k; this.upT = S.travel * 0.55; this.defl = G / (w2 * w2); this.Lmax = this.upT + this.defl + R; this.mountY = R + this.upT;
    this.ks = this.mass / 4 * w2 * w2; this.kd = 2 * S.damp * Math.sqrt(this.ks * this.mass / 4); this.maxN = this.mass * G * 1.6; this.N0 = this.mass * G / 4; this.bump = this.upT + this.defl - 0.015;
    this.tune(opts.up);
    this.driveF = S.drive === 'fwd' ? 0.5 : S.drive === 'awd' ? 0.22 : 0; this.driveR = S.drive === 'rwd' ? 0.5 : S.drive === 'awd' ? 0.28 : 0; this.brakeF = this.mass * 11.4 * S.brake * (1 + 0.22 * this.up.brakes);
    // tyres: slip angle of peak grip, rear grip against front, how much load costs grip, traction-control slack, carcass lag (m)
    this.pk = S.slip ?? 0.13; this.bal = S.bal ?? (S.drive === 'rwd' ? 1.02 : 1.05); this.ls = S.ls ?? 0.1; this.tc = S.tc ?? 0; this.relax = S.relax ?? 0.45; this.esc = S.esc ?? 2.2; this.latK = S.lat ?? 0.9; this.liftK = S.lift ?? 0;   // lift: share of rear side grip a rear-drive car gives up on a trailing throttle (lift-off oversteer)
    // the shell leans on top of the chassis: radians per m/s2
    this.pitchK = (0.25 + S.roll) * 0.044 / G; this.rollK = Math.pow(S.roll, 1.3) * 0.082 / G; this.bodyW = 6.2832 * S.k * 0.75;
    const ng = S.electric ? 1 : key === 'sports' || key === 'luxury' || key === 'police' ? 6 : 5; this.gearTop = []; for (let i = 0; i < ng; i++) this.gearTop.push(this.vmax * Math.pow((i + 1) / ng, 1.25) * 1.02);
    this.wheels = vis.wheels.map((w, i) => ({ vis: w, lx: w.x, lz: w.z, front: i < 2, comp: this.defl, contact: true, spin: 0, y: R, fy: 0 }));
    // rigid body
    const P = this.game.physics, W = P.world; const hy = (S.belt - 0.32) / 2, m = this.model;
    const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, opts.y ?? 0.02, z).setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }).setLinearDamping(0).setAngularDamping(0.3).setCcdEnabled(true).setCanSleep(true);
    const b = this.body = W.createRigidBody(bd);
    this.col = W.createCollider(RAPIER.ColliderDesc.cuboid(S.wid / 2 - 0.04, hy, S.len / 2 - 0.06).setTranslation(0, 0.32 + hy, 0).setDensity(0).setFriction(0.16).setRestitution(0.06).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min).setCollisionGroups(GROUPS.vehicle), b);
    const ch = (S.hgt - S.belt) / 2, cl = Math.max(0.5, (S.len * (S.rear === 'van' || S.rear === 'box' ? 0.36 : 0.24)));
    this.col2 = W.createCollider(RAPIER.ColliderDesc.cuboid(S.wid * 0.4, ch, cl).setTranslation(0, S.belt + ch, S.rear === 'van' ? -S.len * 0.1 : m.roofZ).setDensity(0).setFriction(0.16).setRestitution(0.06).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min).setCollisionGroups(GROUPS.vehicle), b);
    const L = S.len, Wd = S.wid, H = S.hgt; this.comY = S.clr + (key === 'sports' ? 0.2 : key === 'van' || key === 'fourx4' ? 0.36 : 0.27); this.comZ = (m.fa + m.ra) / 2 + (S.drive === 'rwd' ? 0.02 : 0.14) * S.wb * 0.5; this.aF = vis.wheels[0].z - this.comZ; this.Iy = this.mass / 12 * (Wd * Wd + L * L) * 1.1;
    b.setAdditionalMassProperties(this.mass, { x: 0, y: this.comY, z: this.comZ }, { x: this.mass / 12 * (H * H + L * L), y: this.mass / 12 * (Wd * Wd + L * L) * 1.1, z: this.mass / 12 * (Wd * Wd + H * H) * 1.7 }, { x: 0, y: 0, z: 0, w: 1 }, true);
    P.register(this.col, this); P.register(this.col2, this);
    this.mode = 'sim'; this.x = x; this.z = z; this.y = 0; this.heading = heading; this.pvx = 0; this.pvz = 0; this.railSpeed = 0; this.pitchVis = 0; this.rollVis = 0;
    this.game.scene.add(vis.group); vis.group.position.set(x, 0, z); vis.group.rotation.set(0, heading, 0);
    if (opts.mode === 'rail') this.setMode('rail'); else if (opts.asleep) b.sleep();
  }
  get pos() { return this.vis.group.position; }
  get kmh() { return Math.abs(this.speed) * 3.6; }
  get fwdX() { return Math.sin(this.heading); } get fwdZ() { return Math.cos(this.heading); }

  setMode(mode) {
    if (mode === this.mode) return; const b = this.body;
    if (mode === 'rail') { b.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); this.vis.group.rotation.set(0, this.heading, 0); this.vis.group.position.y = 0; }
    else { b.setBodyType(RAPIER.RigidBodyType.Dynamic, true); const s = this.railSpeed; b.setTranslation({ x: this.x, y: 0.02, z: this.z }, true); b.setRotation({ x: 0, y: Math.sin(this.heading / 2), z: 0, w: Math.cos(this.heading / 2) }, true); b.setLinvel({ x: Math.sin(this.heading) * s, y: 0, z: Math.cos(this.heading) * s }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); this.pvx = Math.sin(this.heading) * s; this.pvz = Math.cos(this.heading) * s; this.vis.body.rotation.set(0, 0, 0); this.age = 0; for (const w of this.wheels) { w.comp = this.defl; w.fy = 0; } this.pitchVis = this.rollVis = this.pitchV = this.rollV = 0; this.aLong = this.aLat = 0; this.thr = this.brk = 0; }
    this.mode = mode;
  }
  // Kinematic pose used by AI traffic.
  railPose(x, z, heading, speed, steerVis, accel, dt) {
    this.x = x; this.z = z; const dh = heading - this.heading; this.heading = heading; this.railSpeed = speed; this.speed = speed; const g = this.vis.group; g.position.set(x, 0, z); g.rotation.y = heading;
    _p.x = x; _p.y = 0.02; _p.z = z; this.body.setNextKinematicTranslation(_p); _rot.y = Math.sin(heading / 2); _rot.w = Math.cos(heading / 2); _rot.x = _rot.z = 0; this.body.setNextKinematicRotation(_rot);
    this.pitchVis = damp(this.pitchVis, clamp(-accel * 0.012, -0.03, 0.035), 5, dt); this.rollVis = damp(this.rollVis, clamp(-steerVis * speed * speed * 0.004 * this.spec.roll, -0.06, 0.06), 5, dt); this.vis.body.rotation.set(this.pitchVis, 0, this.rollVis);
    this.steer = damp(this.steer, clamp(steerVis, -0.6, 0.6), 8, dt); const R = this.spec.wheelR;
    for (const w of this.wheels) { w.spin += speed / R * dt; w.vis.mesh.rotation.x = w.spin * (w.vis.k || 1); w.vis.pivot.rotation.y = w.front ? this.steer : 0; w.vis.pivot.position.y = R; }
    this.braking = accel < -1.2 || speed < 0.3; this.rpm = clamp(0.15 + (speed % 14) / 22 + Math.max(0, accel) * 0.08, 0.1, 0.9);
  }
  teleport(x, z, heading, y = 0.05) { this.x = x; this.z = z; this.heading = heading; const b = this.body; b.setTranslation({ x, y, z }, true); b.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); this.pvx = this.pvz = 0; this.vis.group.position.set(x, 0, z); this.vis.group.rotation.set(0, heading, 0); for (const w of this.wheels) { w.comp = this.defl; w.fy = 0; } this.age = 0; this.aLong = this.aLat = 0; }

  // ---- fixed-step physics ----
  step(dt) {
    if (this.mode !== 'sim' || this.sinking) return; const b = this.body, I = this.in, S = this.spec;
    if (b.isSleeping()) { if (I.drive !== 0 || this.playerDriven) b.wakeUp(); else { this.speed = 0; this.skid = 0; this.aLong = this.aLat = 0; return; } }
    this.touched = true; this.age += dt; if (this.scrubT > 0) this.scrubT -= dt; const t = b.translation(), q = b.rotation(), lv = b.linvel(), av = b.angvel(), com = b.worldCom();
    qrot(q, 0, 0, 1, F); qrot(q, 0, 1, 0, U); qrot(q, 1, 0, 0, Lf);
    const speed = lv.x * F.x + lv.y * F.y + lv.z * F.z, aspeed = Math.abs(speed), pd = this.playerDriven; this.speed = speed;
    const alive = this.engineOn && this.health > 0 && this.fuel > 0; let thr = 0, brk = I.brake || 0, rev = false;
    if (I.drive > 0) { if (speed < -1.2) brk = Math.max(brk, I.drive); else if (alive) thr = I.drive; } else if (I.drive < 0) { if (speed > 1.2) brk = Math.max(brk, -I.drive); else if (alive) { thr = -I.drive; rev = true; } }
    // A key is not a pedal: the player's throttle and brake come on over a few frames, so the weight moves across instead of jumping.
    if (pd) { thr = this.thr += clamp(thr - this.thr, -dt * 10, dt * 5.5); brk = this.brk += clamp(brk - this.brk, -dt * 12, dt * 10); } else { this.thr = thr; this.brk = brk; }
    this.reversing = rev; this.braking = brk > 0.05 || (I.handbrake && pd); this.throttle = thr;
    if (pd && alive) this.fuel = Math.max(0, this.fuel - (S.electric ? 0.00002 + 0.00095 * thr : 0.00026 + 0.00115 * thr) * dt * (this.game.fuelRate ?? 1));   // a full tank is about a quarter of an hour of hard driving
    // Steering. The lock on offer shrinks with speed. For the player the wheel winds on quickly at first and eases into the
    // lock, runs back to centre by itself (faster the faster the car is going), and trails into a slide when the tail lets go.
    const aGrip = S.mu * this.gripK * this.surfMu * this.latK * G, lim = pd ? Math.min(S.steer, Math.atan(S.wb * aGrip / (aspeed * aspeed + 4)) + this.pk * (SK.slipLo + (SK.slipHi - SK.slipLo) * clamp01((aspeed - 8) / 14))) : S.steer / (1 + Math.pow(aspeed / 15, 1.5)); let target = clamp(I.steer, -1, 1) * lim;
    if (pd) {
      this.tail = Math.max(0, this.tail - dt * 2.5);
      if (speed > 3 && !I.handbrake) { const vl = lv.x * Lf.x + lv.y * Lf.y + lv.z * Lf.z, yr = av.x * U.x + av.y * U.y + av.z * U.z, slipR = Math.atan2(vl - yr * (S.wb - this.aF), aspeed), w = clamp01((Math.abs(slipR) - this.pk * 0.7) / (this.pk * 0.8));
        if (w > this.tail) this.tail = w; if (w > 0) { const cs = clamp(Math.atan2(vl + yr * this.aF, aspeed) * 0.9, -S.steer * 0.9, S.steer * 0.9) * w; target = clamp(target + cs * (I.steer * cs >= 0 ? 1 : 0.5), -S.steer, S.steer); } }   // tail sliding: the front wheels trail round to point where the car is going
      // A key is not a steering wheel either. The faster the car is going the more gently the lock goes on, so a tap is a small
      // correction and a held key is a firm turn; it comes off a little quicker than it goes on, and opposite lock is always quick.
      const d = target - this.steer, on = d * this.steer >= 0 && Math.abs(target) > Math.abs(this.steer), kOn = S.steerRate * 2.4 / (1 + aspeed / SK.vOn), kRet = Math.max(kOn * SK.ret, SK.retMin), k = on ? kOn : Math.max(I.steer * this.steer < 0 ? Math.max(S.steerRate * 2.4 / (1 + aspeed / SK.vCtr), kRet) : kRet, this.tail * 14);
      this.steer += Math.sign(d) * Math.max(Math.abs(d) * (1 - Math.exp(-k * dt)), Math.min(Math.abs(d), lim * k * 0.3 * dt));
    } else { const rate = (Math.abs(target) < Math.abs(this.steer) ? 1.7 : 1) * S.steerRate * 0.55 * dt; this.steer += clamp(target - this.steer, -rate, rate); }
    // gearbox (holds the gear through a bend instead of changing up the moment the throttle is lifted)
    const GT = this.gearTop; let g = this.gear; this.shiftT -= dt;
    if (rev) { this.gearName = 'R'; this.rpm = damp(this.rpm, S.electric ? clamp(aspeed / this.vmax, 0, 1) : clamp(0.15 + aspeed / 13, 0, 1), 12, dt); }
    else { const r = aspeed / GT[g]; if (r > (thr > 0.6 ? 0.94 : Math.abs(this.aLat) > 3.5 ? 0.97 : 0.7) && g < GT.length - 1) { g++; this.shiftT = 0.17; } else if (g > 0 && aspeed / GT[g - 1] < (thr > 0.6 ? 0.6 : 0.42)) g--; this.gear = g; this.gearName = S.electric ? (aspeed < 0.4 && thr === 0 ? 'P' : 'D') : aspeed < 0.4 && thr === 0 ? 'N' : String(g + 1);
      if (S.electric) this.rpm = damp(this.rpm, alive ? clamp(aspeed / this.vmax + this.spin * 0.2, 0, 1) : 0, 14, dt); else { const lo = g > 0 ? GT[g - 1] * 0.55 : 0; this.rpm = damp(this.rpm, alive ? clamp(0.13 + 0.87 * (aspeed - lo) / (GT[g] - lo) + this.spin * 0.35 + (aspeed < 2 ? thr * 0.3 : 0), 0.12, 1) : 0, 14, dt); } }
    let Fe = 0; if (thr > 0) { if (rev) Fe = aspeed < 11 ? -this.F0 * 0.55 * thr : 0; else if (aspeed < this.vmax * 1.03) Fe = Math.min(this.F0, this.power / Math.max(aspeed, 0.5)) * thr * (this.shiftT > 0 ? 0.3 : 1); if (this.health < 0.5) Fe *= 0.45 + this.health * 1.1; }
    // engine braking goes through the driven wheels only, and is strongest in the low gears
    const ebA = thr < 0.02 ? (rev || speed < 0 ? 0.5 : S.electric ? (aspeed > 2 ? 1.25 : 0.35) /* the motor takes charge back when the pedal is lifted */ : Math.min(1.8, 0.35 + 38 * aspeed / (GT[g] * GT[g]))) : 0, ebF = this.mass * ebA, liftG = 1 - this.liftK * ebA / 1.8;   // liftG: driven rear tyres give up some side grip on a trailing throttle
    const wet = this.surfWet || 0, mu0 = S.mu * this.gripK * this.surfMu, latK = this.latK * (this.scrubT > 0 ? 0.62 : 1), slideK = 0.8 - 0.16 * wet, P = this.game.physics, mEff = this.mass * 0.25, stop = mEff / dt, rr = 0.1 + 0.006 * aspeed + this.surfDrag, N0 = this.N0;
    let TFx = 0, TFy = 0, TFz = 0, Tx = 0, Ty = 0, Tz = 0, grounded = 0, skid = 0, spin = 0; const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    // Wheelspin on offer in a bend (the power slide). It is the driver's while the key is held into the slide; let go or steer out of it and the car hooks up.
    const tcE = pd && this.tail > 0 && I.steer * (av.x * U.x + av.y * U.y + av.z * U.z) <= 0 ? this.tc * (1 - 0.85 * this.tail) : this.tc;
    if (U.y > 0.25) for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], fr = w.front; const ox = t.x + Lf.x * w.lx + U.x * this.mountY + F.x * w.lz, oy = t.y + Lf.y * w.lx + U.y * this.mountY + F.y * w.lz, oz = t.z + Lf.z * w.lx + U.z * this.mountY + F.z * w.lz;
      const hit = P.castRay(ox, oy, oz, -U.x, -U.y, -U.z, this.Lmax, GROUPS.qWheel, b, true);
      if (!hit) { w.comp = 0; w.contact = false; w.fy = 0; w.spin += (fr ? speed : speed + thr * 20) / S.wheelR * dt; continue; }
      grounded++; const toi = hit.toi; let comp = this.Lmax - toi;
      const cx = ox - U.x * toi, cy = oy - U.y * toi, cz = oz - U.z * toi, rx = cx - com.x, ry = cy - com.y, rz = cz - com.z;
      const vx = lv.x + av.y * rz - av.z * ry, vy = lv.y + av.z * rx - av.x * rz, vz = lv.z + av.x * ry - av.y * rx, vn = vx * U.x + vy * U.y + vz * U.z;
      // A wheel rolls up a kerb over about a quarter of a metre; it does not jump to the top of it.
      if (w.contact) { const cmax = w.comp + ((aspeed + 1.5) * 0.6 + Math.max(0, -vn)) * dt; if (comp > cmax) comp = cmax; } w.contact = true; w.comp = comp;
      let N = this.ks * comp - this.kd * vn * (vn > 0 ? 1.2 : 0.85); const over = comp - this.bump; if (over > 0) N += over * this.ks * (2 + over * 30); N = clamp(N, 0, this.maxN);
      let fx = F.x, fz = F.z; if (fr) { fx = F.x * cs + Lf.x * sn; fz = F.z * cs + Lf.z * sn; } const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl; const sx = fz, sz = -fx;
      const vLong = vx * fx + vz * fz, vLat = vx * sx + vz * sz, pl = Math.hypot(vLong, vLat);
      // grip: a little less per newton on a heavily loaded tyre, so weight transfer changes the balance of the car
      const Fmax = mu0 * (fr ? 1 : this.bal) * clamp(1 - this.ls * (N / N0 - 1), 0.82, 1.08) * N; let Fx = 0, Fy = 0;
      if (I.handbrake && !fr) { if (pl > 0.01) { const f = Math.min(Fmax * 0.74, pl * stop); Fx = -vLong / pl * f; Fy = -vLat / pl * f; } w.fy = Fy; if (pl > 3) skid = Math.max(skid, Math.min(1, pl / 10)); }
      else {
        // Sideways grip rises with slip angle to a peak, then eases down to sliding friction (lower in the wet).
        const share = fr ? this.driveF : this.driveR, sN = Math.abs(Math.atan2(vLat, Math.abs(vLong) + 0.6)) / this.pk, g1 = 2 * sN / (1 + sN * sN), c = sN <= 1 ? g1 : slideK + (1 - slideK) * g1;
        // Driving and braking share the same tyre. Traction control and anti-lock keep part of it for cornering.
        const cc = sN > 1 ? 1 : c, drv = Fe * share, capD = Fmax * Math.min(0.96, Math.sqrt(1 - 0.955 * cc * cc) + tcE), capB = Fmax * Math.sqrt(1 - 0.64 * cc * cc);
        if (share > 0 && thr > 0.4) spin = Math.max(spin, clamp(Math.min(Math.abs(drv), capD * 1.6) / (Fmax + 1) - 0.8, 0, 1));   // wheelspin only as far as traction control lets it go
        const res = Math.min(brk * this.brakeF * (fr ? 0.31 : 0.19) + ebF * share, capB, Math.abs(vLong) * stop);
        Fx = clamp(drv, -capD, capD) - Math.sign(vLong) * res - clamp(vLong * 4, -1, 1) * rr * mEff;
        const use = Math.min(0.98, Math.abs(Fx) / (Fmax + 1)), fy = -Math.sign(vLat) * Fmax * latK * c * Math.sqrt(1 - use * use) * (fr || share === 0 || sN > 2.2 ? 1 : sN < 1.2 ? liftG : liftG + (1 - liftG) * (sN - 1.2));
        w.fy += (fy - w.fy) * Math.min(1, (Math.abs(vLong) + 4) * dt / this.relax); Fy = w.fy; const cap = Math.abs(vLat) * stop; if (Math.abs(Fy) > cap) Fy = w.fy = Math.sign(Fy) * cap;   // the carcass takes a moment to load up
        if (pl > 4) { if (sN > 1.7) skid = Math.max(skid, Math.min(1, (sN - 1.7) * 0.4)); if (brk > 0.8 && brk * this.brakeF * 0.25 > Fmax) skid = Math.max(skid, 0.55); } if (spin > 0.2 && aspeed < 14) skid = Math.max(skid, spin * 0.8);
      }
      w.spin += (I.handbrake && !fr ? 0 : vLong / S.wheelR + (fr ? this.driveF : this.driveR) * spin * 30) * dt;
      // Tyre forces act at the road, the full height below the centre of mass: that is what dips the nose and rolls the body.
      // The road pushes back square to its own surface, not along the leaning body (which used to shove a nose-down car forwards).
      const gn = hit.normal, flat = !gn || gn.y < 0.7, ax = fx * Fx + sx * Fy, az = fz * Fx + sz * Fy, Nx = flat ? 0 : gn.x * N, Ny = flat ? N : gn.y * N, Nz = flat ? 0 : gn.z * N;
      TFx += Nx + ax; TFy += Ny; TFz += Nz + az; Tx += ry * Nz - rz * Ny + ry * az; Ty += rz * Nx - rx * Nz + rz * ax - rx * az; Tz += rx * Ny - ry * Nx - ry * ax;
    } else { for (const w of this.wheels) { w.comp = 0; w.contact = false; w.fy = 0; } if (t.y < 1.3) { const k = this.mass * 1.6; TFx -= lv.x * k; TFz -= lv.z * k; } }   // on its side or roof: it scrapes to a stop
    this.grounded = grounded; this.skid = damp(this.skid, skid, 10, dt); this.spin = damp(this.spin, spin, 8, dt);
    const sp = Math.hypot(lv.x, lv.y, lv.z), dr = this.cd * sp; TFx -= dr * lv.x; TFy -= dr * lv.y; TFz -= dr * lv.z;
    this.aLong = (TFx * F.x + TFy * F.y + TFz * F.z) / this.mass; this.aLat = (TFx * Lf.x + TFy * Lf.y + TFz * Lf.z) / this.mass;
    if (grounded >= 3 && aspeed > 8) TFy -= this.mass * (this.key === 'sports' ? 0.012 : 0.004) * aspeed * aspeed * 0.1; // mild downforce
    _imp.x = TFx * dt; _imp.y = TFy * dt; _imp.z = TFz * dt; b.applyImpulse(_imp, true); _tq.x = Tx * dt; _tq.y = Ty * dt; _tq.z = Tz * dt; b.applyTorqueImpulse(_tq, true);
    // Yaw steadying. The tyres can only turn so much rotation into cornering (grip / speed); anything beyond that is the car
    // starting to spin, and it is damped, harder the faster the car is going. It never helps the car turn, it stands aside for
    // the handbrake (and for a moment after), and it mostly stands aside while the driver holds the key into the slide.
    if (pd) this.hbT = I.handbrake ? 0.9 : Math.max(0, (this.hbT || 0) - dt);
    if (grounded >= 3 && aspeed > 3 && !I.handbrake) { const yr = av.x * U.x + av.y * U.y + av.z * U.z, rMax = aGrip / aspeed, rRef = clamp(speed * Math.tan(this.steer) / S.wb, -rMax, rMax), e = yr * rRef > 0 ? Math.sign(yr) * Math.max(0, Math.abs(yr) - Math.abs(rRef)) : yr;
      let k = -e * SK.yaw * clamp01((aspeed - SK.yawV0) / (SK.yawV1 - SK.yawV0)) * (pd ? (I.steer * yr < 0 ? 1 : 1 - (this.hbT || 0) / 0.9) * (I.steer * yr > 0 ? SK.yawIn + (1 - SK.yawIn) * clamp01((aspeed - SK.yawInV0) / (SK.yawInV1 - SK.yawInV0)) : 1) : 0.6);
      if (pd && this.tail > 0) k -= yr * this.tail * (I.steer * yr > 0 ? 0.3 : I.steer * yr < 0 ? 2 : 1);   // tail out: steadied at any speed, so a caught slide does not snap back the other way
      if (k !== 0) { k *= this.Iy * this.esc * dt; _tq.x = U.x * k; _tq.y = U.y * k; _tq.z = U.z * k; b.applyTorqueImpulse(_tq, true); } }
    if (grounded === 0 && U.y > 0.25) { _tq.x = -av.x * this.mass * 0.02; _tq.y = -av.y * this.mass * 0.01; _tq.z = -av.z * this.mass * 0.02; b.applyTorqueImpulse(_tq, true); }
  }
  postStep(dt) {
    if (this.mode !== 'sim' || this.body.isSleeping()) return; let lv = this.body.linvel();
    // A body that starts a step overlapping another (a car put on the road where one already stands, a scripted car pushed
    // into a physical one) is thrown clear by the solver at any speed it likes. No real knock adds this much in one step.
    { const s0 = Math.hypot(this.pvx, this.pvz), s1 = Math.hypot(lv.x, lv.z), cap = s0 + 11; if (this.age > 0.3 && (s1 > cap || lv.y > 9)) { const k = s1 > cap ? cap / s1 : 1; _imp.x = lv.x * k; _imp.y = Math.min(lv.y, 4); _imp.z = lv.z * k; this.body.setLinvel(_imp, true); const av = this.body.angvel(), am = Math.hypot(av.x, av.y, av.z); if (am > 3.5) { _tq.x = av.x * 3.5 / am; _tq.y = av.y * 3.5 / am; _tq.z = av.z * 3.5 / am; this.body.setAngvel(_tq, true); } lv = this.body.linvel(); } }
    const dv = Math.hypot(lv.x - this.pvx, lv.z - this.pvz);
    if (dv > 1.7 && this.age > 0.6) this.impact(dv, lv); this.pvx = lv.x; this.pvz = lv.z;
  }
  impact(dv, lv) {
    const now = this.game.time; const dmg = Math.max(0, dv - 1.4) * 0.02 * Math.pow(1500 / this.mass, 0.35); this.damage(dmg);
    // A glancing blow (not a nudge): the tyres scrub sideways for a moment and the nose swings round to the way the car is now travelling, so it
    // slides off along the wall with less speed instead of digging in and stopping dead.
    if (dv > 3) this.scrubT = Math.min(0.45, 0.15 + dv * 0.03); this.pitchV += clamp(dv * 0.012, 0, 0.12) * (this.speed >= 0 ? 1 : -1);
    if (lv && dv > 3 && now - this.deflT > 0.35 && Math.hypot(lv.x, lv.z) > 2.5 && (this.upY ?? 1) > 0.7) { let e = Math.atan2(lv.x, lv.z) - this.heading - (this.speed >= 0 ? 0 : Math.PI); e -= Math.round(e / 6.2832) * 6.2832; if (Math.abs(e) < 1.25) { this.deflT = now; const av = this.body.angvel(); _tq.x = av.x; _tq.y = av.y + clamp(e * 1.3, -1, 1) * clamp01(dv / 5); _tq.z = av.z; this.body.setAngvel(_tq, true); } }
    if (now - this.lastHit > 0.18) { this.lastHit = now; const a = this.game.audio, p = this.pos; a.playOneShot(dv > 8 ? 'crash_big' : 'crash_small', { position: p, volume: clamp(dv / 9, 0.25, 1) }); if (dv > 9) a.playOneShot('glass_break', { position: p, volume: 0.6 });
      const fx = this.game.fx; if (fx) for (let i = 0; i < Math.min(10, dv); i++) fx.sparks.emit(p.x + (Math.random() - 0.5) * 2, 0.5 + Math.random() * 0.6, p.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 2 + Math.random() * 3, (Math.random() - 0.5) * 6, 0.35 + Math.random() * 0.3, 0.09, 0, 1, 0.75, 0.35, 1, 12, 0.5); }
    this.game.onVehicleImpact?.(this, dv);
  }
  damage(d) { if (this.invulnerable) return; const h0 = this.health; this.health = Math.max(0, this.health - d * (this.armourK ?? 1)); if (h0 > 0 && this.health <= 0) { this.engineOn = false; this.game.audio.playOneShot('engine_stall', { position: this.pos }); this.game.onVehicleWrecked?.(this); } }
  repair() { this.health = 1; this.dead = false; }
  // Workshop parts fitted to this one car: engine 0 to 2 (quicker and a little faster), brakes, tyres (grip) and body bracing
  // (takes less damage), each 0 or 1. Everything that depends on them is worked out again here.
  tune(up) {
    const S = this.spec, U = this.up = { engine: 0, brakes: 0, tyres: 0, armour: 0, ...(up || {}) }, V = 27.78, t100 = S.t100 / (1 + 0.15 * U.engine);
    this.vmax = S.vmax / 3.6 * (1 + 0.06 * U.engine); const pw = 0.597 * V * V / t100 * this.mass; this.power = pw * 1.32; this.F0 = 2.05 * V / t100 * this.mass; this.cd = Math.max(0.05, (this.power / this.vmax - (0.1 + 0.006 * this.vmax) * this.mass) / (this.vmax * this.vmax));
    this.brakeF = this.mass * 11.4 * S.brake * (1 + 0.22 * U.brakes); this.gripK = 1 + 0.1 * U.tyres; this.armourK = 1 - 0.45 * U.armour;
  }
  flipUpright() { const t = this.body.translation(); this.teleport(t.x, t.z, this.heading, 0.5); }

  // ---- per-frame: visuals, lights, effects ----
  update(dt, night) {
    const g = this.vis.group, S = this.spec, b = this.body;
    if (this.mode === 'sim') {
      const t = b.translation(), q = b.rotation(); g.position.set(t.x, t.y, t.z); g.quaternion.set(q.x, q.y, q.z, q.w); this.x = t.x; this.y = t.y; this.z = t.z;
      const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y); this.heading = Math.atan2(fx, fz); const upY = 1 - 2 * (q.x * q.x + q.z * q.z); this.upY = upY;
      if (!b.isSleeping()) { for (const w of this.wheels) { w.y = damp(w.y, S.wheelR - this.defl + Math.min(w.comp, this.upT + this.defl), 22, dt); w.vis.pivot.position.y = w.y; w.vis.pivot.rotation.y = w.front ? this.steer : 0; w.vis.mesh.rotation.x = w.spin * (w.vis.k || 1); }
        // The shell rides on its springs: it dips under braking, sits back under power and leans out of a bend, with a
        // little overshoot as it settles. The wheels stay on the road, so the arches move over them.
        { const wn = this.bodyW, zc = 2 * 0.42 * wn, tp = clamp(-this.aLong * this.pitchK, -0.06, 0.06), tr = clamp(this.aLat * this.rollK, -0.09, 0.09), n = Math.min(6, Math.ceil(dt * 60)), h = dt / n;
          for (let i = 0; i < n; i++) { this.pitchV += ((tp - this.pitchVis) * wn * wn - zc * this.pitchV) * h; this.pitchVis += this.pitchV * h; this.rollV += ((tr - this.rollVis) * wn * wn - zc * this.rollV) * h; this.rollVis += this.rollV * h; }
          this.pitchVis = clamp(this.pitchVis, -0.08, 0.08); this.rollVis = clamp(this.rollVis, -0.11, 0.11); this.vis.body.rotation.set(this.pitchVis, 0, this.rollVis); }
        if (upY < 0.3 && Math.abs(this.speed) < 1.5) { this.flipT += dt; if (this.flipT > 2.2 && (this.playerDriven || this.flipT > 6)) { this.flipT = 0; this.flipUpright(); } } else this.flipT = 0;
        this.surfT -= dt; if (this.surfT <= 0) { this.surfT = 0.3; this.checkSurface(); }
        const fxs = this.game.fx; if (fxs && this.skid > 0.45 && Math.abs(this.speed) > 3 && this.grounded) { const wet = this.game.env.wetness > 0.5; for (let i = 2; i < 4; i++) if (Math.random() < 0.5) { const w = this.wheels[i]; _v3.set(w.lx, 0.1, w.lz).applyQuaternion(g.quaternion).add(g.position); if (wet) fxs.smoke.emit(_v3.x, 0.15, _v3.z, 0, 1.2, 0, 0.5, 0.5, 1.5, 0.75, 0.8, 0.85, 0.25, 3, 1); else fxs.smoke.emit(_v3.x, 0.15, _v3.z, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 1.1, 0.5, 1.6, 0.8, 0.8, 0.8, 0.22 * this.skid, -0.2, 1.2); } }
      } else if (this.pitchVis || this.rollVis) { this.pitchVis = Math.abs(this.pitchVis) < 1e-4 ? 0 : damp(this.pitchVis, 0, 6, dt); this.rollVis = Math.abs(this.rollVis) < 1e-4 ? 0 : damp(this.rollVis, 0, 6, dt); this.pitchV = this.rollV = 0; this.vis.body.rotation.set(this.pitchVis, 0, this.rollVis); }
    }
    if (this.sinking) { this.sinking += dt; if (this.sinking > 4.5) this.dead = true; }
    // damage smoke
    if (this.health < 0.45 && this.game.fx) { this.smokeT -= dt; if (this.smokeT <= 0) { this.smokeT = this.health <= 0 ? 0.05 : 0.12; const d = this.health <= 0 ? 0.12 : 0.5; _v3.set(0, S.hoodH + 0.05, S.len / 2 - 0.5).applyQuaternion(g.quaternion).add(g.position); this.game.fx.smoke.emit(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 0.4, 1.3, (Math.random() - 0.5) * 0.4, 1.8, 0.4, 1.3, d, d, d, this.health <= 0 ? 0.55 : 0.3, -0.3, 0.4); } }
    // lights
    const V = this.vis, M = V.mats; const on = this.lightsOn || (night > 0.35 && (this.engineOn || this.mode === 'rail'));
    const hm = on && this.health > 0.05 ? M.headOn : M.headOff; if (V.head.material !== hm) V.head.material = hm; if (this.beam) this.beam.visible = on && this.health > 0.05 && !this.spotOwner;
    const tm = this.braking && (this.engineOn || this.mode === 'rail') ? M.tailBrake : on ? M.tailOn : M.tailOff; if (V.tail.material !== tm) V.tail.material = tm;
    if (V.extra.length) { const fl = this.siren ? Math.floor(this.game.time * 7) % 2 : -1; const m0 = fl === 0 ? M.blueOn : M.blueOff, m1 = fl === 1 ? M.blueOn : M.blueOff; if (V.extra[0].material !== m0) V.extra[0].material = m0; if (V.extra[1].material !== m1) V.extra[1].material = m1; }
    if (V.ind) { const s = this.signalState(), lit = s && (this.game.time * 1.45 + this.id * 0.37) % 1 < 0.52; V.ind[0].visible = !!lit && s !== 2; V.ind[1].visible = !!lit && s !== 1; }
  }
  // indicators: 0 off, 1 left, 2 right, 3 hazards
  signalState() {
    const a = this.ai; if (this.health < 0.05) return 0;
    if (a) { if (a.state === 'crashed') return 3; if (a.state === 'parkOut' || a.state === 'parkIn') return a.v.steer < 0 ? 2 : 1; return a.next && a.turnAng > 0.5 && a.s1 - a.s < 30 ? (a.turnRight ? 2 : 1) : 0; }
    if (this.playerDriven && this.engineOn && Math.abs(this.speed) < 11 && Math.abs(this.in.steer) > 0.4) this.sigT = this.game.time + 0.9, this.sigD = this.in.steer > 0 ? 1 : 2;
    return this.playerDriven && this.engineOn && this.sigT > this.game.time ? this.sigD : 0;
  }
  checkSurface() {
    const game = this.game, w = game.world; if (w.isWater(this.x, this.z) && this.y < 1.5) { this.startSinking(); return; }
    const road = w.graph.onRoad(this.x, this.z, 7); const awd = this.spec.drive === 'awd'; const wet = game.env.wetness;
    this.surfMu = lerp(1, this.spec.wet, wet) * (road ? 1 : awd ? 0.86 : 0.7); this.surfDrag = road ? 0 : awd ? 0.5 : 1.2; this.onRoad = road; this.surfWet = wet;
  }
  startSinking() {
    if (this.sinking) return; this.sinking = 0.001; this.engineOn = false; const b = this.body; this.col.setCollisionGroups(GROUPS.none); this.col2.setCollisionGroups(GROUPS.none); b.setGravityScale(0.22, true); b.setLinearDamping(2.2); b.setAngularDamping(2.5); b.wakeUp();
    this.game.audio.playOneShot('splash', { position: this.pos, volume: 1 }); const fx = this.game.fx; if (fx) for (let i = 0; i < 40; i++) fx.smoke.emit(this.x + (Math.random() - 0.5) * 3, -0.6, this.z + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, 3 + Math.random() * 5, (Math.random() - 0.5) * 4, 1.2, 0.35, 0.6, 0.8, 0.88, 0.92, 0.7, 9, 0.3);
    this.game.onVehicleSunk?.(this);
  }
  // world-space seat / door positions
  seatLocal(i, out) { const m = this.model; if (m.seat) return out.set(i % 2 === 0 ? m.seat[0] : -m.seat[0], m.seat[1], i < 2 ? m.seat[2] : m.seat[2] - 0.88); return out.set(i % 2 === 0 ? -0.37 : 0.37, this.spec.clr + 0.36, i < 2 ? m.seatZ - 0.1 : m.seatZ - 1.05); }
  doorWorld(i, out) { const m = this.model; return out.set((i % 2 === 0 ? -1 : 1) * (this.spec.wid / 2 + 0.55), 0, i < 2 ? m.seatZ : m.seatZ - 0.95).applyQuaternion(this.vis.group.quaternion).add(this.vis.group.position); }
  hornAt() { this.game.audio.playOneShot('horn', { position: this.pos, volume: 0.8, pitch: this.key === 'van' || this.key === 'fourx4' ? 0.8 : this.key === 'hatch' ? 1.15 : 1 }); }
  // Oriented-box test used for running people over: returns penetration info or null.
  hitsPoint(px, pz, radius) { const dx = px - this.x, dz = pz - this.z, s = Math.sin(this.heading), c = Math.cos(this.heading); const lz = dx * s + dz * c, lx = dx * c - dz * s; const hw = this.spec.wid / 2 + radius, hl = this.spec.len / 2 + radius; return Math.abs(lx) < hw && Math.abs(lz) < hl ? { lx, lz } : null; }
  dispose() { const P = this.game.physics; P.unregister(this.col); P.unregister(this.col2); P.world.removeRigidBody(this.body); this.game.scene.remove(this.vis.group); this.engineSound?.dispose(); this.engineSound = null; this.sirenSound?.dispose(); this.sirenSound = null; this.disposed = true; }
}

export class VehicleManager {
  constructor(game) {
    this.game = game; this.list = []; this.pool = {}; this.rng = mulberry32(991); this.parkT = 0;
    // headlight pool on the road for every lit vehicle (cheap), one real spotlight for the player's vehicle
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const c = cv.getContext('2d'); { const im = c.createImageData(128, 256), D = im.data;   /* dipped beam: the top row is at the bumper, the bottom row the far end; widest and softest far away, with a sharper cut-off on the right (oncoming traffic is on that side) */ for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) { const u = (x / 127 - 0.5) * 2, t = y / 255, w = 0.2 + 0.8 * t, lat = Math.exp(-Math.pow((u + 0.06 * t) / w, 2) * 2.4), lon = Math.min(1, t / 0.05) * Math.pow(1 - t, 1.5) * (0.5 + 0.5 * Math.exp(-t * 5)), edge = 1 - Math.pow(Math.abs(u), 6), i = (y * 128 + x) * 4; D[i] = 255; D[i + 1] = 243; D[i + 2] = 212; D[i + 3] = Math.round(255 * Math.min(1, lat * lon * edge * 1.5)); } c.putImageData(im, 0, 0); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; this.beamMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, toneMapped: false, fog: true });
    this.beamGeo = new THREE.PlaneGeometry(9, 24).rotateX(-Math.PI / 2).translate(0, 0.05, 12);
    this.spot = new THREE.SpotLight(0xfff0d0, 0, 70, 0.78, 1.0, 1.5); this.spot.castShadow = false; this.spotTarget = new THREE.Object3D(); this.spot.target = this.spotTarget; game.scene.add(this.spot, this.spotTarget); this.spotVeh = null;
  }
  spawn(key, x, z, heading, opts = {}) {
    const q = this.game.quality; let vis = this.pool[key]?.pop(); const color = opts.color || (VEHICLES[key].police ? '#f2f2ee' : key === 'sports' ? pick(['#c21d1d', '#f0b90b', '#0d5fb3', '#e85d04', '#1b1b1d', '#e8e8e6'], this.rng()) : pick(VEHICLES[key].paints || PAINTS, this.rng()));
    const plate = plateFor(key, opts.plate, this.list);   /* fits the model's years; a saved car asks for its own */
    if (vis && !opts.taxi && !vis.taxi) { setPlate(vis, key, plate); vis.paint.material = paintMaterial(color, q.physicalPaint); vis.hex = color; vis.body.rotation.set(0, 0, 0); vis.group.visible = true; }
    else { vis = createVehicleVisual(key, { color, physical: q.physicalPaint, plate, taxi: opts.taxi }); vis.taxi = !!opts.taxi; }
    const v = new Vehicle(this, key, vis, x, z, heading, opts); if (opts.taxi) v.taxi = true;
    if (!vis.beam) { vis.beam = new THREE.Mesh(this.beamGeo, this.beamMat); vis.beam.position.z = VEHICLES[key].len / 2 - 0.2; vis.beam.visible = false; vis.beam.renderOrder = 2; vis.group.add(vis.beam); } v.beam = vis.beam;
    this.list.push(v); return v;
  }
  remove(v) {
    const i = this.list.indexOf(v); if (i >= 0) this.list.splice(i, 1); if (v.disposed) return; if (v.parked) { v.parked.car = null; v.parked = null; }
    if (v.driverVis) { v.vis.body.remove(v.driverVis); v.driverVis.userData.char?.dispose?.(); v.driverVis = null; } v.dispose(); if (this.spotVeh === v) this.spotVeh = null; v.beam.visible = false; (this.pool[v.key] || (this.pool[v.key] = [])).push(v.vis); this.game.onVehicleRemoved?.(v);
  }
  step(dt) { const L = this.list; for (let i = 0; i < L.length; i++) L[i].step(dt); }
  postStep(dt) { const L = this.list; for (let i = 0; i < L.length; i++) L[i].postStep(dt); }
  update(dt, px, pz) {
    const night = this.game.env.night, L = this.list;
    for (let i = L.length - 1; i >= 0; i--) { const v = L[i]; v.update(dt, night); if (v.dead && !v.playerDriven) this.remove(v); else { const d2 = (v.x - px) * (v.x - px) + (v.z - pz) * (v.z - pz); v.dist2 = d2; const lod = this.game.quality.physicalPaint ? 34 : 18; const cp = this.game.camera.position, c2 = (v.x - cp.x) ** 2 + (v.z - cp.z) ** 2; setVehicleLod(v.vis, c2 > (v.vis.far ? lod * lod * 0.85 : lod * lod)); const far = d2 > (v.vis.model.asset ? 70 * 70 : 150 * 150); if (v.vis.plates[0].visible === far) { for (const p of v.vis.plates) p.visible = !far; } } }
    this.beamMat.opacity = 0.42 * clamp01(night * 1.4);
    // player spotlight
    const pv = this.game.player?.vehicle; if (pv !== this.spotVeh) { if (this.spotVeh) this.spotVeh.spotOwner = false; this.spotVeh = pv || null; }
    const want = pv && (pv.lightsOn || night > 0.35) && pv.engineOn && pv.health > 0.05; this.spot.intensity = damp(this.spot.intensity, want ? 1050 : 0, 8, dt);
    if (pv) { pv.spotOwner = false; _v3.set(0, 0.75, pv.spec.len / 2).applyQuaternion(pv.vis.group.quaternion).add(pv.vis.group.position); this.spot.position.copy(_v3); _v3.set(0, -0.2, 30).applyQuaternion(pv.vis.group.quaternion).add(pv.vis.group.position); this.spotTarget.position.copy(_v3); }
    // The beam has no shadows, so it used to light the ground on the far side of a wall or house the car was nosed up to. Three rays
    // ahead at bonnet height find how far the way is clear (a lamp post or tree in the middle does not count: one ray must only get past it),
    // and the beam is cut off a little beyond that.
    if (pv && this.spot.intensity > 1) { this.spotT = (this.spotT || 0) - dt; if (this.spotT <= 0) { this.spotT = 0.05; const h = pv.heading, P = this.game.physics, ox = this.spot.position.x, oz = this.spot.position.z; let far = 0;
        for (const a of [0, 0.14, -0.14]) { const hit = P.castRay(ox, 1.3, oz, Math.sin(h + a), 0, Math.cos(h + a), 70, GROUPS.qSight); far = Math.max(far, hit ? hit.toi : 70); if (far >= 70) break; }
        this.spotFar = Math.min(70, Math.max(14, far + 7)); }
      this.spot.distance = damp(this.spot.distance, this.spotFar ?? 70, this.spotFar < this.spot.distance ? 10 : 4, dt); } else this.spot.distance = 70;
    this.parkT -= dt; if (this.parkT <= 0) { this.parkT = 0.8; this.populateParking(px, pz); }
  }
  // Fill nearby marked parking bays with sleeping cars; clear far ones.
  populateParking(px, pz) {
    const W = this.game.world; if (!W.parking) return; const day = this.game.env.dayCount || 0; let count = 0; for (const v of this.list) if (v.parked) count++;
    const maxParked = this.game.quality.lights >= 8 ? 60 : this.game.quality.lights >= 4 ? 40 : 24; const R = 150, R2 = R * R;
    if (!this.parkHash) { this.parkHash = new Map(); W.parking.forEach((s, i) => { s.i = i; const k = Math.floor(s.x / 100) + ',' + Math.floor(s.z / 100); let a = this.parkHash.get(k); if (!a) this.parkHash.set(k, a = []); a.push(s); }); }
    for (const v of this.list) if (v.parked && !v.playerDriven) { const d2 = (v.x - px) ** 2 + (v.z - pz) ** 2; if (d2 > 215 * 215) { this.remove(v); count--; } else if (v.touched && Math.hypot(v.x - v.parked.x, v.z - v.parked.z) > 3) { v.parked.car = null; v.parked.empty = true; v.parked = null; v.loose = true; count--; } }
    const cx = Math.floor(px / 100), cz = Math.floor(pz / 100); let spawned = 0;
    // nearest free bays first, so the cars are spent where the player can see them and not on whichever map square is listed first
    const cand = this._parkCand || (this._parkCand = []); cand.length = 0;
    const live = this.game.state === 'playing' && this.game.time > 3, ce = this.game.camera.matrixWorld.elements, camX = ce[12], camZ = ce[14], fwdX = -ce[8], fwdZ = -ce[10];
    for (let ix = cx - 2; ix <= cx + 2; ix++) for (let iz = cz - 2; iz <= cz + 2; iz++) { const a = this.parkHash.get(ix + ',' + iz); if (!a) continue;
      for (const s of a) { if (s.car) continue; const d2 = (s.x - px) ** 2 + (s.z - pz) ** 2; if (d2 > R2) { if (d2 > 260 * 260) s.empty = false; continue; } if (s.empty) continue;
        const h = hash2(s.i, day, 17); if (h > 0.58) { s.empty = true; continue; } if (live && (d2 < 30 * 30 || (d2 < 85 * 85 && (s.x - camX) * fwdX + (s.z - camZ) * fwdZ > 0))) continue; // never pop in beside the player or in front of the camera
        s.d2 = d2; cand.push(s); } }
    if (count < maxParked && cand.length) { cand.sort((p, q) => p.d2 - q.d2);
      for (const s of cand) { if (count >= maxParked || spawned >= 5) break; if (!W.tileAt(s.x, s.z)?.body) continue; const key = randomVehicleKey(hash2(s.i, day, 3)); const flip = hash2(s.i, day, 9) < 0.5 ? Math.PI : 0;
        const v = this.spawn(key, s.x, s.z, s.ang + flip, { asleep: true }); v.parked = s; s.car = v; v.in.handbrake = true; v.touched = false; count++; spawned++; } }
    // when every car is in use and nearer bays are still free, hand back the farthest parked car so the nearer bay can fill on the next pass
    else if (cand.length) { let far = null, fd = 0; for (const v of this.list) if (v.parked && !v.playerDriven && !v.touched) { const d2 = (v.x - px) ** 2 + (v.z - pz) ** 2; if (d2 > fd) { fd = d2; far = v; } } let near = 1e12; for (const s of cand) if (s.d2 < near) near = s.d2; if (far && fd > 110 * 110 && near < fd * 0.3) this.remove(far); }
    // loose abandoned cars far from the player are recycled
    for (let i = this.list.length - 1; i >= 0; i--) { const v = this.list[i]; if (v.loose && !v.playerDriven && !v.keep && v !== this.game.player?.lastVehicle && v.dist2 > 260 * 260) this.remove(v); }
  }
  nearest(x, z, maxD, filter) { let best = null, bd = maxD * maxD; for (const v of this.list) { if (filter && !filter(v)) continue; const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (d < bd) { bd = d; best = v; } } return best; }
  clear() { for (const v of [...this.list]) this.remove(v); for (const s of this.game.world.parking || []) { s.car = null; s.empty = false; } }
}
