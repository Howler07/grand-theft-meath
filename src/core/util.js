// Shared maths / utility helpers.
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// frame-rate independent exponential approach
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const wrapAngle = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const angleDiff = (a, b) => wrapAngle(b - a);
export const dampAngle = (a, b, lambda, dt) => a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
export const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };
export const hypot2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function hash2(x, z, seed = 0) { let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export const pick = (arr, r) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
export const randRange = (rng, a, b) => a + rng() * (b - a);

// point in polygon, ring as flat [x0,z0,x1,z1,...]
export function pointInRing(x, z, r) {
  let c = false; const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
  return c;
}
// squared distance from point to segment; returns t in out[0]
export function segDist2(px, pz, ax, az, bx, bz, out) {
  const dx = bx - ax, dz = bz - az; const L2 = dx * dx + dz * dz; let t = L2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t, qz = az + dz * t; if (out) out[0] = t; return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
}

// Uniform-grid spatial hash for 2D point/segment lookups.
export class SpatialHash {
  constructor(cell = 50) { this.cell = cell; this.map = new Map(); }
  key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  insert(x, z, item) { const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(item); }
  insertBox(x0, z0, x1, z1, item) { const c = this.cell; for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++) for (let cz = Math.floor(z0 / c); cz <= Math.floor(z1 / c); cz++) { const k = this.key(cx, cz); let a = this.map.get(k); if (!a) this.map.set(k, a = []); if (a[a.length - 1] !== item) a.push(item); } }
  remove(x, z, item) { const a = this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))); if (a) { const i = a.indexOf(item); if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); } } }
  // calls fn(item) for every item in cells overlapping the radius; items may repeat for box inserts
  query(x, z, r, fn) { const c = this.cell; const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c); for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const a = this.map.get(this.key(cx, cz)); if (a) for (let i = 0; i < a.length; i++) fn(a[i]); } }
  clear() { this.map.clear(); }
}

// Minimal binary heap priority queue (for A*).
export class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v; const top = v[0]; const lk = k.pop(), lv = v.pop(); const n = k.length; if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; } return top; }
}

export const fmtMoney = n => '€' + Math.round(n).toLocaleString('en-IE');
export function fmtClock(hours) { const h = Math.floor(hours) % 24, m = Math.floor((hours % 1) * 60); return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }
