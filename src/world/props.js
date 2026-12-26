// Procedural street furniture, Irish road signs and trees for Grand Theft Meath.
// Conventions: metres, Y up, origin at ground level, front faces +Z.
// Every instanced prop is one merged non-indexed BufferGeometry + one material.
import * as THREE from 'three';
import { photoLeafMaterial } from './foliage.js';
import { propAssets, SURFACE, SURFACE_SIZE } from './propassets.js';
import { makeTrees } from './treegen.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

export const propMaterial = propAssets().material;

const PI = Math.PI;
const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const C = {
  galv: 0x9aa1a6, galvDark: 0x6e757a, grey: 0x7d8388, dark: 0x2a2d30, black: 0x151617,
  gold: 0xc9a23a, timber: 0x8a5a30, timberDark: 0x5c3b1f, iron: 0x1c1e20, white: 0xeeeeea,
  red: 0xc22a22, orange: 0xee6a14, green: 0x1f6b3a, glass: 0xa9bfcb, stone: 0x8d8a82,
  stoneDark: 0x6f6c65, concrete: 0xa3a19a, bronze: 0x6b4e2e, card: 0xb08a58, tape: 0x8f7443,
  soil: 0x3d2a1a, leaf: 0x3f6d2a, leafLight: 0x5d8a35, bark: 0x5a4634, lens: 0xfff4d6,
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ geometry helpers */

function rawGeometry(pos, nor, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function paint(geo, color) {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// quad a,b,c,d counter-clockwise seen from the front, flat normal
function quad(pos, nor, a, b, c, d) {
  const n = V().subVectors(c, a).cross(V().subVectors(d, b)).normalize();
  for (const p of [a, b, c, a, c, d]) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); }
}

// Surface of revolution about Y: smooth around, hard edged between profile segments.
// Profile points are [radius, y], ordered bottom to top. `facets` gives flat sides, `flutes` grooves the surface.
function turnedGeo(profile, seg = 10, { facets = false, flutes = 0, depth = 0.1 } = {}) {
  const pos = [], nor = [], uv = [];
  const rMax = Math.max(...profile.map((p) => p[0]));
  if (flutes) seg = flutes * 4;
  const groove = (t) => (flutes ? 1 - depth * Math.pow(Math.max(0, Math.sin(t * flutes)), 0.6) : 1);
  let len = 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    let nr = y1 - y0, ny = r0 - r1;
    const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
    const v0 = len, v1 = (len += l);
    for (let j = 0; j < seg; j++) {
      const t0 = (j / seg) * TAU, t1 = ((j + 1) / seg) * TAU;
      const P = (r, y, t, v) => {
        const tn = facets ? (t0 + t1) / 2 : t, k = groove(t);
        return [r * k * Math.sin(t), y, r * k * Math.cos(t), nr * Math.sin(tn), ny, nr * Math.cos(tn), t * rMax, v];
      };
      const a = P(r0, y0, t0, v0), b = P(r0, y0, t1, v0), c = P(r1, y1, t1, v1), d = P(r1, y1, t0, v1);
      const tris = [];
      if (r0 > 1e-6) tris.push(a, b, c);
      if (r1 > 1e-6) tris.push(a, c, d);
      for (const v of tris) { pos.push(v[0], v[1], v[2]); nor.push(v[3], v[4], v[5]); uv.push(v[6], v[7]); }
    }
  }
  const g = rawGeometry(pos, nor, uv);
  if (flutes) g.computeVertexNormals();
  g.userData.metric = true;
  return g;
}

// Swept tube with per point radius, optional end caps and uvs.
function tubeGeo(points, radii, seg = 8, { caps = true, uv = false } = {}) {
  const pts = points.map((p) => (p.isVector3 ? p : V(...p)));
  const rad = Array.isArray(radii) ? radii : pts.map(() => radii);
  const pos = [], nor = [], uvs = [];
  const tans = pts.map((p, i) => V().subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize());
  let N = Math.abs(tans[0].z) < 0.9 ? V(0, 0, 1) : V(1, 0, 0);
  const rings = pts.map((p, i) => {
    const T = tans[i];
    N = N.clone().addScaledVector(T, -N.dot(T)).normalize();
    const B = V().crossVectors(T, N);
    const ring = [];
    for (let j = 0; j <= seg; j++) {
      const t = (j / seg) * TAU;
      const n = N.clone().multiplyScalar(Math.cos(t)).addScaledVector(B, Math.sin(t));
      ring.push({ p: p.clone().addScaledVector(n, rad[i]), n });
    }
    return ring;
  });
  let len = 0;
  const push = (v, u, w) => { pos.push(v.p.x, v.p.y, v.p.z); nor.push(v.n.x, v.n.y, v.n.z); uvs.push(u, w); };
  for (let i = 0; i < pts.length - 1; i++) {
    const v0 = len, v1 = (len += pts[i].distanceTo(pts[i + 1]));
    for (let j = 0; j < seg; j++) {
      const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
      const round = TAU * Math.max(rad[0], 0.01), u0 = (j / seg) * round, u1 = ((j + 1) / seg) * round;
      push(a, u0, v0); push(b, u1, v0); push(c, u1, v1);
      push(a, u0, v0); push(c, u1, v1); push(d, u0, v1);
    }
  }
  if (caps) {
    for (const end of [0, pts.length - 1]) {
      if (rad[end] < 1e-4) continue;
      const n = tans[end].clone().multiplyScalar(end === 0 ? -1 : 1);
      const centre = { p: pts[end], n };
      for (let j = 0; j < seg; j++) {
        const a = { p: rings[end][j].p, n }, b = { p: rings[end][j + 1].p, n };
        push(centre, 0, 0);
        if (end === 0) { push(b, 1, 0); push(a, 0, 1); } else { push(a, 0, 1); push(b, 1, 0); }
      }
    }
  }
  const geo = rawGeometry(pos, nor, uv ? uvs : null);
  geo.userData.metric = !!uv;
  return geo;
}

const hull = (points) => {
  const g = new ConvexGeometry(points);
  g.deleteAttribute('uv');
  return g;
};

function chamferBoxGeo(w, h, d, c) {
  const x = w / 2, y = h / 2, z = d / 2;
  c = Math.min(c, x * 0.9, y * 0.9, z * 0.9);
  const pts = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    pts.push(V(sx * x, sy * (y - c), sz * (z - c)), V(sx * (x - c), sy * y, sz * (z - c)), V(sx * (x - c), sy * (y - c), sz * z));
  }
  return hull(pts);
}

// outline of a rectangle with rounded corners, counter-clockwise
function roundedRect(w, h, r, n = 4) {
  const pts = [];
  [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sy, q]) => {
    for (let i = 0; i <= n; i++) {
      const a = (q + i / n) * PI / 2;
      pts.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]);
    }
  });
  return pts;
}
// a flat plate of the given outline, centred on z
function plateGeo(outline, thick) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2);
}
// a vertical prism with a rounded rectangular plan, base at y=0
const extrudedRect = (w, d, r, h) => plateGeo(roundedRect(w, d, r), h).rotateX(-PI / 2).translate(0, h / 2, 0);

// surface = which layer of the prop texture array a part uses, with its roughness and metalness
const S = {
  paint: { layer: SURFACE.paint, r: 0.45, m: 0.05 }, iron: { layer: SURFACE.paint, r: 0.42, m: 0.35 },
  gloss: { layer: SURFACE.paint, r: 0.3, m: 0.08 }, galv: { layer: SURFACE.galv, r: 0.48, m: 0.75 },
  wood: { layer: SURFACE.wood, r: 0.62, m: 0 }, granite: { layer: SURFACE.granite, r: 0.55, m: 0 },
  stone: { layer: SURFACE.granite, r: 0.82, m: 0 }, concrete: { layer: SURFACE.concrete, r: 0.9, m: 0 },
  steel: { layer: SURFACE.steel, r: 0.3, m: 0.95 }, brass: { layer: SURFACE.steel, r: 0.34, m: 1 },
  plastic: { layer: SURFACE.plain, r: 0.55, m: 0 }, glass: { layer: SURFACE.plain, r: 0.08, m: 0.3 },
  cloth: { layer: SURFACE.plain, r: 0.95, m: 0 }, bark: { layer: SURFACE.bark, r: 0.95, m: 0 },
};
const SURFACE_OF = new Map([
  [C.galv, S.galv], [C.galvDark, S.galv], [C.iron, S.iron], [C.black, S.iron], [C.dark, S.iron], [C.gold, S.brass],
  [C.timber, S.wood], [C.timberDark, S.wood], [C.stone, S.stone], [C.stoneDark, S.stone], [C.concrete, S.concrete],
  [C.glass, S.glass], [C.card, S.cloth], [C.soil, S.cloth], [C.leaf, S.cloth], [C.leafLight, S.cloth],
  [0x8d949b, S.stone], [0x737a82, S.stone], [0x4b4e53, S.granite], // the Market Square bull
]);

// texture coordinates in surface repeats, projected along the dominant axis of each face
function boxUV(g, size) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = V(), b = V(), c = V();
  g.computeBoundingBox();
  const ext = g.boundingBox.getSize(V());
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = V().subVectors(c, b).cross(V().subVectors(a, b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let u = 'x', v = 'y';
    if (ax >= ay && ax >= az) u = 'z';
    else if (ay >= az) v = 'z';
    if (ext[v] > ext[u]) [u, v] = [v, u]; // grain follows the long side
    [a, b, c].forEach((q, k) => { uv[(i + k) * 2] = q[u] / size; uv[(i + k) * 2 + 1] = q[v] / size; });
  }
  return uv;
}

