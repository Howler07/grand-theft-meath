// Town damage: street furniture that can be knocked over, shot or struck, the loose pieces that result, glass that
// cracks, and the combo counter that rewards a run of it. Nothing here builds the town: it reads what the tile builder
// has already made (instanced props and their "pole" colliders) and takes over the ones listed in BREAKABLE.
//
// To make another prop kind breakable, add a line to BREAKABLE under the name it has in world/props.js
// (game.props[name]). A mesh that is not one of those shared prop geometries can opt in instead with
// mesh.userData.breakable = 'kindName' (or an object of the same fields) before the tile's physics is made.
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { CG, groups } from '../core/config.js';
import { clamp } from '../core/util.js';
import { F } from '../world/roadgraph.js';

// r, h   collider half-width and height in metres, used when the tile gave the prop no pole of its own
// speed  the slowest car (m/s) that knocks it over; below that it is as solid as before
// hp     damage from bullets, sliotars and blows before it goes (a hurley blow is about 58, a pistol round 30)
// mass   kilograms: how much it slows the car and how it tumbles
// sound  metal | plastic | wood        drop  coins | litter | sparks | none
// cash   [min, max] coins dropped      pts   combo points        life  seconds the loose piece stays
export const BREAKABLE = {
  cone: { r: 0.2, h: 0.7, speed: 1.5, hp: 5, mass: 3, sound: 'plastic', pts: 5, life: 25 },
  barrier: { r: 0.5, h: 1.0, speed: 2.5, hp: 30, mass: 14, sound: 'plastic', pts: 8, life: 22 },
  wheelieBin: { r: 0.3, h: 1.1, speed: 2.5, hp: 25, mass: 16, sound: 'plastic', drop: 'litter', cash: [0, 1], pts: 10, life: 22 },
  bin: { r: 0.3, h: 1.0, speed: 4, hp: 50, mass: 30, sound: 'metal', drop: 'litter', cash: [0, 2], pts: 10 },
  binDual: { r: 0.6, h: 1.4, speed: 6, hp: 110, mass: 70, sound: 'metal', drop: 'litter', cash: [0, 3], pts: 15 },
  sign: { r: 0.05, h: 2.5, speed: 4.5, hp: 70, mass: 18, sound: 'metal', pts: 10 },
  busStop: { r: 0.08, h: 2.6, speed: 5, hp: 80, mass: 22, sound: 'metal', pts: 10 },
  fingerPost: { r: 0.1, h: 3, speed: 6, hp: 110, mass: 35, sound: 'metal', pts: 12 },
  infoBoard: { r: 0.4, h: 1.2, speed: 5, hp: 90, mass: 40, sound: 'metal', pts: 12 },
  bollard: { r: 0.12, h: 1.0, speed: 7, hp: 110, mass: 45, sound: 'metal', pts: 10 },
  bikeRack: { r: 0.5, h: 0.8, speed: 6, hp: 110, mass: 30, sound: 'metal', pts: 10 },
  bench: { r: 0.9, h: 0.9, speed: 6.5, hp: 120, mass: 60, sound: 'wood', pts: 12 },
  planter: { r: 0.6, h: 0.8, speed: 7, hp: 130, mass: 90, sound: 'wood', pts: 12 },
  postbox: { r: 0.3, h: 1.5, speed: 7.5, hp: 150, mass: 80, sound: 'metal', drop: 'coins', cash: [3, 6], pts: 20 },
  parkingMeter: { r: 0.12, h: 1.4, speed: 5, hp: 80, mass: 25, sound: 'metal', drop: 'coins', cash: [4, 8], pts: 20 },
  lampSmall: { r: 0.1, h: 5, speed: 8, hp: 260, mass: 70, sound: 'metal', drop: 'sparks', pts: 20, life: 16 },
  lampHeritage: { r: 0.11, h: 5, speed: 9, hp: 300, mass: 90, sound: 'metal', drop: 'sparks', pts: 20, life: 16 },
  lamp: { r: 0.11, h: 7, speed: 9.5, hp: 320, mass: 100, sound: 'metal', drop: 'sparks', pts: 20, life: 16 },
  trafficLight: { r: 0.1, h: 3.2, speed: 9, hp: 280, mass: 80, sound: 'metal', drop: 'sparks', pts: 25, life: 16 },
  telegraphPole: { r: 0.14, h: 8, speed: 15, hp: 600, mass: 180, sound: 'wood', pts: 25, life: 16 },
};
const SIGN_KEY = /^(sign|chevron)/;   // every regulatory and warning sign made by props.js shares the "sign" line
const ATTACH_KEY = /Head$/;           // lamp heads ride on their column

const CG_DEBRIS = 64, G_DEBRIS = groups(CG_DEBRIS, CG.GROUND | CG.STATIC | CG_DEBRIS);   // loose pieces touch the world and each other; cars shove them by hand (see kick)
const CELL = 8, MAX_DEBRIS = 36, COMBO_WINDOW = 4.5;
const cellKey = (cx, cz) => ((cx + 4096) << 13) | (cz + 4096);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _zero = new THREE.Matrix4().makeScale(0, 0, 0), _v = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
const hash = n => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return (n ^ (n >>> 15)) >>> 0; };
const KERB = 0.13, _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color();
// wheelie bins are modelled green; these multiply that into the general-waste green, recycling blue, compost brown and an older grey
const BIN_TINTS = [[1, 1, 1], [0.8, 0.42, 3.3], [3.4, 0.5, 0.55], [1.5, 0.3, 1.2]];

