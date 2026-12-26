// Trees: a real trunk and limb structure with bark, crowns of twig cards cut from scanned leaves, and a light far version.
// Species: lime, sycamore, ash, oak (broadleaf), spruce, cypress (conifer), birch, hawthorn (small).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { photoLeafMaterial } from './foliage.js';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const root = new URL('../../', import.meta.url).href;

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

/* ------------------------------------------------------------------ materials */

function loadTexture(url, srgb, repeat) {
  const t = new THREE.TextureLoader().load(root + url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function birchBark() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'), r = mulberry32(3);
  g.fillStyle = '#cfcdc4'; g.fillRect(0, 0, 512, 512);
  const blot = (color, n, w, h) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const x = r() * 512, y = r() * 512, bw = w * (0.3 + r()), bh = h * (0.3 + r());
      for (const dx of [0, -512]) { g.beginPath(); g.ellipse(x + dx, y, bw, bh, 0, 0, TAU); g.fill(); }
    }
  };
  blot('rgba(150,145,130,0.35)', 90, 40, 10); blot('rgba(245,244,238,0.5)', 80, 46, 8);
  blot('rgba(45,40,34,0.75)', 120, 16, 2.4); blot('rgba(30,28,24,0.9)', 9, 30, 16);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

function barkMaterials() {
  const map = loadTexture('assets/textures/bark/color.jpg', true, true), normalMap = loadTexture('assets/textures/bark/normal.jpg', false, true);
  const rough = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.95, metalness: 0, vertexColors: true });
  rough.name = 'barkMaterial';
  const birch = new THREE.MeshStandardMaterial({ map: birchBark(), normalMap, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.8, metalness: 0, vertexColors: true });
  birch.name = 'birchBarkMaterial';
  return { rough, birch };
}

/* ------------------------------------------------------------------ wood */

class Wood {
  constructor(tint) { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.tint = tint; }
  // tube along points with a radius per point; uv in bark repeats of about 1 m
  tube(pts, radii, seg) {
    const tans = pts.map((p, i) => V().subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize());
    let N = Math.abs(tans[0].z) < 0.9 ? V(0, 0, 1) : V(1, 0, 0);
    const around = Math.max(1, Math.round(TAU * radii[0] / 0.9));
    let len = 0;
    const rings = pts.map((p, i) => {
      const T = tans[i];
      if (i) len += p.distanceTo(pts[i - 1]);
      N = N.clone().addScaledVector(T, -N.dot(T)).normalize();
      const B = V().crossVectors(T, N);
      const ring = [];
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * TAU, n = N.clone().multiplyScalar(Math.cos(t)).addScaledVector(B, Math.sin(t));
        ring.push({ p: p.clone().addScaledVector(n, radii[i]), n, u: (j / seg) * around, v: len * 0.9 });
      }
      return ring;
    });
    const push = (q) => {
      this.pos.push(q.p.x, q.p.y, q.p.z); this.nor.push(q.n.x, q.n.y, q.n.z); this.uv.push(q.u, q.v);
      const k = 0.7 + 0.3 * THREE.MathUtils.smoothstep(q.p.y, 0, 0.7); // damp foot
      this.col.push(this.tint[0] * k, this.tint[1] * k, this.tint[2] * k);
    };
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
        for (const q of [a, b, c, a, c, d]) push(q);
      }
    }
  }
  limb(control, r0, r1, seg, steps) {
    const pts = new THREE.CatmullRomCurve3(control).getPoints(steps);
    this.tube(pts, pts.map((_, i) => r0 + (r1 - r0) * Math.pow(i / steps, 0.8)), seg);
    return pts;
  }
  build() { return geometry(this.pos, this.nor, this.uv, this.col); }
}