// Collects coloured parts (plus lettering quads) and merges them.
class Builder {
  constructor() { this.parts = []; this.decals = []; }
  add(geo, color, surface) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const s = surface || SURFACE_OF.get(color) || S.paint;
    const size = SURFACE_SIZE[s.layer], n = g.attributes.position.count;
    let puv;
    if (g.userData.metric && g.attributes.uv) puv = Float32Array.from(g.attributes.uv.array, (v) => v / size);
    else puv = boxUV(g, size);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.setAttribute('uv', new THREE.BufferAttribute(puv.slice(), 2));
    g.setAttribute('puv', new THREE.BufferAttribute(puv, 2));
    const matl = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { matl[i * 3] = s.layer; matl[i * 3 + 1] = s.r; matl[i * 3 + 2] = s.m; }
    g.setAttribute('matl', new THREE.BufferAttribute(matl, 3));
    paint(g, color);
    // splash and grime near the ground
    const pos = g.attributes.position, col = g.attributes.color;
    for (let i = 0; i < n; i++) {
      const k = 0.8 + 0.2 * THREE.MathUtils.smoothstep(pos.getY(i), 0.02, 0.45);
      col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    g.userData = {};
    this.parts.push(g);
    return this;
  }
  // a lettered quad: `name` is a region of the label atlas; faces +Z before rotation
  decal(name, w, h, { x = 0, y = 0, z = 0, rx = 0, ry = 0, curve = 0 } = {}) {
    const r = propAssets().regions[name];
    let g = new THREE.PlaneGeometry(w, h, curve ? 8 : 1, 1);
    if (curve) { // wrap the quad round a cylinder of radius `curve`
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = p.getX(i) / curve; p.setXYZ(i, Math.sin(t) * curve, p.getY(i), Math.cos(t) * curve - curve); }
      g.computeVertexNormals();
    }
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, r.u0 + uv.getX(i) * (r.u1 - r.u0), r.v0 + uv.getY(i) * (r.v1 - r.v0));
    g = g.toNonIndexed();
    const n = g.attributes.position.count;
    g.setAttribute('puv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('matl', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    paint(g, 0xffffff);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    this.decals.push(g);
    return this;
  }
  // chamfered box centred at x,y,z
  box(w, h, d, color, x = 0, y = 0, z = 0, { c = 0.015, rx = 0, ry = 0, rz = 0, s } = {}) {
    // thin parts stay plain boxes: a bevel there is invisible and costs 32 triangles
    const g = c > 0 && Math.min(w, h, d) > 0.03 ? chamferBoxGeo(w, h, d, c) : new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.deleteAttribute('uv');
    const spec = s || SURFACE_OF.get(color) || S.paint;
    g.setAttribute('uv', new THREE.BufferAttribute(boxUV(g, 1), 2));
    g.userData.metric = true;
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return this.add(g, color, spec);
  }
  turned(profile, color, x = 0, y = 0, z = 0, seg = 10, s, opts) {
    return this.add(turnedGeo(profile, seg, opts).translate(x, y, z), color, s);
  }
  tube(points, radii, color, seg = 8, opts = {}) { return this.add(tubeGeo(points, radii, seg, { ...opts, uv: true }), color, opts.s); }
  rod(a, b, r, color, seg = 6, caps = true, s) { return this.add(tubeGeo([a, b], r, seg, { caps, uv: true }), color, s); }
  // smooth curve through control points
  curve(points, r0, r1, color, seg = 6, steps = 14, s) {
    const pts = new THREE.CatmullRomCurve3(points.map((p) => V(...p))).getPoints(steps);
    return this.add(tubeGeo(pts, pts.map((_, i) => r0 + (r1 - r0) * (i / steps)), seg, { uv: true }), color, s);
  }
  ball(r, color, x, y, z, detail = 0, sy = 1, s) {
    const g = new THREE.IcosahedronGeometry(r, detail);
    g.scale(1, sy, 1).translate(x, y, z);
    return this.add(g, color, s);
  }
  hull(points, color, s) { return this.add(hull(points.map((p) => V(...p))), color, s); }
  build() {
    let g = mergeGeometries(this.parts, false);
    if (this.decals.length) g = mergeGeometries([g, mergeGeometries(this.decals, false)], true);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
const prop = (b) => {
  const geometry = b.build();
  return { geometry, material: b.decals.length ? [propMaterial, propAssets().decal] : propMaterial };
};

/* ------------------------------------------------------------------ street furniture */

// ---- lamp posts ---------------------------------------------------------------------------------------------------

// Town-centre heritage column: octagonal plinth, fluted base, swan-neck arm with scroll and hanging teardrop lantern.
function makeLampHeritage() {
  const b = new Builder();
  const K = 0x131516, G = C.gold;
  b.turned([[0.235, 0], [0.235, 0.09], [0.195, 0.12], [0.185, 0.46], [0.215, 0.49], [0.215, 0.53], [0.15, 0.57], [0.125, 0.66]], K, 0, 0, 0, 8, S.iron, { facets: true });
  b.turned([[0.112, 0.66], [0.1, 1.62]], K, 0, 0, 0, 12, S.iron, { flutes: 10, depth: 0.14 });
  b.turned([[0.1, 1.62], [0.13, 1.65], [0.13, 1.7], [0.095, 1.73], [0.108, 1.77], [0.082, 1.83], [0.056, 4.55], [0.08, 4.58], [0.08, 4.63], [0.05, 4.66], [0.045, 4.82]], K, 0, 0, 0, 12, S.iron);
  b.turned([[0.084, 1.785], [0.09, 1.81], [0.083, 1.835]], G, 0, 0, 0, 12, S.brass);
  b.turned([[0.07, 3.55], [0.078, 3.58], [0.068, 3.61]], K, 0, 0, 0, 10, S.iron);
  b.rod([-0.34, 4.2, 0], [0.34, 4.2, 0], 0.014, K, 6, true, S.iron); // ladder rest
  for (const x of [-0.355, 0.355]) b.ball(0.028, G, x, 4.2, 0, 0, 1, S.brass);
  // swan neck
  b.curve([[0, 4.75, 0], [0, 5.25, -0.02], [0, 5.56, 0.16], [0, 5.66, 0.46], [0, 5.56, 0.72], [0, 5.36, 0.8]], 0.034, 0.022, K, 7, 18, S.iron);
  const scroll = [];
  for (let i = 0; i <= 20; i++) { // spiral filling the crook under the arm
    const t = i / 20, a = -PI * 0.5 + t * PI * 2.6, r = 0.21 * (1 - t * 0.72);
    scroll.push([0, 5.27 + Math.sin(a) * r, 0.27 + Math.cos(a) * r]);
  }
  b.curve([[0, 4.82, 0.01], [0, 4.95, 0.14], ...scroll], 0.016, 0.009, K, 5, 40, S.iron);
  b.turned([[0.045, 4.82], [0.022, 5.0], [0.038, 5.05], [0, 5.16]], K, 0, 0, -0.005, 8, S.iron);
  // lantern cap
  const z = 0.8;
  b.turned([[0.018, 5.37], [0.045, 5.33], [0.032, 5.29], [0.075, 5.24], [0.17, 5.19], [0.232, 5.11], [0.248, 5.07], [0.225, 5.055], [0.198, 5.05], [0, 5.05]].reverse(), K, 0, 0, z, 16, S.iron);
  b.turned([[0.2, 5.02], [0.214, 5.035], [0.2, 5.055]], G, 0, 0, z, 16, S.brass);
  for (let i = 0; i < 4; i++) { // cage ribs
    const a = (i / 4) * TAU + PI / 4, sx = Math.sin(a), cz = Math.cos(a);
    b.curve([[sx * 0.2, 5.04, z + cz * 0.2], [sx * 0.197, 4.92, z + cz * 0.197], [sx * 0.155, 4.77, z + cz * 0.155], [sx * 0.06, 4.66, z + cz * 0.06]], 0.008, 0.008, K, 4, 6, S.iron);
  }
  b.turned([[0, 4.54], [0.022, 4.58], [0.012, 4.61], [0.062, 4.65], [0.062, 4.675], [0, 4.69]], K, 0, 0, z, 10, S.iron);
  // two hanging flower baskets
  const rng = mulberry32(404);
  const blooms = [0xc8202c, 0xd9427e, 0x7a3da8, 0xf0efe8, 0xe8862a];
  for (const s of [-1, 1]) {
    const x = s * 0.42;
    b.curve([[0, 3.3, 0], [s * 0.22, 3.42, 0], [x, 3.36, 0], [s * 0.47, 3.27, 0]], 0.014, 0.011, K, 5, 8, S.iron);
    b.rod([0, 3.02, 0], [s * 0.3, 3.38, 0], 0.009, K, 4, false, S.iron);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      b.rod([x, 3.34, 0], [x + Math.sin(a) * 0.17, 2.96, Math.cos(a) * 0.17], 0.004, K, 3, false, S.galv);
    }
    b.turned([[0, 2.76], [0.09, 2.78], [0.155, 2.86], [0.185, 2.96], [0.195, 2.98], [0.17, 2.97]], 0x4a3220, x, 0, 0, 10, S.cloth);
    for (let i = 0; i < 70; i++) {
      const a = rng() * TAU, r = 0.05 + Math.sqrt(rng()) * 0.19, hang = r > 0.17 && rng() < 0.7;
      const y = hang ? 2.96 - rng() * 0.22 : 2.99 + (0.24 - r) * 0.55 * rng();
      const flower = i % 3 === 0;
      const g = new THREE.TetrahedronGeometry(flower ? 0.038 : 0.062);
      g.rotateX(rng() * TAU).rotateY(rng() * TAU).translate(x + Math.sin(a) * r, y, Math.cos(a) * r);
      b.add(g, flower ? blooms[Math.floor(rng() * blooms.length)] : [0x3c6128, 0x4d7530, 0x33551f][i % 3], S.cloth);
    }
  }
  const lens = new Builder();
  lens.turned([[0, 4.67], [0.07, 4.69], [0.142, 4.77], [0.186, 4.9], [0.19, 4.99], [0.178, 5.05]], C.lens, 0, 0, z, 16);
  return { lampHeritage: { ...prop(b), lightPos: [0, 4.86, z] }, lampHeritageHead: prop(lens) };
}

// Plain galvanised columns with flat LED lanterns: main roads (8 m) and estates (5.5 m).
function ledColumn(h, reach, scale) {
  const b = new Builder();
  const r = 0.11 * scale;
  b.turned([[r * 1.85, 0], [r * 1.85, 0.025], [r * 1.05, 0.03], [r * 1.05, 0.06], [r, 0.07], [r * 0.93, 1.25], [r * 0.82, 1.32], [r * 0.5, h - 0.06], [r * 0.56, h - 0.05], [r * 0.56, h + 0.02], [r * 0.3, h + 0.04]], C.galv, 0, 0, 0, 14);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    b.turned([[0.02, 0.025], [0.02, 0.05], [0.009, 0.05], [0.009, 0.075], [0, 0.076]], C.galvDark, Math.sin(a) * r * 1.5, 0, Math.cos(a) * r * 1.5, 6, S.galv);
  }
  b.box(r * 1.05, 0.42, 0.012, 0x8b9296, 0, 0.78, r * 0.94, { c: 0.004, s: S.galv });
  for (const y of [0.62, 0.94]) b.turned([[0.009, 0], [0.009, 0.008], [0, 0.01]].map(([rr, yy]) => [rr, yy]), C.dark, 0, y, r * 0.99, 6);
  b.curve([[0, h - 0.03, 0], [0, h + 0.09, 0.06], [0, h + 0.14, reach * 0.55], [0, h + 0.14, reach]], r * 0.4, r * 0.3, C.galv, 10, 12, S.galv);
  // lantern: rounded aluminium shell, flat underside
  const y = h + 0.14, L = 0.72 * scale, W = 0.34 * scale;
  const slice = (z, w, lo, hi) => [[-w / 2, y - lo, z], [w / 2, y - lo, z], [-w * 0.52, y - lo * 0.3, z], [w * 0.52, y - lo * 0.3, z], [-w * 0.34, y + hi, z], [w * 0.34, y + hi, z]];
  const z0 = reach - 0.04;
  b.hull([...slice(z0, W * 0.3, 0.045, 0.045), ...slice(z0 + L * 0.2, W * 0.66, 0.06, 0.07)], 0x84898e, S.galv);
  b.hull([...slice(z0 + L * 0.2, W * 0.66, 0.06, 0.07), ...slice(z0 + L * 0.55, W, 0.055, 0.075)], 0x84898e, S.galv);
  b.hull([...slice(z0 + L * 0.55, W, 0.055, 0.075), ...slice(z0 + L * 0.86, W * 0.86, 0.045, 0.055), ...slice(z0 + L, W * 0.45, 0.025, 0.025)], 0x84898e, S.galv);
  b.turned([[0.035, y + 0.06], [0.035, y + 0.1], [0.022, y + 0.135], [0, y + 0.14]], C.dark, 0, 0, z0 + L * 0.42, 8, S.plastic);
  const lens = new Builder();
  const zc = z0 + L * 0.64;
  lens.box(W * 0.62, 0.014, L * 0.46, C.lens, 0, y - 0.066, zc, { c: 0 });
  return { body: b, lens, lightPos: [0, y - 0.08, zc] };
}
function makeLamp() {
  const { body, lens, lightPos } = ledColumn(8, 0.62, 1);
  return { lamp: { ...prop(body), lightPos }, lampHead: prop(lens) };
}
function makeLampSmall() {
  const { body, lens, lightPos } = ledColumn(5.4, 0.32, 0.74);
  return { lampSmall: { ...prop(body), lightPos }, lampSmallHead: prop(lens) };
}

// ---- traffic lights -----------------------------------------------------------------------------------------------