export class Destruct {
  constructor(game) {
    this.game = game; this.grid = new Map(); this.tiles = new Map(); this.debris = []; this.kinds = null; this.attach = null; this.sweepT = 0; this.soundT = 0; this.count = 0; this._near = []; this._tinted = new Map();
    this.glass = new GlassMarks(game);
  }
  // ---- reading the tile ----
  kindOf(o) {
    if (!this.kinds) {
      this.kinds = new Map(); this.attach = new Set(); const P = this.game.props || {};
      for (const key in P) { const K = P[key]; if (!K || !K.geometry || !K.geometry.isBufferGeometry) continue; const cfg = BREAKABLE[key] || (SIGN_KEY.test(key) ? BREAKABLE.sign : null); if (cfg) this.kinds.set(K.geometry, { key, cfg }); else if (ATTACH_KEY.test(key)) this.attach.add(K.geometry); }
    }
    const u = o.userData.breakable; if (u) { const cfg = typeof u === 'object' ? { ...BREAKABLE.sign, ...u } : BREAKABLE[u] || (SIGN_KEY.test(u) ? BREAKABLE.sign : null); return cfg ? { key: typeof u === 'string' ? u : u.kind || 'custom', cfg } : null; }
    return this.kinds.get(o.geometry) || null;
  }
  scan(t) {
    try { this.clutter(t); } catch (e) { console.warn('destruct: street clutter failed', e); }
    const rec = { group: t.group, body: null, props: [] }; this.tiles.set(t, rec); const poles = t.col?.poles || [], ph = new Map();
    for (let i = 0; i < poles.length; i += 4) ph.set(Math.round(poles[i] * 10) * 200003 + Math.round(poles[i + 1] * 10), i >> 2);
    const poleAt = (x, z) => { const kx = Math.round(x * 10), kz = Math.round(z * 10); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const i = ph.get((kx + a) * 200003 + kz + b); if (i !== undefined && Math.abs(poles[i * 4] - x) < 0.08 && Math.abs(poles[i * 4 + 1] - z) < 0.08) return i; } return -1; };
    const add = (K, mesh, idx) => {
      if (idx >= 0) _m.fromArray(mesh.instanceMatrix.array, idx * 16).premultiply(mesh.matrixWorld); else _m.copy(mesh.matrixWorld); _m.decompose(_p, _q, _s); if (_s.x < 0.01) return;
      const pole = poleAt(_p.x, _p.z), cfg = K.cfg; const p = { kind: 'prop', key: K.key, cfg, t, mesh, idx, x: _p.x, y: _p.y, z: _p.z, q: _q.clone(), sc: _s.x, pole, r: pole >= 0 ? poles[pole * 4 + 2] : cfg.r, h: pole >= 0 ? poles[pole * 4 + 3] : cfg.h, hp: cfg.hp, col: null, broken: false, links: null, solid: pole >= 0 || !!mesh.userData.clutter, tint: idx >= 0 && mesh.userData.tints ? mesh.userData.tints[idx] : null };
      rec.props.push(p); const k = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(p);
    };
    const others = []; t.group.updateWorldMatrix(true, true);
    t.group.traverse(o => { if (!o.isMesh) return; const K = this.kindOf(o); if (K) { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) add(K, o, i); else add(K, o, -1); } else if (o.isInstancedMesh) others.push(o); });
    // things that belong to a prop but are drawn separately: lamp heads, the pools of light under lamps, signal lenses
    const W = this.game.world;
    for (const o of others) {
      const head = this.attach.has(o.geometry), pool = o.geometry === W.poolGeo, lens = o.geometry === W.lensGeo; if (!head && !pool && !lens) continue; const reach = head ? 0.1 : pool ? 3.2 : 0.9;
      for (let i = 0; i < o.count; i++) { _m.fromArray(o.instanceMatrix.array, i * 16); _p.setFromMatrixPosition(_m); const p = this.nearest(_p.x, _p.z, reach, q => (lens ? q.key === 'trafficLight' : q.key.startsWith('lamp')) && q.t === t); if (p) (p.links || (p.links = [])).push({ mesh: o, idx: i, child: head, x: _p.x, z: _p.z, pool }); }
    }
    return rec;
  }
  // ---- street clutter ----
  // Light things to knock about that the map data does not have: wheelie bins left out at the kerb on some residential
  // streets (bin day), and the odd stretch of footpath works behind barriers and cones. They are placed the same way
  // every time from the road graph, only on footpath, added to the tile's group of small props, and from then on are
  // breakable props like any other.
  clutter(t) {
    const g = this.game, W = g.world, G = W.graph, P = g.props || {}, c = t.col; if (!G || !t.edges || !c || !c.walkI || t.group.userData.clutter) return; t.group.userData.clutter = true;
    const host = t.near || t.group, x0 = t.ox, z0 = t.oz, x1 = x0 + W.TILE, z1 = z0 + W.TILE, V = c.walkV, I = c.walkI, bins = [], cones = [], bars = [], A = { x: 0, z: 0, dx: 0, dz: 1 };
    const onWalk = (x, z) => { for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, k = I[i + 2] * 3, d = (V[b] - V[a]) * (V[k + 2] - V[a + 2]) - (V[k] - V[a]) * (V[b + 2] - V[a + 2]); if (Math.abs(d) < 1e-6) continue; const u = ((x - V[a]) * (V[k + 2] - V[a + 2]) - (V[k] - V[a]) * (z - V[a + 2])) / d, v = ((V[b] - V[a]) * (z - V[a + 2]) - (x - V[a]) * (V[b + 2] - V[a + 2])) / d; if (u >= 0 && v >= 0 && u + v <= 1) return true; } return false; };
    const nearSeg = (x, z, ax, az, bx, bz, r) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), ex = x - ax - dx * u, ez = z - az - dz * u; return ex * ex + ez * ez < r * r; };
    const free = (x, z, r, self) => {
      if (x < x0 || x >= x1 || z < z0 || z >= z1 || !onWalk(x, z)) return false;
      for (let i = 0; i < c.poles.length; i += 4) { const d = r + c.poles[i + 2] + 0.35; if (Math.abs(c.poles[i] - x) < d && Math.abs(c.poles[i + 1] - z) < d) return false; }
      for (const b of c.cyl) { const d = r + b[2] + 0.3; if (Math.abs(b[0] - x) < d && Math.abs(b[1] - z) < d) return false; }
      for (const b of c.boxes) { const dx = x - b[0], dz = z - b[1], cs = Math.cos(b[4]), sn = Math.sin(b[4]); if (Math.abs(dx * cs + dz * sn) < b[2] + r + 0.1 && Math.abs(-dx * sn + dz * cs) < b[3] + r + 0.1) return false; }
      for (let i = 0; i < c.segs.length; i += 5) if (nearSeg(x, z, c.segs[i], c.segs[i + 1], c.segs[i + 2], c.segs[i + 3], r + 0.12)) return false;
      for (let i = 0; i < c.thin.length; i += 6) if (nearSeg(x, z, c.thin[i], c.thin[i + 1], c.thin[i + 2], c.thin[i + 3], r + 0.12 + c.thin[i + 5] / 2)) return false;
      const n = G.nearest(x, z, 14, e => e !== self); return !(n && n.d < n.edge.width / 2 + 0.25);
    };
    const at = (e, s) => { const { px, pz, cum, n } = e; let k = 1; while (k < n - 1 && cum[k] < s) k++; const L = cum[k] - cum[k - 1] || 1e-6, u = (s - cum[k - 1]) / L; A.dx = (px[k] - px[k - 1]) / L; A.dz = (pz[k] - pz[k - 1]) / L; A.x = px[k - 1] + (px[k] - px[k - 1]) * u; A.z = pz[k - 1] + (pz[k] - pz[k - 1]) * u; };
    const skip = F.BRIDGE | F.TUNNEL | F.ROUNDABOUT | F.LINK | F.AISLE | F.DRIVEWAY;
    for (const e of t.edges) {
      if (!e || !e.cum || e.len < 34 || (e.flags & skip)) continue; const h = hash(e.id + 977);
      if (e.cls === 7 && h % 100 < 34 && bins.length < 4 * 80) {
        // bin day on this street: one or two bins at the kerb every house or so, now one side, now the other
        for (let s = 8 + (h >>> 8) % 6, k = 0; s < e.len - 8; k++) {
          const r = hash(e.id * 7919 + k), side = r & 1 ? 1 : -1; at(e, s); const off = e.width / 2 + 0.52 + ((r >>> 4) % 20) * 0.01, n = (r >>> 9) % 10 < 4 ? 2 : 1, face = Math.atan2(A.dx, A.dz) + side * Math.PI / 2;
          for (let j = 0; j < n; j++) { const x = A.x + A.dz * off * side + A.dx * j * 0.74, z = A.z - A.dx * off * side + A.dz * j * 0.74; if (free(x, z, 0.42, e)) bins.push(x, z, face + (((r >>> (13 + j * 3)) % 21) - 10) * 0.014, (r >>> (20 + j * 2)) % 4); }
          s += 8 + (r >>> 24) % 9;
        }
      } else if (e.cls >= 4 && e.cls <= 7 && e.len > 48 && h % 100 >= 92 && bars.length < 3 * 12 && !/abbeylands/i.test(e.name || '')) {
        // footpath works: three barriers end to end along the kerb with a line of cones on the kerb stones
        const side = h & 2 ? 1 : -1, s0 = 12 + (h >>> 10) % Math.max(1, Math.floor(e.len - 34));
        for (let j = 0; j < 3; j++) { at(e, s0 + 1.1 + j * 2.12); const off = e.width / 2 + 0.95, x = A.x + A.dz * off * side, z = A.z - A.dx * off * side; if (free(x, z, 0.5, e)) bars.push(x, z, Math.atan2(A.dx, A.dz) - Math.PI / 2 + (((h >>> (4 + j * 3)) % 9) - 4) * 0.012, 0); }
        if (bars.length) for (let j = 0; j < 6; j++) { at(e, s0 - 1.3 + j * 1.8); const off = e.width / 2 + 0.3, x = A.x + A.dz * off * side, z = A.z - A.dx * off * side; if (free(x, z, 0.2, e)) cones.push(x, z, (h >>> j) % 6, 0); }
      }
    }
    const make = (K, list, tints) => {
      if (!K || !K.geometry || !list.length) return; const n = list.length / 4, m = new THREE.InstancedMesh(K.geometry, K.material, n); if (tints) m.userData.tints = [];
      for (let i = 0; i < n; i++) { _q.setFromAxisAngle(_up, list[i * 4 + 2]); _m.compose(_p.set(list[i * 4], KERB, list[i * 4 + 1]), _q, _s.set(1, 1, 1)); m.setMatrixAt(i, _m); if (tints) { const tn = tints[list[i * 4 + 3]]; m.setColorAt(i, _col.setRGB(tn[0], tn[1], tn[2])); m.userData.tints.push(tn); } }
      m.userData.clutter = true; m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.computeBoundingSphere(); host.add(m);
    };
    make(P.wheelieBin, bins, BIN_TINTS); make(P.barrier, bars, null); make(P.cone, cones, null);
  }
  // the same material in another colour, for the loose piece of a tinted prop (made once per colour)
  tinted(mat, tint) { if (Array.isArray(mat)) return mat; const k = mat.uuid + tint.join(); let m = this._tinted.get(k); if (!m) { m = mat.clone(); m.color.setRGB(mat.color.r * tint[0], mat.color.g * tint[1], mat.color.b * tint[2]); this._tinted.set(k, m); } return m; }
  nearest(x, z, reach, ok) {
    let best = null, bd = reach * reach; const c0 = Math.floor((x - reach) / CELL), c1 = Math.floor((x + reach) / CELL), d0 = Math.floor((z - reach) / CELL), d1 = Math.floor((z + reach) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) { const a = this.grid.get(cellKey(cx, cz)); if (!a) continue; for (let i = 0; i < a.length; i++) { const p = a[i]; if (p.broken) continue; const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) - p.r * p.r; if (d < bd && (!ok || ok(p))) { bd = d; best = p; } } }
    return best;
  }
  // Called by World.ensurePhysics before it walls in the tile's poles. Returns a mask of the poles this module has made
  // into separate colliders (so they can be taken away one at a time), or null.
  claim(t, body) {
    if (!t.group || !t.col) return null; let rec = this.tiles.get(t); if (rec && rec.group !== t.group) { this.forget(t, rec); rec = null; }
    try { if (!rec) rec = this.scan(t); else this.dropColliders(rec); } catch (e) { console.warn('destruct: tile scan failed', e); this.tiles.delete(t); return null; }
    rec.body = body; const P = this.game.physics, W = P.world, mask = new Uint8Array(t.col.poles.length >> 2);
    for (const p of rec.props) { if (p.pole >= 0) mask[p.pole] = 1; if (p.broken || !p.solid) continue; p.col = W.createCollider(RAPIER.ColliderDesc.cuboid(p.r, p.h / 2 + 0.25, p.r).setTranslation(p.x, p.h / 2 - 0.25, p.z).setCollisionGroups(GROUPS.static).setFriction(0.4), body); P.register(p.col, p); }
    return mask;
  }
  dropColliders(rec) { const P = this.game.physics; for (const p of rec.props) if (p.col) { P.unregister(p.col); p.col = null; } rec.body = null; }
  forget(t, rec) { this.dropColliders(rec); for (const p of rec.props) { const a = this.grid.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL))); if (a) { const i = a.indexOf(p); if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); } } p.broken = true; } this.tiles.delete(t); }
  clear() { for (const d of this.debris.slice()) this.release(d); this.glass.clear(); }

  // ---- breaking ----
  // vx, vz: the velocity the piece leaves with. by: 'car' | 'shot' | 'blow'. player: did the player do it?
  // everything standing within r of a blast goes over, thrown outwards
  blast(x, z, r, player) {
    const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL); let n = 0;
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) { const a = this.grid.get(cellKey(cx, cz)); if (!a) continue;
      for (let j = 0; j < a.length && n < 12; j++) { const p = a[j]; if (p.broken) continue; const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d > r) continue; const k = 9 * (1 - d / r) + 4; this.smash(p, dx / (d || 1) * k, dz / (d || 1) * k, 'car', !!player, 0); n++; } }
    return n;
  }
  smash(p, vx, vz, by, player, side = 0) {
    if (p.broken) return; p.broken = true; const g = this.game, P = g.physics, cfg = p.cfg;
    if (p.col) { P.unregister(p.col); try { P.world.removeCollider(p.col, true); } catch (e) { /* body already gone */ } p.col = null; }
    if (p.idx >= 0) { p.mesh.setMatrixAt(p.idx, _zero); p.mesh.instanceMatrix.needsUpdate = true; } else p.mesh.visible = false;
    for (const L of p.links || []) { L.mesh.setMatrixAt(L.idx, _zero); L.mesh.instanceMatrix.needsUpdate = true; if (L.pool && p.t.lamps) { const A = p.t.lamps; for (let i = 0; i < A.length; i += 3) if (Math.abs(A[i] - L.x) < 0.05 && Math.abs(A[i + 2] - L.z) < 0.05) { A.splice(i, 3); break; } } }
    const sp = Math.hypot(vx, vz), tall = p.h > 2.6; this.spawnDebris(p, vx, vz, sp, tall, by, side || (Math.random() < 0.5 ? -1 : 1)); this.count++;
    // sound, sparks and dust
    const fx = g.fx, y0 = p.y + Math.min(0.6, p.h * 0.5), snd = cfg.sound === 'plastic' ? 'plastic_thud' : cfg.sound === 'wood' ? 'wood_crack' : 'metal_clang';
    if (this.soundT <= 0) { this.soundT = 0.05; g.audio.playOneShot(snd, { position: _v.set(p.x, y0, p.z), volume: clamp(0.45 + sp * 0.04, 0.4, 1), pitch: clamp(1.5 - cfg.mass * 0.008, 0.7, 1.4) }); }
    if (fx) {
      const n = cfg.sound === 'metal' ? 9 : 4; for (let i = 0; i < n; i++) fx.sparks.emit(p.x, y0 * rnd(0.3, 1), p.z, vx * 0.3 + rnd(-3, 3), rnd(1, 4.5), vz * 0.3 + rnd(-3, 3), rnd(0.25, 0.55), 0.08, 0, 1, 0.78, 0.4, 1, 11, 0.6);
      for (let i = 0; i < 5; i++) fx.smoke.emit(p.x + rnd(-0.2, 0.2), p.y + rnd(0.1, 0.5), p.z + rnd(-0.2, 0.2), vx * 0.15 + rnd(-0.8, 0.8), rnd(0.3, 1.2), vz * 0.15 + rnd(-0.8, 0.8), rnd(0.7, 1.3), 0.35, 1.1, 0.62, 0.6, 0.56, 0.3, -0.1, 1.2);
      if (cfg.sound === 'wood') for (let i = 0; i < 10; i++) fx.smoke.emit(p.x, y0, p.z, vx * 0.3 + rnd(-2.5, 2.5), rnd(1.5, 4), vz * 0.3 + rnd(-2.5, 2.5), rnd(0.6, 1.1), 0.07, 0, 0.5, 0.36, 0.2, 1, 10, 0.4);
      if (cfg.drop === 'litter') for (let i = 0; i < 16; i++) { const c = rnd(0.42, 0.8); fx.smoke.emit(p.x, y0 + 0.3, p.z, vx * 0.35 + rnd(-2.5, 2.5), rnd(2, 5.5), vz * 0.35 + rnd(-2.5, 2.5), rnd(1.2, 2.4), rnd(0.06, 0.11), 0, c, c * rnd(0.8, 1), c * rnd(0.6, 0.95), 0.95, 6, 1.4); }
      if (cfg.drop === 'sparks') { const ty = p.y + p.h; for (let i = 0; i < 22; i++) fx.sparks.emit(p.x, ty * rnd(0.85, 1), p.z, rnd(-4, 4), rnd(-1, 4), rnd(-4, 4), rnd(0.3, 0.8), 0.09, 0, 0.75, 0.88, 1, 1, 10, 0.5); if (g.env.night > 0.3) g.audio.playOneShot('glass_break', { position: _v.set(p.x, ty, p.z), volume: 0.35, pitch: 1.3 }); }
    }
    // what falls out
    if (cfg.cash) { const n = Math.round(rnd(cfg.cash[0] - 0.4, cfg.cash[1] + 0.4)); for (let i = 0; i < n; i++) g.pickups?.spawn('coin', p.x, p.z, Math.random() < 0.35 ? 2 : 1, vx * 0.25 + rnd(-2.2, 2.2), vz * 0.25 + rnd(-2.2, 2.2)); }
    if (cfg.drop === 'litter' && Math.random() < 0.08) g.pickups?.spawn('health', p.x, p.z, 20, rnd(-1.5, 1.5), rnd(-1.5, 1.5));
    g.peds?.alarm(p.x, p.z, by === 'car' ? 16 : 10, by === 'shot' ? 'gunshot' : 'crash');
    if (player) { if (cfg.mass > 5) g.onCrime?.('vandal', p, cfg.mass > 60 ? 0.6 : 0.35); /* nobody rings the guards over a traffic cone */  g.chaos?.add(cfg.pts || 10, null); if (g.profile) { const S = g.profile.stats; S.smashed = (S.smashed || 0) + 1; } }
  }
  spawnDebris(p, vx, vz, sp, tall, by, side) {
    const g = this.game, W = g.physics.world, cfg = p.cfg; while (this.debris.length >= MAX_DEBRIS) this.release(this.debris[0]);
    let up = by === 'car' ? 1.2 + sp * 0.1 : 1.6, k = by === 'car' ? rnd(0.95, 1.2) : 1, ax, az, tip = null;
    if (sp > 0.1) {
      const nx = vx / sp, nz = vz / sp;
      if (tall) { // a post goes over sideways, away from the middle of the car, so it ends up lying along the kerb
        // heavy: it is felled like a tree, pivoting on its foot, mostly sideways and a little the way the car was going
        let fx = nx * 0.55 + nz * side * 0.85, fz = nz * 0.55 - nx * side * 0.85; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
        const w = clamp(sp * 0.12, 1.2, 2.2); ax = fz * w; az = -fx * w; tip = { x: fz, z: -fx }; k = 1; up = 0; vx = fx * w * p.h * 0.5 + nx * 1.2; vz = fz * w * p.h * 0.5 + nz * 1.2;
      } else { const w = clamp(sp * 0.35, 1.5, 7) * rnd(0.6, 1.2); ax = nz * w; az = -nx * w; }
    } else { ax = rnd(-2, 2); az = rnd(-2, 2); }
    const rr = Math.max(0.07, Math.min(p.r, 0.6) * (p.r > 0.45 ? 0.75 : 1));
    const body = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 0.06, p.z).setRotation(p.q).setLinvel(vx * k, up, vz * k).setAngvel({ x: ax, y: rnd(-1.5, 1.5), z: az }).setLinearDamping(0.15).setAngularDamping(0.5).setCanSleep(true));
    W.createCollider(RAPIER.ColliderDesc.cuboid(rr, p.h / 2, rr).setTranslation(0, p.h / 2, 0).setMass(cfg.mass).setFriction(0.75).setRestitution(0.18).setCollisionGroups(G_DEBRIS), body);
    const mesh = new THREE.Mesh(p.mesh.geometry, p.tint ? this.tinted(p.mesh.material, p.tint) : p.mesh.material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.scale.setScalar(p.sc); mesh.position.set(p.x, p.y, p.z); mesh.quaternion.copy(p.q);
    for (const L of p.links || []) if (L.child) { const c = new THREE.Mesh(L.mesh.geometry, L.mesh.material); mesh.add(c); }
    g.scene.add(mesh); const d = { body, mesh, t: 0, life: cfg.life || 13, kickT: tall ? 0.6 : 0.12, h: p.h, s0: mesh.scale.clone(), mass: cfg.mass, sound: cfg.sound, tip }; this.debris.push(d); return d;
  }
  // any other loose piece (a bumper off a car): a box of half-sizes hx, hy, hz around the mesh's own origin
  loose(geo, mat, sx, sy, sz, hx, hy, hz, mass, x, y, z, q, vx, vy, vz, life = 14, sound = 'plastic') {
    const g = this.game, W = g.physics.world; while (this.debris.length >= MAX_DEBRIS) this.release(this.debris[0]);
    const body = W.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(q).setLinvel(vx, vy, vz).setAngvel({ x: rnd(-4, 4), y: rnd(-3, 3), z: rnd(-4, 4) }).setLinearDamping(0.15).setAngularDamping(0.5).setCanSleep(true));
    W.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setMass(mass).setFriction(0.75).setRestitution(0.2).setCollisionGroups(G_DEBRIS), body);
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.scale.set(sx, sy, sz); mesh.position.set(x, y, z); mesh.quaternion.copy(q); g.scene.add(mesh);
    const d = { body, mesh, t: 0, life, kickT: 0.5, h: 0, s0: mesh.scale.clone(), mass, sound, tip: null }; this.debris.push(d); return d;
  }
  release(d) { const i = this.debris.indexOf(d); if (i >= 0) this.debris.splice(i, 1); try { this.game.physics.world.removeRigidBody(d.body); } catch (e) { /* ignore */ } this.game.scene.remove(d.mesh); }

  // a blow from the player's fists or hurley: the nearest piece of furniture in front
  strike(px, pz, fx, fz, reach, dmg) {
    const p = this.nearest(px + fx * reach * 0.5, pz + fz * reach * 0.5, reach * 0.6 + 0.2); if (!p) return false; const dx = p.x - px, dz = p.z - pz; if (dx * fx + dz * fz < -0.1) return false;
    this.hurt(p, dmg, fx * (2.5 + dmg * 0.03), fz * (2.5 + dmg * 0.03), 'blow'); return true;
  }
  // a bullet or a sliotar has hit this prop's collider
  shoot(p, dmg, dx, dy, dz) { if (!p || p.broken) return false; const l = Math.hypot(dx, dz) || 1, s = 3 + Math.min(4, dmg * 0.04); this.hurt(p, dmg, dx / l * s, dz / l * s, 'shot'); return true; }
  hurt(p, dmg, vx, vz, by) {
    p.hp -= dmg; const g = this.game; if (p.hp <= 0) { this.smash(p, vx, vz, by, true); return; }
    const y = p.y + Math.min(1, p.h * 0.6); if (g.fx) for (let i = 0; i < 4; i++) g.fx.sparks.emit(p.x, y, p.z, rnd(-2, 2), rnd(0.5, 2.5), rnd(-2, 2), rnd(0.2, 0.4), 0.07, 0, 1, 0.8, 0.45, 1, 9, 0.6);
    if (this.soundT <= 0) { this.soundT = 0.08; g.audio.playOneShot(p.cfg.sound === 'plastic' ? 'plastic_thud' : p.cfg.sound === 'wood' ? 'wood_crack' : 'metal_clang', { position: _v.set(p.x, y, p.z), volume: 0.4, pitch: 1.25 }); }
  }
  // a bullet or sliotar that hit a wall: marks glass if that is what it found
  wallShot(x, y, z, dx, dy, dz, soft) { this.glass.hit(x, y, z, dx, dy, dz, soft); }
  // The pressure of a blast: the windows that face it, on both floors, craze; the walls nearest it are left pitted.
  shock(x, z, r = 20) {
    const P = this.game.physics; let n = 0;
    for (const y of [1.5, 4.3]) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + y, dx = Math.sin(a), dz = Math.cos(a), h = P.castRay(x, y, z, dx, 0, dz, r, GROUPS.qSight, null, true); if (!h || h.entity) continue;
      const hx = x + dx * h.toi, hz = z + dz * h.toi; if (this.glass.hit(hx, y, hz, dx, 0, dz, h.toi > 9, true)) n++; else if (h.toi < 9) for (let k = 0; k < 2; k++) this.glass.hit(hx + rnd(-0.6, 0.6) * dz, y + rnd(-0.9, 0.9), hz + rnd(-0.6, 0.6) * dx, dx, 0, dz, false); }
    return n;
  }
  // a car has run into something solid: if that was a shop front, its window cracks from side to side
  carHitsWall(v) {
    const l = Math.hypot(v.pvx, v.pvz); if (!v.playerDriven || !(l > 3)) return; const s = Math.sin(v.heading), c = Math.cos(v.heading), f = v.pvx * s + v.pvz * c >= 0 ? 1 : -1, hl = v.spec.len / 2 * f, hw = v.spec.wid * 0.3;
    for (let k = -1; k <= 1; k += 2) this.glass.hit(v.x + s * hl + c * hw * k, 1.15 + k * 0.2, v.z + c * hl - s * hw * k, s * f, 0, c * f, true, true);
  }

  // ---- every frame ----
  update(dt) {
    const g = this.game, V = g.vehicles.list; this.soundT -= dt;
    // cars against standing furniture: anything fast enough goes straight through it and loses a little speed
    for (let i = 0; i < V.length; i++) {
      const v = V[i]; if (v.mode !== 'sim' || v.sinking || v.y > 1.6) continue; const b = v.body; if (b.isSleeping()) continue; const lv = b.linvel(), sp = Math.hypot(lv.x, lv.z); if (sp < 1.4) continue;
      const s = Math.sin(v.heading), c = Math.cos(v.heading), vlz = (lv.x * s + lv.z * c) / sp, vlx = (lv.x * c - lv.z * s) / sp, hw = v.spec.wid / 2, hl = v.spec.len / 2, look = sp * dt * 1.7 + 0.14, R = hl + look + 1.2;
      const c0 = Math.floor((v.x - R) / CELL), c1 = Math.floor((v.x + R) / CELL), d0 = Math.floor((v.z - R) / CELL), d1 = Math.floor((v.z + R) / CELL); let lost = 0, hits = 0, hx = 0, hz = 0, hm = 0;
      for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
        const a = this.grid.get(cellKey(cx, cz)); if (!a) continue;
        for (let j = 0; j < a.length; j++) {
          const p = a[j]; if (p.broken) continue; const dx = p.x - v.x, dz = p.z - v.z, lz = dx * s + dz * c, lx = dx * c - dz * s, r = Math.min(p.r, 0.7);
          if (Math.abs(lx) > hw + r + (vlx * lx > 0 ? Math.abs(vlx) * look : 0) || Math.abs(lz) > hl + r + (vlz * lz > 0 ? Math.abs(vlz) * look : 0)) continue;
          const d = Math.hypot(dx, dz) || 1, closing = (lv.x * dx + lv.z * dz) / d; if (closing < 0.4) continue; const hit = Math.max(closing, sp * 0.7);
          if (hit < p.cfg.speed * clamp(Math.sqrt(1300 / v.mass), 0.75, 1.2)) continue;
          this.smash(p, lv.x, lv.z, 'car', !!v.playerDriven, lx >= 0 ? 1 : -1); lost += p.cfg.mass; hits++; hx = p.x; hz = p.z; hm = Math.max(hm, p.cfg.mass);
        }
      }
      if (hits) {
        const f = clamp(lost / v.mass * 1.5, 0.004, 0.22); _imp.x = -lv.x * f * v.mass; _imp.y = 0; _imp.z = -lv.z * f * v.mass; b.applyImpulse(_imp, true);
        const hard = clamp(hm * sp / 2200, 0.05, 1); v.damage(hard * 0.02); g.vdamage?.poke(v, hx, 0.5, hz, hard); if (v.playerDriven) g.cam.addShake(0.1 + hard * 0.3);
        if (sp * f < 1.7 && g.time - (v.lastHit || 0) > 0.15) { v.lastHit = g.time; g.audio.playOneShot('crash_small', { position: v.pos, volume: clamp(0.25 + hard * 0.6, 0.25, 0.9) }); }
      }
    }
    // loose pieces: follow their bodies, get shoved by cars, and are cleared away after a while
    const D = this.debris, pl = g.player;
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i]; d.t += dt; d.kickT -= dt; const t = d.body.translation(), q = d.body.rotation(); d.mesh.position.set(t.x, t.y, t.z); d.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      const left = d.life - d.t; if (left < 0.7) d.mesh.scale.copy(d.s0).multiplyScalar(Math.max(0.001, left / 0.7));
      if (left <= 0 || t.y < -5 || (pl && (t.x - pl.x) ** 2 + (t.z - pl.z) ** 2 > 110 * 110)) { this.release(d); continue; }
      if (d.tip && d.t < 3.5) { const upY = 1 - 2 * (q.x * q.x + q.z * q.z); if (upY > 0.75) { const av = d.body.angvel(); _imp.x = av.x + d.tip.x * 7 * dt; _imp.y = av.y; _imp.z = av.z + d.tip.z * 7 * dt; d.body.setAngvel(_imp, true); } else d.tip = null; }   // a post never stays standing on its end
      if (d.kickT > 0) continue;
      // its middle, in the world
      const mx = t.x + 2 * (q.x * q.y - q.w * q.z) * d.h * 0.5, my = t.y + (1 - 2 * (q.x * q.x + q.z * q.z)) * d.h * 0.5, mz = t.z + 2 * (q.y * q.z + q.w * q.x) * d.h * 0.5; if (my > 1.7) continue;
      for (let k = 0; k < V.length; k++) {
        const v = V[k]; if (v.sinking) continue; const sp = Math.abs(v.speed || 0); if (sp < 1.2) continue; const dx = mx - v.x, dz = mz - v.z; if (dx * dx + dz * dz > 16) continue; const h = v.hitsPoint(mx, mz, 0.3) || v.hitsPoint(t.x, t.z, 0.2); if (!h) continue;
        const sg = v.speed < 0 ? -1 : 1, fx = Math.sin(v.heading) * sg, fz = Math.cos(v.heading) * sg, side = Math.sign(h.lx) || (Math.random() < 0.5 ? -1 : 1) , cs = Math.cos(v.heading), sn = Math.sin(v.heading);
        _imp.x = fx * sp * 1.1 + cs * side * rnd(1, 2.5); _imp.y = rnd(1, 2.2) + sp * 0.05; _imp.z = fz * sp * 1.1 - sn * side * rnd(1, 2.5); d.body.setLinvel(_imp, true); _imp.x = rnd(-4, 4); _imp.y = rnd(-3, 3); _imp.z = rnd(-4, 4); d.body.setAngvel(_imp, true); d.kickT = 0.3;
        if (sp > 4 && this.soundT <= 0) { this.soundT = 0.12; g.audio.playOneShot(d.sound === 'plastic' ? 'plastic_thud' : d.sound === 'wood' ? 'wood_crack' : 'metal_clang', { position: d.mesh.position, volume: clamp(sp * 0.04, 0.15, 0.6), pitch: 0.9 }); }
        break;
      }
    }
    // tiles come and go underneath
    this.sweepT -= dt; if (this.sweepT <= 0) { this.sweepT = 1; for (const [t, rec] of this.tiles) { if (t.group !== rec.group) this.forget(t, rec); else if (rec.body && t.body !== rec.body) this.dropColliders(rec); } }
    this.glass.update(dt);
  }
}
const _imp = { x: 0, y: 0, z: 0 };

