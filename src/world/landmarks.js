// Hand-modelled Navan landmarks. Everything is procedural: no image files, no network requests, no logos.
// Shapes and proportions were read from the openly licensed photos listed in docs/reference/navan-reference-survey.md (facts only, nothing copied).
//
// Local frame used by every builder: +x = to the right when you stand in the street looking at the facade, +y = up, +z = out towards the street.
import * as THREE from 'three';
import { catholicChurch } from './landmark-catholic-church.js';
import { townCentre } from './landmark-town-centre.js';
import { solstice } from './landmark-solstice.js';
import { townHall } from './landmark-town-hall.js';

// ------------------------------------------------------------------------------------------------ registry
const REF = [53.65314795, -6.6841792];                  // origin the reference coordinates below were measured in
const M_DEG = 111320;
// x, z: footprint OBB centre (buildings) or anchor (free), in the REF frame. hw/hd: OBB half size, used to reject neighbours.
const DEFS = [
  { key: 'catholic-church', name: "St Mary's Catholic Church", kind: 'building', x: -130.8, z: 179.3, hw: 29.4, hd: 22.4, radius: 42 },
  { key: 'coi-church', name: "St Mary's Church of Ireland", kind: 'building', x: 43.9, z: 168.2, hw: 15.9, hd: 10.2, radius: 24 },
  { key: 'old-post-office', name: 'The Old Post Office', kind: 'building', x: -162.9, z: 75.0, hw: 17.7, hd: 5.1, radius: 20 },
  { key: 'bank-of-ireland', name: 'Bank of Ireland, 11 Market Square', kind: 'building', x: -11.4, z: -31.8, hw: 21.7, hd: 7.5, radius: 24 },
  { key: 'town-hall', name: 'Navan Town Hall', kind: 'building', x: 53.8, z: -133.3, hw: 11.3, hd: 10.7, radius: 22 },
  { key: 'town-centre', name: 'Navan Town Centre entrance', kind: 'free', x: -186.4, z: -31.4, radius: 40 },
  { key: 'viaduct', name: 'Boyne railway viaduct', kind: 'free', x: 293.2, z: 363.8, radius: 118 },
  { key: 'meath-chronicle', name: 'Meath Chronicle building', kind: 'building', x: 39.1, z: -21.4, hw: 13.8, hd: 7.4, radius: 18 },
  { key: 'newgrange-hotel', name: 'Newgrange Hotel', kind: 'building', x: 113.7, z: 132.4, hw: 42.2, hd: 23.6, radius: 50 },
  { key: 'solstice', name: 'Solstice Arts Centre', kind: 'building', x: -117.8, z: 301.0, hw: 32.9, hd: 16.9, radius: 38 },
  { key: 'boyne-house', name: 'Boyne House', kind: 'building', x: -4.8, z: 115.8, hw: null, hd: null, radius: 18 },
  { key: 'athlumney-castle', name: 'Athlumney Castle', kind: 'building', x: 603.9, z: 321.5, hw: 17.1, hd: 8.8, radius: 24 },
  { key: 'lyric-cinema', name: 'Lyric Cinema', kind: 'building', x: -323.5, z: 181.2, hw: 25, hd: 8.3, radius: 30 },
];
const cache = new WeakMap();
function resolved(worldData) {
  let r = cache.get(worldData); if (r) return r;
  const o = worldData.origin || REF, kR = Math.cos(REF[0] * Math.PI / 180), kO = Math.cos(o[0] * Math.PI / 180);
  r = DEFS.map(d => { const lat = REF[0] - d.z / M_DEG, lon = REF[1] + d.x / (M_DEG * kR); return { ...d, x: (lon - o[1]) * M_DEG * kO, z: -(lat - o[0]) * M_DEG }; });
  cache.set(worldData, r); return r;
}
export function listLandmarks(worldData) { return resolved(worldData).map(({ key, name, x, z, kind, radius }) => ({ key, name, x, z, kind, radius })); }
export function claimBuilding(worldData, cx, cz, hw, hd) {
  for (const d of resolved(worldData)) {
    if (d.kind !== 'building') continue; const dx = cx - d.x, dz = cz - d.z; if (dx > 3 || dx < -3 || dz > 3 || dz < -3) continue;
    if (d.hw && (Math.abs(Math.max(hw, hd) - d.hw) > 2.5 || Math.abs(Math.min(hw, hd) - d.hd) > 2.5)) continue;
    return d.key;
  }
  return null;
}
export function buildLandmark(key, info, opts = {}) {
  const fn = BUILD[key]; if (!fn) throw new Error('unknown landmark ' + key);
  const k = new Kit(); fn(k, info, opts); return k.finish(key);
}

// ------------------------------------------------------------------------------------------------ textures
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NB = (() => { const r = rng(77), a = new Float32Array(4096); for (let i = 0; i < 4096; i++) a[i] = r(); return a; })();
function noise(u, v, f, s = 0) { // periodic value noise, u,v in 0..1, f integer cells per tile
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => NB[((((i % f) + f) % f) * 157 + (((j % f) + f) % f) * 311 + s * 1013) & 4095];
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (u, v, f, s) => noise(u, v, f, s) * 0.5 + noise(u, v, f * 2, s + 1) * 0.3 + noise(u, v, f * 4, s + 2) * 0.2;
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
function bake(fn, bump, S = 512) { // fn(u, v) -> [r, g, b, height]; v runs up the wall
  const c = canvas(S), n = canvas(S), g = c.getContext('2d'), gn = n.getContext('2d'), A = g.createImageData(S, S), B = gn.createImageData(S, S), H = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const p = fn((x + 0.5) / S, 1 - (y + 0.5) / S), i = y * S + x; A.data[i * 4] = p[0]; A.data[i * 4 + 1] = p[1]; A.data[i * 4 + 2] = p[2]; A.data[i * 4 + 3] = 255; H[i] = p[3]; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, dx = (H[y * S + (x + 1) % S] - H[y * S + (x + S - 1) % S]) * bump, dy = (H[((y + S - 1) % S) * S + x] - H[((y + 1) % S) * S + x]) * bump, l = 1 / Math.hypot(dx, dy, 1);
    B.data[i * 4] = 127.5 - dx * l * 127.5; B.data[i * 4 + 1] = 127.5 - dy * l * 127.5; B.data[i * 4 + 2] = 127.5 + l * 127.5; B.data[i * 4 + 3] = 255;
  }
  g.putImageData(A, 0, 0); gn.putImageData(B, 0, 0); return { map: tex(c, true), normalMap: tex(n, false) };
}
// Coursed masonry of any kind: courses = relative heights, len = [min, max] block length in tiles, wob = joint waviness.
function masonry({ seed, courses, len, joint, jointCol, cols, wob = 0, grain = 0.12, stain = 0.15, face = 0.25, bump = 2, bond, size }) {
  const r = rng(seed), sum = courses.reduce((a, b) => a + b, 0), Y = [0]; for (const c of courses) Y.push(Y[Y.length - 1] + c / sum); Y[courses.length] = 1;
  const rows = courses.map((_, i) => {
    const cuts = []; if (bond) { const n = bond, off = (i % 2) * 0.5; for (let k = 0; k < n; k++) cuts.push(((k + off) / n) % 1); cuts.sort((a, b) => a - b); }
    else { let x = r() * len[1]; const x0 = x; cuts.push(x); while (x < 1 + x0 - len[0] * 1.5) { x += len[0] + r() * (len[1] - len[0]); if (x < 1 + x0 - len[0] * 0.8) cuts.push(x); } }
    return cuts.map((c, k) => { const e = k + 1 < cuts.length ? cuts[k + 1] : cuts[0] + 1; const q = cols[Math.floor(r() * cols.length)], v = 0.88 + r() * 0.24; return { a: c, b: e, c: [q[0] * v, q[1] * v, q[2] * v], h: r() }; });
  });
  return bake((u, v) => {
    const uu = u + (wob ? (noise(u, v, 9, 3) - 0.5) * wob : 0), vv = (((v + (wob ? (noise(u, v, 7, 5) - 0.5) * wob : 0)) % 1) + 1) % 1;
    let c = 0; while (c < courses.length - 1 && vv >= Y[c + 1]) c++; const row = rows[c]; let x = ((uu % 1) + 1) % 1; if (x < row[0].a) x += 1; let b = row[row.length - 1]; for (const q of row) if (x >= q.a && x < q.b) { b = q; break; }
    const d = Math.min(x - b.a, b.b - x, vv - Y[c], Y[c + 1] - vv), t = Math.max(0, Math.min(1, d / joint - 0.35)), s = t * t * (3 - 2 * t);
    const g = 1 + (fbm(u, v, 48, 7) - 0.5) * grain * 2 + (fbm(u, v, 5, 11) - 0.5) * stain * 2, e = Math.min(1, d / (joint * 4)), sh = (0.86 + 0.14 * e) * g;
    const j = 0.9 + noise(u, v, 60, 2) * 0.2; const col = i => jointCol[i] * j * (1 - s) + b.c[i] * sh * s;
    return [col(0), col(1), col(2), s * (0.6 + b.h * 0.25) + s * fbm(u, v, 24, 13) * face + e * 0.12];
  }, bump, size);
}
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const TEX = {
  ashlar: [2.4, () => masonry({ seed: 3, courses: rep(8, () => 1), len: [0.2, 0.34], joint: 0.0035, jointCol: [156, 152, 144], cols: [[204, 200, 191], [197, 193, 185], [209, 204, 194], [190, 187, 180]], grain: 0.12, stain: 0.16, face: 0.18, bump: 1.6 })],
  rubble: [3.0, () => masonry({ seed: 9, courses: [5, 3, 6, 4, 3, 7, 4, 5, 3, 6, 4, 5, 3, 5, 6, 4], len: [0.09, 0.27], joint: 0.0052, jointCol: [172, 166, 153], cols: [[190, 186, 176], [176, 173, 165], [198, 188, 168], [162, 160, 154], [202, 193, 172], [184, 182, 175], [170, 162, 148]], wob: 0.012, grain: 0.2, stain: 0.16, face: 0.7, bump: 3.2 })],
  // squared, coursed rubble with dark open joints (long thin stones, strong tone changes from stone to stone)
  squared: [2.9, () => masonry({ size: 1024, seed: 57, courses: [5, 8, 4, 6, 9, 5, 7, 4, 8, 6, 5, 9, 4, 7, 5, 8, 6, 4, 9, 5, 6, 8], len: [0.05, 0.19], joint: 0.0026, jointCol: [104, 99, 90], cols: [[182, 176, 163], [168, 162, 149], [196, 190, 177], [148, 143, 133], [186, 174, 151], [174, 171, 163], [154, 144, 127], [201, 196, 186], [162, 158, 152]], wob: 0.005, grain: 0.26, stain: 0.16, face: 0.9, bump: 3 })],
  // pale thin-jointed limestone cladding
  cladding: [2.4, () => masonry({ seed: 71, courses: rep(9, () => 1), len: [0.16, 0.26], joint: 0.0026, jointCol: [186, 178, 162], cols: [[226, 218, 200], [220, 211, 192], [231, 224, 208], [214, 206, 188]], grain: 0.13, stain: 0.2, face: 0.35, bump: 1.4 })],
  // big dressed blocks for piers and plinths
  block: [2.7, () => masonry({ seed: 63, courses: rep(6, () => 1), len: [0.24, 0.5], joint: 0.0034, jointCol: [120, 118, 113], cols: [[196, 194, 188], [178, 177, 173], [208, 205, 197], [165, 165, 163], [188, 184, 175]], grain: 0.2, stain: 0.2, face: 0.3, bump: 1.8 })],
  // carved overlapping-circle pattern
  diaper: [1.6, () => bake((u, v) => { const n = 5, f = (a, b) => { const x = ((a * n) % 1 + 1) % 1 - 0.5, y = ((b * n) % 1 + 1) % 1 - 0.5; return Math.abs(Math.hypot(x, y) - 0.46); }, d = Math.min(f(u, v), f(u + 0.1, v + 0.1)), h = Math.max(0, 1 - d / 0.09), g = (0.72 + 0.28 * h) * (0.9 + fbm(u, v, 12, 4) * 0.2); return [206 * g, 200 * g, 192 * g, h]; }, 2.5)],
  rock: [3.6, () => masonry({ seed: 21, courses: rep(9, () => 1), len: [0.16, 0.27], joint: 0.0055, jointCol: [66, 64, 60], cols: [[98, 97, 93], [86, 85, 83], [110, 107, 100], [76, 76, 75], [104, 99, 90]], wob: 0.005, grain: 0.25, stain: 0.4, face: 1.3, bump: 4 })],
  brick: [1.35, () => masonry({ seed: 5, courses: rep(18, () => 1), len: [0.1, 0.2], bond: 6, joint: 0.0062, jointCol: [172, 146, 126], cols: [[184, 88, 56], [176, 82, 53], [191, 95, 62], [168, 77, 51], [181, 90, 62]], grain: 0.16, stain: 0.1, face: 0.2, bump: 1.6 })],
  slate: [2.4, () => { const r = rng(31), n = 12, m = 9, tone = rep(n * m, () => 0.82 + r() * 0.36); return bake((u, v) => { const y = v * n, c = Math.floor(y), fy = y - c, x = u * m + (c % 2) * 0.5, b = ((Math.floor(x) % m) + m) % m, fx = x - Math.floor(x), t = tone[c * m + b], gap = Math.min(fx, 1 - fx) < 0.018 ? 0.5 : 1, lip = fy < 0.07 ? 0.55 : 1, g = t * gap * lip * (0.9 + fbm(u, v, 30, 4) * 0.2), ms = Math.max(0, fbm(u, v, 5, 17) - 0.55) * 0.6; return [84 * g + 30 * ms, 88 * g + 32 * ms, 94 * g + 8 * ms, (1 - fy) * 0.8 * gap + t * 0.2]; }, 2); }],
  render: [3.0, () => bake((u, v) => { const s = 226 + (fbm(u, v, 4, 6) - 0.5) * 26 + (noise(u, v, 150, 8) - 0.5) * 16; return [s, s, s * 0.99, noise(u, v, 128, 9) * 0.35 + fbm(u, v, 30, 3) * 0.3]; }, 1)],
  copper: [2.0, () => bake((u, v) => { const seam = Math.min((u * 4) % 1, 1 - (u * 4) % 1) < 0.05, s = 0.8 + fbm(u, v, 8, 2) * 0.4, b = Math.max(0, noise(u, v * 0.99, 12, 5) - 0.62); return [(104 - b * 60) * s, (164 - b * 160) * s, (142 - b * 150) * s, seam ? 1 : 0]; }, 1.4)],
};
const texOf = {}; const M = {};
const metres = n => (TEX[n] ? TEX[n][0] : 1);
function windowAtlas() { // four 512 px cells: 0 sash with curtains, 1 leaded church glass, 2 shop glass, 3 curtain-wall glass
  const c = canvas(1024), e = canvas(1024), g = c.getContext('2d'), h = e.getContext('2d'), r = rng(12); h.fillStyle = '#000'; h.fillRect(0, 0, 1024, 1024);
  const cell = (i, fn) => { const x = (i % 2) * 512, y = (i >> 1) * 512; for (const q of [g, h]) { q.save(); q.beginPath(); q.rect(x, y, 512, 512); q.clip(); q.translate(x, y); } fn(); g.restore(); h.restore(); };
  const grad = (q, a, b, m) => { const l = q.createLinearGradient(0, 0, 90, 512); l.addColorStop(0, a); if (m) l.addColorStop(0.45, m); l.addColorStop(1, b); q.fillStyle = l; q.fillRect(0, 0, 512, 512); };
  cell(0, () => { grad(g, '#8fa3b1', '#27313a', '#3f4d58'); g.fillStyle = 'rgba(232,230,222,.5)'; g.fillRect(0, 0, 90, 512); g.fillRect(422, 0, 90, 512); g.fillStyle = 'rgba(232,230,222,.34)'; g.fillRect(0, 0, 512, 170); for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(20,24,30,${0.04 + r() * 0.08})`; g.fillRect(i * 20 + r() * 9, 0, 5, 512); } grad(h, '#ffd9a0', '#c98a4a'); h.fillStyle = 'rgba(90,50,20,.45)'; h.fillRect(0, 0, 90, 512); h.fillRect(422, 0, 90, 512); });
  cell(1, () => { g.fillStyle = '#22272b'; g.fillRect(0, 0, 512, 512); const P = ['#8fa9b8', '#7f98a8', '#9db4bf', '#6f8898', '#a9b8b4', '#8c9fb4', '#7d93a0', '#93a5a0', '#b0a98c', '#8b7f94'], Q = ['#e8b765', '#d99a4c', '#f0cf8a', '#c97f4a', '#9fb0c8', '#d88a5a']; for (let y = 0; y < 512; y += 21.33) for (let x = 0; x < 512; x += 16) { g.fillStyle = P[Math.floor(r() * r() * P.length)]; g.fillRect(x + 1, y + 1, 14, 19.3); h.fillStyle = Q[Math.floor(r() * Q.length)]; h.fillRect(x + 1, y + 1, 14, 19.3); } });
  cell(2, () => { grad(g, '#58666e', '#15191c', '#23292e'); for (let i = 0; i < 26; i++) { g.fillStyle = ['rgba(196,160,110,.22)', 'rgba(150,160,165,.18)', 'rgba(90,60,40,.3)'][i % 3]; const w = 20 + r() * 70; g.fillRect(r() * 480, 250 + r() * 180, w, 30 + r() * 120); } g.fillStyle = 'rgba(190,210,222,.13)'; g.beginPath(); g.moveTo(60, 0); g.lineTo(230, 0); g.lineTo(60, 512); g.lineTo(-90, 512); g.fill(); grad(h, '#ffe9c4', '#b98a55', '#ffdba2'); });
  cell(3, () => { grad(g, '#a9bcc6', '#3d4d55', '#6f8791'); for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(235,242,246,${r() * 0.16})`; g.beginPath(); g.ellipse(r() * 512, r() * 260, 60 + r() * 120, 14 + r() * 30, 0, 0, 7); g.fill(); } grad(h, '#8d7a58', '#e2bd80', '#b59a68'); });
  const a = new THREE.CanvasTexture(c), b = new THREE.CanvasTexture(e); a.colorSpace = b.colorSpace = THREE.SRGBColorSpace; a.anisotropy = 8; return { map: a, emissiveMap: b };
}
function mat(name) {
  if (M[name]) return M[name]; let m;
  if (name === 'window') { m = new THREE.MeshStandardMaterial({ ...windowAtlas(), vertexColors: true, roughness: 0.12, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0 }); m.name = 'lm-window'; return M[name] = m; }
  if (name === 'paint') m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  else if (name === 'metal') m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.6 });
  else { const t = texOf[name] || (texOf[name] = TEX[name][1]()); m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, vertexColors: true, roughness: name === 'slate' ? 0.72 : name === 'copper' ? 0.6 : 0.92, metalness: 0 }); }
  m.name = 'lm-' + name; return M[name] = m;
}