function makeTrafficLight() {
  const b = new Builder();
  const pole = 0x8c9297, head = 0x121314;
  b.turned([[0.13, 0], [0.13, 0.03], [0.082, 0.05], [0.082, 0.42], [0.063, 0.45], [0.062, 3.62], [0.072, 3.63], [0.072, 3.67], [0.02, 3.69], [0, 3.69]], pole, 0, 0, 0, 14, S.galv);
  const y = 3.02;
  // backing board with a white border and rounded corners
  b.add(plateGeo(roundedRect(0.56, 1.24, 0.09), 0.014).translate(0, y, 0.078), C.white, S.gloss);
  b.add(plateGeo(roundedRect(0.5, 1.18, 0.07), 0.01).translate(0, y, 0.092), head, S.paint);
  for (const k of [-0.3, 0, 0.3]) b.box(0.3, 0.292, 0.17, head, 0, y + k, 0.183, { c: 0.04, s: S.gloss });
  b.box(0.22, 0.07, 0.13, head, 0, y + 0.49, 0.18, { c: 0.025, s: S.gloss });
  for (const by of [2.6, 3.2]) {
    b.box(0.13, 0.05, 0.08, C.dark, 0, by, 0.055);
    b.turned([[0.07, -0.025], [0.07, 0.025]], C.galvDark, 0, by, 0, 12, S.galv);
  }
  const front = 0.27, r = 0.1;
  const ys = [y + 0.3, y, y - 0.3];
  for (const cy of ys) {
    // socket ring round the lens
    const ringGeo = turnedGeo([[r + 0.02, -0.006], [r + 0.016, 0.006], [r + 0.002, 0.004], [r + 0.001, -0.006]], 18);
    ringGeo.rotateX(PI / 2).translate(0, cy, front - 0.001);
    b.add(ringGeo, head, S.gloss);
    // hood: a tapering cowl over the top of the lens, both faces
    const pos = [], nor = [], R = r + 0.028, n = 12;
    for (let i = 0; i < n; i++) {
      const a0 = -0.12 * PI + (i / n) * 1.24 * PI, a1 = -0.12 * PI + ((i + 1) / n) * 1.24 * PI;
      const d0 = 0.03 + 0.17 * Math.max(0, Math.sin(a0)) ** 1.5, d1 = 0.03 + 0.17 * Math.max(0, Math.sin(a1)) ** 1.5;
      const at = (rr, a, z) => V(Math.cos(a) * rr, cy + Math.sin(a) * rr, front - 0.004 + z);
      quad(pos, nor, at(R, a0, 0), at(R, a1, 0), at(R, a1, d1), at(R, a0, d0));
      quad(pos, nor, at(R - 0.007, a0, d0), at(R - 0.007, a1, d1), at(R - 0.007, a1, 0), at(R - 0.007, a0, 0));
      quad(pos, nor, at(R - 0.007, a0, d0), at(R, a0, d0), at(R, a1, d1), at(R - 0.007, a1, d1));
    }
    b.add(rawGeometry(pos, nor), head, S.paint);
  }
  // pedestrian head
  b.box(0.2, 0.42, 0.13, head, -0.21, 2.2, 0.03, { c: 0.035, s: S.gloss });
  for (const [dy, col] of [[0.09, 0x4a1210], [-0.09, 0x0f3a22]]) b.add(turnedGeo([[0.062, 0], [0.05, 0.014], [0, 0.018]], 14).rotateX(PI / 2).translate(-0.21, 2.2 + dy, 0.093), col, S.glass);
  b.box(0.13, 0.05, 0.06, C.dark, -0.08, 2.2, 0.01);
  // push button box
  b.box(0.13, 0.2, 0.085, 0xe0ae14, 0, 1.14, 0.098, { c: 0.02, s: S.gloss });
  b.box(0.095, 0.052, 0.012, head, 0, 1.19, 0.143, { c: 0.004 });
  b.add(turnedGeo([[0.028, 0], [0.028, 0.008], [0.019, 0.02], [0, 0.024]], 12).rotateX(PI / 2).translate(0, 1.1, 0.14), C.galv, S.steel);
  return {
    ...prop(b),
    lenses: { red: [0, ys[0], front + 0.006], amber: [0, ys[1], front + 0.006], green: [0, ys[2], front + 0.006], radius: r },
  };
}

// ---- kerbside furniture -------------------------------------------------------------------------------------------

function makeBollard() {
  const b = new Builder();
  const K = 0x131516;
  b.turned([[0.135, 0], [0.135, 0.045], [0.115, 0.065], [0.108, 0.13], [0.088, 0.15]], K, 0, 0, 0, 8, S.iron, { facets: true });
  b.turned([[0.084, 0.15], [0.07, 0.68]], K, 0, 0, 0, 12, S.iron, { flutes: 9, depth: 0.1 });
  b.turned([[0.07, 0.68], [0.09, 0.7], [0.094, 0.72], [0.09, 0.74], [0.066, 0.76], [0.064, 0.82]], K, 0, 0, 0, 18, S.iron);
  b.turned([[0.067, 0.82], [0.067, 0.875]], C.gold, 0, 0, 0, 18, S.brass);
  b.turned([[0.064, 0.875], [0.086, 0.89], [0.09, 0.91], [0.08, 0.925], [0.042, 0.938], [0.05, 0.955], [0.066, 0.98], [0.062, 1.008], [0.042, 1.03], [0, 1.04]], K, 0, 0, 0, 18, S.iron);
  return prop(b);
}

// Cast-iron end frames with hardwood slats.
function makeBench() {
  const b = new Builder();
  const K = 0x151718;
  for (const x of [-0.86, 0.86]) {
    b.curve([[x, 0.02, 0.27], [x, 0.14, 0.2], [x, 0.3, 0.17], [x, 0.42, 0.23]], 0.03, 0.026, K, 6, 8, S.iron); // front leg
    b.curve([[x, 0.02, -0.34], [x, 0.22, -0.23], [x, 0.43, -0.2], [x, 0.66, -0.262], [x, 0.93, -0.35]], 0.032, 0.022, K, 6, 12, S.iron); // back leg and upright
    b.curve([[x, 0.41, 0.25], [x, 0.415, 0.02], [x, 0.4, -0.2]], 0.024, 0.024, K, 6, 6, S.iron); // seat bearer
    b.curve([[x, 0.42, 0.21], [x, 0.56, 0.27], [x, 0.66, 0.2], [x, 0.665, 0.02], [x, 0.63, -0.25]], 0.026, 0.022, K, 5, 10, S.iron); // armrest
    const curl = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, a = PI * 0.5 - t * PI * 2.1, r = 0.075 * (1 - t * 0.6); curl.push([x, 0.55 + Math.sin(a) * r, 0.1 + Math.cos(a) * r]); }
    b.curve(curl, 0.012, 0.007, K, 3, 10, S.iron);
    for (const z of [0.27, -0.34]) b.box(0.085, 0.022, 0.1, K, x, 0.011, z, { c: 0.006, s: S.iron });
    b.ball(0.03, K, x, 0.945, -0.357, 0, 1, S.iron);
  }
  b.rod([-0.86, 0.19, -0.215], [0.86, 0.19, -0.215], 0.012, K, 6, false, S.iron);
  const oak = [0xf2e2cc, 0xe6d2bb, 0xffefd8, 0xead8c2];
  [[0.452, 0.215], [0.462, 0.118], [0.462, 0.02], [0.458, -0.078], [0.448, -0.165]].forEach(([y, z], i) => b.box(1.82, 0.032, 0.082, oak[i % 4], 0, y, z, { c: 0.01, s: S.wood }));
  [[0.58, -0.216], [0.7, -0.248], [0.82, -0.29], [0.915, -0.322]].forEach(([y, z], i) => b.box(1.82, i === 3 ? 0.075 : 0.095, 0.03, oak[(i + 1) % 4], 0, y, z, { c: 0.01, rx: -0.28, s: S.wood }));
  for (const x of [-0.83, 0.83]) {
    for (const [y, z] of [[0.47, 0.215], [0.48, 0.02], [0.466, -0.165]]) b.turned([[0.011, 0], [0.008, 0.007], [0, 0.008]], C.galv, x, y, z, 6, S.steel);
  }
  // memorial-style brass plate
  b.box(0.16, 0.04, 0.006, 0xc7a55a, 0, 0.828, -0.262, { c: 0, rx: -0.28, s: S.brass });
  return prop(b);
}

// Black slatted litter bin with gold bands and a hooded top.
function makeBin() {
  const b = new Builder();
  const K = 0x141617;
  b.turned([[0.23, 0], [0.245, 0.02], [0.245, 0.09], [0.215, 0.11]], K, 0, 0, 0, 20, S.iron);
  b.turned([[0.212, 0.11], [0.232, 0.84]], 0x0b0c0d, 0, 0, 0, 20);
  for (let i = 0; i < 26; i++) {
    const t = (i / 26) * TAU, s = Math.sin(t), c = Math.cos(t);
    b.add(tubeGeo([[s * 0.229, 0.1, c * 0.229], [s * 0.25, 0.84, c * 0.25]], 0.017, 4, { caps: false, uv: true }), K, S.iron);
  }
  b.turned([[0.262, 0.14], [0.268, 0.16], [0.262, 0.18]], K, 0, 0, 0, 26, S.iron);
  b.turned([[0.265, 0.8], [0.274, 0.815], [0.274, 0.865], [0.265, 0.88]], C.gold, 0, 0, 0, 26, S.brass);
  b.turned([[0.265, 0.88], [0.282, 0.9], [0.282, 0.925], [0.215, 0.93], [0.2, 0.87]], K, 0, 0, 0, 26, S.iron);
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * TAU + PI / 4;
    b.rod([Math.sin(t) * 0.24, 0.92, Math.cos(t) * 0.24], [Math.sin(t) * 0.24, 1.09, Math.cos(t) * 0.24], 0.024, K, 8, false, S.iron);
  }
  b.turned([[0.262, 1.07], [0.29, 1.09], [0.292, 1.11], [0.262, 1.125], [0.23, 1.17], [0.14, 1.22], [0.05, 1.24], [0.035, 1.26], [0.045, 1.285], [0, 1.31]], K, 0, 0, 0, 26, S.iron);
  b.turned([[0.29, 1.07], [0, 1.085]].reverse(), 0x0d0e0f, 0, 0, 0, 20);
  return prop(b);
}

// The big twin litter / recycling units in the town centre.
function makeBinDual() {
  const b = new Builder();
  const K = 0x131516;
  const W = 1.16, D = 0.56;
  b.box(W - 0.08, 0.08, D - 0.08, 0x0b0c0d, 0, 0.04, 0, { c: 0.012 });
  b.add(extrudedRect(W, D, 0.08, 0.95).translate(0, 0.08, 0), K, S.iron);
  b.add(extrudedRect(W + 0.03, D + 0.03, 0.09, 0.035).translate(0, 1.03, 0), C.gold, S.brass);
  b.add(extrudedRect(W + 0.03, D + 0.03, 0.09, 0.03).translate(0, 0.14, 0), C.gold, S.brass);
  for (const x of [-0.53, 0, 0.53]) b.box(0.07, 0.24, D - 0.06, K, x, 1.18, 0, { c: 0.02, s: S.iron });
  b.add(extrudedRect(W + 0.06, D + 0.06, 0.1, 0.05).translate(0, 1.3, 0), K, S.iron);
  b.hull([[-0.6, 1.35, -0.3], [0.6, 1.35, -0.3], [-0.6, 1.35, 0.3], [0.6, 1.35, 0.3], [-0.45, 1.44, -0.17], [0.45, 1.44, -0.17], [-0.45, 1.44, 0.17], [0.45, 1.44, 0.17]], K, S.iron);
  for (const x of [-0.265, 0.265]) b.box(0.44, 0.2, D - 0.2, 0x050505, x, 1.14, 0, { c: 0, s: S.cloth });
  for (const s of [1, -1]) {
    for (const [x, name] of [[-0.27 * s, 'binGeneral'], [0.27 * s, 'binRecycle']]) {
      b.box(0.47, 0.7, 0.012, 0x17191a, x, 0.6, s * (D / 2 + 0.001), { c: 0.004, s: S.iron });
      b.decal(name, 0.4, 0.3, { x, y: 0.74, z: s * (D / 2 + 0.009), ry: s > 0 ? 0 : PI });
    }
  }
  return prop(b);
}

