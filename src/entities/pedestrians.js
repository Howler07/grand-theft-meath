// Living pedestrians: footpath network preparation, population control, behaviour state machine, reactions and LOD.
// Pedestrians have no physics colliders. They walk inside a corridor (a range of lateral offsets) that is checked
// against roads, buildings, walls and water for every footpath link, so they cannot stray into any of them.
import { Character, randomLook } from './character.js';
import { GROUPS } from '../physics/physics.js';
import { F } from '../world/roadgraph.js';
import { SpatialHash, MinHeap, TAU, clamp, clamp01, damp, dampAngle, angleDiff, pointInRing, segDist2, pick, hash2 } from '../core/util.js';

const CAP = { low: 10, medium: 18, high: 28, ultra: 28 };
const D_FULL = 35, D_HALF = 70, D_HIDE = 95, D_DESPAWN = 112, PREP_R = 175;
const PATH_R = 0.25; // body half-width kept clear of kerbs and walls
const OFFS = [-1, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1];
const ROLES = [['shopper', 40], ['commuter', 14], ['business', 11], ['old', 13], ['tourist', 7], ['jogger', 7], ['delivery', 5]];
// share of the hard cap on the streets by hour of day
const HOURS = [[0, 0.16], [1, 0.04], [6, 0.05], [7, 0.4], [8, 1], [9.5, 1], [10.5, 0.75], [12, 0.8], [12.5, 1], [14, 1], [15, 0.75], [16.2, 0.85], [16.5, 1], [18.5, 1], [19.5, 0.65], [21, 0.42], [23, 0.26], [24, 0.16]];
const ALARM = { gunshot: 1.25, aim: 1.0, fight: 0.6, crash: 0.5, speeding: 0.4 };
const rnd = (a, b) => a + Math.random() * (b - a);
const _o = [0], _hit = { t: 0 };