// ------------------------------------------------------------------------------------------------ geometry kit
const colCache = {}; const C = (c, f = 1) => { if (Array.isArray(c)) return f === 1 ? c : [c[0] * f, c[1] * f, c[2] * f]; const a = colCache[c] || (colCache[c] = (() => { const q = new THREE.Color(c); return [q.r, q.g, q.b]; })()); return f === 1 ? a : [a[0] * f, a[1] * f, a[2] * f]; };
const W1 = [1, 1, 1];
class Kit {
  constructor() { this.b = {}; this.signs = []; this.boxes = []; this.cyl = []; this.lights = []; this.frame(0, 0, 0, 1); }
  frame(ox, oz, nx, nz) { this.f = { ox, oz, nx, nz }; return this; }              // nx,nz = facade outward normal
  at(x, z) { const f = this.f; return [f.ox + f.nz * x + f.nx * z, f.oz - f.nx * x + f.nz * z]; }
  loc(wx, wz) { const f = this.f, dx = wx - f.ox, dz = wz - f.oz; return [dx * f.nz - dz * f.nx, dx * f.nx + dz * f.nz]; }
  sub(x, z, nx, nz, fn) { const f = this.f, [ox, oz] = this.at(x, z); this.frame(ox, oz, f.nz * nx + f.nx * nz, -f.nx * nx + f.nz * nz); fn(this); this.f = f; }
  sides(x, z, hw, hd, fn, which = 'frbl') { const D = { f: [0, 1, hd, hw], r: [1, 0, hw, hd], b: [0, -1, hd, hw], l: [-1, 0, hw, hd] }; for (const c of which) { const [nx, nz, off, half] = D[c]; this.sub(x + nx * off, z + nz * off, nx, nz, () => fn(half, c)); } }
  buf(m) { return this.b[m] || (this.b[m] = { p: [], n: [], t: [], c: [], i: [] }); }
  vert(B, x, y, z, nx, ny, nz, u, v, c) { const f = this.f; B.p.push(f.ox + f.nz * x + f.nx * z, y, f.oz - f.nx * x + f.nz * z); B.n.push(f.nz * nx + f.nx * nz, ny, -f.nx * nx + f.nz * nz); B.t.push(u, v); B.c.push(c[0], c[1], c[2]); return B.p.length / 3 - 1; }
  // planar convex polygon, counter-clockwise seen from outside
  poly(m, P, tint = W1, up = false) {
    let nx = 0, ny = 0, nz = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const l = Math.hypot(nx, ny, nz); if (l < 1e-7) return; nx /= l; ny /= l; nz /= l; if ((up === true && ny < 0) || (up === 'd' && ny > 0)) { P = P.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    let tx = nz, tz = -nx; const tl = Math.hypot(tx, tz); if (tl < 1e-3) { tx = 1; tz = 0; } else { tx /= tl; tz /= tl; } const bx = ny * tz, by = nz * tx - nx * tz, bz = -ny * tx, s = 1 / metres(m), c = C(tint), B = this.buf(m), i0 = B.p.length / 3;
    for (const p of P) this.vert(B, p[0], p[1], p[2], nx, ny, nz, (p[0] * tx + p[2] * tz) * s, (p[0] * bx + p[1] * by + p[2] * bz) * s, c); for (let i = 2; i < P.length; i++) B.i.push(i0, i0 + i - 1, i0 + i);
  }
  box(m, x0, x1, y0, y1, z0, z1, tint = W1, f = 'frltb') {
    if (f.includes('f')) this.poly(m, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], tint); if (f.includes('k')) this.poly(m, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], tint);
    if (f.includes('r')) this.poly(m, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], tint); if (f.includes('l')) this.poly(m, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], tint);
    if (f.includes('t')) this.poly(m, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], tint); if (f.includes('b')) this.poly(m, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], tint);
  }
  boxc(m, x, z, hw, hd, y0, y1, tint, f = 'frltk') { this.box(m, x - hw, x + hw, y0, y1, z - hd, z + hd, tint, f); }
  // flat shape with holes in the plane z, facing +z (dir 1) or -z (dir -1)
  shape(m, out, holes, z, tint = W1, dir = 1, uvf = null) {
    const V = a => a.map(p => new THREE.Vector2(p[0], p[1])), tr = THREE.ShapeUtils.triangulateShape(V(out), holes.map(V)), all = out.concat(...holes), B = this.buf(m), i0 = B.p.length / 3, s = 1 / metres(m), c = C(tint);
    for (const p of all) { const q = uvf ? uvf(p[0], p[1]) : [p[0] * s * dir, p[1] * s]; this.vert(B, p[0], p[1], z, 0, 0, dir, q[0], q[1], c); }
    for (const [a, b, d] of tr) { const A = all[a], Bb = all[b], D = all[d], cr = (Bb[0] - A[0]) * (D[1] - A[1]) - (Bb[1] - A[1]) * (D[0] - A[0]); if (Math.abs(cr) < 1e-9) continue; if (cr * dir > 0) B.i.push(i0 + a, i0 + b, i0 + d); else B.i.push(i0 + a, i0 + d, i0 + b); }
  }
  glass(pts, z, cell = 0, tint = W1, span = 0) { // glass pane in the window atlas; span = metres that one atlas cell covers (0 = stretch to fit)
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const sx = Math.max(span, x1 - x0), sy = Math.max(span, y1 - y0), cu = (cell % 2) * 0.5, cv = cell < 2 ? 0.5 : 0; this.shape('window', pts, [], z, tint, 1, (x, y) => [cu + 0.004 + (x - x0) / sx * 0.492, cv + 0.004 + (y - y0) / sy * 0.492]);
  }
  // moulding that follows a polyline (counter-clockwise round an opening): w > 0 grows outwards, w < 0 inwards
  ring(m, pts, closed, w, z0, z1, tint = W1, inner = false) {
    const n = pts.length, O = pts.map((p, i) => { const a = closed || i > 0 ? pts[(i + n - 1) % n] : null, b = closed || i < n - 1 ? pts[(i + 1) % n] : null; let ax = 0, ay = 0, bx = 0, by = 0; if (a) { const l = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1; ax = (p[1] - a[1]) / l; ay = -(p[0] - a[0]) / l; } if (b) { const l = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1; bx = (b[1] - p[1]) / l; by = -(b[0] - p[0]) / l; } let x = ax + bx, y = ay + by; const l = Math.hypot(x, y) || 1; x /= l; y /= l; const d = a && b ? Math.max(0.4, x * ax + y * ay) : 1; return [p[0] + x * w / d, p[1] + y * w / d]; });
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n; let a = pts[i], b = pts[j], c = O[j], d = O[i]; if (w < 0) { [a, d] = [d, a]; [b, c] = [c, b]; }
      this.poly(m, [[d[0], d[1], z1], [c[0], c[1], z1], [b[0], b[1], z1], [a[0], a[1], z1]], tint);
      if (z1 > z0) { this.poly(m, [[d[0], d[1], z0], [c[0], c[1], z0], [c[0], c[1], z1], [d[0], d[1], z1]], tint); if (inner) this.poly(m, [[a[0], a[1], z1], [b[0], b[1], z1], [b[0], b[1], z0], [a[0], a[1], z0]], tint); }
    }
  }
  // wall with real openings: reveals, frames, glazing bars, sills and surrounds. o = { z, tint, back, rev, revTint }
  wall(m, out, ops = [], o = {}) {
    const z = o.z || 0, pts = ops.map(q => q.pts || (q.pts = outline(q))); this.shape(m, out, pts, z, o.tint || W1); if (o.back) this.shape(m, out, [], z - o.back, o.tint || W1, -1);
    ops.forEach((q, qi) => {
      const P = pts[qi], d = q.depth ?? 0.22, zi = z - d, rm = q.rev || o.rev || m, rt = q.revTint || o.revTint || o.tint || W1;
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; this.poly(rm, [[a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], zi], [a[0], a[1], zi]], rt); }
      if (q.sur) { const s = q.sur; this.ring(s.m || 'ashlar', q.k === 'circle' || s.all ? P : [...P.slice(1), P[0]], q.k === 'circle' || !!s.all, s.w, z, z + (s.out ?? 0.05), s.tint || W1); }
      if (q.sill) { const s = q.sill; this.box(s.m || 'ashlar', q.cx - q.w / 2 - 0.12, q.cx + q.w / 2 + 0.12, q.y0 - (s.h || 0.14), q.y0, z - 0.02, z + (s.out || 0.1), s.tint || W1); }
      if (q.fill === 'win' || q.fill === undefined) this.glaze(P, zi, q);
      else if (q.fill === 'door') this.door(q, zi);
      else if (q.fill === 'dark') this.shape('paint', P, [], zi, q.col || '#14161a');
    });
  }
  glaze(P, z, q) {
    this.glass(P, z, q.cell || 0, q.gt || W1, q.span || 0); if (q.fr === null) return; const fr = q.fr || '#e9e7e0', fw = q.fw ?? 0.07, b = (q.bw ?? 0.035) / 2; if (fw) this.ring('paint', P, true, -fw, z, z + 0.06, fr, true);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const nx = q.nx || 1, ny = q.ny || 1; for (let i = 1; i < nx; i++) { const x = x0 + (x1 - x0) * i / nx, s = cross(P, 0, x); if (s) this.box('paint', x - b, x + b, s[0], s[1], z, z + 0.04, fr, 'flr'); }
    const top = q.barTop || y1; for (let i = 1; i < ny; i++) { const y = y0 + (top - y0) * i / ny, bb = q.sash && i === ny / 2 ? b * 2.2 : b, s = cross(P, 1, y); if (s) this.box('paint', s[0], s[1], y - bb, y + bb, z, z + (q.sash && i === ny / 2 ? 0.07 : 0.045), fr, 'ftb'); }
  }
  door(q, z) {
    const c = q.col || '#a01c22', x0 = q.cx - q.w / 2, x1 = q.cx + q.w / 2, ys = q.y0 + q.h, dk = C(c, 0.62), lt = C(c, 1.12);
    if (q.tym) { this.shape(q.tymM || 'ashlar', q.pts.slice(1).concat([q.pts[0]]).filter(p => p[1] >= ys - 1e-3), [], z + 0.03, q.tym); this.box('ashlar', x0, x1, ys - 0.16, ys + 0.04, z, z + 0.12, q.lint || W1, 'fbt'); }
    else if (q.fan) { const P = q.pts.filter(p => p[1] >= ys - 1e-3); this.glass(P, z + 0.01, 0); this.ring('paint', P, true, -0.07, z, z + 0.06, q.fan === true ? '#eee' : q.fan, true); }
    const yt = q.tym ? ys - 0.16 : ys; if (q.tym || q.fan || q.k === 'flat') this.box('paint', x0, x1, q.y0, yt, z, z + 0.02, c, 'f'); else this.shape('paint', q.pts, [], z + 0.02, c);
    const leaves = q.leaves || 2, L = (x1 - x0) / leaves; for (let i = 0; i < leaves; i++) { const a = x0 + L * i + 0.1, b = x0 + L * (i + 1) - 0.1, H = yt - q.y0; for (const [u, v] of q.panels || [[0.06, 0.36], [0.42, 0.68], [0.74, 0.95]]) { this.box('paint', a, b, q.y0 + H * u, q.y0 + H * v, z + 0.02, z + 0.045, lt, 'flrtb'); this.box('paint', a + 0.06, b - 0.06, q.y0 + H * u + 0.06, q.y0 + H * v - 0.06, z + 0.045, z + 0.05, c, 'f'); } if (i) this.box('paint', x0 + L * i - 0.012, x0 + L * i + 0.012, q.y0, yt, z + 0.02, z + 0.052, dk, 'flr'); }
    this.boxc('metal', (x0 + x1) / 2 + (leaves > 1 ? 0.09 : L / 2 - 0.12), z + 0.08, 0.03, 0.03, q.y0 + 1.0, q.y0 + 1.12, '#c9a552');
  }
  // turned shape: prof = [[r, y], ...] bottom to top. flat = faceted (square spires, octagonal pots)
  lathe(m, x, z, prof, seg = 12, tint = W1, flat = false, rot = 0, a0 = 0, a1 = Math.PI * 2) {
    const s = 1 / metres(m), c = C(tint), full = a1 - a0 > 6.28; const A = i => a0 + (a1 - a0) * i / seg + rot;
    if (flat) { for (let j = 0; j < prof.length - 1; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1]; for (let i = 0; i < seg; i++) { const a = A(i), b = A(i + 1), P = [[x + Math.sin(a) * r0, y0, z + Math.cos(a) * r0], [x + Math.sin(b) * r0, y0, z + Math.cos(b) * r0], [x + Math.sin(b) * r1, y1, z + Math.cos(b) * r1], [x + Math.sin(a) * r1, y1, z + Math.cos(a) * r1]]; if (r1 < 1e-4) P.pop(); if (r0 < 1e-4) P.shift(); this.poly(m, P, tint); } } return; }
    const B = this.buf(m), i0 = B.p.length / 3, rm = Math.max(...prof.map(p => p[0])); let v = 0; const n = prof.length;
    for (let j = 0; j < n - 1; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = -(r1 - r0) / l, b0 = B.p.length / 3; for (let i = 0; i <= seg; i++) { const a = A(i), sn = Math.sin(a), cs = Math.cos(a), u = (a - rot) * rm * s; this.vert(B, x + sn * r0, y0, z + cs * r0, sn * nr, ny, cs * nr, u, v * s, c); this.vert(B, x + sn * r1, y1, z + cs * r1, sn * nr, ny, cs * nr, u, (v + l) * s, c); } for (let i = 0; i < seg; i++) { const q = b0 + i * 2; if (r0 > 1e-4) B.i.push(q, q + 2, q + 3); if (r1 > 1e-4) B.i.push(q, q + 3, q + 1); } v += l; }
  }
  ball(m, x, y, z, r, tint, seg = 10) { this.lathe(m, x, z, rep(7, i => { const a = -Math.PI / 2 + Math.PI * i / 6; return [Math.max(0, Math.cos(a) * r), y + Math.sin(a) * r]; }), seg, tint); }
  pyr(m, x, z, hw, y0, y1, tint, top = 0) { this.lathe(m, x, z, [[hw * Math.SQRT2, y0], [top * Math.SQRT2, y1]], 4, tint, true, Math.PI / 4); }
  rod(m, a, b, r, tint) { // thin square bar between two points
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1; d.forEach((_, i) => { d[i] /= l; }); const h = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]]; const ul = Math.hypot(...u); u = u.map(q => q / ul); const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const Q = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([p, q]) => [0, 1, 2].map(i => (u[i] * p + v[i] * q) * r)); for (let i = 0; i < 4; i++) { const p = Q[i], q = Q[(i + 1) % 4]; this.poly(m, [[a[0] + p[0], a[1] + p[1], a[2] + p[2]], [a[0] + q[0], a[1] + q[1], a[2] + q[2]], [b[0] + q[0], b[1] + q[1], b[2] + q[2]], [b[0] + p[0], b[1] + p[1], b[2] + p[2]]], tint); }
  }
  quoins(m, x, dir, y0, y1, z, tint, h = 0.36, a = 0.62, b = 0.36, out = 0.035) { // alternating blocks at a wall end; dir = +1 when the blocks run to the right of x
    const n = Math.max(1, Math.round((y1 - y0) / h)), s = (y1 - y0) / n; for (let i = 0; i < n; i++) { const w = i % 2 ? b : a, x0 = dir > 0 ? x : x - w, x1 = dir > 0 ? x + w : x; this.box(m, x0, x1, y0 + i * s + 0.012, y0 + (i + 1) * s - 0.012, z, z + out, tint, dir > 0 ? 'frt' : 'flt'); }
  }
  gable(x0, x1, z0, z1, yE, yR, axis = 'z', ov = 0.3, og = 0, tint = W1, m = 'slate') { // double-pitched roof. axis = ridge direction
    const X = axis === 'x', a0 = X ? z0 : x0, a1 = X ? z1 : x1, b0 = (X ? x0 : z0) - og, b1 = (X ? x1 : z1) + og, mid = (a0 + a1) / 2, sl = (yR - yE) / (mid - a0), P = (a, y, b) => X ? [b, y, a] : [a, y, b], yo = yE - ov * sl;
    for (const s of [-1, 1]) { const e = s < 0 ? a0 - ov : a1 + ov; this.poly(m, [P(e, yo, b0), P(e, yo, b1), P(mid, yR, b1), P(mid, yR, b0)], tint, true); this.poly('paint', [P(e, yo - 0.02, b0), P(e, yo - 0.02, b1), P(s < 0 ? a0 : a1, yo - 0.02, b1), P(s < 0 ? a0 : a1, yo - 0.02, b0)], '#3a3a38', 'd'); const g0 = P(e - 0.06, yo - 0.12, b0), g1 = P(e + 0.06, yo + 0.02, b1); this.box('paint', Math.min(g0[0], g1[0]), Math.max(g0[0], g1[0]), g0[1], g1[1], Math.min(g0[2], g1[2]), Math.max(g0[2], g1[2]), '#1d1f20', 'frltbk'); }
    const r0 = P(mid - 0.1, yR - 0.06, b0), r1 = P(mid + 0.1, yR + 0.08, b1); this.box(m, Math.min(r0[0], r1[0]), Math.max(r0[0], r1[0]), r0[1], r1[1], Math.min(r0[2], r1[2]), Math.max(r0[2], r1[2]), C(tint, 0.8), 'frltk');
  }
  hip(x0, x1, z0, z1, yE, rise, ov = 0.35, tint = W1, m = 'slate', gutter = '#1d1f20') {
    x0 -= ov; x1 += ov; z0 -= ov; z1 += ov; const w = x1 - x0, d = z1 - z0, h = Math.min(w, d) / 2, y = yE + rise, A = w >= d ? [x0 + h, (z0 + z1) / 2] : [(x0 + x1) / 2, z0 + h], B = w >= d ? [x1 - h, (z0 + z1) / 2] : [(x0 + x1) / 2, z1 - h], a = [A[0], y, A[1]], b = [B[0], y, B[1]], c = [[x0, yE, z0], [x1, yE, z0], [x1, yE, z1], [x0, yE, z1]];
    if (w >= d) { this.poly(m, [c[3], c[2], b, a], tint, true); this.poly(m, [c[1], c[0], a, b], tint, true); this.poly(m, [c[2], c[1], b], tint, true); this.poly(m, [c[0], c[3], a], tint, true); } else { this.poly(m, [c[3], c[2], b], tint, true); this.poly(m, [c[1], c[0], a], tint, true); this.poly(m, [c[2], c[1], a, b], tint, true); this.poly(m, [c[0], c[3], b, a], tint, true); }
    if (gutter) { this.box('paint', x0, x1, yE - 0.14, yE + 0.01, z0, z1, gutter, 'frlkb'); }
    for (const [p, q] of [[c[0], a], [c[3], w >= d ? a : b], [c[1], w >= d ? b : a], [c[2], b], [a, b]]) if (Math.hypot(p[0] - q[0], p[2] - q[2]) > 0.05) this.rod(m, p, q, 0.07, C(tint, 0.75));
  }
  chimney(x, z, hw, hd, y0, y1, m = 'brick', tint = W1, pots = 2, potTint = '#b5613c') {
    this.boxc(m, x, z, hw, hd, y0, y1 - 0.3, tint); this.boxc(m, x, z, hw + 0.06, hd + 0.06, y1 - 0.3, y1 - 0.16, tint, 'frltkb'); this.boxc('ashlar', x, z, hw + 0.1, hd + 0.1, y1 - 0.16, y1, C('#a8a49a'), 'frltkb');
    for (let i = 0; i < pots; i++) { const t = pots > 1 ? (i / (pots - 1) - 0.5) * 1.5 : 0, px = hw >= hd ? x + t * (hw - 0.12) : x, pz = hw >= hd ? z : z + t * (hd - 0.12); this.lathe('paint', px, pz, [[0.13, y1], [0.1, y1 + 0.42], [0.13, y1 + 0.44], [0.12, y1 + 0.5], [0.0, y1 + 0.5]], 8, potTint); }
  }
  // vertical walls round a local polygon [[x, z], ...] with a flat or no roof. win = { y: [sill heights], w, h, step, ... }
  prism(m, P, y0, y1, { tint = W1, cap = 'render', capTint = '#5a5c5c', skip = [], win = null, inset = 0.25, cope = null } = {}) {
    let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } if (a > 0) { P = P.slice().reverse(); skip = skip.map(i => (2 * P.length - 2 - i) % P.length); }
    // after this the ring is clockwise in (x, z), i.e. the outside is on the right of each edge
    for (let i = 0; i < P.length; i++) {
      if (skip.includes(i)) continue; const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.05) continue; const nx = -(q[1] - p[1]) / L, nz = (q[0] - p[0]) / L;
      this.sub((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, nx, nz, () => { const ops = []; if (win && L > (win.min || 4)) { const n = Math.max(1, Math.round(L / win.step)); for (const y of win.y) for (let j = 0; j < n; j++) ops.push({ k: 'flat', cx: (j + 0.5) / n * L - L / 2, y0: y, w: win.w, h: win.h, sill: { tint: win.sillTint }, ny: 4, nx: 2, sash: true, ...win.o }); } this.wall(m, rect(-L / 2, L / 2, y0, y1), ops, { tint }); if (cope) this.box('ashlar', -L / 2 - 0.05, L / 2 + 0.05, y1 - 0.02, y1 + 0.16, -0.3, 0.08, cope, 'frltk'); });
    }
    if (cap) { const V = P.map(p => new THREE.Vector2(p[0], p[1])); for (const t of THREE.ShapeUtils.triangulateShape(V, [])) this.poly(cap, t.map(i => [P[i][0], y1 - (cope ? inset : 0), P[i][1]]), capTint, true); }
  }
  railing(a, b, { y = 0, h = 1.1, step = 0.14, post = 2, tint = '#17191b', spear = false, r = 0.011 } = {}) { // iron railings between local points [x, z]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), P = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n = Math.max(1, Math.round(L / step)), np = Math.max(1, Math.round(L / post));
    for (const yy of [y + 0.12, y + h - (spear ? 0.14 : 0)]) this.rod('paint', [a[0], yy, a[1]], [b[0], yy, b[1]], 0.02, tint);
    if (step) for (let i = 1; i < n; i++) { const p = P(i / n); this.rod('paint', [p[0], y + 0.1, p[1]], [p[0], y + h, p[1]], r, tint); }
    for (let i = 0; i <= np; i++) { const p = P(i / np); this.rod('paint', [p[0], y, p[1]], [p[0], y + h + 0.05, p[1]], 0.035, tint); this.pyr('paint', p[0], p[1], 0.05, y + h + 0.05, y + h + 0.16, tint); }
  }
  cross(m, x, y, z, h, tint, ringed = false) { const t = h * 0.075; this.box(m, x - t, x + t, y, y + h, z - t, z + t, tint, 'frltkb'); const cy = y + h * 0.66, a = h * 0.3; this.box(m, x - a, x + a, cy - t, cy + t, z - t * 0.9, z + t * 0.9, tint, 'frltkb'); if (ringed) { const c = circle(x, cy, h * 0.2, 12); this.ring(m, c, true, h * 0.05, z - t * 0.6, z + t * 0.6, tint, true); this.sub(x, z, 0, -1, () => this.ring(m, circle(0, cy, h * 0.2, 12), true, h * 0.05, -t * 0.6, t * 0.6, tint)); } }
  sign(text, x, y, z, w, h, o = {}) { const P = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]].map(p => { const [a, b] = this.at(p[0], z); return [a, p[1], b]; }); this.signs.push({ text, P, w, h, n: [this.f.nx, 0, this.f.nz], ...o }); }
  signArc(text, x, z, r, a0, a1, y, h, o = {}) { const w = (a1 - a0) * r, n = 20, Q = rep(n + 1, i => { const a = a0 + (a1 - a0) * i / n, [px, pz] = this.at(x + Math.sin(a) * r, z + Math.cos(a) * r), [qx, qz] = this.at(x + Math.sin(a) * (r + 1), z + Math.cos(a) * (r + 1)); return { px, pz, nx: qx - px, nz: qz - pz, t: i / n }; }); this.signs.push({ text, arc: Q, y, w, h, ...o }); }
  collide(x0, x1, z0, z1, h) { const [cx, cz] = this.at((x0 + x1) / 2, (z0 + z1) / 2); this.boxes.push([cx, cz, (x1 - x0) / 2, (z1 - z0) / 2, Math.atan2(-this.f.nx, this.f.nz), h]); }
  collideCyl(x, z, r, h) { const [a, b] = this.at(x, z); this.cyl.push([a, b, r, h]); }
  light(x, y, z) { const [a, b] = this.at(x, z); this.lights.push([a, y, b]); }
  finish(key) {
    const group = new THREE.Group(); group.name = 'landmark_' + key; const add = (g, m, cast) => { const q = new THREE.Mesh(g, m); q.castShadow = cast; q.receiveShadow = true; q.matrixAutoUpdate = false; q.name = m.name; group.add(q); };
    for (const n in this.b) { const B = this.b[n]; if (!B.i.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.t, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3)); g.setIndex(B.i); add(g, mat(n), true); }
    if (this.signs.length) { const s = this.signMesh(); add(s.g, s.m, false); }
    group.matrixAutoUpdate = false; group.updateMatrixWorld(true); const r = { group, boxes: this.boxes, cyl: this.cyl }; if (this.lights.length) r.lights = this.lights; return r;
  }
  signMesh() { // all lettering of a landmark shares one canvas
    const H = 128, c = canvas(2048, Math.max(128, THREE.MathUtils.ceilPowerOfTwo(H * this.signs.length))), g = c.getContext('2d'), B = { p: [], n: [], t: [], i: [] };
    this.signs.forEach((s, k) => {
      const y0 = k * H, pw = Math.min(2040, Math.round(H * s.w / s.h)); g.save(); g.beginPath(); g.rect(0, y0, pw, H); g.clip(); if (s.bg) { g.fillStyle = s.bg; g.fillRect(0, y0, pw, H); }
      g.textBaseline = 'middle'; g.textAlign = 'center'; const fs = H * (s.size || 0.78), ls = s.space || 0; g.font = `${s.weight || 'bold'} ${fs}px ${s.font || 'Georgia, "Times New Roman", serif'}`; if ('letterSpacing' in g) g.letterSpacing = ls + 'px'; const tw = g.measureText(s.text).width, sc = Math.min(1, (pw - 12) / tw); g.translate(pw / 2 + ls * sc / 2, y0 + H * 0.54); g.scale(sc, 1);
      if (s.shade) { g.fillStyle = s.shade; g.fillText(s.text, 4, 4); } if (s.light) { g.fillStyle = s.light; g.fillText(s.text, -2.5, -2.5); } g.fillStyle = s.color || '#222'; g.fillText(s.text, 0, 0); g.restore();
      const v1 = 1 - (y0 + 1) / c.height, v0 = 1 - (y0 + H - 1) / c.height, uM = pw / 2048, i0 = B.p.length / 3;
      if (s.arc) { s.arc.forEach(q => { for (const t of [0, 1]) { B.p.push(q.px, s.y + (t - 0.5) * s.h, q.pz); B.n.push(q.nx, 0, q.nz); B.t.push(q.t * uM, t ? v1 : v0); } }); for (let i = 0; i < s.arc.length - 1; i++) { const a = i0 + i * 2; B.i.push(a, a + 2, a + 3, a, a + 3, a + 1); } }
      else { s.P.forEach((p, i) => { B.p.push(...p); B.n.push(...s.n); B.t.push(i === 1 || i === 2 ? uM : 0, i > 1 ? v1 : v0); }); B.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(B.t, 2)); geo.setIndex(B.i);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.05, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); m.name = 'lm-sign'; return { g: geo, m };
  }
}
const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circle = (x, y, r, n = 24, a0 = 0) => rep(n, i => [x + Math.cos(a0 + i / n * Math.PI * 2) * r, y + Math.sin(a0 + i / n * Math.PI * 2) * r]);
// arch head from the right springing over the crown to the left springing
function head(k, cx, ys, w, rise, n = 14) {
  const h = w / 2, P = []; if (k === 'flat') return [[cx + h, ys], [cx - h, ys]];
  if (k === 'round') return rep(n + 1, i => [cx + Math.cos(Math.PI * i / n) * h, ys + Math.sin(Math.PI * i / n) * h]);
  if (k === 'seg') { const R = (h * h + rise * rise) / (2 * rise), a = Math.asin(Math.min(1, h / R)) , big = rise > h ? Math.PI - a : a; return rep(n + 1, i => { const t = big - 2 * big * i / n; return [cx + Math.sin(t) * R, ys + rise - R + Math.cos(t) * R]; }); }
  if (rise >= h) { const R = (rise * rise + h * h) / w, m = n >> 1, e = Math.atan2(rise, R - h); for (let i = 0; i <= m; i++) { const t = e * i / m; P.push([cx + h - R + Math.cos(t) * R, ys + Math.sin(t) * R]); } for (let i = m - 1; i >= 0; i--) { const t = e * i / m; P.push([cx - h + R - Math.cos(t) * R, ys + Math.sin(t) * R]); } return P; }
  return rep(n + 1, i => { const u = Math.cos(Math.PI * i / n); return [cx + u * h, ys + rise * (0.72 * Math.sqrt(Math.max(0, 1 - u * u)) + 0.28 * (1 - Math.abs(u)))]; });
}
function outline(q) { if (q.k === 'circle') return circle(q.cx, q.cy, q.r, q.n || 28); return [[q.cx - q.w / 2, q.y0], [q.cx + q.w / 2, q.y0], ...head(q.k || 'flat', q.cx, q.y0 + q.h, q.w, q.rise, q.n)]; }
function cross(P, ax, v) { const o = 1 - ax; let a = 1e9, b = -1e9; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; if ((p[ax] - v) * (q[ax] - v) > 0 || p[ax] === q[ax]) continue; const t = p[o] + (q[o] - p[o]) * (v - p[ax]) / (q[ax] - p[ax]); a = Math.min(a, t); b = Math.max(b, t); } return b > a ? [a, b] : null; }
const frontFrame = (k, info, fb) => { const f = info.front || fb; k.frame((f.ax + f.bx) / 2, (f.az + f.bz) / 2, f.nx, f.nz); return Math.hypot(f.bx - f.ax, f.bz - f.az); };
const localRing = (k, info) => Array.from(info.X, (x, i) => k.loc(x, info.Z[i]));
// shift REF-frame coordinates onto the live footprint (tiny unless the world origin moves)
const shift = (info, key) => { const d = DEFS.find(q => q.key === key); return [info.cx - d.x, info.cz - d.z]; };
const BUILD = {}, TOOLS = { THREE, C, W1, rep, rect, circle, head, outline, cross, shift, frontFrame, localRing };