function makeWheelieBin() {
  const b = new Builder();
  const green = 0x215a34, P = S.plastic;
  const body = [];
  for (const [y, w, zb, zf] of [[0.09, 0.46, -0.24, 0.24], [0.96, 0.57, -0.34, 0.33]]) {
    for (const sx of [-1, 1]) body.push([sx * (w / 2 - 0.035), y, zb], [sx * w / 2, y, zb + 0.035], [sx * w / 2, y, zf - 0.035], [sx * (w / 2 - 0.035), y, zf]);
  }
  b.hull(body, green, P);
  b.box(0.61, 0.045, 0.71, green, 0, 0.98, 0, { c: 0.015, s: P });
  b.box(0.54, 0.035, 0.6, green, 0, 1.015, 0.01, { c: 0.016, s: P });
  b.box(0.34, 0.015, 0.025, green, 0, 1.0, 0.37, { c: 0.005, s: P });
  for (const x of [-0.23, 0.23]) b.box(0.05, 0.06, 0.09, green, x, 0.96, -0.39, { s: P });
  b.rod([-0.28, 0.98, -0.43], [0.28, 0.98, -0.43], 0.018, C.dark, 8, true, P);
  for (const x of [-0.14, 0.14]) b.box(0.035, 0.68, 0.025, green, x, 0.52, 0.29, { c: 0.008, rx: 0.1, s: P });
  b.box(0.36, 0.05, 0.035, green, 0, 0.87, 0.325, { s: P });
  b.rod([-0.29, 0.1, -0.27], [0.29, 0.1, -0.27], 0.015, C.galv, 6, false, S.galv);
  for (const x of [-0.27, 0.27]) {
    b.add(turnedGeo([[0, -0.035], [0.07, -0.035], [0.092, -0.028], [0.1, -0.012], [0.1, 0.012], [0.092, 0.028], [0.07, 0.035], [0, 0.035]], 16).rotateZ(PI / 2).translate(x, 0.1, -0.27), 0x101010, S.cloth);
  }
  return prop(b);
}

// Irish green pillar box.
function makePostbox() {
  const b = new Builder();
  const g = 0x0f6b3c, P = S.gloss;
  b.turned([[0.275, 0], [0.275, 0.2], [0.265, 0.22]], 0x101213, 0, 0, 0, 24, S.iron);
  b.turned([[0.262, 0.22], [0.262, 0.25], [0.236, 0.28], [0.236, 1.29], [0.25, 1.3], [0.262, 1.32], [0.262, 1.35], [0.245, 1.37], [0.245, 1.41], [0.292, 1.43], [0.296, 1.47], [0.282, 1.49], [0.25, 1.52], [0.205, 1.58], [0.13, 1.63], [0.045, 1.655], [0.032, 1.675], [0.048, 1.695], [0.04, 1.715], [0, 1.725]], g, 0, 0, 0, 28, P);
  // posting slot under a little hood
  b.box(0.21, 0.028, 0.02, 0x060606, 0, 1.17, 0.232, { c: 0 });
  b.box(0.26, 0.028, 0.06, g, 0, 1.205, 0.232, { c: 0.01, s: P });
  b.box(0.25, 0.012, 0.03, g, 0, 1.148, 0.232, { c: 0.004, s: P });
  b.decal('postLetter', 0.22, 0.083, { y: 1.262, z: 0.24, curve: 0.239 });
  // door with plate and lock
  b.box(0.29, 0.66, 0.03, 0x0d5f35, 0, 0.66, 0.222, { c: 0.012, s: P });
  b.box(0.18, 0.15, 0.01, 0x101213, 0, 0.86, 0.239, { c: 0.003, s: S.iron });
  b.decal('postPlate', 0.163, 0.125, { y: 0.86, z: 0.246 });
  b.ball(0.016, C.gold, 0.095, 0.6, 0.24, 0, 1, S.brass);
  return prop(b);
}

// Bus stop: pole, yellow flag and a timetable case.
function makeBusStop() {
  const b = new Builder();
  b.turned([[0.11, 0], [0.11, 0.025], [0.045, 0.04], [0.04, 2.84], [0.047, 2.85], [0.047, 2.89], [0, 2.9]], C.galv, 0, 0, 0, 12);
  b.add(plateGeo(roundedRect(0.4, 0.467, 0.03), 0.016).translate(0.247, 2.53, 0), 0xf4c400, S.gloss);
  for (const y of [2.4, 2.66]) b.box(0.1, 0.035, 0.06, C.galvDark, 0.02, y, 0, { s: S.galv });
  b.decal('busFlag', 0.385, 0.45, { x: 0.247, y: 2.53, z: 0.0095 });
  b.decal('busFlag', 0.385, 0.45, { x: 0.247, y: 2.53, z: -0.0095, ry: PI });
  b.box(0.3, 0.42, 0.045, 0x2b3034, 0, 1.45, 0.058, { c: 0.012, s: S.galv });
  b.decal('timetable', 0.265, 0.37, { y: 1.45, z: 0.0815 });
  for (const y of [1.3, 1.6]) b.turned([[0.048, -0.02], [0.048, 0.02]], C.galvDark, 0, y, 0, 12, S.galv);
  return prop(b);
}

function makeBusShelter() {
  const b = new Builder();
  const frame = 0x2f3a40, F = S.gloss;
  for (const x of [-1.55, 0, 1.55]) b.box(0.07, 2.35, 0.07, frame, x, 1.175, -0.65, { c: 0.012, s: F });
  for (const x of [-1.55, 1.55]) {
    b.box(0.07, 2.35, 0.07, frame, x, 1.175, 0.55, { c: 0.012, s: F });
    b.box(0.018, 1.85, 1.05, C.glass, x, 1.22, -0.05, { c: 0 });
    for (const y of [0.27, 2.17]) b.box(0.05, 0.05, 1.2, frame, x, y, -0.05, { s: F });
  }
  for (const x of [-0.775, 0.775]) b.box(1.47, 1.85, 0.018, C.glass, x, 1.22, -0.65, { c: 0 });
  for (const y of [0.27, 2.17]) b.box(3.1, 0.05, 0.05, frame, 0, y, -0.65, { s: F });
  for (const x of [-0.775, 0.775]) b.box(1.47, 0.05, 0.006, C.white, x, 1.35, -0.637, { c: 0 });
  const roof = [[-0.82, 2.34], [-0.45, 2.45], [0, 2.49], [0.45, 2.45], [0.78, 2.36]];
  for (let i = 0; i < roof.length - 1; i++) {
    const [z0, y0] = roof[i], [z1, y1] = roof[i + 1];
    b.hull([-1.68, 1.68].flatMap((x) => [[x, y0, z0], [x, y0 + 0.05, z0], [x, y1, z1], [x, y1 + 0.05, z1]]), 0x55636b, S.galv);
  }
  for (const z of [-0.65, 0.55]) b.box(3.17, 0.08, 0.08, frame, 0, 2.34, z, { s: F });
  for (const z of [-0.48, -0.36, -0.24]) b.box(2.4, 0.035, 0.1, 0xe6d2bb, 0, 0.5, z, { c: 0.01, s: S.wood });
  for (const x of [-1.0, 0, 1.0]) {
    b.box(0.05, 0.04, 0.4, frame, x, 0.465, -0.38, { s: F });
    b.rod([x, 0, -0.55], [x, 0.46, -0.45], 0.022, frame, 8, false, F);
  }
  b.box(0.5, 0.75, 0.04, C.dark, 1.05, 1.5, -0.62);
  b.decal('timetable', 0.45, 0.66, { x: 1.05, y: 1.5, z: -0.597 });
  return prop(b);
}

function makeBikeRack() {
  const b = new Builder();
  for (const x of [-0.8, 0, 0.8]) {
    b.curve([[x, 0, -0.35], [x, 0.4, -0.35], [x, 0.68, -0.34], [x, 0.77, -0.24], [x, 0.785, 0], [x, 0.77, 0.24], [x, 0.68, 0.34], [x, 0.4, 0.35], [x, 0, 0.35]], 0.025, 0.025, 0xc4c8ca, 7, 24, S.steel);
    for (const z of [-0.35, 0.35]) b.turned([[0.065, 0], [0.065, 0.01], [0.03, 0.022], [0.026, 0.035]], 0xaeb3b6, x, 0, z, 10, S.steel);
  }
  return prop(b);
}

// Timber trough with shrubs and bedding flowers.
function makePlanter() {
  const b = new Builder();
  const rng = mulberry32(77);
  for (let i = 0; i < 4; i++) {
    const y = 0.1 + i * 0.125, col = i % 2 ? 0xe6d2bb : 0xd2bda6;
    for (const s of [-1, 1]) {
      b.box(0.82, 0.118, 0.045, col, 0, y, s * 0.405, { c: 0.01, s: S.wood });
      b.box(0.045, 0.118, 0.76, col, s * 0.405, y, 0, { c: 0.01, s: S.wood });
    }
  }
  for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) b.box(0.08, 0.6, 0.08, 0xa08a76, x, 0.3, z, { s: S.wood });
  for (const s of [-1, 1]) {
    b.box(0.94, 0.04, 0.09, 0xa08a76, 0, 0.575, s * 0.42, { s: S.wood });
    b.box(0.09, 0.04, 0.76, 0xa08a76, s * 0.42, 0.575, 0, { s: S.wood });
  }
  b.box(0.76, 0.05, 0.76, C.soil, 0, 0.52, 0, { c: 0 });
  const flowers = [0xd8323c, 0xf0c419, 0xe77fb3, 0xf4f1e8, 0x8a55c8];
  for (let i = 0; i < 130; i++) {
    const x = (rng() - 0.5) * 0.74, z = (rng() - 0.5) * 0.74, top = 0.84 - (x * x + z * z) * 0.6;
    const flower = i % 6 === 0;
    const g = new THREE.TetrahedronGeometry(flower ? 0.036 : 0.07).rotateX(rng() * TAU).rotateY(rng() * TAU);
    g.translate(x, flower ? top + rng() * 0.04 : 0.55 + rng() * (top - 0.55), z);
    b.add(g, flower ? flowers[Math.floor(rng() * flowers.length)] : [0x3c6128, 0x557d33, 0x33551f][i % 3], S.cloth);
  }
  return prop(b);
}

// Black cast finger post with three bilingual fingers.
function makeFingerPost() {
  const b = new Builder();
  const K = 0x131516;
  b.turned([[0.13, 0], [0.13, 0.05], [0.09, 0.08], [0.08, 0.5], [0.095, 0.52], [0.06, 0.58]], K, 0, 0, 0, 12, S.iron);
  b.turned([[0.055, 0.58], [0.048, 2.95]], K, 0, 0, 0, 12, S.iron, { flutes: 8, depth: 0.12 });
  b.turned([[0.048, 2.95], [0.07, 2.97], [0.07, 3.0], [0.035, 3.03], [0.06, 3.08], [0.055, 3.13], [0, 3.17]], C.gold, 0, 0, 0, 14, S.brass);
  [[2.78, 0, 'finger0'], [2.58, 2.2, 'finger1'], [2.38, -1.7, 'finger2']].forEach(([y, a, name]) => {
    const c = Math.cos(a), s = Math.sin(a), mid = 0.53;
    b.box(0.9, 0.16, 0.022, K, c * mid, y, -s * mid, { c: 0.005, ry: a, s: S.iron });
    b.turned([[0.07, -0.085], [0.07, 0.085]], K, 0, y, 0, 12, S.iron);
    b.decal(name, 0.87, 0.145, { x: c * mid + s * 0.0125, y, z: -s * mid + c * 0.0125, ry: a });
    b.decal(name, 0.87, 0.145, { x: c * mid - s * 0.0125, y, z: -s * mid - c * 0.0125, ry: a + PI });
  });
  return prop(b);
}