// ------------------------------------------------------------------------------------------------ footpath network
class PedNet {
  constructor(world) {
    this.world = world; const { n, l } = world.data.ped; const N = this.count = n.length / 2;
    this.x = new Array(N); this.z = new Array(N); this.adj = new Array(N); this.inRoad = new Uint8Array(N + 20000); this.hash = new SpatialHash(40); this.links = [];
    for (let i = 0; i < N; i++) { this.x[i] = n[i * 2]; this.z[i] = n[i * 2 + 1]; this.adj[i] = []; this.hash.insert(this.x[i], this.z[i], i); }
    for (let i = 0; i < l.length; i += 4) this.addLink(l[i], l[i + 1], l[i + 2], l[i + 3]);
    // building footprints, barriers and marked crossings
    this.buildings = new SpatialHash(30); this.walls = new SpatialHash(30); this.marked = new SpatialHash(30); this.poles = new SpatialHash(8); this.poleTiles = new Set();
    for (const t of world.tiles) { if (!t) continue;
      for (const b of t.data.b || []) { const p = new Float32Array(b.p.length); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { const x = p[i] = t.ox + b.p[i] / 10, z = p[i + 1] = t.oz + b.p[i + 1] / 10; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } this.buildings.insertBox(x0, z0, x1, z1, { p, x0, z0, x1, z1 }); }
      for (const b of t.data.bar || []) for (let i = 2; i < b.p.length; i += 2) this.addWall(b.p[i - 2], b.p[i - 1], b.p[i], b.p[i + 1], b.k === 1 ? 0.5 : 0.15); }
    for (const b of world.data.bridges) { const off = b.w / 2 + 0.2, p = b.p; for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], L = Math.hypot(dx, dz) || 1, nx = dz / L * off, nz = -dx / L * off; for (const s of [1, -1]) this.addWall(p[i - 2] + nx * s, p[i - 1] + nz * s, p[i] + nx * s, p[i + 1] + nz * s, 0.2); } }
    for (const c of world.data.crossings) this.marked.insert(c[0], c[1], c);
    this.queue = []; this.good = []; this.comp = new Map(); this.gx = 1e9; this.gz = 1e9; this.dirty = false; this.run = 0; this.g = []; this.stamp = []; this.from = [];
  }
  addWall(ax, az, bx, bz, r) { this.walls.insertBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { ax, az, bx, bz, r }); }
  addLink(a, b, flag, edge, extra = false) { const L = { id: this.links.length, a, b, flag, edge, extra, ready: false, blocked: true }; this.links.push(L); this.adj[a].push(L); this.adj[b].push(L); return L; }
  addNode(x, z) { const i = this.x.length; this.x.push(x); this.z.push(z); this.adj.push([]); this.hash.insert(x, z, i); return i; }

  // Queue the links around (x, z) that have not been examined yet.
  gather(x, z) {
    if (Math.hypot(x - this.gx, z - this.gz) < 15) return; this.gx = x; this.gz = z; const list = []; const seen = new Set();
    this.hash.query(x, z, PREP_R, i => { for (const L of this.adj[i]) if (!L.ready && !seen.has(L)) { seen.add(L); L.d = Math.hypot(this.x[i] - x, this.z[i] - z); list.push(L); } });
    this.queue = list.sort((p, q) => q.d - p.d); this.dirty = true;
    for (const t of this.world.built) if (!this.poleTiles.has(t) && t.col) { this.poleTiles.add(t); const p = t.col.poles; for (let i = 0; i < p.length; i += 4) this.poles.insert(p[i], p[i + 1], { x: p[i], z: p[i + 1], r: p[i + 2] }); }
  }
  work(ms) {
    const t0 = performance.now(); while (this.queue.length && performance.now() - t0 < ms) this.prepare(this.queue.pop());
    if (!this.queue.length && this.dirty) { this.dirty = false; this.components(); }
  }
  // Decide whether a link can be walked, which lateral offsets are free, and where it meets a carriageway.
  prepare(L) {
    if (L.ready) return; L.ready = true; const ax = L.ax = this.x[L.a], az = L.az = this.z[L.a], bx = this.x[L.b], bz = this.z[L.b]; const len = L.len = Math.hypot(bx - ax, bz - az);
    L.lo = L.hi = 0; L.cross = 0; L.enter = L.exit = 0; L.road = null; L.sig = null; L.cost = len; L.avoidT = 0; if (len < 0.05) { L.dx = 0; L.dz = 1; L.blocked = false; return; }
    const dx = L.dx = (bx - ax) / len, dz = L.dz = (bz - az) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2, R = len / 2 + 2, G = this.world.graph;
    // carriageways near the link
    const roads = [], svc = [], seen = new Set();
    G.hash.query(mx, mz, R + 9, code => { if (seen.has(code)) return; seen.add(code); const e = G.edges[Math.floor(code / 4096)], k = code % 4096; if (e.flags & F.TUNNEL) return; const s = { ax: e.px[k - 1], az: e.pz[k - 1], bx: e.px[k], bz: e.pz[k], r: e.width / 2, e }; if (Math.sqrt(segDist2(mx, mz, s.ax, s.az, s.bx, s.bz)) < s.r + R + 1) (e.cls <= 7 ? roads : svc).push(s); });
    const on = (list, x, z, m) => { for (const s of list) { const r = s.r + m; if (segDist2(x, z, s.ax, s.az, s.bx, s.bz) < r * r) return s; } return null; };
    const n = Math.max(2, Math.ceil(len / 0.6)); let first = -1, last = -1, big = null, small = null;
    for (let i = 0; i <= n; i++) { const s = len * i / n, x = ax + dx * s, z = az + dz * s; const r = on(roads, x, z, 0), v = r ? null : on(svc, x, z, 0); if (r || v) { if (first < 0) first = s; last = s; big ||= r; small ||= v; } }
    const aIn = !!on(roads, ax, az, 0), bIn = !!on(roads, bx, bz, 0); if (aIn) this.inRoad[L.a] = 1; if (bIn) this.inRoad[L.b] = 1;
    if (L.flag !== 1 && big) { if (aIn !== bIn && !L.extra) this.bypass(L, aIn, first, last); return; } // roads are only crossed where the map marks it
    if (first >= 0) {
      L.cross = big || L.flag === 1 ? 1 : 2; L.enter = Math.max(0, first - 0.3); L.exit = Math.min(len, last + 0.3); L.road = L.edge >= 0 ? G.edges[L.edge] : (big || small).e; const w = L.road.width;
      if (L.cross === 2 && last - first > w * 2 + 3) return; // would walk along a lane rather than across it
      if (L.cross === 1) { let best = 26; for (const id of [L.road.a, L.road.b]) { const nd = G.nodes[id]; const d = Math.hypot(nd.x - mx, nd.z - mz); if (nd.signal && d < best) { best = d; L.sig = nd; } }
        let marked = !!L.sig; if (!marked) this.marked.query(mx, mz, 9, c => { if (Math.hypot(c[0] - mx, c[1] - mz) < 9) marked = true; }); L.cost += marked ? 8 : L.road.cls <= 5 ? 60 : 14; } else L.cost += 2;
    }
    // free lateral range
    const block = L.cross === 1 ? [] : roads.map(s => ({ ...s, r: s.r + PATH_R })); const polys = [], s1 = new Set();
    this.walls.query(mx, mz, R, w => { if (!s1.has(w)) { s1.add(w); block.push({ ...w, r: w.r + PATH_R }); } });
    this.buildings.query(mx, mz, R, b => { if (s1.has(b) || b.x0 > mx + R || b.x1 < mx - R || b.z0 > mz + R || b.z1 < mz - R) return; s1.add(b); polys.push(b.p); const p = b.p; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) block.push({ ax: p[j], az: p[j + 1], bx: p[i], bz: p[i + 1], r: 0.3 }); });
    const near = block.filter(s => segDist2(mx, mz, s.ax, s.az, s.bx, s.bz) < (R + s.r) ** 2);
    let best = null, bs = -1e9, cur = null; const close = () => { if (cur) { const w = cur[1] - cur[0], c = cur[0] <= 0 && cur[1] >= 0 ? 0 : Math.min(Math.abs(cur[0]), Math.abs(cur[1])); if (w - c > bs) { bs = w - c; best = cur; } } cur = null; };
    for (const o of OFFS) { let ok = true; for (let i = 0; i <= n && ok; i++) { const s = len * i / n, x = ax + dx * s + dz * o, z = az + dz * s - dx * o; if (on(near, x, z, 0)) ok = false; else if (i % 6 === 0 || i === n) for (const p of polys) if (pointInRing(x, z, p)) { ok = false; break; } } if (ok) { if (cur) cur[1] = o; else cur = [o, o]; } else close(); } close();
    if (!best) return; L.lo = best[0]; L.hi = best[1]; const mid = (L.lo + L.hi) / 2;
    const t = this.world.tileAt(mx, mz); if (t && (t.data.wr || len > 8)) for (let i = 0; i <= 5; i++) { const s = len * i / 5; if (this.world.isWater(ax + dx * s + dz * mid, az + dz * s - dx * mid)) return; }
    L.blocked = false;
  }
  // A path that runs into the middle of a road is joined to the footpath beside that road instead.
  bypass(L, aIn, first, last) {
    const s = aIn ? last + 1.2 : first - 1.2; if (s < 0 || s > L.len) return; const clean = aIn ? L.b : L.a; const x = L.ax + L.dx * s, z = L.az + L.dz * s; const c = [];
    this.hash.query(x, z, 13, i => { if (i !== L.a && i !== L.b && !this.inRoad[i] && this.adj[i].some(q => q.edge >= 0 || q.flag === 2 || !q.extra)) { const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d < 13) c.push([d, i]); } });
    c.sort((p, q) => p[0] - q[0]); if (!c.length || this.x.length >= this.inRoad.length) return; const m = this.addNode(x, z); this.prepare(this.addLink(clean, m, 0, -1, true)); for (let k = 0; k < Math.min(2, c.length); k++) this.prepare(this.addLink(m, c[k][1], 0, -1, true));
  }
  components() {
    this.comp.clear(); this.good.length = 0; const nodes = []; this.hash.query(this.gx, this.gz, PREP_R, i => nodes.push(i)); let id = 0;
    for (const s of nodes) { if (this.comp.has(s)) continue; const list = [s]; let L = 0; id++; this.comp.set(s, id); for (let q = 0; q < list.length; q++) for (const l of this.adj[list[q]]) { if (!l.ready || l.blocked) continue; L += l.len / 2; const o = l.a === list[q] ? l.b : l.a; if (!this.comp.has(o)) { this.comp.set(o, id); list.push(o); } }
      if (L > 140) for (const i of list) if (!this.inRoad[i]) this.good.push(i); }
  }
  open(L, time) { return L.ready && !L.blocked && L.avoidT <= time; }
  // A* from a position on a link to a node. Returns [{ L, rev }] beginning with the current link, or null.
  route(L0, s, target, time, seed) {
    if (this.comp.get(L0.a) !== this.comp.get(target)) return null;
    const run = ++this.run, { g, stamp, from, x, z } = this, heap = new MinHeap(), tx = x[target], tz = z[target]; const h = i => Math.hypot(x[i] - tx, z[i] - tz);
    const put = (i, c, L, p) => { if (stamp[i] !== run || c < g[i]) { stamp[i] = run; g[i] = c; from[i] = [L, p]; heap.push(c + h(i), i); } };
    put(L0.a, s, L0, -1); put(L0.b, L0.len - s, L0, -1); let it = 0, found = false;
    while (heap.size && it++ < 3000) { const u = heap.pop(); if (u === target) { found = true; break; } for (const L of this.adj[u]) if (this.open(L, time)) put(L.a === u ? L.b : L.a, g[u] + L.cost * (1 + 0.3 * hash2(L.id, seed, 5)), L, u); }
    if (!found) return null; const path = []; let i = target; while (i >= 0 && path.length < 500) { const [L, p] = from[i]; path.push({ L, rev: L.a === i }); i = p; } return path.reverse();
  }
  // Cheap walk without search: score(node, link) picks the next link at every junction.
  wander(L0, rev0, n, time, score) {
    const path = [{ L: L0, rev: rev0 }]; let at = rev0 ? L0.a : L0.b; const used = new Set([L0]);
    for (let k = 0; k < n || this.inRoad[at]; k++) { let best = null, bs = -1e9; for (const L of this.adj[at]) { if (used.has(L) || !this.open(L, time)) continue; const v = score(L.a === at ? L.b : L.a, L); if (v > bs) { bs = v; best = L; } } if (!best) break; used.add(best); path.push({ L: best, rev: best.b === at }); at = path[path.length - 1].rev ? best.a : best.b; }
    while (path.length > 1 && this.inRoad[path[path.length - 1].rev ? path[path.length - 1].L.a : path[path.length - 1].L.b]) path.pop(); return path;
  }
  nearestLink(x, z, r = 25) { let best = null, bd = r * r; const seen = new Set(); this.hash.query(x, z, r, i => { for (const L of this.adj[i]) { if (seen.has(L) || !L.ready || L.blocked || L.cross) continue; seen.add(L); const d = segDist2(x, z, L.ax, L.az, this.x[L.b], this.z[L.b], _o); if (d < bd) { bd = d; best = L; } } }); return best; }
  nearestNode(x, z, r) { let best = -1, bd = r; this.hash.query(x, z, r, i => { const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d < bd && !this.inRoad[i] && this.adj[i].some(L => L.ready && !L.blocked)) { bd = d; best = i; } }); return best; }
}