// 1. St Mary's Catholic Church lives in its own file
BUILD['catholic-church'] = (k, info) => catholicChurch(k, info, TOOLS);

// ================================================================================================ 2. St Mary's Church of Ireland
BUILD['coi-church'] = (k, info) => {
  const [sx, sz] = shift(info, 'coi-church'); k.frame(41.7 + sx, 158.15 + sz, -0.143, -0.9897); // gabled centre faces the street, tower to the right (west)
  const R = '#b9b5ab', A = '#a9a9a4', D = '#a39f96', RED = '#a3122a', TR = '#b9b8ae', RT = '#c6c0ae', GL = [0.42, 0.45, 0.5];
  const pointed = (cx, y0, w, h, rise, o = {}) => ({ k: 'point', cx, y0, w, h, rise, n: 16, cell: 1, span: 3, gt: GL, depth: 0.35, fr: TR, fw: 0.1, bw: 0.1, nx: 3, ny: 2, rev: 'ashlar', revTint: A, sur: { w: 0.2, out: 0.05, tint: A }, sill: { tint: A }, ...o });
  const tracery = (cx, ys, w, z, n = 3) => { for (let i = 0; i < n; i++) k.ring('paint', head('point', cx + (i - (n - 1) / 2) * w / n, ys, w / n, w / n * 0.7, 8), false, 0.06, z, z + 0.08, TR); };
  const spike = (x, z, y0, h, w, tint = A) => { k.boxc('ashlar', x, z, w, w, y0, y0 + h * 0.3, tint); k.boxc('ashlar', x, z, w * 1.3, w * 1.3, y0 + h * 0.3, y0 + h * 0.35, tint, 'frltkb'); for (const [a, c] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) k.sub(x + a * w * 1.05, z + c * w * 1.05, a, c, () => { k.shape('ashlar', [[-w * 0.95, y0 + h * 0.35], [w * 0.95, y0 + h * 0.35], [0, y0 + h * 0.56]], [], 0, tint); k.ring('ashlar', [[w * 1.05, y0 + h * 0.33], [0, y0 + h * 0.58], [-w * 1.05, y0 + h * 0.33]], false, 0.05, -0.12, 0.05, C(tint, 0.85)); }); k.pyr('ashlar', x, z, w * 0.95, y0 + h * 0.35, y0 + h, C(tint, 0.8), 0.025); };
  const buttress = (x, z, y1, nx, nz, w = 0.42) => k.sub(x, z, nx, nz, () => { const m = y1 * 0.55; k.box('squared', -w, w, 0, m, 0, 0.95, D); k.poly('ashlar', [[-w, m, 0.95], [w, m, 0.95], [w, m + 0.6, 0.5], [-w, m + 0.6, 0.5]], A); for (const s of [-1, 1]) k.poly('squared', s > 0 ? [[w, m, 0.95], [w, m, 0], [w, m + 0.6, 0], [w, m + 0.6, 0.5]] : [[-w, m, 0], [-w, m, 0.95], [-w, m + 0.6, 0.5], [-w, m + 0.6, 0]], D); k.box('squared', -w, w, m + 0.6, y1, 0, 0.5, D); });
  const X0 = -16.5, X1 = 10.8, Z1 = -5.1, Z0 = -20.4, E = 8.4, RY = 12.4, mz = (Z0 + Z1) / 2, hd = (Z1 - Z0) / 2;
  k.sub(0, Z1, 0, 1, () => { const ops = [pointed(-10.6, 2.9, 2.5, 1.8, 1.15), pointed(7.4, 2.9, 2.5, 1.8, 1.15)]; k.wall('squared', rect(X0, X1, 0, E), ops, { tint: R }); for (const q of ops) tracery(q.cx, 4.55, 2.3, -0.35); k.box('ashlar', X0, X1, 0, 0.5, 0, 0.12, A, 'ft'); k.box('ashlar', X0, X1, E - 0.2, E - 0.02, 0, 0.26, A, 'fb'); k.box('paint', X0, X1, E - 0.02, E + 0.1, 0.1, 0.38, '#1d1f20', 'ftb'); for (let x = X0 + 0.4; x < X1; x += 0.62) if (Math.abs(x) > 4.7) k.box('ashlar', x - 0.1, x + 0.1, E - 0.46, E - 0.2, 0, 0.2, A, 'frlb'); for (const x of [-14.2, 10.3]) { buttress(x, 0, E - 0.3, 0, 1); spike(x, 0.25, E - 0.3, 3.2, 0.34); } });
  k.sub(-2.85, Z0, 0, -1, () => { const b = [-10, -3.3, 3.4].map(x => pointed(x, 2.9, 2.2, 1.8, 1.05)); k.wall('squared', rect(-13.65, 13.65, 0, E), b, { tint: R }); for (const q of b) tracery(q.cx, 4.55, 2.0, -0.35); });
  for (const [x, n] of [[X0, -1], [X1, 1]]) k.sub(x, mz, n, 0, () => { const o = n < 0 ? [pointed(0, 3.2, 3.6, 2.6, 1.9, { nx: 4, ny: 3 })] : []; k.wall('squared', [[-hd, 0], [hd, 0], [hd, E], [0, RY + 0.35], [-hd, E]], o, { tint: R, back: 0.4 }); if (n < 0) tracery(0, 5.7, 3.4, -0.35, 4); k.ring('ashlar', [[hd, E], [0, RY + 0.35], [-hd, E]], false, 0.18, -0.45, 0.1, A, true); });
  for (const z of [Z1 - 0.4, Z0 + 0.4]) { buttress(X0, z, E - 0.3, -1, 0); spike(X0 - 0.25, z, E - 0.3, 3.2, 0.34); }
  k.gable(X0 + 0.35, X1 - 0.35, Z0, Z1, E, RY, 'x', 0.3, 0, '#8f8b86'); k.collide(X0, X1, Z0, Z1, 11);
  // projecting gabled centre: tall recessed arch holding the big window above the red door
  { const H = 4.55, PE = 9.4, AP = 12.2, B = 0.95; const rec = { k: 'point', cx: 0, y0: 0, w: 5.0, h: 6.6, rise: 2.1, n: 18, fill: 'none', depth: 0.55, rev: 'ashlar', revTint: A };
    k.wall('squared', [[-H, 0], [H, 0], [H, PE], [0, AP], [-H, PE]], [rec], { tint: C(R, 1.12), back: 0.45 }); k.ring('ashlar', head('point', 0, 6.6, 5.0, 2.1, 18), false, 0.32, 0, 0.05, A);
    const win = pointed(0, 4.7, 2.6, 1.7, 1.2, { gt: [0.62, 0.72, 0.95], nx: 4 }), dr = { k: 'point', cx: 0, y0: B, w: 1.6, h: 1.95, rise: 0.72, n: 12, fill: 'door', col: RED, depth: 0.3, rev: 'ashlar', revTint: A, sur: { w: 0.22, out: 0.08, tint: A }, panels: [[0.05, 0.4], [0.46, 0.8]] };
    k.wall('squared', rec.pts, [win, dr], { z: -0.55, tint: C(R, 1.12) }); tracery(0, 6.3, 2.4, -0.9, 4); k.ring('ashlar', [[1.32, 2.6], [1.32, 4.0], [-1.32, 4.0], [-1.32, 2.6]], false, 0.12, -0.55, -0.43, A);
    k.box('ashlar', -H, -2.55, 0, 0.55, 0, 0.12, A, 'frlt'); k.box('ashlar', 2.55, H, 0, 0.55, 0, 0.12, A, 'frlt'); k.ring('ashlar', [[H, PE], [0, AP], [-H, PE]], false, 0.2, -0.5, 0.16, A, true); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const t = (i + 0.5) / 9, x = s * H * (1 - t), y = PE + (AP - PE) * t; k.box('ashlar', x - 0.1, x + 0.1, y - 0.26, y - 0.04, 0, 0.13, A, 'frlb'); }
    for (const s of [-1, 1]) { k.sub(s * H, -2.6, s, 0, () => k.wall('squared', rect(-2.6, 2.6, 0, PE), [], { tint: R })); buttress(s * (H - 0.35), 0, PE, 0, 1, 0.45); buttress(s * H, -0.45, PE, s, 0, 0.45); spike(s * (H + 0.02), 0.02, PE - 0.1, 3.5, 0.42); }
    k.gable(-H, H, mz, -0.4, PE, AP - 0.15, 'z', 0.25, 0, '#8f8b86'); for (let i = 0; i < 6; i++) { const d = 0.35 * (6 - i), h = B / 6 * (i + 1); k.box('ashlar', -1.7 - d * 0.35, 1.7 + d * 0.35, h - B / 6, h, -0.6, d + 0.5, C('#b4b1a8', 0.9), 'frlt'); }
    for (const s of [-1, 1]) k.railing([s * 1.5, 0.5], [s * 2.3, 2.6], { y: 0.35, h: 0.9, step: 0.16, post: 2.2 }); k.collide(-H, H, Z1, 0, 11); k.light(0, 3.6, 1.6); }
  // west tower: three stages, lancets, clock over the belfry opening and four tall spiky pinnacles
  { const x = 12.4, z = -14.2, st = [[2.85, 0, 8.8], [2.75, 8.8, 16.2], [2.62, 16.2, 24]]; k.boxc('ashlar', x, z, 3.0, 3.0, 0, 0.8, C(A, 0.9));
    st.forEach(([h, y0, y1], i) => { k.sides(x, z, h, h, (w, c) => {
      const o = i === 0 ? [pointed(0, 4.2, 0.9, 1.5, 0.75, { nx: 1, ny: 3 })] : i === 1 ? [{ k: 'flat', cx: 0, y0: 13.3, w: 1.5, h: 1.6, fill: 'none', depth: 0.12, rev: 'ashlar', revTint: A }] : [pointed(0, 17.7, 1.6, 3.0, 1.45, { fill: 'dark', col: '#22262a' })];
      k.wall('squared', rect(-w, w, y0, y1), o, { tint: RT }); for (const s of [-1, 1]) k.quoins('ashlar', s * w, -s, y0 + 0.1, y1 - 0.2, 0, A, 0.42, 0.7, 0.42, 0.045);
      if (i === 1) { k.box('render', -0.75, 0.75, 13.3, 14.9, -0.14, -0.11, '#b9ab86', 'f'); k.box('ashlar', -0.95, 0.95, 14.9, 15.05, 0, 0.12, A, 'frltb'); }
      if (i === 2) { for (let j = 0; j < 10; j++) k.box('paint', -0.77, 0.77, 17.95 + j * 0.36, 18.02 + j * 0.36, -0.33, -0.15, '#5c5a54', 'ftb'); for (const m of [-0.27, 0.27]) k.box('paint', m - 0.04, m + 0.04, 17.75, 21.3, -0.3, -0.1, TR, 'frl'); tracery(0, 20.7, 1.55, -0.28, 3);
        const cy = 18.7; k.sub(0, -0.04, 0, 1, () => { const P = circle(0, cy, 0.78, 28); k.shape('paint', P, [], 0.06, '#f2f0e8'); k.ring('paint', P, true, 0.08, -0.4, 0.1, '#55534c', true); for (let q = 0; q < 12; q++) { const a = q / 12 * Math.PI * 2, c1 = Math.cos(a), s1 = Math.sin(a), r0 = q % 3 ? 0.62 : 0.55; k.rod('paint', [c1 * r0, cy + s1 * r0, 0.065], [c1 * 0.72, cy + s1 * 0.72, 0.065], q % 3 ? 0.018 : 0.028, '#17181a'); } k.rod('paint', [0, cy, 0.075], [-0.26, cy + 0.3, 0.075], 0.026, '#17181a'); k.rod('paint', [0, cy, 0.08], [0.2, cy + 0.6, 0.08], 0.018, '#17181a'); }); }
    }); k.boxc('ashlar', x, z, h + 0.14, h + 0.14, y1 - 0.18, y1 + 0.06, A, 'frltkb'); });
    k.sides(x, z, 2.62, 2.62, w => { k.wall('ashlar', rect(-w, w, 24.06, 24.8), [], { tint: A, back: 0.3 }); k.box('ashlar', -w, w, 24.7, 24.95, -0.35, 0.1, C(A, 0.95), 'frltkb'); for (let q = 0; q < 9; q++) k.box('ashlar', -w + 0.3 + q * 0.58 - 0.09, -w + 0.3 + q * 0.58 + 0.09, 23.62, 23.84, 0, 0.13, A, 'frlb'); });
    k.poly('render', [[x - 2.6, 24.1, z - 2.6], [x + 2.6, 24.1, z - 2.6], [x + 2.6, 24.1, z + 2.6], [x - 2.6, 24.1, z + 2.6]], '#55585a', true); for (const a of [-1, 1]) for (const b of [-1, 1]) { const px = x + a * 2.36, pz = z + b * 2.36; k.boxc('ashlar', px, pz, 0.4, 0.4, 24.0, 25.6, A, 'frltk'); k.boxc('ashlar', px, pz, 0.48, 0.48, 25.6, 25.75, A, 'frltkb'); k.pyr('ashlar', px, pz, 0.36, 25.75, 30.6, C(A, 0.72), 0.03); }
    { const P = head('point', 0, 1.9, 1.2, 0.6, 10); k.sub(x, z + 2.85, 0, 1, () => { k.shape('paint', [[0.6, 0.3], ...P.filter(q => q[1] > 1.9), [-0.6, 0.3]], [], 0.02, RED); k.ring('ashlar', [[0.6, 0.3], ...P, [-0.6, 0.3]], false, 0.22, 0, 0.1, A); k.box('ashlar', -0.95, 0.95, 0, 0.3, 0, 0.5, A, 'frlt'); }); }
    k.collide(x - 2.9, x + 2.9, z - 2.9, z + 2.9, 28); }
  // churchyard boundary on Church Hill and the street: dwarf wall, spear railings, two big capped gate piers with an open gate
  { const run = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, f = k.f; k.frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, nx, nz); const w = L / 2; k.box('squared', -w, w, 0, 0.5, -0.2, 0.2, R, 'frlk'); k.box('ashlar', -w - 0.02, w + 0.02, 0.5, 0.62, -0.25, 0.25, A, 'frltkb'); k.railing([-w, 0], [w, 0], { y: 0.62, h: 1.25, step: 0.24, post: 3, spear: true }); k.collide(-w, w, -0.2, 0.2, 1.9); k.f = f; };
    const S = p => [p[0] + sx, p[1] + sz], g0 = S([35.2, 143.0]), g1 = S([41.4, 141.2]), W = [g1, [59.3, 136.4], [61.6, 142.6], [69.4, 157.2], [79.6, 175.6]]; run(g0, S([22.6, 146.3])); for (let i = 0; i < 4; i++) run(i ? S(W[i]) : g1, S(W[i + 1]));
    const f = k.f; k.frame((g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2, -0.28, -0.96); const gw = Math.hypot(g1[0] - g0[0], g1[1] - g0[1]) / 2; for (const s of [-1, 1]) { const x = s * gw; k.boxc('ashlar', x, 0, 0.62, 0.62, 0, 0.3, A); k.boxc('ashlar', x, 0, 0.52, 0.52, 0.3, 2.1, '#a29f98'); [[0.58, 2.1, 2.18], [0.66, 2.18, 2.28], [0.76, 2.28, 2.5], [0.6, 2.5, 2.6]].forEach(([w, a, b]) => k.boxc('ashlar', x, 0, w, w, a, b, '#8d8a84', 'frltkb')); k.rod('paint', [x, 2.6, 0], [x, 3.1, 0], 0.03, '#17191b'); k.collide(x - 0.55, x + 0.55, -0.55, 0.55, 2.6); k.railing([x - s * 0.55, -0.1], [x - s * 0.75, -2.6], { y: 0.12, h: 1.75, step: 0.16, post: 2.4, spear: true }); }
    k.box('paint', -gw - 0.33, -gw + 0.33, 1.0, 1.85, 0.52, 0.57, '#e8e6df', 'frltb'); k.box('paint', -gw - 0.27, -gw + 0.27, 1.06, 1.79, 0.57, 0.575, '#cfd6cf', 'f'); k.f = f; }
};

