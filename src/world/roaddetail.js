// Road ironwork and repairs: manhole covers, kerbside gullies, utility covers, trench reinstatements, tar crack-sealing and oil
// stains in parking bays. All of it is flat decal quads from one small canvas atlas, merged into one mesh per map tile. Placement
// is a fixed function of each road's position, so the same cover is always in the same place. These are INFERRED, not surveyed.
import * as THREE from 'three';
import { GeoBuf } from './geobuf.js';
import { F } from './roadgraph.js';
import { hash2 } from '../core/util.js';

const CW = 256, COLS = 4, ROWS = 2;
const CELL = { manhole: 0, gully: 1, utility: 2, patch: 3, oil: 4, tar: 5, square: 6, wear: 7 };
let atlas = null;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function drawAtlas() {
  const cv = document.createElement('canvas'); cv.width = CW * COLS; cv.height = CW * ROWS; const c = cv.getContext('2d'); const R = rng(4471);
  const cell = (i, fn) => { c.save(); c.translate((i % COLS) * CW, Math.floor(i / COLS) * CW); c.beginPath(); c.rect(0, 0, CW, CW); c.clip(); fn(); c.restore(); };
  const speck = (x0, y0, w, h, n, a) => { for (let i = 0; i < n; i++) { c.fillStyle = R() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.7})`; c.fillRect(x0 + R() * w, y0 + R() * h, 1 + R() * 2, 1 + R() * 2); } };
  // round cast-iron cover in its frame, with the ring of newer tarmac that settles around it
  cell(CELL.manhole, () => {
    const g = c.createRadialGradient(128, 128, 96, 128, 128, 126); g.addColorStop(0, 'rgba(18,18,19,0.75)'); g.addColorStop(1, 'rgba(18,18,19,0)'); c.fillStyle = g; c.fillRect(0, 0, CW, CW);
    c.fillStyle = '#2b2b2d'; c.beginPath(); c.arc(128, 128, 100, 0, 7); c.fill();
    c.fillStyle = '#4b4b4e'; c.beginPath(); c.arc(128, 128, 90, 0, 7); c.fill();
    c.strokeStyle = '#1c1c1e'; c.lineWidth = 3; for (const r of [88, 62, 34]) { c.beginPath(); c.arc(128, 128, r, 0, 7); c.stroke(); }
    c.lineWidth = 5; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; c.beginPath(); c.moveTo(128 + Math.cos(a) * 38, 128 + Math.sin(a) * 38); c.lineTo(128 + Math.cos(a) * 58, 128 + Math.sin(a) * 58); c.stroke(); }
    for (let k = 0; k < 24; k++) { const a = (k + 0.5) / 24 * Math.PI * 2; c.fillStyle = '#5c5c60'; c.fillRect(128 + Math.cos(a) * 75 - 4, 128 + Math.sin(a) * 75 - 4, 8, 8); }
    c.fillStyle = '#121213'; c.fillRect(120, 40, 16, 7); c.fillRect(120, 209, 16, 7); speck(30, 30, 196, 196, 260, 0.1);
  });
  // kerbside gully grate
  cell(CELL.gully, () => {
    c.fillStyle = 'rgba(16,16,17,0.55)'; c.fillRect(14, 30, 228, 196);
    c.fillStyle = '#2d2d2f'; c.fillRect(24, 40, 208, 176); c.fillStyle = '#48484b'; c.fillRect(34, 50, 188, 156);
    c.fillStyle = '#070708'; for (let k = 0; k < 7; k++) { c.fillRect(46 + k * 24, 60, 13, 62); c.fillRect(46 + k * 24, 134, 13, 62); }
    speck(34, 50, 188, 156, 120, 0.1);
  });
  // rectangular two-leaf utility cover with a concrete infill
  cell(CELL.utility, () => {
    c.fillStyle = 'rgba(16,16,17,0.5)'; c.fillRect(0, 54, 256, 148);
    c.fillStyle = '#2f2f31'; c.fillRect(8, 62, 240, 132);
    for (const x of [16, 132]) { c.fillStyle = '#77756f'; c.fillRect(x, 70, 108, 116); c.strokeStyle = '#3a3a3c'; c.lineWidth = 3; c.strokeRect(x + 1.5, 71.5, 105, 113); c.fillStyle = '#18181a'; c.fillRect(x + 8, 78, 10, 5); c.fillRect(x + 90, 172, 10, 5); }
    speck(16, 70, 224, 116, 200, 0.09);
  });
  // a reinstated patch: white (tinted per patch) with a ragged edge and a darker sealed joint round it
  cell(CELL.patch, () => {
    const im = c.createImageData(CW, CW), D = im.data;
    for (let y = 0; y < CW; y++) for (let x = 0; x < CW; x++) { const e = Math.min(x, y, CW - 1 - x, CW - 1 - y), n = hash2(x >> 1, y >> 1, 9) * 5 + hash2(x >> 3, y >> 3, 3) * 6; const a = Math.max(0, Math.min(1, (e - 6 - n) / 3)), seal = e < 22 + n ? 0.45 : 1; const t = 205 + hash2(x, y, 5) * 50; const i = (y * CW + x) * 4; D[i] = D[i + 1] = D[i + 2] = t * seal; D[i + 3] = a * 255 * (0.6 + hash2(x >> 2, y >> 2, 6) * 0.2); }
    const t = document.createElement('canvas'); t.width = t.height = CW; t.getContext('2d').putImageData(im, 0, 0); c.drawImage(t, 0, 0);
  });
  // oil and tyre-black stain where cars stand
  cell(CELL.oil, () => {
    for (let k = 0; k < 9; k++) { const x = 70 + R() * 116, y = 60 + R() * 136, r = 14 + R() * 42; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(8,8,9,${0.3 + R() * 0.3})`); g.addColorStop(1, 'rgba(8,8,9,0)'); c.fillStyle = g; c.fillRect(0, 0, CW, CW); }
  });
  // bitumen crack sealing: a few wandering black lines
  cell(CELL.tar, () => {
    c.strokeStyle = 'rgba(14,14,15,0.62)'; c.lineCap = 'round'; c.lineJoin = 'round';   // thin and a little faded: at full black and 5 px they read as scribble
    for (let k = 0; k < 5; k++) { let x = 20 + R() * 60, y = 20 + R() * 216; c.lineWidth = 1.3 + R() * 1.4; c.beginPath(); c.moveTo(x, y); for (let s = 0; s < 14; s++) { x += 8 + R() * 13; y += (R() - 0.5) * 26; c.lineTo(Math.min(240, x), Math.max(14, Math.min(242, y))); } c.stroke(); }
  });
  // small square access cover (water, gas)
  cell(CELL.square, () => {
    c.fillStyle = 'rgba(16,16,17,0.5)'; c.fillRect(40, 40, 176, 176); c.fillStyle = '#2c2c2e'; c.fillRect(52, 52, 152, 152); c.fillStyle = '#505054'; c.fillRect(62, 62, 132, 132);
    c.fillStyle = '#343437'; for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) if ((i + j) & 1) c.fillRect(66 + i * 25, 66 + j * 25, 23, 23);
    speck(62, 62, 132, 132, 90, 0.1);
  });
  // polished wheel track: a long soft pale streak
  cell(CELL.wear, () => {
    const g = c.createLinearGradient(0, 0, CW, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, CW, CW);
  });
  return cv;
}