function makeStatue() {
  const b = new Builder();
  b.box(1.5, 0.18, 1.5, C.stoneDark, 0, 0.09, 0, { c: 0.03 });
  b.box(1.2, 0.16, 1.2, C.stone, 0, 0.26, 0, { c: 0.03 });
  b.box(0.86, 0.95, 0.86, C.stone, 0, 0.815, 0, { c: 0.05 });
  b.box(1.02, 0.12, 1.02, C.stoneDark, 0, 1.35, 0, { c: 0.04 });
  b.box(0.4, 0.28, 0.02, C.bronze, 0, 0.9, 0.44, { c: 0.008 });
  // abstract figure: flowing tapered forms
  b.tube([[-0.18, 1.41, 0.05], [-0.14, 1.9, 0.02], [-0.02, 2.3, -0.02], [0.02, 2.65, 0]], [0.07, 0.085, 0.13, 0.12], C.bronze, 8);
  b.tube([[0.24, 1.41, -0.08], [0.18, 1.85, 0], [0.04, 2.3, 0]], [0.06, 0.075, 0.11], C.bronze, 8);
  b.tube([[0.02, 2.6, 0], [-0.04, 2.95, 0.03], [0.03, 3.2, 0.02], [0.04, 3.32, 0.02]], [0.13, 0.19, 0.1, 0.04], C.bronze, 9);
  b.ball(0.13, 0x76583a, 0.06, 3.5, 0.03, 1, 1.25);
  b.tube([[-0.08, 3.1, 0], [-0.4, 3.25, 0.05], [-0.55, 3.6, 0.1], [-0.42, 4.0, 0.08]], [0.07, 0.055, 0.04, 0.008], C.bronze, 7);
  b.tube([[0.1, 3.1, 0], [0.42, 2.85, 0.08], [0.5, 2.5, 0.2], [0.34, 2.28, 0.3]], [0.07, 0.05, 0.035, 0.008], C.bronze, 7);
  return prop(b);
}

// Market Square's landmark: a carved limestone bull straining against its handler, on a low stone base.
function makeBull() {
  // colours and the tall sloped dark granite plinth follow the 2025 Commons photos of the statue (blue-grey limestone figures)
  const b = new Builder(); const ST = 0x8d949b, SD = 0x737a82, GR = 0x4b4e53;
  b.box(3.0, 0.45, 6.9, GR, 0, 0.225, 0.8, { c: 0.03 }); b.box(2.7, 0.45, 6.5, GR, 0, 0.675, 0.8, { c: 0.03 }); b.box(2.4, 0.45, 6.1, GR, 0, 1.125, 0.8, { c: 0.03 }); b.box(2.1, 0.4, 5.7, GR, 0, 1.55, 0.8, { c: 0.03 });
  const y0 = 1.75;
  // bull: barrel body, deep chest, lowered head
  b.tube([[0, y0 + 1.12, -1.25], [0, y0 + 1.2, -0.7], [0, y0 + 1.22, 0], [0, y0 + 1.3, 0.55], [0, y0 + 1.22, 0.95]], [0.36, 0.5, 0.52, 0.58, 0.44], ST, 12);
  b.tube([[0, y0 + 1.3, 0.85], [0, y0 + 1.22, 1.25], [0, y0 + 1.0, 1.55]], [0.4, 0.3, 0.22], ST, 10);
  b.tube([[0, y0 + 1.02, 1.5], [0, y0 + 0.86, 1.78], [0, y0 + 0.72, 1.95]], [0.21, 0.18, 0.12], ST, 9);
  for (const sx of [-1, 1]) { b.tube([[sx * 0.14, y0 + 1.12, 1.52], [sx * 0.34, y0 + 1.2, 1.56], [sx * 0.44, y0 + 1.36, 1.66]], [0.055, 0.045, 0.012], SD, 6); b.tube([[sx * 0.18, y0 + 1.02, 1.46], [sx * 0.33, y0 + 0.98, 1.42]], [0.05, 0.03], ST, 5);
    b.tube([[sx * 0.3, y0 + 0.95, 0.72], [sx * 0.31, y0 + 0.5, 0.8], [sx * 0.3, y0 + 0.02, 0.86]], [0.17, 0.11, 0.1], ST, 8);
    b.tube([[sx * 0.29, y0 + 1.0, -0.95], [sx * 0.31, y0 + 0.55, -1.12], [sx * 0.3, y0 + 0.02, -1.0]], [0.2, 0.115, 0.1], ST, 8); }
  b.tube([[0, y0 + 1.42, -1.3], [0, y0 + 1.2, -1.5], [0, y0 + 0.6, -1.52], [0, y0 + 0.36, -1.5]], [0.05, 0.04, 0.03, 0.06], SD, 6);
  // handler leaning back on the rope
  const hz = 2.75;
  for (const sx of [-1, 1]) b.tube([[sx * 0.14, y0 + 0.02, hz + sx * 0.16 - 0.3], [sx * 0.13, y0 + 0.48, hz + sx * 0.08 - 0.12], [sx * 0.1, y0 + 0.95, hz + 0.1]], [0.085, 0.09, 0.12], ST, 7);
  b.tube([[0, y0 + 0.92, hz + 0.1], [0, y0 + 1.25, hz + 0.2], [0, y0 + 1.52, hz + 0.27]], [0.19, 0.21, 0.17], ST, 9);
  b.ball(0.135, ST, 0, y0 + 1.74, hz + 0.3, 1, 1.15);
  for (const sx of [-1, 1]) b.tube([[sx * 0.2, y0 + 1.48, hz + 0.24], [sx * 0.2, y0 + 1.25, hz - 0.12], [sx * 0.08, y0 + 1.14, hz - 0.42]], [0.07, 0.06, 0.05], ST, 6);
  b.tube([[0, y0 + 1.13, hz - 0.44], [0, y0 + 0.98, 2.3], [0, y0 + 0.84, 1.9]], [0.025, 0.025, 0.025], SD, 5);
  return prop(b);
}

function makeInfoBoard() {
  const b = new Builder();
  const tilt = -0.95; // rotation about X: face up and toward +Z
  const K = 0x131516;
  for (const x of [-0.52, 0.52]) {
    b.turned([[0.075, 0], [0.075, 0.03], [0.035, 0.06], [0.032, 0.98], [0.048, 1.0], [0.03, 1.03], [0.042, 1.07], [0, 1.1]], K, x, 0, -0.03, 10, S.iron);
  }
  const at = (g, u, v, lift) => g.translate(u, v, lift).rotateX(tilt).translate(0, 0.99, 0);
  b.add(at(chamferBoxGeo(1.02, 0.74, 0.04, 0.012), 0, 0, 0), K, S.iron);
  b.add(at(chamferBoxGeo(0.95, 0.67, 0.008, 0.002), 0, 0, 0.021), 0xcdd2d4, S.steel);
  b.decal('infoMap', 0.92, 0.644, { y: 0.99 + Math.sin(-tilt) * 0.028, z: Math.cos(tilt) * 0.028, rx: tilt });
  b.rod([-0.52, 0.55, -0.03], [0.52, 0.55, -0.03], 0.018, K, 8, false, S.iron);
  return prop(b);
}

function makeCone() {
  const b = new Builder();
  b.box(0.42, 0.05, 0.42, C.black, 0, 0.025, 0, { c: 0.018 });
  b.turned([[0.16, 0.05], [0.165, 0.08], [0.14, 0.1], [0.098, 0.33]], C.orange, 0, 0, 0, 12);
  b.turned([[0.098, 0.33], [0.066, 0.5]], C.white, 0, 0, 0, 12);
  b.turned([[0.066, 0.5], [0.028, 0.71], [0.022, 0.725], [0, 0.73]], C.orange, 0, 0, 0, 12);
  return prop(b);
}

function makeBarrier() {
  const b = new Builder();
  for (const x of [-0.9, 0.9]) {
    b.box(0.1, 0.06, 0.55, C.dark, x, 0.03, 0, { c: 0.02 });
    b.box(0.06, 1.02, 0.05, C.galv, x, 0.55, -0.02);
    b.turned([[0.04, 1.06], [0.045, 1.1], [0.025, 1.14], [0, 1.15]], 0xf0a216, x, 0, -0.02, 8);
  }
  for (const [y, h] of [[0.9, 0.22], [0.48, 0.14]]) {
    for (let i = 0; i < 8; i++) b.box(0.25, h, 0.04, i % 2 ? C.white : C.red, -0.875 + i * 0.25, y, 0.025, { c: 0.008 });
    for (const x of [-0.9, 0.9]) b.ball(0.018, C.dark, x, y, 0.048);
  }
  return prop(b);
}

// Cattle for the fields round the town. They are mostly seen from a road across a hedge, so outline and colouring matter more than detail: the barrel
// is a deep oval, neck, head and legs are tubes of changing girth. Five breeds common in Meath, by coat only: 0 Charolais (cream), 1 Hereford cross
// (red with a white face and socks), 2 Angus (black), 3 Friesian (black and white), 4 Limousin (golden red). pose 0 grazes, pose 1 stands with its head up.
function makeCow(pose, breed) {
  const b = new Builder(), o = S.cloth;
  const coat = [0xe6dfcc, 0x8a4425, 0x1d1b1a, 0x1b1a1a, 0xb26a2c][breed], white = 0xece8dc;
  const face = breed === 1 ? white : coat, sock = breed === 1 || breed === 3 ? white : coat, nose = breed === 2 || breed === 3 ? 0x2a2524 : 0xc7a394, hoof = 0x3a3430;
  // the barrel, built lying along z about its own axis, then made deeper than it is wide and lifted to height
  const prof = [[-0.92, 0.12], [-0.84, 0.33], [-0.5, 0.4], [0, 0.43], [0.4, 0.41], [0.66, 0.36], [0.86, 0.22]];
  const rad = (z) => { for (let k = 1; k < prof.length; k++) if (z <= prof[k][0]) { const a = prof[k - 1], c = prof[k]; return a[1] + (c[1] - a[1]) * (z - a[0]) / (c[0] - a[0]); } return prof[prof.length - 1][1]; };
  const barrel = (z0, z1, color) => { const pts = [], rr = []; const n = Math.max(2, Math.ceil((z1 - z0) / 0.12)); for (let k = 0; k <= n; k++) { const z = z0 + (z1 - z0) * k / n; pts.push([0, 0, z]); rr.push(rad(z)); }
    b.add(tubeGeo(pts, rr, 14, { caps: true, uv: true }).scale(0.93, 1.08, 1).translate(0, 0.98, 0), color, o); };
  if (breed === 3) { const c = pose ? [-0.42, 0.02] : [-0.2, 0.3]; barrel(-0.92, c[0], coat); barrel(c[0], c[1], white); barrel(c[1], 0.86, coat); }   // a white band across a black cow
  else barrel(-0.92, 0.86, coat);
  const sh = [0, 1.1, 0.7], poll = pose ? [0, 1.46, 1.16] : [0, 0.62, 1.2], muz = pose ? [0, 1.2, 1.56] : [0, 0.17, 1.38];
  const mid = (p, q, k, dy = 0) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k + dy, p[2] + (q[2] - p[2]) * k];
  b.tube([sh, mid(sh, poll, 0.5, pose ? -0.04 : 0.04), mid(sh, poll, 0.96)], [0.34, 0.25, 0.18], coat, 10, { s: o });
  b.tube([mid(sh, poll, 0.86), poll, mid(poll, muz, 0.5), mid(poll, muz, 0.94)], [0.16, 0.18, 0.16, 0.135], face, 10, { s: o });
  b.ball(0.138, nose, muz[0], muz[1], muz[2], 1, 0.85, o);
  for (const sx of [-1, 1]) b.tube([[sx * 0.13, poll[1] + 0.06, poll[2] - 0.04], [sx * 0.3, poll[1] + 0.1, poll[2] - 0.08]], [0.055, 0.03], coat, 5, { s: o });
  const leg = (x, top, knee, foot, r0) => { const m = [x, 0.3, (knee[1] + foot[1]) / 2 + (foot[1] - knee[1]) * 0.1];
    b.tube([[x, top[0], top[1]], [x, knee[0], knee[1]], m], [r0, 0.08, 0.064], coat, 8, { s: o }); b.tube([m, [x, 0.08, foot[1]]], [0.064, 0.058], sock, 8, { s: o }); b.tube([[x, 0.085, foot[1]], [x, 0, foot[1] + 0.01]], [0.066, 0.076], hoof, 8, { s: o }); };
  for (const sx of [-1, 1]) { leg(sx * 0.22, [0.84, 0.54], [0.46, 0.56], [0, 0.54], 0.15); leg(sx * 0.24, [0.92, -0.6], [0.5, -0.76], [0, -0.69], 0.2); }
  b.curve([[0, 1.36, -0.88], [0, 1.1, -1.02], [0, 0.66, -1.01]], 0.032, 0.02, coat, 5, 6, o); b.ball(0.052, breed === 1 ? white : hoof, 0, 0.58, -1.01, 0, 1.7, o);
  return prop(b);
}