// ================================================================================================ 3. The Old Post Office, Trimgate Street (1908)
BUILD['old-post-office'] = (k, info) => {
  frontFrame(k, info, { ax: -148, az: 85.1, bx: -155.4, bz: 89.9, nx: 0.544, nz: 0.839 }); const L = info.front ? Math.hypot(info.front.bx - info.front.ax, info.front.bz - info.front.az) : 8.82, X0 = -L / 2, X1 = L / 2, XM = X1 - 2.08, c = (X0 + XM) / 2, w = (XM - X0) / 2;
  const ST = '#d9d4c8', GR = '#b4b3ae', BK = '#fff6ee', F = '#4c4a37', ring = localRing(k, info);
  // rear of the plot: exact footprint, one storey of brick under a flat roof
  const isFront = ring.findIndex((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.abs(p[1]) < 0.4 && Math.abs(q[1]) < 0.4 && Math.abs(p[0] - q[0]) > 5; }); k.prism('brick', ring, 0, 4.7, { tint: C(BK, 0.92), skip: isFront < 0 ? [] : [isFront], win: { y: [1.5], w: 1.2, h: 1.7, step: 5, min: 6, sillTint: ST }, cope: C(ST, 0.8), inset: 0.3 });
  // hall behind the gable
  const hz = -15.5, HE = 5.5, HR = 7.55; for (const s of [-1, 1]) k.sub(c + s * (w - 0.12), hz / 2, s, 0, () => k.wall('brick', rect(-7.6, 7.6, 4.3, HE), [], { tint: BK })); k.sub(c, hz + 0.15, 0, -1, () => k.wall('brick', [[-w + 0.12, 4.3], [w - 0.12, 4.3], [w - 0.12, HE], [0, HR], [-w + 0.12, HE]], [], { tint: BK })); k.gable(c - w + 0.12, c + w - 0.12, hz, -0.3, HE, HR, 'z', 0.12, 0, '#cfd0d2');
  // gable front with swept feet, two big segmental windows and the carved band
  const curve = [[w, 4.95], [w - 0.35, 5.08], [w - 0.75, 5.38], [w - 1.15, 5.8], [0.4, 7.56]], top = [...curve, ...curve.map(p => [-p[0], p[1]]).reverse()].map(p => [p[0] + c, p[1]]);
  const wins = [-1, 1].map(s => ({ k: 'seg', cx: c + s * 1.45, y0: 1.68, w: 1.72, h: 2.42, rise: 0.3, n: 10, cell: 2, fr: F, fw: 0.1, bw: 0.05, nx: 4, ny: 5, barTop: 4.1, depth: 0.3, rev: 'ashlar', revTint: ST }));
  k.wall('brick', [[X0, 0], [XM, 0], ...top], wins, { tint: BK, back: 0.4 });
  for (const q of wins) { k.box('paint', q.cx - 0.86, q.cx + 0.86, 3.42, 3.54, -0.3, -0.2, F, 'ftb'); k.box('paint', q.cx - 0.05, q.cx + 0.05, 1.7, 3.42, -0.3, -0.2, F, 'frl'); k.ring('paint', circle(q.cx, 3.93, 0.27, 16), true, 0.05, -0.3, -0.2, F, true);
    k.ring('render', [[q.cx + 0.86, 1.68], ...head('seg', q.cx, 4.1, 1.72, 0.3, 10), [q.cx - 0.86, 1.68]], false, 0.27, 0, 0.07, ST); for (const s of [-1, 1]) k.box('ashlar', Math.min(q.cx + s * 0.86, q.cx + s * 1.24), Math.max(q.cx + s * 0.86, q.cx + s * 1.24), 1.68, 2.1, 0, 0.115, ST); k.shape('render', [[q.cx - 0.17, 4.32], [q.cx + 0.17, 4.32], [q.cx + 0.29, 4.92], [q.cx - 0.29, 4.92]], [], 0.17, ST); k.ring('ashlar', [[q.cx - 0.17, 4.32], [q.cx + 0.17, 4.32], [q.cx + 0.29, 4.92], [q.cx - 0.29, 4.92]], true, -0.05, 0, 0.17, ST); k.ring('ashlar', [[q.cx - 0.17, 4.32], [q.cx + 0.17, 4.32], [q.cx + 0.29, 4.92], [q.cx - 0.29, 4.92]], true, 0.001, 0, 0.17, ST); }
  for (const [a, b] of [[X0, c - 2.35], [c + 2.35, XM], [c - 0.42, c + 0.42]]) k.box('brick', a, b, 1.6, 4.72, 0, 0.09, BK); k.box('render', X0 - 0.03, XM + 0.03, 4.72, 4.95, 0, 0.22, ST, 'frltb'); k.box('brick', c - 0.3, c + 0.3, 4.95, 7.4, 0, 0.08, BK);
  k.box('ashlar', X0 - 0.04, XM + 0.04, 0, 0.75, 0, 0.18, C(GR, 0.85), 'frlt'); k.box('ashlar', X0 - 0.02, XM + 0.02, 0.75, 1.5, 0, 0.13, GR, 'frlt'); k.box('render', X0 - 0.05, XM + 0.05, 1.5, 1.68, 0, 0.24, ST, 'frltb');
  k.box('render', c - 1.72, c + 1.72, 5.0, 5.42, 0, 0.12, ST, 'frltb'); k.box('render', c - 1.78, c + 1.78, 5.42, 5.5, 0, 0.17, ST, 'frltb'); k.box('render', c - 0.29, c + 0.29, 4.9, 5.62, 0, 0.17, ST, 'frltb'); k.sign('POST', c - 0.98, 5.2, 0.125, 0.95, 0.34, { color: '#6d6a60', light: '#fbf8ee', weight: 'normal', space: 6 }); k.sign('OFFICE', c + 1.0, 5.2, 0.125, 1.2, 0.34, { color: '#6d6a60', light: '#fbf8ee', weight: 'normal', space: 6 });
  k.box('render', c - 1.62, c + 1.62, 6.32, 6.55, 0, 0.05, ST, 'frltb'); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { const ww = i % 2 ? 0.1 : 0.2; k.box('ashlar', Math.min(c + s * 0.28, c + s * (0.28 + ww)), Math.max(c + s * 0.28, c + s * (0.28 + ww)), 6.55 + i * 0.16, 6.7 + i * 0.16, 0, 0.1, ST); }
  k.ring('render', top.slice(0, 5), false, 0.2, -0.45, 0.24, C(ST, 0.86), true); k.ring('render', top.slice(5), false, 0.2, -0.45, 0.24, C(ST, 0.86), true);
  k.box('render', c - 0.42, c + 0.42, 7.05, 7.6, -0.3, 0.16, ST, 'frltbk'); for (let i = 0; i < 5; i++) { const x = c + (i - 2) * 0.17, d = 0.1 * (2 - Math.abs(i - 2)); k.ball('ashlar', x, 7.32 - d, 0.2, 0.1, C(ST, 0.9), 7); } k.box('brick', c - 0.34, c + 0.34, 7.6, 7.98, -0.25, 0.12, BK, 'frltk'); k.box('render', c - 0.56, c + 0.56, 7.98, 8.12, -0.4, 0.3, ST, 'frltbk'); const cap = [[c - 0.5, 8.12], [c + 0.5, 8.12], ...head('seg', c, 8.12, 1.0, 0.36, 10).slice(1, -1)]; k.shape('render', cap, [], 0.26, ST); k.shape('ashlar', cap, [], -0.36, ST, -1); k.ring('ashlar', head('seg', c, 8.12, 1.06, 0.4, 10), false, 0.07, -0.4, 0.3, C(ST, 0.8), true);
  // parapet piers with ball finials and the pair of tall brick stacks behind
  for (const s of [-1, 1]) { const x = c + s * (w - 0.52); k.boxc('brick', x, -0.62, 0.5, 0.3, 4.7, 6.1, BK, 'frltk'); k.boxc('ashlar', x, -0.62, 0.52, 0.32, 5.1, 5.32, ST, 'frltkb'); k.boxc('ashlar', x, -0.62, 0.58, 0.38, 6.1, 6.22, ST, 'frltkb'); k.lathe('ashlar', x + s * 0.12, -0.62, [[0.16, 6.22], [0.1, 6.3]], 10, ST); k.ball('render', x + s * 0.12, 6.6, -0.62, 0.33, C(ST, 0.72), 14);
    const y = x - s * 0.25; k.boxc('brick', y, -2.6, 0.36, 0.55, 5.3, 8.0, BK); k.boxc('ashlar', y, -2.6, 0.42, 0.61, 7.55, 7.65, ST, 'frltkb'); k.boxc('ashlar', y, -2.6, 0.48, 0.67, 8.0, 8.23, C(ST, 0.8), 'frltkb'); for (const q of [-0.25, 0.25]) k.lathe('paint', y, -2.6 + q, [[0.16, 8.23], [0.12, 8.75], [0.17, 8.81], [0.12, 8.91], [0.0, 8.91]], 9, '#b0512f'); }
  // side entrance bay dated 1908
  { const x = (XM + X1) / 2, h = (X1 - XM) / 2, d = { k: 'seg', rise: 0.3, cx: x, y0: 0.02, w: 1.18, h: 2.3, fill: 'door', leaves: 1, fan: '#2c2b27', col: '#24241f', depth: 0.42, rev: 'ashlar', revTint: GR };
    k.wall('ashlar', rect(XM, X1, 0, 3.35), [d], { tint: GR }); k.wall('brick', rect(XM, X1, 3.35, 4.7), [], { tint: BK, back: 0.4 }); k.box('ashlar', XM, X1 + 0.02, 0, 0.75, 0, 0.08, C(GR, 0.85), 'ft'); k.ring('render', head('seg', x, 2.32, 1.18, 0.3, 8), false, 0.42, 0, 0.12, ST); k.shape('render', [[x - 0.13, 2.6], [x + 0.13, 2.6], [x + 0.2, 3.2], [x - 0.2, 3.2]], [], 0.2, ST); k.ring('ashlar', [[x - 0.13, 2.6], [x + 0.13, 2.6], [x + 0.2, 3.2], [x - 0.2, 3.2]], true, 0.002, 0, 0.2, ST);
    k.box('render', XM, X1 + 0.03, 3.35, 3.5, 0, 0.14, ST, 'frltb'); k.box('render', x - 0.5, x + 0.5, 3.62, 3.95, 0, 0.06, ST, 'frltb'); k.sign('1908', x, 3.79, 0.065, 0.72, 0.28, { color: '#6d6a60', light: '#fbf8ee', weight: 'normal', space: 8 }); k.box('ashlar', XM, X1 + 0.02, 4.1, 4.22, 0, 0.07, ST, 'frltb'); k.box('ashlar', XM, X1 + 0.04, 4.62, 4.8, -0.4, 0.16, ST, 'frltbk'); k.boxc('brick', X1 - 0.35, -0.12, 0.33, 0.24, 4.6, 5.05, BK, 'frltk'); k.boxc('ashlar', X1 - 0.35, -0.12, 0.38, 0.3, 5.05, 5.17, ST, 'frltkb'); k.light(x, 2.8, 1.2); }
  for (const x of [X0 + 0.3, XM - 0.3]) { k.boxc('paint', x, 0.3, 0.05, 0.12, 3.95, 4.05, '#1b1c1c', 'frltkb'); k.lathe('paint', x, 0.42, [[0.12, 3.6], [0.09, 3.95], [0, 3.97]], 8, '#1b1c1c'); }
  // carved swag, kneelers, split keystones, corner quoin blocks, green roundel, louvred stack caps, floodlights and pavement bollards
  for (let i = 0; i < 9; i++) { const u = (i - 4) / 4, x = c + u * 0.34, y = 7.36 - 0.24 * (1 - u * u); k.ball('render', x, y, 0.2, 0.075 + 0.03 * (1 - u * u), C(ST, 0.86), 6); } for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) k.ball('render', c + s * 0.38, 7.24 - i * 0.12, 0.19, 0.075 - i * 0.01, C(ST, 0.84), 6); k.lathe('render', c + s * 0.42, 0.0, [[0.13, 7.36], [0.15, 7.45], [0.13, 7.54], [0, 7.55]], 10, C(ST, 0.92)); }
  for (const s of [-1, 1]) { const x = c + s * (w - 0.28); k.box('render', x - 0.34, x + 0.34, 4.95, 5.05, -0.2, 0.3, ST, 'frltb'); k.box('render', x - 0.28, x + 0.28, 4.6, 4.72, 0, 0.17, C(ST, 0.95), 'frltb'); }
  for (const q of wins) { for (const s of [-1, 1]) { k.shape('render', [[q.cx + s * 0.2, 4.36], [q.cx + s * 0.4, 4.31], [q.cx + s * 0.52, 4.8], [q.cx + s * 0.31, 4.84]][s > 0 ? 'slice' : 'reverse'](), [], 0.12, C(ST, 0.93)); k.box('render', q.cx + s * 1.0 - 0.14, q.cx + s * 1.0 + 0.14, 3.55, 3.98, 0, 0.1, ST, 'frltb'); } k.box('paint', q.cx - 0.86, q.cx + 0.86, 1.66, 1.76, -0.3, -0.16, F, 'ft'); }
  k.box('render', c - 0.5, c + 0.5, 2.88, 3.0, 0, 0.2, ST, 'frltb'); { const P = circle(c, 2.45, 0.21, 20); k.shape('paint', P, [], 0.115, '#3f8f86'); k.ring('paint', P, true, 0.03, 0.09, 0.13, '#2f6f68', true); }
  for (const x of [X0 + 1.2, c, XM - 0.4]) { k.lathe('paint', x, 1.95, [[0.13, 0], [0.13, 0.1], [0.085, 0.16], [0.075, 0.8], [0.1, 0.84], [0.1, 0.9], [0.06, 0.95], [0.08, 1.0], [0, 1.07]], 10, '#17191b'); k.collideCyl(x, 1.95, 0.13, 1.05); }
  for (const x of [XM + 0.25, X1 - 0.45]) k.box('paint', x - 0.16, x + 0.16, 4.28, 4.46, 0.05, 0.28, '#1c1d1e', 'frltkb');
  k.rod('paint', [X0 + 0.06, 0, 0.16], [X0 + 0.06, 4.7, 0.16], 0.05, '#151617');
  if (info.X) { const o = info; k.boxes.push([o.cx, o.cz, o.hw, o.hd - 0.4, o.ang, 6]); } k.light(c, 3.2, 1.6);
};

