// Traffic simulation on the real road graph. Left-hand traffic, lane following, car-following (IDM),
// signals, give-way / stop / roundabout priority, junction reservations, obstacle sensing (player, loose cars,
// pedestrians), panic reactions, parking in and out of car-park bays, crash hand-over to full physics and recovery.
// AI cars normally run in cheap kinematic "rail" mode; anything that hits them turns them into real physics bodies.
import * as THREE from 'three';
import { clamp, damp, mulberry32, angleDiff } from '../core/util.js';
import { F } from '../world/roadgraph.js';
import { randomVehicleKey, ROAD_WEIGHTS } from '../entities/vehicle.js';
import { Character, randomLook } from '../entities/character.js';

const A = { x: 0, z: 0, dx: 0, dz: 0 }, B = { x: 0, z: 0, dx: 0, dz: 0 }, C = { x: 0, z: 0, dx: 0, dz: 0 }, D = { x: 0, z: 0, dx: 0, dz: 0 };
const CLS_W = [3, 2, 3, 2, 2.6, 2.1, 1.3, 0.75, 0.16];
const MAX_BY_QUALITY = { low: 9, medium: 15, high: 22, ultra: 28 };
const _v = new THREE.Vector3(), _fr = new THREE.Frustum(), _m4 = new THREE.Matrix4(), _sph = new THREE.Sphere();
const cross = (ax, az, bx, bz) => ax * bz - az * bx;

// Share of the daily peak by hour (commuter peaks morning and evening, quiet nights).
export function trafficLevel(hour) {
  const pts = [[0, 0.1], [5, 0.08], [6.5, 0.35], [7.6, 0.95], [9, 1], [10, 0.7], [12.5, 0.8], [14, 0.7], [16.3, 0.9], [17.5, 1], [18.8, 0.75], [20.5, 0.45], [23, 0.2], [24, 0.1]];
  for (let i = 1; i < pts.length; i++) if (hour <= pts[i][0]) { const [h0, v0] = pts[i - 1], [h1, v1] = pts[i]; return v0 + (v1 - v0) * (hour - h0) / (h1 - h0); }
  return 0.1;
}

function makeBusts() {
  // a cheap head-and-shoulders driver so cars are visibly occupied
  const out = []; const skins = [0xe8c4a8, 0xd9a886, 0xf0d2bb, 0xb98058, 0xe2b596], hairs = [0x2a1d14, 0x5b3a22, 0x111111, 0x8a6a3c, 0x9a9a98], tops = [0x2c3e50, 0x7a1f25, 0x3d5a40, 0x55524c, 0x1f2f55, 0xb9b3a4];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(); const skin = new THREE.MeshStandardMaterial({ color: skins[i % 5], roughness: 0.8 }), hair = new THREE.MeshStandardMaterial({ color: hairs[(i * 2) % 5], roughness: 0.9 }), top = new THREE.MeshStandardMaterial({ color: tops[i], roughness: 0.9 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.26, 3, 8), top); torso.scale.set(1.25, 1, 0.75); torso.position.y = 0.3; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), skin); head.scale.set(0.92, 1.1, 1); head.position.y = 0.72; g.add(head);
    const hr = new THREE.Mesh(new THREE.SphereGeometry(0.112, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); hr.scale.set(0.94, 1.08, 1.03); hr.position.set(0, 0.735, -0.012); g.add(hr);
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 2, 6), top); arm.position.set(sx * 0.2, 0.36, 0.17); arm.rotation.x = -1.05; g.add(arm); }
    out.push(g);
  }
  return out;
}

class AI {
  constructor(tr, v) {
    this.tr = tr; this.v = v; this.id = v.id; this.edge = null; this.dir = 1; this.lane = 0; this.s = 0; this.s0 = 0; this.s1 = 0; this.speed = 0; this.acc = 0; this.next = null; this.curve = null; this.node = null;
    const r = tr.rng; this.vf = 0.82 + r() * 0.22; this.T = 1.1 + r() * 0.6; this.aMax = clamp(27.78 / v.spec.t100 * 0.62, 1.3, 3.2); this.brave = r();
    this.state = 'drive'; this.wait = 0; this.hornT = 2 + r() * 4; this.lat = 0; this.latT = 0; this.latHold = 0; this.resv = null; this.rb = 0; this.panic = 0; this.sensT = r() * 0.16; this.obsGap = 1e9; this.obsSpeed = 0; this.blockedBy = null; this.stopDone = null;
    this.crashT = 0; this.simT = 0; this.park = null; this.police = false; this.L = v.spec.len; this.hw = v.spec.wid / 2; this.steerVis = 0; this.headPrev = v.heading; this.pullOver = 0; this.stuck = 0; this.x = v.x; this.z = v.z;
  }
}

export class Traffic {
  constructor(game) {
    this.game = game; this.G = game.world.graph; this.cars = []; this.rng = mulberry32(4242); this.spawnT = 1; this.parkT = 4; this.busts = makeBusts(); this.obs = []; this.pedBuf = []; this.enabled = true; this.frame = 0; this.maxOverride = null; this.active = new Set();
    for (const n of this.G.nodes) { n.resv = null; n.resvFrom = -1; n.resvT = 0; }
  }
  get count() { return this.cars.length; }
  target() {
    if (!this.enabled) return 0; if (this.maxOverride != null) return this.maxOverride; const g = this.game, s = g.settings; const base = MAX_BY_QUALITY[s.quality] || 18; const p = g.player; const dC = p ? Math.hypot(p.x, p.z) : 0;
    const area = dC < 800 ? 1 : dC < 1700 ? 0.75 : 0.5; const wet = g.env.isRaining ? 0.9 : 1;
    return Math.round(base * (s.trafficDensity ?? 1) * trafficLevel(g.env.hour) * area * wet + 1.5 * (s.trafficDensity ?? 1));
  }