function geometry(pos, nor, uv, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/* ------------------------------------------------------------------ foliage cards */

const PAD = 1.5 / 2048;
const cellUV = (cell, x, y) => [(cell % 4) / 4 + PAD + x * (0.25 - 2 * PAD), 1 - (Math.floor(cell / 4) + 1) / 4 + PAD + y * (0.25 - 2 * PAD)];

class Cards {
  constructor(centre, radius, seed) {
    this.centre = centre; this.radius = radius; this.r = mulberry32(seed);
    this.cards = [];
  }
  // a card whose stem sits at `base` and grows along `up`; `bend` folds its outer half towards the ground
  add(cell, base, up, size, { bend = 0.18, roll = this.r() * TAU, width = 1, shade = 1 } = {}) {
    const u = up.clone().normalize();
    const side = V().crossVectors(u, Math.abs(u.y) < 0.95 ? UP : V(1, 0, 0)).normalize().applyAxisAngle(u, roll);
    const face = V().crossVectors(side, u).normalize();
    if (face.y < 0) face.negate();
    const tint = shade * (0.88 + this.r() * 0.24), warm = (this.r() - 0.5) * 0.16;
    const mid = base.clone().addScaledVector(u, size * 0.5);
    const tip = mid.clone().addScaledVector(u, size * 0.5).addScaledVector(face, -size * bend * 0.6).addScaledVector(UP, -size * bend * 0.4);
    const rows = bend ? [[0, base], [0.5, mid], [1, tip]] : [[0, base], [1, base.clone().addScaledVector(u, size)]];
    const pos = [], nor = [], uv = [], col = [];
    const vert = (x, y, p) => {
      const q = p.clone().addScaledVector(side, (x - 0.5) * size * width);
      pos.push(q.x, q.y, q.z);
      // light the crown as one soft volume, lifted towards the sky
      const n = V().subVectors(q, this.centre).divide(this.radius).normalize().addScaledVector(UP, 0.35).addScaledVector(face, 0.25).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(...cellUV(cell, x, y));
      const d = Math.min(1.1, V().subVectors(q, this.centre).divide(this.radius).length());
      const height = THREE.MathUtils.clamp(0.93 + (q.y - this.centre.y) / this.radius.y * 0.24, 0.66, 1.18);
      const ao = tint * (0.45 + 0.6 * d * d) * height;
      col.push(ao * (1 + warm), ao, ao * (1 - warm));
    };
    for (let i = 0; i < rows.length - 1; i++) {
      const [y0, p0] = rows[i], [y1, p1] = rows[i + 1];
      vert(0, y0, p0); vert(1, y0, p0); vert(1, y1, p1); vert(0, y0, p0); vert(1, y1, p1); vert(0, y1, p1);
    }
    this.cards.push({ pos, nor, uv, col, d: V().subVectors(mid, this.centre).lengthSq() });
  }
  // outermost first, so the depth test rejects most of the hidden inner cards
  build() {
    this.cards.sort((a, b) => b.d - a.d);
    const all = (k) => this.cards.flatMap((c) => c[k]);
    return geometry(all('pos'), all('nor'), all('uv'), all('col'));
  }
}

const rand3 = (r) => V(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);

// two crossed quads that stand in for the trunk at a distance (bark patch in the atlas corner)
function farTrunk(cards, h, radius) {
  const u0 = 1 - 46 / 2048, u1 = 1 - 2 / 2048, v0 = 2 / 2048, v1 = 46 / 2048;
  const card = { pos: [], nor: [], uv: [], col: [], d: 1e9 };
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const w = radius * (y ? 0.55 : 1);
      card.pos.push((x * 2 - 1) * dx * w, y * h, (x * 2 - 1) * dz * w);
      card.nor.push(dz * 0.7, 0.4, dx * 0.7);
      card.uv.push(x ? u1 : u0, y ? v1 : v0);
      card.col.push(0.8, 0.8, 0.8);
    }
  }
  cards.cards.push(card);
}

const pack = (wood, barkMat, cards, leafMat, far) => {
  const trunk = wood.build(), canopy = cards.build(), lod = far.build();
  return {
    trunk: { geometry: trunk, material: barkMat },
    canopy: { geometry: canopy, material: leafMat },
    lod: { geometry: lod, material: leafMat },
    height: Math.round(Math.max(canopy.boundingBox.max.y, trunk.boundingBox.max.y) * 100) / 100,
  };
};

/* ------------------------------------------------------------------ broadleaf */