function makeFieldGate() {
  const b = new Builder();
  const rng = mulberry32(31);
  for (const x of [-2.07, 2.07]) {
    let y = 0;
    for (let i = 0; i < 6; i++) {
      const h = 0.2 + rng() * 0.05, w = 0.52 + rng() * 0.07;
      const pts = [];
      for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz of [-1, 1]) {
        const j = () => (rng() - 0.5) * 0.07;
        pts.push([x + sx * w / 2 + j(), y + sy * h + (sy ? j() * 0.4 : -0.005), sz * w / 2 + j()]);
        pts.push([x + sx * (w / 2 + 0.025) + j() * 0.4, y + h * (0.25 + sy * 0.5), sz * (w / 2 - 0.05)]);
      }
      b.hull(pts, [C.stone, C.stoneDark, 0x9a968b][Math.floor(rng() * 3)]);
      y += h;
    }
    b.box(0.66, 0.1, 0.66, C.concrete, x, y + 0.045, 0, { c: 0.03 });
    b.turned([[0.24, y + 0.09], [0.16, y + 0.2], [0, y + 0.27]], C.concrete, x, 0, 0, 8);
  }
  for (const y of [0.25, 0.48, 0.71, 0.96, 1.25]) b.rod([-1.74, y, 0], [1.74, y, 0], 0.024, C.galv, 6);
  for (const x of [-1.74, 1.74]) b.rod([x, 0.18, 0], [x, 1.33, 0], 0.033, C.galv, 7);
  b.rod([0, 0.25, 0.03], [0, 1.25, 0.03], 0.018, C.galv, 5);
  b.rod([-1.74, 0.27, -0.03], [0, 1.23, -0.03], 0.018, C.galv, 5);
  b.rod([1.74, 0.27, -0.03], [0, 1.23, -0.03], 0.018, C.galv, 5);
  for (const y of [0.35, 1.15]) b.box(0.14, 0.04, 0.05, C.galvDark, -1.79, y, 0);
  b.box(0.16, 0.035, 0.035, C.galvDark, 1.79, 0.96, 0.03);
  return prop(b);
}

function netGrid(b, origin, uVec, vVec, nu, nv, color, r = 0.008) {
  const o = V(...origin), u = V(...uVec), v = V(...vVec);
  for (let i = 0; i <= nu; i++) {
    const a = o.clone().addScaledVector(u, i / nu);
    b.add(tubeGeo([a, a.clone().add(v)], r, 3, { caps: false }), color);
  }
  for (let i = 0; i <= nv; i++) {
    const a = o.clone().addScaledVector(v, i / nv);
    b.add(tubeGeo([a, a.clone().add(u)], r, 3, { caps: false }), color);
  }
}

function makeGoal(width, barY, postH, depth, r) {
  const b = new Builder();
  const h = width / 2, net = 0xc9ced2;
  for (const x of [-h, h]) {
    b.turned([[r * 1.8, 0], [r * 1.8, 0.04], [r, 0.07], [r * 0.8, postH], [0, postH + 0.05]], C.white, x, 0, 0, 10);
    b.rod([x, 0.04, 0], [x, 0.04, -depth], 0.03, C.white, 5);
    b.rod([x, 0.04, -depth], [x, barY * 0.82, -depth], 0.03, C.white, 5);
    b.rod([x, barY * 0.82, -depth], [x, barY, 0], 0.022, C.white, 5, false);
    netGrid(b, [x, 0.05, -depth], [0, 0, depth], [0, barY * 0.8, 0], 3, 5, net);
  }
  b.rod([-h - r, barY, 0], [h + r, barY, 0], r, C.white, 10);
  b.rod([-h, 0.04, -depth], [h, 0.04, -depth], 0.03, C.white, 5, false);
  b.rod([-h, barY * 0.82, -depth], [h, barY * 0.82, -depth], 0.022, C.white, 5, false);
  const nu = Math.round(width / 0.4);
  netGrid(b, [-h, 0.05, -depth], [width, 0, 0], [0, barY * 0.8, 0], nu, 6, net);
  netGrid(b, [-h, barY * 0.82, -depth], [width, 0, 0], [0, barY * 0.18, depth], nu, 3, net);
  return prop(b);
}

function makeTelegraphPole() {
  const b = new Builder();
  const wood = 0x5b4531;
  b.turned([[0.15, 0], [0.14, 0.4], [0.095, 7.95], [0.06, 8.02], [0, 8.03]], wood);
  for (const [y, w] of [[7.65, 1.6], [7.2, 1.2]]) {
    b.box(w, 0.09, 0.09, 0x4a3726, 0, y, 0.12, { c: 0.012 });
    for (const s of [-1, 1]) b.rod([s * w * 0.3, y - 0.03, 0.15], [0, y - 0.35, 0.11], 0.012, C.galvDark, 4, false);
    for (const x of [-0.45, -0.3, 0.3, 0.45].map((k) => k * w)) {
      b.rod([x, y + 0.04, 0.12], [x, y + 0.1, 0.12], 0.01, C.galvDark, 4, false);
      b.turned([[0.035, 0], [0.035, 0.03], [0.022, 0.045], [0.032, 0.06], [0.02, 0.09], [0, 0.095]], 0x6d8f8a, x, y + 0.09, 0.12, 7);
    }
  }
  for (let y = 4.4; y < 6.6; y += 0.45) b.rod([0, y, 0], [(Math.round(y / 0.45) % 2 ? 1 : -1) * 0.23, y, 0], 0.01, C.galvDark, 4);
  b.box(0.08, 0.14, 0.012, C.galv, 0, 1.7, 0.135, { c: 0.003 });
  return prop(b);
}

function makeTank() {
  const b = new Builder();
  const col = 0xc2c6c8, seam = 0xa6abae;
  b.turned([[1.02, 0], [1.02, 0.02], [1, 0.022]], seam, 0, 0, 0, 16);
  let y = 0.022;
  for (const next of [0.24, 0.46, 0.68, 0.9]) {
    b.turned([[1, y], [1, next - 0.008]], col, 0, 0, 0, 16);
    b.turned([[1, next - 0.008], [1.012, next - 0.004], [1, next]], seam, 0, 0, 0, 16);
    y = next;
  }
  b.turned([[1, 0.9], [1.03, 0.905], [1.03, 0.915], [0.14, 0.975], [0.14, 0.99], [0, 1.0]], col, 0, 0, 0, 16);
  for (const x of [-0.09, 0.09]) b.rod([x, 0.02, 1.07], [x, 0.98, 1.07], 0.012, C.galvDark, 4);
  for (let i = 1; i < 20; i++) b.rod([-0.09, i * 0.048, 1.07], [0.09, i * 0.048, 1.07], 0.005, C.galvDark, 3, false);
  for (const ly of [0.2, 0.55, 0.88]) for (const x of [-0.09, 0.09]) b.rod([x, ly, 0.99], [x, ly, 1.07], 0.008, C.galvDark, 3, false);
  return prop(b);
}

function makePickups() {
  const parcel = new Builder();
  parcel.box(0.45, 0.3, 0.34, C.card, 0, 0.15, 0, { c: 0.012 });
  parcel.box(0.075, 0.306, 0.346, C.tape, 0, 0.15, 0, { c: 0.002 });
  parcel.box(0.454, 0.004, 0.006, C.timberDark, 0, 0.3005, 0, { c: 0 });
  parcel.box(0.13, 0.085, 0.004, C.white, 0.13, 0.17, 0.172, { c: 0 });
  for (let i = 0; i < 3; i++) parcel.box(0.09, 0.008, 0.003, C.dark, 0.125, 0.19 - i * 0.022, 0.175, { c: 0 });

  const bag = new Builder();
  const canvas = 0x9c8a63;
  bag.turned([[0.1, 0], [0.19, 0.03], [0.215, 0.12], [0.18, 0.23], [0.09, 0.31], [0.05, 0.34]], canvas, 0, 0, 0, 12);
  bag.turned([[0.062, 0.335], [0.065, 0.36], [0.05, 0.37]], C.timberDark, 0, 0, 0, 12);
  bag.turned([[0.05, 0.37], [0.095, 0.43], [0.085, 0.445], [0.03, 0.41], [0, 0.405]], canvas, 0, 0, 0, 12);
  for (const [x, a] of [[-0.07, 0.3], [0, -0.1], [0.06, -0.35]]) bag.box(0.075, 0.1, 0.012, 0x6fa06a, x, 0.45, x * 0.2, { c: 0.003, rz: a });
  // euro-like mark built from strips (no lettering)
  for (let i = 0; i < 7; i++) {
    const t = 0.8 + (i / 6) * (TAU - 1.6);
    bag.box(0.03, 0.022, 0.012, 0x2e5e34, Math.cos(t) * 0.055, 0.15 + Math.sin(t) * 0.055, 0.215, { c: 0.004 });
  }
  for (const dy of [-0.012, 0.018]) bag.box(0.08, 0.015, 0.012, 0x2e5e34, -0.035, 0.15 + dy, 0.22, { c: 0.003 });

  const tool = new Builder();
  tool.box(0.46, 0.17, 0.22, C.red, 0, 0.085, 0, { c: 0.018 });
  tool.hull([-0.23, 0.23].flatMap((x) => [[x, 0.17, -0.11], [x, 0.17, 0.11], [x * 0.95, 0.24, -0.065], [x * 0.95, 0.24, 0.065]]), 0xa82019);
  tool.box(0.465, 0.012, 0.225, C.dark, 0, 0.17, 0, { c: 0.004 });
  tool.tube([[-0.13, 0.235, 0], [-0.11, 0.3, 0], [0.11, 0.3, 0], [0.13, 0.235, 0]], 0.016, C.dark, 7);
  for (const x of [-0.14, 0.14]) tool.box(0.05, 0.065, 0.018, C.galv, x, 0.16, 0.117, { c: 0.005 });
  return { parcel: prop(parcel), cashBag: prop(bag), toolbox: prop(tool) };
}