// ------------------------------------------------------------------------------------------------ one person
let pid = 1;
class Ped {
  constructor(char, role) {
    this.kind = 'ped'; this.id = pid++; this.char = char; this.role = role; this.x = 0; this.y = 0.13; this.z = 0; this.heading = 0; this.vx = 0; this.vz = 0; this.health = 100;
    this.state = 'walk'; this.t = 0; this.dur = 0; this.path = null; this.i = 0; this.goal = null; this.partner = null; this.crossing = false; this.cleared = null; this.threat = { x: 0, z: 0 };
    this.bravery = Math.random(); this.lat = rnd(-0.1, 0.6); this.pace = role === 'old' ? rnd(0.72, 0.95) : role === 'jogger' ? rnd(2.6, 3.2) : role === 'commuter' || role === 'business' ? rnd(1.4, 1.7) : role === 'tourist' ? rnd(1.0, 1.25) : rnd(1.15, 1.5);
    this.onPhone = false; this.phoneT = 0; this.lookYaw = 0; this.lookGoal = 0; this.lookT = 0; this.noticeT = 0; this.chatT = rnd(5, 40); this.hitT = 0; this.dodgeT = 0; this.stuckT = 0; this.px = 0; this.pz = 0; this.groundT = 0; this.gy = 0.13; this.acc = Math.random() * 0.25; this.animAcc = 0; this.frame = pid % 6;
    this.fall = 0; this.fallDir = -1; this.vy = 0; this.calmT = 0; this.reactT = 0; this.reaction = null; this.dist = 0; this.waitT = 0; this.loop = null; this.leg = 0; this.headQ = null; this.removed = false; this.hands = 0; this.speak = 0; this.poleLat = null; this.poleT = 0;
  }
  get fleeing() { return this.state === 'flee'; }
  get down() { return this.state === 'down'; }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get height() { return this.char.look.height; }
  set(state, dur = 0) { this.state = state; this.t = 0; this.dur = dur; }
}

// ------------------------------------------------------------------------------------------------ manager
export class PedestrianManager {
  constructor(game) {
    this.game = game; this.list = []; this.pool = []; this.built = 0; this.net = null; this.popT = 0; this.chatT = 1; this.fresh = 1; this.lx = 1e9; this.lz = 1e9; this.time = 0; this.soundT = 0; this.target = 0; this.routes = 0; this.poiNode = new Map(); this.stats = { ms: 0, max: 0 };
  }
  get count() { return this.list.length; }

  // ---------------- queries used by other systems ----------------
  near(x, z, r, out = []) { out.length = 0; const r2 = r * r; for (const p of this.list) if ((p.x - x) ** 2 + (p.z - z) ** 2 <= r2) out.push(p); return out; }
  raycast(ox, oy, oz, dx, dy, dz, maxT = 200) {
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; let best = null, bt = maxT * l;
    for (const p of this.list) {
      const h = p.height, cx = p.x - ox, cy = p.y + h * 0.5 - oy, cz = p.z - oz, b = cx * dx + cy * dy + cz * dz; if (b < -1.8 || b > bt + 1.8 || cx * cx + cy * cy + cz * cz - b * b > 4) continue;
      const top = h * (1 - p.char.crouch * 0.27), a = p.fall * 1.45 * p.fallDir, up = Math.cos(a), f = Math.sin(a), ux = Math.sin(p.heading) * f, uz = Math.cos(p.heading) * f, y0 = p.y + p.fall * 0.18;
      const at = (d, i) => i === 0 ? p.x + ux * d : i === 1 ? y0 + up * d : p.z + uz * d;
      const head = raySphere(ox, oy, oz, dx, dy, dz, at(top * 0.925, 0), at(top * 0.925, 1), at(top * 0.925, 2), 0.15);
      const body = rayCapsule(ox, oy, oz, dx, dy, dz, at(0.24, 0), at(0.24, 1), at(0.24, 2), at(top * 0.79, 0), at(top * 0.79, 1), at(top * 0.79, 2), 0.25);
      const isHead = head >= 0 && (body < 0 || head < body), t = isHead ? head : body; if (t >= 0 && t < bt) { bt = t; best = { ped: p, t: t / l, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, part: isHead ? 'head' : 'body' }; }
    }
    return best;
  }

  damage(ped, amount, dirX = 0, dirZ = 0, source = null) {
    if (!ped || ped.removed) return; const g = this.game, was = ped.health, c = ped.char; const l = Math.hypot(dirX, dirZ) || 1; dirX /= l; dirZ /= l;
    ped.health = Math.max(0, ped.health - amount); c.flinch = 1; const byCar = source?.kind === 'vehicle', byPlayer = source === 'player' || (!!source && (source === g.player || !!source.playerDriven));
    if (byPlayer && was > 0) g.onCrime?.(byCar ? 'hitPed' : 'assault', { x: ped.x, y: ped.y, z: ped.z }, clamp(amount / 100 + (ped.health <= 0 ? 0.4 : 0.1), 0.15, 1));
    if (ped.down) { ped.dur = Math.max(ped.dur, ped.t + 3); return; }
    if (source && Number.isFinite(source.x)) { ped.threat.x = source.x; ped.threat.z = source.z; } else { ped.threat.x = ped.x - dirX * 2; ped.threat.z = ped.z - dirZ * 2; }
    if (ped.health <= 0 || amount >= 35) { this.knock(ped, dirX * 2.2, dirZ * 2.2, 1.2, source); return; }
    c.play('hit', 0.35); this.say(ped, 'npc_gasp', 0.8); ped.vx = dirX * 2.4; ped.vz = dirZ * 2.4; this.leave(ped); ped.set('stagger', 0.45); ped.reaction = ped.bravery < 0.2 ? 'cower' : 'flee'; ped.reactT = 0.4;
  }
  // kind: 'gunshot' | 'crash' | 'fight' | 'aim' | 'speeding'
  alarm(x, z, radius, kind = 'fight') {
    const sev = ALARM[kind] ?? 0.5;
    for (const p of this.list) {
      if (p.down || p.state === 'getup') continue; const d = Math.hypot(p.x - x, p.z - z); if (d > radius) continue;
      if (p.state === 'flee' || p.state === 'cower') { if (sev >= 0.6) { p.threat.x = x; p.threat.z = z; p.dur = Math.max(p.dur, p.t + 3); } continue; }
      if (p.reaction === 'flee' || p.reaction === 'cower' || (p.calmT > 0 && sev < 0.6)) continue;
      const fear = sev * (1.1 - 0.7 * d / Math.max(1, radius)) - p.bravery * 0.6; p.threat.x = x; p.threat.z = z;
      const freeze = (kind === 'aim' && d < 12 && p.bravery < 0.7) || (kind === 'gunshot' && p.bravery < 0.28);
      p.reaction = fear > 0.3 ? (freeze ? 'cower' : 'flee') : 'look'; p.hands = kind === 'aim' ? 1 : 0.55; p.reactT = rnd(0.08, 0.45) + d * 0.004;
    }
  }
  clear() { for (const p of [...this.list]) this.remove(p); this.fresh = 1; this.lx = 1e9; this.popT = 0; this.target = 0; }
  dispose() { this.clear(); for (const c of this.pool) c.dispose(); this.built -= this.pool.length; this.pool.length = 0; }