// ================================================================================================ 4. Bank of Ireland, 11 Market Square
BUILD['bank-of-ireland'] = (k, info) => {
  frontFrame(k, info, { ax: 9.7, az: -26.3, bx: 2.7, bz: -14, nx: 0.869, nz: 0.495 }); const HW = info.front ? Math.hypot(info.front.bx - info.front.ax, info.front.bz - info.front.az) / 2 : 7.07;
  const T = '#dccdbf', D = C(T, 0.8), DR = '#5e2a1a', G = 5.75, U = 9.55, P = 10.75, ring = localRing(k, info);
  const isFront = ring.findIndex((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.abs(p[1]) < 0.4 && Math.abs(q[1]) < 0.4 && Math.abs(p[0] - q[0]) > 8; }); k.prism('render', ring, 0, 6.4, { tint: '#b9b2a6', skip: isFront < 0 ? [] : [isFront], win: { y: [1.2, 4.0], w: 1.0, h: 1.6, step: 4.5, min: 7 } });
  const bays = [[-4.72, 0], [-1.08, 1], [1.86, 1], [5.02, 0]], ops = [], up = [];
  for (const [x, w] of bays) { ops.push(w ? { k: 'round', cx: x, y0: 1.75, w: 2.0, h: 1.9, n: 18, cell: 2, fr: '#4b2417', fw: 0.09, nx: 1, ny: 1, depth: 0.4 } : { k: 'round', cx: x, y0: 0.12, w: 1.6, h: 3.55, n: 16, fill: 'none', depth: 0.4 }); up.push({ k: 'seg', cx: x, y0: 6.3, w: 1.3, h: 2.15, rise: 0.2, n: 8, cell: 0, fr: '#f1efe8', nx: 1, ny: 2, sash: true, depth: 0.28 }); }
  k.wall('ashlar', rect(-HW, HW, 0, G), ops, { tint: T }); k.wall('ashlar', rect(-HW, HW, G, P), up, { tint: T, back: 0.4 });
  bays.forEach(([x, w]) => { const W = w ? 2.0 : 1.6, ys = w ? 3.65 : 3.67;
    if (!w) { k.glass([[x - 0.8, 2.75], [x + 0.8, 2.75], ...head('round', x, ys, 1.6, 0, 16)], -0.4, 2); k.box('paint', x - 0.8, x + 0.8, 0.12, 2.75, -0.4, -0.36, DR, 'f'); for (const s of [-1, 1]) for (const [a, b] of [[0.25, 1.0], [1.12, 1.75], [1.87, 2.6]]) { k.box('paint', x + s * 0.4 - 0.29, x + s * 0.4 + 0.29, a, b, -0.36, -0.32, C(DR, 1.4)); k.box('paint', x + s * 0.4 - 0.22, x + s * 0.4 + 0.22, a + 0.07, b - 0.07, -0.32, -0.31, DR, 'f'); } k.box('paint', x - 0.8, x + 0.8, 2.72, 2.84, -0.4, -0.3, '#4b2417', 'ftb'); k.box('paint', x - 0.8, x + 0.8, 3.62, 3.72, -0.4, -0.3, '#4b2417', 'ftb'); k.box('ashlar', x - 0.95, x + 0.95, 0, 0.12, -0.4, 0.35, '#9c9a94', 'frlt'); }
    else { k.box('paint', x - 1, x + 1, 3.45, 3.56, -0.4, -0.31, '#4b2417', 'ftb'); k.box('ashlar', x - 1.12, x + 1.12, 1.55, 1.75, 0, 0.16, D, 'frltb'); for (const s of [-0.5, 0.5]) k.box('ashlar', x + s * 1.3 - 0.16, x + s * 1.3 + 0.16, 1.0, 1.34, 0, 0.035, C(T, 0.88), 'frltb'); }
    k.ring('ashlar', head('round', x, ys, W, 0, 18), false, 0.2, 0, 0.08, T); k.ring('ashlar', head('round', x, ys, W + 0.4, 0, 18), false, 0.2, 0, 0.16, D); k.shape('ashlar', [[x - 0.14, ys + W / 2 - 0.03], [x + 0.14, ys + W / 2 - 0.03], [x + 0.2, ys + W / 2 + 0.32], [x - 0.2, ys + W / 2 + 0.32]], [], 0.24, T); k.box('ashlar', x - 0.14, x + 0.14, ys + W / 2, ys + W / 2 + 0.3, 0, 0.23, T, 'rlt');
    k.ring('ashlar', [[x + 0.65, 6.3], ...head('seg', x, 8.45, 1.3, 0.2, 8), [x - 0.65, 6.3]], false, 0.2, 0, 0.07, D); k.box('ashlar', x - 0.9, x + 0.9, 6.12, 6.3, 0, 0.16, D, 'frltb'); });
  // impost blocks between the arches, pilasters on both floors, two cornices
  for (const [a, b] of [[-HW, -5.65], [-3.8, -2.2], [0.04, 0.74], [2.98, 4.1], [5.94, HW]]) { k.box('ashlar', a, b, 3.42, 3.68, 0, 0.13, D, 'frltb'); k.box('ashlar', a, b, 0, 0.85, 0, 0.14, C(T, 0.76), 'frlt'); }
  for (const x of [-HW + 0.42, -3.0, 3.54, HW - 0.42]) { k.box('ashlar', x - 0.42, x + 0.42, 0, 0.95, 0, 0.36, C(T, 0.76), 'frlt'); k.box('ashlar', x - 0.35, x + 0.35, 0.95, 4.75, 0, 0.26, T); k.box('ashlar', x - 0.41, x + 0.41, 4.75, 4.98, 0, 0.34, D, 'frltb'); k.box('ashlar', x - 0.36, x + 0.36, 4.98, 5.4, 0, 0.3, T, 'frl'); k.box('ashlar', x - 0.36, x + 0.36, G + 0.1, 6.1, 0, 0.27, T, 'frlt'); k.box('ashlar', x - 0.3, x + 0.3, 6.1, 8.95, 0, 0.2, T); k.box('ashlar', x - 0.37, x + 0.37, 8.95, 9.17, 0, 0.29, D, 'frltb'); k.box('ashlar', x - 0.33, x + 0.33, 9.17, 9.5, 0, 0.24, T, 'frl'); k.box('ashlar', x - 0.33, x + 0.33, U + 0.2, P, 0, 0.12, T, 'frl');
    k.boxc('ashlar', x, -0.16, 0.34, 0.3, P + 0.15, P + 0.36, D, 'frltkb'); k.lathe('ashlar', x, -0.16, [[0.12, P + 0.36], [0.09, P + 0.5], [0.27, P + 0.72], [0.31, P + 0.82], [0.27, P + 0.9], [0.16, P + 1.0], [0.1, P + 1.1], [0.13, P + 1.16], [0.05, P + 1.32], [0, P + 1.42]], 12, '#b08a7c'); }
  k.box('ashlar', -HW, HW, 4.99, 5.41, 0, 0.12, T, 'ftb'); k.box('ashlar', -HW - 0.05, HW + 0.05, 5.4, 5.58, 0, 0.42, T, 'frltb'); k.box('ashlar', -HW - 0.08, HW + 0.08, 5.58, 5.76, 0, 0.56, D, 'frltb'); k.box('ashlar', -HW, HW, 9.5, 9.62, 0, 0.32, T, 'frltb'); k.box('ashlar', -HW - 0.06, HW + 0.06, 9.62, 9.8, 0, 0.5, D, 'frltb'); k.box('ashlar', -HW - 0.04, HW + 0.04, P, P + 0.16, -0.45, 0.16, D, 'frltkb');
  k.sign('Bank of Ireland', 0.2, 5.2, 0.13, 4.3, 0.5, { color: '#ffd75a', shade: '#3d2f12', font: 'Arial, Helvetica, sans-serif', size: 0.8 });
  // finer trim: carved roundels and fluted brackets on the pilasters, tooled arch stones, panels under the windows, parapet panels
  for (const x of [-HW + 0.42, -3.0, 3.54, HW - 0.42]) { k.shape('ashlar', circle(x, 5.19, 0.17, 16), [], 0.3, C(T, 0.62)); k.ring('ashlar', circle(x, 5.19, 0.17, 16), true, 0.05, 0.28, 0.35, C(T, 1.05), true); for (let i = 0; i < 3; i++) { k.box('ashlar', x - 0.26 + i * 0.2, x - 0.14 + i * 0.2, 4.5, 4.72, 0.26, 0.33, D, 'frlb'); k.box('ashlar', x - 0.24 + i * 0.18, x - 0.13 + i * 0.18, 8.55, 8.92, 0.2, 0.26, D, 'frlb'); k.box('ashlar', x - 0.24 + i * 0.18, x - 0.13 + i * 0.18, 9.2, 9.46, 0.24, 0.31, D, 'frlb'); } for (let y = 1.35; y < 4.4; y += 0.52) k.box('ashlar', x - 0.36, x + 0.36, y, y + 0.03, 0, 0.262, C(T, 0.55), 'f'); k.box('ashlar', x - 0.36, x + 0.36, 9.85, P - 0.05, 0, 0.18, T, 'frl'); }
  bays.forEach(([x, w]) => { const W = w ? 2.0 : 1.6, ys = w ? 3.65 : 3.67, r0 = W / 2 + 0.02, n = 11; for (let i = 0; i < n; i++) { const a = Math.PI * i / n + 0.012, b = Math.PI * (i + 1) / n - 0.012, q = (r, t) => [x + Math.cos(t) * r, ys + Math.sin(t) * r]; k.ring('ashlar', [q(r0, a), q(r0, (a + b) / 2), q(r0, b)], false, 0.2, 0, 0.1, C(T, 0.86 + (i * 7 % 4) * 0.06)); } k.ring('ashlar', head('round', x, ys, W + 0.84, 0, 18), false, 0.07, 0, 0.22, C(T, 0.7));
    for (const e of [-1, 1]) { k.box('ashlar', x + e * (W / 2 + 0.2) - 0.24, x + e * (W / 2 + 0.2) + 0.24, ys - 0.12, ys + 0.04, 0, 0.2, C(T, 0.75), 'frltb'); }
    if (w) { k.ring('ashlar', rect(x - 0.95, x + 0.95, 0.92, 1.42), true, 0.06, 0, 0.05, D, true); for (const e of [-0.24, 0.24]) k.shape('ashlar', circle(x + e, 1.17, 0.17, 16), [], 0.04, C(T, 0.84)); k.box('paint', x - 0.4, x + 0.4, 2.0, 3.1, -0.38, -0.37, '#1d4f8f', 'f'); k.box('paint', x - 0.33, x + 0.33, 2.1, 2.36, -0.37, -0.365, '#e6eaec', 'f'); k.box('paint', x - 0.33, x + 0.33, 2.46, 3.0, -0.37, -0.365, '#4f86bd', 'f'); k.box('paint', x - 0.25, x + 0.05, 2.78, 2.92, -0.365, -0.36, '#e6eaec', 'f'); }
    else { k.box('paint', x - 0.72, x + 0.72, 2.86, 3.6, -0.39, -0.37, '#d8dcdc', 'f'); k.shape('paint', rep(18, i => [x + Math.cos(i / 9 * Math.PI) * 0.3, 4.02 + Math.sin(i / 9 * Math.PI) * 0.17]), [], -0.36, '#1d4f8f'); }
    k.box('ashlar', x - 0.86, x + 0.86, 8.72, 8.8, 0, 0.13, D, 'frltb'); for (const e of [-1, 1]) k.box('ashlar', x + e * 0.8 - 0.11, x + e * 0.8 + 0.11, 5.9, 6.12, 0, 0.12, D, 'frlb'); });
  // cash machine set into the right-hand door, downpipe, floodlights above the cornice
  { const x = 5.02; k.box('paint', x - 0.55, x + 0.55, 0.55, 2.2, -0.33, -0.2, '#1f4fae', 'frltb'); k.box('metal', x - 0.34, x + 0.34, 0.85, 1.75, -0.2, -0.17, '#8f979d', 'frltb'); k.box('paint', x - 0.22, x + 0.22, 1.32, 1.65, -0.17, -0.165, '#1a2836', 'f'); k.box('paint', x - 0.2, x + 0.2, 1.0, 1.14, -0.17, -0.12, '#3b4247', 'frltb'); k.sign('Bank of Ireland', x, 2.03, -0.195, 0.9, 0.16, { color: '#f2f4f6', font: 'Arial, Helvetica, sans-serif' }); }
  for (const x of [-4.6, -1.2, 1.9, 5.0]) k.boxc('paint', x, 0.62, 0.17, 0.08, 9.86, 10.02, '#26282a', 'frltkb'); for (const [a, b] of [[-HW + 0.85, -3.4], [-2.6, 3.1], [3.95, HW - 0.85]]) k.ring('ashlar', rect(a, b, 9.98, P - 0.12), true, -0.07, 0, 0.05, D, true); k.rod('paint', [HW + 0.02, 0.1, 0.12], [HW + 0.02, 9.4, 0.12], 0.05, '#2a2b2c');
  // body of the front block
  k.prism('render', [[-HW, 0], [HW, 0], [HW, -8.4], [-HW, -8.4]], 5.5, 9.7, { tint: '#b9b2a6', skip: [0], cap: null, win: { y: [6.4], w: 1, h: 1.7, step: 4.5, min: 10 } }); k.hip(-HW + 0.3, HW - 0.3, -8.4, -0.5, 9.7, 2.0, 0.1); k.chimney(HW - 0.5, -4.4, 0.42, 0.8, 9.6, 12.9, 'ashlar', D, 3, '#a89a88');
  if (info.X) { k.collide(-HW, HW, -8.4, 0, 11); const [cx, cz] = [info.cx, info.cz]; k.boxes.push([cx, cz, info.hw - 2, info.hd - 1.2, info.ang, 7]); } k.light(0, 4.4, 1.6);
};

// 5. Navan Town Hall lives in its own file
BUILD['town-hall'] = (k, info) => townHall(k, info, TOOLS);

// 6. Navan Town Centre entrance, Kennedy Road, lives in its own file
BUILD['town-centre'] = (k, info) => townCentre(k, info, TOOLS);