/* ------------------------------------------------------------------ road signs */

const ATLAS_W = 2048, ATLAS_H = 1024, CELL = 256;
const SIGN_YELLOW = '#ffc800', SIGN_RED = '#c8102e', SIGN_BLUE = '#0a4ea2', INK = '#111111';
const FONT = 'Arial, "Helvetica Neue", Helvetica, sans-serif';

const makeCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};
const canvasTexture = (canvas) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// Plate outlines in metres, centred, counter-clockwise seen from +Z.
const ring = (n, r, offset = 0) => Array.from({ length: n }, (_, i) => {
  const a = offset + (i / n) * TAU;
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const SHAPES = {
  octagon: ring(8, 0.375 / Math.cos(PI / 8), PI / 8),
  triangle: [[0, -0.39], [0.45, 0.39], [-0.45, 0.39]],
  disc: ring(28, 0.3),
  diamond: [[0, -0.45], [0.45, 0], [0, 0.45], [-0.45, 0]],
  square: rect(0.55, 0.55),
  oneway: rect(0.9, 0.34),
  chevron: rect(1.6, 0.55),
};

const bounds = (pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

// draw helpers work in "shape pixel space" of a region r = {x,y,w,h}
function tracePoly(g, shape, r, scale = 1) {
  const b = bounds(shape);
  g.beginPath();
  shape.forEach(([x, y], i) => {
    const px = r.x + ((x * scale - b.x0) / (b.x1 - b.x0)) * r.w;
    const py = r.y + ((b.y1 - y * scale) / (b.y1 - b.y0)) * r.h;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  });
  g.closePath();
}

function text(g, str, x, y, size, color = INK, maxW, style = 'bold') {
  g.fillStyle = color;
  g.font = `${style} ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (maxW) g.fillText(str, x, y, maxW); else g.fillText(str, x, y);
}

function line(g, pts, width, color = INK) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}
function poly(g, pts, color) {
  g.fillStyle = color;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}
function disc(g, x, y, r, color) {
  g.fillStyle = color;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}
function arrowHead(g, x, y, angle, size, color = INK) {
  const c = Math.cos(angle), s = Math.sin(angle);
  poly(g, [[x + c * size, y + s * size], [x - s * size * 0.75, y + c * size * 0.75], [x + s * size * 0.75, y - c * size * 0.75]], color);
}

// symbols are drawn in a 256x256 space centred on (128,128)
function person(g, x, y, s) {
  disc(g, x + 6 * s, y - 50 * s, 12 * s, INK);
  line(g, [[x + 2 * s, y - 30 * s], [x - 3 * s, y + 8 * s]], 17 * s);
  line(g, [[x - 3 * s, y + 8 * s], [x + 18 * s, y + 30 * s], [x + 24 * s, y + 54 * s]], 12 * s);
  line(g, [[x - 3 * s, y + 8 * s], [x - 14 * s, y + 34 * s], [x - 30 * s, y + 52 * s]], 12 * s);
  line(g, [[x + 1 * s, y - 27 * s], [x + 20 * s, y - 8 * s], [x + 32 * s, y - 4 * s]], 9 * s);
  line(g, [[x + 1 * s, y - 27 * s], [x - 18 * s, y - 12 * s], [x - 22 * s, y + 6 * s]], 9 * s);
}

const warningSymbols = {
  roundabout(g) {
    for (let i = 0; i < 3; i++) {
      // canvas angles increase clockwise on screen: left-hand traffic circulation
      const a0 = -PI / 2 + (i * TAU) / 3 + 0.22, a1 = a0 + 1.45;
      g.strokeStyle = INK; g.lineWidth = 16; g.lineCap = 'butt';
      g.beginPath(); g.arc(128, 128, 46, a0, a1); g.stroke();
      arrowHead(g, 128 + Math.cos(a1) * 46, 128 + Math.sin(a1) * 46, a1 + PI / 2 + 0.2, 23);
    }
  },
  junction(g) {
    line(g, [[128, 62], [128, 196]], 24);
    line(g, [[70, 122], [186, 122]], 18);
  },
  bendLeft(g) {
    g.strokeStyle = INK; g.lineWidth = 22; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(148, 196); g.lineTo(148, 140); g.quadraticCurveTo(148, 108, 112, 94); g.stroke();
    arrowHead(g, 106, 92, Math.atan2(-14, -36), 36);
  },
  bendRight(g) {
    g.save(); g.translate(256, 0); g.scale(-1, 1); warningSymbols.bendLeft(g); g.restore();
  },
  pedestrian(g) { person(g, 126, 130, 1.15); },
  school(g) { person(g, 100, 128, 1.0); person(g, 162, 142, 0.76); },
  cattle(g) {
    poly(g, [[62, 106], [78, 96], [150, 98], [166, 88], [172, 76], [178, 88], [190, 90], [208, 112], [206, 122], [188, 120],
      [176, 132], [170, 144], [170, 180], [160, 180], [156, 150], [146, 150], [144, 180], [134, 180], [132, 146],
      [110, 148], [104, 160], [96, 150], [92, 152], [90, 180], [80, 180], [76, 148], [68, 140], [68, 180], [60, 180], [58, 136], [56, 112]], INK);
    line(g, [[60, 106], [46, 130], [48, 158]], 6);
    line(g, [[172, 82], [164, 68]], 6);
    line(g, [[180, 82], [190, 70]], 6);
  },
  hump(g) {
    g.fillStyle = INK;
    g.beginPath();
    g.moveTo(56, 164); g.lineTo(78, 164); g.bezierCurveTo(100, 164, 102, 108, 128, 108);
    g.bezierCurveTo(154, 108, 156, 164, 178, 164); g.lineTo(200, 164); g.lineTo(200, 182); g.lineTo(56, 182);
    g.closePath(); g.fill();
  },
};

function paintFace(g, shape, r, outer, rimScale, inner) {
  g.fillStyle = outer;
  g.fillRect(r.x - 6, r.y - 6, r.w + 12, r.h + 12);
  if (inner) {
    g.fillStyle = inner;
    tracePoly(g, shape, r, rimScale);
    g.fill();
  }
}

function buildSignAtlas() {
  const canvas = makeCanvas(ATLAS_W, ATLAS_H);
  const g = canvas.getContext('2d');
  g.fillStyle = '#808589'; g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  const entries = {};
  let slot = 0;
  // Each sign gets a cell (or two for wide plates); the art region keeps a margin against mip bleed.
  const add = (name, shape, draw, cells = 1) => {
    if ((slot % 8) + cells > 8) slot += 8 - (slot % 8);
    const cx = (slot % 8) * CELL, cy = Math.floor(slot / 8) * CELL;
    slot += cells;
    const b = bounds(SHAPES[shape]);
    const aspect = (b.x1 - b.x0) / (b.y1 - b.y0);
    let w = cells * CELL - 16, h = w / aspect;
    if (h > CELL - 16) { h = CELL - 16; w = h * aspect; }
    const r = { x: cx + 8, y: cy + 8, w, h };
    g.save();
    g.beginPath(); g.rect(cx, cy, cells * CELL, CELL); g.clip();
    draw(r);
    g.restore();
    entries[name] = { shape: SHAPES[shape], region: r };
  };
  const inCell = (r, fn) => { // map a 256x256 design space onto the region
    g.save(); g.translate(r.x, r.y); g.scale(r.w / 256, r.h / 256); fn(); g.restore();
  };

  add('signStop', 'octagon', (r) => {
    paintFace(g, SHAPES.octagon, r, '#ffffff', 0.9, SIGN_RED);
    inCell(r, () => text(g, 'STOP', 128, 132, 82, '#ffffff', 210));
  });
  const yieldFace = (r, lines) => {
    paintFace(g, SHAPES.triangle, r, SIGN_RED);
    // inner white triangle, inset evenly
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(r.x + r.w * 0.14, r.y + r.h * 0.095);
    g.lineTo(r.x + r.w * 0.86, r.y + r.h * 0.095);
    g.lineTo(r.x + r.w * 0.5, r.y + r.h * 0.81);
    g.closePath(); g.fill();
    inCell(r, () => {
      if (lines.length === 1) text(g, lines[0], 128, 72, 46, INK, 128);
      else { text(g, lines[0], 128, 58, 42, INK, 144); text(g, lines[1], 128, 100, 40, INK, 96); }
    });
  };
  add('signYield', 'triangle', (r) => yieldFace(r, ['YIELD']));
  add('signYieldGa', 'triangle', (r) => yieldFace(r, ['GÉILL', 'SLÍ']));
  for (const n of [30, 50, 60, 80, 100]) {
    add(`signSpeed${n}`, 'disc', (r) => {
      paintFace(g, SHAPES.disc, r, SIGN_RED);
      inCell(r, () => {
        disc(g, 128, 128, 101, '#ffffff');
        text(g, String(n), 128, 116, n >= 100 ? 90 : 112, INK, 170);
        text(g, 'km/h', 128, 186, 38, INK);
      });
    });
  }
  const warnings = {
    Roundabout: 'roundabout', Junction: 'junction', BendLeft: 'bendLeft', BendRight: 'bendRight',
    Pedestrian: 'pedestrian', School: 'school', Cattle: 'cattle', Hump: 'hump',
  };
  for (const [name, sym] of Object.entries(warnings)) {
    add(`signWarn${name}`, 'diamond', (r) => {
      paintFace(g, SHAPES.diamond, r, SIGN_YELLOW);
      tracePoly(g, SHAPES.diamond, r, 0.9);
      g.strokeStyle = INK; g.lineWidth = 9; g.lineJoin = 'round'; g.stroke();
      inCell(r, () => warningSymbols[sym](g));
    });
  }
  add('signKeepLeft', 'disc', (r) => {
    paintFace(g, SHAPES.disc, r, '#ffffff');
    inCell(r, () => {
      disc(g, 128, 128, 120, SIGN_BLUE);
      line(g, [[176, 80], [108, 148]], 28, '#ffffff');
      poly(g, [[66, 190], [78, 110], [146, 178]], '#ffffff');
    });
  });
  add('signNoEntry', 'disc', (r) => {
    paintFace(g, SHAPES.disc, r, '#ffffff');
    inCell(r, () => {
      disc(g, 128, 128, 120, SIGN_RED);
      g.fillStyle = '#ffffff'; g.fillRect(50, 106, 156, 44);
    });
  });
  add('signParking', 'square', (r) => {
    paintFace(g, SHAPES.square, r, '#ffffff', 0.93, SIGN_BLUE);
    inCell(r, () => text(g, 'P', 128, 138, 190, '#ffffff'));
  });
  add('signOneWay', 'oneway', (r) => {
    paintFace(g, SHAPES.oneway, r, '#ffffff', 1, null);
    g.fillStyle = SIGN_BLUE; g.fillRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12);
    const cy = r.y + r.h / 2;
    line(g, [[r.x + 32, cy], [r.x + r.w * 0.7, cy]], r.h * 0.2, '#ffffff');
    poly(g, [[r.x + r.w - 20, cy], [r.x + r.w * 0.65, cy - r.h * 0.34], [r.x + r.w * 0.65, cy + r.h * 0.34]], '#ffffff');
  });
  add('chevron', 'chevron', (r) => {
    g.fillStyle = INK; g.fillRect(r.x - 6, r.y - 6, r.w + 12, r.h + 12);
    g.save();
    g.beginPath(); g.rect(r.x + 8, r.y + 8, r.w - 16, r.h - 16); g.clip();
    const pitch = (r.w - 16) / 3, t = pitch * 0.5, d = r.h * 0.42;
    for (let i = 0; i < 3; i++) {
      const x = r.x + 8 + i * pitch + 4, y0 = r.y + 8, y1 = r.y + r.h - 8, ym = r.y + r.h / 2;
      poly(g, [[x, y0], [x + t, y0], [x + t + d, ym], [x + t, y1], [x, y1], [x + d, ym]], SIGN_YELLOW);
    }
    g.restore();
  }, 3);

  // flat swatch for poles and plate backs
  const sx = ATLAS_W - CELL, sy = ATLAS_H - CELL;
  g.fillStyle = '#8c9296'; g.fillRect(sx, sy, CELL, CELL);
  return { texture: canvasTexture(canvas), entries };
}

// soften the corners of a sign outline
function softened(shape, radius, steps = 3) {
  if (shape.length > 8) return shape;
  const out = [];
  shape.forEach((p, i) => {
    const a = shape[(i + shape.length - 1) % shape.length], c = shape[(i + 1) % shape.length];
    const toward = (q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); return [p[0] + (dx / l) * radius, p[1] + (dy / l) * radius]; };
    const s0 = toward(a), s1 = toward(c);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push([u * u * s0[0] + 2 * u * t * p[0] + t * t * s1[0], u * u * s0[1] + 2 * u * t * p[1] + t * t * s1[1]]);
    }
  });
  return out;
}

function signGeometry({ shape, region }, centreY, posts) {
  const b = bounds(shape);
  const outline = softened(shape, 0.035);
  const zb = 0.044, zf = 0.052;
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < outline.length; i++) {
    for (const [x, y] of [[0, 0], outline[i], outline[(i + 1) % outline.length]]) {
      pos.push(x, y + centreY, zf); nor.push(0, 0, 1);
      uv.push((region.x + ((x - b.x0) / (b.x1 - b.x0)) * region.w) / ATLAS_W, 1 - (region.y + ((b.y1 - y) / (b.y1 - b.y0)) * region.h) / ATLAS_H);
    }
  }
  const face = rawGeometry(pos, nor, uv);
  // the face group carries the same attributes as the metalwork so the two can be merged
  const n = face.attributes.position.count;
  face.setAttribute('puv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  face.setAttribute('matl', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  paint(face, 0xffffff);

  const m = new Builder();
  const top = centreY + b.y1 * 0.55;
  for (const x of posts) {
    m.turned([[0.07, 0], [0.07, 0.012], [0.038, 0.02], [0.038, top], [0.042, top + 0.004], [0.042, top + 0.02], [0, top + 0.026]], 0x9ba2a7, x, 0, 0, 12, S.galv);
  }
  // back of the plate: bare aluminium with a folded rim
  const bp = [], bn = [];
  const v = (x, y, z, nx, ny, nz) => { bp.push(x, y + centreY, z); bn.push(nx, ny, nz); };
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    v(0, 0, zb, 0, 0, -1); v(q[0], q[1], zb, 0, 0, -1); v(p[0], p[1], zb, 0, 0, -1);
    let nx = q[1] - p[1], ny = p[0] - q[0];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    v(p[0], p[1], zb, nx, ny, 0); v(q[0], q[1], zb, nx, ny, 0); v(q[0], q[1], zf, nx, ny, 0);
    v(p[0], p[1], zb, nx, ny, 0); v(q[0], q[1], zf, nx, ny, 0); v(p[0], p[1], zf, nx, ny, 0);
  }
  m.add(rawGeometry(bp, bn), 0x8d9397, S.galv);
  const reach = Math.min(0.17, (b.y1 - b.y0) * 0.22);
  const span = Math.min(0.34, (b.x1 - b.x0) * 0.45);
  for (const dy of [-reach, reach]) {
    m.box(posts.length > 1 ? 1.4 : span, 0.032, 0.012, 0xb4babd, 0, centreY + dy, zb - 0.006, { c: 0, s: S.steel });
    for (const x of posts) {
      m.turned([[0.046, -0.018], [0.046, 0.018]], 0xb4babd, x, centreY + dy, 0, 12, S.steel);
      m.box(0.07, 0.026, 0.016, 0xb4babd, x, centreY + dy, 0.042, { c: 0, s: S.steel });
    }
  }
  const metal = mergeGeometries(m.parts, false);
  const geo = mergeGeometries([face, metal], true);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function buildSigns() {
  const atlas = buildSignAtlas();
  const material = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.38, metalness: 0.05 });
  material.name = 'signMaterial';
  const out = { signAtlas: atlas.texture, signMaterial: material };
  for (const [name, e] of Object.entries(atlas.entries)) {
    let y = 2.35, posts = [0];
    if (name === 'signParking') y = 2.3;
    if (name === 'signKeepLeft') y = 1.15;
    if (name === 'chevron') { y = 1.05; posts = [-0.55, 0.55]; }
    out[name] = { geometry: signGeometry(e, y, posts), material: [material, propMaterial] };
  }
  return out;
}

/* ------------------------------------------------------------------ made-to-order text signs */

// Group = merged grey posts/backing (propMaterial) + a textured front plane.
function panelSign(canvas, w, h, bottomY, postXs, postColor = C.galv) {
  const b = new Builder();
  const cy = bottomY + h / 2, top = bottomY + h;
  for (const x of postXs) {
    const r = bottomY > 1.5 ? 0.055 : 0.03;
    b.turned([[r * 1.6, 0], [r * 1.6, 0.02], [r, 0.035], [r, top - 0.04], [r * 1.15, top - 0.035], [0, top - 0.01]], postColor, x, 0, 0, 8);
    for (const dy of [-h * 0.3, h * 0.3]) b.box(r * 2.8, 0.035, 0.05, C.galvDark, x, cy + dy, r * 0.6, { c: 0.006 });
  }
  const front = bottomY > 1.5 ? 0.09 : 0.055;
  b.box(w, h, 0.028, C.grey, 0, cy, front - 0.016, { c: 0.008 });
  const group = new THREE.Group();
  const posts = new THREE.Mesh(b.build(), propMaterial);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.008, h - 0.008),
    new THREE.MeshStandardMaterial({ map: canvasTexture(canvas), roughness: 0.5, metalness: 0 }),
  );
  face.position.set(0, cy, front);
  posts.castShadow = face.castShadow = true;
  face.receiveShadow = true;
  group.add(posts, face);
  return group;
}

function makeStreetNameSign(irishName = '', englishName = '') {
  const c = makeCanvas(768, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#f4f4ef'; g.fillRect(0, 0, 768, 256);
  g.strokeStyle = '#20252b'; g.lineWidth = 8; g.strokeRect(14, 14, 740, 228);
  text(g, irishName, 384, 82, 66, '#171b20', 690, 'italic');
  text(g, englishName.toUpperCase(), 384, 176, 86, '#171b20', 690);
  return panelSign(c, 0.9, 0.3, 0.74, [-0.34, 0.34]);
}

function makeDirectionSign(lines = [], style = 'national') {
  const list = lines.slice(0, 4);
  const national = style === 'national';
  const W = 1024, rowH = 170, pad = 28;
  const H = pad * 2 + rowH * Math.max(1, list.length);
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const bg = national ? '#00643c' : '#f5f5f0', fg = national ? '#ffffff' : '#14171a';
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = fg; g.lineWidth = 9; g.strokeRect(14, 14, W - 28, H - 28);
  list.forEach((l, i) => {
    const y = pad + i * rowH;
    if (i) line(g, [[34, y], [W - 34, y]], 4, fg);
    const arrow = l.arrow || 'ahead';
    let left = 56, right = W - 56;
    const mid = y + rowH / 2;
    const chevron = (x, angle) => {
      g.save(); g.translate(x, mid); g.rotate(angle);
      line(g, [[-14, -40], [22, 0], [-14, 40]], 22, fg);
      g.restore();
    };
    if (arrow === 'left') { chevron(78, PI); left = 140; }
    else { chevron(W - 78, arrow === 'right' ? 0 : -PI / 2); right = W - 140; }
    const km = l.km === undefined || l.km === null ? '' : String(l.km);
    if (km) {
      g.fillStyle = fg; g.font = `bold 70px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(km, right, mid + 24, 130);
      g.font = `bold 30px ${FONT}`; g.fillText('km', right, mid + 76);
      right -= 150;
    }
    const route = l.route || (national && i === 0 ? 'N3' : '');
    let patchW = 0;
    if (route) {
      patchW = 140;
      g.fillStyle = bg;
      g.strokeStyle = national ? SIGN_YELLOW : fg; g.lineWidth = 4;
      const px = right - 124;
      g.fillRect(px, mid - 62, 124, 54); g.strokeRect(px, mid - 62, 124, 54);
      text(g, route, px + 62, mid - 34, 44, national ? SIGN_YELLOW : fg, 112);
    }
    g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = `italic ${52}px ${FONT}`;
    g.fillText(l.ga || '', left, y + 52, right - left - patchW);
    g.font = `bold 70px ${FONT}`;
    g.fillText((l.en || '').toUpperCase(), left, y + 122, right - left);
  });
  const w = 2.4, h = (w * H) / W;
  return panelSign(c, w, h, 2.2, [-0.85, 0.85]);
}