// The crown is a set of foliage masses; a limb runs from the trunk to each, so the structure reads through the gaps.
function broadleaf(o, barkMat, leafMat) {
  const r = mulberry32(o.seed);
  const centre = V(0, o.cy, 0), radius = V(o.rx, o.ry, o.rx);
  const wood = new Wood(o.bark);
  const cards = new Cards(centre, radius, o.seed + 1);
  const far = new Cards(centre, radius, o.seed + 2);

  const clumps = [];
  for (let i = 0; i < o.clumps; i++) {
    const y = 1 - (2 * (i + 0.5)) / o.clumps, rad = Math.sqrt(1 - y * y), phi = i * 2.39996 + o.seed;
    const d = 0.5 + r() * 0.42;
    const narrow = 1 - (o.taper || 0) * Math.max(0, y);
    clumps.push({ c: V(Math.cos(phi) * rad * o.rx * d * narrow, o.cy + y * o.ry * d * (y < 0 ? 0.9 : 1.08), Math.sin(phi) * rad * o.rx * d * narrow), s: o.clumpR * (0.8 + r() * 0.4) });
  }
  clumps.push({ c: V(0, o.cy + o.ry * 0.2, 0), s: o.clumpR * 1.2 });

  // trunk with root flare and a slight lean
  const top = o.cy + o.ry * 0.45;
  const lean = V((r() - 0.5) * 0.35, 0, (r() - 0.5) * 0.35);
  const at = (y) => V(lean.x * (y / top) + Math.sin(y * 1.3 + o.seed) * 0.03, y, lean.z * (y / top) + Math.cos(y * 1.7 + o.seed) * 0.03);
  const R = o.trunk;
  const heights = [0, 0.12, 0.38, o.clear * 0.6, o.clear, (o.clear + top) / 2, top];
  wood.tube(heights.map(at), [R * 1.65, R * 1.28, R * 1.05, R * 0.94, R * 0.86, R * 0.5, R * 0.12], 8);

  clumps.forEach(({ c, s }, i) => {
    const reach = Math.hypot(c.x, c.z);
    const y0 = THREE.MathUtils.clamp(c.y - reach * 0.75 - 0.5, o.clear * (0.85 + r() * 0.3), top - 0.6);
    const a = at(y0), out = V(c.x - a.x, 0, c.z - a.z);
    const limbR = R * THREE.MathUtils.clamp(0.62 - (y0 - o.clear) / (top - o.clear) * 0.35, 0.2, 0.6);
    const pts = wood.limb([a, a.clone().addScaledVector(out, 0.3).add(V(0, (c.y - y0) * 0.45, 0)), a.clone().addScaledVector(out, 0.7).add(V(0, (c.y - y0) * 0.82, 0)).addScaledVector(rand3(r), 0.2), c], limbR, 0.025, 4, 4);
    // twigs branching into the mass
    for (let k = 0; k < 2; k++) {
      const from = pts[2 + k];
      const to = c.clone().addScaledVector(rand3(r), s * 0.75);
      wood.limb([from, from.clone().lerp(to, 0.5).add(V(0, 0.2, 0)), to], limbR * 0.3, 0.008, 3, 2);
    }
    // foliage of this mass
    const n = Math.round(o.cards * 0.74 / clumps.length);
    for (let k = 0; k < n; k++) {
      const dir = rand3(r);
      if (dir.lengthSq() > 1) dir.normalize();
      const out2 = V().subVectors(c, centre).normalize();
      const p = c.clone().addScaledVector(dir, s * 0.95);
      const up = dir.clone().multiplyScalar(0.9).addScaledVector(out2, 0.55).add(V(0, 0.15 - (o.weep || 0), 0)).addScaledVector(rand3(r), 0.5);
      const size = o.size * 1.14 * (0.75 + r() * 0.5);
      cards.add(o.cell, p.addScaledVector(up.clone().normalize(), -size * 0.55), up, size, { bend: k % 4 === 0 ? 0.22 : 0 });
    }
    // far version: crossed leaf masses
    for (let k = 0; k < 3; k++) {
      const dir = k === 0 ? V().subVectors(c, centre) : rand3(r);
      const flat = V(dir.x, k === 2 ? 2.5 : 0.2, dir.z).normalize();
      const up = k === 2 ? V(-flat.z, 0.1, flat.x).normalize() : UP.clone().addScaledVector(rand3(r), 0.4).normalize();
      const size = s * 2.75;
      far.add(o.cell + 8, c.clone().addScaledVector(up, -size / 2), up, size, { bend: 0, roll: Math.atan2(dir.x, dir.z) + k * 1.4, shade: 1.06 });
    }
  });
  farTrunk(far, o.cy - o.ry * 0.35, R * 1.1);
  return pack(wood, barkMat, cards, leafMat, far);
}