// Cracked-glass marks on shop fronts and other glazing. The building walls stay solid; a shot that lands on a window
// leaves a star of cracks and a burst of fragments.
class GlassMarks {
  constructor(game, n = 64) {
    this.game = game; this.items = []; this.k = 0; this.ray = new THREE.Raycaster(); this.ray.firstHitOnly = true; this.soundT = 0;
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d'); c.translate(128, 128);
    const gr = c.createRadialGradient(0, 0, 2, 0, 0, 120); gr.addColorStop(0, 'rgba(235,245,250,0.55)'); gr.addColorStop(0.18, 'rgba(225,238,245,0.2)'); gr.addColorStop(1, 'rgba(225,238,245,0)'); c.fillStyle = gr; c.fillRect(-128, -128, 256, 256);
    c.strokeStyle = 'rgba(245,250,255,0.9)'; c.lineCap = 'round'; let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 13; i++) { let a = i / 13 * Math.PI * 2 + r() * 0.3, x = 0, y = 0; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, 0); const len = 60 + r() * 60; for (let d = 0; d < len; d += 14) { a += (r() - 0.5) * 0.5; x += Math.sin(a) * 14; y += Math.cos(a) * 14; c.lineTo(x, y); } c.stroke(); }
    for (const rad of [22, 46, 78]) { c.lineWidth = 1; c.beginPath(); for (let i = 0; i <= 13; i++) { const a = i / 13 * Math.PI * 2, rr = rad * (0.85 + r() * 0.3); if (r() < 0.25) c.moveTo(Math.sin(a) * rr, Math.cos(a) * rr); else c.lineTo(Math.sin(a) * rr, Math.cos(a) * rr); } c.stroke(); }
    c.fillStyle = 'rgba(8,10,12,0.92)'; c.beginPath(); for (let i = 0; i <= 9; i++) { const a = i / 9 * Math.PI * 2, rr = 7 + r() * 6; c.lineTo(Math.sin(a) * rr, Math.cos(a) * rr); } c.fill();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; this.mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
    // a chipped pock mark for walls that are not glass
    const cv2 = document.createElement('canvas'); cv2.width = cv2.height = 64; const c2 = cv2.getContext('2d'); c2.translate(32, 32); const g2 = c2.createRadialGradient(0, 0, 1, 0, 0, 30); g2.addColorStop(0, 'rgba(10,10,10,0.95)'); g2.addColorStop(0.3, 'rgba(30,28,26,0.8)'); g2.addColorStop(0.55, 'rgba(190,185,175,0.35)'); g2.addColorStop(1, 'rgba(190,185,175,0)'); c2.fillStyle = g2; c2.beginPath(); for (let i = 0; i <= 11; i++) { const a = i / 11 * Math.PI * 2, rr = 20 + r() * 11; c2.lineTo(Math.sin(a) * rr, Math.cos(a) * rr); } c2.fill();
    const tex2 = new THREE.CanvasTexture(cv2); tex2.colorSpace = THREE.SRGBColorSpace; this.pock = new THREE.MeshBasicMaterial({ map: tex2, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
    const geo = new THREE.PlaneGeometry(1, 1); for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, this.mat); m.visible = false; m.renderOrder = 2; game.scene.add(m); this.items.push(m); }
  }
  clear() { for (const m of this.items) m.visible = false; }
  update(dt) { this.soundT -= dt; }
  place(mat, px, py, pz, nx, ny, nz, size) { const m = this.items[this.k]; this.k = (this.k + 1) % this.items.length; m.material = mat; m.position.set(px + nx * 0.012, py + ny * 0.012, pz + nz * 0.012); m.lookAt(px + nx, py + ny, pz + nz); m.rotateZ(Math.random() * 6.28); m.scale.set(size, size, 1); m.visible = true; }
  // A shot has landed on the world at this point. Glass (looked up in what is actually drawn there) cracks; anything else is chipped.
  hit(x, y, z, dx, dy, dz, soft, big) {
    const g = this.game, t = g.world.tileAt(x, z); if (!t || !t.group || y > 12) return false;
    if (t._glassFor !== t.group) { t._glassFor = t.group; const L = t._glass = []; t.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh && isGlass(o.material)) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); L.push(o); } }); }
    if (t._glass.length) {
      const R = this.ray; R.ray.origin.set(x - dx * 0.7, y - dy * 0.7, z - dz * 0.7); R.ray.direction.set(dx, dy, dz); R.near = 0; R.far = 1.5; const hits = R.intersectObjects(t._glass, false);
      if (hits.length) {
        const h = hits[0], n = h.face ? _v.copy(h.face.normal).transformDirection(h.object.matrixWorld) : _v.set(-dx, 0, -dz).normalize(); if (n.x * dx + n.y * dy + n.z * dz > 0) n.multiplyScalar(-1); const P = h.point;
        this.place(this.mat, P.x, P.y, P.z, n.x, n.y, n.z, big ? rnd(1.0, 1.4) : soft ? rnd(0.5, 0.8) : rnd(0.7, 1.2));
        const fx = g.fx; if (fx) for (let i = 0; i < 14; i++) fx.sparks.emit(P.x, P.y, P.z, n.x * rnd(0.5, 3) + rnd(-1.5, 1.5), rnd(-0.5, 2.5), n.z * rnd(0.5, 3) + rnd(-1.5, 1.5), rnd(0.4, 0.9), 0.06, 0, 0.8, 0.92, 1, 0.9, 9, 0.5);
        if (this.soundT <= 0) { this.soundT = 0.25; g.audio.playOneShot('glass_break', { position: P, volume: 0.7, pitch: rnd(0.9, 1.2) }); } g.peds?.alarm(x, z, 18, 'crash'); g.onCrime?.('vandal', P, 0.4); g.chaos?.add(8, null); return true;
      }
    }
    if (soft) return false; const hh = g.physics.castRay(x - dx * 0.4, y - dy * 0.4, z - dz * 0.4, dx, dy, dz, 0.9, GROUPS.qSight, null, true); if (!hh || !hh.normal || hh.entity) return false;
    this.place(this.pock, x, y, z, hh.normal.x, hh.normal.y, hh.normal.z, rnd(0.13, 0.2)); return false;
  }
}
const isGlass = m => !!m && !Array.isArray(m) && (/window|glass|glaz|shopfront/i.test(m.name || '') || !!m.userData?.glass || !!m.userData?.uLit);   // uLit: the shared window-pane material of the 3D house fronts