  // ---------- path geometry ----------
  list(e, dir) { return dir > 0 ? e.vehF : e.vehB; }
  endNode(e, dir) { return this.G.nodes[dir > 0 ? e.b : e.a]; }
  startNode(e, dir) { return this.G.nodes[dir > 0 ? e.a : e.b]; }
  trims(e, dir) { let a = Math.min(this.startNode(e, dir).trim || 0, e.len * 0.45), b = e.len - Math.min(this.endNode(e, dir).trim || 0, e.len * 0.45); if (b < a + 0.5) { a = e.len / 2 - 0.25; b = e.len / 2 + 0.25; } return [a, b]; }
  lanePt(e, dir, lane, s, lat, out) { this.G.lanePoint(e, dir, lane, dir > 0 ? s : e.len - s, out); if (lat) { out.x += out.dz * lat; out.z -= out.dx * lat; } return out; }
  // point at travel distance s along the car's own path (current edge -> junction curve -> next edge)
  pathPoint(ai, s, out) {
    if (s <= ai.s1 || !ai.next) return this.lanePt(ai.edge, ai.dir, ai.lane, s, ai.lat, out);
    const c = ai.curve, d = s - ai.s1;
    if (c && d <= c.len) { let k = 1; while (k < 8 && c.cum[k] < d) k++; const seg = c.cum[k] - c.cum[k - 1] || 1e-6, t = (d - c.cum[k - 1]) / seg; const x0 = c.p[k * 2 - 2], z0 = c.p[k * 2 - 1], x1 = c.p[k * 2], z1 = c.p[k * 2 + 1]; out.dx = (x1 - x0) / seg; out.dz = (z1 - z0) / seg; out.x = x0 + (x1 - x0) * t + out.dz * ai.lat; out.z = z0 + (z1 - z0) * t - out.dx * ai.lat; return out; }
    const n = ai.next; return this.lanePt(n.edge, n.dir, n.lane, n.s0 + d - (c ? c.len : 0), ai.lat, out);
  }
  buildCurve(ai) {
    const n = ai.next; ai.curve = null; ai.turnV = 99; ai.turnRight = false; ai.turnAng = 0; if (!n) return;
    this.lanePt(ai.edge, ai.dir, ai.lane, ai.s1, 0, A); this.lanePt(n.edge, n.dir, n.lane, n.s0, 0, B);
    const dx = B.x - A.x, dz = B.z - A.z, dist = Math.hypot(dx, dz); const dot = A.dx * B.dx + A.dz * B.dz, cr = cross(A.dx, A.dz, B.dx, B.dz); const ang = Math.atan2(Math.abs(cr), dot); ai.turnAng = ang; ai.turnRight = cr > 0.3;
    if (dist < 0.08) return; let cx, cz;
    if (Math.abs(cr) > 0.12) { const a = cross(dx, dz, B.dx, B.dz) / cr, b = cross(A.dx, A.dz, dx, dz) / cr; if (a > 0.15 && b > 0.15 && a < 45 && b < 45) { cx = A.x + A.dx * a; cz = A.z + A.dz * a; } }
    if (cx === undefined) { if (dot < -0.4) { const push = dist * 0.9 + 3.2; cx = (A.x + B.x) / 2 + A.dx * push; cz = (A.z + B.z) / 2 + A.dz * push; } else { cx = (A.x + B.x) / 2; cz = (A.z + B.z) / 2; } }
    const p = new Float32Array(18), cum = new Float32Array(9);
    for (let i = 0; i <= 8; i++) { const t = i / 8, u = 1 - t; p[i * 2] = u * u * A.x + 2 * u * t * cx + t * t * B.x; p[i * 2 + 1] = u * u * A.z + 2 * u * t * cz + t * t * B.z; if (i) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); }
    ai.curve = { p, cum, len: cum[8] }; if (ang > 0.14) { const R = Math.max(2.6, cum[8] / ang); ai.turnV = clamp(Math.sqrt(2.3 * R), 2.2, 30); if (dot < -0.4) ai.turnV = 2.2; }
  }
  chooseNext(ai) {
    const e = ai.edge, node = this.endNode(e, ai.dir), G = this.G; ai.node = node; this.lanePt(e, ai.dir, 0, e.len, 0, A); const hx = A.dx, hz = A.dz;
    const onService = e.cls === 8, onRb = !!(e.flags & F.ROUNDABOUT); let tot = 0; const opts = this._opts || (this._opts = []); opts.length = 0;
    for (const { e: e2, out } of node.edges) {
      if (e2 === e || e2.cls > 8) continue; if (e2.oneway && !out) continue; if (e2.flags & F.DRIVEWAY) continue;
      const dir = out ? 1 : -1; this.lanePt(e2, dir, 0, 0, 0, B); const dot = hx * B.dx + hz * B.dz; if (dot < -0.92 && node.edges.length > 2) continue;
      let w = CLS_W[e2.cls] * (1 + 1.6 * Math.max(0, dot)); if (ai.v.spec.big && (e2.cls > 5 || e2.width < 5.2)) w *= 0.02; const far = G.nodes[out ? e2.b : e2.a];
      if (far.edges.length === 1) w *= (e2.flags & F.AISLE) ? 0.6 : 0.12; if (e2.cls === 8 && !onService) w *= ai.wantPark ? 14 : 1; if (onService && e2.cls < 8) w *= 3;
      if (onRb) { if (e2.flags & F.ROUNDABOUT) w = ai.rb > 7 ? 0.05 : 1; else w = ai.rb > 1 ? 1.5 : 0.7; }
      if (ai.prevEdge === e2) w *= 0.3; opts.push(e2, dir, w); tot += w;
    }
    if (!tot) { ai.next = e.oneway ? null : { edge: e, dir: -ai.dir, lane: 0, s0: 0 }; }
    else { let x = this.rng() * tot, k = 0; for (; k < opts.length - 3; k += 3) { x -= opts[k + 2]; if (x <= 0) break; } const e2 = opts[k], dir = opts[k + 1]; const nl = dir > 0 ? e2.lanesF : e2.lanesB; ai.next = { edge: e2, dir, lane: Math.min(ai.lane, nl - 1), s0: 0 }; }
    if (ai.next) ai.next.s0 = this.trims(ai.next.edge, ai.next.dir)[0];
    this.buildCurve(ai);
  }
  setEdge(ai, e, dir, lane, s) {
    if (ai.edge) { const L = this.list(ai.edge, ai.dir), i = L.indexOf(ai); if (i >= 0) L.splice(i, 1); ai.prevEdge = ai.edge; }
    ai.edge = e; ai.dir = dir; ai.lane = lane; ai.s = s; const t = this.trims(e, dir); ai.s0 = t[0]; ai.s1 = t[1]; this.list(e, dir).push(ai); if (e.flags & F.ROUNDABOUT) ai.rb++; else ai.rb = 0; ai.stopDone = null;
    this.chooseNext(ai);
  }
  release(ai) { const n = ai.resv; if (n) { if (n.resv) { n.resv.delete(ai); if (!n.resv.size) n.resvFrom = -1; } ai.resv = null; } }
  reserve(ai, node) { if (ai.resv === node) return; this.release(ai); (node.resv || (node.resv = new Set())).add(ai); node.resvFrom = ai.edge.id; node.resvT = 0; ai.resv = node; this.active.add(node); }

  // ---------- spawning ----------
  attach(v, e, dir, lane, s, speed) {
    const ai = new AI(this, v); v.ai = ai; v.engineOn = true; v.playerDriven = false; v.in.drive = 0; v.in.steer = 0; v.in.brake = 0; v.in.handbrake = false; ai.speed = speed; this.setEdge(ai, e, dir, lane, s);
    this.seatDriver(v);
    this.cars.push(ai); this.pose(ai, 0.016, true); return ai;
  }
  spawnAt(e, dir, lane, s, opts = {}) {
    const r = this.rng(); let key = opts.key || randomVehicleKey(this.rng(), e.cls <= 5 && e.width >= 5.6 && !(e.flags & F.ROUNDABOUT) ? ROAD_WEIGHTS : undefined); const hour = this.game.env.hour; if (!opts.key && hour > 8 && hour < 17.5 && r < 0.1) key = 'van';
    const taxi = !opts.key && key === 'saloon' && this.rng() < 0.22; this.lanePt(e, dir, lane, s, 0, A);
    const v = this.game.vehicles.spawn(key, A.x, A.z, Math.atan2(A.dx, A.dz), { mode: 'rail', taxi, color: opts.color }); const ai = this.attach(v, e, dir, lane, s, opts.speed ?? Math.min(e.speed * 0.7, 12)); if (key === 'police') ai.police = true; return ai;
  }
  trySpawn(px, pz, force) {
    const g = this.game, W = g.world, G = this.G; const pv = g.player?.vehicle; const fast = pv ? Math.abs(pv.speed) : 0;
    for (let tries = 0; tries < 7; tries++) {
      const ang = this.rng() * Math.PI * 2, rad = force ? 25 + this.rng() * 150 : 85 + this.rng() * 105; let x = px + Math.sin(ang) * rad, z = pz + Math.cos(ang) * rad;
      if (fast > 9 && !force) { const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading); if ((x - px) * fx + (z - pz) * fz < 0 && this.rng() < 0.75) continue; }
      const n = G.nearest(x, z, 45, e => e.cls <= 7 && !(e.flags & F.TUNNEL) && e.len > 14); if (!n) continue; const e = n.edge; if (this.rng() > CLS_W[e.cls] / 3) continue;
      const dir = e.oneway ? 1 : (this.rng() < 0.5 ? 1 : -1); const [s0, s1] = this.trims(e, dir); let s = dir > 0 ? n.s : e.len - n.s; if (s < s0 + 3 || s > s1 - 4) continue;
      const nl = dir > 0 ? e.lanesF : e.lanesB; const lane = Math.floor(this.rng() * nl); this.lanePt(e, dir, lane, s, 0, A); const d = Math.hypot(A.x - px, A.z - pz); if (!force && d < 70) continue;
      if (!force && d < 150 && this.inView(A.x, A.z)) continue; let clear = true; for (const v of g.vehicles.list) if ((v.x - A.x) ** 2 + (v.z - A.z) ** 2 < 15 * 15) { clear = false; break; } if (!clear) continue;
      const p = g.player; if (p && Math.hypot(p.x - A.x, p.z - A.z) < 12) continue;
      return this.spawnAt(e, dir, lane, s, { speed: Math.min(e.speed * 0.75, 13) });
    }
    return null;
  }
  inView(x, z, r = 3) { _sph.center.set(x, 1, z); _sph.radius = r; return _fr.intersectsSphere(_sph); }
  detach(ai, keepVehicle) {
    const i = this.cars.indexOf(ai); if (i >= 0) this.cars.splice(i, 1); if (ai.edge) { const L = this.list(ai.edge, ai.dir), k = L.indexOf(ai); if (k >= 0) L.splice(k, 1); } this.release(ai); const v = ai.v; v.ai = null;
    if (v.driverVis && keepVehicle !== 'driver') { v.vis.body.remove(v.driverVis); v.driverVis.userData.char?.dispose?.(); v.driverVis = null; }
    if (!keepVehicle) this.game.vehicles.remove(v);
  }
  clear() { for (const ai of this.cars.slice()) this.detach(ai, false); this.cars.length = 0; for (const n of this.G.nodes) { n.resv = null; n.resvFrom = -1; } }

  // The player pulled the driver out.
  onJacked(v, player) {
    const ai = v.ai; if (!ai) return; const wasRail = v.mode === 'rail'; this.detach(ai, true); if (wasRail) v.setMode('sim'); v.loose = true; v.stolen = true; v.in.drive = 0; v.in.brake = 1;
    v.doorWorld(0, _v); this.game.peds?.spawnAt?.(_v.x, _v.z, { flee: true, fromX: player.x, fromZ: player.z, role: ai.police ? 'police' : undefined });
    this.game.audio.playOneShot('npc_shout', { position: _v, volume: 0.8 }); this.game.onCrime?.('carjack', v.pos, 1);
  }
  // Something frightening happened nearby.
  alarm(x, z, radius, kind) {
    for (const ai of this.cars) { const d = Math.hypot(ai.x - x, ai.z - z); if (d > radius) continue; if (kind === 'siren') { ai.pullOver = 4; continue; } ai.panic = Math.max(ai.panic, 5 + this.rng() * 5); ai.panicFlee = ai.brave > 0.35 || d > 14; }
  }

  // ---------- per-frame ----------
  update(dt) {
    const g = this.game, p = g.player; if (!p) return; const px = p.x, pz = p.z; this.frame++;
    _m4.multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_m4);
    // population
    this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnT = 0.35; if (this.cars.length < this.target()) this.trySpawn(px, pz, false); }
    this.parkT -= dt; if (this.parkT <= 0) { this.parkT = 6 + this.rng() * 8; this.tryPullOut(px, pz); }
    // obstacles that are not rail traffic: physics vehicles, the player on foot, pedestrians
    const obs = this.obs; obs.length = 0;
    for (const v of g.vehicles.list) { if (v.mode === 'rail' || (v.parked && !v.touched)) continue; if ((v.x - px) ** 2 + (v.z - pz) ** 2 > 260 * 260) continue; const fx = Math.sin(v.heading), fz = Math.cos(v.heading), h = (v.spec.len - v.spec.wid) / 2; const sp = v.speed || 0; obs.push(v.x + fx * h, v.z + fz * h, v.spec.wid / 2, fx * sp, fz * sp, v, v.x - fx * h, v.z - fz * h, v.spec.wid / 2, fx * sp, fz * sp, v); }
    if (p.state !== 'driving' && p.state !== 'dead') obs.push(p.x, p.z, 0.4, 0, 0, p);
    for (const L of g.family || []) if (L.onFoot) obs.push(L.x, L.z, 0.6, 0, 0, L);   // drivers give a small child a wide berth
    if (g.peds?.near) { const buf = this.pedBuf; buf.length = 0; g.peds.near(px, pz, 150, buf); for (const q of buf) if (!q.down) obs.push(q.x, q.z, 0.34, 0, 0, q); }
    for (const n of this.active) { if (n.resv && n.resv.size) n.resvT += dt; else this.active.delete(n); }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const ai = this.cars[i]; const v = ai.v; if (v.disposed || v.ai !== ai) { this.detach(ai, true); continue; }
      const d2 = (ai.x - px) ** 2 + (ai.z - pz) ** 2;
      if (d2 > 245 * 245 || (d2 > 175 * 175 && !this.inView(ai.x, ai.z, 4) && this.rng() < 0.02) || (ai.stuck > 28 && (d2 > 90 * 90 || !this.inView(ai.x, ai.z, 4)))) { this.detach(ai, false); continue; }
      if (ai.state === 'drive') this.drive(ai, dt, d2); else if (ai.state === 'crashed' || ai.state === 'sim') this.simDrive(ai, dt); else if (ai.state === 'parkIn' || ai.state === 'parkOut') this.parkMove(ai, dt);
    }
  }

  leaderGap(ai) {
    // nearest car ahead in the same lane chain; returns gap (bumper to bumper) and leader speed in this.ldSpeed
    let best = 1e9, bs = 0; const L = this.list(ai.edge, ai.dir), multi = (ai.dir > 0 ? ai.edge.lanesF : ai.edge.lanesB) > 1;
    for (const o of L) { if (o === ai || o.s <= ai.s) continue; if (multi && o.lane !== ai.lane && Math.abs(o.lat) < 0.5 && Math.abs(ai.lat) < 0.5) continue; const gap = o.s - ai.s - (o.L + ai.L) / 2; if (gap < best) { best = gap; bs = o.speed; } }
    const n = ai.next; if (n && best > 60) { const rest = ai.s1 - ai.s + (ai.curve ? ai.curve.len : 0); if (rest < 70) for (const o of this.list(n.edge, n.dir)) { if (o === ai) continue; const gap = rest + (o.s - n.s0) - (o.L + ai.L) / 2; if (gap > -ai.L && gap < best) { best = Math.max(gap, 0.1); bs = o.speed; } } }
    this.ldSpeed = bs; return best;
  }
  // may this car enter the junction at the end of its edge?
  junctionStop(ai, dStop) {
    const node = ai.node, e = ai.edge, G = this.G; if (!ai.next) return dStop < 40; if (node.edges.length < 3 && !node.signal) return false; if (ai.resv === node) return false; if (dStop < -2.5) { this.reserve(ai, node); return false; }
    if (dStop > Math.max(22, ai.speed * ai.speed / 3 + 10)) return false; const panicRun = ai.panic > 0 && ai.panicFlee;
    if (node.signal && !panicRun) { const st = G.signalState(node, e); if (st === 'r') return true; if (st === 'a' && dStop > ai.speed * ai.speed / 6 + 1) return true; }
    const yielding = !node.signal && node.yieldEdges && node.yieldEdges.has(e.id); const ctrl = ai.dir > 0 ? e.cb : e.ca;
    if (ctrl === 2 && ai.stopDone !== node && !panicRun) { if (dStop < 1.2 && ai.speed < 0.35) ai.stopDone = node; else return true; }
    if (node.resv && node.resv.size && node.resvFrom !== e.id) { if (node.resvT > 9) { for (const o of node.resv) o.resv = null; node.resv.clear(); node.resvFrom = -1; } else return true; }
    if (dStop > 14) return false;
    // cross traffic we must give way to, and oncoming traffic when turning right across it
    if ((yielding || ai.turnRight) && !panicRun) {
      this.lanePt(e, ai.dir, 0, e.len, 0, A); const hx = A.dx, hz = A.dz; const rbEntry = yielding && !(e.flags & F.ROUNDABOUT) && node.edges.some(q => q.e.flags & F.ROUNDABOUT);
      for (const { e: e2, out } of node.edges) {
        if (e2 === e || e2.cls > 8) continue; const dir2 = out ? -1 : 1; if (e2.oneway && dir2 < 0) continue; if (rbEntry && !(e2.flags & F.ROUNDABOUT)) continue;
        const other = node.yieldEdges && node.yieldEdges.has(e2.id); this.lanePt(e2, dir2, 0, e2.len, 0, B); const dot = hx * B.dx + hz * B.dz; const oncoming = dot < -0.6;
        if (yielding ? (other && !rbEntry && !(oncoming && ai.turnRight)) : !(oncoming && ai.turnRight)) continue;
        for (const o of this.list(e2, dir2)) { const dist = o.s1 - o.s; if (dist < -1 || dist > 46) continue; if (o.speed < 0.6 && dist > 7) continue; if (o.next && o.turnAng > 0.5 && rbEntry === false && o.next.edge === e) continue; const t = dist / Math.max(o.speed, 2.5); if (t < 3.6) return true; }
      }
      // the player's car coming through
      const pv = this.game.player?.vehicle; if (pv && Math.abs(pv.speed) > 3) { const dx = node.x - pv.x, dz = node.z - pv.z, d = Math.hypot(dx, dz); if (d < 34 && d > 3) { const fx = Math.sin(pv.heading) * Math.sign(pv.speed), fz = Math.cos(pv.heading) * Math.sign(pv.speed); if ((dx * fx + dz * fz) / d > 0.8 && fx * hx + fz * hz < 0.7 && d / Math.abs(pv.speed) < 3.2) return true; } }
    }
    // do not block the junction: need room on the exit
    const n = ai.next; for (const o of this.list(n.edge, n.dir)) if (o !== ai && o.s - n.s0 < o.L / 2 + ai.L + 1.5 && o.speed < 1.2) return true;
    if (dStop < 3.5) this.reserve(ai, node); return false;
  }
  sense(ai) {
    // sample the path ahead and look for anything in the corridor
    const look = clamp(ai.speed * 2.3 + 8, 9, 34), step = 2.6; let best = 1e9, bs = 0, who = null; const obs = this.obs, half = ai.L / 2; const x0 = ai.x, z0 = ai.z, R = look + 6;
    const near = this._near || (this._near = []); near.length = 0;
    for (let i = 0; i < obs.length; i += 6) { const dx = obs[i] - x0, dz = obs[i + 1] - z0; if (dx * dx + dz * dz < R * R && obs[i + 5] !== ai.v) near.push(i); }
    const cars = this._nearCars || (this._nearCars = []); cars.length = 0;
    for (const o of this.cars) { if (o === ai || o.state === 'crashed' || o.state === 'sim') continue; if (o.state === 'drive') { if (o.edge === ai.edge) continue; if (ai.next && o.edge === ai.next.edge && o.dir !== ai.next.dir) continue; if (o.next && o.next.edge === ai.edge && o.next.dir !== ai.dir && o.s < o.s1) continue; } const dx = o.x - x0, dz = o.z - z0; if (dx * dx + dz * dz < R * R) cars.push(o); }
    if (near.length || cars.length) {
      for (let d = half + 0.6; d < half + look; d += step) {
        this.pathPoint(ai, ai.s + d, D); const gap = d - half;
        for (const i of near) { const r = obs[i + 2] + ai.hw + 0.22; const dx = obs[i] - D.x, dz = obs[i + 1] - D.z; if (dx * dx + dz * dz < r * r) { const g2 = gap - obs[i + 2] * 0.9; if (g2 < best) { best = g2; bs = Math.max(0, obs[i + 3] * D.dx + obs[i + 4] * D.dz); who = obs[i + 5]; } } }
        for (const o of cars) { const r = o.hw + ai.hw + 0.25; for (const k of [-0.28, 0.28]) { const ox = o.x + Math.sin(o.v.heading) * o.L * k - D.x, oz = o.z + Math.cos(o.v.heading) * o.L * k - D.z; if (ox * ox + oz * oz < r * r) { if (o.blockedBy === ai && ai.id < o.id) continue; const g2 = gap - o.hw; if (g2 < best) { best = g2; bs = Math.max(0, o.speed * (Math.sin(o.v.heading) * D.dx + Math.cos(o.v.heading) * D.dz)); who = o; } } } }
        if (best < 1e8) break;
      }
    }
    ai.obsGap = best; ai.obsSpeed = bs; ai.blockedBy = who instanceof AI ? who : null; ai.obsWho = who;
    // a reckless player bearing down on us
    const pv = this.game.player?.vehicle; if (pv && pv.playerDriven) { const dx = pv.x - x0, dz = pv.z - z0, d = Math.hypot(dx, dz); if (d < 26 && d > 2) { const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading); const closing = -(dx * fx + dz * fz) / d * pv.speed + (dx * Math.sin(ai.v.heading) + dz * Math.cos(ai.v.heading)) / d * ai.speed; const aim = Math.abs(cross(fx, fz, -dx / d, -dz / d)) * d; if (closing > 11 && aim < 2.2 && d / closing < 1.5) { if (ai.hornT <= 0) { ai.v.hornAt(); ai.hornT = 3; } ai.latT = 1.1; ai.latHold = 1.6; ai.scare = 0.8; } } }
  }
  drive(ai, dt, d2) {
    const v = ai.v, e = ai.edge; ai.hornT -= dt; if (ai.panic > 0) ai.panic -= dt; if (ai.pullOver > 0) ai.pullOver -= dt; if (ai.scare > 0) ai.scare -= dt;
    // crash hand-over: a physics body is overlapping us
    if (d2 < 120 * 120 && this.touching(ai)) return;
    ai.sensT -= dt; if (ai.sensT <= 0) { ai.sensT = d2 < 90 * 90 ? 0.14 : 0.3; this.sense(ai); } else if (ai.obsGap < 1e8) ai.obsGap -= (ai.speed - ai.obsSpeed) * dt;
    // desired speed: road limit, personality, bends, the turn ahead
    let v0 = Math.min(e.speed * ai.vf, v.vmax * 0.92); if (e.cls === 8) v0 = Math.min(v0, 5.5); if (this.game.env.isRaining) v0 *= 0.9; if (ai.panic > 0) v0 = ai.panicFlee ? v0 * 1.45 + 3 : 0.01; if (ai.pullOver > 0) { v0 *= 0.35; ai.latT = 0.9; ai.latHold = 0.5; }
    if (ai.scare > 0) v0 = Math.min(v0, 2);
    const half = ai.L / 2, dEnd = ai.s1 - ai.s; if (ai.next && ai.turnV < 90) v0 = Math.min(v0, Math.sqrt(ai.turnV * ai.turnV + 2 * 1.9 * Math.max(0, dEnd - 1)));
    { const k0 = e.n; if (k0 > 2 && e.cls >= 4) { // bends inside the edge
      const sA = ai.dir > 0 ? ai.s : e.len - ai.s; for (let k = 1; k < k0 - 1; k++) { const dd = (e.cum[k] - sA) * ai.dir; if (dd < -3 || dd > 34) continue; const ax = e.px[k] - e.px[k - 1], az = e.pz[k] - e.pz[k - 1], bx = e.px[k + 1] - e.px[k], bz = e.pz[k + 1] - e.pz[k]; const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); const an = Math.abs(Math.atan2(cross(ax, az, bx, bz), ax * bx + az * bz)); if (an < 0.16) continue; const R = Math.max(3, Math.min(la, lb) * 0.6 / Math.tan(an / 2)); const vb = Math.sqrt(2.6 * R); v0 = Math.min(v0, Math.sqrt(vb * vb + 2 * 1.9 * Math.max(0, dd))); } } }
    // gaps: leader, junction stop line, sensed obstacle
    let gap = this.leaderGap(ai), gs = this.ldSpeed, s0 = 2.1; const dStop = ai.s1 - 0.8 - (ai.s + half); let reason = 0;
    if (ai.obsGap < gap) { gap = ai.obsGap; gs = ai.obsSpeed; reason = 2; }
    if (ai.s <= ai.s1 + 0.01 && this.junctionStop(ai, dStop)) { const g2 = Math.max(dStop, 0.02) + 0.5; if (g2 < gap) { gap = g2; gs = 0; s0 = 0.5; reason = 1; } }
    const vv = ai.speed, dv = vv - gs; const sStar = s0 + Math.max(0, vv * ai.T * (reason === 1 ? 0.25 : 1) + vv * dv / (2 * Math.sqrt(ai.aMax * 2.6)));
    let acc = ai.aMax * (1 - Math.pow(vv / Math.max(v0, 0.1), 4) - (gap < 1e8 ? (sStar / Math.max(gap, 0.05)) ** 2 : 0)); acc = clamp(acc, -8.5, ai.aMax); if (gap < 0.25) acc = Math.min(acc, -6);
    ai.acc = damp(ai.acc, acc, 14, dt); ai.speed = Math.max(0, vv + acc * dt); if (ai.speed < 0.05 && acc <= 0) ai.speed = 0;
    // waiting, horns, going round a blockage
    if (ai.speed < 0.3) { ai.wait += dt; if (reason !== 1 || ai.wait > 40) ai.stuck += dt; } else { ai.wait = 0; ai.stuck = Math.max(0, ai.stuck - dt * 3); }
    if (reason === 2 && ai.wait > 3.5 && ai.hornT <= 0 && d2 < 70 * 70) { v.hornAt(); ai.hornT = 4 + this.rng() * 7; }
    if (reason === 2 && ai.wait > 5 && ai.latHold <= 0 && !(ai.obsWho instanceof AI) && ai.s < ai.s1 - 6 && ai.s > ai.s0 + 2) { if (this.canOvertake(ai)) { ai.latT = -(ai.hw * 2 + 0.9); ai.latHold = 7; } }
    if (ai.latHold > 0) { ai.latHold -= dt; if (ai.latHold <= 0) ai.latT = 0; } ai.lat = damp(ai.lat, ai.latT, ai.latT === 0 ? 1.1 : 1.6, dt); if (Math.abs(ai.lat) < 0.01 && ai.latT === 0) ai.lat = 0;
    // advance along the path
    ai.s += ai.speed * dt; const cl = ai.curve ? ai.curve.len : 0;
    if (ai.s > ai.s1 + cl) { const n = ai.next; if (!n) { this.detach(ai, false); return; } const over = ai.s - ai.s1 - cl; const node = ai.node; this.setEdge(ai, n.edge, n.dir, n.lane, n.s0 + over); ai.leaving = node; }
    if (ai.leaving && ai.s > ai.s0 + half + 1) { if (ai.resv === ai.leaving) this.release(ai); ai.leaving = null; }
    // car parks: maybe take a free bay
    if ((ai.edge.flags & F.AISLE) && ai.speed < 6 && ai.speed > 0.5 && (this.frame + ai.id) % 24 === 0 && !ai.police && !v.spec.big) this.tryPark(ai);
    this.pose(ai, dt, false);
  }
  canOvertake(ai) {
    const e = ai.edge; if (e.oneway && e.lanesF < 2 && e.width < 5.2) return false; for (const o of this.list(e, -ai.dir)) { const gapS = (e.len - o.s) - ai.s; if (gapS > -6 && gapS < 55) return false; }
    const pv = this.game.player?.vehicle; return !(pv && Math.hypot(pv.x - ai.x, pv.z - ai.z) < 9 && Math.abs(pv.speed) > 2);
  }
  pose(ai, dt, snap) {
    const v = ai.v; this.pathPoint(ai, ai.s - 1.25, A); this.pathPoint(ai, ai.s + 1.35, B); const x = (A.x + B.x) / 2, z = (A.z + B.z) / 2; const h = Math.atan2(B.x - A.x, B.z - A.z);
    const dh = snap ? 0 : angleDiff(ai.headPrev, h); ai.headPrev = h; const steer = ai.speed > 0.4 && dt > 0 ? clamp(dh / dt * v.spec.wb / Math.max(ai.speed, 1), -0.6, 0.6) : 0; ai.steerVis = damp(ai.steerVis, steer, 10, dt);
    ai.x = x; ai.z = z; v.railPose(x, z, h, ai.speed, ai.steerVis, ai.acc, dt);
    const night = this.game.env.night; v.lightsOn = night > 0.3 || this.game.env.isRaining;
  }
  touching(ai) {
    const v = ai.v, obs = this.obs; for (let i = 0; i < obs.length; i += 6) { const o = obs[i + 5]; if (!o || o.kind !== 'vehicle' || o === v) continue; const dx = obs[i] - ai.x, dz = obs[i + 1] - ai.z; if (dx * dx + dz * dz > 25) continue;
      if (!v.hitsPoint(obs[i], obs[i + 1], obs[i + 2] + 0.14)) continue; const rvx = obs[i + 3] - Math.sin(v.heading) * ai.speed, rvz = obs[i + 4] - Math.cos(v.heading) * ai.speed; const rel = Math.hypot(rvx, rvz); if (rel < 1.3) { ai.obsGap = Math.min(ai.obsGap, 0.1); ai.obsSpeed = 0; continue; }
      this.crash(ai, o, rel); return true; }
    return false;
  }
  crash(ai, other, rel) {
    const v = ai.v; const L = this.list(ai.edge, ai.dir), k = L.indexOf(ai); if (k >= 0) L.splice(k, 1); this.release(ai); v.setMode('sim'); v.in.drive = 0; v.in.brake = 1; v.in.steer = 0; ai.state = 'crashed'; ai.crashT = 2 + this.rng() * 3.5 + Math.min(4, rel * 0.3); ai.simT = 0; ai.speed = 0;
    if (other === this.game.player?.vehicle) { this.game.onTrafficHit?.(v, rel); if (rel > 5) this.game.onCrime?.('ram', v.pos, clamp(rel / 14, 0.2, 1)); if (ai.hornT <= 0 && rel < 8) { v.hornAt(); ai.hornT = 3; } }
    this.alarm(ai.x, ai.z, rel > 8 ? 26 : 0, 'crash');
  }
  // Physics-mode driving after a knock: wait, then steer back to the lane and return to rail mode.
  simDrive(ai, dt) {
    const v = ai.v; ai.x = v.x; ai.z = v.z; ai.speed = Math.abs(v.speed); if (v.playerDriven) return; ai.stuck = 0;
    if (v.health < 0.12 || v.upY < 0.45 || v.sinking || v.y < -2) { this.abandon(ai); return; }
    if (ai.state === 'crashed') { ai.crashT -= dt; v.in.drive = 0; v.in.brake = 1; if (ai.crashT <= 0) { ai.state = 'sim'; ai.simT = 0; } return; }
    ai.simT += dt; if (ai.simT > 45) { this.abandon(ai); return; }
    const n = this.G.nearest(v.x, v.z, 30, e => e.cls <= 8); if (!n) { this.abandon(ai); return; } const e = n.edge; const fx = Math.sin(v.heading), fz = Math.cos(v.heading); let dir = e.oneway ? 1 : ((n.dx * fx + n.dz * fz) >= 0 ? 1 : -1);
    const s = dir > 0 ? n.s : e.len - n.s; this.lanePt(e, dir, 0, Math.min(e.len, s + 7 + ai.speed), 0, A); const want = Math.atan2(A.x - v.x, A.z - v.z); const err = angleDiff(v.heading, want); this.lanePt(e, dir, 0, s, 0, B); const lat = Math.hypot(B.x - v.x, B.z - v.z); const hErr = Math.abs(angleDiff(v.heading, Math.atan2(B.dx, B.dz)));
    // anything in the way?
    let blocked = false; for (let i = 0; i < this.obs.length; i += 6) { if (this.obs[i + 5] === v) continue; const dx = this.obs[i] - v.x, dz = this.obs[i + 1] - v.z; const f = dx * fx + dz * fz, l = Math.abs(dx * fz - dz * fx); if (f > 0 && f < 7 + ai.speed && l < 1.6) { blocked = true; break; } }
    if (Math.abs(err) > 1.9 && ai.speed < 2.5) { v.in.steer = -Math.sign(err); v.in.drive = blocked ? 0 : -0.5; v.in.brake = 0; } // facing the wrong way: back round
    else { v.in.steer = clamp(err * 1.7, -1, 1); const tgt = blocked ? 0 : 5.5; v.in.drive = v.speed < tgt ? 0.5 : 0; v.in.brake = blocked || v.speed > tgt + 2 ? 0.7 : 0; }
    let tow = false; if (ai.simT > 14 && v.upY > 0.97 && s > 6 && s < e.len - 8) { const pl = this.game.player, pd = pl ? Math.hypot(pl.x - v.x, pl.z - v.z) : 999; if (pd > 30 || ai.simT > 26) { tow = lat < 6; for (let i = 0; i < this.obs.length && tow; i += 6) { if (this.obs[i + 5] === v) continue; if (Math.hypot(this.obs[i] - B.x, this.obs[i + 1] - B.z) < 5.2) tow = false; } if (pl && pl.vehicle && Math.hypot(pl.vehicle.x - B.x, pl.vehicle.z - B.z) < 6) tow = false; } }
    if (tow || (lat < 0.9 && hErr < 0.22 && v.speed > 1 && v.upY > 0.97 && !blocked)) { const [s0, s1] = this.trims(e, dir); if (s > s0 + 1 && s < s1 - 4) { ai.speed = Math.max(0, v.speed); v.in.drive = 0; v.in.steer = 0; v.setMode('rail'); ai.state = 'drive'; ai.edge = null; ai.lat = 0; ai.latT = 0; ai.obsGap = 1e9; ai.headPrev = v.heading; this.setEdge(ai, e, dir, 0, s); } }
  }
  abandon(ai) { const v = ai.v; this.detach(ai, true); v.loose = true; v.in.drive = 0; v.in.brake = 1; v.in.handbrake = true; v.engineOn = false; if (!v.sinking && v.upY > 0.3) { v.doorWorld(0, _v); this.game.peds?.spawnAt?.(_v.x, _v.z, { flee: v.health < 0.3 }); } }

  // A seated driver: one of the real crowd characters in its far-detail form, posed once (no per-frame animation).
  // Falls back to the old head-and-shoulders figure if the character files did not load.
  seatDriver(v) {
    if (v.driverVis) return; let g = null;
    try { const c = new Character(randomLook(mulberry32(v.id * 7919 + 13), 'shopper')); if (c.rigged) { c.sit = 1; c.speed = 0; c.setLod?.(1); v.seatLocal(0, _v); c.group.position.set(_v.x, _v.y - c.hipY, _v.z); c.group.rotation.set(0, 0, 0); c.update(0.016, true); c.group.traverse(o => { if (o.isMesh) o.castShadow = false; }); g = c.group; g.userData.char = c; } else c.dispose?.(); } catch (e) { g = null; }
    if (!g) { g = this.busts[v.id % this.busts.length].clone(); v.seatLocal(0, _v); g.position.set(_v.x, _v.y - 0.05, _v.z - 0.02); }
    v.vis.body.add(g); v.driverVis = g;
  }
  // ---------- parking ----------
  tryPark(ai) {
    const W = this.game.world; if (!W.parking) return; this.pathPoint(ai, ai.s + 5.5, A); let best = null, bd = 7.2 * 7.2;
    for (const sp of W.parking) { if (sp.car || sp.resv || sp.drive) continue; const d = (sp.x - A.x) ** 2 + (sp.z - A.z) ** 2; if (d < bd) { bd = d; best = sp; } } if (!best || this.rng() < 0.3) return;
    const v = ai.v; const L = this.list(ai.edge, ai.dir), k = L.indexOf(ai); if (k >= 0) L.splice(k, 1); this.release(ai); best.resv = true;
    let h = best.ang; if (Math.abs(angleDiff(v.heading, h)) > Math.PI / 2) h += Math.PI; ai.park = { sp: best, t: 0, T: 3.4, x0: ai.x, z0: ai.z, h0: v.heading, x1: best.x, z1: best.z, h1: v.heading + angleDiff(v.heading, h), mx: A.x, mz: A.z }; ai.state = 'parkIn';
  }
  tryPullOut(px, pz) {
    if (this.cars.length >= this.target()) return; const g = this.game; const cand = g.vehicles.list.filter(v => v.parked && !v.parked.drive && !v.touched && !v.ai && v.mode === 'sim' && !v.spec.big && v.dist2 > 28 * 28 && v.dist2 < 130 * 130 && v !== g.player?.lastVehicle && !v.keep); if (!cand.length) return;
    const v = cand[Math.floor(this.rng() * cand.length)]; const n = this.G.nearest(v.x, v.z, 9, e => e.cls <= 8 && !(e.flags & F.TUNNEL)); if (!n || n.d < 1.5) return; const e = n.edge; const dir = e.oneway ? 1 : (this.rng() < 0.5 ? 1 : -1); const [s0, s1] = this.trims(e, dir); let s = (dir > 0 ? n.s : e.len - n.s) + 4.5; if (s < s0 + 1 || s > s1 - 3) return;
    this.lanePt(e, dir, 0, s, 0, A); for (const o of this.cars) if (Math.hypot(o.x - A.x, o.z - A.z) < 14) return; const sp = v.parked; sp.car = null; v.parked = null; v.setMode('rail'); v.in.handbrake = false;
    const ai = new AI(this, v); v.ai = ai; v.engineOn = true; ai.edge = null; ai.pe = { e, dir, s }; const h1 = Math.atan2(A.dx, A.dz); const fx = Math.sin(v.heading), fz = Math.cos(v.heading); const fwd = (A.x - v.x) * fx + (A.z - v.z) * fz > 0;
    ai.park = { sp: null, t: 0, T: 4, x0: v.x, z0: v.z, h0: v.heading, x1: A.x, z1: A.z, h1: v.heading + angleDiff(v.heading, h1), mx: v.x + fx * (fwd ? 3.4 : -3.4), mz: v.z + fz * (fwd ? 3.4 : -3.4), rev: !fwd }; ai.state = 'parkOut'; ai.x = v.x; ai.z = v.z;
    this.seatDriver(v); this.cars.push(ai);
  }
  parkMove(ai, dt) {
    const p = ai.park, v = ai.v; if (ai.state === 'parkOut' && p.t < 0.05) { for (let i = 0; i < this.obs.length; i += 6) if (Math.hypot(this.obs[i] - p.mx, this.obs[i + 1] - p.mz) < 3.2) return; for (const o of this.cars) if (o !== ai && o.state === 'drive' && o.speed > 0.5 && Math.hypot(o.x - p.x1, o.z - p.z1) < 12) return; } // wait for a gap
    p.t += dt / p.T; const t = Math.min(1, p.t), u = t * t * (3 - 2 * t), w = 1 - u; const x = w * w * p.x0 + 2 * w * u * p.mx + u * u * p.x1, z = w * w * p.z0 + 2 * w * u * p.mz + u * u * p.z1; const h = p.h0 + (p.h1 - p.h0) * (ai.state === 'parkOut' ? clamp((u - 0.35) / 0.65, 0, 1) : clamp(u / 0.75, 0, 1));
    const sp = Math.hypot(x - ai.x, z - ai.z) / Math.max(dt, 1e-3) * (p.rev && u < 0.4 ? -1 : 1); ai.x = x; ai.z = z; ai.speed = Math.abs(sp); v.railPose(x, z, h, sp, 0, 0, dt); if (t < 1) return;
    if (ai.state === 'parkIn') { const s = p.sp; this.detach(ai, true); s.resv = false; v.setMode('sim'); v.teleport(s.x, s.z, h); v.body.sleep(); v.parked = s; s.car = v; v.in.handbrake = true; v.touched = false; v.engineOn = false; v.lightsOn = false; v.loose = false; this.game.peds?.spawnAt?.(v.doorWorld(0, _v).x, _v.z, {}); }
    else { ai.state = 'drive'; ai.speed = 2; ai.headPrev = h; this.setEdge(ai, ai.pe.e, ai.pe.dir, 0, ai.pe.s); }
  }
}