export function createRoadDecalMaterial(renderer) {
  if (!atlas) { atlas = new THREE.CanvasTexture(drawAtlas()); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4; atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter; }
  return new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}

// one decal: centre, direction along its length, half length, half width, atlas cell, tint
function decal(buf, x, z, dx, dz, hl, hw, cellI, c, y = 0.012) {
  const u0 = (cellI % COLS) / COLS, v1 = 1 - Math.floor(cellI / COLS) / ROWS, u1 = u0 + 1 / COLS, v0 = v1 - 1 / ROWS, e = 0.004;
  const lx = dz, lz = -dx, i = buf.n;
  buf.v(x - dx * hl + lx * hw, y, z - dz * hl + lz * hw, 0, 1, 0, u0 + e, v0 + e); buf.v(x - dx * hl - lx * hw, y, z - dz * hl - lz * hw, 0, 1, 0, u0 + e, v1 - e);
  buf.v(x + dx * hl - lx * hw, y, z + dz * hl - lz * hw, 0, 1, 0, u1 - e, v1 - e); buf.v(x + dx * hl + lx * hw, y, z + dz * hl + lz * hw, 0, 1, 0, u1 - e, v0 + e);
  for (let k = 0; k < 4; k++) buf.c(c[0], c[1], c[2]); buf.quad(i, i + 1, i + 2, i + 3);
}

