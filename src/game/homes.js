// Houses you can walk into: the terraced houses of Abbeylands Crescent (a block's "room": {"kind": "house"} in
// data/buildings/*.json). Front door, hall and stairs, a sitting room, a kitchen across the back with the door to the garden,
// and upstairs three bedrooms and a bathroom, all real geometry behind the real windows of the house.
//
// The insides are INVENTED: the ordinary plan of an Irish three-bedroom terraced house of the time, with made-up furniture.
// Nothing here is taken from, or meant to be, any real person's home, and nobody is ever at home.
//
// Same frame as the flat and the shops: u along the front from its left end as seen from the street, d into the house, y up.
// Every house is planned with its front door on the left; a house with the door on the right is the same plan in a mirror.
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { damp } from '../core/util.js';
import { Geo, textures, rng, shade } from './interiors.js';

const FY = 2.62, CY = 4.98, CD = 2.42;                 // upstairs floor, upstairs ceiling, downstairs ceiling
const N = 15, S0 = 1.75, RUN = 3.25, RISE = FY / N, GO = RUN / (N - 1);   // the stairs: fifteen rises, starting at d 1.75
const U1 = 2.1, U2 = 2.2;                              // the wall between the hall side and the rooms side
const OUT = 0, HALL = 1, SIT = 2, KIT = 3, LAND = 4, FRONT = 5, BACK = 6, BOX = 7, BATH = 8, STAIR = 9, TOP = 10, DOOR = 11;   // stairs, head of the stairs, foot of the stairs inside the front door
const WHITE = '#f3f1ec';

// geometry for a mirrored house: everything is drawn at W - u, with pictures and lettering still the right way round
class Flip extends Geo {
  constructor(W) { super(); this.W = W; }
  quad(name, a, b, c, d, n, col, uv) { const f = p => [this.W - p[0], p[1], p[2]]; super.quad(name, f(b), f(a), f(d), f(c), [-n[0], n[1], n[2]], col, uv); }
  cyl(name, u, ...a) { super.cyl(name, this.W - u, ...a); }
}

const LOOKS = [   // wall colours, floors and furniture; a house takes one by its number
  { hall: '#e9e2d3', sit: '#dfe3dc', kit: '#f0ede4', bed: '#dbe1e6', back: '#e8dfd0', box: '#d5e3ea', floor: '#a9825a', carpet: '#a59a8a', units: '#5f7a6c', top: '#b98d5c', sofa: '#52647a', chair: '#a0522d', duvet: '#6f8296', duvet2: '#b8433f' },
  { hall: '#ece7dc', sit: '#e6d9c6', kit: '#e4eae6', bed: '#e9e0e2', back: '#dfe6dc', box: '#f0e4c8', floor: '#8a6547', carpet: '#7f8790', units: '#e6e2d6', top: '#4b4d50', sofa: '#7d6a58', chair: '#3f5f56', duvet: '#a5677a', duvet2: '#2f5d8c' },
  { hall: '#dfe2e0', sit: '#d3dbe2', kit: '#efe6d6', bed: '#e6e3d8', back: '#e2d8e2', box: '#d8ead8', floor: '#b7986e', carpet: '#8d7f72', units: '#34475c', top: '#d9d4c8', sofa: '#8d3f35', chair: '#c9b08a', duvet: '#4f7a68', duvet2: '#d98c2f' },
  { hall: '#efe9dd', sit: '#e2ddcf', kit: '#dfe6ea', bed: '#dde4d8', back: '#ebe2d2', box: '#ecd9d4', floor: '#6f5138', carpet: '#b3a691', units: '#f1efe8', top: '#8a6a48', sofa: '#3f5a4a', chair: '#7b8087', duvet: '#c9b27a', duvet2: '#5b3f70' },
];

