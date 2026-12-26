// AI driver for physics-mode vehicles: Meath Patrol pursuit units, mission chasers and fleeing cars.
// Follows the road graph when the target is far or out of sight and drives directly at close range.
import { clamp, angleDiff } from '../core/util.js';
import { GROUPS } from '../physics/physics.js';

const LP = { x: 0, z: 0, dx: 0, dz: 0 };

export class Driver {
  constructor(game, v, o = {}) {
    this.game = game; this.v = v; this.mode = 'idle'; this.target = null; this.gx = v.x; this.gz = v.z; this.maxSpeed = o.maxSpeed ?? 30; this.style = o.style || 'tail'; this.care = o.care ?? 1;
    this.poly = null; this.pi = 0; this.routeT = 0; this.stuckT = 0; this.revT = 0; this.revSteer = 0; this.flipT = 0; this.losT = 0; this.los = false; this.dead = false; this.arrived = false; this.onArrive = null; this.stopDist = 6; this.fleeT = 0; this.dist = 1e9; this.blockT = 0; this.avoid = 0; this.lat = 1.2; this.latWant = 1.2; this.half = 3.2; this.cx = v.x; this.cz = v.z; this.rdx = 0; this.rdz = 1; this.turnT = 0; this.follow = -1; this.passT = 0; this.passLat = 0; this.bendV = 99; this.leftSoon = 0; this.kturn = false; this._bd = 0; this.offT = 0; this.waitT = 0;
    v.engineOn = v.health > 0; v.in.handbrake = false; v.playerDriven = false;
  }
  goTo(x, z, o = {}) { this.mode = 'goto'; this.gx = x; this.gz = z; this.stopDist = o.stopDist ?? 6; this.onArrive = o.onArrive || null; this.arrived = false; this.poly = null; this.routeT = 0; if (o.maxSpeed) this.maxSpeed = o.maxSpeed; return this; }
  chase(target, o = {}) { this.mode = 'chase'; this.target = target; if (o.style) this.style = o.style; this.poly = null; this.routeT = 0; return this; }
  flee(from, o = {}) { this.mode = 'flee'; this.target = from; this.poly = null; this.routeT = 0; this.fleeT = 0; if (o.maxSpeed) this.maxSpeed = o.maxSpeed; return this; }
  stop() { this.mode = 'idle'; return this; }
  targetPos(out) { const t = this.target; if (t.kind === 'vehicle') { out.x = t.x; out.z = t.z; out.v = t; } else if (t.vehicle && (t.state === 'driving' || t.kind === 'actor')) { out.x = t.vehicle.x; out.z = t.vehicle.z; out.v = t.vehicle; } else { out.x = t.x; out.z = t.z; out.v = null; } return out; }
  reroute(tx, tz) {
    const G = this.game.world.graph, v = this.v; const r = G.routePoints(v.x, v.z, tx, tz); this.poly = r ? G.routePolyline(r, v.x, v.z, tx, tz) : [v.x, v.z, tx, tz]; this.pi = 0;
  }
  // point a given distance ahead along the route's centre line, with the road direction there (left of it is (dz, -dx))
  ahead(dist, out) {
    const p = this.poly, v = this.v; let i = this.pi, bd = 1e9; for (let k = this.pi; k < Math.min(p.length / 2 - 1, this.pi + 6); k++) { const ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3]; const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1; const t = clamp(((v.x - ax) * ex + (v.z - az) * ez) / l2, 0, 1); const d = (ax + ex * t - v.x) ** 2 + (az + ez * t - v.z) ** 2; if (d < bd) { bd = d; i = k; this._t = t; } }
    this.pi = i; this._bd = bd; let rem = dist, k = i, t = this._t;
    for (; k < p.length / 2 - 1; k++) { const ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3]; const l = Math.hypot(bx - ax, bz - az) || 1e-3; const left = l * (1 - t); if (rem <= left) { const u = t + rem / l; out.dx = (bx - ax) / l; out.dz = (bz - az) / l; out.x = ax + (bx - ax) * u; out.z = az + (bz - az) * u; return rem; } rem -= left; t = 0; }
    out.x = p[p.length - 2]; out.z = p[p.length - 1]; out.dx = 0; out.dz = 0; return -1;
  }
  // Upcoming bends on the route: the speed to hold now so each one can be braked for in time, and the sharpest left turn close by.
  bends() {
    const p = this.poly; this.bendV = 99; this.leftSoon = 0; if (!p) return; const n = p.length / 2; let k = this.pi, d = 0, ph = null; const D = [], Tn = [];
    for (; k < n - 1 && d < 75; k++) { const ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3]; const l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue; const h = Math.atan2(bx - ax, bz - az); if (ph !== null) { D.push(d); Tn.push(angleDiff(ph, h)); } ph = h; d += k === this.pi ? l * (1 - (this._t || 0)) : l; }
    for (let j = 0; j < D.length; j++) { let sum = 0; for (let i = j; i < D.length && D[i] - D[j] < 7; i++) sum += Tn[i]; const b = Math.abs(sum); if (b < 0.3) continue; const vc = Math.max(3, 9.5 - 4.4 * b); const lim = Math.sqrt(vc * vc + 2 * 2.4 * Math.max(0, D[j] - 6)); if (lim < this.bendV) this.bendV = lim; if (sum > 0.35 && D[j] < 14) this.leftSoon = Math.max(this.leftSoon, sum); }
  }
  update(dt) {
    const g = this.game, v = this.v, I = v.in; if (this.dead || v.disposed) return; if (v.health <= 0 || v.sinking) { this.dead = true; I.drive = 0; I.brake = 1; return; }
    if (v.upY < 0.35) { this.flipT += dt; I.drive = 0; if (this.flipT > 3.5) this.dead = true; return; } this.flipT = 0; v.engineOn = true;
    if (this.mode === 'idle') { I.drive = 0; I.steer = 0; I.brake = Math.abs(v.speed) > 0.3 ? 0.8 : 0; I.handbrake = Math.abs(v.speed) < 0.3; return; } I.handbrake = false;
    const sp = v.speed, asp = Math.abs(sp); let tx = this.gx, tz = this.gz, want = this.maxSpeed, aimX, aimZ, direct = false, tv = null;
    if (this.mode === 'chase') { const T = this.targetPos(TP); tx = T.x; tz = T.z; tv = T.v; }
    if (this.mode === 'flee') { this.fleeT -= dt; const T = this.targetPos(TP); if (this.fleeT <= 0 || Math.hypot(this.gx - v.x, this.gz - v.z) < 40) { this.fleeT = 14; const G = g.world.graph; let best = null, bs = -1e9; const ax = v.x - T.x, az = v.z - T.z, al = Math.hypot(ax, az) || 1; for (let i = 0; i < 14; i++) { const n = G.nodes[Math.floor(Math.random() * G.nodes.length)]; const dx = n.x - v.x, dz = n.z - v.z, d = Math.hypot(dx, dz); if (d < 350 || d > 1500 || n.edges.length < 2) continue; const s = (dx * ax + dz * az) / (d * al) * 600 - Math.abs(d - 800) * 0.3 + Math.random() * 200; if (s > bs) { bs = s; best = n; } } if (best) { this.gx = best.x; this.gz = best.z; this.routeT = 0; } } tx = this.gx; tz = this.gz; }
    const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz); this.dist = d;
    if (this.mode === 'chase') { this.losT -= dt; if (this.losT <= 0) { this.losT = 0.35; this.los = d < 48 && !g.physics.castRay(v.x, 1.1, v.z, dx / d, 0, dz / d, Math.max(0.1, d - 3), GROUPS.qSight); } direct = this.los; }
    if (this.mode === 'goto' && d < this.stopDist) { I.drive = 0; I.steer = 0; I.brake = 1; if (!this.arrived && asp < 1.5) { this.arrived = true; const cb = this.onArrive; this.mode = 'idle'; cb?.(this); } return; }
    if (direct) {
      const tsp = tv ? tv.speed : (this.target.speed || 0); const th = tv ? tv.heading : 0; const fx = tv ? Math.sin(th) : 0, fz = tv ? Math.cos(th) : 0; const lead = clamp(d / Math.max(asp, 8), 0, 1.1);
      if (!tv) { aimX = tx; aimZ = tz; want = d < 11 ? 0 : clamp(d * 0.7, 4, 14); }
      else if (this.style === 'ram') { aimX = tx + fx * tsp * lead; aimZ = tz + fz * tsp * lead; want = Math.max(tsp + 7 + d * 0.25, 9); }
      else { aimX = tx + fx * (tsp * lead * 0.6 - 7); aimZ = tz + fz * (tsp * lead * 0.6 - 7); want = d < 9 ? Math.max(0, tsp - 1) : tsp + (d - 9) * 0.55; }
      want = Math.min(want, this.maxSpeed);
    } else {
      this.routeT -= dt; this.offT -= dt; if (!this.poly || this.routeT <= 0 || (this._bd > 900 && this.offT <= 0)) { this.routeT = this.mode === 'chase' ? 1.6 : 1e9; this.offT = 4; this.reroute(tx, tz); }
      this.ahead(0.01, LP); this.cx = LP.x; this.cz = LP.z; if (LP.dx || LP.dz) { this.rdx = LP.dx; this.rdz = LP.dz; }
      // slow in time for bends; a left turn is taken from nearer the centre line (a hairpin from across it) so the inside kerb is not clipped
      const rem = this.ahead(16 + asp * 1.15, LP); if (rem < 0 && this.mode === 'goto') want = Math.min(want, 4 + d * 0.45); want = Math.min(want, this.bendV ?? 99);
      const lane = this.narrow1 ? 0 : Math.max(0, Math.min(1.5, this.half - v.spec.wid / 2 - 0.55)); const lw = this.passT > 0 ? this.passLat : this.leftSoon > 1.2 ? -0.4 : this.leftSoon > 0.35 ? Math.min(lane, 0.5) : lane; this.passT -= dt;
      this.lat += clamp(lw - this.lat, -2.2 * dt, 2.2 * dt);
      const L = 5 + asp * 0.6; const r1 = this.ahead(L, LP); aimX = LP.x + LP.dz * this.lat; aimZ = LP.z - LP.dx * this.lat; if (r1 < 0) { aimX = LP.x; aimZ = LP.z; }
    }
    const hx = Math.sin(v.heading), hz = Math.cos(v.heading); let err = angleDiff(v.heading, Math.atan2(aimX - v.x, aimZ - v.z));
    const a1 = Math.abs(err); if (a1 > 0.25) want = Math.min(want, Math.max(3.5, 8 / Math.pow(a1, 1.2)));   // sharp turns are taken at a crawl, or the car runs wide and orbits the corner
    // other road users in the way: go round cars, stop for people
    this.blockT -= dt; if (this.blockT <= 0) { this.blockT = 0.15; let av = 0, stop = false, follow = -1; const look = 8 + asp * 0.9 + asp * asp / 9;
      if (!direct) { const q = g.world.graph.nearest(this.cx, this.cz, 30); if (q) { this.half = q.edge.width / 2; this.narrow1 = !!q.edge.oneway && q.edge.width < 6; } } if (!direct) this.bends(); else { this.bendV = 99; this.leftSoon = 0; }
      const lx = this.rdz, lz = -this.rdx, room = this.half - v.spec.wid / 2 - 0.25, myLat = (v.x - this.cx) * lx + (v.z - this.cz) * lz;
      for (const o of g.vehicles.list) { if (o === v || o === tv) continue; const ox = o.x - v.x, oz = o.z - v.z; const f = ox * hx + oz * hz; if (f < 1 || f > look) continue; const l = ox * hz - oz * hx; const cross = Math.abs(angleDiff(v.heading, o.heading)) % Math.PI > 0.5; const w = (o.spec.wid + v.spec.wid) / 2 + 0.5 + (cross ? o.spec.len * 0.3 : 0); if (Math.abs(l) > w) continue;
        const of = o.speed * (hx * Math.sin(o.heading) + hz * Math.cos(o.heading)), rel = sp - of; if (rel < 1) continue; const gap = f - (o.spec.len + v.spec.len) / 2;
        if (direct) { av += (l > 0.3 ? -1 : 1) * clamp(1.4 - f / look, 0.3, 1); }
        else { const oLat = myLat + l, need = w + 0.15; const right = oLat - need, left = oLat + need; let to = null; if (right >= -room) to = right; else if (left <= room) to = left; else if (this.waitT > 5 || this.care <= 0) to = Math.abs(right) < Math.abs(left) ? right : left;   // last resort: over the kerb, slowly
          if (to !== null && (of < 2 || this.care <= 0 || this.mode !== 'goto')) { this.passLat = to; this.passT = 1.2; if (Math.abs(to - myLat) > 0.7 && gap < 3 + rel * rel / 7) follow = Math.min(follow < 0 ? 99 : follow, Math.max(2.5, of)); if (Math.abs(to) > room) follow = Math.min(follow < 0 ? 99 : follow, 3); continue; } }
        const keep = 2.6 + asp * 0.55; if (gap < keep + 4 + rel * rel / 7) follow = Math.min(follow < 0 ? 99 : follow, Math.max(0, Math.max(of, 0) + (gap - keep) * 0.9)); }
      if (this.care > 0) { const peds = g.peds?.near(v.x + hx * look * 0.5, v.z + hz * look * 0.5, look * 0.6, PB) || PB; for (const q of peds) { const ox = q.x - v.x, oz = q.z - v.z, f = ox * hx + oz * hz, l = ox * hz - oz * hx; if (f > 0.5 && f < look && Math.abs(l) < v.spec.wid / 2 + 0.6) { stop = stop || f < 4 + asp * 0.5 + asp * asp / 11; if (direct) av += l > 0 ? -0.8 : 0.8; } } }
      this.avoid = clamp(av, -1, 1) * 0.45; this.pedStop = stop; this.follow = follow; }
    if (this.follow >= 0) want = Math.min(want, this.follow);
    // held up: after a few seconds stop being polite (squeeze past over the kerb, edge through people at a crawl)
    if (asp < 0.6 && ((this.follow >= 0 && this.follow < 1) || this.pedStop)) this.waitT += dt; else this.waitT = Math.max(0, this.waitT - dt * 2);
    if (this.pedStop && this.waitT > 6) { this.pedStop = false; want = Math.min(want, 1.6); }
    if (this.pedStop) want = 0; err += this.avoid;
    // stuck: back out and try again
    const lx = this.rdz, lz = -this.rdx, myLat = (v.x - this.cx) * lx + (v.z - this.cz) * lz, latV = sp * (hx * lx + hz * lz), edge = this.half - 0.4;
    if (this.revT > 0) { this.revT -= dt; I.drive = sp < -3 ? 0 : -1; I.brake = 0; I.steer = this.revSteer; if (!direct && this.kturn && Math.abs(myLat) > edge && latV * myLat > 0) this.revT = 0; if (this.revT <= 0) this.kturn = false; return; }
    // turning round on the road: forward on full lock to the kerb, back on opposite lock, and again
    if (!direct && a1 > 1.0 && asp < 6 && Math.abs(myLat) > edge && latV * myLat > 0.2) { this.revT = 2.4; this.revSteer = -Math.sign(err); this.kturn = true; I.drive = 0; I.brake = 1; return; }
    if (asp < 0.7 && want > 2.5 && !this.pedStop) { this.stuckT += dt; if (this.stuckT > 1.4) { this.stuckT = 0; this.revT = 2.2 + Math.random() * 0.8; this.kturn = false; this.revSteer = -Math.sign(err || 1) * 0.9; } } else this.stuckT = Math.max(0, this.stuckT - dt);
    I.steer = clamp(err * 2.1, -1, 1); const de = want - sp;
    if (de > 0.4) { I.drive = clamp(de * 0.45, 0.25, 1); I.brake = 0; } else if (de < -0.6 && sp > 1.5) { I.drive = 0; I.brake = clamp(-de * 0.5, 0.2, 1); } else { I.drive = 0; I.brake = want < 0.5 && asp < 2 ? 0.6 : 0; }
  }
}
const TP = { x: 0, z: 0, v: null }, PB = [];