// ================================================================================================ 7. Boyne railway viaduct
// The ground is flat, so the line is carried at 12 m on seven segmental arches with a stone-faced ramp at each end.
export function viaductLayout(worldData) {
  let best = null, bd = 1e9; const t = resolved(worldData).find(d => d.key === 'viaduct'); for (const r of worldData.rails || []) if (r.b && r.p.length >= 4) { const n = r.p.length, d = Math.hypot((r.p[0] + r.p[n - 2]) / 2 - t.x, (r.p[1] + r.p[n - 1]) / 2 - t.z); if (d < bd) { bd = d; best = r.p; } }
  let A = [227.7, 394], B = [358.8, 333.5]; if (best && bd < 40) { const n = best.length; A = [best[0], best[1]]; B = [best[n - 2], best[n - 1]]; if (A[0] > B[0]) [A, B] = [B, A]; }
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]); return { A, d: [(B[0] - A[0]) / L, (B[1] - A[1]) / L], L, period: 18.5, first: 19.3, span: 15.5, count: 7 };
}
BUILD.viaduct = (k, info) => {
  const V = viaductLayout(info.worldData), { d } = V; let nx = -d[1], nz = d[0]; k.frame(V.A[0], V.A[1], nx, nz); // local x = distance along the line from the west end of the mapped bridge
  const HW = 4.0, YS = 4.7, RISE = 5.4, TOP = 11.7, DECK = 12.0, pier = V.period - V.span, T = C('#c6ccd4', 1.3), D = C(T, 0.86), LT = C(T, 1.25), x0 = V.first - V.span / 2, x1 = V.first + V.period * (V.count - 1) + V.span / 2, RA = 46;
  for (const s of [1, -1]) k.sub(0, 0, 0, s, () => { const X = x => x * s; // both elevations
    for (let i = 0; i < V.count; i++) { const c = V.first + i * V.period, a = c - V.period / 2, b = c + V.period / 2, H = head('seg', X(c), YS, V.span, RISE, 24), o = [[Math.min(X(a), X(b)), YS], ...H.slice().reverse(), [Math.max(X(a), X(b)), YS], [Math.max(X(a), X(b)), TOP], [Math.min(X(a), X(b)), TOP]]; k.shape('rock', o, [], HW, T); k.ring('rock', H, false, 0.75, HW, HW + 0.1, LT); for (let j = 0; j < 24; j += 1) { const p = H[j], q = [p[0] - X(c), p[1] - (YS + RISE - (V.span * V.span / 4 + RISE * RISE) / (2 * RISE))], l = Math.hypot(...q); k.rod('paint', [p[0], p[1], HW + 0.1], [p[0] + q[0] / l * 0.75, p[1] + q[1] / l * 0.75, HW + 0.1], 0.012, '#2b2b2a'); } }
    // solid abutments and sloping ramp faces
    const poly = (P) => k.shape('rock', P.map(([x, y]) => [X(x), y]), [], HW, T); poly([[x0, -1.2], [x0, YS], [x0 - pier / 2, YS], [x0 - pier / 2, TOP], [x0 - 9, TOP], [x0 - 9 - RA, 0.25], [x0 - 9 - RA, -1.2]]); poly([[x1, -1.2], [x1 + 9 + RA, -1.2], [x1 + 9 + RA, 0.25], [x1 + 9, TOP], [x1 + pier / 2, TOP], [x1 + pier / 2, YS], [x1, YS]]);
    const lo = Math.min(X(x0 - 9), X(x1 + 9)), hi = Math.max(X(x0 - 9), X(x1 + 9)); k.box('rock', lo, hi, TOP - 0.42, TOP - 0.2, HW, HW + 0.28, D, 'frltb'); k.box('rock', lo, hi, TOP - 0.2, TOP + 0.02, HW, HW + 0.45, LT, 'frltb'); k.box('rock', lo, hi, TOP, DECK + 0.45, HW - 0.35, HW + 0.12, T, 'frltk'); k.box('ashlar', lo, hi, DECK + 0.45, DECK + 0.6, HW - 0.42, HW + 0.2, '#8f8e88', 'frltkb');
    for (const [p, q] of [[[x0 - 9, DECK + 0.45], [x0 - 9 - RA, 1.0]], [[x1 + 9, DECK + 0.45], [x1 + 9 + RA, 1.0]]]) { const a = [X(p[0]), p[1]], b = [X(q[0]), q[1]], [l, r] = a[0] < b[0] ? [a, b] : [b, a]; const low = y => y - 1.1; k.poly('rock', [[l[0], low(l[1]), HW + 0.12], [r[0], low(r[1]), HW + 0.12], [r[0], r[1], HW + 0.12], [l[0], l[1], HW + 0.12]], LT); k.poly('ashlar', [[l[0], l[1], HW + 0.12], [r[0], r[1], HW + 0.12], [r[0], r[1], HW - 0.35], [l[0], l[1], HW - 0.35]], '#8f8e88'); k.poly('rock', [[r[0], low(r[1]), HW - 0.35], [l[0], low(l[1]), HW - 0.35], [l[0], l[1], HW - 0.35], [r[0], r[1], HW - 0.35]], T); }
    // thin metal railing
    const n = Math.round((hi - lo) / 2.4); for (let i = 0; i <= n; i++) { const x = lo + (hi - lo) * i / n; k.rod('metal', [x, DECK + 0.55, HW - 0.1], [x, DECK + 1.75, HW - 0.1], 0.028, '#5b6062'); } for (const y of [0.95, 1.35, 1.75]) k.rod('metal', [lo, DECK + y, HW - 0.1], [hi, DECK + y, HW - 0.1], 0.02, '#5b6062');
  });
  // piers, vaults, deck
  for (let i = 0; i <= V.count; i++) { const e = i === 0 || i === V.count, a = V.first - V.span / 2 + i * V.period - pier, b = a + pier; if (!e) { k.sides((a + b) / 2, 0, pier / 2, HW, (w, c) => { if (c === 'f' || c === 'b') k.poly('rock', [[-w - 0.22, -1.6, 0.22], [w + 0.22, -1.6, 0.22], [w, YS, 0], [-w, YS, 0]], T); else k.poly('rock', [[-w - 0.22, -1.6, 0.22], [w + 0.22, -1.6, 0.22], [w, YS, 0], [-w, YS, 0]], D); }); k.boxc('rock', (a + b) / 2, 0, pier / 2 + 0.42, HW + 0.42, -1.6, 0.7, D, 'frltk'); k.boxc('rock', (a + b) / 2, 0, pier / 2 + 0.12, HW + 0.12, YS - 0.35, YS, LT, 'frltkb'); k.collide(a - 0.3, b + 0.3, -HW - 0.3, HW + 0.3, 12); } else { const x = i ? a : b; k.sub(x, 0, i ? -1 : 1, 0, () => { k.poly('rock', [[-HW, -1.6, 0], [HW, -1.6, 0], [HW, YS, 0], [-HW, YS, 0]], D); k.box('rock', -HW - 0.12, HW + 0.12, YS - 0.35, YS, 0, 0.12, LT, 'frltb'); }); } }
  for (let i = 0; i < V.count; i++) { const H = head('seg', V.first + i * V.period, YS, V.span, RISE, 24); for (let j = 0; j < 24; j++) { const p = H[j], q = H[j + 1]; k.poly('rock', [[p[0], p[1], HW], [q[0], q[1], HW], [q[0], q[1], -HW], [p[0], p[1], -HW]], C(T, 0.7), 'd'); } }
  const a = x0 - 9, b = x1 + 9, Z = HW - 0.35, BAL = '#6f6a62'; k.poly('render', [[a, DECK, -Z], [b, DECK, -Z], [b, DECK, Z], [a, DECK, Z]], BAL, true); for (const [p, q] of [[a, a - RA], [b, b + RA]]) k.poly('render', [[p, DECK, -Z], [q, 0.12, -Z], [q, 0.12, Z], [p, DECK, Z]], '#5f6b45', true);
  for (const s of [-0.8, 0.8]) { k.box('metal', a, b, DECK + 0.1, DECK + 0.24, s - 0.035, s + 0.035, '#6b5344', 'frltk'); for (const [p, q] of [[a, a - RA], [b, b + RA]]) k.rod('metal', [p, DECK + 0.17, s], [q, 0.3, s], 0.05, '#6b5344'); } for (let x = a + 0.4; x < b; x += 0.8) k.box('paint', x - 0.12, x + 0.12, DECK, DECK + 0.1, -1.3, 1.3, '#5d5348', 't');
  k.collide(x0 - 9, x0, -HW, HW, 12); k.collide(x1, x1 + 9, -HW, HW, 12); for (const [p, s] of [[x0 - 9, -1], [x1 + 9, 1]]) for (let i = 0; i < 4; i++) { const u = p + s * RA * i / 4, v = p + s * RA * (i + 1) / 4; k.collide(Math.min(u, v), Math.max(u, v), -HW, HW, 12 * (1 - (i + 0.5) / 4)); }
};

// ================================================================================================ 8. Meath Chronicle, 12 Market Square
BUILD['meath-chronicle'] = (k, info) => {
  frontFrame(k, info, { ax: 24.1, az: -17, bx: 27.1, bz: -31.4, nx: -0.979, nz: -0.204 }); const W = info.front ? Math.hypot(info.front.bx - info.front.ax, info.front.bz - info.front.az) / 2 : 7.35, s = W / 7.35;
  const CR = '#f2dfc0', NV = '#263d54', NL = '#31495f', E = 7.8, ST = '#cbbfa8', ring = localRing(k, info), D = -8.2, xs = [-5.35, -2.6, -0.95, 0.9, 2.65, 4.75].map(x => x * s), ws = [];
  for (const x of xs) ws.push({ k: 'flat', cx: x, y0: 3.95, w: 0.82, h: 1.42, nx: 3, ny: 4, sash: true, depth: 0.16, sill: { tint: ST } }, { k: 'flat', cx: x, y0: 6.35, w: 0.76, h: 0.86, nx: 3, ny: 2, sash: true, depth: 0.16, sill: { tint: ST } });
  k.wall('render', rect(-W, W, 3.2, E), ws, { tint: CR }); k.sign('MEATH     CHRONICLE     PRINTING     WORKS', 0, 5.86, 0.012, W * 2 - 2.2, 0.44, { color: '#c9b48e', shade: '#8a7550', light: '#fff4dc', space: 10, size: 0.72 });
  const isFront = ring.findIndex((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.abs(p[1]) < 0.4 && Math.abs(q[1]) < 0.4 && Math.abs(p[0] - q[0]) > 8; }); k.prism('render', ring, 0, 4.4, { tint: '#d9d2c4', skip: isFront < 0 ? [] : [isFront], win: { y: [1.2], w: 1, h: 1.5, step: 5, min: 6 } });
  k.prism('render', [[-W, 0], [W, 0], [W, D], [-W, D]], 3.2, E, { tint: CR, skip: [0], cap: null, win: { y: [5.6], w: 0.9, h: 1.3, step: 4.5, min: 9 } }); const RY = 10.5; for (const q of [-1, 1]) k.sub(q * W, D / 2, q, 0, () => k.shape('render', [[D / 2, E], [-D / 2, E], [0, RY]], [], 0, CR)); k.gable(-W, W, D, 0, E, RY, 'x', 0.28, 0.02, '#c9c6c0'); k.chimney(-2.3 * s, D / 2 + 0.4, 0.55, 0.4, 9.6, 12.0, 'render', '#b9b2a2', 0); k.sub(W - 0.1, D / 2, 1, 0, () => k.ring('ashlar', [[-D / 2 + 0.3, E - 0.2], [0, RY + 0.05], [D / 2 - 0.3, E - 0.2]], false, 0.22, -0.3, 0.08, '#77756e', true)); k.sub(W - 0.4, D / 2, -1, 0, () => k.ring('ashlar', [[-D / 2 + 0.3, E - 0.2], [0, RY + 0.05], [D / 2 - 0.3, E - 0.2]], false, 0.22, -0.3, 0, '#77756e', true));
  // full-width navy timber shopfront with the carriage arch at the left
  const ga = -W + 0.45, gb = -W + 2.75, gate = { k: 'flat', cx: (ga + gb) / 2, y0: 0, w: gb - ga, h: 2.65, fill: 'none', depth: 0 }; const door = { k: 'flat', cx: -0.35, y0: 0.05, w: 0.98, h: 2.05, fill: 'door', leaves: 1, col: NV, depth: 0.12, panels: [[0.05, 0.3], [0.36, 0.62], [0.68, 0.95]] }, fan = { k: 'seg', rise: 0.16, cx: -0.35, y0: 2.2, w: 0.98, h: 0.26, n: 6, cell: 0, fr: '#1a2f47', depth: 0.1 };
  k.wall('paint', rect(-W, W, 0, 2.75), [gate, door, fan], { tint: NV, z: 0.05 }); for (const q of [ga, gb]) k.sub(q, -1.6, q === ga ? 1 : -1, 0, () => k.wall('rubble', rect(-1.65, 1.65, 0, 2.7), [], { tint: '#b5aa9c' })); k.box('paint', ga, gb, 0, 2.7, -3.3, -3.2, '#1a2430', 'f'); k.poly('paint', [[ga, 2.66, 0], [gb, 2.66, 0], [gb, 2.66, -3.2], [ga, 2.66, -3.2]], '#2a2622', 'd');
  for (const x of [-W + 0.2, gb + 0.2, gb + 1.35, -1.05, 0.4, 2.35 * s, W - 1.35, W - 0.2]) { k.box('paint', x - 0.13, x + 0.13, 0, 2.55, 0.05, 0.15, NL, 'frlt'); k.box('paint', x - 0.08, x + 0.08, 0.45, 2.35, 0.15, 0.17, NV); k.box('paint', x - 0.17, x + 0.17, 2.55, 2.75, 0.05, 0.22, NL, 'frltb'); k.box('paint', x - 0.17, x + 0.17, 0, 0.3, 0.05, 0.19, NL, 'frlt'); }
  const shutter = (a, b) => { k.box('paint', a, b, 0.62, 2.6, 0.05, 0.08, C(NV, 0.6), 'f'); for (let y = 0.66; y < 2.58; y += 0.1) k.box('paint', a, b, y, y + 0.075, 0.08, 0.1, NL, 'ftb'); k.box('paint', a - 0.05, b + 0.05, 0.52, 0.62, 0.05, 0.16, NL, 'frltb'); k.box('paint', a + 0.1, b - 0.1, 0.15, 0.45, 0.05, 0.08, NL, 'frltb'); }; shutter(gb + 1.55, -1.22); shutter(2.55 * s, W - 1.55);
  for (const x of [gb + 0.78, 1.0, 1.75, W - 0.78]) { k.box('paint', x - 0.32, x + 0.32, 0.55, 2.4, 0.05, 0.08, NL, 'frltb'); k.ring('paint', [[x + 0.24, 0.65], [x + 0.24, 1.3], ...circle(x, 1.5, 0.29, 16).filter(p => p[0] > x && p[1] < 1.72 && p[1] > 1.3), [x + 0.24, 1.75], ...head('round', x, 1.95, 0.48, 0, 10), [x - 0.24, 1.75], [x - 0.24, 0.65]], true, 0.03, 0.08, 0.105, NV, true); k.ring('paint', circle(x, 1.5, 0.2, 16), true, 0.05, 0.08, 0.11, NV, true); k.ring('paint', circle(x, 1.5, 0.08, 10), true, 0.04, 0.08, 0.12, NV, true); }
  k.box('paint', -W - 0.02, W + 0.02, 2.75, 3.25, 0, 0.24, NV, 'frltb'); k.box('paint', -W - 0.05, W + 0.05, 3.25, 3.33, 0, 0.36, NL, 'frltb'); k.sign('Meath Chronicle Ltd', -0.1, 2.99, 0.245, 4.4, 0.42, { color: '#e6cf9c', shade: '#0d1a28', size: 0.9, weight: 'normal', font: '"Old English Text MT", "UnifrakturMaguntia", Georgia, serif' }); const nS = 54; for (let i = 0; i < nS; i++) { const x = -W + (i + 0.5) * 2 * W / nS; k.box('paint', x - W / nS * 0.8, x + W / nS * 0.8, 3.33, 3.47, 0, 0.3, i % 2 ? '#6e767c' : '#7a8287', 'frlt'); }
  // scalloped lead flashing, lamps on the fascia, oval vents, street plaques, gutter and house number
  for (let i = 0; i < nS / 2; i++) { const x = -W + (i + 0.5) * 4 * W / nS, w = W / nS * 1.9; k.shape('paint', [[x + w, 3.36], [x - w, 3.36], ...head('round', x, 0, w * 2, 0, 6).reverse().map(([a, y]) => [a, 3.3 - y * 0.3]).slice(1, -1)].reverse(), [], 0.37, '#6e767c'); }
  for (const x of [-4.4 * s, -1.4 * s, 1.3 * s, 4.2 * s]) k.boxc('paint', x, 0.32, 0.08, 0.1, 3.47, 3.62, '#1b1d1f', 'frltk'); for (const x of [-1.75 * s, 3.65 * s]) { const o = rep(16, i => [x + Math.cos(i / 8 * Math.PI) * 0.22, 5.62 + Math.sin(i / 8 * Math.PI) * 0.12]); k.shape('paint', o, [], 0.03, '#191a1b'); k.ring('paint', o, true, 0.02, 0, 0.045, '#303234'); }
  k.box('paint', -W + 0.1, -W + 1.05, 3.95, 4.12, 0, 0.03, '#3a7f9f'); k.sign('MARKET SQUARE', -W + 0.575, 4.035, 0.035, 0.85, 0.12, { color: '#eef3f4', font: 'Arial, Helvetica, sans-serif' }); k.box('paint', W - 1.45, W - 0.2, 3.95, 4.16, 0, 0.03, '#6d1f2c'); k.sign('MARKET SQUARE', W - 0.825, 4.055, 0.035, 1.0, 0.13, { color: '#f0e6da', font: 'Arial, Helvetica, sans-serif' }); k.box('paint', -W - 0.05, W + 0.05, E - 0.1, E + 0.02, 0, 0.3, '#2a211d', 'frltb'); k.sign('12', 0.4, 2.2, 0.175, 0.16, 0.14, { color: '#d9d4c4' });
  k.rod('paint', [0.05, 3.4, 0.06], [0.05, E, 0.06], 0.045, '#1d1f20'); k.collide(-W, W, D, 0, 10); if (info.X) k.boxes.push([info.cx, info.cz, info.hw - 1, info.hd - 2.2, info.ang, 5]); k.light(0, 3.0, 1.4);
};