// The combo counter: smash things in quick succession for a small cash bonus. Also air time and near misses in a car.
export class Chaos {
  constructor(game) { this.game = game; this.reset(); }
  reset() { this.n = 0; this.t = 0; this.pot = 0; this.airT = 0; this.nearT = 0; this.near = null; this.shown = false; this.game.ui.setChaos?.(null); }
  label() { return this.n >= 20 ? 'Mayhem' : this.n >= 10 ? 'Rampage' : this.n >= 5 ? 'Wrecking spree' : 'Combo'; }
  add(pts, note) { this.n++; this.t = COMBO_WINDOW; this.pot += pts * 0.1 * (1 + Math.min(this.n, 20) * 0.07); if (this.n === 5 || this.n === 10 || this.n === 20) this.game.audio.playOneShot('combo', { volume: 0.5, pitch: this.n >= 20 ? 1.26 : this.n >= 10 ? 1.12 : 1 }); if (note) this.game.ui.cashPop?.(note, 'gold'); }
  bonus(euro, text) { const g = this.game; g.profile.money += euro; g.ui.cashPop?.(`${text} +€${euro}`, 'gold'); g.audio.playOneShot('coin', { volume: 0.45, pitch: 1.2 }); }
  update(dt) {
    const g = this.game, ui = g.ui;
    if (this.n > 0) {
      this.t -= dt; if (this.t <= 0) { if (this.n >= 3) { const e = Math.max(1, Math.round(this.pot)); g.profile.money += e; ui.toast(`${this.label()} ×${this.n} · +€${e}`, 'money'); g.audio.playOneShot('cash', { volume: 0.5 }); const S = g.profile.stats; S.bestCombo = Math.max(S.bestCombo || 0, this.n); } this.n = 0; this.pot = 0; ui.setChaos?.(null); this.shown = false; }
      else if (this.n >= 2) { ui.setChaos?.({ n: this.n, label: this.label(), score: Math.round(this.pot), left: this.t / COMBO_WINDOW }); this.shown = true; }
    }
    // stunts in the player's car
    const p = g.player, v = p && p.state === 'driving' ? p.vehicle : null; if (!v || v.mode !== 'sim') { this.airT = 0; this.near = null; return; }
    if (v.grounded === 0 && v.y > 0.25 && !v.sinking) this.airT += dt; else { if (this.airT > 0.75 && (v.upY ?? 1) > 0.5) { const e = Math.round(this.airT * 12); this.bonus(e, `Air time ${this.airT.toFixed(1)} s`); this.add(10, null); } this.airT = 0; }
    // near miss: pass close beside a moving car at speed without touching it
    this.nearT -= dt; const sp = Math.abs(v.speed);
    if (this.near) { const n = this.near; n.t -= dt; if (g.time - (v.lastHit || 0) < 0.5) this.near = null; else if (n.t <= 0) { this.bonus(3, 'Near miss'); this.add(6, null); this.near = null; this.nearT = 1.2; } }
    else if (sp > 13 && this.nearT <= 0) { const s = Math.sin(v.heading), c = Math.cos(v.heading), V = g.vehicles.list; for (let i = 0; i < V.length; i++) { const o = V[i]; if (o === v || o.parked || o.dead || (o.mode !== 'rail' && Math.abs(o.speed || 0) < 1)) continue; const dx = o.x - v.x, dz = o.z - v.z; if (dx * dx + dz * dz > 30) continue; const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c), gap = lx - (v.spec.wid + o.spec.wid) / 2; if (lz < 2.6 && gap > 0.05 && gap < 1.1) { this.near = { t: 0.45 }; break; } } }
  }
}