function makeWelcomeSign(ga = 'Fáilte', en = 'Welcome') {
  const c = makeCanvas(1024, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#5a3419'; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = '#f3ead2'; g.lineWidth = 12; g.strokeRect(22, 22, 980, 468);
  g.lineWidth = 3; g.strokeRect(44, 44, 936, 424);
  text(g, ga, 512, 140, 78, '#f3ead2', 880, 'italic');
  line(g, [[250, 218], [774, 218]], 5, '#c9a23a');
  text(g, en, 512, 305, 100, '#ffffff', 890);
  // original motif: a river under a simple arched bridge
  for (const x of [432, 512, 592]) {
    g.strokeStyle = '#f3ead2'; g.lineWidth = 9;
    g.beginPath(); g.arc(x, 420, 34, PI, TAU); g.stroke();
  }
  line(g, [[388, 376], [636, 376]], 9, '#f3ead2');
  line(g, [[380, 440], [430, 430], [480, 440], [530, 430], [580, 440], [644, 432]], 6, '#8fb8d6');
  return panelSign(c, 2.4, 1.2, 0.8, [-0.95, 0.95]);
}

/* ------------------------------------------------------------------ factory */

export function createProps({ textures } = {}) {
  const photo = !!textures?.leafCard?.photo;
  const trees = makeTrees(textures);
  return {
    ...makeLamp(),
    ...makeLampSmall(),
    ...makeLampHeritage(),
    trafficLight: makeTrafficLight(),
    bollard: makeBollard(),
    bench: makeBench(),
    bin: makeBin(),
    binDual: makeBinDual(),
    fingerPost: makeFingerPost(),
    wheelieBin: makeWheelieBin(),
    postbox: makePostbox(),
    busStop: makeBusStop(),
    busShelter: makeBusShelter(),
    bikeRack: makeBikeRack(),
    planter: makePlanter(),
    statue: makeStatue(),
    bull: makeBull(),
    infoBoard: makeInfoBoard(),
    cone: makeCone(),
    barrier: makeBarrier(),
    fieldGate: makeFieldGate(),
    cow: [0, 1, 2, 3, 4].flatMap((breed) => [makeCow(0, breed), makeCow(1, breed)]),   // index breed * 2 + pose
    gaaGoal: makeGoal(6.5, 2.5, 11, 1.2, 0.065),
    soccerGoal: makeGoal(7.32, 2.44, 2.44, 1.8, 0.06),
    telegraphPole: makeTelegraphPole(),
    tank: makeTank(),
    ...makePickups(),
    ...trees,
    leafCardMaterial: photo ? photoLeafMaterial(textures.leafCard.map) : null,
    ...buildSigns(),
    makeStreetNameSign,
    makeDirectionSign,
    makeWelcomeSign,
  };
}