/* ------------------------------------------------------------------ conifers */

function spruce(barkMat, leafMat) {
  const r = mulberry32(5309);
  const H = 13.4, centre = V(0, 5.6, 0), radius = V(3.2, 8, 3.2);
  const wood = new Wood([0.8, 0.68, 0.6]);
  const cards = new Cards(centre, radius, 2), far = new Cards(centre, radius, 3);
  wood.tube([V(), V(0, 0.15, 0), V(0, 0.5, 0), V(0.04, 4, 0.02), V(-0.02, 9, 0), V(0, H - 0.3, 0)], [0.5, 0.38, 0.31, 0.23, 0.11, 0.015], 10);
  const tiers = 21;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const y = 1.7 + Math.pow(k, 0.95) * (H - 2.9);
    const L = 3.05 * Math.pow(1 - k, 0.85) + 0.45;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + t * 0.93 + (r() - 0.5) * 0.5;
      const out = V(Math.cos(a), 0, Math.sin(a));
      const droop = 0.34 - k * 0.55 + (r() - 0.5) * 0.2;
      const len = L * (0.82 + r() * 0.3);
      const at = (s) => V(out.x * len * s, y - Math.sin(droop) * len * s + 0.18 * len * s * s * s, out.z * len * s);
      if (t % 2 === 0 || i % 2 === 0) wood.tube([V(0, y, 0), at(0.55), at(0.9)], [0.05 * (1 - k) + 0.018, 0.026, 0.006], 3);
      for (const [s, sz] of [[0.04, 0.85], [0.42, 0.7]]) {
        const size = Math.max(0.55, len * sz);
        const along = at(Math.min(1, s + 0.4)).sub(at(s)).normalize();
        cards.add(6, at(s).add(V(0, (r() - 0.5) * 0.12, 0)), along, size, { bend: s > 0.2 ? 0.16 : 0, roll: (r() - 0.5) * 0.6, width: 0.95, shade: s > 0.2 ? 1.12 : 0.9 });
      }
      // a hanging spray under the bough fills the profile when seen from the side
      cards.add(6, at(0.35), out.clone().multiplyScalar(0.7).add(V(0, -0.7, 0)), Math.max(0.5, len * 0.45), { bend: 0, roll: Math.PI / 2 + (r() - 0.5), shade: 0.8 });
    }
  }
  for (let i = 0; i < 4; i++) cards.add(6, V(0, H - 1.35, 0), UP, 1.5, { bend: 0, roll: (i * Math.PI) / 4, width: 0.6 });
  for (let i = 0; i < 4; i++) far.add(6, V(0, 1.1, 0), UP, H - 1.1, { bend: 0, roll: (i * Math.PI) / 4, width: 0.54, shade: 1.05 });
  for (let t = 0; t < 5; t++) {
    const k = t / 5, y = 2.4 + k * 9, L = 3.1 * (1 - k) + 0.4;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + t;
      far.add(14, V(0, y + 0.5, 0), V(Math.cos(a), -0.35, Math.sin(a)), L * 1.15, { bend: 0, roll: 0 });
    }
  }
  farTrunk(far, 3, 0.36);
  return pack(wood, barkMat, cards, leafMat, far);
}