// ================================================================================================ 9. Newgrange Hotel, Bridge Street
// perimeter colliders for irregular footprints: one 1.6 m deep box just inside each wall of a ring (world coords, OSM winding)
const wallBoxes = (k, R, h, closed = true, min = 1.4) => { for (let i = 0; i < R.length - (closed ? 0 : 1); i++) { const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < min) continue; const t = Math.min(0.8, l / 2); k.boxes.push([(a[0] + b[0]) / 2 - dz / l * t, (a[1] + b[1]) / 2 + dx / l * t, l / 2, t, Math.atan2(dz, dx), h]); } };
BUILD['newgrange-hotel'] = (k, info) => {
  const [sx, sz] = shift(info, 'newgrange-hotel'), Y = '#f6eab0', WH = '#f7f5ee', GR = '#0e1012', PN = '#1a1e1f', GO = '#d9b24a', E = 9.7; const P = [[88.8, 170.1], [79.6, 155.6], [73.2, 145.5], [68.4, 131]].map(p => [p[0] + sx, p[1] + sz]);
  k.frame(0, 0, 0, 1); const ring = localRing(k, info), nearP = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6, skip = []; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; for (let j = 0; j < 3; j++) if ((nearP(p, P[j]) && nearP(q, P[j + 1])) || (nearP(q, P[j]) && nearP(p, P[j + 1]))) skip.push(i); });
  k.prism('render', ring, 0, E, { tint: Y, skip, win: { y: [1.1, 4.5, 7.3], w: 1.05, h: 1.4, step: 4.4, min: 6, o: { ny: 2 } }, cope: WH, inset: 0.35 });
  const win = (x, y, o = {}) => ({ k: 'flat', cx: x, y0: y, w: 1.05, h: 1.45, nx: 2, ny: 3, fr: WH, depth: 0.14, sur: { m: 'render', w: 0.2, out: 0.05, tint: WH, all: true }, ...o });
  const front = (a, b, fn) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L; k.frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, nx, nz); fn(L / 2); };
  const mansard = (a, b) => { k.poly('slate', [[a, E + 0.1, 0.05], [b, E + 0.1, 0.05], [b, E + 2.2, -0.9], [a, E + 2.2, -0.9]], '#9a9ca2'); k.poly('slate', [[a, E + 2.2, -0.9], [b, E + 2.2, -0.9], [b, E + 2.5, -5], [a, E + 2.5, -5]], '#8a8c92', true); for (const [x, d] of [[a, -1], [b, 1]]) k.poly('slate', d > 0 ? [[x, E, 0], [x, E, -5], [x, E + 2.5, -5], [x, E + 2.2, -0.9]] : [[x, E, -5], [x, E, 0], [x, E + 2.2, -0.9], [x, E + 2.5, -5]], '#9a9ca2'); k.poly('render', [[b, E, -5], [a, E, -5], [a, E + 2.5, -5], [b, E + 2.5, -5]], Y); k.box('render', a, b, E - 0.12, E + 0.12, 0, 0.22, WH, 'frltb'); };
  const dormer = x => { k.box('slate', x - 0.62, x + 0.62, E + 0.35, E + 1.95, -1, -0.02, '#8a8c92', 'rlt'); k.sub(x, -0.02, 0, 1, () => k.wall('render', rect(-0.62, 0.62, E + 0.35, E + 1.95), [{ k: 'flat', cx: 0, y0: E + 0.5, w: 0.9, h: 1.25, nx: 2, ny: 2, fr: WH, depth: 0.08 }], { tint: WH })); };
  const shop = (a, b, text, tw) => { k.box('paint', a, b, 0, 3.0, 0, 0.14, GR, 'frl'); k.box('paint', a - 0.04, b + 0.04, 3.0, 3.72, 0, 0.26, GR, 'frltb'); k.box('paint', a - 0.1, b + 0.1, 3.72, 3.86, 0, 0.48, PN, 'frltb'); k.box('paint', a + 0.1, b - 0.1, 3.08, 3.12, 0.26, 0.3, PN, 'ftb'); k.box('paint', a + 0.1, b - 0.1, 3.6, 3.64, 0.26, 0.3, PN, 'ftb'); for (const x of [a + 0.17, b - 0.17]) k.box('paint', x - 0.2, x + 0.2, 2.86, 3.78, 0.14, 0.4, PN, 'frlb'); k.sign(text, (a + b) / 2, 3.36, 0.27, tw * 1.25, 0.6, { color: GO, shade: '#2a1f08', space: 10 }); const n = Math.max(1, Math.round((b - a) / 2.6)), w = (b - a) / n; for (let i = 0; i < n; i++) { const c = a + (i + 0.5) * w, h = w / 2 - 0.36; k.glass(rect(c - h, c + h, 0.85, 2.6), 0.15, 2); k.ring('paint', rect(c - h, c + h, 0.85, 2.6), true, 0.05, 0.14, 0.18, GO, true); k.box('paint', c - 0.03, c + 0.03, 0.85, 2.6, 0.15, 0.19, GR, 'frl'); k.ring('paint', rect(c - h, c + h, 0.28, 0.62), true, 0.025, 0.14, 0.16, GO); k.ring('paint', rect(c - h, c + h, 2.72, 2.9), true, 0.02, 0.14, 0.16, GO); k.box('paint', c - h - 0.05, c + h + 0.05, 0.72, 0.8, 0.14, 0.24, PN, 'frltb'); k.box('paint', c - h, c + h, 2.12, 2.17, 0.15, 0.19, GR, 'ftb'); } for (let i = 0; i <= n; i++) { const x = Math.max(a + 0.17, Math.min(b - 0.17, a + i * w)); k.box('paint', x - 0.17, x + 0.17, 0, 3.0, 0.14, 0.23, PN, 'frl'); k.ring('paint', rect(x - 0.08, x + 0.08, 0.5, 2.7), true, 0.02, 0.23, 0.245, GO); } };
  const planters = (a, b) => { const n = Math.round((b - a) / 0.75); for (let i = 0; i < n; i++) { const x = a + (i + 0.5) * (b - a) / n; k.lathe('paint', x, 0.26, [[0.1, 3.86], [0.14, 4.08], [0, 4.08]], 7, '#a8532f'); if (i % 2) k.lathe('render', x, 0.26, [[0.17, 4.06], [0.2, 4.2], [0, 4.75]], 7, '#1f4a22'); else { k.ball('render', x, 4.14, 0.24, 0.2, '#4e7a33', 7); for (let j = 0; j < 7; j++) { const u = x + (j - 3) * 0.13, q = (i * 5 + j * 3) % 7 / 7; k.ball('render', u, 3.92 - q * 0.3, 0.49 + q * 0.05, 0.12, ['#5d8a3c', '#48702f', '#6b9147'][j % 3], 5); if (j % 2) k.ball('paint', u, 4.12 + q * 0.12, 0.44, 0.055, ['#c8283c', '#d94f78'][i % 4 ? 0 : 1], 5); } } }
    for (let i = 0; i < 2; i++) k.box('paint', i ? a + 0.05 : b - 0.13, i ? a + 0.13 : b - 0.05, 3.9, E - 0.15, 0.02, 0.12, '#e9e2c0', 'frl'); };
  const bands = w => { for (const y of [6.85]) k.box('render', -w, w, y, y + 0.12, 0, 0.06, WH, 'ftb'); };
  // northern stretch: slate mansard end with HOTEL, gabled centre over the entrance arch, then the start of the long pub front
  front(P[3], P[2], w => { const o = []; for (const x of [-w + 1.2, -w + 3.1, -1.75, -0.05, 2.2, w - 3.0, w - 1.2]) o.push(win(x, 4.55), win(x, 7.35)); k.wall('render', [[-w, 3.7], [w, 3.7], [w, E], [0.9, E], [0.9, E + 2.2], [-0.9, E + 3.4], [-2.7, E + 2.2], [-2.7, E], [-w, E]], [...o, { k: 'flat', cx: -0.9, y0: E + 0.4, w: 2.0, h: 1.3, nx: 4, ny: 2, fr: WH, depth: 0.14, sur: { m: 'render', w: 0.2, out: 0.05, tint: WH, all: true } }], { tint: Y, back: 0.4 }); bands(w); mansard(-w, -2.75); mansard(0.95, w); dormer(-w + 1.3); dormer(-w + 3.2); dormer(2.4); dormer(w - 1.5); k.gable(-2.7, 0.9, -4.5, -0.1, E + 2.2, E + 3.35, 'z', 0.15); k.quoins('render', -w, 1, 3.9, E - 0.2, 0, WH, 0.36, 0.5, 0.3);
    shop(-w, -2.8, 'HOTEL', 2.3); k.box('ashlar', -2.8, 1.0, 0, 3.86, 0, 0.1, '#7d7a72', 'f'); k.box('paint', -1.9, 0.1, 0, 2.55, 0.1, 0.12, '#15120f', 'f'); k.glass(rect(-1.7, -0.95, 0.1, 2.3), 0.13, 2); k.glass(rect(-0.85, -0.1, 0.1, 2.3), 0.13, 2); k.ring('ashlar', [[0.1, 0], ...head('seg', -0.9, 2.55, 2.0, 0.4, 10), [-1.9, 0]], false, 0.3, 0.1, 0.24, '#a39f94'); k.shape('paint', head('seg', -0.9, 2.55, 2.0, 0.4, 10), [], 0.13, '#15120f'); k.box('ashlar', -2.7, 0.9, 3.08, 3.72, 0.1, 0.24, '#8e8b82', 'frltb'); k.box('ashlar', -2.8, 1.0, 3.72, 3.86, 0.1, 0.44, '#8e8b82', 'frltb'); for (const x of [-2.45, 0.65]) { k.box('ashlar', x - 0.25, x + 0.25, 0, 3.08, 0.1, 0.3, '#99958a', 'frl'); k.box('ashlar', x - 0.31, x + 0.31, 0, 0.4, 0.1, 0.36, '#84817a', 'frlt'); k.box('ashlar', x - 0.31, x + 0.31, 2.85, 3.08, 0.1, 0.36, '#a8a499', 'frltb'); } for (const [x0, x1] of [[-1.7, -0.95], [-0.85, -0.1]]) { k.ring('paint', rect(x0, x1, 0.1, 2.3), true, 0.07, 0.12, 0.18, '#3a2417', true); k.rod('metal', [(x0 + x1) / 2 + (x0 < -1 ? 0.26 : -0.26), 0.9, 0.22], [(x0 + x1) / 2 + (x0 < -1 ? 0.26 : -0.26), 1.4, 0.22], 0.02, '#d2b36a'); } k.shape('ashlar', [[-1.02, 2.88], [-0.78, 2.88], [-0.72, 3.2], [-1.08, 3.2]], [], 0.27, '#b5b1a6');
    for (const s of [-1, 1]) { const q = [[-0.9 + s * 1.2, 0.5], [-0.9 + s * 1.2, 1.5]]; for (const [x, z] of q) { k.lathe('metal', x, z, [[0.16, 0], [0.16, 0.03], [0.03, 0.05], [0.03, 0.92], [0.05, 0.96], [0, 1.0]], 8, '#c9cdd0'); } k.rod('paint', [q[0][0], 0.88, 0.5], [q[0][0], 0.68, 1.0], 0.022, '#a01c2c'); k.rod('paint', [q[0][0], 0.68, 1.0], [q[0][0], 0.88, 1.5], 0.022, '#a01c2c'); }
    k.sign('ENTRANCE', -0.9, 3.38, 0.25, 1.7, 0.32, { color: GO, shade: '#2a2410', space: 6 }); shop(1.0, w, 'NEWGRANGE', 4.3); planters(-w, w); k.rod('metal', [1.4, 4.1, 0.3], [1.7, 6.6, 1.0], 0.025, '#c9ccd0'); for (const [i, c] of ['#1b8a4b', '#f4f4f0', '#ef7f2d'].entries()) for (const d of [0, 1]) { const q = [[1.52 + i * 0.03, 5.1, 0.6 + i * 0.32], [1.52 + (i + 1) * 0.03, 5.1, 0.6 + (i + 1) * 0.32], [1.68, 6.35, 0.92 + (i + 1) * 0.3], [1.68, 6.35, 0.92 + i * 0.3]]; k.poly('paint', d ? q.reverse() : q, c); } k.light(-0.9, 2.9, 1.2); });
  // southern stretch: long dark pub front, then plain painted wall with quoins
  front(P[2], P[0], w => { const cut = -w + 13, o = []; for (let i = 0; i < 11; i++) { const x = -w + 1.4 + i * (2 * w - 2.8) / 10; o.push(win(x, 4.55), win(x, 7.35)); if (x > cut + 0.9) o.push(win(x, 1.0)); } k.wall('render', rect(-w, w, 0, E), o, { tint: Y, back: 0.4 }); bands(w); mansard(-w, cut); for (let i = 0; i < 4; i++) dormer(-w + 1.8 + i * 3.1); k.gable(cut, w, -9, -0.05, E, E + 2.6, 'x', 0.3, 0.1, '#cfd0d4'); k.sub(w, -4.5, 1, 0, () => k.shape('render', [[-4.5, E], [4.5, E], [0, E + 2.6]], [], 0, Y)); shop(-w, cut, 'NEWGRANGE', 5.2); planters(-w, cut); k.quoins('render', cut + 0.35, 1, 0.3, E - 0.2, 0, WH, 0.36, 0.5, 0.3); k.quoins('render', w, -1, 0.3, E - 0.2, 0, WH, 0.36, 0.5, 0.3); k.box('render', cut, w, 0, 0.35, 0, 0.06, '#5c5a52', 'ft'); k.box('render', cut, w, 3.75, 3.88, 0, 0.06, WH, 'ftb'); k.light(-w + 5, 3.2, 1.4); });
  if (info.X) wallBoxes(k, Array.from(info.X, (x, i) => [x, info.Z[i]]), 10);
};

// 10. Solstice Arts Centre lives in its own file
BUILD.solstice = (k, info) => solstice(k, info, { ...TOOLS, wallBoxes });

// ================================================================================================ 11. Boyne House, Church Hill (1908)
BUILD['boyne-house'] = (k, info) => {
  frontFrame(k, info, { ax: 3.6, az: 127.2, bx: -8.8, bz: 129.9, nx: 0.213, nz: 0.977 }); const W = info.front ? Math.hypot(info.front.bx - info.front.ax, info.front.bz - info.front.az) / 2 : 6.35;
  const BK = '#c9b8a8', ST = '#c2beb3', D = C(ST, 0.86), G = 4.15, E = 11.3, Z = -11.5, BLU = '#2b4fa0', ring = localRing(k, info); const isF = ring.findIndex((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.abs(p[1]) < 0.4 && Math.abs(q[1]) < 0.4 && Math.abs(p[0] - q[0]) > 8; });
  k.prism('render', ring, 0, 7.4, { tint: '#a9a396', skip: isF < 0 ? [] : [isF], win: { y: [1.2, 4.4], w: 1, h: 1.6, step: 4.6, min: 9 } });
  const xs = [-2.95, -0.75, 1.45], ops = xs.map(x => ({ k: 'round', cx: x, y0: 1.15, w: 1.3, h: 1.55, n: 14, cell: 2, fr: BLU, fw: 0.1, nx: 2, ny: 2, depth: 0.3 })); ops.push({ k: 'round', cx: -5.0, y0: 0.15, w: 1.25, h: 2.5, n: 14, fill: 'door', col: BLU, fan: BLU, depth: 0.35 }, { k: 'round', cx: 4.35, y0: 0.7, w: 1.4, h: 2.15, n: 14, fill: 'door', col: '#ece9e0', fan: true, depth: 0.45 });
  k.wall('brick', rect(-W, W, 0, G), ops, { tint: BK }); for (const q of ops) { k.ring('render', head('round', q.cx, q.y0 + q.h, q.w, 0, 14), false, 0.27, 0, 0.09, ST); k.ring('render', head('round', q.cx, q.y0 + q.h, q.w + 0.5, 0, 14), false, 0.06, 0, 0.14, D);
    for (const e of [-1, 1]) { const x0 = q.cx + e * q.w / 2; for (let y = q.y0, j = 0; y < q.y0 + q.h - 0.05; y += 0.42, j++) { const w = j % 2 ? 0.27 : 0.38; k.box('render', Math.min(x0, x0 + e * w), Math.max(x0, x0 + e * w), y, Math.min(y + 0.41, q.y0 + q.h), 0, 0.09, C(ST, j % 2 ? 1 : 0.94)); } k.box('render', Math.min(x0 + e * 0.1, x0 + e * 0.4), Math.max(x0 + e * 0.1, x0 + e * 0.4), q.y0 + q.h - 0.06, q.y0 + q.h + 0.06, 0, 0.13, D, 'frltb'); } k.shape('ashlar', [[q.cx - 0.12, q.y0 + q.h + q.w / 2], [q.cx + 0.12, q.y0 + q.h + q.w / 2], [q.cx + 0.18, q.y0 + q.h + q.w / 2 + 0.36], [q.cx - 0.18, q.y0 + q.h + q.w / 2 + 0.36]], [], 0.16, ST); } for (const x of xs) k.box('ashlar', x - 0.8, x + 0.8, 1.0, 1.15, 0, 0.13, D, 'frltb');
  k.box('ashlar', -W, W, 0, 0.55, 0, 0.12, C(ST, 0.75), 'frlt'); k.box('render', -W, W, 3.62, 4.02, 0, 0.1, ST, 'frltb'); k.box('brick', -W, W, 4.02, 4.12, 0, 0.16, C(BK, 0.8), 'frltb'); k.box('brick', -W, W, 4.12, 4.22, 0, 0.24, C(BK, 0.9), 'frltb'); k.box('render', -W - 0.06, W + 0.06, 4.22, 4.31, 0, 0.32, D, 'frltb'); k.sign('BOYNE   HOUSE', -0.7, 3.82, 0.115, 4.4, 0.36, { color: '#15130f', space: 12, weight: 'bold' });
  const up = []; for (const x of [-2.95, -0.1, 3.3]) up.push({ k: 'flat', cx: x, y0: 5.0, w: 1.05, h: 2.05, nx: 1, ny: 2, sash: true, depth: 0.18, sill: { tint: ST }, sur: { w: 0.2, out: 0.05, tint: ST } }, { k: 'flat', cx: x, y0: 8.4, w: 1.05, h: 1.7, nx: 1, ny: 2, sash: true, depth: 0.18, sill: { tint: ST }, sur: { w: 0.2, out: 0.05, tint: ST } }); k.wall('brick', rect(-W, W, G, E), up, { tint: BK }); k.quoins('ashlar', W, -1, 4.3, E - 0.4, 0, ST, 0.36, 0.6, 0.36, 0.05);
  // toothed stone surrounds to the sashes, brick eaves courses, iron gutter and downpipe, notice case, lamp, shrubs, red street bollards
  for (const q of up) for (const e of [-1, 1]) for (let y = q.y0 + 0.1, j = 0; y < q.y0 + q.h; y += 0.36, j++) if (j % 2 === 0) { const x0 = q.cx + e * (q.w / 2 + 0.18); k.box('ashlar', Math.min(x0, x0 + e * 0.12), Math.max(x0, x0 + e * 0.12), y, y + 0.32, 0, 0.05, ST); }
  for (let i = 0; i < 3; i++) k.box('brick', -W, W, E - 0.5 + i * 0.14, E - 0.36 + i * 0.14, 0, 0.08 + i * 0.07, C(BK, 0.94 - i * 0.05), 'frltb'); k.box('paint', -W, W + 0.1, E - 0.08, E + 0.06, 0.2, 0.42, '#1c1d1e', 'frltkb'); k.rod('paint', [W + 0.12, 0.1, -0.35], [W + 0.12, E, -0.35], 0.055, '#1c1d1e');
  k.box('paint', 2.42, 3.02, 1.35, 2.5, 0, 0.1, '#4a2a1c', 'frltb'); k.shape('paint', [[2.36, 2.5], [3.08, 2.5], [2.72, 2.78]], [], 0.13, '#4a2a1c'); k.box('paint', 2.5, 2.94, 1.45, 2.4, 0.1, 0.105, '#8b6a4a', 'f'); k.boxc('paint', 4.35, 0.15, 0.09, 0.12, 3.0, 3.25, '#e9e6da', 'frltkb');
  for (let i = 0; i < 9; i++) k.ball('render', -3.6 + i * 0.75, 0.5 + (i % 3) * 0.08, 0.78, 0.42, ['#3f5f2d', '#4b6d35', '#365427'][i % 3], 7); for (const x of [-5.4, -2.2, 1.0, 4.2]) { k.lathe('paint', x, 3.1, [[0.11, 0], [0.11, 0.08], [0.07, 0.14], [0.065, 0.78], [0.1, 0.82], [0.06, 0.88], [0.09, 0.96], [0, 1.03]], 10, '#8c1f1c'); k.collideCyl(x, 3.1, 0.12, 1); }
  for (const [nx, x] of [[1, W], [-1, -W]]) k.sub(x, Z / 2, nx, 0, () => k.wall(nx > 0 ? 'render' : 'brick', rect(Z / 2, -Z / 2, 0, E), nx > 0 ? [] : [-3, 0.6].flatMap(c => [5.0, 8.4].map(y => ({ k: 'flat', cx: c, y0: y, w: 1.05, h: 1.8, ny: 2, sash: true, sill: { tint: ST }, sur: { w: 0.2, out: 0.05, tint: ST } }))), { tint: nx > 0 ? '#8d8a82' : BK })); k.sub(0, Z, 0, -1, () => k.wall('render', rect(-W, W, 7, E), [], { tint: '#a9a396' }));
   k.hip(-W, W, Z, 0, E, 2.6, 0.35, '#c5c6ca'); k.chimney(W - 0.6, -4, 0.4, 0.9, E, 14.6, 'brick', BK, 4); k.chimney(-W + 2.4, -7.5, 0.9, 0.4, E, 14.4, 'brick', BK, 4);
  // round corner turret carried on a corbel, conical cap
  { const x = -W + 0.35, z = -0.35, r = 1.3; k.lathe('ashlar', x, z, [[0.35, 3.5], [0.7, 3.75], [1.05, 4.0], [r + 0.08, 4.25], [r + 0.08, 4.4], [r, 4.42]], 24, ST); k.lathe('brick', x, z, [[r, 4.4], [r, 12.2]], 24, BK); for (const y of [8.22, 4.85]) k.lathe('ashlar', x, z, [[r, y], [r + 0.13, y], [r + 0.13, y + 0.14], [r, y + 0.16]], 24, D); k.lathe('brick', x, z, [[r, 10.7], [r + 0.1, 10.78], [r + 0.2, 10.95], [r + 0.2, 11.02], [r, 11.1]], 24, C(BK, 0.85)); for (const a of [-1.2, -0.4, 0.4, 1.2]) k.sub(x + Math.sin(a) * (r - 0.02), z + Math.cos(a) * (r - 0.02), Math.sin(a), Math.cos(a), () => k.shape('paint', head('round', 0, 11.5, 0.2, 0, 8).concat([[-0.1, 11.3], [0.1, 11.3]]), [], 0.05, '#1a1614')); k.lathe('paint', x, z, [[r, 12.2], [r + 0.34, 12.32], [r + 0.34, 12.5], [r, 12.52]], 8, '#1f2021', true); k.lathe('slate', x, z, [[r + 0.38, 12.48], [0.03, 14.3]], 8, '#aeb0b6', true); k.lathe('metal', x, z, [[0.06, 14.2], [0.05, 14.6], [0.1, 14.7], [0, 14.8]], 8, '#55585a');
    for (const a of [-1.1, -0.25, 0.6]) for (const [y, h] of [[5.0, 2.0], [8.4, 1.75]]) k.sub(x + Math.sin(a) * (r - 0.02), z + Math.cos(a) * (r - 0.02), Math.sin(a), Math.cos(a), () => { const P = rect(-0.33, 0.33, y, y + h); k.glaze(P, 0.05, { nx: 1, ny: 2, sash: true, fr: '#f1efe8' }); k.ring('ashlar', P, true, 0.15, -0.12, 0.12, ST, true); }); }
  for (const [a, b] of [[-4.1, 3.4], [5.3, W]]) { k.box('ashlar', a, b, 0, 0.3, 1.25, 1.45, D, 'frltk'); k.railing([a, 1.35], [b, 1.35], { y: 0.3, h: 0.95, step: 0.14, post: 1.9, spear: true, tint: '#5b1417' }); } for (let i = 0; i < 4; i++) k.box('ashlar', 3.5, 5.2, 0, 0.17 * (4 - i), 0, 0.35 + i * 0.32, D, 'frlt');
  k.collide(-W, W, Z, 0, 12); if (info.X) k.boxes.push([info.cx, info.cz, info.hw - 0.5, info.hd - 1, info.ang, 7.5]); k.light(4.35, 3.2, 1.2);
};

