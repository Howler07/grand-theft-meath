// Road graph: drivable network built from the region file. Provides lane geometry (left-hand traffic),
// nearest-road queries, A* routing and traffic-signal timing.
import { SpatialHash, MinHeap, segDist2 } from '../core/util.js';

export const F = { ROUNDABOUT: 1, BRIDGE: 2, URBAN: 4, TUNNEL: 8, LINK: 16, SIDEWALK: 32, AISLE: 64, DRIVEWAY: 128 };
export const NF = { SIGNAL: 1, MINI: 2, PEDSIG: 4 };
// class index: 0 motorway, 1 motorway link, 2 primary, 3 link, 4 secondary, 5 tertiary, 6 unclassified, 7 residential, 8 service
const tmp = [0];

export class RoadGraph {
  constructor(data) {
    this.names = data.names;
    this.nodes = data.nodes.map((n, i) => ({ id: i, x: n[0], z: n[1], flags: n[2], edges: [], signal: null }));
    this.edges = data.edges.map((e, i) => {
      const n = e.p.length / 2; const px = new Float32Array(n), pz = new Float32Array(n), cum = new Float32Array(n);
      for (let k = 0; k < n; k++) { px[k] = e.p[k * 2]; pz[k] = e.p[k * 2 + 1]; if (k) cum[k] = cum[k - 1] + Math.hypot(px[k] - px[k - 1], pz[k] - pz[k - 1]); }
      return { id: i, a: e.a, b: e.b, px, pz, cum, n, len: cum[n - 1], cls: e.c, name: e.n >= 0 ? data.names[e.n] : null, oneway: !!e.o, lanes: e.l, speed: e.s / 3.6, width: e.w, flags: e.f, ca: e.ca, cb: e.cb,
        lanesF: e.o ? Math.max(1, e.l) : Math.max(1, Math.floor(e.l / 2)), lanesB: e.o ? 0 : Math.max(1, Math.floor(e.l / 2)), vehF: [], vehB: [] };
    });
    for (const e of this.edges) { this.nodes[e.a].edges.push({ e, out: true }); this.nodes[e.b].edges.push({ e, out: false }); }
    // spatial index over edge segments
    this.hash = new SpatialHash(60);
    for (const e of this.edges) for (let k = 1; k < e.n; k++) this.hash.insertBox(Math.min(e.px[k - 1], e.px[k]) - 1, Math.min(e.pz[k - 1], e.pz[k]) - 1, Math.max(e.px[k - 1], e.px[k]) + 1, Math.max(e.pz[k - 1], e.pz[k]) + 1, e.id * 4096 + k);
    this._setupSignals();
    this.time = 0;
  }