// columnar garden conifer
function cypress(barkMat, leafMat) {
  const r = mulberry32(77);
  const H = 8.2, centre = V(0, 4.1, 0), radius = V(1.5, 4.2, 1.5);
  const wood = new Wood([0.82, 0.68, 0.58]);
  const cards = new Cards(centre, radius, 5), far = new Cards(centre, radius, 6);
  wood.tube([V(), V(0, 0.2, 0), V(0, 3, 0), V(0, 6.6, 0)], [0.3, 0.2, 0.13, 0.02], 8);
  const profile = (k) => 1.45 * Math.sin(Math.PI * (0.16 + 0.82 * Math.pow(k, 0.8))) * (1 - 0.3 * k);
  const n = 360;
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n, a = i * 2.39996;
    const y = 0.45 + k * (H - 1.3), w = profile(k) * (0.75 + r() * 0.35);
    const out = V(Math.cos(a), 0, Math.sin(a));
    const size = 0.8 + r() * 0.4;
    const up = out.clone().multiplyScalar(0.35).add(V(0, 1, 0));
    cards.add(7, out.clone().multiplyScalar(Math.max(0, w - size * 0.42)).add(V(0, y - size * 0.25, 0)), up, size, { bend: 0, roll: (r() - 0.5) * 1.6 });
  }
  for (let i = 0; i < 4; i++) far.add(15, V(0, 0.3, 0), UP, H - 0.3, { bend: 0, roll: (i * Math.PI) / 4, width: 0.42, shade: 1.08 });
  farTrunk(far, 2, 0.22);
  return pack(wood, barkMat, cards, leafMat, far);
}

/* ------------------------------------------------------------------ factory */

export function makeTrees() {
  const bark = barkMaterials();
  const atlas = loadTexture('assets/textures/foliage/trees.png', true, false);
  const leaf = photoLeafMaterial(atlas, { sway: 0.05, alphaTest: 0.4, translucency: 0.75 });
  const fir = photoLeafMaterial(atlas, { sway: 0.025, alphaTest: 0.36, translucency: 0.3 });
  const B = (o) => broadleaf(o, o.birch ? bark.birch : bark.rough, leaf);
  const lime = B({ seed: 1201, cell: 0, cy: 6.9, rx: 3.1, ry: 4.5, taper: 0.45, clumps: 19, clumpR: 1.15, cards: 1100, size: 1.05, trunk: 0.27, clear: 2.5, bark: [0.66, 0.62, 0.55] });
  const sycamore = B({ seed: 417, cell: 1, cy: 6.3, rx: 4.3, ry: 3.8, clumps: 20, clumpR: 1.25, cards: 1100, size: 1.15, trunk: 0.33, clear: 2.3, bark: [0.72, 0.66, 0.58] });
  const ash = B({ seed: 8, cell: 2, cy: 7.3, rx: 3.9, ry: 4.0, clumps: 15, clumpR: 1.05, cards: 850, size: 1.3, trunk: 0.28, clear: 2.9, bark: [0.78, 0.76, 0.68], weep: 0.25 });
  const oak = B({ seed: 93, cell: 4, cy: 5.5, rx: 4.8, ry: 3.3, clumps: 20, clumpR: 1.2, cards: 1050, size: 1.15, trunk: 0.4, clear: 2.0, bark: [0.58, 0.52, 0.44] });
  const birch = B({ seed: 61, cell: 3, cy: 4.9, rx: 1.8, ry: 2.5, clumps: 12, clumpR: 0.82, cards: 520, size: 0.8, trunk: 0.11, clear: 2.1, bark: [1, 1, 1], birch: true, weep: 0.45 });
  const hawthorn = B({ seed: 88, cell: 5, cy: 2.9, rx: 2.0, ry: 1.65, clumps: 12, clumpR: 0.8, cards: 560, size: 0.72, trunk: 0.14, clear: 0.9, bark: [0.55, 0.48, 0.4] });
  const pine = spruce(bark.rough, fir), column = cypress(bark.rough, fir);
  return {
    treeBroadleaf: lime, treeConifer: pine, treeSmall: hawthorn,
    // one list per kind in the map data: broadleaf, conifer, small
    treeSets: [[lime, sycamore, ash, oak], [pine, column], [hawthorn, birch]],
  };
}