// ================================================================================================ 12. Athlumney Castle (ruin)
BUILD['athlumney-castle'] = (k, info) => {
  const [sx, sz] = shift(info, 'athlumney-castle'); k.frame(601.2 + sx, 326.6 + sz, 0.866, 0.5); const T = '#b3bac4', A = '#c3c7cb', r = rng(404), TH = 0.95, HL = 11.4;
  const rag = (pts, amp = 0.16) => { const o = []; for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.42)); for (let j = 0; j < n; j++) o.push([x0 + (x1 - x0) * j / n, y0 + (y1 - y0) * j / n + (i || j ? (r() - 0.5) * amp * 2 : 0)]); } o.push(pts[pts.length - 1]); return o; };
  const slab = (x0, x1, top, ops, th = TH, y0 = 0) => { // free-standing thick wall: both faces, reveals and a broken top
    const t = rag(top), out = [[x0, y0], [x1, y0], ...t.slice().reverse()]; for (const q of ops) { q.fill = 'none'; q.depth = th; q.rev = 'rubble'; q.revTint = C(T, 0.85); } k.wall('rubble', out, ops, { tint: T }); k.shape('rubble', out, ops.map(q => q.pts), -th, C(T, 0.9), -1); for (let i = 0; i < t.length - 1; i++) k.poly('rubble', [[t[i][0], t[i][1], 0], [t[i + 1][0], t[i + 1][1], 0], [t[i + 1][0], t[i + 1][1], -th], [t[i][0], t[i][1], -th]], '#8f9184', true); for (const [x, y, s] of [[x0, top[0][1], -1], [x1, top[top.length - 1][1], 1]]) k.poly('rubble', s > 0 ? [[x, y0, 0], [x, y0, -th], [x, y, -th], [x, y, 0]] : [[x, y0, -th], [x, y0, 0], [x, y, 0], [x, y, -th]], T);
    for (const q of ops) if (q.mul) { const [a, b] = q.mul, X0 = q.cx - q.w / 2, z = -0.35; for (let i = 1; i < a; i++) k.box('ashlar', X0 + q.w * i / a - 0.06, X0 + q.w * i / a + 0.06, q.y0, q.y0 + q.h, z, z + 0.16, A, 'frlk'); for (let i = 1; i < b; i++) k.box('ashlar', X0, X0 + q.w, q.y0 + q.h * i / b - 0.06, q.y0 + q.h * i / b + 0.06, z, z + 0.16, A, 'ftbk'); k.ring('ashlar', q.pts, true, 0.16, 0, 0.05, A); k.box('ashlar', q.cx - q.w / 2 - 0.3, q.cx + q.w / 2 + 0.3, q.y0 + q.h + 0.16, q.y0 + q.h + 0.28, 0, 0.14, A, 'frltb'); } };
  const mw = (cx, y0, w = 1.9, h = 1.6, mul = [4, 2]) => ({ k: 'flat', cx, y0, w, h, mul });
  // show wall: four pointed gables with mullioned windows
  const gx = [-8.5, -2.7, 2.7, 8.0], ap = [11.9, 11.4, 10.6, 10.1], half = 2.35, base = 7.9, top = [[-HL, 11.2], [-HL + 0.9, 11.4], [-HL + 0.95, 8.6]]; gx.forEach((x, i) => top.push([x - half + (i ? 0 : 0.35), base + 0.2], [x - 0.35, ap[i]], [x + 0.35, ap[i]], [x + half, base])); top.push([HL, 7.6]);
  slab(-HL, HL, top, [...gx.map((x, i) => mw(x, 4.2, i ? 1.8 : 2.3, 1.65)), ...gx.map((x, i) => mw(x, 7.35, i ? 1.6 : 1.9, 1.6, [3, 2])), mw(-6.2, 1.0, 1.1, 1.3, [2, 1]), mw(5.6, 1.0, 1.1, 1.3, [2, 1]), { k: 'round', cx: 0, y0: 0, w: 1.5, h: 1.9 }]);
  k.sub(0, -8.9, 0, -1, () => slab(-HL, HL, [[-HL, 7.4], [-8, 7.9], [-6, 10.6], [-5.6, 10.6], [-3.6, 7.6], [-1, 5.4], [2, 5.0], [4, 7.6], [6, 10.8], [6.5, 10.8], [8.6, 7.8], [HL, 8.4]], [mw(-6, 4.2), mw(6.2, 4.2), mw(6.2, 7.3, 1.6, 1.5, [3, 2]), { k: 'round', cx: -2.5, y0: 0, w: 1.6, h: 2.0 }, mw(1.8, 1.4, 1.3, 1.5, [2, 2])]));
  k.sub(-HL, -4.45, -1, 0, () => slab(-3.52, 3.52, [[-3.52, 8.2], [-0.9, 11.4], [-0.8, 13.2], [0.8, 13.2], [0.9, 11.4], [3.52, 8.2]], [mw(0, 3.6, 2.2, 2.2, [4, 2]), mw(0, 7.2, 1.8, 1.6, [3, 2])])); k.sub(HL, -4.45, 1, 0, () => slab(-3.52, 3.52, [[-3.52, 7.6], [0, 9.6], [3.52, 8.2]], [{ k: 'round', cx: 1.2, y0: 0, w: 1.2, h: 1.8 }]));
  k.sub(2.7, -4.45, 1, 0, () => slab(-3.5, 3.5, [[-3.5, 6.5], [-1, 6.9], [1, 4.4], [3.5, 5.2]], [{ k: 'flat', cx: -1.6, y0: 0, w: 1.3, h: 2.2 }], 0.7));
  // older tower house standing forward at the north end, square corner turrets
  { const x0 = 11.5, x1 = 20.6, z0 = 0.05, z1 = 7.5, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = (x1 - x0) / 2, hd = (z1 - z0) / 2; const slit = (x, y, h = 1.1) => ({ k: 'flat', cx: x, y0: y, w: 0.28, h, n: 6 });
    k.sides(cx, cz, hw, hd, (w, c) => slab(-w, w, c === 'r' ? [[-w, 11.4], [-w * 0.3, 11.0], [0, 9.8], [w * 0.4, 11.6], [w, 11.8]] : [[-w, 11.4], [-w * 0.2, 11.6], [w * 0.5, 11.2], [w, 11.8]], [slit(-w * 0.45, 2.4), slit(w * 0.35, 5.2), slit(-w * 0.2, 8.2, 0.9), ...(c === 'f' ? [mw(w * 0.3, 8.0, 0.9, 1.4, [2, 2])] : c === 'r' ? [{ k: 'round', cx: -0.6, y0: 7.4, w: 1.1, h: 1.3 }] : [])], 1.1));
    for (const [a, b, s, h] of [[x0 + 0.6, z1 - 0.4, 1.25, 13.2], [x1 + 0.9, z1 - 0.1, 1.55, 13.0], [x1 + 0.9, z0 + 0.6, 1.45, 14.0], [x0 + 0.5, z0 + 0.8, 1.0, 13.7]]) k.sides(a, b, s, s, w => { slab(-w, w, [[-w, h], [-w * 0.3, h + 0.25], [w * 0.4, h - 0.1], [w, h]], [slit(0, 4 + w), slit(0, 9.4, 0.8)], 0.5); k.poly('rubble', [[-w - 0.14, 0, 0.14], [w + 0.14, 0, 0.14], [w, 2.6, 0], [-w, 2.6, 0]], T); });
    k.box('ashlar', x0 + 1.9, x1 - 0.7, 9.7, 9.9, z1, z1 + 0.1, A, 'frltb'); k.collide(x0 - 0.6, x1 + 2.3, z0, z1 + 1.3, 13); }
  k.collide(-HL, -0.75, -TH, 0, 9); k.collide(0.75, HL, -TH, 0, 9); k.collide(-HL, 1.7, -8.9, -7.95, 8); k.collide(3.3, HL, -8.9, -7.95, 8); k.collide(-HL, -HL + TH, -8.9, 0, 9); k.collide(HL - TH, HL, -5.05, 0, 8); k.collide(HL - TH, HL, -8.9, -6.25, 8); k.collide(2, 2.7, -2.2, 0, 6); k.collide(2, 2.7, -8.9, -3.5, 6); // doorways stay open
};

// ================================================================================================ 13. Lyric Cinema, Brews Hill (Art Deco, now flats)
BUILD['lyric-cinema'] = (k, info) => {
  const [sx, sz] = shift(info, 'lyric-cinema'); k.frame(-330.65 + sx, 163.6 + sz, -0.382, -0.924); const WH = '#fbfaf5', K = '#26282a', PK = '#e3c5bd', H = 7.7, TH = 10.4, ring = localRing(k, info);
  k.prism('render', ring.map(([x, z]) => [Math.max(-8.6, Math.min(8.6, x)), Math.min(z, -2.2)]).filter((p, i, a) => { const q = a[(i + 1) % a.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.3; }), 0, 6.6, { tint: '#b9b6ae', win: { y: [1.2, 4.0], w: 1.1, h: 1.4, step: 4.4, min: 6, o: { fr: '#2d2f31' } }, capTint: '#7a7c7d' }); k.gable(-1.6, 8.5, -43.5, -2.4, 6.6, 8.6, 'z', 0.1, 0, '#b8babd'); k.sub(3.45, -2.4, 0, 1, () => k.shape('render', [[-5.05, 6.5], [5.05, 6.5], [0, 8.6]], [], 0, WH)); k.sub(3.45, -43.5, 0, -1, () => k.shape('render', [[-5.05, 6.5], [5.05, 6.5], [0, 8.6]], [], 0, '#b9b6ae'));
  // foyer block with a rounded left end, long strip window and cantilevered canopy
  const r = 2.2, x0 = -3.6, x1 = 4.2; k.wall('render', rect(x0 + r, x1, 3.3, H), [{ k: 'flat', cx: 1.55, y0: 4.95, w: 4.3, h: 1.25, cell: 0, fr: K, fw: 0.07, bw: 0.05, nx: 10, ny: 3, depth: 0.16 }], { tint: WH }); k.box('render', -0.8, 3.9, 6.2, 6.38, 0, 0.22, K, 'frltb'); k.box('render', -0.8, 3.9, 4.77, 4.95, 0, 0.18, K, 'frltb');
  k.lathe('render', x0 + r, -r, [[r, 0], [r, H]], 14, WH, false, 0, -Math.PI / 2, 0); k.sub(x0, -r - 1.4, -1, 0, () => k.wall('render', rect(-1.45, 1.45, 0, H), [], { tint: WH })); k.lathe('render', x0 + r, -r, [[r, H - 0.02], [r + 0.16, H], [r + 0.16, H + 0.2], [r - 0.2, H + 0.2]], 14, K, false, 0, -Math.PI / 2, 0); k.box('render', x0 + r, x1, H, H + 0.2, -0.3, 0.16, K, 'frltb'); k.poly('render', [[x0 + 0.4, H + 0.05, 0], [x1, H + 0.05, 0], [x1, H + 0.05, -4], [x0, H + 0.05, -4]], '#8a8c8d', true);
  k.wall('render', rect(x0 + r, x1, 0, 3.3), [{ k: 'flat', cx: 1.85, y0: 0.36, w: 3.9, h: 2.6, fill: 'none', depth: 1.2, revTint: PK }], { tint: WH }); k.sub(1.85, -1.2, 0, 1, () => { k.glass(rect(-1.95, 1.95, 0.36, 2.96), 0, 2); for (let i = 0; i <= 6; i++) k.box('paint', -1.95 + i * 0.65 - 0.05, -1.95 + i * 0.65 + 0.05, 0.36, 2.96, 0, 0.09, K, 'frl'); for (const y of [0.4, 0.95, 1.6, 2.25, 2.9]) k.box('paint', -1.95, 1.95, y - 0.035, y + 0.035, 0, 0.08, K, 'ftb'); }); for (let i = 0; i < 2; i++) k.box('ashlar', -0.3, x1, 0, 0.36 - i * 0.18, -1.2, 0.35 + i * 0.35, '#b1aea6', 'frlt');
  { const o = [[x1, 2.2]]; for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 * i / 10; o.push([x0 + 1.6 - Math.sin(a) * 2.4, 2.2 * Math.cos(a)]); } const P = [[x1, -0.02], ...o]; for (let i = 0; i < o.length - 1; i++) { const a = o[i], b = o[i + 1]; k.poly('paint', [[b[0], 3.05, b[1]], [a[0], 3.05, a[1]], [a[0], 3.5, a[1]], [b[0], 3.5, b[1]]], K); } for (const [y, d, c] of [[3.5, true, '#3c3e40'], [3.05, 'd', WH]]) for (let i = 1; i < P.length - 1; i++) k.poly('render', [[P[0][0], y, P[0][1]], [P[i][0], y, P[i][1]], [P[i + 1][0], y, P[i + 1][1]]], c, d); k.rod('paint', [-2.6, 0, 1.3], [-2.6, 3.05, 1.3], 0.05, K);
    for (const y of [3.12, 3.42]) for (let i = 0; i < o.length - 1; i++) k.rod('paint', [o[i][0], y, o[i][1]], [o[i + 1][0], y, o[i + 1][1]], 0.035, '#3d4042'); for (let i = 0; i < 5; i++) { k.boxc('paint', -2 + i * 1.35, 1.0, 0.16, 0.16, 3.0, 3.05, '#f6efdc', 'frlb'); } }
  // side window and black plinth of the foyer, entrance doors with push bars, handrails, coping and rainwater pipes
  k.box('render', x0 + r, -0.12, 0, 0.42, 0, 0.05, K, 'ftr'); k.lathe('render', x0 + r, -r, [[r + 0.05, 0], [r + 0.05, 0.42], [r, 0.44]], 14, K, false, 0, -Math.PI / 2, 0); k.sub(x0, -r - 1.4, -1, 0, () => { k.glass(rect(-0.55, 0.55, 1.1, 2.5), 0.02, 0); k.ring('paint', rect(-0.6, 0.6, 1.05, 2.55), true, 0.08, 0, 0.08, K, true); });
  for (let i = 0; i < 6; i++) { const x = -0.1 + (i + 0.5) * 0.65; if (i > 0 && i < 5) { k.rod('metal', [x + (i % 2 ? 0.2 : -0.2), 1.15, -1.02], [x + (i % 2 ? 0.2 : -0.2), 1.75, -1.02], 0.018, '#d3d7d9'); k.box('metal', x - 0.26, x + 0.26, 0.44, 0.64, -1.12, -1.1, '#8b8f92', 'f'); } }
  for (const x of [-0.05, 1.9]) { k.rod('paint', [x, 0.2, 0.9], [x, 1.1, 0.9], 0.022, K); k.rod('paint', [x, 0.36, -0.6], [x, 1.25, -0.6], 0.022, K); k.rod('paint', [x, 1.1, 0.95], [x, 1.25, -0.65], 0.024, K); }
  for (let i = 0; i < 4; i++) k.boxc('metal', 6.35 + 2.44 * Math.sin(0.35), 3.0 + 2.44 * Math.cos(0.35), 0.05, 0.08, 5.6 + i * 0.42, 5.68 + i * 0.42, '#8d9091', 'frltkb'); { const a = 1.25, q = 2.5, x = 6.35 + Math.sin(a) * q, z = 3.0 + Math.cos(a) * q; k.rod('render', [x, 0.75, z], [x, 7.6, z], 0.05, '#e4e2da'); k.boxc('render', x, z, 0.12, 0.12, 7.6, 7.9, '#e4e2da', 'frltkb'); }
  // yard gate between two black piers beside the tower
  { const zf = 3.4, xa = 9.15, xb = 11.6; for (const x of [xa, xb]) { k.boxc('render', x, zf, 0.3, 0.3, 0, 2.15, K); k.boxc('render', x, zf, 0.37, 0.37, 2.15, 2.32, '#1b1d1f', 'frltkb'); k.collide(x - 0.3, x + 0.3, zf - 0.3, zf + 0.3, 2.3); } k.box('paint', xa + 0.3, xb - 0.3, 0.08, 1.95, zf - 0.04, zf + 0.04, '#17191b', 'frltkb'); for (let i = 1; i < 9; i++) { const x = xa + 0.3 + i * (xb - xa - 0.6) / 9; k.box('paint', x - 0.012, x + 0.012, 0.1, 1.93, zf + 0.04, zf + 0.055, '#2c2f31', 'frl'); } k.sign('NO PARKING', (xa + xb) / 2, 1.5, zf + 0.06, 1.0, 0.17, { color: '#eceae2', font: 'Arial, Helvetica, sans-serif' }); k.collide(xa, xb, zf - 0.08, zf + 0.08, 2); }
  // rounded stair tower with the tall gridded window
  { const cx = 6.35, cz = 3.0, R = 2.45, a0 = -Math.PI / 2, a1 = Math.PI / 2, wa = -1.2, wb = -0.2, y0 = 1.6, y1 = 7.6; const arc = (m, rr, ya, yb, a, b, c, n = 12) => k.lathe(m, cx, cz, [[rr, ya], [rr, yb]], n, c, false, 0, a, b);
    arc('render', R, 0, 0.75, a0, a1, K, 20); arc('render', R, 0.75, y0, a0, a1, WH, 20); arc('render', R, y1, TH, a0, a1, WH, 20); arc('render', R, y0, y1, a0, wa, WH, 4); arc('render', R, y0, y1, wb, a1, WH, 14);
    const cols = 5, rows = 13; for (let i = 0; i < cols; i++) { const a = wa + (wb - wa) * (i + 0.5) / cols, h = R * Math.sin((wb - wa) / cols / 2) * 0.97; k.sub(cx + Math.sin(a) * (R - 0.14), cz + Math.cos(a) * (R - 0.14), Math.sin(a), Math.cos(a), () => { const P = rect(-h, h, y0, y1); k.glass(P, 0, 0, [0.8, 0.85, 0.9]); for (const x of [-h, h]) k.box('paint', x - 0.03, x + 0.03, y0, y1, 0, 0.07, K, 'frl'); for (let j = 0; j <= rows; j++) { const y = y0 + (y1 - y0) * j / rows; k.box('paint', -h, h, y - 0.025, y + 0.025, 0, 0.06, K, 'ftb'); } }); } for (const a of [wa, wb]) k.poly('render', [[cx + Math.sin(a) * (R - 0.14), y0, cz + Math.cos(a) * (R - 0.14)], [cx + Math.sin(a) * R, y0, cz + Math.cos(a) * R], [cx + Math.sin(a) * R, y1, cz + Math.cos(a) * R], [cx + Math.sin(a) * (R - 0.14), y1, cz + Math.cos(a) * (R - 0.14)]][a === wa ? 'slice' : 'reverse'](), K);
    for (const y of [y0 - 0.16, y1]) k.lathe('render', cx, cz, [[R - 0.15, y], [R + 0.16, y], [R + 0.16, y + 0.17], [R - 0.15, y + 0.17]], 8, K, false, 0, wa - 0.05, wb + 0.05); k.lathe('render', cx, cz, [[R, TH - 0.02], [R + 0.12, TH], [R + 0.12, TH + 0.2], [0.01, TH + 0.2]], 20, K, false, 0, a0, a1);
    for (const s of [-1, 1]) k.sub(cx + s * R, (cz - 2.4) / 2, s, 0, () => { const w = (cz + 2.4) / 2; k.wall('render', rect(-w, w, 0, TH), [], { tint: s > 0 ? '#e9e6de' : WH }); k.box('render', -w, w, TH, TH + 0.2, -0.2, 0.12, K, 'frltb'); }); k.sub(cx, -2.4, 0, -1, () => k.wall('render', rect(-R, R, 6, TH), [], { tint: '#d9d6cc' })); k.poly('render', [[cx - R, TH + 0.1, -2.4], [cx + R, TH + 0.1, -2.4], [cx + R, TH + 0.1, cz], [cx - R, TH + 0.1, cz]], '#7c7e7f', true); k.collide(cx - R, cx + R, -2.4, cz + 1.9, TH); }
  k.collide(-3.5, 4, -9.4, 0, 8); k.collide(-1.6, 8.5, -44, -2.4, 8); k.light(1.8, 2.8, 1);
};