  // ----- geometry -----
  // Point at distance s along edge centreline. out = {x,z,dx,dz}
  pointAt(e, s, out) {
    const { px, pz, cum, n } = e; if (s <= 0) s = 0; else if (s >= e.len) s = e.len;
    let lo = 1, hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m + 1; else hi = m; }
    const k = lo, seg = cum[k] - cum[k - 1] || 1e-6; const t = (s - cum[k - 1]) / seg; const dx = (px[k] - px[k - 1]) / seg, dz = (pz[k] - pz[k - 1]) / seg;
    out.x = px[k - 1] + (px[k] - px[k - 1]) * t; out.z = pz[k - 1] + (pz[k] - pz[k - 1]) * t; out.dx = dx; out.dz = dz; return out;
  }
  // Lateral offset (metres to the LEFT of a->b) of the centre of lane `lane` for travel direction dir (+1 a->b, -1 b->a).
  laneOffset(e, dir, lane = 0) {
    if (e.oneway) { const lw = e.width / e.lanesF; return ((e.lanesF - 1) / 2 - lane) * lw; }
    const half = e.width / 2, n = dir > 0 ? e.lanesF : e.lanesB, lw = half / n; const off = half - lw * (lane + 0.5); // lane 0 = kerb side
    return dir > 0 ? off : -off;
  }
  // Position on a lane. s measured from a. out = {x,z,dx,dz} with dx,dz = travel direction.
  lanePoint(e, dir, lane, s, out) {
    this.pointAt(e, s, out); const off = this.laneOffset(e, dir, lane); out.x += out.dz * off; out.z -= out.dx * off; if (dir < 0) { out.dx = -out.dx; out.dz = -out.dz; } return out;
  }
  // Nearest edge to a point. filter(edge) optional. Returns {edge, s, d, x, z, side} or null. side>0 = left of a->b.
  nearest(x, z, maxD = 60, filter) {
    let best = null, bd = maxD * maxD; const seen = this._seen || (this._seen = new Set()); seen.clear();
    this.hash.query(x, z, maxD, code => {
      if (seen.has(code)) return; seen.add(code); const e = this.edges[Math.floor(code / 4096)], k = code % 4096; if (filter && !filter(e)) return;
      const d2 = segDist2(x, z, e.px[k - 1], e.pz[k - 1], e.px[k], e.pz[k], tmp); if (d2 < bd) { bd = d2; const t = tmp[0]; best = best || {}; best.edge = e; best.k = k; best.t = t; }
    });
    if (!best) return null; const e = best.edge, k = best.k, t = best.t; const ax = e.px[k - 1], az = e.pz[k - 1], bx = e.px[k], bz = e.pz[k];
    best.x = ax + (bx - ax) * t; best.z = az + (bz - az) * t; best.s = e.cum[k - 1] + (e.cum[k] - e.cum[k - 1]) * t; best.d = Math.sqrt(bd);
    best.side = ((bz - az) * (x - ax) - (bx - ax) * (z - az)) > 0 ? 1 : -1; // left = (dz,-dx)
    best.dx = bx - ax; best.dz = bz - az; const L = Math.hypot(best.dx, best.dz) || 1; best.dx /= L; best.dz /= L;
    return best;
  }
  // True if point lies on a carriageway / footpath strip of any road (used to keep bridges safe from the water test).
  onRoad(x, z, margin = 2.4) { const n = this.nearest(x, z, 16); return !!n && n.d < n.edge.width / 2 + margin; }
  otherNode(e, nodeId) { return e.a === nodeId ? e.b : e.a; }

  // ----- routing (A*, time-weighted) -----
  // Returns array of {edge, dir} from node `from` to node `to`, or null.
  route(from, to, opts = {}) {
    if (from === to) return [];
    const N = this.nodes.length; const g = this._g || (this._g = new Float32Array(N)), stamp = this._stamp || (this._stamp = new Int32Array(N)), prevE = this._prevE || (this._prevE = new Int32Array(N)), prevN = this._prevN || (this._prevN = new Int32Array(N));
    const run = this._run = (this._run || 0) + 1; const T = this.nodes[to]; const h = n => Math.hypot(n.x - T.x, n.z - T.z) / 28;
    const heap = new MinHeap(); g[from] = 0; stamp[from] = run; prevE[from] = -1; heap.push(h(this.nodes[from]), from); let iter = 0;
    while (heap.size && iter++ < 60000) {
      const u = heap.pop(); if (u === to) break; const nu = this.nodes[u];
      for (const { e, out } of nu.edges) {
        if (e.oneway && !out && !opts.ignoreOneway) continue; if (e.cls === 8 && opts.noService && e.b !== to && e.a !== to) continue;
        const v = out ? e.b : e.a; const cost = g[u] + e.len / (e.speed * (e.cls === 8 ? 0.5 : 1)) + 1.5;
        if (stamp[v] !== run || cost < g[v]) { stamp[v] = run; g[v] = cost; prevE[v] = e.id; prevN[v] = u; heap.push(cost + h(this.nodes[v]), v); }
      }
    }
    if (stamp[to] !== run) return null; const path = []; let n = to;
    while (n !== from) { const e = this.edges[prevE[n]]; const p = prevN[n]; path.push({ edge: e, dir: e.a === p && e.b === n ? 1 : -1 }); n = p; if (path.length > 5000) return null; }
    return path.reverse();
  }
  // Route between two world positions; returns {path, startEdge, endEdge, length} using nearest drivable edges.
  routePoints(x0, z0, x1, z1) {
    const drv = e => e.cls <= 8 && !(e.flags & F.TUNNEL); const A = this.nearest(x0, z0, 300, drv), B = this.nearest(x1, z1, 300, drv); if (!A || !B) return null;
    const a = (A.edge.oneway || A.s > A.edge.len / 2) ? A.edge.b : A.edge.a; const b = B.s > B.edge.len / 2 ? B.edge.b : B.edge.a;
    const path = this.route(a, b, {}); if (!path) return null; let length = 0; for (const p of path) length += p.edge.len;
    return { path, A, B, startNode: a, endNode: b, length };
  }
  // Polyline (flat [x,z,...]) of a route for map / minimap drawing.
  routePolyline(r, x0, z0, x1, z1) {
    const pts = [x0, z0, r.A.x, r.A.z];
    // walk from A along its edge to the start node
    const pushEdge = (e, sFrom, sTo) => { if (sFrom <= sTo) { for (let k = 0; k < e.n; k++) if (e.cum[k] > sFrom && e.cum[k] < sTo) pts.push(e.px[k], e.pz[k]); } else { for (let k = e.n - 1; k >= 0; k--) if (e.cum[k] < sFrom && e.cum[k] > sTo) pts.push(e.px[k], e.pz[k]); } };
    pushEdge(r.A.edge, r.A.s, r.startNode === r.A.edge.b ? r.A.edge.len : 0); let n = this.nodes[r.startNode]; pts.push(n.x, n.z);
    for (const { edge, dir } of r.path) { if (dir > 0) pushEdge(edge, 0, edge.len); else pushEdge(edge, edge.len, 0); const nn = this.nodes[dir > 0 ? edge.b : edge.a]; pts.push(nn.x, nn.z); }
    pushEdge(r.B.edge, r.endNode === r.B.edge.b ? r.B.edge.len : 0, r.B.s); pts.push(r.B.x, r.B.z, x1, z1); return pts;
  }

  // ----- traffic signals -----
  _setupSignals() {
    this.signalNodes = [];
    for (const n of this.nodes) {
      if (!(n.flags & NF.SIGNAL)) continue;
      // group approaches into two phases by bearing
      const inc = n.edges.filter(({ e }) => e.cls <= 7).map(({ e, out }) => { const k = out ? 1 : e.n - 2; return { e, out, ang: Math.atan2(e.pz[k] - n.z, e.px[k] - n.x) }; });
      if (!inc.length) continue; const base = inc[0].ang;
      for (const a of inc) { let d = Math.abs(((a.ang - base) % Math.PI + Math.PI) % Math.PI); if (d > Math.PI / 2) d = Math.PI - d; a.phase = d < Math.PI / 4 ? 0 : 1; }
      const ped = (n.flags & NF.PEDSIG) && inc.length <= 2;
      n.signal = { approaches: inc, ped, offset: (n.id * 7.31) % 60, green: ped ? 34 : 22, amber: 3, allRed: ped ? 9 : 2 };
      this.signalNodes.push(n);
    }
  }
  // Signal state for an approach arriving at node via edge e: 'g' | 'a' | 'r'
  signalState(node, e) {
    const s = node.signal; if (!s) return 'g'; const ap = s.approaches.find(a => a.e === e); const phase = ap ? ap.phase : 0;
    if (s.ped) { const cyc = s.green + s.amber + s.allRed; const t = (this.time + s.offset) % cyc; return t < s.green ? 'g' : t < s.green + s.amber ? 'a' : 'r'; }
    const half = s.green + s.amber + s.allRed, cyc = half * 2; let t = (this.time + s.offset) % cyc; if (phase === 1) t = (t + half) % cyc;
    return t < s.green ? 'g' : t < s.green + s.amber ? 'a' : 'r';
  }
  // Pedestrians may cross at a signal node when vehicles on that edge see red.
  pedCanCross(node, e) { return this.signalState(node, e) === 'r'; }
  update(dt) { this.time += dt; }
}
