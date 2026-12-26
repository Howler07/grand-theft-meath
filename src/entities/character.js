// Character: a realistic rigged model when the files under assets/models/people are loaded (riggedcharacter.js), otherwise the
// procedural fallback in this file. Both share one interface, so owners never need to know which one they hold.
// Procedural humanoid characters: parametric skinned mesh + fully procedural animation (no external assets).
// Model space: feet at y = 0, facing +Z, metres.
import * as THREE from 'three';
import { TAU, clamp, clamp01, lerp, smoothstep, mulberry32, pick } from '../core/util.js';
import { people } from './characterassets.js';
import { RiggedCharacter } from './riggedcharacter.js';

export const charMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0 });
const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, armL: 5, foreL: 6, handL: 7, armR: 8, foreR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15];
const SKIN = ['#f1d3bd', '#e8c4a8', '#f4dccb', '#d9a983', '#c08a62', '#8d5a3b', '#f0cdb6', '#eac9b0'];
const HAIR = ['#3a2a1e', '#1c1612', '#6b4a2b', '#b98a4a', '#a5421f', '#c96a2c', '#8a8a86', '#d9c79a', '#2b2320'];
const hexToLin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

// Growable scratch buffers shared by every build (a character is built synchronously, then copied out).
const MAXV = 16000, MAXI = 60000;
const S_POS = new Float32Array(MAXV * 3), S_NOR = new Float32Array(MAXV * 3), S_COL = new Float32Array(MAXV * 3), S_SI = new Uint8Array(MAXV * 4), S_SW = new Float32Array(MAXV * 4), S_IDX = new Uint16Array(MAXI);