  // ---------------- population ----------------
  wanted() {
    const g = this.game, p = g.player, cap = CAP[g.settings.quality] ?? 28, r = Math.hypot(p.x, p.z); const h = g.env.hour; let k = 1; while (k < HOURS.length - 1 && HOURS[k][0] < h) k++; const a = HOURS[k - 1], b = HOURS[k];
    const tod = a[1] + (b[1] - a[1]) * clamp01((h - a[0]) / (b[0] - a[0])); let area = r < 450 ? 1 : r < 900 ? 1 - (r - 450) / 450 * 0.7 : 0.3;
    if (r > 450) area *= clamp01((this.net.good.length - 25) / 110); // countryside has hardly any footpaths
    return Math.min(cap, Math.round(cap * tod * area * (g.env.isRaining ? 0.55 : 1) * (g.settings.pedestrianDensity ?? 1)));
  }
  inView(x, z) { const c = this.game.camera.position, k = this.game.cam; const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz) || 1, l = Math.hypot(k.lookX || 0, k.lookZ || 0); if (l < 0.2) return true; return (dx * k.lookX + dz * k.lookZ) / (d * l) > 0.5; }
  visible(x, z) { if (!this.inView(x, z)) return false; const c = this.game.camera.position; return !this.game.physics.castRay(c.x, c.y, c.z, x - c.x, 1.3 - c.y, z - c.z, 1, GROUPS.qSight); }
  populate() {
    const pl = this.game.player, want = this.target = this.wanted();
    for (let i = this.list.length - 1; i >= 0; i--) { const p = this.list[i]; if (p.dist > D_DESPAWN) this.remove(p); else if (p.down && p.health <= 0 && p.t > 15 && (p.dist > 60 || p.t > 60) && !this.visible(p.x, p.z)) this.remove(p); }
    if (this.list.length > want) { let far = null; for (const p of this.list) if (p.dist > 30 && (!far || p.dist > far.dist) && !this.visible(p.x, p.z)) far = p; if (far) this.remove(far); return; }
    const t0 = performance.now(); let n = this.fresh > 0 ? 40 : 1; while (this.list.length < want && n-- > 0 && performance.now() - t0 < (this.fresh > 0 ? 14 : 2)) if (!this.spawn(pl)) { if (this.fresh <= 0) break; }
  }
  spawn(pl) {
    const net = this.net, good = net.good; if (!good.length) return null;
    for (let k = 0; k < 14; k++) {
      let i = pick(good, Math.random()); if (Math.random() < 0.3) { const poi = this.randomPoi(pl.x, pl.z, 100); if (poi) { const q = this.nodeOf(poi); if (q >= 0 && net.comp.get(q) === net.comp.get(i)) i = q; } }
      const L = net.adj[i].find(l => net.open(l, this.time) && !l.cross && l.len > 1); if (!L) continue; const s = Math.random() * L.len, o = rnd(L.lo, L.hi), x = L.ax + L.dx * s + L.dz * o, z = L.az + L.dz * s - L.dx * o; const d = Math.hypot(x - pl.x, z - pl.z);
      if (d > 105 || d < (this.fresh > 0 ? 9 : 22) || (d > 62 && k < 9 && Math.random() < 0.55)) continue; // favour the streets near the player
      if (this.fresh <= 0 && (d < 45 ? this.inView(x, z) : d < 75 && k < 11 && this.visible(x, z))) continue;
      if (this.list.some(q => (q.x - x) ** 2 + (q.z - z) ** 2 < 6)) continue;
      const p = this.create(x, z); p.path = [{ L, rev: Math.random() < 0.5 }]; p.i = 0; p.dist = d; p.heading = Math.atan2(L.dx, L.dz) + (p.path[0].rev ? Math.PI : 0); const r = Math.random();
      if (p.role === 'jogger') this.newGoal(p);
      else if (r < 0.2 && this.list.length < this.target) { const q = this.create(x + L.dx * 0.95, z + L.dz * 0.95); if (s + 0.95 > L.len) { q.x = x - L.dx * 0.95; q.z = z - L.dz * 0.95; } q.path = [{ L, rev: false }]; q.dist = d; this.place(q); this.converse(p, q); }
      else if (r < 0.36) this.idle(p); else this.newGoal(p);
      this.place(p); return p;
    }
    return null;
  }
  // Put a person at a spot (used when a driver leaves a car). opts: role, flee, fromX, fromZ.
  spawnAt(x, z, opts = {}) {
    if (!this.net || !this.game.player) return null; const p = this.create(x, z, opts.role), pl = this.game.player; p.dist = Math.hypot(x - pl.x, z - pl.z); const L = this.net.nearestLink(x, z, 40); if (L) p.path = [{ L, rev: false }]; p.y = p.gy = 0;
    p.threat.x = opts.fromX ?? x; p.threat.z = opts.fromZ ?? z; p.heading = opts.fromX !== undefined ? Math.atan2(x - p.threat.x, z - p.threat.z) : 0; if (opts.flee) this.flee(p); else this.newGoal(p); this.place(p); return p;
  }
  create(x, z, want) {
    let w = Math.random() * 97, role = 'shopper'; for (const r of ROLES) { w -= r[1]; if (w <= 0) { role = r[0]; break; } } const h = this.game.env.hour; if ((role === 'old' || role === 'delivery' || role === 'tourist') && (h > 21 || h < 6)) role = 'shopper'; if (role === 'jogger' && this.list.filter(p => p.role === 'jogger').length >= 3) role = 'shopper'; if (want) role = want;
    let i = this.pool.findIndex(c => c.pedRole === role), c; const max = (CAP[this.game.settings.quality] ?? 28) + 10;
    if (this.pool.length && i < 0 && this.built >= max && want !== 'police') { i = Math.floor(Math.random() * this.pool.length); if (this.pool[i].pedRole === 'police') i = this.pool.findIndex(c => c.pedRole !== 'police'); }
    if (i >= 0 && (this.built >= max || Math.random() < 0.5)) c = this.pool.splice(i, 1)[0];
    else { const look = randomLook(Math.random, role === 'old' ? 'shopper' : role); if (role === 'old') { look.age = 'old'; look.hair = pick(['#8a8a86', '#c9c7c0', '#6f6f6c'], Math.random()); } else if (role !== 'shopper' || Math.random() < 0.7) look.age = null; look.crowd = true; c = new Character(look); c.pedRole = role; c.group.rotation.order = 'YXZ'; this.built++; }
    c.speed = c.crouch = c.air = c.aim = c.sit = c.handsUp = c.talk = c.phone = c.lean = c.flinch = c.listen = c.lookYaw = 0; c.action = null; const p = new Ped(c, c.pedRole); p.x = p.px = x; p.z = p.pz = z; c.onStep = () => this.step(p); this.game.scene.add(c.group); this.list.push(p); return p;
  }
  remove(p) { const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); if (p.removed) return; p.removed = true; this.leave(p); this.restoreHead(p); p.char.onStep = null; p.char.group.parent?.remove(p.char.group); this.pool.push(p.char); }

  // ---------------- goals ----------------
  randomPoi(x, z, r) { const a = this._pois || (this._pois = []); a.length = 0; this.game.world.poiHash.query(x, z, r, q => { if (Math.hypot(q.x - x, q.z - z) < r) a.push(q); }); return a.length ? pick(a, Math.random()) : null; }
  nodeOf(poi) { let i = this.poiNode.get(poi); if (i === undefined || i < 0) { i = this.net.nearestNode(poi.x, poi.z, 16); this.poiNode.set(poi, i); } return i; }
  newGoal(p) { this.leave(p); p.set('walk'); p.goal = null; p.needRoute = true; p.cleared = null; p.stuckT = 0; }
  plan(p) {
    p.needRoute = false; this.routes++; const net = this.net, cur = p.path?.[p.i]; let L = cur?.L; if (!L || L.blocked) { L = net.nearestLink(p.x, p.z); if (!L) { this.idle(p); return; } }
    const s = clamp((p.x - L.ax) * L.dx + (p.z - L.az) * L.dz, 0, L.len); let node = -1, poi = null;
    if (p.role === 'jogger') { if (!p.loop) { p.loop = []; const a = Math.random() * TAU; for (let k = 0; k < 4; k++) { const n = net.nearestNode(p.x + Math.cos(a + k * 1.57) * 60 - Math.cos(a) * 60, p.z + Math.sin(a + k * 1.57) * 60 - Math.sin(a) * 60, 35); if (n >= 0 && net.comp.get(n) === net.comp.get(L.a)) p.loop.push(n); } } if (p.loop.length > 1) node = p.loop[++p.leg % p.loop.length]; }
    else if (Math.random() < 0.6) { const pl = this.game.player; poi = this.randomPoi((p.x + pl.x) / 2, (p.z + pl.z) / 2, 110); if (poi) node = this.nodeOf(poi); }
    for (let k = 0; k < 6 && node < 0 && net.good.length; k++) { poi = null; const q = pick(net.good, Math.random()); if (Math.hypot(net.x[q] - p.x, net.z[q] - p.z) > 35 || k > 4) node = q; }
    const path = node >= 0 ? net.route(L, s, node, this.time, p.id) : null;
    if (path) { p.path = path; p.goal = poi; } else { if (p.loop) p.loop = null; p.goal = null; p.path = net.wander(L, Math.random() < 0.5, 6, this.time, () => Math.random()); }
    p.i = 0; p.cleared = null;
  }
  idle(p, dur) { this.leave(p); p.set('idle', dur ?? rnd(5, 18)); if (!p.char.look.bag && Math.random() < 0.35) { p.onPhone = true; p.phoneT = p.dur; } }
  arrive(p) {
    if (p.role === 'jogger') { this.newGoal(p); return; }
    if (p.goal) { const g = p.goal, f = this.frame(p); p.lat = (g.x - p.x) * f.dz - (g.z - p.z) * f.dx > 0 ? 1 : -1; p.set('shop', rnd(6, 20)); } else if (Math.random() < 0.55) this.idle(p); else this.newGoal(p);
  }
  converse(a, b) { this.leave(a); this.leave(b); const dur = rnd(10, 32); a.set('talk', dur); b.set('talk', dur + 0.4); a.partner = b; b.partner = a; a.speak = 1; b.speak = 0; a.onPhone = b.onPhone = false; a.chatT = b.chatT = dur + rnd(40, 90); }
  leave(p) { if (p.partner) { const q = p.partner; p.partner = null; if (q.partner === p) { q.partner = null; if (q.state === 'talk') q.dur = Math.min(q.dur, q.t + 0.8); } } p.onPhone = false; }
  // Travel frame of the current link: start point, direction, lateral limits (left positive).
  frame(p, i = p.i, o = p.f || (p.f = {})) {
    const q = p.path[i], L = q.L; if (q.rev) { o.x = this.net.x[L.b]; o.z = this.net.z[L.b]; o.dx = -L.dx; o.dz = -L.dz; o.lo = -L.hi; o.hi = -L.lo; o.enter = L.len - L.exit; o.exit = L.len - L.enter; } else { o.x = L.ax; o.z = L.az; o.dx = L.dx; o.dz = L.dz; o.lo = L.lo; o.hi = L.hi; o.enter = L.enter; o.exit = L.exit; } o.L = L; o.len = L.len; return o;
  }

  // ---------------- reactions ----------------
  say(p, name, volume = 0.7) { if (this.soundT > 0 || p.dist > 60) return; this.soundT = 0.18; this.game.audio.playOneShot(name, { position: { x: p.x, y: p.y + 1.5, z: p.z }, volume }); }
  step(p) { if (p.dist < 12) this.game.audio.playOneShot('footstep', { position: { x: p.x, y: 0.1, z: p.z }, volume: 0.16 }); }
  react(p) {
    const kind = p.reaction; p.reaction = null; if (p.down) return; this.leave(p);
    if (kind === 'flee') this.flee(p); else if (kind === 'cower') { p.set('cower', rnd(4, 8)); this.say(p, 'npc_gasp', 0.8); }
    else { p.set('look', rnd(1.5, 3.5)); if (Math.random() < 0.4) this.say(p, 'npc_gasp', 0.5); }
  }
  flee(p) {
    this.leave(p); p.set('flee', rnd(7, 13)); this.say(p, Math.random() < 0.5 ? 'npc_shout' : 'npc_gasp', 0.9); this.fleePath(p);
  }
  fleePath(p) {
    const net = this.net, T = p.threat; let L = p.path?.[p.i]?.L; if (!L || L.blocked) L = net.nearestLink(p.x, p.z); if (!L) { p.path = null; return; } const rev = (p.x - T.x) * L.dx + (p.z - T.z) * L.dz < 0;
    p.path = net.wander(L, rev, 9, this.time, (n, l) => Math.hypot(net.x[n] - T.x, net.z[n] - T.z) + Math.random() * 3 - (l.cross === 1 ? 7 : 0)); p.i = 0; p.cleared = null;
  }
  knock(p, vx, vz, vy, source) {
    const g = this.game, P = g.physics; this.leave(p); p.reaction = null; const v = Math.hypot(vx, vz), d = v / 2.6; if (v > 0.1) { const h = P.castRay(p.x, 0.6, p.z, vx / v, 0, vz / v, d + 0.4, GROUPS.qSight); let k = h ? Math.max(0, h.toi - 0.4) / d : 1; if (g.world.isWater(p.x + vx / 2.6 * k, p.z + vz / 2.6 * k)) k = 0; vx *= k; vz *= k; }
    p.fallDir = vx * Math.sin(p.heading) + vz * Math.cos(p.heading) > 0 ? 1 : -1; if (v > 0.5) p.aimHeading = Math.atan2(vx * p.fallDir, vz * p.fallDir); else p.aimHeading = p.heading;
    p.set('down', rnd(4, 7)); p.vx = vx; p.vz = vz; p.vy = vy; p.crossing = false; this.say(p, 'npc_gasp', 1); g.audio.playOneShot('punch_hit', { position: { x: p.x, y: 1, z: p.z }, volume: 0.7 }); g.onPedDown?.(p, source);
  }
  // Vehicles: solid when slow, dangerous when fast.
  vehicles(p) {
    const now = this.time; p.carAhead = 0; const sh = Math.sin(p.heading), ch = Math.cos(p.heading);
    for (const v of this.game.vehicles.list) {
      const dx = p.x - v.x, dz = p.z - v.z, d2 = dx * dx + dz * dz; if (d2 > 2500 || v.sinking) continue; const sp = v.speed || 0, as = Math.abs(sp); if (as < 3 && d2 > 64) continue;
      const sg = sp < 0 ? -1 : 1, fx = Math.sin(v.heading) * sg, fz = Math.cos(v.heading) * sg;
      if (d2 < 36) { const h = (v.y || 0) < 1.3 ? v.hitsPoint(p.x, p.z, 0.27) : null;
        if (h) {
          const s = Math.sin(v.heading), c = Math.cos(v.heading), hw = v.spec.wid / 2 + 0.28, hl = v.spec.len / 2 + 0.28;
          if (as > 3 && !(p.hitT > now)) { p.hitT = now + 1.5; const side = Math.sign(h.lx) || 1, k = Math.min(as, 16) * 0.75; const dmg = clamp((as * 3.6 - 8) * 1.5, 5, 130); const kx = fx * k + c * side * 1.4, kz = fz * k - s * side * 1.4;
            if (!p.down) { p.health = Math.max(0, p.health - dmg); p.char.flinch = 1; p.threat.x = v.x; p.threat.z = v.z; if (v.playerDriven) this.game.onCrime?.('hitPed', { x: p.x, y: p.y, z: p.z }, clamp(as / 15, 0.25, 1)); this.knock(p, kx, kz, 1.2 + as * 0.14, v); this.alarm(p.x, p.z, 22, 'crash'); } return; }
          if (p.down) continue;
          // slide out of the bodywork by the shallowest side
          const ox = hw - Math.abs(h.lx), oz = hl - Math.abs(h.lz); let lx = 0, lz = 0; if (ox < oz) lx = Math.sign(h.lx || 1) * ox; else lz = Math.sign(h.lz || 1) * oz; p.x += lx * c + lz * s; p.z += -lx * s + lz * c;
          if (as > 0.6 && !(p.hitT > now)) { p.hitT = now + 2.5; this.say(p, 'npc_shout', 0.8); p.threat.x = v.x; p.threat.z = v.z; if (p.state !== 'flee') { this.leave(p); const l = Math.hypot(dx, dz) || 1; p.vx = dx / l * 1.8; p.vz = dz / l * 1.8; p.set('stagger', 0.5); p.reaction = 'look'; p.reactT = 0.5; } }
        } else if (!p.down && v.hitsPoint(p.x + sh * 1.2, p.z + ch * 1.2, 0.35)) p.carAhead = (v.x - p.x) * ch - (v.z - p.z) * sh > 0 ? -1 : 1;
      }
      // leap clear of something bearing down on them
      if (as > 4 && p.dodgeT <= now && !p.down && p.state !== 'dodge' && p.state !== 'getup') { const al = dx * fx + dz * fz - v.spec.len / 2, la = dx * fz - dz * fx; if (al > 0 && al < as * 0.85 && Math.abs(la) < v.spec.wid / 2 + 0.35) { p.dodgeT = now + 1.6; if (Math.random() < (p.role === 'old' ? 0.35 : 0.75)) { let sd = la >= 0 ? 1 : -1; const P = this.game.physics; if (P.castRay(p.x, 0.6, p.z, fz * sd, 0, -fx * sd, 2, GROUPS.qSight)) sd = -sd; this.leave(p); p.vx = fz * sd * 4.6; p.vz = -fx * sd * 4.6; p.threat.x = v.x; p.threat.z = v.z; p.set('dodge', 0.45); this.say(p, 'npc_gasp', 1); } } }
    }
  }
  playerContact(p, dt) {
    const pl = this.game.player; if (pl.state !== 'foot' || p.down || p.state === 'getup') return; const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz); if (d > 3) return; const nx = d > 0.01 ? dx / d : 1, nz = d > 0.01 ? dz / d : 0;
    if (d < 0.62) { p.x += nx * (0.62 - d); p.z += nz * (0.62 - d); const into = Math.sin(pl.facing) * nx + Math.cos(pl.facing) * nz;
      if (pl.moveSpeed > 2.2 && into > 0.35 && p.state !== 'stagger' && p.state !== 'flee' && p.state !== 'cower') { this.leave(p); p.threat.x = pl.x; p.threat.z = pl.z; p.vx = nx * Math.min(3, pl.moveSpeed * 0.6); p.vz = nz * Math.min(3, pl.moveSpeed * 0.6); p.char.flinch = 1; p.set('stagger', 0.5); p.reaction = 'look'; p.reactT = 0.5; p.noticeT = this.time + 10; this.say(p, Math.random() < 0.6 ? 'npc_gasp' : 'npc_shout', 0.8); } }
    if (d < 2.3 && pl.moveSpeed < 0.5 && p.noticeT < this.time) { p.noticeT = this.time + rnd(9, 16); p.lookT = this.time + rnd(1.5, 2.8); p.lookAt = pl; }
  }

  // ---------------- crossing rules ----------------
  mayCross(p, f) {
    const L = f.L, G = this.game.world.graph, need = (f.exit - f.enter) / Math.max(1, p.pace * 1.2), mid = (f.enter + f.exit) / 2, cx = f.x + f.dx * mid, cz = f.z + f.dz * mid; let window = need + 1.5;
    if (L.sig) { if (!G.pedCanCross(L.sig, L.road)) return false; const t = G.time; G.time = t + Math.min(need, 5.5); const ok = G.pedCanCross(L.sig, L.road); G.time = t; if (!ok) return false; window = 1.2; }
    for (const v of this.game.vehicles.list) { const as = Math.abs(v.speed || 0); if (as < 1) continue; const sg = v.speed < 0 ? -1 : 1, fx = Math.sin(v.heading) * sg, fz = Math.cos(v.heading) * sg, dx = cx - v.x, dz = cz - v.z, al = dx * fx + dz * fz; if (al < -3 || al > as * window + 4) continue; if (Math.abs(dx * fz - dz * fx) < (f.exit - f.enter) / 2 + 3) return false; }
    return true;
  }

  // ---------------- movement ----------------
  // Walk along the path at the wanted speed. Returns true at the end of the path.
  travel(p, dt, want, panic) {
    let f = this.frame(p), s = (p.x - f.x) * f.dx + (p.z - f.z) * f.dz;
    while (s > f.len - 0.3) { if (p.i >= p.path.length - 1) { p.crossing = false; this.brake(p, dt); return true; } p.i++; f = this.frame(p); s = (p.x - f.x) * f.dx + (p.z - f.z) * f.dz; if (s < 0.6 || f.len < 1) { if (s < f.len - 0.3 || p.i >= p.path.length - 1) break; } }
    const L = f.L; p.crossing = L.cross === 1 && s > f.enter - 0.1 && s < f.exit;
    if (L.cross && p.cleared !== L && s < f.enter + 0.25 && s > f.enter - 0.8 - want * 0.25 && f.enter > 0.05) { if ((panic && this.mayCrossFast(f)) || this.mayCross(p, f)) p.cleared = L; else { if (!panic) { p.set('wait'); p.waitT = 0; } this.brake(p, dt); p.crossing = false; return false; } }
    if (p.crossing && !panic) want = Math.max(want, Math.min(want * 1.2, 1.9));
    // lateral wish: keep left, go round people, posts and parked cars
    const lat = (p.x - f.x) * f.dz - (p.z - f.z) * f.dx; let goal = clamp(p.lat, f.lo, f.hi), slow = 1; const lx = f.dz, lz = -f.dx;
    const dodge = (ox, oz, ovx, ovz, still) => { const rx = ox - p.x, rz = oz - p.z, ah = rx * f.dx + rz * f.dz; if (ah < -0.1 || ah > 2.8) return; const sd = rx * lx + rz * lz; if (Math.abs(sd) > 0.75) return; const along = ovx * f.dx + ovz * f.dz; if (along > want - 0.1) return; const side = sd > (still || along > 0 ? 0 : 0.3) ? -1 : 1; let g = lat + sd + side * 0.8; if (g > f.hi + 0.05 || g < f.lo - 0.05) { const g2 = lat + sd - side * 0.8; if (g2 <= f.hi && g2 >= f.lo) g = g2; else if (along > 0.3 && ah < 1.2) slow = Math.min(slow, Math.max(0.35, along / want)); } goal = clamp(g, f.lo, f.hi); };
    if (p.dist < D_HALF) { for (const q of this.list) if (q !== p && Math.abs(q.x - p.x) < 3 && Math.abs(q.z - p.z) < 3 && !(q.down && q.t < 0.3)) dodge(q.x, q.z, q.vx, q.vz, q.speed < 0.2); const pl = this.game.player; if (pl.state === 'foot') dodge(pl.x, pl.z, pl.vel.x, pl.vel.z, pl.moveSpeed < 0.2); }
    p.poleT -= dt; if (p.poleT <= 0) { p.poleT = 0.2; p.poleLat = null; let bd = 3; this.net.poles.query(p.x, p.z, 3, o => { const rx = o.x - p.x, rz = o.z - p.z, ah = rx * f.dx + rz * f.dz, m = o.r + 0.34; if (ah < -0.2 || ah > bd) return; const ol = (o.x - f.x) * lx + (o.z - f.z) * lz; if (Math.abs(ol - goal) > m && Math.abs(ol - lat) > m) return; const a = ol + m + 0.05, b = ol - m - 0.05, okA = a <= f.hi + 0.25, okB = b >= f.lo - 0.25; bd = ah; p.poleLat = okA && (!okB || Math.abs(a - lat) < Math.abs(b - lat)) ? a : okB ? b : Math.abs(a - f.hi) < Math.abs(b - f.lo) ? a : b; }); }
    if (p.poleLat !== null) goal = p.poleLat; if (p.carAhead) goal = clamp(lat + p.carAhead * 1.2, f.lo - 0.2, f.hi + 0.2);
    // steer at a point ahead on the path
    const look = 1.1 + want * 0.35; let tx, tz, sa = Math.max(s, 0) + look; if (sa <= f.len || p.i >= p.path.length - 1 || (p.path[p.i + 1].L.cross && p.cleared !== p.path[p.i + 1].L)) { sa = Math.min(sa, f.len + 0.4); tx = f.x + f.dx * sa + lx * goal; tz = f.z + f.dz * sa + lz * goal; } else { const n = this.frame(p, p.i + 1, p.f2 || (p.f2 = {})), r = Math.min(sa - f.len, n.len), g = clamp(goal, n.lo, n.hi); tx = n.x + n.dx * r + n.dz * g; tz = n.z + n.dz * r - n.dx * g; }
    let dx = tx - p.x, dz = tz - p.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; const turn = Math.abs(angleDiff(p.heading, Math.atan2(dx, dz))); if (turn > 1.2) slow *= 0.45; const k = 1 - Math.exp(-7 * dt); p.vx += (dx * want * slow - p.vx) * k; p.vz += (dz * want * slow - p.vz) * k; p.heading = dampAngle(p.heading, Math.atan2(dx, dz), 7, dt);
    // stuck?
    p.stuckT += dt; if (p.stuckT > 3) { p.stuckT = 0; if (Math.hypot(p.x - p.px, p.z - p.pz) < Math.min(0.9, want)) { L.avoidT = this.time + 25; if (panic) this.fleePath(p); else { p.path = [{ L, rev: !p.path[p.i].rev }]; p.i = 0; p.lat = -p.lat; p.goal = null; p.needRoute = true; } } p.px = p.x; p.pz = p.z; }
    return false;
  }
  mayCrossFast(f) { const cx = f.x + f.dx * (f.enter + f.exit) / 2, cz = f.z + f.dz * (f.enter + f.exit) / 2; for (const v of this.game.vehicles.list) { const as = Math.abs(v.speed || 0); if (as > 3 && Math.hypot(v.x - cx, v.z - cz) < as * 1.3 + 3) return false; } return true; }
  brake(p, dt) { const k = Math.exp(-9 * dt); p.vx *= k; p.vz *= k; }
  // Shuffle to a lateral offset / face a point while standing.
  stand(p, dt, face) { this.brake(p, dt); if (face !== null) p.heading = dampAngle(p.heading, face, 5, dt); }
  settle(p, dt) { const f = this.frame(p), goal = p.lat > 0.3 ? f.hi : p.lat < -0.3 ? f.lo : clamp(p.lat, f.lo, f.hi), e = goal - ((p.x - f.x) * f.dz - (p.z - f.z) * f.dx); if (Math.abs(e) > 0.12 && p.t < 4 && !f.L.cross) { const v = clamp(e * 2, -0.7, 0.7); p.vx = f.dz * v; p.vz = -f.dx * v; } else this.brake(p, dt); }
  // Pull back into the walkable strip.
  corridor(p, dt) {
    if (!p.path || p.state === 'dodge') return; const f = this.frame(p), rx = p.x - f.x, rz = p.z - f.z, s = rx * f.dx + rz * f.dz, lat = rx * f.dz - rz * f.dx; const pad = p.poleLat !== null ? 0.2 : 0.02; let el = lat > f.hi + pad ? f.hi + pad - lat : lat < f.lo - pad ? f.lo - pad - lat : 0, es = s < -0.5 ? -0.5 - s : s > f.len + 0.5 ? f.len + 0.5 - s : 0; if (!el && !es) return;
    const m = 2.2 * dt; el = clamp(el, -m, m); es = clamp(es, -m, m); p.x += f.dx * es + f.dz * el; p.z += f.dz * es - f.dx * el;
  }
  separate(p, dt) {
    for (const q of this.list) { if (q === p || q.down) continue; const dx = p.x - q.x, dz = p.z - q.z, d2 = dx * dx + dz * dz; if (d2 > 0.3 || d2 < 1e-6) continue; const d = Math.sqrt(d2), k = Math.min(0.55 - d, 1.6 * dt); if (k <= 0) continue; const nx = dx / d, nz = dz / d; p.x += (nx + nz * 0.5) * k; p.z += (nz - nx * 0.5) * k; }
    this.net.poles.query(p.x, p.z, 0.5, o => { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = o.r + 0.2; if (d < m && d > 1e-3) { const k = Math.min(m - d, 3 * dt); p.x += dx / d * k; p.z += dz / d * k; } });
  }

  // ---------------- behaviour ----------------
  think(p, dt) {
    const g = this.game, c = p.char; p.t += dt; p.calmT = Math.max(0, p.calmT - dt); p.chatT -= dt; const toward = (x, z) => Math.atan2(x - p.x, z - p.z);
    if (p.reaction) { p.reactT -= dt; if (p.reactT <= 0 && p.state !== 'stagger' && p.state !== 'dodge') this.react(p); }
    let hands = 0, crouch = 0, talk = 0, phone = p.onPhone ? 1 : 0; const rain = g.env.isRaining && p.role !== 'jogger' ? 1.22 : 1;
    if (!p.path && p.state !== 'down') { const L = this.net.nearestLink(p.x, p.z, 40); if (L) { p.path = [{ L, rev: false }]; p.i = 0; } else { this.brake(p, dt); p.lost = (p.lost || 0) + dt; if (p.lost > 5) p.dist = 1e9; return; } }
    switch (p.state) {
      case 'walk': {
        if (p.needRoute) { if (this.routes < 1) this.plan(p); else { this.brake(p, dt); break; } }
        if (p.phoneT > 0) { p.phoneT -= dt; if (p.phoneT <= 0) p.onPhone = false; } else if (p.role !== 'jogger' && !c.look.bag && Math.random() < dt * 0.006) { p.onPhone = true; p.phoneT = rnd(12, 40); }
        if (this.travel(p, dt, p.pace * rain * (p.onPhone ? 0.85 : 1), false)) this.arrive(p); break; }
      case 'wait': { const f = this.frame(p); this.stand(p, dt, Math.atan2(f.dx, f.dz)); p.waitT += dt; p.lookGoal = Math.sin(p.t * 1.3 + p.id) * 0.9; if (p.t > 0.7) { p.t = 0; if (this.mayCross(p, f)) { p.cleared = f.L; p.state = 'walk'; p.stuckT = 0; p.px = p.x; p.pz = p.z; } else if (p.waitT > 60) { f.L.avoidT = this.time + 30; const q = p.path[p.i - 1]; p.path = [q ? { L: q.L, rev: !q.rev } : { L: f.L, rev: !p.path[p.i].rev }]; this.newGoal(p); p.i = 0; } } break; }
      case 'idle': this.settle(p, dt); if (!p.onPhone) { if (Math.random() < dt * 0.5) p.lookGoal = rnd(-1, 1); } else p.lookGoal = 0; if (p.t > p.dur) this.newGoal(p); break;
      case 'shop': this.settle(p, dt); p.heading = dampAngle(p.heading, p.goal ? toward(p.goal.x, p.goal.z) : p.heading, 4, dt); if (Math.random() < dt * 0.4) p.lookGoal = rnd(-0.6, 0.6); if (p.t > p.dur) this.newGoal(p); break;
      case 'talk': {
        const q = p.partner; if (!q || p.t > p.dur) { if (q && Math.random() < 0.3) { c.play('wave', 1.1); } this.newGoal(p); break; }
        const d = Math.hypot(q.x - p.x, q.z - p.z) || 1; if (d > 4.5) { this.newGoal(p); break; } p.heading = dampAngle(p.heading, toward(q.x, q.z), 6, dt); const v = d > 1.15 ? 0.8 : d < 0.8 ? -0.5 : 0; if (v) { p.vx = (q.x - p.x) / d * v; p.vz = (q.z - p.z) / d * v; } else this.brake(p, dt);
        if (p.speak && Math.random() < dt * 0.3) { p.speak = 0; q.speak = 1; } talk = d < 1.5 ? (p.speak ? 1 : 0) : 0; p.lookGoal = 0; break; }
      case 'look': this.stand(p, dt, toward(p.threat.x, p.threat.z)); p.lookGoal = 0; if (p.t > p.dur) { p.calmT = 8; this.newGoal(p); } break;
      case 'cower': this.stand(p, dt, toward(p.threat.x, p.threat.z)); hands = p.hands || 0.6; crouch = p.hands >= 1 ? 0.25 : 1; if (p.t > p.dur) { if (Math.hypot(p.x - p.threat.x, p.z - p.threat.z) < 25) this.flee(p); else { p.calmT = 10; this.newGoal(p); } } break;
      case 'flee': {
        const done = !p.path || this.travel(p, dt, (p.role === 'old' ? 2.3 : 4.1 + (1 - p.bravery) * 1.2), true); const d = Math.hypot(p.x - p.threat.x, p.z - p.threat.z); if (p.t > p.dur && d > 25 || p.t > 25) { p.calmT = 12; if (Math.random() < 0.4) this.idle(p, rnd(3, 7)); else this.newGoal(p); } else if (done && p.t < p.dur) { if (d > 45) p.t = p.dur; else this.fleePath(p); } break; }
      case 'stagger': case 'dodge': this.brakeSoft(p, dt); if (p.t > p.dur) { const was = p.state; if (was === 'dodge') { if (p.bravery < 0.5) this.flee(p); else { p.set('look', 1.8); this.say(p, 'npc_shout', 0.9); } } else if (p.reaction) this.react(p); else this.newGoal(p); } break;
      case 'down': {
        const k = Math.exp(-2.6 * dt); p.x += 0; p.vx *= k; p.vz *= k; p.fall = Math.min(1, p.fall + dt * 4); p.heading = dampAngle(p.heading, p.aimHeading ?? p.heading, 9, dt); p.vy -= 11 * dt; if (p.t > p.dur && p.health > 0) { p.health = Math.max(p.health, 35); p.set('getup', 0.9); p.vx = p.vz = 0; } break; }
      case 'getup': p.fall = Math.max(0, 1 - p.t / 0.8); crouch = p.fall * 0.8; if (p.t > p.dur) { p.fall = 0; const L = this.net.nearestLink(p.x, p.z, 40); if (L) { p.path = [{ L, rev: false }]; p.i = 0; } if (p.bravery > 0.75) { p.set('look', 2.5); this.say(p, 'npc_shout', 0.9); } else this.flee(p); } break;
    }
    if (p.state !== 'wait' && p.state !== 'idle' && p.state !== 'shop') p.lookGoal = 0; if (p.health > 0 && p.health < 100) p.health = Math.min(100, p.health + dt * 0.8);
    if (p.lookT > this.time && p.lookAt && p.state !== 'flee' && !p.down) { const a = angleDiff(p.heading, toward(p.lookAt.x, p.lookAt.z)); p.lookGoal = clamp(a, -1.2, 1.2); if (Math.abs(a) > 1.2 && p.speed < 0.2 && p.state === 'idle') p.heading = dampAngle(p.heading, p.heading + a, 3, dt); }
    p.lookYaw = damp(p.lookYaw, p.lookGoal, 5, dt); c.handsUp = damp(c.handsUp, hands, 9, dt); c.crouch = damp(c.crouch, crouch, 8, dt); c.talk = damp(c.talk, talk, 5, dt); c.listen = damp(c.listen || 0, p.state === 'talk' && !talk ? 1 : 0, 5, dt); c.phone = damp(c.phone, phone && p.state !== 'flee' && !p.down ? 1 : 0, 5, dt);
  }
  brakeSoft(p, dt) { const k = Math.exp(-3 * dt); p.vx *= k; p.vz *= k; }

  tick(p, dt) {
    if (p.dist < D_HALF) { this.vehicles(p); this.playerContact(p, dt); }
    this.think(p, dt); p.x += p.vx * dt; p.z += p.vz * dt;
    if (!p.down && p.state !== 'getup') { this.separate(p, dt); this.corridor(p, dt); }
    p.groundT -= dt; if (p.groundT <= 0) { if (p.dist < D_HALF) { p.groundT = 0.12; const h = this.game.physics.castRay(p.x, 1.1, p.z, 0, -1, 0, 2, GROUPS.qWheel); p.gy = h ? Math.max(0, 1.1 - h.toi) : 0; } else { p.groundT = 0.5; p.gy = p.crossing ? 0 : 0.13; } }
    if (p.down) { p.y = Math.max(p.gy, p.y + p.vy * dt); if (p.y <= p.gy) p.vy = 0; } else p.y = damp(p.y, p.gy, 14, dt);
  }
  restoreHead(p) { if (p.headQ) { p.char.head.quaternion.copy(p.headQ); p.headQ = null; } }
  animate(p, dt) {
    const c = p.char; if (p.headQ) c.head.quaternion.copy(p.headQ); c.speed = damp(c.speed, p.down || p.state === 'getup' ? 0 : p.speed, 10, dt); c.lookYaw = p.lookYaw; c.update(dt); if (c.rigged) return;
    if (Math.abs(p.lookYaw) > 0.02) { p.headQ = (p._hq || (p._hq = c.head.quaternion.clone())).copy(c.head.quaternion); const h = Math.sin(p.lookYaw * 0.4), w = Math.cos(p.lookYaw * 0.4), q = c.head.quaternion; q.set(q.x * w - q.z * h, q.y * w + q.w * h, q.z * w + q.x * h, q.w * w - q.y * h); } else p.headQ = null;
  }
  place(p) { const o = p.char.group; o.position.set(p.x, p.y + p.fall * 0.18, p.z); o.rotation.set(p.fall * 1.45 * p.fallDir, p.heading, 0); }

  update(dt) {
    const g = this.game, pl = g.player; if (!pl || !g.world?.data?.ped || !g.cam) return; const t0 = performance.now(); if (!this.net) this.net = new PedNet(g.world);
    this.time += dt; this.soundT -= dt; this.routes = 0; const net = this.net;
    if (Math.hypot(pl.x - this.lx, pl.z - this.lz) > 60) this.fresh = 1; this.lx = pl.x; this.lz = pl.z; // new session or teleport: fill the streets at once
    net.gather(pl.x, pl.z); net.work(this.fresh > 0 ? 25 : 0.35); if (this.fresh > 0 && !net.queue.length) this.fresh -= dt;
    for (const p of this.list) p.dist = Math.hypot(p.x - pl.x, p.z - pl.z);
    this.popT -= dt; if ((this.popT <= 0 || this.fresh > 0) && !net.dirty) { this.popT = 0.25; this.populate(); }
    this.chatT -= dt; if (this.chatT <= 0) { this.chatT = 1.2; this.matchTalkers(); }
    for (const p of this.list.slice()) {
      if (p.removed) continue; p.frame++; const c = p.char, far = p.dist > D_HALF; let moved = dt;
      if (far) { p.acc += dt; if (p.acc >= 0.25) { moved = p.acc; p.acc = 0; this.tick(p, moved); } else { c.group.visible = p.dist < D_HIDE; continue; } } else this.tick(p, dt);
      const show = p.dist < D_HIDE; c.group.visible = show; if (!show) continue; this.place(p); p.animAcc += moved;
      const every = far ? 1 : p.dist > D_FULL ? 2 : p.dist > 12 && !this.inView(p.x, p.z) ? 4 : 1; c.setLod?.(p.dist > (c.lod ? 13 : 15) ? 1 : 0); if (p.frame % every === 0) { this.animate(p, Math.min(p.animAcc, 0.25)); p.animAcc = 0; } c.mesh.castShadow = p.dist < 45;
    }
    const ms = performance.now() - t0; this.stats.ms += (ms - this.stats.ms) * 0.02; this.stats.max = Math.max(this.stats.max * 0.995, ms);
  }
  matchTalkers() {
    const L = this.list, ok = p => p.chatT <= 0 && !p.reaction && (p.state === 'walk' || p.state === 'idle') && p.role !== 'jogger' && !p.crossing && p.path && !p.path[p.i].L.cross;
    for (let i = 0; i < L.length; i++) if (ok(L[i])) for (let j = i + 1; j < L.length; j++) if (ok(L[j]) && Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z) < 3) { if (Math.random() < 0.5) { L[j].path = [{ L: L[i].path[L[i].i].L, rev: false }]; L[j].i = 0; this.converse(L[i], L[j]); } else L[i].chatT = L[j].chatT = 8; return; }
  }
}