class House {
  constructor(sys, rec) {
    const g = this.game = sys.game, o = rec.room, W = this.W = rec.w, DP = this.DP = rec.dp; this.sys = sys; this.rec = rec; this.n = o.n || 1; this.name = o.name || `Number ${this.n}`; this.L = LOOKS[this.n % LOOKS.length];
    this.tx = rec.tx; this.tz = rec.tz; this.ix = rec.tz; this.iz = -rec.tx; this.ox = rec.x; this.oz = rec.z;
    const fd = (rec.open || []).find(q => q.k === 'door' && q.enter), fl = this.flip = !!fd && fd.x + fd.w / 2 > W / 2;
    const F = q => ({ ...q, x: fl ? W - q.x - q.w : q.x }), B = q => ({ ...q, x: fl ? q.x : W - q.x - q.w });   // the back is described from outside, so from the other end
    this.front = (rec.open || []).map(F); this.back = (rec.backOpen || []).map(B);
    this.fd = this.front.find(q => q.k === 'door' && q.enter); this.bd = this.back.find(q => q.k === 'door' && q.enter);
    const grp = this.group = new THREE.Group(); grp.position.set(this.ox, 0, this.oz); grp.rotation.y = Math.atan2(-this.tz, this.tx); grp.updateMatrixWorld(true);
    const M = sys.mats(), G = fl ? new Flip(W) : new Geo(); this.solids = []; this.leaves = []; this.build(G); const inside = this.inner = new THREE.Group(); for (const m of G.meshes(M)) inside.add(m); grp.add(inside);
    this.hang(M); this.blinds(M); this.telly(M); g.scene.add(grp);
    const P = g.physics.world, body = this.body = P.createRigidBody(RAPIER.RigidBodyDesc.fixed()), q = grp.quaternion, v = new THREE.Vector3(), X = u => fl ? W - u : u;
    for (const s of this.solids) { v.set(X((s[0] + s[1]) / 2), (s[2] + s[3]) / 2, -(s[4] + s[5]) / 2).applyMatrix4(grp.matrixWorld); P.createCollider(RAPIER.ColliderDesc.cuboid((s[1] - s[0]) / 2, (s[3] - s[2]) / 2, (s[5] - s[4]) / 2).setTranslation(v.x, v.y, v.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(s[6] ? GROUPS.ground : GROUPS.static).setFriction(0.8), body); }
    { const run = RUN, len = Math.hypot(run, FY), phi = Math.atan2(FY, run), d0 = S0 - GO / 2, qr = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), phi).premultiply(q);   // the stairs are a ramp to walk on
      v.set(X(0.62), FY / 2 - Math.cos(phi) * 0.1, -(d0 + run / 2) - Math.sin(phi) * 0.1).applyMatrix4(grp.matrixWorld); P.createCollider(RAPIER.ColliderDesc.cuboid(0.42, 0.1, len / 2).setTranslation(v.x, v.y, v.z).setRotation({ x: qr.x, y: qr.y, z: qr.z, w: qr.w }).setCollisionGroups(GROUPS.ground).setFriction(1), body); }
    const pt = (u, y, d, i, range) => { const p = this.world(u, d, {}); return { x: p.x, y, z: p.z, i, range, c: 0xffe2bd }; }, cu = (U2 + W) / 2, B1 = DP - 0.2;
    this.down = [pt(cu, 2.05, 2.7, 6, 8), pt(W / 2, 2.05, (5.3 + B1) / 2, 6, 8), pt(1.4, 2.1, 1.2, 4, 6)]; this.up = [pt(1.4, FY + 2.0, 4.0, 5, 7), pt(cu, FY + 1.95, 2.3, 5, 7), pt(cu, FY + 1.95, (4.5 + B1) / 2, 4, 7)];
    this.kettle = this.world(this.sinkU - 0.55, B1 - 1.0, {}); this.tv = this.world(W - 1.5, 2.6, {}); const c = this.world(W / 2, DP / 2, {}); this.cx = c.x; this.cz = c.z; this.shown = true; this.tvOn = false; this.quiet = 0; this.tea = 0;
  }
  world(u, d, out) { const x = this.flip ? this.W - u : u; out.x = this.ox + this.tx * x + this.ix * d; out.z = this.oz + this.tz * x + this.iz * d; return out; }
  uv(x, z) { const rx = x - this.ox, rz = z - this.oz, u = rx * this.tx + rz * this.tz; return [this.flip ? this.W - u : u, rx * this.ix + rz * this.iz]; }
  zone(x, y, z) {
    const [u, d] = this.uv(x, z); if (u < 0 || u > this.W || d < 0.05 || d > this.DP - 0.05 || y > CY + 0.5) return OUT;
    if (u < 1.05 && d > S0 - 0.3 && d < 5.0) return STAIR;
    if (y < FY - 0.6) return d > 5.25 ? KIT : u >= 2.15 ? SIT : d < S0 - 0.3 ? DOOR : HALL;
    if (u > 2.15) return d < 4.45 ? FRONT : BACK; return d < 2.25 ? BOX : d > 5.95 ? BATH : u < 1.2 && d > 4.9 ? TOP : LAND;
  }
  // doorways between rooms: [room, the room beyond it, a point this side, a point through it]
  portals() {
    const c = this.fd.x + this.fd.w / 2, b = this.bd.x + this.bd.w / 2, B = this.DP;
    return this._p || (this._p = [[OUT, DOOR, c, -0.9, c, 0.9], [DOOR, HALL, 1.6, 1.1, 1.6, 2.2], [HALL, SIT, 1.6, 4.2, 2.7, 4.2], [HALL, KIT, 1.6, 4.8, 1.6, 5.8], [DOOR, STAIR, 0.62, S0 - 0.5, 0.62, S0 + 0.4], [STAIR, TOP, 0.62, 4.7, 0.62, 5.35], [TOP, LAND, 0.75, 5.45, 1.6, 5.45], [LAND, FRONT, 1.6, 3.4, 2.75, 3.4], [LAND, BACK, 1.6, 5.42, 2.75, 5.42], [LAND, BOX, 1.58, 2.75, 1.58, 1.75], [LAND, BATH, 1.58, 5.5, 1.58, 6.5], [KIT, OUT, b, B - 0.9, b, B + 0.9]]);
  }

  build(G) {
    const S = this.solids, W = this.W, DP = this.DP, B = DP - 0.2, L = this.L, R = W - 0.2, r = rng(this.n * 97 + 5), solid = (...a) => S.push(a), H = this.rec.H;
    const hole = q => [q.x, q.x + q.w, q.k === 'door' ? 0 : q.y, q.k === 'door' ? q.h : q.y + q.h], cut = (list, u0, u1, y0, y1) => list.filter(q => q.clear || q.enter).map(hole).filter(h => h[1] > u0 && h[0] < u1 && h[3] > y0 && h[2] < y1);
    // one room's linings: each wall is its own half of the partition, facing in, with the holes that wall has
    const room = (u0, u1, d0, d1, y0, y1, wall, o = {}) => {
      const T = 0.05, sk = o.skirt === false ? 0 : 1, m = o.mat || 'plaster';
      G.wall(m, 'd', o.f ?? d0 - T, d0, u0, u1, y0, y1, wall, o.F || [], sk * 2); G.wall(m, 'd', d1, o.b ?? d1 + T, u0, u1, y0, y1, wall, o.B || [], sk);
      G.wall(m, 'u', u0 - T, u0, d0, d1, y0, y1, wall, o.L || [], sk * 2); G.wall(m, 'u', u1, u1 + T, d0, d1, y0, y1, wall, o.R || [], sk);
    };
    // ---- what you cannot walk through: outside walls with their doorways, party walls, the slab with the stairwell left out, the partitions
    const doorway = (q, d0, d1) => { solid(0, q.x, 0, H, d0, d1); solid(q.x + q.w, W, 0, H, d0, d1); solid(q.x, q.x + q.w, q.h, H, d0, d1); }; doorway(this.fd, -0.02, 0.25); doorway(this.bd, B, DP + 0.02);
    solid(-0.02, 0.2, 0, H, 0, DP); solid(R, W + 0.02, 0, H, 0, DP); solid(0, W, CY, CY + 0.3, 0, DP);
    for (const [a, b, c, d] of [[0, U1, 0, 2.2], [1.05, U1, 2.2, 5.0], [0, U1, 5.0, DP], [U1, W, 0, DP]]) { solid(a, b, CD, FY, c, d, 1); G.box('plaster', Math.max(a, 0.2), Math.min(b, R), CD, FY - 0.03, Math.max(c, 0.25), Math.min(d, B), '#f4f2ec', 'y+'); }
    const wallU = (y0, y1, d0, d1, gaps) => { let at = d0; for (const [a, b] of gaps) { solid(U1, U2, y0, y1, at, a); solid(U1, U2, y0 + 2.03, y1, a, b); at = b; } solid(U1, U2, y0, y1, at, d1); };
    wallU(0, CD, 0.25, 5.25, [[3.8, 4.6]]); wallU(FY, CY, 0.25, B, [[3.0, 3.8], [5.02, 5.82]]);
    solid(0.2, 1.2, 0, CD, 5.2, 5.3); solid(2.0, R, 0, CD, 5.2, 5.3); solid(1.2, 2.0, 2.03, CD, 5.2, 5.3); solid(0.2, 1.2, FY, CY, 2.2, 2.3); solid(1.2, 1.95, FY + 2.03, CY, 2.2, 2.3); solid(1.95, U1, FY, CY, 2.2, 2.3);
    solid(0.2, 1.2, FY, CY, 5.9, 6.0); solid(1.2, 1.95, FY + 2.03, CY, 5.9, 6.0); solid(1.95, U1, FY, CY, 5.9, 6.0); solid(U2, R, FY, CY, 4.4, 4.5);
    // ---- linings
    const ho = [3.8, 4.6, 0, 2.03], ko = [1.2, 2.0, 0, 2.03], up = (a, b) => [a, b, FY, FY + 2.03];
    room(0.2, U1, 0.25, 5.2, 0, CD, L.hall, { f: 0.145, F: cut(this.front, 0.2, U1, 0, CD), B: [ko], R: [ho] }); G.wall('plaster', 'u', 0.15, 0.2, 2.2, 5.0, CD, FY, L.hall); G.box('plaster', 0.2, 1.05, CD, FY, 2.2, 2.21, '#f4f2ec', 'd-y+u+u-');
    room(U2, R, 0.25, 5.2, 0, CD, L.sit, { f: 0.145, F: cut(this.front, U2, R, 0, CD), L: [ho] });
    room(0.2, R, 5.3, B, 0, CD, L.kit, { b: DP - 0.1, F: [ko], B: cut(this.back, 0.2, R, 0, CD) });
    room(0.2, U1, 2.3, 5.9, FY, CY, L.hall, { F: [up(1.2, 1.95)], B: [up(1.2, 1.95)], R: [up(3.0, 3.8), up(5.02, 5.82)] });
    room(U2, R, 0.25, 4.4, FY, CY, L.bed, { f: 0.145, F: cut(this.front, U2, R, FY, CY), L: [up(3.0, 3.8)] }); room(U2, R, 4.5, B, FY, CY, L.back, { b: DP - 0.1, L: [up(5.02, 5.82)], B: cut(this.back, U2, R, FY, CY) });
    room(0.2, U1, 0.25, 2.2, FY, CY, L.box, { f: 0.145, F: cut(this.front, 0.2, U1, FY, CY), B: [up(1.2, 1.95)] });
    room(0.2, U1, 6.0, B, FY, CY, '#e9eef0', { mat: 'tile', skirt: false, b: DP - 0.1, F: [up(1.2, 1.95)], B: cut(this.back, 0.2, U1, FY, CY) });
    G.box('plaster', 0.2, R, CY, CY + 0.03, 0.25, B, '#f4f2ec', 'y+');
    // ---- floors
    G.box('tile', 0.2, U1, 0, 0.03, 0.15, 5.25, '#8f897c', 'y-'); G.box('wood', U2 - 0.05, R, 0, 0.03, 0.25, 5.2, L.floor, 'y-'); G.box('tile', 0.2, R, 0, 0.03, 5.25, DP - 0.1, this.n & 1 ? '#b9b2a4' : '#8b8f92', 'y-');
    const carpet = (a, b, c, d, k) => G.box('fabric', a, b, FY - 0.03, FY, c, d, k, 'y-'); carpet(0.2, U1, 0.25, 2.25, L.carpet); carpet(1.05, U2 - 0.05, 2.2, 5.0, L.carpet); carpet(0.2, U2 - 0.05, 5.0, 5.95, L.carpet); carpet(U2 - 0.05, R, 0.25, B, L.carpet); G.box('tile', 0.2, U1, FY - 0.03, FY, 5.95, B, '#9fb0b6', 'y-');
    // ---- the stairs: painted sides, a runner, banisters and a rail
    for (let i = 0; i < N; i++) { const d = S0 + i * GO, y = (i + 1) * RISE, last = i === N - 1, e = last ? 5.0 : d + GO + 0.02; G.box('wood', 0.2, 1.05, i * RISE, y, d, e, '#8a6a48', 'y-d+'); G.box('fabric', 0.36, 0.9, y, y + 0.012, d - 0.01, e, L.duvet2, 'y-'); G.box('fabric', 0.36, 0.9, i * RISE, y, d - 0.014, d - 0.002, L.duvet2, 'y-y+'); G.box('paint', 1.05, 1.08, 0, y + 0.05, d, e, WHITE, 'y-');
      if (d < 4.7) { G.box('paint', 1.05, 1.08, y + 0.05, Math.min(y + 0.86, CD), d + GO * 0.5 - 0.014, d + GO * 0.5 + 0.014, WHITE, 'y-y+'); } }
    G.beam('wood', [1.065, 0.98, S0 + 0.04], [1.065, 0.98 + FY * 0.62, S0 + 0.04 + RUN * 0.62], 0.055, '#6b4a30'); G.box('paint', 1.02, 1.11, 0, 1.14, S0 - 0.05, S0 + 0.04, WHITE); G.box('wood', 1.005, 1.125, 1.14, 1.18, S0 - 0.065, S0 + 0.055, '#6b4a30');
    solid(1.05, 1.09, 0, 1.6, S0 - 0.05, 2.5); solid(1.05, 1.09, 0, CD, 2.5, 5.0); solid(0.2, 1.05, 0, CD, 5.0, 5.2); G.box('plaster', 0.2, 1.08, 0, CD, 5.0, 5.03, L.hall, 'd-');
    for (let d = 2.4; d < 4.98; d += 0.115) G.box('paint', 1.055, 1.083, FY, FY + 0.86, d - 0.014, d + 0.014, WHITE, 'y-y+'); G.box('wood', 1.04, 1.1, FY + 0.86, FY + 0.92, 2.3, 5.02, '#6b4a30'); G.box('paint', 1.025, 1.115, FY, FY + 1.04, 4.96, 5.05, WHITE); solid(1.05, 1.09, FY, FY + 0.95, 2.3, 5.02);
    // ---- doorways: architraves both sides, and each inside door standing open against the wall
    const archD = (d, a, b, y) => { for (const e of [d - 0.018, d + 0.1]) { G.box('paint', a - 0.07, a, y, y + 2.1, e, e + 0.018, WHITE); G.box('paint', b, b + 0.07, y, y + 2.1, e, e + 0.018, WHITE); G.box('paint', a - 0.07, b + 0.07, y + 2.03, y + 2.1, e, e + 0.018, WHITE); } };
    const archU = (a, b, y) => { for (const e of [U1 - 0.018, U2]) { G.box('paint', e, e + 0.018, y, y + 2.1, a - 0.07, a, WHITE); G.box('paint', e, e + 0.018, y, y + 2.1, b, b + 0.07, WHITE); G.box('paint', e, e + 0.018, y + 2.03, y + 2.1, a - 0.07, b + 0.07, WHITE); } };
    archD(5.2, 1.2, 2.0, 0); archU(3.8, 4.6, 0); archD(2.2, 1.2, 1.95, FY); archD(5.9, 1.2, 1.95, FY); archU(3.0, 3.8, FY); archU(5.02, 5.82, FY);
    const leaf = (u0, u1, d0, d1, y, k, kd) => { G.box('paint', u0, u1, y + 0.01, y + 2.01, d0, d1, k); G.cyl('metal', k === 0 ? 0 : (u1 - u0 > 0.1 ? (kd ? u0 + 0.07 : u1 - 0.07) : u1 + 0.03), d1 - d0 > 0.1 ? (kd ? d0 + 0.07 : d1 - 0.07) : d0 - 0.03, y + 0.98, y + 1.02, 0.024, 0.024, '#b9a26a', 8); };
    leaf(U2 + 0.03, U2 + 0.07, 4.62, 5.18, 0, WHITE); leaf(U2 + 0.02, U2 + 0.78, 3.83, 3.87, FY, WHITE); leaf(U2 + 0.02, U2 + 0.78, 4.97, 5.01, FY, WHITE); leaf(1.97, 2.01, 1.42, 2.18, FY, WHITE, 1); leaf(1.97, 2.01, 6.02, 6.76, FY, WHITE);
    // ---- windows: glass, a board, curtains or a blind
    const curtains = (q, wallD, s, k, y1) => { const lo = Math.min(wallD + s * 0.03, wallD + s * 0.1), hi = Math.max(wallD + s * 0.03, wallD + s * 0.1), y0 = Math.max(0.06, q.y > FY ? q.y - 0.2 : q.y - 0.3); for (const [a, b] of [[q.x - 0.2, q.x + 0.16], [q.x + q.w - 0.16, q.x + q.w + 0.2]]) for (let i = 0; i < 5; i++) { const w = (b - a) / 5; G.box('fabric', a + i * w, a + (i + 1) * w, y0, y1, lo + (i & 1 ? 0.02 : 0), hi + (i & 1 ? 0.02 : 0), i & 1 ? k : shade(k, 0.9)); } G.beam('metal', [q.x - 0.28, y1 + 0.02, wallD + s * 0.07], [q.x + q.w + 0.28, y1 + 0.02, wallD + s * 0.07], 0.026, '#3a3a3a'); };
    for (const q of this.front) if (q.clear) { G.quad('pane', [q.x, q.y, -0.1], [q.x + q.w, q.y, -0.1], [q.x + q.w, q.y + q.h, -0.1], [q.x, q.y + q.h, -0.1], [0, 0, 1], '#ffffff'); G.box('paint', q.x - 0.05, q.x + q.w + 0.05, q.y - 0.035, q.y, 0.2, 0.36, WHITE); curtains(q, 0.25, 1, q.y < FY ? shade(L.sofa, 1.25) : q.x < 1.5 ? L.duvet2 : shade(L.duvet, 1.2), Math.min(q.y + q.h + 0.08, q.y < FY ? CD - 0.05 : CY - 0.05)); }
    for (const q of this.back) if (q.clear) { G.quad(q.x < 1.5 ? 'frost' : 'pane', [q.x, q.y, -(DP - 0.1)], [q.x + q.w, q.y, -(DP - 0.1)], [q.x + q.w, q.y + q.h, -(DP - 0.1)], [q.x, q.y + q.h, -(DP - 0.1)], [0, 0, -1], '#ffffff'); G.box('paint', q.x - 0.05, q.x + q.w + 0.05, q.y - 0.035, q.y, B - 0.1, B + 0.05, WHITE);
      if (q.y > FY && q.x > 1.5) curtains(q, B, -1, L.duvet2, q.y + q.h + 0.08); else G.box('fabric', q.x - 0.03, q.x + q.w + 0.03, q.y + q.h - 0.3, q.y + q.h + 0.06, B - 0.05, B - 0.02, q.x < 1.5 ? '#f1f3f3' : shade(L.units, 1.15)); }
    this.sit(G, solid, r); this.kitchen(G, solid, r); this.upstairs(G, solid, r);
    // hall: mat, coats, a narrow table with the post on it, a radiator
    G.pic(11, 'y', 0.034, this.fd.x + 0.1, this.fd.x + this.fd.w - 0.1, 0.34, 0.86); G.box('wood', U1 - 0.03, U1, 1.62, 1.72, 0.7, 1.7, '#5d4630'); for (const [d, k, y0, w] of [[0.85, '#1c2f52', 0.85, 0.13], [1.12, '#74202c', 1.05, 0.11], [1.42, '#3f6b4a', 0.92, 0.13]]) G.box('fabric', U1 - 0.15, U1 - 0.03, y0, 1.68, d - w, d + w, shade(k, 0.8 + r() * 0.5));
    G.box('wood', U1 - 0.28, U1, 0.74, 0.78, 2.35, 3.2, '#6b5138'); for (const d of [2.38, 3.14]) G.box('wood', U1 - 0.27, U1 - 0.23, 0, 0.74, d, d + 0.04, '#6b5138', 'y-y+'); solid(U1 - 0.28, U1, 0, 0.78, 2.35, 3.2); G.cyl('ceramic', U1 - 0.14, 2.55, 0.78, 0.94, 0.05, 0.07, L.chair, 10); G.cyl('ceramic', U1 - 0.14, 2.55, 0.94, 1.12, 0.09, 0.02, '#3f7f45', 8); G.box('paint', U1 - 0.22, U1 - 0.06, 0.782, 0.79, 2.8, 3.0, '#f4f0e2');
    G.box('wood', U1 - 0.03, U1, 1.18, 1.86, 2.5, 3.05, '#8a6a48'); G.quad('mirror', [U1 - 0.032, 1.22, -3.01], [U1 - 0.032, 1.22, -2.54], [U1 - 0.032, 1.82, -2.54], [U1 - 0.032, 1.82, -3.01], [-1, 0, 0], '#e8eef2');
    for (const [u, y, d] of [[1.4, CD, 1.2], [1.6, CY, 4.0], [(U2 + W) / 2, CD, 2.7], [(U2 + W) / 2, CY, 2.3], [(U2 + W) / 2, CY, (4.5 + B) / 2], [1.1, CY, 1.2]]) { const l = y < FY ? 0.2 : 0; G.cyl('glow', u, d, y - 0.5 + l, y - 0.3 + l, 0.17, 0.09, '#ffedc8', 14, false); G.beam('metal', [u, y - 0.3 + l, d], [u, y, d], 0.012, '#2a2a2a'); }
    for (const [u, y, d] of [[W / 2 - 0.9, CD, (5.3 + B) / 2], [W / 2 + 0.9, CD, (5.3 + B) / 2], [1.1, CY, (6 + B) / 2]]) { G.cyl('metal', u, d, y - 0.02, y, 0.13, 0.13, '#c5c8cc', 14); G.cyl('glow', u, d, y - 0.024, y - 0.02, 0.1, 0.1, '#fff6e2', 14); }
    for (const [u, d, y] of [[1.6, 4.6, CD], [1.6, 3.2, CY]]) G.cyl('ceramic', u, d, y - 0.04, y, 0.06, 0.06, '#fbfbfa', 12);   // smoke alarms
  }
  frame(G, cell, side, at, a0, a1, y0, y1, k = '#2a2420', sheet = 'art') { const o = side[1] === '+' ? 0.02 : -0.02, f = 0.03; if (side[0] === 'u') G.box('wood', Math.min(at, at + o), Math.max(at, at + o), y0 - f, y1 + f, a0 - f, a1 + f, k); else G.box('wood', a0 - f, a1 + f, y0 - f, y1 + f, Math.min(at, at + o), Math.max(at, at + o), k); G.pic(cell, side, at + o * 1.08, a0, a1, y0, y1, sheet); }

  // ---- the sitting room: fireplace and telly on the party wall, a sofa facing it, a chair in the window, shelves
  sit(G, solid, r) {
    const L = this.L, R = this.W - 0.2, F = 0.03, SF = L.sofa, mid = 2.55;
    G.box('plaster', R - 0.32, R, 0, CD, mid - 0.85, mid + 0.85, shade(L.sit, 1.03)); solid(R - 0.32, R, 0, CD, mid - 0.85, mid + 0.85); const c = R - 0.32;   // chimney breast
    G.box('paint', c - 0.1, c, 0, 1.12, mid - 0.68, mid - 0.45, '#efeae0'); G.box('paint', c - 0.1, c, 0, 1.12, mid + 0.45, mid + 0.68, '#efeae0'); G.box('paint', c - 0.1, c, 0.9, 1.12, mid - 0.45, mid + 0.45, '#efeae0'); G.box('paint', c - 0.2, c, 1.12, 1.17, mid - 0.78, mid + 0.78, '#f6f2ea'); G.box('ceramic', c - 0.02, c, 0, 0.9, mid - 0.45, mid + 0.45, '#1b1d20');
    G.pic(14, 'u-', c - 0.024, mid - 0.28, mid + 0.28, 0.12, 0.66, 'glowart'); for (const d of [-0.3, -0.15, 0, 0.15, 0.3]) G.box('metal', c - 0.07, c - 0.05, 0.1, 0.4, mid + d - 0.008, mid + d + 0.008, '#2a2a2a'); G.box('metal', c - 0.08, c - 0.04, 0.38, 0.41, mid - 0.32, mid + 0.32, '#2a2a2a'); G.box('ceramic', c - 0.42, c - 0.02, F, F + 0.03, mid - 0.7, mid + 0.7, '#3a3d42'); solid(c - 0.2, c, 0, 1.17, mid - 0.78, mid + 0.78);
    for (const [d, k, h] of [[-0.6, '#7fb5c9', 0.16], [0.58, '#c9a24a', 0.2], [0.42, '#d9c8a0', 0.1]]) G.cyl('ceramic', c - 0.1, mid + d, 1.17, 1.17 + h, 0.045, 0.03, k, 10);
    // the telly over the mantel
    G.box('ceramic', c - 0.05, c - 0.005, 1.32, 2.02, mid - 0.62, mid + 0.62, '#0a0b0d'); this.tvAt = [c - 0.056, mid, 1.67];
    // presses and shelves each side of the breast
    G.box('wood', R - 0.3, R, 0, 0.8, mid + 0.9, 4.6, '#d9d2c2'); G.box('wood', R - 0.32, R, 0.8, 0.84, mid + 0.88, 4.62, '#8a6a48'); G.box('paint', R - 0.305, R - 0.3, 0.06, 0.76, 4.02, 4.03, '#8d877b'); solid(R - 0.32, R, 0, 0.84, mid + 0.88, 4.62); for (let i = 0; i < 3; i++) { const y = 1.2 + i * 0.36; G.box('wood', R - 0.24, R, y, y + 0.025, mid + 0.9, 4.6, '#8a6a48'); G.pic(4, 'u-', R - 0.14, mid + 0.95, 4.0 + (i & 1) * 0.5, y + 0.025, y + 0.28); }
    G.cyl('ceramic', R - 0.15, 4.4, 0.84, 1.02, 0.07, 0.09, '#c7693a', 10); G.cyl('ceramic', R - 0.15, 4.4, 1.02, 1.3, 0.14, 0.03, '#3f7f45', 8);
    // sofa against the hall wall, cushions, a coffee table on a rug, an armchair in the window
    const s0 = 1.35, s1 = 3.45, b = U2 + 0.02, e = b + 0.86; G.box('fabric', b, e, F + 0.09, 0.42, s0, s1, SF); G.box('fabric', b, b + 0.22, 0.42, 0.88, s0, s1, SF); for (const d of [s0, s1 - 0.18]) G.box('fabric', b, e, 0.42, 0.62, d, d + 0.18, SF);
    for (let i = 0; i < 3; i++) { const d = s0 + 0.19 + i * 0.578; G.box('fabric', b + 0.2, e + 0.02, 0.42, 0.52, d + 0.01, d + 0.568, shade(SF, 1.12)); G.box('fabric', b + 0.2, b + 0.36, 0.52, 0.84, d + 0.01, d + 0.568, shade(SF, 1.08)); } G.box('fabric', b + 0.36, b + 0.5, 0.52, 0.82, s0 + 0.22, s0 + 0.54, L.duvet2); G.box('fabric', b + 0.36, b + 0.5, 0.52, 0.82, s1 - 0.54, s1 - 0.22, '#d9a233'); for (const u of [b + 0.06, e - 0.06]) for (const d of [s0 + 0.06, s1 - 0.06]) G.cyl('wood', u, d, F, F + 0.1, 0.025, 0.03, '#3a2c20', 6); solid(b, e, 0, 0.88, s0, s1);
    G.pic(5, 'y', F + 0.006, e + 0.1, c - 0.45, 1.5, 3.4); const tu = (e + c - 0.42) / 2 + 0.05; G.box('wood', tu - 0.27, tu + 0.27, 0.4, 0.44, 1.95, 2.95, '#6b5138'); for (const u of [-0.23, 0.2]) for (const d of [1.99, 2.88]) G.box('wood', tu + u, tu + u + 0.03, F, 0.4, d, d + 0.03, '#5a4430', 'y-y+'); solid(tu - 0.27, tu + 0.27, 0, 0.44, 1.95, 2.95);
    G.box('paint', tu - 0.12, tu + 0.1, 0.44, 0.452, 2.1, 2.4, ['#2f5d8c', '#b8433f', '#3d7d86'][this.n % 3]); G.cyl('ceramic', tu + 0.08, 2.65, 0.44, 0.53, 0.038, 0.042, '#e9e6de', 12); G.box('ceramic', tu - 0.18, tu - 0.13, 0.44, 0.462, 2.55, 2.72, '#15171a');
    const a0 = R - 0.95, a1 = R - 0.1; G.box('fabric', a0, a1, F + 0.09, 0.42, 0.55, 1.3, L.chair); G.box('fabric', a0, a1, 0.42, 0.95, 0.42, 0.62, L.chair); for (const u of [a0, a1 - 0.16]) G.box('fabric', u, u + 0.16, 0.42, 0.62, 0.6, 1.3, L.chair); G.box('fabric', a0 + 0.17, a1 - 0.17, 0.42, 0.52, 0.62, 1.32, shade(L.chair, 1.12)); solid(a0, a1, 0, 0.95, 0.42, 1.3);
    // a floor lamp, a radiator under the window, pictures
    G.cyl('metal', U2 + 0.32, 0.72, F, F + 0.03, 0.15, 0.15, '#3a3a3a', 14); G.cyl('metal', U2 + 0.32, 0.72, F + 0.03, 1.45, 0.014, 0.014, '#3a3a3a', 6); G.cyl('glow', U2 + 0.32, 0.72, 1.42, 1.68, 0.19, 0.12, '#ffe6b8', 16, false);
    G.box('paint', U2 + 0.8, U2 + 1.9, 0.14, 0.7, 0.27, 0.33, '#f1f0ec'); for (let u = U2 + 0.84; u < U2 + 1.88; u += 0.075) G.box('paint', u, u + 0.045, 0.16, 0.68, 0.33, 0.345, '#e4e3df', 'd-');
    this.frame(G, 2, 'u+', U2, 1.9, 2.9, 1.3, 1.95, '#c9b48a'); this.frame(G, 5, 'd-', 5.2, U2 + 0.9, U2 + 1.7, 1.2, 1.8);
    G.box('wood', U2 + 1.0, U2 + 2.1, F, 0.72, 4.86, 5.2, '#7a5a3c'); for (const u of [U2 + 1.53, U2 + 1.56]) G.box('metal', u, u + 0.012, 0.3, 0.45, 4.845, 4.86, '#b9a26a'); solid(U2 + 1.0, U2 + 2.1, 0, 0.72, 4.86, 5.2); for (const [u, k] of [[1.15, '#e9e6de'], [1.4, L.duvet], [1.75, '#c9a24a']]) G.cyl('ceramic', U2 + u, 5.04, 0.72, 0.9, 0.05, 0.035, k, 10);
  }

  // ---- the kitchen across the back
  kitchen(G, solid, r) {
    const L = this.L, W = this.W, R = W - 0.2, B = this.DP - 0.2, U = L.units, T = L.top, win = this.back.find(q => q.clear && q.y < 2) || { x: 2.7, w: 1.7, y: 1.05, h: 1.1 }, k0 = 1.75, k1 = R - 0.66, D = B - 0.6;
    G.box('paint', k0, k1, 0.1, 0.86, D + 0.02, B, U, 'y-d+'); G.box('paint', k0 + 0.02, k1, 0.03, 0.1, D + 0.08, B, '#2c2c2c', 'y-'); G.box('wood', k0 - 0.02, k1 + 0.02, 0.86, 0.9, D - 0.02, B, T); G.wall('tile', 'd', B - 0.012, B - 0.001, k0, R, 0.9, 1.45, '#eef1ef', [[win.x - 0.05, win.x + win.w + 0.05, 1.0, 1.46]]); solid(k0, R, 0, 0.92, D, B);
    const n = Math.round((k1 - k0) / 0.6), w = (k1 - k0) / n; for (let i = 0; i < n; i++) { const u = k0 + i * w; if (i === 0) continue; G.box('paint', u + 0.01, u + w - 0.01, 0.13, 0.84, D, D + 0.02, shade(U, 1.06)); G.box('metal', u + (i & 1 ? w - 0.09 : 0.06), u + (i & 1 ? w - 0.07 : 0.08), 0.52, 0.74, D - 0.022, D, '#b9bcc0'); }
    // cooker in the first unit, hood above
    G.box('ceramic', k0 + 0.02, k0 + w - 0.02, 0.2, 0.84, D - 0.006, D + 0.02, '#15171a'); G.box('metal', k0 + 0.06, k0 + w - 0.06, 0.74, 0.765, D - 0.04, D - 0.01, '#c5c8cc'); G.box('ceramic', k0 + 0.03, k0 + w - 0.03, 0.9, 0.908, D + 0.06, B - 0.07, '#141518'); for (const [a, b] of [[0.17, 0.2], [0.43, 0.2], [0.17, 0.42], [0.43, 0.42]]) G.cyl('ceramic', k0 + a, D + b, 0.908, 0.911, 0.085, 0.085, '#2d2f34', 16);
    G.box('metal', k0 + 0.02, k0 + w - 0.02, 1.6, 1.66, B - 0.45, B, '#b9bcc0'); G.box('metal', k0 + 0.17, k0 + w - 0.17, 1.66, CD, B - 0.28, B, '#b9bcc0'); G.cyl('metal', k0 + 0.43, D + 0.42, 0.911, 1.03, 0.1, 0.1, '#8d9296', 16);
    // sink under the window
    const su = this.sinkU = win.x + win.w * 0.55; G.box('metal', su - 0.42, su + 0.42, 0.9, 0.906, D + 0.08, B - 0.08, '#c5c8cc'); G.box('ceramic', su - 0.36, su + 0.1, 0.906, 0.908, D + 0.13, B - 0.14, '#7d8286'); G.beam('metal', [su - 0.12, 0.9, B - 0.07], [su - 0.12, 1.16, B - 0.07], 0.03, '#d5d8dc'); G.beam('metal', [su - 0.12, 1.15, B - 0.06], [su - 0.12, 1.15, B - 0.26], 0.026, '#d5d8dc'); for (let i = 0; i < 5; i++) G.box('metal', su + 0.14 + i * 0.05, su + 0.15 + i * 0.05, 0.906, 0.912, D + 0.13, B - 0.14, '#9aa0a6');
    G.cyl('metal', su - 0.62, B - 0.24, 0.9, 1.1, 0.085, 0.07, '#c9ccd0', 14); G.cyl('ceramic', su - 0.62, B - 0.24, 1.1, 1.12, 0.04, 0.03, '#1b1b1b', 8); G.box('ceramic', su + 0.5, su + 0.76, 0.9, 1.08, B - 0.24, B - 0.1, '#e9e6de'); for (const [u, k] of [[-0.86, '#d98c5f'], [-0.96, '#7fb5c9']]) G.cyl('ceramic', su + u, B - 0.2, 0.9, 0.99, 0.04, 0.045, k, 10);
    // fridge at the end, presses over what is left of the wall
    G.box('ceramic', k1 + 0.03, R, 0.03, 1.8, B - 0.64, B, '#d9dde0'); G.box('paint', k1 + 0.03, R, 1.12, 1.132, B - 0.645, B - 0.64, '#8b9095'); for (const [a, b] of [[1.2, 1.55], [0.7, 1.05]]) G.box('metal', k1 + 0.08, k1 + 0.1, a, b, B - 0.67, B - 0.64, '#aeb2b6'); solid(k1 + 0.03, R, 0, 1.8, B - 0.64, B); G.pic(2, 'd-', B - 0.646, k1 + 0.25, k1 + 0.5, 1.35, 1.6);
    G.box('paint', k1 + 0.03, R, 1.84, CD - 0.03, B - 0.4, B, U); G.box('metal', k1 + 0.1, k1 + 0.12, 1.88, 2.05, B - 0.42, B - 0.4, '#b9bcc0');
    // a press with the good plates on the end wall, then table and chairs against the inside wall
    const t0 = 2.75, t1 = 3.95, d0 = 5.36, d1 = 6.12, OAK = shade(L.floor, 1.1); G.box('wood', t0, t1, 0.71, 0.75, d0, d1, OAK); for (const u of [t0 + 0.05, t1 - 0.09]) for (const d of [d0 + 0.05, d1 - 0.09]) G.box('wood', u, u + 0.04, 0.03, 0.71, d, d + 0.04, shade(OAK, 0.85), 'y-y+'); solid(t0, t1, 0, 0.75, d0, d1);
    for (const s of [-1, 1]) { const a = s < 0 ? t0 - 0.42 : t1, b = a + 0.42, bk = s < 0 ? a : b - 0.04; G.box('wood', a, b, 0.42, 0.46, 5.5, 5.92, '#d7d2c6'); for (const u of [a + 0.01, b - 0.05]) for (const d of [5.52, 5.87]) G.box('wood', u, u + 0.04, 0.03, 0.42, d, d + 0.04, '#d7d2c6', 'y-y+'); G.box('wood', bk, bk + 0.04, 0.46, 0.92, 5.5, 5.92, '#d7d2c6'); solid(a, b, 0, 0.92, 5.5, 5.92); }
    G.cyl('ceramic', (t0 + t1) / 2, 5.7, 0.75, 0.81, 0.07, 0.13, '#e9e6de', 14); for (const [u, d, k] of [[-0.04, -0.02, '#d9502f'], [0.04, 0.02, '#e0a82e'], [0, 0.05, '#7fae3f']]) G.cyl('ceramic', (t0 + t1) / 2 + u, 5.7 + d, 0.8, 0.86, 0.04, 0.03, k, 8); for (const u of [t0 + 0.2, t1 - 0.2]) { G.box('fabric', u - 0.14, u + 0.14, 0.75, 0.754, 5.52, 5.9, L.duvet2); G.cyl('ceramic', u, 5.71, 0.754, 0.77, 0.07, 0.11, '#f4f5f3', 16); }
    G.pic(3, 'd+', 5.31, t0 + 0.4, t0 + 0.75, 1.55, 1.9); G.pic(8, 'd+', 5.31, t1 - 0.2, t1 + 0.1, 1.15, 1.5);
    if (this.DP > 8.3) { G.box('wood', R - 0.4, R, 0.03, 1.95, 5.75, 6.65, '#8a6a48', 'u-'); for (let i = 0; i < 5; i++) { const y = 0.1 + i * 0.42; G.box('wood', R - 0.4, R, y, y + 0.03, 5.77, 6.63, '#7a5a3c'); if (i > 1 && i < 4) for (let j = 0; j < 4; j++) G.cyl('ceramic', R - 0.2, 5.87 + j * 0.21, y + 0.03, y + 0.05 + (j & 1) * 0.12, 0.06, 0.085, ['#f4f5f3', '#7fb5c9', '#f4f5f3', '#d98c5f'][j], 12); } G.box('paint', R - 0.02, R, 0.1, 1.9, 5.77, 6.63, '#e9e4d8', 'u+d+d-y+y-'); G.box('paint', R - 0.42, R - 0.4, 0.1, 0.92, 5.76, 6.64, '#d9d2c2'); solid(R - 0.42, R, 0, 1.95, 5.75, 6.65); }
    G.cyl('ceramic', 0.4, 5.55, 0.03, 0.62, 0.15, 0.17, '#9aa0a6', 16); G.cyl('ceramic', 0.4, 5.55, 0.62, 0.68, 0.175, 0.1, '#2a2d31', 16); solid(0.24, 0.56, 0, 0.68, 5.4, 5.7);   // the bin
  }

  // ---- upstairs: the front bedroom, the back bedroom, the box room and the bathroom
  upstairs(G, solid, r) {
    const L = this.L, W = this.W, R = W - 0.2, B = this.DP - 0.2, y = FY;
    const bed = (u0, u1, d0, d1, head, k, dbl) => {   // head: 'u' at the right-hand wall, 'd' at the d0 end
      G.box('wood', u0, u1, y + 0.08, y + 0.3, d0, d1, '#6b5138'); G.box('fabric', u0 + 0.03, u1 - 0.03, y + 0.3, y + 0.5, d0 + 0.03, d1 - 0.03, '#f1efe9'); solid(u0, u1, y, y + 0.56, d0, d1);
      if (head === 'u') { G.box('fabric', u0 + 0.01, u1 - 0.55, y + 0.4, y + 0.56, d0, d1, k); G.box('fabric', u1 - 0.55, u1 - 0.42, y + 0.45, y + 0.565, d0 + 0.01, d1 - 0.01, '#f6f5f1'); const n = dbl ? 2 : 1, w = (d1 - d0 - 0.2) / n; for (let i = 0; i < n; i++) G.box('fabric', u1 - 0.44, u1 - 0.08, y + 0.5, y + 0.62, d0 + 0.1 + i * w + 0.03, d0 + 0.1 + (i + 1) * w - 0.03, '#fbfaf7'); G.box('wood', u1 - 0.06, u1, y + 0.1, y + 1.05, d0 - 0.03, d1 + 0.03, '#6b5138'); }
      else { G.box('fabric', u0, u1, y + 0.4, y + 0.56, d0 + 0.55, d1 - 0.01, k); G.box('fabric', u0 + 0.01, u1 - 0.01, y + 0.45, y + 0.565, d0 + 0.42, d0 + 0.55, '#f6f5f1'); G.box('fabric', u0 + 0.13, u1 - 0.13, y + 0.5, y + 0.61, d0 + 0.08, d0 + 0.42, '#fbfaf7'); G.box('wood', u0 - 0.02, u1 + 0.02, y + 0.1, y + 0.95, d0 - 0.02, d0 + 0.03, '#6b5138'); } };
    const press = (u0, u1, d0, d1, k, face) => { G.box('paint', u0, u1, y, y + 2.02, d0, d1, k); const m = (d0 + d1) / 2; if (face === 'u') { G.box('paint', u1, u1 + 0.004, y + 0.05, y + 1.98, m - 0.005, m + 0.005, '#8d877b'); for (const e of [-0.09, 0.07]) G.box('metal', u1, u1 + 0.025, y + 0.95, y + 1.12, m + e, m + e + 0.02, '#9aa0a6'); } solid(u0, u1, y, y + 2.02, d0, d1); };
    const chest = (u0, u1, d0, d1, k) => { G.box('wood', u0, u1, y, y + 0.5, d0, d1, k); solid(u0, u1, y, y + 0.5, d0, d1); };
    // front
    bed(R - 2.05, R - 0.02, 1.35, 2.85, 'u', L.duvet, true); for (const d of [0.9, 2.9]) { chest(R - 0.42, R, d, d + 0.38, '#6b5138'); G.cyl('ceramic', R - 0.2, d + 0.19, y + 0.5, y + 0.7, 0.05, 0.03, L.chair, 10); G.cyl('glow', R - 0.2, d + 0.19, y + 0.7, y + 0.88, 0.11, 0.07, '#ffe9c0', 12, false); }
    press(U2 + 0.02, U2 + 0.58, 0.95, 2.45, '#e6e0d3', 'u'); this.frame(G, 2, 'u-', R, 1.75, 2.45, y + 1.35, y + 1.8, '#c9b48a'); G.box('wood', R - 1.3, R - 0.3, y, y + 0.76, 3.95, 4.38, '#8a6a48'); for (let i = 0; i < 3; i++) { G.box('paint', R - 1.27, R - 0.33, y + 0.06 + i * 0.23, y + 0.27 + i * 0.23, 3.94, 3.95, '#9a7a56'); for (const u of [-1.05, -0.57]) G.cyl('metal', R + u, 3.93, y + 0.155 + i * 0.23, y + 0.185 + i * 0.23, 0.014, 0.014, '#b9a26a', 6); } solid(R - 1.3, R - 0.3, y, y + 0.76, 3.95, 4.38);
    G.box('wood', R - 1.15, R - 0.45, y + 0.9, y + 1.6, 4.37, 4.4, '#8a6a48'); G.quad('mirror', [R - 1.11, y + 0.94, -4.365], [R - 0.49, y + 0.94, -4.365], [R - 0.49, y + 1.56, -4.365], [R - 1.11, y + 1.56, -4.365], [0, 0, 1], '#e8eef2');
    // back: a single bed, a desk with a screen, a wardrobe
    bed(R - 0.98, R - 0.02, 4.62, 6.55, 'd', L.duvet2); G.box('wood', U2 + 0.95, R - 1.25, y + 0.7, y + 0.74, 4.52, 5.02, '#c9b08a'); { const a = U2 + 0.95, b = R - 1.25; for (const u of [a + 0.02, b - 0.05]) for (const d of [4.54, 4.96]) G.box('wood', u, u + 0.03, y, y + 0.7, d, d + 0.03, '#b89a70', 'y-y+'); solid(a, b, y, y + 0.74, 4.52, 5.02); const m = (a + b) / 2; G.box('ceramic', m - 0.24, m + 0.24, y + 0.84, y + 1.14, 4.6, 4.62, '#0c0d0f'); G.pic(7, 'd+', 4.622, m - 0.22, m + 0.22, y + 0.86, y + 1.12, 'glowdim'); G.box('ceramic', m - 0.03, m + 0.03, y + 0.74, y + 0.84, 4.59, 4.62, '#22262b'); G.box('ceramic', m - 0.2, m + 0.2, y + 0.74, y + 0.755, 4.76, 4.9, '#2b2e33'); }
    press(U2 + 0.02, U2 + 0.55, 6.0, Math.min(7.1, B - 0.1), '#d9cdb4', 'u'); this.frame(G, 2, 'u-', R, 5.2, 5.9, y + 1.2, y + 1.7);
    // box room: a small bed, a toy box, a shelf
    if (this.n % 3) { bed(0.22, 1.02, 0.35, 2.12, 'd', shade(L.duvet, 1.25)); chest(1.5, 2.08, 0.42, 0.8, L.chair); for (const [i, k] of ['#e8474c', '#4b8fe0', '#f6d23a'].entries()) G.box('paint', 1.56 + i * 0.16, 1.67 + i * 0.16, y + 0.5, y + 0.61, 0.52, 0.63, k); this.frame(G, 5, 'u+', 0.2, 0.9, 1.6, y + 1.2, y + 1.7, '#f3f1ec'); }
    else { G.box('wood', 0.22, 0.82, y + 0.72, y + 0.76, 0.4, 1.9, '#8a6a48'); for (const d of [0.42, 1.84]) for (const u of [0.24, 0.76]) G.box('wood', u, u + 0.04, y, y + 0.72, d, d + 0.04, '#7a5a3c', 'y-y+'); solid(0.22, 0.82, y, y + 0.76, 0.4, 1.9); G.box('ceramic', 0.3, 0.32, y + 0.86, y + 1.2, 0.9, 1.45, '#0c0d0f'); G.pic(7, 'u+', 0.322, 0.92, 1.43, y + 0.88, y + 1.18, 'glowdim'); G.box('ceramic', 0.31, 0.34, y + 0.76, y + 0.86, 1.15, 1.2, '#22262b'); G.box('wood', 0.2, 0.42, y + 1.45, y + 1.475, 0.5, 1.8, '#8a6a48'); G.pic(4, 'u+', 0.38, 0.55, 1.75, y + 1.475, y + 1.72); }
    // bathroom: bath under the window, toilet and basin, a mirror, towels
    const TL = '#d5d8dc', b0 = B - 0.72; G.box('ceramic', 0.2, U1, y, y + 0.56, b0, B, '#f4f5f3'); G.box('ceramic', 0.28, U1 - 0.08, y + 0.5, y + 0.563, b0 + 0.08, B - 0.08, '#c9d6da', 'y-'); G.beam('metal', [0.3, y + 0.56, B - 0.36], [0.3, y + 0.72, B - 0.36], 0.035, TL); G.beam('metal', [0.3, y + 0.7, B - 0.36], [0.46, y + 0.7, B - 0.36], 0.03, TL); solid(0.2, U1, y, y + 0.56, b0, B); G.box('pane', 1.0, 1.01, y + 0.56, y + 2.0, b0 + 0.02, B - 0.03, '#ffffff'); G.beam('metal', [0.25, y + 1.1, B - 0.55], [0.25, y + 2.05, B - 0.55], 0.022, TL); G.cyl('metal', 0.45, B - 0.45, y + 1.96, y + 1.99, 0.07, 0.07, TL, 12); G.beam('metal', [0.25, y + 2.04, B - 0.55], [0.45, y + 2.0, B - 0.45], 0.02, TL);
    G.box('ceramic', 0.2, 0.39, y + 0.42, y + 0.82, 6.18, 6.62, '#f4f5f3'); G.cyl('ceramic', 0.62, 6.4, y, y + 0.4, 0.13, 0.2, '#f4f5f3', 16); G.cyl('ceramic', 0.62, 6.4, y + 0.4, y + 0.43, 0.21, 0.21, '#fbfbfa', 16); solid(0.2, 0.84, y, y + 0.82, 6.18, 6.62);
    G.box('metal', 0.2, 0.23, y + 1.0, y + 1.02, 6.75, b0 - 0.02, TL); G.box('fabric', 0.2, 0.25, y + 0.5, y + 1.03, 6.78, Math.max(6.9, b0 - 0.05), L.duvet2); G.pic(9, 'y', y + 0.008, 0.95, 1.7, b0 - 0.5, b0 - 0.05);
    { const d0 = 6.86; if (b0 - d0 > 0.35) { G.box('ceramic', 1.72, U1, y + 0.74, y + 0.88, d0, Math.min(d0 + 0.5, b0 - 0.02), '#f4f5f3'); G.cyl('ceramic', 1.92, d0 + 0.25, y, y + 0.74, 0.08, 0.1, '#f4f5f3', 12); solid(1.72, U1, y, y + 0.88, d0, Math.min(d0 + 0.5, b0)); G.quad('mirror', [U1 - 0.012, y + 1.15, -(d0 + 0.48)], [U1 - 0.012, y + 1.15, -d0], [U1 - 0.012, y + 1.75, -d0], [U1 - 0.012, y + 1.75, -(d0 + 0.48)], [-1, 0, 0], '#e8eef2'); G.beam('metal', [2.04, y + 0.88, d0 + 0.25], [2.04, y + 1.0, d0 + 0.25], 0.028, TL); G.beam('metal', [2.04, y + 0.99, d0 + 0.25], [1.92, y + 0.97, d0 + 0.25], 0.024, TL); } }
    G.box('paint', 0.22, 0.28, y + 0.14, y + 0.72, 5.15, 5.75, '#f1f0ec'); this.frame(G, 2, 'u+', 0.2, 3.2, 3.9, y + 1.1, y + 1.6);   // landing
  }

  // the front and back doors: painted or glazed leaves on hinges, detailed on both faces
  hang(M) {
    for (const [q, back] of [[this.fd, false], [this.bd, true]]) {
      const w = q.w - 0.1, D = this.flip ? new Flip(w) : new Geo(), c = q.c || '#22382c', dk = shade(c, 0.78), h = q.h - 0.07, gl = q.s === 'glazed' || q.s === 'pvc';
      if (gl) { const y0 = q.s === 'glazed' ? h * 0.48 : h * 0.6, a = q.s === 'glazed' ? 0.12 : w * 0.26; D.box('paint', 0, w, 0.02, y0, -0.022, 0.022, c); D.box('paint', 0, w, h - 0.14, h, -0.022, 0.022, c); for (const x of [0, w - a]) D.box('paint', x, x + a, y0, h - 0.14, -0.022, 0.022, c); D.quad('frost', [a, y0, 0], [w - a, y0, 0], [w - a, h - 0.14, 0], [a, h - 0.14, 0], [0, 0, 1], '#ffffff'); for (const s of [-1, 1]) D.box('paint', 0.13, w - 0.13, 0.2, y0 - 0.12, s > 0 ? 0.022 : -0.029, s > 0 ? 0.029 : -0.022, dk); }
      else { D.box('paint', 0, w, 0.02, h, -0.022, 0.022, c); for (const [y0, y1] of [[0.2, h * 0.42], [h * 0.5, h * 0.92]]) for (const [a, b] of [[0.1, w / 2 - 0.04], [w / 2 + 0.04, w - 0.1]]) for (const s of [-1, 1]) D.box('paint', a, b, y0, y1, s > 0 ? 0.022 : -0.029, s > 0 ? 0.029 : -0.022, dk); }
      for (const s of [-1, 1]) D.box('metal', w - 0.11, w - 0.07, 0.94, 1.14, s > 0 ? 0.022 : -0.055, s > 0 ? 0.055 : -0.022, '#c9a24a'); if (!back) D.box('metal', w / 2 - 0.13, w / 2 + 0.13, 0.9, 0.95, -0.034, -0.022, '#c9a24a');
      const leaf = new THREE.Group(), pivot = this.flip ? this.W - q.x - 0.05 : q.x + 0.05, depth = back ? this.DP - 0.13 : 0.13; leaf.position.set(pivot, 0, -depth); const inner = new THREE.Group(); inner.position.x = this.flip ? -w : 0; for (const m of D.meshes(M)) inner.add(m); leaf.add(inner); this.group.add(leaf);
      const p = this.world(q.x + q.w / 2, back ? this.DP : 0, {}); this.leaves.push({ g: leaf, x: p.x, z: p.z, a: 0, open: false, s: (back ? -1 : 1) * (this.flip ? -1 : 1) });
    }
  }
  // from down the road the rooms are not drawn: the windows show dark glass and curtains instead
  blinds(M) {
    const G = this.flip ? new Flip(this.W) : new Geo(); for (const [list, d, s] of [[this.front, 0.112, 1], [this.back, this.DP - 0.112, -1]]) for (const q of list) if (q.clear) { const f = s > 0; const quad = (a, b, y0, y1, dd, k) => { if (f) G.quad('blind', [a, y0, -dd], [b, y0, -dd], [b, y1, -dd], [a, y1, -dd], [0, 0, 1], k); else G.quad('blind', [b, y0, -dd], [a, y0, -dd], [a, y1, -dd], [b, y1, -dd], [0, 0, -1], k); }; quad(q.x, q.x + q.w, q.y, q.y + q.h, d + s * 0.02, q.x < 1.5 && !f ? '#c9d2d4' : '#23282c'); for (const [a, b] of [[q.x, q.x + 0.18], [q.x + q.w - 0.18, q.x + q.w]]) quad(a, b, q.y, q.y + q.h, d + s * 0.01, '#a59f95'); }
    this.far = new THREE.Group(); for (const m of G.meshes(M)) this.far.add(m); this.far.visible = false; this.group.add(this.far);
  }
  telly(M) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.64), M.glowart), uv = m.geometry.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, (uv.getX(i) * 0.96 + 0.02) / 4, (0.14 + uv.getY(i) * 0.72) / 4);
    const [u, d, y] = this.tvAt; m.position.set(this.flip ? this.W - u : u, y, -d); m.rotation.y = this.flip ? Math.PI / 2 : -Math.PI / 2; m.visible = false; this.screen = m; this.inner.add(m);
  }
  setTv(on) { this.tvOn = on; this.screen.visible = on; }
}