// Mesh builder working in k = 1 metres. Surfaces are lists of vertex rings stitched together.
// Winding convention: rings run front (+Z) -> left (+X) -> back -> right, successive rings run downwards.
class SkinBuf {
  constructor() { this.n = 0; this.ni = 0; this.welds = []; }
  // w: flat list of [bone, weight, bone, weight, ...] (max 4 influences, normalised here)
  v(p, c, w) {
    const i = this.n++, a = i * 3, q = i * 4; S_POS[a] = p[0]; S_POS[a + 1] = p[1]; S_POS[a + 2] = p[2]; S_COL[a] = c[0]; S_COL[a + 1] = c[1]; S_COL[a + 2] = c[2];
    let sum = 0; for (let j = 0; j < w.length; j += 2) sum += w[j + 1];
    for (let j = 0; j < 4; j++) { const on = j * 2 < w.length; S_SI[q + j] = on ? w[j * 2] : 0; S_SW[q + j] = on ? w[j * 2 + 1] / sum : 0; }
    return i;
  }
  tri(a, b, c) { S_IDX[this.ni++] = a; S_IDX[this.ni++] = b; S_IDX[this.ni++] = c; }
  stitch(A, C, closed = true) { const n = A.length, m = closed ? n : n - 1; for (let i = 0; i < m; i++) { const j = (i + 1) % n; this.tri(A[i], C[i], A[j]); this.tri(A[j], C[i], C[j]); } }
  capTop(A, p, c, w) { const m = this.v(p, c, w); for (let i = 0; i < A.length; i++) this.tri(m, A[i], A[(i + 1) % A.length]); }
  capBottom(A, p, c, w) { const m = this.v(p, c, w); for (let i = 0; i < A.length; i++) this.tri(m, A[(i + 1) % A.length], A[i]); }
  weld(A, C) { for (let i = 0; i < A.length; i++) this.welds.push(A[i], C[i]); } // share normals across a colour seam
  // Rings at descending heights ys; every height in `edges` becomes a crisp colour seam. emit(y, colourY, j) -> vertex index.
  loft(ys, edges, n, emit, closed = true) {
    const rows = []; for (const y of ys) if (!edges.some(e => Math.abs(e - y) < 0.004)) rows.push([y, y, false]);
    for (const e of edges) if (e < ys[0] && e > ys[ys.length - 1]) rows.push([e, e + 1e-4, false], [e, e - 1e-4, true]);
    rows.sort((a, b) => b[1] - a[1]); const out = []; let prev = null;
    for (const [y, yc, seam] of rows) { const R = new Array(n); for (let j = 0; j < n; j++) R[j] = emit(y, yc, j); if (prev) { if (seam) this.weld(prev, R); else this.stitch(prev, R, closed); } out.push(R); prev = R; }
    return out;
  }
  // Round tube along a path. pts: [x, y, z, radius]; ref: a direction not parallel to the path.
  tube(pts, segs, ref, col, w, squash = 1) {
    const N = pts.length; let prev = null;
    for (let r = 0; r < N; r++) {
      const p = pts[r], a = pts[Math.max(0, r - 1)], b = pts[Math.min(N - 1, r + 1)]; let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; let l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      const d = ref[0] * dx + ref[1] * dy + ref[2] * dz; let ux = ref[0] - dx * d, uy = ref[1] - dy * d, uz = ref[2] - dz * d; l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
      const vx = uy * dz - uz * dy, vy = uz * dx - ux * dz, vz = ux * dy - uy * dx; const R = []; const c = typeof col === 'function' ? col(r / (N - 1)) : col, ww = typeof w === 'function' ? w(r / (N - 1)) : w;
      for (let s = 0; s < segs; s++) { const t = s / segs * TAU, cs = Math.cos(t) * p[3], sn = Math.sin(t) * p[3] * squash; R.push(this.v([p[0] + ux * cs + vx * sn, p[1] + uy * cs + vy * sn, p[2] + uz * cs + vz * sn], c, ww)); }
      if (prev) this.stitch(prev, R); else this.capTop(R, [p[0] - dx * p[3] * 0.4, p[1] - dy * p[3] * 0.4, p[2] - dz * p[3] * 0.4], c, ww);
      if (r === N - 1) this.capBottom(R, [p[0] + dx * p[3] * 0.6, p[1] + dy * p[3] * 0.6, p[2] + dz * p[3] * 0.6], c, ww); prev = R;
    }
  }
  // Rounded box: superelliptic rings with softened top and bottom.
  pad(c, hx, hy, hz, col, w, n = 12) {
    const ex = 0.5; let prev = null; for (const [t, s] of [[1, 0.8], [0.9, 0.96], [0.6, 1], [-0.6, 1], [-0.9, 0.96], [-1, 0.8]]) { const R = []; for (let j = 0; j < n; j++) { const a = j / n * TAU, sn = Math.sin(a), cs = Math.cos(a); R.push(this.v([c[0] + Math.sign(sn) * Math.abs(sn) ** ex * hx * s, c[1] + t * hy, c[2] + Math.sign(cs) * Math.abs(cs) ** ex * hz * s], col, w)); } if (prev) this.stitch(prev, R); else this.capTop(R, [c[0], c[1] + hy, c[2]], col, w); prev = R; }
    this.capBottom(prev, [c[0], c[1] - hy, c[2]], col, w);
  }
  build(k) {
    const n = this.n, ni = this.ni, P = S_POS, N = S_NOR; N.fill(0, 0, n * 3);
    for (let i = 0; i < ni; i += 3) { const a = S_IDX[i] * 3, b = S_IDX[i + 1] * 3, c = S_IDX[i + 2] * 3; const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[c] - P[a], by = P[c + 1] - P[a + 1], bz = P[c + 2] - P[a + 2]; const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; for (const q of [a, b, c]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; } }
    const W = this.welds; for (let i = 0; i < W.length; i += 2) { const a = W[i] * 3, b = W[i + 1] * 3; for (let j = 0; j < 3; j++) N[a + j] = N[b + j] = N[a + j] + N[b + j]; }
    for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    const pos = P.slice(0, n * 3); for (let i = 0; i < pos.length; i++) pos[i] *= k;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N.slice(0, n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(S_COL.slice(0, n * 3), 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(S_SI.slice(0, n * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(S_SW.slice(0, n * 4), 4)); g.setIndex(new THREE.BufferAttribute(S_IDX.slice(0, ni), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6); return g;
  }
}
const shade = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const gauss = (x, s) => Math.exp(-(x * x) / (2 * s * s));
// Smooth (cubic Hermite) interpolation of a table of rows sorted by descending / ascending first column.
function sampler(tab) {
  if (tab[0][0] > tab[1][0]) tab = tab.slice().reverse(); const n = tab.length, m = tab[0].length;
  const tan = tab.map((r, i) => { const a = tab[Math.max(0, i - 1)], b = tab[Math.min(n - 1, i + 1)]; return r.map((_, j) => (b[j] - a[j]) / (b[0] - a[0])); });
  return y => { y = clamp(y, tab[0][0], tab[n - 1][0]); let i = 0; while (i < n - 2 && y > tab[i + 1][0]) i++; const a = tab[i], b = tab[i + 1], h = b[0] - a[0], t = (y - a[0]) / h, t2 = t * t, t3 = t2 * t; const out = [y]; for (let j = 1; j < m; j++) out.push((2 * t3 - 3 * t2 + 1) * a[j] + (t3 - 2 * t2 + t) * h * tan[i][j] + (-2 * t3 + 3 * t2) * b[j] + (t3 - t2) * h * tan[i + 1][j]); return out; };
}

// ---- look presets ----
export const PLAYER_LOOKS = {
  male: { model: 'male_adult_07', sex: 'm', height: 1.8, build: 1.04, skin: '#eac6a8', hair: '#1c1612', hairStyle: 'short', top: '#4a4d4a', topStyle: 'jacket', under: '#d8d4c8', bottom: '#2b3445', shoes: '#3a2a1c', stubble: true },   // the lead as he was before he was restyled (add ?lead=classic to the address)
  classic: { model: 'male_adult_07', sex: 'm', height: 1.8, build: 1.04, skin: '#eac6a8', hair: '#1c1612', hairStyle: 'short', top: '#4a4d4a', topStyle: 'jacket', under: '#d8d4c8', bottom: '#2b3445', shoes: '#3a2a1c', stubble: true },   // the lead as he was before he was restyled (add ?lead=classic to the address)
  female: { model: 'female_adult_07', sex: 'f', height: 1.68, build: 0.98, skin: '#f0cfb8', hair: '#6e2c16', hairStyle: 'ponytail', top: '#3b5f8a', topStyle: 'jacket', under: '#e6e0d2', bottom: '#1e1f24', shoes: '#e8e4dc' },
};
const TOPS = ['#2f3d52', '#5b2a2a', '#3b4a3a', '#22262b', '#8a8f96', '#7a5a3a', '#1f4f6b', '#b8b0a0', '#4a3b5e', '#2a2a2a', '#9c3b2b', '#536878', '#c9b89a', '#324b3a'];
const BOTTOMS = ['#2b3445', '#1e1f24', '#3a3a3a', '#4b4436', '#252b33', '#5a5f66', '#2f2a26', '#39424e'];
const SHOES = ['#2a221c', '#1a1a1a', '#e8e4dc', '#5a4a3a', '#3a3f46'];
const BRIGHT = ['#e0483a', '#f2a81d', '#2e9bd6', '#7ac143', '#e85d9e', '#f26a1b', '#27b3a6'];
export function randomLook(rng, role = 'shopper') {
  const f = rng() < 0.5; const L = { sex: f ? 'f' : 'm', height: f ? 1.56 + rng() * 0.18 : 1.68 + rng() * 0.2, build: 0.9 + rng() * 0.3, skin: pick(SKIN, rng()), hair: pick(HAIR, rng()), hairStyle: f ? pick(['long', 'ponytail', 'bob', 'long', 'short'], rng()) : pick(['short', 'short', 'crop', 'bald', 'short'], rng()), top: pick(TOPS, rng()), topStyle: pick(['jacket', 'jumper', 'coat', 'jacket', 'hoodie'], rng()), under: '#dcd8cc', bottom: pick(BOTTOMS, rng()), shoes: pick(SHOES, rng()), role };
  if (rng() < 0.25 && L.hair !== '#8a8a86') L.age = 'old'; if (L.age === 'old' || rng() < 0.08) { L.hair = pick(['#8a8a86', '#c9c7c0', '#6f6f6c'], rng()); }
  if (L.skin === '#8d5a3b' || L.skin === '#c08a62') { if (!L.age && !['#8a8a86', '#c9c7c0', '#6f6f6c'].includes(L.hair)) L.hair = L.height * 100 % 2 < 1 ? '#1c1612' : '#2b2320'; } // darker complexions get dark hair
  switch (role) {
    case 'business': L.topStyle = 'suit'; L.top = pick(['#1f2733', '#2a2a2e', '#3a3f4a', '#2d2a26'], rng()); L.bottom = L.top; L.under = '#f0eee8'; L.shoes = '#1a1a1a'; L.tie = pick(['#8d2f3a', '#1f4f6b', '#3f6b54', null], rng()); break;
    case 'jogger': L.topStyle = 'tshirt'; L.top = pick(BRIGHT, rng()); L.shorts = true; L.bottom = pick(['#1e1f24', '#2b3445'], rng()); L.shoes = pick(['#e8e4dc', '#f26a1b', '#2e9bd6'], rng()); L.age = null; break;
    case 'tourist': L.top = pick(BRIGHT, rng()); L.topStyle = 'jacket'; L.backpack = pick(BRIGHT, rng()); L.hat = rng() < 0.5 ? pick(BRIGHT, rng()) : null; break;
    case 'commuter': L.topStyle = 'coat'; L.backpack = rng() < 0.4 ? '#2a2a2e' : null; break;
    case 'delivery': L.hivis = '#e8f02a'; L.topStyle = 'jacket'; L.top = '#2b3445'; L.hat = rng() < 0.4 ? '#2b3445' : null; break;
    case 'police': L.topStyle = 'jacket'; L.top = '#161d2b'; L.bottom = '#161d2b'; L.shoes = '#111111'; L.hivis = '#dff02a'; L.hat = '#161d2b'; L.hatBand = '#e8e8e8'; L.height = Math.max(L.height, 1.72); L.age = null; break;
    case 'thug': L.topStyle = pick(['hoodie', 'tracksuit', 'jacket'], rng()); L.top = pick(['#1c1c1e', '#2a2a2a', '#3a2a2a', '#24303a'], rng()); L.hat = rng() < 0.4 ? '#1c1c1e' : null; L.age = null; L.sex = 'm'; L.hairStyle = pick(['crop', 'bald', 'short'], rng()); L.height = 1.74 + rng() * 0.14; break;
    default: if (rng() < 0.35) L.bag = pick(['#d8d0bf', '#3b5f8a', '#7a5a3a', '#e8e4dc'], rng());
  }
  return L;
}

// ---- body tables (k = 1): [y, half width, depth front, depth back] ----
const BODY_M = sampler([[1.505, 0.064, 0.054, 0.06], [1.485, 0.085, 0.058, 0.07], [1.468, 0.118, 0.066, 0.081], [1.45, 0.15, 0.078, 0.093], [1.425, 0.169, 0.095, 0.105], [1.39, 0.177, 0.112, 0.114], [1.34, 0.175, 0.12, 0.116], [1.28, 0.167, 0.119, 0.108], [1.2, 0.154, 0.11, 0.094], [1.12, 0.148, 0.103, 0.086], [1.05, 0.149, 0.1, 0.089], [1.0, 0.156, 0.1, 0.1], [0.95, 0.166, 0.101, 0.114], [0.9, 0.173, 0.1, 0.119], [0.86, 0.176, 0.098, 0.114], [0.76, 0.182, 0.1, 0.112], [0.6, 0.19, 0.106, 0.118]]);
const BODY_F = sampler([[1.505, 0.056, 0.047, 0.053], [1.485, 0.075, 0.052, 0.064], [1.468, 0.101, 0.059, 0.075], [1.45, 0.125, 0.069, 0.086], [1.425, 0.142, 0.083, 0.096], [1.39, 0.15, 0.096, 0.103], [1.34, 0.15, 0.106, 0.103], [1.28, 0.145, 0.107, 0.097], [1.2, 0.132, 0.096, 0.083], [1.12, 0.124, 0.088, 0.075], [1.05, 0.134, 0.089, 0.082], [1.0, 0.152, 0.094, 0.1], [0.95, 0.17, 0.097, 0.119], [0.9, 0.181, 0.096, 0.127], [0.86, 0.183, 0.095, 0.12], [0.76, 0.186, 0.099, 0.115], [0.6, 0.192, 0.106, 0.118]]);
// trouser leg around the thigh/shin axis
const LEG = sampler([[0.8, 0.089, 0.094, 0.1], [0.74, 0.087, 0.092, 0.094], [0.66, 0.08, 0.086, 0.083], [0.58, 0.07, 0.076, 0.071], [0.54, 0.066, 0.072, 0.066], [0.5, 0.064, 0.07, 0.062], [0.46, 0.062, 0.065, 0.065], [0.4, 0.061, 0.06, 0.073], [0.33, 0.06, 0.056, 0.075], [0.25, 0.056, 0.053, 0.067], [0.17, 0.053, 0.053, 0.065], [0.11, 0.054, 0.058, 0.074], [0.05, 0.056, 0.068, 0.081]]);
const BARE_LEG = sampler([[0.8, 0.08, 0.086, 0.09], [0.66, 0.07, 0.077, 0.074], [0.56, 0.058, 0.063, 0.057], [0.5, 0.053, 0.058, 0.05], [0.45, 0.05, 0.05, 0.053], [0.38, 0.053, 0.046, 0.064], [0.31, 0.052, 0.043, 0.065], [0.22, 0.042, 0.037, 0.049], [0.14, 0.034, 0.035, 0.038], [0.09, 0.034, 0.038, 0.04]]);
// sleeve / arm around the shoulder-elbow-wrist axis: [y, half width x, half depth z]
const ARM = sampler([[1.435, 0.05, 0.055], [1.39, 0.054, 0.058], [1.34, 0.051, 0.055], [1.28, 0.047, 0.05], [1.21, 0.043, 0.045], [1.145, 0.041, 0.043], [1.08, 0.041, 0.044], [1.02, 0.038, 0.041], [0.96, 0.032, 0.035], [0.9, 0.027, 0.03]]);
// head, relative to the chin: [front height, half width, depth front, depth back]
const HEAD = sampler([[0, 0.034, 0.078, 0.05], [0.012, 0.047, 0.088, 0.062], [0.03, 0.057, 0.0885, 0.072], [0.045, 0.0615, 0.09, 0.078], [0.061, 0.065, 0.0915, 0.082], [0.082, 0.0695, 0.0915, 0.087], [0.108, 0.0725, 0.0905, 0.092], [0.128, 0.074, 0.092, 0.095], [0.142, 0.0745, 0.0945, 0.0965], [0.158, 0.0755, 0.093, 0.097], [0.175, 0.073, 0.086, 0.092], [0.192, 0.0665, 0.0745, 0.0825], [0.208, 0.0545, 0.0565, 0.066], [0.22, 0.038, 0.037, 0.045], [0.2275, 0.02, 0.018, 0.024], [0.2305, 0.004, 0.003, 0.005]]);
const CHIN = 1.546, HZ = 0.014;

function buildBody(L) {
  const hq = !L.role; // players get finer rings than pedestrians
  const f = L.sex === 'f', k = L.height / 1.78, b = (L.build || 1) * (f ? 0.94 : 1), sb = new SkinBuf(), old = L.age === 'old';
  const rnd = mulberry32(Math.floor(L.height * 91731 + (L.build || 1) * 53777)); const vNose = 0.85 + rnd() * 0.4, vJaw = 0.96 + rnd() * 0.09, vOpen = rnd(), vEye = rnd();
  const skin = hexToLin(L.skin), hair = hexToLin(L.hair), top = hexToLin(L.top), bottom = hexToLin(L.bottom), shoes = hexToLin(L.shoes), under = hexToLin(L.under || '#dddddd'), hi = L.hivis ? hexToLin(L.hivis) : null, dark = [0.012, 0.01, 0.009], silver = [0.62, 0.64, 0.66];
  const st = L.topStyle, police = L.role === 'police', vest = hi && !police;
  const shW = (f ? 0.156 : 0.182) * b, hipW = (f ? 0.092 : 0.09) * b;
  const J = { hips: [0, 0.96, 0], spine: [0, 1.08, 0], chest: [0, 1.24, 0], neck: [0, 1.475, 0], head: [0, 1.56, 0.005] };
  for (const [s, sx] of [['L', 1], ['R', -1]]) { J['arm' + s] = [sx * shW, 1.435, 0]; J['fore' + s] = [sx * (shW + 0.012), 1.145, 0]; J['hand' + s] = [sx * (shW + 0.018), 0.885, 0.01]; J['thigh' + s] = [sx * hipW, 0.93, 0]; J['shin' + s] = [sx * hipW, 0.5, 0.005]; J['foot' + s] = [sx * hipW, 0.075, -0.005]; }

  // ---- shared torso surface and skin weights ----
  const BODY = f ? BODY_F : BODY_M; let rowY = NaN, row = null; const bodyRow = y => { if (y !== rowY) { rowY = y; row = BODY(y); } return row; };
  const NE = 2.35; // superellipse exponent of the torso section
  const P = (phi, y, off = 0) => {
    const r = bodyRow(y), s = Math.sin(phi), c = Math.cos(phi); const x = Math.sign(s) * Math.abs(s) ** (2 / NE) * (r[1] * b + off); let z = Math.sign(c) * Math.abs(c) ** (2 / NE) * ((c > 0 ? r[2] : r[3]) * b + off);
    if (c > 0 && f) z += 0.017 * (gauss(x - 0.062, 0.034) + gauss(x + 0.062, 0.034)) * gauss(y - 1.295, 0.042);
    if (c > 0 && !f) z += 0.006 * (gauss(x - 0.07, 0.04) + gauss(x + 0.07, 0.04)) * gauss(y - 1.34, 0.045);
    if (c < 0) z += 0.008 * gauss(x, 0.022) * smoothstep(1.0, 1.15, y) * (1 - smoothstep(1.38, 1.45, y)); // spine hollow
    const nk = smoothstep(1.42, 1.49, y); return [x, y + off * 0.55 * nk - 0.024 * c * nk, z];
  };
  const phiAt = (x, y, off) => Math.sign(x) * Math.asin(clamp01(Math.abs(x) / (bodyRow(y)[1] * b + off)) ** (NE / 2));
  const front = (x, y, off) => P(phiAt(x, y, off), y, off);
  const W = (x, y, z, loose = 0) => { // hips / thighs / spine / chest / arm weights for anything worn on the trunk
    if (y < 1.0) { const zn = clamp(z / 0.1, -1, 1), t = 1 - smoothstep(0.835 - 0.02 * (1 - zn), 0.985 - 0.02 * (1 - zn), y); if (t <= 0) return [B.hips, 1]; const l = smoothstep(-0.03 - loose, 0.03 + loose, x); return [B.hips, 1 - t, B.thighL, t * l, B.thighR, t * (1 - l)]; }
    const s = smoothstep(1.0, 1.15, y), c = smoothstep(1.15, 1.32, y); const a = 0.4 * smoothstep(shW * 0.62, shW * 1.05, Math.abs(x)) * smoothstep(1.32, 1.43, y);
    return [B.hips, 1 - s, B.spine, s * (1 - c), B.chest, s * c * (1 - a), x > 0 ? B.armL : B.armR, s * c * a];
  };
  const put = (p, c, loose) => sb.v(p, c, W(p[0], p[1], p[2], loose));

  // ---- head ----
  const hs = f ? 1.02 : 1.05, HN = 2.15; let hvY = NaN, hr = null; const headRow = v => { if (v !== hvY) { hvY = v; hr = HEAD(v).slice(); if (v < 0.075) hr[1] *= lerp((f ? 0.9 : 1.02) * vJaw, 1, smoothstep(0.03, 0.075, v)); } return hr; };
  const feat = (x, v) => { // relief of the face (added to z)
    const ax = Math.abs(x), e = f ? 0.6 : 1; let z = 0;
    const np = v > 0.082 ? smoothstep(0.137, 0.082, v) : smoothstep(0.069, 0.079, v); const nh = v > 0.137 ? 0 : v > 0.082 ? lerp(0.021, 0.002, clamp01((v - 0.082) / 0.05)) : 0.021 * smoothstep(0.0695, 0.079, v);
    z += nh * vNose * (f ? 0.9 : 1) * gauss(x, lerp(0.0075, 0.0095, np)) + 0.0035 * gauss(ax - 0.013, 0.005) * gauss(v - 0.077, 0.006);
    z -= 0.0085 * gauss(ax - 0.031, 0.014) * gauss(v - 0.118, 0.0105); z += 0.0045 * e * gauss(ax - 0.028, 0.02) * gauss(v - 0.139, 0.007); z += 0.0045 * gauss(ax - 0.047, 0.014) * gauss(v - 0.094, 0.013);
    z += 0.0048 * gauss(x, 0.016) * (gauss(v - 0.0605, 0.0045) + gauss(v - 0.0455, 0.005)); z -= 0.0035 * gauss(x, 0.02) * gauss(v - 0.032, 0.006); z += 0.006 * gauss(x, 0.017) * gauss(v - 0.012, 0.011); return z;
  };
  const Hd = (phi, v, off = 0) => {
    const r = headRow(v), s = Math.sin(phi), c = Math.cos(phi); let x = Math.sign(s) * Math.abs(s) ** (2 / HN) * r[1], z = Math.sign(c) * Math.abs(c) ** (2 / HN) * (c > 0 ? r[2] : r[3]); if (c > 0.2) z += feat(x, v) * smoothstep(0.2, 0.5, c);
    let y = lerp(0.05 + v * 0.7826, v, smoothstep(-0.4, 0.95, c));
    if (off) { let nx = x / 0.006, ny = (y - 0.125) / 0.011, nz = z / 0.009; const l = Math.hypot(nx, ny, nz) || 1; x += nx / l * off; y += ny / l * off; z += nz / l * off; }
    return [x * hs, CHIN + y * hs, HZ + z * hs];
  };
  const face = (x, v, off = 0) => { const r = headRow(v); return [x * hs, CHIN + v * hs, HZ + (r[2] * Math.max(0.001, 1 - (Math.abs(x) / r[1]) ** HN) ** (1 / HN) + feat(x, v) + off) * hs]; };
  const wHead = [B.head, 1]; const lip = f ? mix(skin, [0.42, 0.09, 0.085], 0.62) : mix(skin, [0.33, 0.1, 0.08], 0.38), blush = [skin[0] * 1.03, skin[1] * 0.83, skin[2] * 0.8], beard = mix(shade(skin, 0.6), hair, 0.35);
  { const n = hq ? 24 : 20, rows = [0.226, 0.218, 0.206, 0.19, 0.172, 0.156, 0.14, 0.129, 0.118, 0.109, 0.098, 0.09, 0.083, 0.0775, 0.071, 0.0635, 0.0585, 0.053, 0.047, 0.04, 0.031, 0.02, 0.011, 0.002]; let prev = null;
    for (const v of rows) { const R = [];
      for (let j = 0; j < n; j++) { const u = j <= n / 2 ? j / (n / 2) : 2 - j / (n / 2), q = Math.PI * (0.52 * u + 0.48 * u * u * u), phi = j <= n / 2 ? q : TAU - q; const p = Hd(phi, v); const x = p[0] / hs, ax = Math.abs(x), fr = Math.cos(phi) > 0.1; let c = skin;
        if (fr) { c = mix(c, blush, 0.55 * gauss(ax - 0.042, 0.017) * gauss(v - 0.084, 0.016) + 0.2 * gauss(x, 0.012) * gauss(v - 0.082, 0.01)); c = shade(c, 1 - 0.3 * gauss(ax - 0.031, 0.015) * gauss(v - 0.12, 0.009) - 0.3 * gauss(x, 0.011) * gauss(v - 0.0715, 0.003) - 0.14 * gauss(x, 0.018) * gauss(v - 0.033, 0.005)); }
        if (L.stubble) c = mix(c, beard, 0.45 * (1 - smoothstep(0.05, 0.085, v - 0.03 * smoothstep(0.035, 0.06, ax))) * (fr || ax > 0.04 ? 1 : 0));
        if (fr && v < 0.0665 && v > 0.04) c = mix(c, lip, 0.3 * clamp01(1.25 - (x / 0.021) ** 4));
        c = shade(c, 0.72 + 0.28 * smoothstep(-0.004, 0.022, v)); R.push(sb.v(p, c, wHead)); }
      if (prev) sb.stitch(prev, R); else sb.capTop(R, Hd(0, 0.2305), skin, wHead); prev = R; }
    sb.capBottom(prev, [0, CHIN + 0.012, HZ + 0.02], shade(skin, 0.6), wHead); }
  // patch on the face: rows (top -> bottom) of [x, v, off] (x ascending)
  const facePatch = (rows, col) => { let prev = null; for (const r of rows) { const R = r.map(q => sb.v(face(q[0], q[1], q[2]), q[3] || col, wHead)); if (prev) sb.stitch(prev, R, false); prev = R; } };
  const iris = skin[0] < 0.6 ? [0.05, 0.025, 0.012] : vEye < 0.45 ? [0.06, 0.13, 0.2] : vEye < 0.7 ? [0.07, 0.12, 0.06] : [0.06, 0.03, 0.015], brow = mix(shade(hair, 0.7), shade(skin, 0.5), old ? 0.5 : 0.15);
  for (const sx of [1, -1]) {
    const ex = 0.031, ev = 0.1185, erx = 0.0135, ery = f ? 0.0063 : 0.0055, n = 8; const base = face(sx * ex, ev)[2]; const eye = (dx, dy, dz) => [(sx * ex + dx) * hs, CHIN + (ev + dy) * hs, base + (dz - Math.abs(dx) * 0.22 * (dx * sx > 0 ? 1.6 : 0.3)) * hs];
    const ring = (rx, ry, dz, c, clip = 9) => { const R = []; for (let j = 0; j < n; j++) { const a = j / n * TAU; R.push(sb.v(eye(Math.sin(a) * rx, clamp(Math.cos(a) * ry, -clip, clip), dz), typeof c === 'function' ? c(Math.cos(a)) : c, wHead)); } return R; };
    // rings run clockwise from the top seen from the front; stitch outwards
    const white = [0.6, 0.57, 0.53], pu = ring(0.0024, 0.0024, 0.0052, dark), i0 = ring(0.0026, 0.0026, 0.0052, iris), i1 = ring(0.0053, 0.0053, 0.0048, shade(iris, 0.7), ery * 0.86), s0 = ring(0.0055, 0.0055, 0.0048, a => shade(white, a > 0.3 ? 0.75 : 1), ery * 0.88), s1 = ring(erx, ery, 0.0018, a => shade(white, a > 0.2 ? 0.4 : 0.62)), s2 = ring(erx * 1.16, ery * 1.35, -0.0025, shade(skin, 0.6)); const pc = sb.v(eye(0, 0, 0.0053), dark, wHead); for (let j = 0; j < n; j++) sb.tri(pc, pu[(j + 1) % n], pu[j]);
    for (const [a, c] of [[pu, i0], [i0, i1], [i1, s0], [s0, s1], [s1, s2]]) for (let j = 0; j < n; j++) { const q = (j + 1) % n; sb.tri(a[j], a[q], c[j]); sb.tri(a[q], c[q], c[j]); }
    { // upper lid with lash line
      const lidT = [], lidM = [], lidB = [], m = 6; for (let j = 0; j < m; j++) { const t = j / (m - 1) * 2 - 1, h = Math.sqrt(1 - t * t * 0.96), x = t * erx * 1.1; lidT.push(sb.v(eye(x, h * ery + 0.0055, 0.0012), shade(skin, 0.82), wHead)); lidM.push(sb.v(eye(x, h * ery + 0.0012, 0.0058 - t * t * 0.003), shade(skin, 0.74), wHead)); lidB.push(sb.v(eye(x, h * ery - (f ? 0.0014 : 0.0006), 0.006 - t * t * 0.003), f ? dark : mix(dark, skin, 0.15), wHead)); } sb.stitch(lidT, lidM, false); const lidM2 = lidM.map((_, j) => { const t = j / (m - 1) * 2 - 1, h = Math.sqrt(1 - t * t * 0.96); return sb.v(eye(t * erx * 1.1, h * ery + 0.0012, 0.006 - t * t * 0.003), dark, wHead); }); sb.stitch(lidM2, lidB, false); }
    { const T = [], M = [], m = 5; for (let j = 0; j < m; j++) { const u = sx > 0 ? j / (m - 1) : 1 - j / (m - 1), x = sx * lerp(0.0135, 0.048, u), v = 0.1375 + 0.0045 * Math.sin(u * 2.3) - 0.003 * u, t = (f ? 0.0022 : 0.0036) * (1 - 0.65 * u * u); T.push([x, v + t, 0.0012, brow]); M.push([x, v - t, 0.0022, shade(brow, 0.85)]); } facePatch([T, M], brow); }
    { // ear: flattened, tilted, with a darker hollow
      const c = [sx * 0.0745, 0.1, -0.006], n2 = 9; let prev = null; for (const [r, dx, s] of [[1, -0.004, 0.8], [1.04, 0.006, 0.95], [0.86, 0.0105, 1], [0.55, 0.006, 0.62]]) { const R = []; for (let j = 0; j < n2; j++) { const a = j / n2 * TAU, y = Math.cos(a) * 0.0285 * r, z = Math.sin(a) * (y > 0 ? 0.0165 : 0.013) * r; R.push(sb.v([(c[0] + sx * (dx - z * 0.35 + y * 0.08)) * hs, CHIN + (c[1] + y) * hs, HZ + (c[2] + z - y * 0.2) * hs], mix(shade(skin, s), blush, 0.4), wHead)); } if (prev) { if (sx > 0) sb.stitch(R, prev); else sb.stitch(prev, R); } prev = R; }
      const m = sb.v([(c[0] + sx * 0.005) * hs, CHIN + c[1] * hs, HZ + c[2] * hs], shade(skin, 0.5), wHead); for (let j = 0; j < n2; j++) { const q = (j + 1) % n2; if (sx > 0) sb.tri(m, prev[j], prev[q]); else sb.tri(m, prev[q], prev[j]); } }
  }
  { // lips with a crisp outline and a dark parting line
    const rows = [[], [], [], [], [], []], mw = f ? 0.0215 : 0.0235, up = f ? 0.0078 : 0.005, lo = f ? 0.0088 : 0.0062, ln = shade(lip, 0.28);
    for (let j = 0; j < 7; j++) { const t = j / 3 - 1, x = t * mw, v = 0.0528 + 0.0016 * t * t, e = Math.sqrt(1 - t * t * 0.985), bow = Math.abs(t) < 0.1 ? 0.84 : 1; rows[0].push([x, v + up * e * bow, 0.0012, lip]); rows[1].push([x, v + 0.001 * e, 0.0026, shade(lip, 0.8)]); rows[2].push([x, v + 0.001 * e, 0.0028, ln]); rows[3].push([x, v - 0.001 * e, 0.0028, ln]); rows[4].push([x, v - 0.001 * e, 0.003, shade(lip, 1.08)]); rows[5].push([x, v - lo * e, 0.0012, lip]); }
    facePatch(rows.slice(0, 2)); facePatch(rows.slice(2, 4)); facePatch(rows.slice(4)); }
  { const nk = f ? 0.85 : 1.03, neck = [[1.625, 0.05, 0.05, 0.008], [1.59, 0.053, 0.054, 0.004], [1.55, 0.054, 0.055, 0], [1.52, 0.057, 0.056, -0.004], [1.495, 0.066, 0.06, -0.008], [1.47, 0.092, 0.068, -0.01], [1.44, 0.115, 0.075, -0.01]]; let prev = null; const bb = lerp(1, b, 0.5); // neck flaring into the trapezius
    for (const [y, rx, rz, cz] of neck) { const R = []; for (let j = 0; j < 12; j++) { const a = j / 12 * TAU, s = Math.sin(a), c = Math.cos(a); const x = s * rx * nk * bb, z = cz + c * rz * nk * bb + 0.004 * smoothstep(1.55, 1.5, y) * gauss(Math.abs(x) - 0.02, 0.01) * (c > 0 ? 1 : 0); const y2 = y - 0.03 * c * smoothstep(1.54, 1.47, y); const hw = smoothstep(1.52, 1.6, y), cw = smoothstep(1.54, 1.46, y); R.push(sb.v([x, y2, z], shade(skin, c > 0 ? lerp(0.9, 0.68, smoothstep(1.5, 1.57, y)) : 0.86), [B.neck, (1 - hw) * (1 - cw), B.head, hw, B.chest, cw + 1e-4])); } if (prev) sb.stitch(prev, R); prev = R; } }

  // ---- hair ----
  const style = L.hairStyle || 'short', hatOn = !!L.hat; const longish = style === 'long' || style === 'bob', pony = style === 'ponytail';
  const hairline = sampler([[0, f ? 0.182 : 0.18], [0.6, f ? 0.179 : 0.172], [0.95, 0.163], [1.2, 0.14], [1.42, f ? 0.108 : 0.092], [1.62, 0.1], [2.0, 0.075], [2.5, 0.03], [3.1416, 0.022]]);
  if (style !== 'bald') {
    const n = hq ? 24 : 20, m = 8, sideT = { short: f ? 0.013 : 0.0085, crop: 0.0035, long: 0.014, bob: 0.017, ponytail: 0.0105 }[style] ?? 0.01, topT = { short: f ? 0.02 : 0.016, crop: 0.0055, long: 0.018, bob: 0.02, ponytail: 0.017 }[style] ?? 0.018, part = longish ? 0.018 : f ? 0.03 : 99; let prev = null;
    for (let r = 0; r < m; r++) { const s = 1 - r / (m - 1), R = [];
      for (let j = 0; j < n; j++) { const phi = j / n * TAU, ap = phi > Math.PI ? TAU - phi : phi; const v0 = hairline(ap)[1] + (j % 2 ? 0.0012 : -0.0008), v = lerp(v0, 0.2275, s ** 0.8); let t = lerp(sideT, topT, smoothstep(0.155, 0.225, v)) * Math.min(1, 0.12 + (s / 0.2) ** 0.7);
        const q = Hd(phi, v); if (style === 'short' && !f) t += 0.007 * smoothstep(0.1, 0.8, Math.cos(phi)) * smoothstep(0.02, 0.2, s) * smoothstep(0.17, 0.2, v) + 0.0016 * Math.sin(j * 2.1 + r * 0.9) * s; const pt = gauss(q[0] - part, 0.007) * (q[2] > -0.03 ? 1 : 0); t *= 1 - 0.5 * pt; if (hatOn && v > 0.13) t = Math.min(t, 0.005); if (r === m - 1) t = -0.0015;
        const c = shade(hair, (0.72 + 0.3 * smoothstep(0.02, 0.2, v)) * (1 + 0.1 * Math.sin(j * 2.6) * (1 - s * 0.6)) * (1 - 0.35 * pt)); R.push(sb.v(Hd(phi, v, t), r === m - 1 && !f ? mix(c, skin, 0.25) : c, wHead)); }
      if (prev) sb.stitch(prev, R); else sb.capTop(R, Hd(0, 0.2305, hatOn ? 0.004 : topT), hair, wHead); prev = R; }
  }
  if (longish) { // curtain falling from the crown around the back and sides
    const end = style === 'long' ? 1.37 : 1.535, n = 13, ys = style === 'long' ? [1.768, 1.742, 1.71, 1.66, 1.6, 1.52, 1.44, end] : [1.768, 1.742, 1.71, 1.66, 1.6, end]; if (hatOn) ys.splice(0, 3, 1.688); let prev = null; const N = n * 2;
    for (const y of ys) { const t = (ys[0] - y) / (ys[0] - end), R = [], fl = style === 'bob' ? 0.012 * Math.sin(t * 2.6) : 0.008 * Math.sin(t * 3); const op = lerp(1.18, style === 'long' ? 1.35 : 1.12, t), last = y === end; const dome = Math.sqrt(1 - (Math.max(0, y - 1.68) / 0.135) ** 2), rx = (0.0905 + fl) * dome - (hatOn ? 0.006 * smoothstep(1.62, 1.7, y) : 0.002), rz = lerp(0.107, style === 'long' ? 0.088 : 0.1, t) * dome - 0.002, cw = 0.65 * smoothstep(1.56, 1.42, y);
      for (let j = 0; j < N; j++) { const inn = j >= n, u = inn ? (N - 1 - j) / (n - 1) : j / (n - 1); const a = op + u * (TAU - 2 * op), s = Math.sin(a), c = Math.cos(a); let g = inn ? -0.02 : 0.002 * Math.sin(u * 40); if (last) g = inn ? -0.016 : -0.006; const cz = lerp(HZ, HZ - 0.012, t); const col = shade(hair, (inn ? 0.45 : 0.98 - 0.22 * t) * (1 + 0.1 * Math.sin(u * 47))); R.push(sb.v([s * (rx + g) * hs, y - (last ? 0.012 * Math.abs(Math.sin(u * 9)) : 0), cz + c * (rz + g) * hs], col, cw ? [B.head, 1 - cw, B.chest, cw] : wHead)); }
      if (prev) sb.stitch(prev, R); prev = R; }
    for (let j = 0; j < n - 1; j++) { const a = prev[j], c = prev[j + 1], d = prev[N - 1 - j], e = prev[N - 2 - j]; sb.tri(a, d, c); sb.tri(c, d, e); }
  }
  if (pony) for (const sx of [1, -1]) { const p = (x, v, o, r) => { const q = face(sx * x, v, o); q.push(r); return q; }; sb.tube([p(0.068, 0.163, 0.004, 0.006), p(0.0715, 0.14, 0.004, 0.006), p(0.0712, 0.112, 0.006, 0.005), p(0.0675, 0.082, 0.01, 0.0038), p(0.061, 0.058, 0.012, 0.001)], 5, [1, 0, 0], t => shade(hair, 1.05 - 0.2 * t), wHead); } // loose strands framing the face
  if (pony) { const wT = t => [B.head, 1 - 0.5 * t, B.neck, 0.5 * t]; sb.tube([[0, 1.695, -0.082, 0.02], [0, 1.7, -0.098, 0.019]], 8, [1, 0, 0], [0.03, 0.025, 0.03], wHead);
    sb.tube([[0, 1.698, -0.094, 0.015], [0, 1.703, -0.118, 0.023], [0.002, 1.68, -0.14, 0.029], [0.004, 1.635, -0.148, 0.031], [0.004, 1.58, -0.144, 0.029], [0.002, 1.52, -0.138, 0.024], [0, 1.465, -0.138, 0.016], [0, 1.425, -0.144, 0.006]], 9, [1, 0, 0], t => shade(hair, 1.05 - 0.28 * t), wT, 0.8); }

  // ---- hats ----
  if (hatOn) { const hat = hexToLin(L.hat), beanie = L.role === 'thug', n = 20; const brimV = beanie ? 0.146 : 0.158;
    const ring = (v, off, c) => { const R = []; for (let j = 0; j < n; j++) { const phi = j / n * TAU, cs = Math.cos(phi); R.push(sb.v(Hd(phi, v - (cs < 0 ? 0.02 * -cs : 0) * (v < 0.2 ? 1 : 0), off), c, wHead)); } return R; };
    if (police) { // peaked cap: band, flared crown, flat top
      const band = hexToLin(L.hatBand || '#e8e8e8'); let prev = null; const lvl = [[0.052, 0.8, hat, 0.236], [0.1, 0.99, hat, 0.23], [0.118, 1.03, hat, 0.219], [0.106, 1, shade(hat, 0.8), 0.206], [0.0875, 0.98, shade(hat, 0.7), 0.186], [0.0875, 0.98, band, 0.186], [0.0868, 1, band, 0.166], [0.0868, 1, hat, 0.166], [0.0862, 1, hat, 0.152], [0.08, 1, dark, 0.15]];
      for (const [r, , c, y] of lvl) { const R = []; for (let j = 0; j < n; j++) { const a = j / n * TAU, cs = Math.cos(a); R.push(sb.v([Math.sin(a) * (r + 0.001) * hs * 0.96, CHIN + y * hs + cs * (y > 0.2 ? 0.012 : 0), HZ - 0.002 + cs * r * 1.2 * hs], c, wHead)); } if (prev) sb.stitch(prev, R); else sb.capTop(R, [0, CHIN + 0.238 * hs, HZ], hat, wHead); prev = R; }
      sb.pad([0, CHIN + 0.198 * hs, HZ + 0.121 * hs], 0.012, 0.013, 0.006, [0.55, 0.42, 0.12], wHead, 8);
    } else { let prev = null; for (const [v, off, c] of [[0.226, 0.013, hat], [0.214, 0.014, hat], [0.196, 0.0155, hat], [0.178, 0.015, hat], [brimV + 0.012, 0.0135, hat], ...(beanie ? [[brimV + 0.012, 0.018, shade(hat, 0.85)], [brimV - 0.016, 0.0175, shade(hat, 0.85)]] : [[brimV, 0.0135, shade(hat, 0.8)]]), [brimV - (beanie ? 0.018 : 0.001), 0.003, shade(hat, 0.5)]]) { const R = ring(v, off, c); if (prev) sb.stitch(prev, R); else sb.capTop(R, Hd(0, 0.2305, 0.014), shade(hat, 0.8), wHead); prev = R; } }
    if (!beanie) { const vc = police ? [0.02, 0.02, 0.022] : shade(hat, 0.85), len = police ? 0.045 : 0.068, y0 = CHIN + (police ? 0.156 : 0.161) * hs; for (const side of [0, 1]) { let prev = null; for (const t of [0, 0.4, 0.8, 1]) { const R = []; for (let j = 0; j < 9; j++) { const u = j / 4 - 1, a = u * (police ? 0.92 : 0.85), q = Hd(a, police ? 0.156 : 0.16, police ? 0.007 : 0.011), x = q[0] * (1 + t * 0.06), z = q[2] + t * len * Math.max(0.05, Math.cos(u * 1.45)); R.push(sb.v([x, y0 - t * len * (police ? 0.42 : 0.2) - 0.008 * u * u * (0.3 + t) - (side ? 0.004 * (1 - t * 0.6) : 0), z], side ? shade(vc, 0.6) : vc, wHead)); } if (prev) { if (side) sb.stitch(R, prev, false); else sb.stitch(prev, R, false); } prev = R; } } }
  }

  // ---- trousers: one continuous surface, pelvis splitting into two legs at the crotch ----
  const legF = f ? 0.93 : 1, lowF = f ? 0.88 : 1, suitish = st === 'suit' || police; const shortsY = 0.545, hemY = 0.062;
  const pelvisC = (yc, phi) => { if (yc > 1.018 && yc < 1.048) return L.shorts ? shade(bottom, 0.7) : [0.03, 0.02, 0.014]; return shade(bottom, 0.98 - 0.16 * gauss(yc - 0.86, 0.04) * Math.abs(Math.cos(phi))); };
  const hN = hq ? 10 : 8, cN = hq ? 5 : 3, lN = hN + 1 + cN, legPhi = (sx, j) => (j - hN / 2) / lN * TAU + sx * Math.PI / 2; // pelvis half ring, crotch bridge, leg ring
  const pel = sb.loft([1.06, 1.04, 1.0, 0.965, 0.93, 0.9, 0.87], [1.048, 1.018], hN * 2, (y, yc, j) => { const phi = j / (hN * 2) * TAU, p = P(phi, y, 0); if (Math.cos(phi) < 0) p[2] += 0.012 * gauss(p[0], 0.018) * smoothstep(1.0, 0.9, y); return put(p, pelvisC(yc, phi)); });
  const PB = pel[pel.length - 1], zF = S_POS[PB[0] * 3 + 2], zB = S_POS[PB[hN] * 3 + 2], cro = []; for (let j = 1; j <= cN; j++) { const t = j / (cN + 1), z = lerp(zF, zB, t) * 0.92; cro.push(put([0, 0.87 - 0.05 * Math.sin(t * Math.PI) ** 0.6, z], shade(bottom, 0.68))); }
  const kneeW = (y, sx, x, z) => { const s = 1 - smoothstep(0.43, 0.57, y); if (y > 0.7) return W(x, y, z); return [sx > 0 ? B.thighL : B.thighR, 1 - s, sx > 0 ? B.shinL : B.shinR, s + 1e-5]; };
  const legPoint = (T, sx, phi, y, sc, off) => { const r = T(y), s = Math.sin(phi), c = Math.cos(phi), up = smoothstep(0.6, 0.8, y), q = lerp(sc, legF * lerp(1, b, 0.85), up); return [sx * hipW + s * (r[1] * q + off), y, lerp(0.004, 0, up) + c * ((c > 0 ? r[2] : r[3]) * q + off)]; };
  const legYs = L.shorts ? [0.8, 0.74, 0.67, 0.6, shortsY] : [0.8, 0.74, 0.67, 0.6, 0.555, 0.525, 0.495, 0.465, 0.43, 0.375, 0.3, 0.21, 0.14, 0.105, hemY];
  for (const sx of [1, -1]) {
    const loop = sx > 0 ? [...PB.slice(0, hN + 1), ...cro.slice().reverse()] : [...PB.slice(hN), PB[0], ...cro]; const sc = lowF * lerp(1, b, 0.6);
    const legC = (y, phi) => { const inner = Math.max(0, -Math.sin(phi) * sx); let s = 1 - 0.24 * inner * (0.6 + 0.4 * smoothstep(0.4, 0.8, y)) - 0.08 * gauss(y - 0.47, 0.03) * Math.max(0, -Math.cos(phi)) - 0.12 * smoothstep(0.14, 0.05, y); if (suitish) s *= 1 + 0.18 * gauss(Math.sin(phi), 0.2) * (Math.cos(phi) > 0 ? 1 : 0); return shade(bottom, s); };
    const rings = sb.loft(legYs, L.shorts ? [] : [hemY + 0.014], lN, (y, yc, j) => { const phi = legPhi(sx, j); const fold = L.shorts ? 0.008 * smoothstep(0.7, shortsY, y) : 0.0025 * Math.sin(y * 95 + phi * 1.5) * (gauss(y - 0.49, 0.07) + 1.6 * gauss(y - 0.12, 0.05)); const p = legPoint(LEG, sx, phi, y, sc, fold); return sb.v(p, legC(y, phi).map(q => q * (yc < hemY + 0.014 ? 0.8 : 1)), kneeW(y, sx, p[0], p[2])); });
    sb.stitch(loop, rings[0]); const lastR = rings[rings.length - 1], ly = legYs[legYs.length - 1]; // hem turned inwards
    { const R = []; for (let j = 0; j < lN; j++) { const phi = legPhi(sx, j), p = legPoint(LEG, sx, phi, ly + 0.012, sc, -0.014); R.push(sb.v(p, shade(bottom, 0.35), kneeW(ly, sx, p[0], p[2]))); } sb.stitch(lastR, R); }
    if (L.shorts) sb.loft([0.63, 0.59, 0.555, 0.525, 0.5, 0.475, 0.445, 0.4, 0.34, 0.27, 0.2, 0.15, 0.115, 0.09], [0.15], 14, (y, yc, j) => { const phi = j / 14 * TAU, p = legPoint(BARE_LEG, sx, phi, y, sc, yc < 0.15 ? 0.003 : 0); return sb.v(p, yc < 0.15 ? [0.7, 0.7, 0.68] : shade(skin, 0.94 - 0.14 * Math.max(0, -Math.sin(phi) * sx)), kneeW(y, sx, p[0], p[2])); });
    // shoe: stacked outlines, hard edge between sole and upper
    const trainer = shoes[0] + shoes[1] + shoes[2] > 1.2 || L.shorts, sole = trainer ? [0.62, 0.61, 0.58] : shade(shoes, 0.35), fw = (f ? 0.9 : 1), fb = sx > 0 ? B.footL : B.footR, sh = sx > 0 ? B.shinL : B.shinR, yaw = sx * 0.11; const shoeRing = (y, zf, zb, wd, c, w, n = hq ? 12 : 10) => { const R = []; for (let j = 0; j < n; j++) { const a = j / n * TAU, s = Math.sin(a), cs = Math.cos(a), z = cs > 0 ? cs * zf : cs * zb; const ball = lerp(0.74, 1, smoothstep(-0.06, 0.08, z)); const x = Math.sign(s) * Math.abs(s) ** 0.8 * wd * ball + sx * -0.006 * smoothstep(0.05, 0.17, z); const yy = y + (y < 0.02 ? 0.012 * smoothstep(0.11, 0.19, z) : 0.006 * smoothstep(0.11, 0.19, z)); R.push(sb.v([sx * hipW + (x * Math.cos(yaw) + z * Math.sin(yaw)) * fw, yy, (z * Math.cos(yaw) - x * Math.sin(yaw)) * fw], typeof c === 'function' ? c(z) : c, w)); } return R; };
    const wf = [fb, 1], up = z => shade(shoes, z > 0.12 ? 1.08 : z > 0.03 ? 0.86 : 1), th = trainer ? 0.03 : 0.022;
    const stack = [[0.122, 0.045, 0.044, 0.036, shade(shoes, 0.55), [fb, 0.6, sh, 0.4]], [0.105, 0.054, 0.052, 0.04, shoes, [fb, 0.8, sh, 0.2]], [0.082, 0.105, 0.064, 0.045, up, wf], [0.058, 0.158, 0.0765, 0.051, up, wf], [0.042, 0.178, 0.078, 0.052, up, wf], [th, 0.184, 0.078, 0.052, z => shade(shoes, 0.8), wf]]; let prev = null; for (const a of stack) { const R = shoeRing(...a); if (prev) sb.stitch(prev, R); prev = R; }
    const s0 = shoeRing(th, 0.182, 0.077, 0.051, sole, wf), s1 = shoeRing(th - 0.001, 0.19, 0.082, 0.056, sole, wf), s2 = shoeRing(0.003, 0.186, 0.081, 0.055, shade(sole, 0.8), wf), s3 = shoeRing(0.0, 0.178, 0.076, 0.05, shade(sole, 0.4), wf); sb.stitch(s0, s1); sb.stitch(s1, s2); sb.stitch(s2, s3); sb.capBottom(s3, [sx * hipW, 0, 0.04], shade(sole, 0.4), wf);
    if (st === 'tracksuit') for (const o of [-0.1, 0.1]) { let pv = null; for (const y of legYs.slice(1, -1)) { const R = [-0.045, 0.045].map(d => { const p = legPoint(LEG, sx, sx * Math.PI / 2 + o + d, y, sc, 0.0045); return sb.v(p, [0.75, 0.75, 0.75], kneeW(y, sx, p[0], p[2])); }); if (pv) sb.stitch(pv, R, false); pv = R; } }
  }

  // ---- tops ----
  const coat = st === 'coat', suit = st === 'suit', shell = st === 'jacket' || coat || suit || st === 'tracksuit', tee = st === 'tshirt'; const off = coat ? 0.02 : st === 'jacket' ? 0.016 : suit || st === 'tracksuit' ? 0.013 : st === 'hoodie' ? 0.014 : tee ? 0.005 : 0.01;
  const hem = coat ? 0.62 : suit ? 0.86 : tee ? 0.915 : shell ? 0.905 : 0.925, zipped = hi || st === 'tracksuit' || (st === 'jacket' && !L.stubble && vOpen > 0.7 && !f);
  const gapT = sampler(suit ? [[1.5, 0.05], [1.44, 0.056], [1.32, 0.036], [1.18, 0.006], [1.13, 0.001], [1.06, 0.002], [0.95, 0.018], [0.86, 0.045]] : coat ? [[1.5, 0.046], [1.45, 0.05], [1.38, 0.026], [1.31, 0.002], [1.1, 0.001], [0.88, 0.002], [0.62, 0.03]] : zipped ? [[1.5, 0.032], [1.46, 0.028], [1.42, 0.006], [1.39, 0.0012], [0.9, 0.0012]] : [[1.5, 0.046], [1.44, 0.056], [1.36, 0.05], [1.2, 0.042], [1.05, 0.045], [0.9, 0.06]]);
  const bands = vest ? [1.165, 1.115, 1.335, 1.285] : police ? [1.31, 1.29, 1.25, 1.23] : []; const vestLo = 0.965;
  const topC = (y, phi) => { let c = top; if (vest && y > vestLo) c = (y < bands[0] && y > bands[1]) || (y < bands[2] && y > bands[3]) ? silver : hi; if (police && y < bands[0] && y > bands[3]) c = y < bands[1] && y > bands[2] ? silver : hi; const s = Math.abs(Math.sin(phi)); let m = (0.8 + 0.2 * smoothstep(0.86, 1.2, y)) * (1 - 0.3 * smoothstep(0.75, 1, s) * gauss(y - 1.29, 0.09)); if (!vest && !tee && y < hem + 0.03) m *= 0.86; return shade(c, m); };
  const torsoYs = [1.488, 1.476, 1.462, 1.445, 1.42, 1.38, 1.335, 1.29, 1.235, 1.18, 1.12, 1.06, 1.01, 0.965, 0.935].filter(y => y > hem + 0.012); if (coat) torsoYs.push(0.86, 0.8, 0.73, 0.67); torsoYs.push(hem);
  const wrinkle = (y, phi) => tee ? 0.001 * Math.sin(phi * 5 + y * 20) : (0.0028 * Math.sin(phi * 3 + y * 48) + 0.0018 * Math.sin(phi * 7 - y * 30)) * smoothstep(0.88, 0.96, y) * (1 - smoothstep(1.16, 1.3, y));
  const flare = y => st === 'jumper' || st === 'hoodie' ? -0.006 * smoothstep(0.97, 0.93, y) : 0.004 * smoothstep(1.0, 0.9, y); const loose = coat ? 0.05 : 0.02; const bandEdges = [...bands, ...(vest ? [vestLo] : []), ...(tee ? [] : [hem + 0.03])];
  if (shell) {
    // under-layer: only the front panel is ever visible
    const tuck = suitish ? 1.03 : 0.945; sb.loft([1.492, 1.478, 1.455, 1.42, 1.36, 1.29, 1.2, 1.11, 1.03, 0.985, 0.945].filter(y => y >= tuck), [1.482], 9, (y, yc, j) => { const phi = (j / 4 - 1) * 1.15, p = P(phi, y, 0.004 - 0.014 * smoothstep(1.44, 1.48, y)); return put(p, shade(under, (0.06 + 0.94 * smoothstep(0.002, 0.012, gapT(y)[1])) * (yc > 1.482 ? 0.78 : 0.96) * (1 - 0.3 * smoothstep(0.03, 0.075, Math.abs(p[0]))))); }, false);
    const n = hq ? 24 : 20; const edge = shade(top, 0.62); const at = (y, j, o) => { const g = gapT(y)[1], g0 = phiAt(Math.max(g, 0.0008), y, o), jj = clamp(j - 1, 0, n - 3); return g0 + jj / (n - 3) * (TAU - 2 * g0); };
    const R = sb.loft(torsoYs, bandEdges, n, (y, yc, j) => { const phi = at(y, j, off), rim = j === 0 || j === n - 1, near = j === 1 || j === n - 2; const p = P(phi, y, off + flare(y) + (rim ? -off * 0.9 : near ? 0 : wrinkle(y, phi))); return put(p, rim ? edge : near && !hi ? shade(topC(yc, phi), 0.86) : topC(yc, phi), loose); }, false);
    { const U = []; for (let j = 0; j < n; j++) { const p = P(at(hem, j, off), hem + 0.004, -0.004 + (coat ? -0.012 : 0)); U.push(put(p, shade(top, 0.3), loose)); } sb.stitch(R[R.length - 1], U, false); let prev = U; if (coat) for (const y of [0.7, 0.8, 0.9]) { const Q = []; for (let j = 0; j < n; j++) Q.push(put(P(at(y, j, off), y, off - 0.012), shade(top, 0.22), loose)); sb.stitch(prev, Q, false); prev = Q; } } // lining, seen when seated
    // collar: folded band open at the front
    const collar = (prof, f0, base0) => { const n2 = hq ? 19 : 15;  let prev = null; const ends = [[], []];
      for (let r = 0; r < prof.length; r++) { const [d, y] = prof[r], Q = []; for (let j = 0; j < n2; j++) { const u = j / (n2 - 1), a = f0 + u * (TAU - 2 * f0), base = P(a, 1.485, 0), l = Math.hypot(base[0], base[2]) || 1, fr = smoothstep(0.2, 0.85, Math.cos(a)); const e = d + off * 0.4 + (r > 2 ? 0.004 * fr : 0); const q = [base[0] * (1 + e / l), y + base[1] - 1.485 - 0.016 * fr * (r > 2 && !suit ? 1.2 : 0.6), base[2] * (1 + e / l)]; Q.push(sb.v(q, shade(base0, r < 2 ? 0.62 : r > 3 ? 1.06 : 1), [B.chest, 0.88, B.neck, 0.12])); } if (prev) sb.stitch(prev, Q, false); ends[0].push(Q[0]); ends[1].push(Q[n2 - 1]); prev = Q; }
      for (const e of ends) for (let i = 1; i < e.length - 1; i++) { sb.tri(e[0], e[i], e[i + 1]); sb.tri(e[0], e[i + 1], e[i]); } };
    collar(suit ? [[-0.016, 1.476], [-0.018, 1.508], [-0.01, 1.514], [0.006, 1.502], [0.02, 1.474], [0.012, 1.468]] : police || vest || st === 'tracksuit' ? [[-0.012, 1.474], [-0.012, 1.535], [-0.006, 1.539], [0.002, 1.532], [0.01, 1.48], [0.008, 1.47]] : [[-0.018, 1.474], [-0.02, 1.52], [-0.011, 1.529], [0.003, 1.519], [0.022, 1.478], [0.014, 1.467]], suit ? 1.0 : 0.62, top);
    if (suitish) collar([[-0.024, 1.47], [-0.026, 1.522], [-0.02, 1.528], [-0.011, 1.514], [-0.004, 1.488]], 0.3, under); // shirt collar
    if (suit || coat) { const bot = suit ? 1.15 : 1.32; for (const sx of [1, -1]) { let prev = null; const ysL = []; for (let i = 0; i <= 8; i++) ysL.push(lerp(1.468, bot, i / 8)); for (const y of ysL) { const t = (1.468 - y) / (1.468 - bot), wd = (coat ? 0.062 : 0.05) * (t < 0.24 ? lerp(0.75, 1, t / 0.24) : 1 - ((t - 0.24) / 0.76) ** 1.5) * lerp(1, b, 0.5) + 0.002, g = gapT(y)[1]; let cols = [[g - 0.001, off - 0.004, 0.6], [g, off + 0.008, 1.12], [g + wd * 0.5, off + 0.008, 1.16], [g + wd, off + 0.006, 1.16], [g + wd + 0.0015, off - 0.002, 0.5]]; if (sx < 0) cols = cols.reverse(); const Q = cols.map(([x, o, s]) => put(front(sx * x, y, o), shade(top, s))); if (prev) sb.stitch(prev, Q, false); prev = Q; } } }
    if (st === 'jacket' && !hi) for (const sx of [1, -1]) for (const [px, py, w2, h2] of [[0.105, 0.99, 0.036, 0.016], ...(f ? [] : [[0.098, 1.325, 0.03, 0.013]])]) { let prev = null; for (const [dy, o, s] of [[h2, off + 0.001, 0.8], [h2 * 0.8, off + 0.0065, 1.1], [-h2, off + 0.0075, 1.02], [-h2 * 1.12, off - 0.001, 0.4]]) { const Q = [-1.04, -1, -0.33, 0.33, 1, 1.04].map(u => put(front(sx * px * b + u * w2, py + dy + (Math.abs(u) < 0.5 ? -0.003 : 0), Math.abs(u) > 1 ? off - 0.001 : o), shade(top, Math.abs(u) > 1 ? 0.5 : s))); if (prev) sb.stitch(prev, Q, false); prev = Q; } }
  } else {
    const n = 20, R = sb.loft(torsoYs, bandEdges, n, (y, yc, j) => { const phi = j / n * TAU; return put(P(phi, y, off + flare(y) + wrinkle(y, phi)), topC(yc, phi)); });
    { const U = []; for (let j = 0; j < n; j++) U.push(put(P(j / n * TAU, hem + 0.004, 0), shade(top, 0.3))); sb.stitch(R[R.length - 1], U); }
    { let prev = null; for (const [d, dy, s] of [[-0.014, -0.012, 0.5], [-0.014, 0.008, 0.7], [-0.006, 0.012, 0.92], [0.003, 0.004, 0.9], [0.006, -0.01, 0.85]]) { const Q = []; for (let j = 0; j < 20; j++) { const p = P(j / 20 * TAU, 1.488, off + d); p[1] += dy; Q.push(put(p, shade(top, s))); } if (prev) sb.stitch(prev, Q); prev = Q; } }
    if (st === 'hoodie') { // hood lying on the shoulders, drawstrings, kangaroo pocket
      const n2 = 21; let prev = null; for (let r = 0; r < 8; r++) { const t = r / 7 * Math.PI * 1.25 - 0.55, Q = []; for (let j = 0; j < n2; j++) { const u = j / (n2 - 1), a = 0.28 + u * (TAU - 0.56), bk = smoothstep(0.5, -1, Math.cos(a)), base = P(a, 1.485, 0), l = Math.hypot(base[0], base[2]); const th2 = lerp(0.014, 0.036, bk), e = lerp(0.008, 0.03, bk) - Math.cos(t) * th2; Q.push(sb.v([base[0] * (1 + e / l), base[1] + lerp(0.004, 0.008, bk) + Math.sin(t) * th2 * lerp(1, 1.25, bk) - (r > 5 ? 0.04 * bk : 0), base[2] * (1 + e / l)], shade(top, r < 2 ? 0.55 : 1 - 0.03 * r), [B.chest, 0.9, B.neck, 0.1])); } if (prev) sb.stitch(prev, Q, false); prev = Q; }
      for (const sx of [1, -1]) { let pv = null; for (const y of [1.455, 1.42, 1.38, 1.34]) { const Q = [-0.0028, 0.0028].map(d => put(front(sx * 0.03 + d, y, off + 0.004), [0.6, 0.6, 0.58])); if (pv) sb.stitch(pv, Q, false); pv = Q; } }
      let pv = null; for (const [y, w2, o, s] of [[1.105, 0.062, off, 0.6], [1.1, 0.062, off + 0.008, 1.02], [1.05, 0.085, off + 0.009, 1.0], [0.985, 0.095, off + 0.007, 0.95], [0.978, 0.095, off - 0.002, 0.5]]) { const Q = [-1.03, -1, -0.5, 0, 0.5, 1, 1.03].map(u => put(front(u * w2 * b, y, Math.abs(u) > 1 ? off - 0.002 : o + flare(y)), shade(top, Math.abs(u) > 1 ? 0.5 : s))); if (pv) sb.stitch(pv, Q, false); pv = Q; } }
  }
  if (L.tie && suit) { const tc = hexToLin(L.tie); let prev = null; for (const [y, w2, o, s] of [[1.488, 0.012, 0.01, 0.9], [1.462, 0.0085, 0.013, 0.8], [1.44, 0.013, 0.009, 1], [1.36, 0.018, 0.009, 1], [1.27, 0.022, 0.009, 1], [1.17, 0.025, 0.008, 1], [1.12, 0.004, 0.008, 1]]) { const Q = [-1, 0, 1].map(u => put(front(u * w2, y, o + (u ? 0 : 0.003)), shade(tc, s))); if (prev) sb.stitch(prev, Q, false); prev = Q; } }

  // ---- arms and hands ----
  const armS = (f ? 0.86 : 1) * lerp(1, b, 0.8), sleeveOff = tee ? 0.006 : shell ? 0.0085 : 0.0065, sleeveEnd = tee ? 1.235 : 0.9;
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const bA = B['arm' + s], bF = B['fore' + s], bH = B['hand' + s], n = hq ? 11 : 9; const armAt = y => sx * (shW + 0.012 * smoothstep(1.435, 1.145, y) + 0.006 * smoothstep(1.145, 0.885, y)), armZ = y => 0.01 * smoothstep(1.1, 0.885, y);
    const armW = y => { const t = 1 - smoothstep(1.08, 1.21, y), h = 1 - smoothstep(0.88, 0.91, y); return [bA, 1 - t, bF, t * (1 - h) + 1e-5, bH, t * h]; };
    const ring = (y, phi, o) => { const r = ARM(y); return [armAt(y) + Math.sin(phi) * (r[1] * armS + o), y, armZ(y) + Math.cos(phi) * (r[2] * armS + o)]; };
    const sleeveC = (y, phi) => { const inner = Math.max(0, -Math.sin(phi) * sx); let c = top; if (police && y < 1.3 && y > 1.24) c = hi; return shade(c, (1 - 0.28 * inner * smoothstep(1.0, 1.3, y)) * (!tee && y < sleeveEnd + 0.032 ? 0.84 : 1) * (0.94 + 0.06 * smoothstep(0.9, 1.4, y))); };
    // shoulder dome, then sleeve
    const domeY = 1.37, domeH = 0.089, lean = 0.036 * b; let prev = null; for (const a of hq ? [0.32, 0.62, 0.92, 1.18, 1.4] : [0.4, 0.8, 1.2]) { const Q = []; for (let j = 0; j < n; j++) { const phi = j / n * TAU, r = ARM(domeY), q = Math.sin(a); Q.push(sb.v([sx * (shW - lean * Math.cos(a) ** 1.3) + Math.sin(phi) * (r[1] * armS + sleeveOff) * q, domeY + Math.cos(a) * domeH, Math.cos(phi) * (r[2] * armS + sleeveOff) * q], top, [bA, 0.8, B.chest, 0.2])); } if (prev) sb.stitch(prev, Q); else sb.capTop(Q, [sx * (shW - lean), domeY + domeH, 0], top, [bA, 0.8, B.chest, 0.2]); prev = Q; }
    const ysA = tee ? [domeY, 1.32, 1.28, sleeveEnd] : [domeY, 1.3, 1.235, 1.19, 1.165, 1.14, 1.115, 1.085, 1.03, 0.965, sleeveEnd];
    const sl = sb.loft(ysA, tee ? [] : [sleeveEnd + 0.032, ...(police ? [1.3, 1.24] : []), ...([])], n, (y, yc, j) => { const phi = j / n * TAU, w = tee ? 0.004 * smoothstep(1.35, 1.24, y) : 0.003 * Math.sin(y * 105 + phi * 2) * (gauss(y - 1.14, 0.07) + 0.8 * gauss(y - 0.95, 0.04)) + 0.004 * smoothstep(1.0, 0.92, y); return sb.v(ring(y, phi, sleeveOff + w), sleeveC(yc, phi), armW(Math.max(y, 0.92))); }); sb.stitch(prev, sl[0]);
    { const Q = []; for (let j = 0; j < n; j++) Q.push(sb.v(ring(sleeveEnd + 0.008, j / n * TAU, -0.002), shade(top, 0.3), armW(Math.max(sleeveEnd, 0.92)))); sb.stitch(sl[sl.length - 1], Q); }
    if (st === 'tracksuit') for (const o of [-0.13, 0.13]) { let pv = null; for (const y of ysA.slice(0, -1)) { const Q = [-0.055, 0.055].map(d => sb.v(ring(y, sx * Math.PI / 2 + o + d, sleeveOff + 0.0045), [0.75, 0.75, 0.75], armW(y))); if (pv) sb.stitch(pv, Q, false); pv = Q; } }
    if (tee) sb.loft([1.27, 1.235, 1.2, 1.172, 1.145, 1.118, 1.09, 1.04, 0.98, 0.93, 0.9], [], 12, (y, yc, j) => sb.v(ring(y, j / 12 * TAU, -0.002), shade(skin, 0.95), armW(Math.max(y, 0.912))));
    // hand: palm facing the thigh, thumb forward, fingers relaxed
    const hsz = (f ? 0.86 : 0.95), hx = sx * (shW + 0.018), hy = 0.885, hz = 0.01, hc = (x, y, z) => [hx + x * sx * hsz, hy + y * hsz, hz + z * hsz], wh = [bH, 1]; let pv = null;
    for (const [y, rx, rz, z] of [[0.035, 0.0225, 0.0275, 0], [0.0, 0.0195, 0.0265, 0], [-0.025, 0.018, 0.033, 0.002], [-0.05, 0.0165, 0.0395, 0.002], [-0.075, 0.015, 0.0405, 0], [-0.09, 0.0115, 0.037, -0.001]]) { const Q = []; for (let j = 0; j < 10; j++) { const a = j / 10 * TAU; Q.push(sb.v([hx + Math.sin(a) * rx * hsz, hy + y * hsz, hz + (z + Math.cos(a) * rz) * hsz], shade(skin, Math.sin(a) * sx < -0.3 ? 0.88 : 0.97), y > 0.02 ? [bH, 0.4, bF, 0.6] : wh)); } if (pv) sb.stitch(pv, Q); pv = Q; } sb.capBottom(pv, hc(-0.002, -0.094, 0), shade(skin, 0.8), wh);
    [[0.0285, 0.07, 0.0088], [0.0098, 0.079, 0.0092], [-0.0098, 0.074, 0.0088], [-0.028, 0.058, 0.0078]].forEach(([z, l, r], i) => { const p = (x, y, q) => { const a = hc(x, y, z * (1 - 0.1 * (y < -0.12 ? 1 : 0))); a.push(q * hsz); return a; }; const c = 1 + i * 0.12; sb.tube([p(0, -0.08, r * 0.95), p(-0.006 * c, -0.085 - l * 0.36, r), p(-0.026 * c, -0.085 - l * 0.62, r * 0.93), p(-0.046 * c, -0.085 - l * 0.66, r * 0.75)], hq ? 5 : 4, [0, 0, 1], t => shade(skin, 0.97 - 0.1 * t), wh); });
    { const p = (x, y, z, r) => { const a = hc(x, y, z); a.push(r * hsz); return a; }; sb.tube([p(-0.002, -0.018, 0.02, 0.0125), p(-0.007, -0.045, 0.041, 0.0115), p(-0.013, -0.07, 0.05, 0.0098), p(-0.019, -0.09, 0.052, 0.0072)], hq ? 5 : 4, [1, 0, 0], shade(skin, 0.96), wh); }
  }

  // ---- carried things ----
  if (L.backpack) { const bp = hexToLin(L.backpack), wC = [B.chest, 0.75, B.spine, 0.25], z = -(BODY(1.28)[3] * b + off); sb.pad([0, 1.255, z - 0.062], 0.135, 0.19, 0.068, bp, wC, 16); sb.pad([0, 1.175, z - 0.13], 0.105, 0.085, 0.022, shade(bp, 0.78), wC, 12); sb.pad([0, 1.35, z - 0.128], 0.11, 0.012, 0.006, shade(bp, 0.4), wC, 8);
    for (const sx of [1, -1]) { let prev = null; const path = [[2.75, 1.4], [2.45, 1.452], [1.9, 1.468], [1.2, 1.466], [0.85, 1.445], [0.8, 1.4], [0.82, 1.34], [0.95, 1.27], [1.2, 1.2], [1.6, 1.15], [2.1, 1.12]]; for (const [a, y] of path) { const Q = [-1, 1].map(d => put(P(sx * a + d * 0.12 * (y > 1.455 ? 1.3 : 1), y, off + 0.009), shade(bp, 0.62))); if (prev) sb.stitch(prev, Q, false); prev = Q; } } }
  if (L.bag) { const bg = hexToLin(L.bag), h = J.handR, w = [B.handR, 1]; sb.pad([h[0] - 0.012, h[1] - 0.37, h[2]], 0.05, 0.15, 0.135, bg, w, 14); for (const dx of [-0.03, 0.006]) sb.tube([[h[0] + dx, h[1] - 0.23, h[2] - 0.06, 0.005], [h[0] + dx * 0.5 + 0.008, h[1] - 0.125, h[2] - 0.028, 0.005], [h[0] + dx * 0.5 + 0.008, h[1] - 0.118, h[2] + 0.028, 0.005], [h[0] + dx, h[1] - 0.23, h[2] + 0.06, 0.005]], 5, [1, 0, 0], shade(bg, 0.6), w); }

  // ---- skeleton ----
  const names = Object.keys(B), bones = names.map(nm => { const bn = new THREE.Bone(); bn.name = nm; return bn; });
  for (let i = 0; i < bones.length; i++) { const p = PARENT[i], jp = J[names[i]], pp = p < 0 ? [0, 0, 0] : J[names[p]]; bones[i].position.set((jp[0] - pp[0]) * k, (jp[1] - pp[1]) * k, (jp[2] - pp[2]) * k); if (p >= 0) bones[p].add(bones[i]); }
  return { geometry: sb.build(k), bones, hipY: J.hips[1] * k, k };
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion();

// `new Character(look)` returns whichever kind is available.
export class Character { constructor(look) { return people.ready ? new RiggedCharacter(look) : new ProceduralCharacter(look); } }

export class ProceduralCharacter {
  constructor(look) {
    this.look = look; const { geometry, bones, hipY, k } = buildBody(look); this.k = k; this.hipY = hipY; this.bones = bones;
    this.mesh = new THREE.SkinnedMesh(geometry, charMaterial); this.mesh.add(bones[0]); this.mesh.bind(new THREE.Skeleton(bones)); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = true; this.mesh.boundingSphere = geometry.boundingSphere.clone();
    this.stoop = look.age === 'old' ? 1 : 0; this.hipDrop = 0;
    this.group = new THREE.Group(); this.group.add(this.mesh);
    this.rest = bones.map(b => b.position.clone()); this.target = bones.map(() => new THREE.Quaternion());
    // animation parameters (set by the owner each frame)
    this.speed = 0; this.phase = Math.random() * 6.28; this.crouch = 0; this.air = 0; this.aim = 0; this.aimPitch = 0; this.sit = 0; this.steer = 0; this.ko = 0; this.handsUp = 0; this.talk = 0; this.phone = 0; this.carry = 0; this.lean = 0; this.twoHand = 0;
    this.action = null; this.actionT = 0; this.actionDur = 0; this.idleT = Math.random() * 10; this.stepped = false; this.onStep = null; this.rate = 14; this.flinch = 0;
    this.update(0.016, true);
  }
  play(action, dur) { this.action = action; this.actionT = 0; this.actionDur = dur; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); }
  setRot(i, x, y, z) { this.target[i].setFromEuler(_e.set(x, y, z, 'YXZ')); }

  update(dt, snap = false) {
    const k = this.k; this.idleT += dt; const sp = this.speed; const moving = sp > 0.15;
    const run = clamp01((sp - 1.9) / 2.2), sprint = clamp01((sp - 5) / 2.5); const stride = lerp(lerp(1.35, 2.3, run), 3.1, sprint) * k * (this.crouch > 0.5 ? 0.7 : 1);
    const prev = this.phase; if (moving) this.phase += sp / stride * Math.PI * 2 * dt; const ph = this.phase;
    if (moving && this.onStep) { const a = Math.floor((prev + Math.PI / 2) / Math.PI), b = Math.floor((ph + Math.PI / 2) / Math.PI); if (a !== b) this.onStep(); }
    const w = moving ? clamp01(sp / 1.2) : 0; // locomotion weight
    const thA = lerp(lerp(0.42, 0.78, run), 1.0, sprint) * w, knA = lerp(lerp(0.75, 1.5, run), 1.9, sprint) * w, armA = lerp(lerp(0.36, 0.85, run), 1.15, sprint) * w, elb = lerp(lerp(0.18, 1.35, run), 1.55, sprint) * w + 0.12;
    const breathe = Math.sin(this.idleT * 1.6) * 0.012; const sway = Math.sin(this.idleT * 0.7) * 0.02 * (1 - w);
    let reach = 0; let lean = lerp(0.03, 0.2, run) * w + sprint * 0.12 + this.lean;
    const T = this.target; const cr = this.crouch, sit = this.sit, air = this.air;
    // legs
    for (const [s, off] of [['L', 0], ['R', Math.PI]]) {
      const p = ph + off; let th = -Math.sin(p) * thA - lean * 0.2 * w; let kn = Math.pow(Math.max(0, Math.cos(p)), 1.3) * knA + 0.06 * w + Math.max(0, -Math.sin(p)) * 0.12 * w; const stance = clamp01(0.5 - Math.cos(p) * 1.5); let ft = -(th + kn) * lerp(0.55, 0.92, stance) + (0.42 * smoothstep(0.35, 1, Math.sin(p)) - 0.2 * smoothstep(0.6, 1, -Math.sin(p)) * (1 - run)) * w; // flat in stance, heel strike in front, toe-off behind
      if (cr > 0) { th = lerp(th, -1.05 + th * 0.5, cr); kn = lerp(kn, 1.85 + kn * 0.3, cr); ft = lerp(ft, -0.75, cr); }
      if (air > 0) { th = lerp(th, off ? -0.25 : -0.75, air); kn = lerp(kn, off ? 0.7 : 1.15, air); ft = lerp(ft, 0.3, air); }
      if (sit > 0) { th = lerp(th, -1.42, sit); kn = lerp(kn, 1.25 + (off ? 0.1 : 0), sit); ft = lerp(ft, 0.1, sit); }
      const g = th + kn + ft; reach = Math.max(reach, 0.43 * Math.cos(th) + 0.425 * Math.cos(th + kn) + 0.075 * Math.cos(g) + Math.max(0, Math.sin(g)) * 0.13 + Math.max(0, -Math.sin(g)) * 0.07);
      const splay = sit > 0 ? (off ? 0.13 : -0.13) * sit : 0;
      this.setRot(B['thigh' + s], th, 0, (off ? 0.02 : -0.02) + sway * 0.5 + splay); this.setRot(B['shin' + s], kn, 0, 0); this.setRot(B['foot' + s], ft, 0, 0);
    }
    // spine
    const twist = Math.sin(ph) * 0.1 * w * (1 + run * 0.6);
    let spX = lean * 0.5 + cr * 0.32 + breathe + this.stoop * 0.1, chX = lean * 0.5 + cr * 0.2 + breathe + this.stoop * 0.14, chY = -twist, hipY = twist * 0.5, headX = -lean * 0.6 - cr * 0.3 - this.stoop * 0.12, headY = 0;
    if (sit > 0) { spX = lerp(spX, -0.12, sit); chX = lerp(chX, 0.05, sit); }
    if (this.aim > 0) { chY = lerp(chY, -0.42, this.aim * (1 - this.twoHand)); spX += -this.aimPitch * 0.35 * this.aim; chX += -this.aimPitch * 0.3 * this.aim; headY = 0.3 * this.aim * (1 - this.twoHand); }
    // arms
    const arm = {};
    for (const [s, off, sx] of [['L', Math.PI, 1], ['R', 0, -1]]) {
      const p = ph + off; let ax = -Math.sin(p) * armA + 0.04, az = sx * (0.07 + 0.04 * run) + sx * sway, ay = 0, ex = -elb - Math.max(0, Math.sin(p)) * 0.25 * w, hx = 0;
      if (cr > 0) { ax = lerp(ax, -0.55, cr * 0.7); ex = lerp(ex, -1.1, cr * 0.7); }
      if (air > 0) { ax = lerp(ax, 0.3, air); az = lerp(az, sx * 0.75, air); ex = lerp(ex, -0.5, air); }
      if (this.talk > 0) { const g = Math.sin(this.idleT * 3.1 + (sx > 0 ? 0 : 1.7)); ax = lerp(ax, -0.35 + g * 0.18, this.talk); ex = lerp(ex, -1.25 + g * 0.3, this.talk); az = lerp(az, sx * 0.18, this.talk); }
      if (this.carry > 0) { ax = lerp(ax, -0.75, this.carry); ex = lerp(ex, -1.15, this.carry); az = lerp(az, sx * -0.12, this.carry); }
      if (this.handsUp > 0) { ax = lerp(ax, -0.4, this.handsUp); az = lerp(az, sx * 2.3, this.handsUp); ex = lerp(ex, -0.9, this.handsUp); }
      if (sit > 0) { const st = this.steer * sx; ax = lerp(ax, -1.02 + st * 0.22, sit); az = lerp(az, sx * 0.1, sit); ex = lerp(ex, -0.72 - st * 0.25, sit); }
      arm[s] = { ax, ay, az, ex, hx };
    }
    if (this.phone > 0) { const a = arm.R; a.ax = lerp(a.ax, -1.1, this.phone); a.az = lerp(a.az, -1.4, this.phone); a.ex = lerp(a.ex, -2.5, this.phone); a.ay = lerp(0, 0.9, this.phone); headY -= 0.08 * this.phone; }
    if (this.aim > 0) { const a = this.aim, pitch = this.aimPitch; const R = arm.R, Lf = arm.L;
      if (this.twoHand > 0.5) { R.ax = lerp(R.ax, -1.25 - pitch, a); R.az = lerp(R.az, 0.32, a); R.ex = lerp(R.ex, -0.75, a); Lf.ax = lerp(Lf.ax, -1.3 - pitch, a); Lf.az = lerp(Lf.az, -0.75, a); Lf.ex = lerp(Lf.ex, -0.55, a); }
      else { R.ax = lerp(R.ax, -1.52 - pitch, a); R.az = lerp(R.az, 0.42, a); R.ex = lerp(R.ex, -0.08, a); Lf.ax = lerp(Lf.ax, -1.32 - pitch, a); Lf.az = lerp(Lf.az, -0.85, a); Lf.ex = lerp(Lf.ex, -0.5, a); } }
    // one-shot actions
    let actChestY = 0, actSpX = 0;
    if (this.action) {
      this.actionT += dt; const t = clamp01(this.actionT / this.actionDur); const hit = Math.sin(Math.min(1, t * 1.6) * Math.PI); // 0 -> 1 -> 0, peak early
      if (this.action === 'punch') { const R = arm.R; R.ax = lerp(R.ax, -1.45, hit); R.ex = lerp(-1.9, -0.1, hit) * (t < 0.9 ? 1 : 0.5); R.az = lerp(R.az, 0.25, hit); actChestY = -0.55 * hit; arm.L.ax = lerp(arm.L.ax, -0.6, 0.7); arm.L.ex = -1.9; }
      else if (this.action === 'punchL') { const Lf = arm.L; Lf.ax = lerp(Lf.ax, -1.45, hit); Lf.ex = lerp(-1.9, -0.1, hit); Lf.az = lerp(Lf.az, -0.25, hit); actChestY = 0.5 * hit; arm.R.ax = lerp(arm.R.ax, -0.6, 0.7); arm.R.ex = -1.9; }
      else if (this.action === 'swing') { const s = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65; const wind = t < 0.3 ? 1 : 0; const R = arm.R; R.ax = lerp(-2.3, -0.7, clamp01((t - 0.25) / 0.25)); R.az = lerp(0.2, 0.9, clamp01((t - 0.25) / 0.3)); R.ex = -0.5; arm.L.ax = R.ax * 0.9; arm.L.az = -0.8; arm.L.ex = -0.9; actChestY = lerp(0.5, -0.7, clamp01((t - 0.2) / 0.35)) * (1 - clamp01((t - 0.75) / 0.25)); }
      else if (this.action === 'hit') { actSpX = -0.35 * Math.sin(t * Math.PI); headX -= 0.3 * Math.sin(t * Math.PI); }
      else if (this.action === 'pickup' || this.action === 'interact') { const s = Math.sin(t * Math.PI); if (this.action === 'pickup') actSpX = 0.75 * s; arm.R.ax = lerp(arm.R.ax, -1.0, s); arm.R.ex = lerp(arm.R.ex, -0.4, s); }
      else if (this.action === 'wave') { const R = arm.R; R.ax = -0.3; R.az = -2.5; R.ex = -0.6 + Math.sin(this.idleT * 12) * 0.35; }
      else if (this.action === 'reload') { const s = Math.sin(t * Math.PI); arm.L.ax = lerp(arm.L.ax, -0.9, s); arm.L.az = lerp(arm.L.az, -0.9, s); arm.L.ex = lerp(arm.L.ex, -1.6, s); arm.R.ex = lerp(arm.R.ex, -1.1, s); }
      if (t >= 1) this.action = null;
    }
    if (this.flinch > 0) { this.flinch = Math.max(0, this.flinch - dt * 4); actSpX -= this.flinch * 0.25; }
    this.setRot(B.hips, 0, hipY, 0); this.setRot(B.spine, spX + actSpX, chY * 0.4 + actChestY * 0.4, sway); this.setRot(B.chest, chX, chY * 0.6 + actChestY * 0.6, -sway * 0.5);
    this.setRot(B.neck, headX * 0.5, headY * 0.5, 0); this.setRot(B.head, headX * 0.5, headY * 0.5 + (this.talk > 0 ? Math.sin(this.idleT * 2.2) * 0.12 * this.talk : 0), 0);
    for (const s of ['L', 'R']) { const a = arm[s]; this.setRot(B['arm' + s], a.ax, a.ay, a.az); this.setRot(B['fore' + s], a.ex, 0, 0); this.setRot(B['hand' + s], a.hx, 0, 0); }
    // root height: hips lowered for crouch / stride bob / seat
    // hips follow the longer leg so the supporting foot stays on the ground; runners get a short flight phase
    const f = snap ? 1 : 1 - Math.exp(-this.rate * dt); const drop = (0.93 - reach) * (1 - sit) * (1 - air) - 0.05 * run * w * Math.abs(Math.sin(ph)); this.hipDrop = lerp(this.hipDrop, drop, f); this.bones[0].position.set(0, this.hipY - this.hipDrop * k, 0);
    for (let i = 0; i < this.bones.length; i++) this.bones[i].quaternion.slerp(T[i], f);
  }
  // World position of a bone (e.g. right hand for weapons)
  bonePos(name, out) { return this.bones[B[name]].getWorldPosition(out); }
  get handR() { return this.bones[B.handR]; }
  get head() { return this.bones[B.head]; }
}