// ------------------------------------------------------------------------------------------------ ray maths (unit direction, -1 = miss)
function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) { const x = ox - cx, y = oy - cy, z = oz - cz, b = x * dx + y * dy + z * dz, c = x * x + y * y + z * z - r * r; if (c < 0) return 0; const h = b * b - c; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t >= 0 ? t : -1; }
function rayCapsule(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, r) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, px = ox - ax, py = oy - ay, pz = oz - az, uu = ux * ux + uy * uy + uz * uz, ud = ux * dx + uy * dy + uz * dz, up = ux * px + uy * py + uz * pz, dp = dx * px + dy * py + dz * pz, pp = px * px + py * py + pz * pz;
  const a = uu - ud * ud, b = uu * dp - up * ud, c = uu * pp - up * up - r * r * uu; let best = -1; if (a > 1e-9) { const h = b * b - a * c; if (h < 0) return -1; const t = (-b - Math.sqrt(h)) / a, y = up + t * ud; if (y > 0 && y < uu) return t >= 0 ? t : c < 0 && up > 0 && up < uu ? 0 : -1; }
  const s = raySphere(ox, oy, oz, dx, dy, dz, ax, ay, az, r), e = raySphere(ox, oy, oz, dx, dy, dz, bx, by, bz, r); best = s < 0 ? e : e < 0 ? s : Math.min(s, e); return best;
}