export class Homes {
  constructor(game) { this.game = game; this.list = []; this.wait = []; this.keys = new Set(); this.cur = null; this.lit = null; this.M = null; this.t = 0; }
  take(rec) { if (this.keys.has(rec.key)) return; this.keys.add(rec.key); rec.cx = rec.x + rec.tx * rec.w / 2 + rec.tz * rec.dp / 2; rec.cz = rec.z + rec.tz * rec.w / 2 - rec.tx * rec.dp / 2; this.wait.push(rec); }
  mats() {
    if (this.M) return this.M; const S = this.game.rooms.mats(), T = textures(), art = S.shopart.clone(); art.map = T.art; art.onBeforeCompile = S.shopart.onBeforeCompile;
    return this.M = { ...S, art, frost: new THREE.MeshStandardMaterial({ color: 0xf2f6f7, transparent: true, opacity: 0.86, roughness: 0.6, depthWrite: false, side: THREE.DoubleSide }), blind: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25 }), glowdim: new THREE.MeshBasicMaterial({ map: T.art, vertexColors: true, color: 0xaaaaaa }) };
  }
  start() { this.cur = null; if (this.lit) this.game.env.roomLights = null; this.lit = null; for (const H of this.list) { H.setTv(false); for (const L of H.leaves) { L.a = 0; L.open = false; L.g.rotation.y = 0; } } }
  at(x, y, z) { for (const H of this.list) { const k = H.zone(x, y, z); if (k !== OUT) return [H, k]; } return null; }
  // where someone following the player should head for next when a doorway or the stairs are between them, or null
  route(from, to) {
    const a = this.at(from.x, from.y, from.z), b = this.at(to.x, to.y, to.z); if (!a && !b) return null; const H = (a || b)[0], za = a ? a[1] : OUT, zb = b && b[0] === H ? b[1] : OUT; if (za === zb) return null;
    const [, dt] = H.uv(to.x, to.z), [u, d] = H.uv(from.x, from.z), P = H.portals(), rear = (za === OUT ? d : dt) > H.DP / 2, seen = new Map([[za, null]]), q = [za];   // a short search over the doorways; out the back door if that is the side they are on
    while (q.length) { const z = q.shift(); if (z === zb) break; for (const p of P) { if ((p[0] === OUT || p[1] === OUT) && (p[1] === OUT) !== rear) continue; const o = p[0] === z ? p[1] : p[1] === z ? p[0] : -1; if (o < 0 || seen.has(o)) continue; seen.set(o, [z, p]); q.push(o); } }
    if (!seen.has(zb)) return null; let z = zb, s = seen.get(z); while (s && s[0] !== za) { z = s[0]; s = seen.get(z); } if (!s) return null;
    const p = s[1], rev = p[0] !== za, nu = rev ? p[4] : p[2], nd = rev ? p[5] : p[3], fu = rev ? p[2] : p[4], fd = rev ? p[3] : p[5], ll = Math.hypot(fu - nu, fd - nd) || 1, al = ((u - nu) * (fu - nu) + (d - nd) * (fd - nd)) / ll, off = Math.abs((u - nu) * (fd - nd) - (d - nd) * (fu - nu)) / ll, past = Math.hypot(u - nu, d - nd) < 0.4 || (al > 0 && off < 0.4); return H.world(past ? fu : nu, past ? fd : nd, _o);
  }
  update(dt) {
    const g = this.game, p = g.player, env = g.env, cam = g.camera.position; if (!p) return; const foot = p.state === 'foot' || p.state === 'ko';
    // one house at a time is furnished as the player comes up the road
    if (this.wait.length) for (let i = 0; i < this.wait.length; i++) { const w = this.wait[i]; if (Math.hypot(w.cx - p.pos.x, w.cz - p.pos.z) > 75) continue; this.wait.splice(i, 1); try { this.list.push(new House(this, w)); } catch (e) { console.warn('House could not be built', w.room, e); } break; }
    let cur = null, zone = OUT, best = null, bd = 13;
    for (const H of this.list) {
      const d = Math.hypot(p.pos.x - H.cx, p.pos.z - H.cz), dc = Math.hypot(cam.x - H.cx, cam.z - H.cz), show = Math.min(d, dc) < (H.shown ? 36 : 32); if (show !== H.shown) { H.shown = show; H.inner.visible = show; H.far.visible = !show; } H.group.visible = dc < 320;
      if (d > 40) { if (H.tvOn) H.setTv(false); continue; } H.tea = Math.max(0, H.tea - dt);
      if (foot) { const z = H.zone(p.pos.x, p.pos.y, p.pos.z); if (z !== OUT) { cur = H; zone = z; } } if (d < bd) { bd = d; best = H; } if (H.zone(cam.x, cam.y - 0.1, cam.z) !== OUT) env.indoors = true;
      for (const L of H.leaves) { let want = p.state === 'foot' && p.pos.y < 1.5 && Math.hypot(p.pos.x - L.x, p.pos.z - L.z) < 1.8; for (const f of g.family || []) if (f.active && f.onFoot && f.pos.y < 1.5 && Math.hypot(f.pos.x - L.x, f.pos.z - L.z) < 1.4) want = true;
        if (want !== L.open) { L.open = want; g.audio.playOneShot(want ? 'door_open' : 'door_close', { position: { x: L.x, y: 1, z: L.z }, volume: 0.55, pitch: 0.88 }); } L.a = damp(L.a, L.open ? 1 : 0, L.open ? 7 : 4, dt); L.g.rotation.y = L.a * 1.45 * L.s; }
    }
    if (cur) best = cur; const set = best ? ((zone >= LAND && zone !== DOOR && (zone !== STAIR || p.pos.y > 1.3)) || (!cur && cam.y > 3.5) ? best.up : best.down) : null; if (set !== this.lit) { this.lit = set; env.roomLights = set; env.lampTimer = 0; }
    if (cur && cur !== this.cur) g.ui.toast?.(cur.name, 'info'); this.cur = cur; if (!cur || p.state !== 'foot' || g.inputBlocked || g.dialogue?.blocking || g.hud.prompt) return; cur.quiet = Math.max(0, cur.quiet - dt); if (cur.quiet > 0) return;
    const use = text => { g.hud.prompt = text; if (!g.input.pressed('KeyE')) return false; g.input.justPressed.delete('KeyE'); cur.quiet = 0.4; return true; };
    if (zone === SIT && Math.hypot(p.pos.x - cur.tv.x, p.pos.z - cur.tv.z) < 1.3) { if (use(cur.tvOn ? 'E Telly off' : 'E Telly on')) { cur.setTv(!cur.tvOn); g.audio.playOneShot('ui_select', { volume: 0.4 }); } }
    else if (zone === KIT && Math.hypot(p.pos.x - cur.kettle.x, p.pos.z - cur.kettle.z) < 1.1) { if (use('E Put the kettle on')) { if (cur.tea > 0) g.ui.toast('You have only just had one', 'info'); else { cur.tea = 90; p.health = Math.min(100, p.health + 25); if (p.stamina != null) p.stamina = 100; p.char.play?.('interact', 0.6); g.ui.toast('Tea. That is better.', 'success'); } } }
  }
}
const _o = {};