const WHITE = [1, 1, 1], P = { x: 0, z: 0, dx: 0, dz: 1 };
export function buildRoadDetail(tile, graph, td) {
  const buf = new GeoBuf({ color: 3 });
  for (const e of tile.edges) {
    if (e.cls > 7 || (e.flags & (F.TUNNEL | F.ROUNDABOUT)) || e.len < 14 || !(e.width > 3.5)) continue;
    const nA = graph.nodes[e.a], nB = graph.nodes[e.b], s0 = Math.min(e.len * 0.4, nA.trim) + 2, s1 = e.len - Math.min(e.len * 0.4, nB.trim) - 2; if (s1 - s0 < 6) continue;
    const half = e.width / 2, id = Math.round(nA.x * 3.1 + nB.z * 5.3), id2 = Math.round(nA.z * 2.7 + nB.x * 4.1), h = k => hash2(id, id2, k), urban = !!(e.flags & F.URBAN) || e.cls >= 6;
    const at = (s, off) => { graph.pointAt(e, s, P); return [P.x + P.dz * off, P.z - P.dx * off, P.dx, P.dz]; };
    // trench reinstatements first, so ironwork sits on top of them
    for (let s = s0 + h(1) * 50, k = 0; s < s1 - 4; s += 38 + h(20 + k) * 70, k++) {
      const q = h(40 + k), dark = h(60 + k) < 0.65, c = dark ? [0.02, 0.02, 0.022] : [0.085, 0.085, 0.083];
      if (q < 0.45) { const len = Math.min(s1 - s, 5 + h(80 + k) * 9), off = (h(100 + k) - 0.5) * (half - 1.2) * 1.6, [x, z, dx, dz] = at(s + len / 2, off); decal(buf, x, z, dx, dz, len / 2, 0.32 + h(120 + k) * 0.22, CELL.patch, c); }   // long service trench
      else if (q < 0.75) { const side = h(140 + k) < 0.5 ? 1 : -1, w = half * (0.5 + h(160 + k) * 0.5), [x, z, dx, dz] = at(s, side * (half - w / 2 - 0.1)); decal(buf, x, z, dz, -dx, w / 2, 0.4 + h(180 + k) * 0.5, CELL.patch, c); }   // cross trench from the kerb
      else if (e.cls >= 5) { const [x, z, dx, dz] = at(s, (h(200 + k) - 0.5) * half); decal(buf, x, z, dx, dz, 1.6 + h(220 + k) * 1.4, 1.2 + h(240 + k), CELL.tar, WHITE); }   // crack sealing on older streets
    }
    // polished wheel tracks on the busier roads
    if (e.cls <= 5 && !e.oneway && e.width >= 5.5) for (let s = s0; s < s1 - 6; s += 12) { const len = Math.min(12, s1 - s); for (const lane of [-1, 1]) for (const w of [-0.75, 0.75]) { const [x, z, dx, dz] = at(s + len / 2, lane * half * 0.5 + w); decal(buf, x, z, dz, -dx, 0.38, len / 2 + 0.05, CELL.wear, [0.02, 0.02, 0.022], 0.01); } }
    // manholes and small covers
    for (let s = s0 + 6 + h(2) * 30, k = 0; s < s1 - 3; s += 30 + h(300 + k) * 55, k++) {
      const q = h(320 + k), off = (h(340 + k) - 0.5) * (half - 0.8) * 1.5, [x, z, dx, dz] = at(s, off);
      if (q < 0.55) decal(buf, x, z, dx, dz, 0.42, 0.42, CELL.manhole, WHITE, 0.014);
      else if (q < 0.8) decal(buf, x, z, dx, dz, 0.24, 0.24, CELL.square, WHITE, 0.014);
      else if (urban) decal(buf, x, z, dx, dz, 0.62, 0.62, CELL.utility, WHITE, 0.014);
    }
    // gullies against the kerb, staggered between the two sides
    if (urban) for (let s = s0 + 3 + h(3) * 12, k = 0; s < s1 - 2; s += 24 + h(400 + k) * 10, k++) { const side = k & 1 ? 1 : -1, [x, z, dx, dz] = at(s, side * (half - 0.3)); decal(buf, x, z, dx, dz, 0.27, 0.24, CELL.gully, WHITE, 0.014); }
  }
  // oil under about a third of the marked parking bays
  if (td.ps) for (let i = 0; i < td.ps.length; i += 3) { const x = td.ps[i], z = td.ps[i + 1], a = td.ps[i + 2], q = hash2(Math.round(x * 2), Math.round(z * 2), 19); if (q > 0.36) continue; const dx = Math.cos(a), dz = Math.sin(a), f = (q / 0.36 - 0.5) * 1.6; decal(buf, x + dx * f, z + dz * f, dx, dz, 1.0, 0.8, CELL.oil, WHITE); }
  return buf.empty ? null : buf.build();
}
