// Real building fronts instead of pictures of them: walls with cut openings, windows and doors set back into the wall with
// frames, glazing bars, sills and surrounds, glass you can see a room behind, shopfronts with depth, eaves, gutters and chimneys.
//
// Everything on a wall is described in metres: x from the LEFT end of the wall as seen from outside, y up from the ground,
// d out from the wall face (negative = set back). A wall description is
//   { H, bands: [{ y0, y1, mat, c }], open: [ opening, ... ], strings: [{ y, h, d, c }], pipe: x | null }
// and an opening is one of
//   { k: 'win',  x, y, w, h, s: 's22' | 's11' | 's66' | 'c1' | 'c2' | 'c2t' | 'c3t' | 'f', fc, sill, sur, r }
//   { k: 'door', x, w, h, c, fc, fan, side, s: 'panel' | 'glazed' | 'pvc', sur }
//   { k: 'shop', x, w, h, c, fh, stall, pil, doors: [{ x, w }], text, fg, style, pub }
//   { k: 'gdoor', x, w, h, c }                       (garage / roller door)
// Buildings nobody has measured get a description from autoWall(); measured ones come from data/buildings.json.
import * as THREE from 'three';
import { registerRoom } from './roomreg.js';
import { GeoBuf } from './geobuf.js';

const _c = new THREE.Color();
export const lin = hex => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const col = c => Array.isArray(c) ? c : lin(c);
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const BRASS = lin('#b08d3c'), STEEL = lin('#8d9094'), DARK = lin('#1c1c1c'), STONE = lin('#b9b5aa'), POT = lin('#b5623c'), LEAD = lin('#4a4d52');

export class Detail {
  constructor(metres) { this.metres = metres; this.roofs = {}; this.boxes = []; this.segs = []; this.walls = {}; this.trim = new GeoBuf({ color: 3, uv: false }); this.fine = new GeoBuf({ color: 3, uv: false }); this.yard = new GeoBuf({ color: 3, uv: false });   /* yard: garden furniture, drawn only from close by */ this.glass = new GeoBuf({ color: 4, lit: true }); this.signs = []; }
  wall(k) { return this.walls[k] || (this.walls[k] = new GeoBuf({ color: 3 })); }
  roof(k) { return this.roofs[k] || (this.roofs[k] = new GeoBuf({ color: 3 })); }
  m(k) { return this.metres[k] || 2; }
}

// wall frame: j = left end, i = right end (seen from outside), u0 = distance already run round the building (keeps the texture continuous)
export function wallFrame(jx, jz, ix, iz, u0 = 0) {
  const L = Math.hypot(ix - jx, iz - jz) || 1e-6; const tx = (ix - jx) / L, tz = (iz - jz) / L;
  return { jx, jz, L, tx, tz, nx: -tz, nz: tx, u0 };
}
const P = (W, x, y, d) => [W.jx + W.tx * x + W.nx * d, y, W.jz + W.tz * x + W.nz * d];
// one flat face from four wall-space corners [x, y, d], counter-clockwise as seen from the side it faces
function face(buf, W, a, b, c, d, col, m) {
  const uv = m ? [(W.u0 + a[0] + a[2]) / m, (a[1] + a[2]) / m, (W.u0 + b[0] + b[2]) / m, (b[1] + b[2]) / m, (W.u0 + c[0] + c[2]) / m, (c[1] + c[2]) / m, (W.u0 + d[0] + d[2]) / m, (d[1] + d[2]) / m] : null;
  buf.flatQuad(P(W, a[0], a[1], a[2]), P(W, b[0], b[1], b[2]), P(W, c[0], c[1], c[2]), P(W, d[0], d[1], d[2]), uv, col);
}
function tri(buf, W, a, b, c, col, m) {
  const pa = P(W, a[0], a[1], a[2]), pb = P(W, b[0], b[1], b[2]), pc = P(W, c[0], c[1], c[2]);
  const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2], vx = pc[0] - pa[0], vy = pc[1] - pa[1], vz = pc[2] - pa[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
  const i = buf.n; for (const [q, l] of [[pa, a], [pb, b], [pc, c]]) { buf.v(q[0], q[1], q[2], nx, ny, nz, m ? (W.u0 + l[0] + l[2]) / m : 0, m ? (l[1] + l[2]) / m : 0); if (buf.col) buf.c(col[0], col[1], col[2]); if (buf.lit) buf.lit.push(0); }
  buf.tri(i, i + 1, i + 2);
}
const F = 1, Lf = 2, Rt = 4, Tp = 8, Bt = 16, ALL = 31;
// box standing proud of the wall (or sitting in a recess): d0 = back, d1 = front
function box(buf, W, x0, x1, y0, y1, d0, d1, col, m, sides = ALL) {
  if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) return;
  if (sides & F) face(buf, W, [x0, y0, d1], [x1, y0, d1], [x1, y1, d1], [x0, y1, d1], col, m);
  if (sides & Lf) face(buf, W, [x0, y0, d0], [x0, y0, d1], [x0, y1, d1], [x0, y1, d0], mul(col, 0.86), m);
  if (sides & Rt) face(buf, W, [x1, y0, d1], [x1, y0, d0], [x1, y1, d0], [x1, y1, d1], mul(col, 0.86), m);
  if (sides & Tp) face(buf, W, [x0, y1, d1], [x1, y1, d1], [x1, y1, d0], [x0, y1, d0], col, m);
  if (sides & Bt) face(buf, W, [x0, y0, d0], [x1, y0, d0], [x1, y0, d1], [x0, y0, d1], mul(col, 0.7), m);
}
// the inside faces of a hole, from the wall face back to depth r
function recess(buf, W, x0, x1, y0, y1, r, col, m, sides = Lf | Rt | Tp | Bt, d0 = 0) {
  if (sides & Lf) face(buf, W, [x0, y0, d0], [x0, y0, -r], [x0, y1, -r], [x0, y1, d0], mul(col, 0.8), m);
  if (sides & Rt) face(buf, W, [x1, y0, -r], [x1, y0, d0], [x1, y1, d0], [x1, y1, -r], mul(col, 0.8), m);
  if (sides & Bt) face(buf, W, [x0, y0, d0], [x1, y0, d0], [x1, y0, -r], [x0, y0, -r], mul(col, 0.92), m);
  if (sides & Tp) face(buf, W, [x0, y1, -r], [x1, y1, -r], [x1, y1, d0], [x0, y1, d0], mul(col, 0.62), m);
}
function glass(D, W, x0, x1, y0, y1, d, kind, seed, lit) {
  const G = D.glass, i = G.n, w = x1 - x0, h = y1 - y0;
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { const p = P(W, x, y, d); G.v(p[0], p[1], p[2], W.nx, 0, W.nz, x - x0, y - y0); G.c(w, h, seed, kind); G.lit.push(lit); }
  G.quad(i, i + 1, i + 2, i + 3);
}
// frame round an opening: members w wide, from the glass (d0) forward to d1
function ring(buf, W, x0, x1, y0, y1, w, d0, d1, col, bottom = true) {
  box(buf, W, x0, x0 + w, y0, y1, d0, d1, col, 0, F | Rt); box(buf, W, x1 - w, x1, y0, y1, d0, d1, col, 0, F | Lf);
  box(buf, W, x0 + w, x1 - w, y1 - w, y1, d0, d1, col, 0, F | Bt); if (bottom) box(buf, W, x0 + w, x1 - w, y0, y0 + w, d0, d1, col, 0, F | Tp);
}

// ---------- the wall itself: bands of material with the openings cut out ----------
function wallSkin(D, W, H, bands, holes) {
  for (const b of bands) {
    const y0 = Math.max(0, b.y0), y1 = Math.min(H, b.y1); if (y1 - y0 < 0.01) continue; const buf = D.wall(b.mat), m = D.m(b.mat), col = b.c;
    const hs = holes.filter(h => h.y1 > y0 + 1e-3 && h.y0 < y1 - 1e-3);
    const ys = [y0, y1]; for (const h of hs) { if (h.y0 > y0 && h.y0 < y1) ys.push(h.y0); if (h.y1 > y0 && h.y1 < y1) ys.push(h.y1); } ys.sort((a, c) => a - c);
    for (let r = 0; r < ys.length - 1; r++) {
      const a = ys[r], c = ys[r + 1]; if (c - a < 1e-3) continue; const ym = (a + c) / 2;
      const cut = hs.filter(h => h.y0 < ym && h.y1 > ym).map(h => [Math.max(0, h.x0), Math.min(W.L, h.x1)]).sort((p, q) => p[0] - q[0]);
      let x = 0; for (const [cx0, cx1] of cut) { if (cx0 - x > 1e-3) face(buf, W, [x, a, 0], [cx0, a, 0], [cx0, c, 0], [x, c, 0], col, m); x = Math.max(x, cx1); }
      if (W.L - x > 1e-3) face(buf, W, [x, a, 0], [W.L, a, 0], [W.L, c, 0], [x, c, 0], col, m);
    }
  }
}
const bandAt = (bands, y) => bands.find(b => y >= b.y0 && y < b.y1) || bands[bands.length - 1];

// ---------- windows ----------
function windowAt(D, W, o, bands, seed, lit) {
  const x0 = o.x, x1 = o.x + o.w, y0 = o.y, y1 = o.y + o.h; const s = o.s || 'c2t'; const sash = s[0] === 's'; const r = o.r ?? (sash ? 0.13 : 0.09);
  const bd = bandAt(bands, (y0 + y1) / 2), fine = D.fine; const rev = o.sur ? col(o.sur) : bd.c;
  recess(D.wall(bd.mat), W, x0, x1, y0, y1, r, rev, D.m(bd.mat));
  if (!o.clear) glass(D, W, x0, x1, y0, y1, -r, o.gk ?? 0, seed, lit);   // clear: a window of a room that is really there (game/interiors.js glazes it)
  const fc = col(o.fc || '#f3f3ef'), fw = o.fw || (sash ? 0.05 : 0.062), d0 = -r, d1 = -r + (sash ? 0.045 : 0.035);
  ring(fine, W, x0, x1, y0, y1, fw, d0, d1, fc);
  const ix0 = x0 + fw, ix1 = x1 - fw, iy0 = y0 + fw, iy1 = y1 - fw, bar = 0.02, db = d1 - 0.008;
  if (sash) {
    const ym = (y0 + y1) / 2; box(fine, W, ix0, ix1, ym - 0.02, ym + 0.022, d0, d1 + 0.012, fc, 0, F | Tp | Bt);
    const cols = +s[1] || 1, rows = +s[2] || 1; const nc = cols > 3 ? 3 : cols, nr = cols > 3 ? 2 : rows;   // 's66' = three panes wide, two high, in each sash
    for (let k = 1; k < nc; k++) { const x = ix0 + (ix1 - ix0) * k / nc; box(fine, W, x - bar / 2, x + bar / 2, iy0, iy1, d0, db, fc, 0, F); }
    for (const [a, c] of [[iy0, ym - 0.02], [ym + 0.022, iy1]]) for (let k = 1; k < nr; k++) { const y = a + (c - a) * k / nr; box(fine, W, ix0, ix1, y - bar / 2, y + bar / 2, d0, db, fc, 0, F); }
  } else if (s[0] === 'c') {
    const n = +s[1] || 1, top = s.includes('t'); const yt = top ? y1 - Math.min(0.42, o.h * 0.3) : iy1;
    for (let k = 1; k < n; k++) { const x = x0 + o.w * k / n; box(fine, W, x - 0.03, x + 0.03, iy0, iy1, d0, d1, fc, 0, F | Lf | Rt); }
    if (top) { box(fine, W, ix0, ix1, yt - 0.03, yt + 0.03, d0, d1, fc, 0, F | Tp | Bt);
      for (let k = 0; k < n; k++) { const a = x0 + o.w * k / n + (k ? 0.03 : fw), c = x0 + o.w * (k + 1) / n - (k < n - 1 ? 0.03 : fw); ring(fine, W, a, c, yt + 0.03, iy1, 0.035, d0, d1 + 0.012, fc); } }
    if (n > 1 && !top) ring(fine, W, ix0, x0 + o.w / n - 0.03, iy0, iy1, 0.035, d0, d1 + 0.012, fc);   // the opening light
  }
  if (o.sill !== false) { const sc = o.sill && o.sill !== true ? col(o.sill) : mul(bd.c, 0.9); box(fine, W, x0 - 0.07, x1 + 0.07, y0 - 0.075, y0, -0.01, 0.065, sc, 0, ALL); }
  if (o.arch) {   // pointed head: the top corners of the opening are filled in and a band follows the arch
    const xm = (x0 + x1) / 2, ys = y1 - o.w * (o.arch === true ? 0.62 : o.arch), wb = D.wall(bd.mat), m = D.m(bd.mat);
    tri(wb, W, [x0, ys, 0], [xm, y1, 0], [x0, y1, 0], bd.c, m); tri(wb, W, [x1, ys, 0], [x1, y1, 0], [xm, y1, 0], bd.c, m);
    if (o.sur) { const sc = col(o.sur), sw = o.sw || 0.16, sd = 0.03; box(fine, W, x0 - sw, x0, y0, ys, 0, sd, sc, 0, F | Lf); box(fine, W, x1, x1 + sw, y0, ys, 0, sd, sc, 0, F | Rt);
      fine.flatQuad(P(W, x0 - sw, ys, sd), P(W, x0, ys, sd), P(W, xm, y1, sd), P(W, xm, y1 + sw * 1.25, sd), null, sc); fine.flatQuad(P(W, x1, ys, sd), P(W, x1 + sw, ys, sd), P(W, xm, y1 + sw * 1.25, sd), P(W, xm, y1, sd), null, sc);
      for (let k = 1; k < 3; k++) { const yy = y0 + (ys - y0) * k / 3 + (y1 - ys) * 0.2; box(fine, W, x0 + 0.05, x1 - 0.05, yy - 0.012, yy + 0.012, -r, -r + 0.03, fc, 0, F); } }
  } else if (o.sur) { const sc = col(o.sur), sw = o.sw || 0.13, sd = 0.028; box(fine, W, x0 - sw, x0, y0, y1 + sw, 0, sd, sc, 0, F | Lf | Tp); box(fine, W, x1, x1 + sw, y0, y1 + sw, 0, sd, sc, 0, F | Rt | Tp); box(fine, W, x0, x1, y1, y1 + sw, 0, sd, sc, 0, F | Tp); }
  if (o.head) { const hc = col(o.head), hh = o.hh || 0.22; box(fine, W, x0 - 0.11, x1 + 0.11, y1, y1 + hh, 0, 0.03, hc, 0, ALL); }
  if (o.shut) { const sc = col(o.shut), sw = Math.min(0.46, o.w * 0.48); for (const [a, c] of [[x0 - sw - 0.02, x0 - 0.02], [x1 + 0.02, x1 + sw + 0.02]]) { box(fine, W, a, c, y0, y1, 0, 0.035, sc, 0, ALL); for (let y = y0 + 0.08; y < y1 - 0.06; y += 0.09) box(fine, W, a + 0.05, c - 0.05, y, y + 0.03, 0, 0.045, mul(sc, 0.8), 0, F); } }
}

// ---------- doors ----------
function doorAt(D, W, o, bands, seed, lit) {
  const x0 = o.x, x1 = o.x + o.w, y1 = o.h, r = o.r ?? 0.15; const bd = bandAt(bands, 1), fine = D.fine;
  recess(D.wall(bd.mat), W, x0, x1, 0, y1, r, o.sur ? col(o.sur) : bd.c, D.m(bd.mat), Lf | Rt | Tp);
  const fc = col(o.fc || '#f3f3ef'), fw = 0.06, d0 = -r, d1 = -r + 0.04; ring(fine, W, x0, x1, 0, y1, fw, d0, d1, fc, false);
  let lx0 = x0 + fw, lx1 = x1 - fw, ly1 = y1 - fw;
  if (o.fan) { const yf = y1 - o.fan; box(fine, W, lx0, lx1, yf - 0.03, yf + 0.03, d0, d1, fc, 0, F | Tp | Bt); glass(D, W, lx0, lx1, yf + 0.03, ly1, -r, 2, seed + 0.3, lit); ly1 = yf - 0.03; }
  if (o.side) { for (const sx of [0, 1]) { const a = sx ? lx1 - o.side : lx0, c = sx ? lx1 : lx0 + o.side; glass(D, W, a, c, 0.45, ly1, -r, 2, seed + 0.6 + sx, lit); box(fine, W, a, c, 0, 0.45, d0, d1 - 0.01, fc, 0, F | Tp); box(fine, W, sx ? a - 0.03 : c - 0.03, sx ? a + 0.03 : c + 0.03, 0, ly1, d0, d1, fc, 0, F | Lf | Rt); } lx0 += o.side + 0.03; lx1 -= o.side + 0.03; }
  const c = col(o.c || '#22382c'), dl = -r + 0.012; const st = o.s || 'panel';
  if (o.enter) {   // a door you can walk through: the opening is left empty, and game/interiors.js hangs a leaf in it
    box(fine, W, x0 - 0.06, x1 + 0.06, 0, 0.05, -r, 0.16, STONE, 0, F | Lf | Rt | Tp); if (o.canopy) { const cc = col(o.canopy === true ? '#3a3d42' : o.canopy); box(D.trim, W, x0 - 0.25, x1 + 0.25, y1 + 0.12, y1 + 0.2, 0, 0.75, cc, 0, ALL); } return; }
  const w = lx1 - lx0, hh = ly1, pc = mul(c, 0.78), pin = 0.11;
  if (st === 'patio') {   // sliding or french doors on to the garden: two glazed leaves, a low threshold, a handle on the meeting stile
    const xm = (lx0 + lx1) / 2, sw = 0.07; glass(D, W, lx0, lx1, 0.06, ly1, -r + 0.004, 0, seed + 0.9, lit);
    for (const [a, e] of [[lx0, xm - 0.035], [xm + 0.035, lx1]]) ring(fine, W, a, e, 0.06, ly1, sw, d0, d1 + 0.01, fc);
    box(fine, W, xm - 0.035, xm + 0.035, 0.06, ly1, d0, d1 + 0.02, fc, 0, F | Lf | Rt); box(fine, W, lx0, lx1, 0, 0.06, d0, d1 + 0.02, mul(fc, 0.8), 0, F | Tp);
    box(fine, W, xm + 0.05, xm + 0.08, hh * 0.44, hh * 0.56, d1 + 0.01, d1 + 0.05, mul(fc, 0.45), 0, F | Lf | Rt | Tp | Bt);
    box(fine, W, x0 - 0.1, x1 + 0.1, 0, 0.05, -r, 0.3, STONE, 0, F | Lf | Rt | Tp); return; }
  box(fine, W, lx0, lx1, 0.02, ly1, d0, dl, c, 0, F);
  if (st === 'glazed') { glass(D, W, lx0 + pin, lx1 - pin, hh * 0.5, hh - pin, dl + 0.004, 2, seed + 0.9, lit); box(fine, W, lx0 + pin, lx1 - pin, 0.2, hh * 0.44, d0, dl + 0.006, pc, 0, F); }
  else if (st === 'pvc') { glass(D, W, lx0 + w * 0.28, lx1 - w * 0.28, hh * 0.62, hh - 0.2, dl + 0.004, 2, seed + 0.9, lit); for (const [a, e] of [[0.2, hh * 0.3], [hh * 0.34, hh * 0.56]]) box(fine, W, lx0 + pin, lx1 - pin, a, e, d0, dl + 0.006, pc, 0, F); }
  else for (const [a, e] of [[0.22, hh * 0.4], [hh * 0.45, hh * 0.9]]) for (const sx of [0, 1]) { const px0 = lx0 + pin + sx * (w - pin) / 2, px1 = lx0 + (sx + 1) * (w - pin) / 2; box(fine, W, px0, px1, a, e, d0, dl + 0.006, pc, 0, F); }
  if (!o.rear) box(fine, W, lx0 + w / 2 - 0.13, lx0 + w / 2 + 0.13, hh * 0.47 - 0.07, hh * 0.47 - 0.02, d0, dl + 0.012, BRASS, 0, F);     // letterbox (not on a back door)
  box(fine, W, lx1 - 0.13, lx1 - 0.08, hh * 0.47, hh * 0.47 + 0.05, d0, dl + 0.05, BRASS, 0, F | Lf | Rt | Tp | Bt);                    // handle
  box(fine, W, x0 - 0.06, x1 + 0.06, 0, 0.13, -r, 0.16, STONE, 0, F | Lf | Rt | Tp);                                                   // step
  if (o.sur) { const sc = col(o.sur), sw = o.sw || 0.13, sd = 0.028; box(fine, W, x0 - sw, x0, 0, y1 + sw, 0, sd, sc, 0, F | Lf | Tp); box(fine, W, x1, x1 + sw, 0, y1 + sw, 0, sd, sc, 0, F | Rt | Tp); box(fine, W, x0, x1, y1, y1 + sw, 0, sd, sc, 0, F | Tp); }
  if (o.canopy) { const cc = col(o.canopy === true ? '#3a3d42' : o.canopy); box(D.trim, W, x0 - 0.25, x1 + 0.25, y1 + 0.12, y1 + 0.2, 0, 0.75, cc, 0, ALL); }
}
function garageDoor(D, W, o, bands) {
  const x0 = o.x, x1 = o.x + o.w, y1 = o.h, r = 0.12; const bd = bandAt(bands, 1); recess(D.wall(bd.mat), W, x0, x1, 0, y1, r, bd.c, D.m(bd.mat), Lf | Rt | Tp);
  const c = col(o.c || '#e8e6e0'); box(D.trim, W, x0, x1, 0, y1, -r - 0.01, -r, c, 0, F);
  for (let y = 0.3; y < y1 - 0.1; y += 0.3) box(D.fine, W, x0 + 0.03, x1 - 0.03, y, y + 0.02, -r, -r + 0.012, mul(c, 0.7), 0, F);
}

// a carriage entrance through the building: side walls and ceiling running back into shadow, iron gates across it
function passAt(D, W, o, bands) {
  const x0 = o.x, x1 = o.x + o.w, y1 = o.h, r = o.deep || 6; const bd = bandAt(bands, 1), mat = o.mat || bd.mat, c = o.c ? col(o.c) : bd.c;
  recess(D.trim, W, x0, x1, 0, y1, r, col(o.side || '#4a3028'), 0, Lf | Rt); recess(D.trim, W, x0, x1, 0, y1, r, col(o.soffit || '#d8d6cf'), 0, Tp); box(D.trim, W, x0, x1, 0, y1, -r - 0.01, -r, [0.02, 0.02, 0.024], 0, F);
  if (o.gate) { const gc = col(o.gate === true ? '#141414' : o.gate), gy = o.gateH || 2.3, gd = -(o.gateD || 0.6), f = D.fine;
    for (const y of [0.12, gy - 0.12]) box(f, W, x0, x1, y - 0.025, y + 0.025, gd - 0.02, gd + 0.02, gc, 0, F | Tp);
    for (let x = x0 + 0.06; x < x1; x += 0.13) box(f, W, x - 0.011, x + 0.011, 0.05, gy + (Math.round((x - x0) / 0.13) % 4 ? 0 : 0.1), gd - 0.01, gd + 0.01, gc, 0, F);
    for (const x of [x0 + 0.04, (x0 + x1) / 2, x1 - 0.04]) box(f, W, x - 0.04, x + 0.04, 0, gy + 0.18, gd - 0.03, gd + 0.03, gc, 0, F | Lf | Rt); }
}

// ---------- shopfronts: pilasters, fascia and cornice standing proud, the glazing set back over a stall riser, doors in a recess ----------
function shopAt(D, W, o, bands, seed, lit) {
  const x0 = o.x, x1 = o.x + o.w, y1 = o.h, c = col(o.c || '#22382c'), dk = mul(c, 0.8), tr = D.trim, fine = D.fine;
  const fh = o.fh ?? Math.min(0.62, y1 * 0.2), pil = o.pil ?? 0.24, stall = o.stall ?? (o.pub ? 0.95 : 0.5), gy1 = y1 - fh, set = 0.14;
  // one sort of interior for the whole shopfront, so its panes agree: stock shelves, clothes rails, a cafe counter or an office with cards in the window
  const shopKind = 1 + (o.sty ?? [0, 0, 1, 1, 2, 3, 2, 0][Math.floor((Math.abs(Math.sin(seed * 12.9898 + (o.w || 0) * 3.17) * 43758.5453) % 1) * 8)]) * 0.1;
  // fascia with a cornice over it and a small moulding under
  box(tr, W, x0, x1, gy1, y1, -0.02, 0.1, c, 0, ALL); box(tr, W, x0 - 0.04, x1 + 0.04, y1 - 0.07, y1 + 0.03, -0.02, 0.2, mul(c, 1.08), 0, ALL); box(fine, W, x0, x1, gy1 - 0.04, gy1, -0.02, 0.13, dk, 0, F | Bt | Lf | Rt);
  if (o.text) { const p = P(W, (x0 + x1) / 2, gy1 + (fh - 0.07) / 2, 0.108); D.signs.push({ x: p[0], z: p[2], y: p[1], w: Math.min(o.w - 2 * pil - 0.2, 8), h: (fh - 0.07) * 0.78, dx: -W.tx, dz: -W.tz, nx: W.nx, nz: W.nz, text: o.text, style: o.style || 'serif', bg: c, fg: o.fg || ((c[0] + c[1] + c[2]) < 0.9 ? '#e9d28a' : '#1c1a17') }); }
  // pilasters with a base block and a console under the fascia
  for (const px of [x0, x1 - pil]) { box(tr, W, px, px + pil, 0, gy1, -set, 0.07, c, 0, F | Lf | Rt); box(fine, W, px - 0.02, px + pil + 0.02, 0, 0.3, -0.02, 0.1, dk, 0, F | Lf | Rt | Tp); box(fine, W, px - 0.02, px + pil + 0.02, gy1 - 0.3, gy1, -0.02, 0.12, mul(c, 1.06), 0, F | Lf | Rt | Bt); }
  const a = x0 + pil, b = x1 - pil; const doors = (o.doors || []).map(d => ({ x0: x0 + d.x, x1: x0 + d.x + d.w, deep: d.deep ?? (o.enter ? set : 0.55) })).sort((p, q) => p.x0 - q.x0);   // enter: a shop you can walk into (game/rooms.js): clear glass, and a doorway left open
  // inner faces of the opening
  const bd = bandAt(bands, 1); recess(D.wall(bd.mat), W, a, b, 0, gy1, set, dk, D.m(bd.mat), Tp);
  let x = a; const lightsOf = (p, q) => {
    if (q - p < 0.25) { if (q - p > 0.01) box(tr, W, p, q, 0, gy1, -set - 0.03, -set, c, 0, F); return; } const n = Math.max(1, Math.round((q - p) / (o.pub ? 1.3 : 1.9))), mw = 0.05;
    box(tr, W, p, q, 0, stall, -set, -0.03, c, 0, F | Tp | Lf | Rt); box(fine, W, p + 0.08, q - 0.08, 0.09, stall - 0.1, -set, -0.022, dk, 0, F);
    if (!o.enter) glass(D, W, p, q, stall, gy1, -set, o.pub ? 0 : shopKind, seed + p, lit);
    ring(fine, W, p, q, stall, gy1, mw, -set, -set + 0.04, c);
    for (let k = 1; k < n; k++) { const mx = p + (q - p) * k / n; box(fine, W, mx - mw / 2, mx + mw / 2, stall + mw, gy1 - mw, -set, -set + 0.04, c, 0, F | Lf | Rt); }
    if (!o.pub && gy1 - stall > 1.9) { const ty = gy1 - 0.42; box(fine, W, p + mw, q - mw, ty - 0.022, ty + 0.022, -set, -set + 0.04, c, 0, F | Tp | Bt); }
  };
  for (const d of doors) {
    lightsOf(x, d.x0);
    // door recess: splayed sides are left square; the door leaf is glazed over a kick panel
    recess(tr, W, d.x0, d.x1, 0, gy1, d.deep, dk, 0, Lf | Rt | Tp, -set);
    const fw = 0.07, e0 = -d.deep, e1 = -d.deep + 0.04; ring(fine, W, d.x0, d.x1, 0, gy1, fw, e0, e1, c, false);
    const top = Math.min(gy1 - fw, 2.12); if (gy1 - fw - top > 0.2) { box(fine, W, d.x0 + fw, d.x1 - fw, top, top + 0.05, e0, e1, c, 0, F | Tp | Bt); glass(D, W, d.x0 + fw, d.x1 - fw, top + 0.05, gy1 - fw, e0, 2, seed + d.x0, lit); }
    if (!o.enter) { box(fine, W, d.x0 + fw, d.x1 - fw, 0.02, top, e0 - 0.01, e0 + 0.012, c, 0, F); glass(D, W, d.x0 + fw + 0.1, d.x1 - fw - 0.1, 0.75, top - 0.12, e0 + 0.016, o.pub ? 2 : shopKind, seed + d.x0 + 3, lit);
      box(fine, W, d.x1 - fw - 0.09, d.x1 - fw - 0.05, 0.95, 1.25, e0, e0 + 0.06, BRASS, 0, F | Lf | Rt | Tp | Bt); }
    box(fine, W, d.x0, d.x1, 0, 0.04, -d.deep, -0.02, STONE, 0, F | Tp);
    x = d.x1;
  }
  lightsOf(x, b);
}

// ---------- one whole wall ----------
export function buildWall(D, W, wd, seed, rr) {
  const H = wd.H, holes = [];
  for (const o of wd.open || []) {
    if (o.x < 0.05) o.x = 0.05; if (o.x + o.w > W.L - 0.05) o.w = W.L - 0.05 - o.x; if (o.w < 0.3) { o.skip = true; continue; }
    if (o.k === 'win') { if (o.y + o.h > H - 0.12) o.h = H - 0.12 - o.y; if (o.h < 0.3) { o.skip = true; continue; } holes.push({ x0: o.x, x1: o.x + o.w, y0: o.y, y1: o.y + o.h }); }
    else if (o.k === 'shop') { o.h = Math.min(o.h, H - 0.1); const pil = o.pil ?? 0.24, fh = o.fh ?? Math.min(0.62, o.h * 0.2); holes.push({ x0: o.x + pil, x1: o.x + o.w - pil, y0: 0, y1: o.h - fh }); }
    else { o.h = Math.min(o.h, H - 0.1); holes.push({ x0: o.x, x1: o.x + o.w, y0: 0, y1: o.h }); }
  }
  wallSkin(D, W, H, wd.bands, holes);
  let k = 0;
  for (const o of wd.open || []) { if (o.skip) continue; const s = seed + (k++) * 7.31, lit = rr() < (o.k === 'shop' ? 0.8 : 0.45) ? 1 : 0;
    if (o.k === 'win') windowAt(D, W, o, wd.bands, s, lit); else if (o.k === 'door') doorAt(D, W, o, wd.bands, s, lit); else if (o.k === 'shop') shopAt(D, W, o, wd.bands, s, lit); else if (o.k === 'gdoor') garageDoor(D, W, o, wd.bands); else if (o.k === 'pass') passAt(D, W, o, wd.bands); }
  for (const s of wd.strings || []) box(D.fine, W, 0, W.L, s.y, s.y + (s.h || 0.12), 0, s.d || 0.035, col(s.c || '#d8d4c8'), 0, F | Tp | Bt);
  if (wd.plinth) box(D.fine, W, 0, W.L, 0, wd.plinth.h, 0, 0.02, col(wd.plinth.c), 0, F | Tp);
  for (const g of wd.signs || []) { const p = P(W, g.x, g.y, g.d ?? 0.02); D.signs.push({ x: p[0], z: p[2], y: p[1], w: g.w, h: g.h, dx: -W.tx, dz: -W.tz, nx: W.nx, nz: W.nz, text: g.text, style: g.style || 'bold', bg: col(g.bg || '#eeeeea'), bgHex: g.bg, fg: g.fg || '#1c1a17' }); }
  if (wd.pipe != null) { const pc = col(wd.pipeC || '#1c1c1c'); box(D.fine, W, wd.pipe - 0.04, wd.pipe + 0.04, 0, H, 0.02, 0.1, pc, 0, F | Lf | Rt); }
  if (wd.quoins) { const qc = col(wd.quoins); for (let y = 0, q = 0; y < H - 0.2; y += 0.34, q++) { const w = q & 1 ? 0.24 : 0.4; box(D.fine, W, 0, w, y + 0.02, y + 0.32, 0, 0.025, qc, 0, F | Rt | Tp | Bt); box(D.fine, W, W.L - w, W.L, y + 0.02, y + 0.32, 0, 0.025, qc, 0, F | Lf | Tp | Bt); } }
}

// ---------- roofs for these buildings ----------
// free-standing box in world space: centre (px,pz), half-sizes a along (ux,uz) and c along (vx,vz)
function obox(D, mat, px, pz, ux, uz, vx, vz, a, c, y0, y1, col, cap) {
  const C = [[px - ux * a - vx * c, pz - uz * a - vz * c], [px + ux * a - vx * c, pz + uz * a - vz * c], [px + ux * a + vx * c, pz + uz * a + vz * c], [px - ux * a + vx * c, pz - uz * a + vz * c]];
  let area = 0; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; area += C[i][0] * C[j][1] - C[j][0] * C[i][1]; }
  const buf = mat ? D.wall(mat) : D.trim, m = mat ? D.m(mat) : 0;
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; const W = area > 0 ? wallFrame(C[i][0], C[i][1], C[j][0], C[j][1]) : wallFrame(C[j][0], C[j][1], C[i][0], C[i][1]); face(buf, W, [0, y0, 0], [W.L, y0, 0], [W.L, y1, 0], [0, y1, 0], col, m); }
  if (cap) { const t = D.trim; const q = area > 0 ? [C[0], C[3], C[2], C[1]] : C; t.flatQuad([q[0][0], y1, q[0][1]], [q[1][0], y1, q[1][1]], [q[2][0], y1, q[2][1]], [q[3][0], y1, q[3][1]], null, cap); }
}
export function chimney3d(D, px, pz, ux, uz, vx, vz, y0, y1, o = {}) {
  const a = (o.w || 0.9) / 2, c = (o.d || 0.48) / 2, mat = o.mat || 'renderWall', col = o.c || [0.8, 0.78, 0.72];
  obox(D, mat, px, pz, ux, uz, vx, vz, a, c, y0, y1, col, null);
  obox(D, null, px, pz, ux, uz, vx, vz, a + 0.05, c + 0.05, y1, y1 + 0.09, STONE, mul(STONE, 0.9));
  const n = o.pots ?? 2; for (let k = 0; k < n; k++) { const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * (a * 1.2); obox(D, null, px + ux * t, pz + uz * t, ux, uz, vx, vz, 0.1, 0.1, y1 + 0.09, y1 + 0.42, POT, mul(DARK, 1)); }
  // lead flashing where the stack meets the slates
  obox(D, null, px, pz, ux, uz, vx, vz, a + 0.02, c + 0.02, y0, y0 + 0.55, LEAD, null);
}
// Double-pitched roof on an oriented box: ridge along u (half-length hw), eaves at +-hd along v. Closes the gables in the wall material and adds
// bargeboards, fascia, soffit and gutters.
export function gable3d(D, R, cx, cz, ux, uz, vx, vz, hw, hd, h, rise, m, col, o = {}) {
  const pitch = rise / hd, ov = o.ov ?? 0.3, og = o.og ?? 0.16; const fc = o.fascia || [0.9, 0.9, 0.88], gc = o.gutter || DARK, tr = D.trim;
  const ey = h - ov * pitch;
  // soffit under the whole roof at wall-head height: a wall that runs a little askew to the roof's box would otherwise leave a slot of sky under the gable
  { const i0 = R.n, y = h - 0.015, S = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + ux * hw * a + vx * hd * b, cz + uz * hw * a + vz * hd * b]); for (const q of S) { R.v(q[0], y, q[1], 0, -1, 0, q[0] / m, q[1] / m); R.c(col[0] * 0.7, col[1] * 0.7, col[2] * 0.7); }
    const ax = S[1][0] - S[0][0], az = S[1][1] - S[0][1], bx = S[3][0] - S[0][0], bz = S[3][1] - S[0][1]; if (az * bx - ax * bz > 0) R.quad(i0 + 3, i0 + 2, i0 + 1, i0); else R.quad(i0, i0 + 1, i0 + 2, i0 + 3); }
  for (const s of [1, -1]) {
    const ex = cx + vx * s * (hd + ov), ez = cz + vz * s * (hd + ov); const L2 = hw + og; const slope = Math.hypot(hd + ov, rise + ov * pitch);
    let nX = vx * s * pitch, nY = 1, nZ = vz * s * pitch; const nl = Math.hypot(nX, nY, nZ); nX /= nl; nY /= nl; nZ /= nl; const i0 = R.n;
    const Q = [[ex - ux * L2 * s, ey, ez - uz * L2 * s], [ex + ux * L2 * s, ey, ez + uz * L2 * s], [cx + ux * L2 * s, h + rise, cz + uz * L2 * s], [cx - ux * L2 * s, h + rise, cz - uz * L2 * s]];
    const uvs = [0, 0, 2 * L2 / m, 0, 2 * L2 / m, slope / m, 0, slope / m];
    for (let k = 0; k < 4; k++) { R.v(Q[k][0], Q[k][1], Q[k][2], nX, nY, nZ, uvs[k * 2], uvs[k * 2 + 1]); R.c(col[0], col[1], col[2]); }
    const ax = Q[1][0] - Q[0][0], az = Q[1][2] - Q[0][2], bx = Q[3][0] - Q[0][0], bz = Q[3][2] - Q[0][2]; if (az * bx - ax * bz > 0) R.quad(i0, i0 + 1, i0 + 2, i0 + 3); else R.quad(i0 + 3, i0 + 2, i0 + 1, i0);
    // eaves: fascia board, soffit back to the wall, gutter. Built as a wall frame along the eave, looking outwards.
    const e0x = cx + vx * s * hd - ux * L2, e0z = cz + vz * s * hd - uz * L2, e1x = cx + vx * s * hd + ux * L2, e1z = cz + vz * s * hd + uz * L2;
    let W = wallFrame(e0x, e0z, e1x, e1z); if (W.nx * vx * s + W.nz * vz * s < 0) W = wallFrame(e1x, e1z, e0x, e0z);
    box(tr, W, 0, W.L, ey - 0.2, ey - 0.01, 0, ov, fc, 0, F | Bt | Lf | Rt); box(tr, W, 0, W.L, ey - 0.12, ey - 0.02, ov, ov + 0.11, gc, 0, F | Bt | Lf | Rt | Tp);
  }
  // gables: wall triangle, then the bargeboard under the roof edge
  const gm = o.gmat || 'renderWall', gcol = o.gc || [0.85, 0.83, 0.78], G = D.wall(gm), mm = D.m(gm);
  for (const s of [1, -1]) {
    const gx = cx + ux * hw * s, gz = cz + uz * hw * s; let W = wallFrame(gx - vx * hd, gz - vz * hd, gx + vx * hd, gz + vz * hd); if (W.nx * ux * s + W.nz * uz * s < 0) W = wallFrame(gx + vx * hd, gz + vz * hd, gx - vx * hd, gz - vz * hd);
    if (!o.noGable) { const i0 = G.n; const a = P(W, 0, h, 0), b = P(W, W.L, h, 0), t = P(W, hd, h + rise, 0); G.v(a[0], a[1], a[2], W.nx, 0, W.nz, 0, h / mm); G.v(b[0], b[1], b[2], W.nx, 0, W.nz, W.L / mm, h / mm); G.v(t[0], t[1], t[2], W.nx, 0, W.nz, hd / mm, (h + rise) / mm); const gq = s > 0 && o.gcR ? o.gcR : gcol; for (let k = 0; k < 3; k++) G.c(gq[0], gq[1], gq[2]); G.tri(i0, i0 + 1, i0 + 2); }
    // bargeboards: two sloping strips just proud of the gable
    for (const q of [0, 1]) { const xa = q ? W.L + ov : -ov, xb = hd, ya = ey, yb = h + rise; const bh = 0.17;
      const pts = q ? [[xb, yb - bh, og], [xa, ya - bh, og], [xa, ya, og], [xb, yb, og]] : [[xa, ya - bh, og], [xb, yb - bh, og], [xb, yb, og], [xa, ya, og]];
      tr.flatQuad(P(W, ...pts[0]), P(W, ...pts[1]), P(W, ...pts[2]), P(W, ...pts[3]), null, fc); }
  }
  // ridge tiles: a shallow cap over the two slopes
  if (!o.noRidge) { const W = wallFrame(cx - ux * (hw + og), cz - uz * (hw + og), cx + ux * (hw + og), cz + uz * (hw + og)); const y = h + rise, rc = [col[0] * 0.3 + 0.07, col[1] * 0.3 + 0.07, col[2] * 0.3 + 0.08];
    tr.flatQuad(P(W, 0, y - 0.07, 0.15), P(W, W.L, y - 0.07, 0.15), P(W, W.L, y + 0.04, 0), P(W, 0, y + 0.04, 0), null, rc);
    tr.flatQuad(P(W, W.L, y - 0.07, -0.15), P(W, 0, y - 0.07, -0.15), P(W, 0, y + 0.04, 0), P(W, W.L, y + 0.04, 0), null, rc); }
}

// Hipped roof on an oriented box: ridge along u, eaves all round. o.ends = [hip at the -u end, hip at the +u end]; an end that is not hipped
// is left open, for a roof that runs into another one. Slates, fascia, gutters, ridge and hip tiles.
export function hip3d(D, R, cx, cz, ux, uz, vx, vz, hw, hd, h, rise, m, col, o = {}) {
  const pitch = rise / hd, ov = o.ov ?? 0.3, fc = o.fascia || [0.9, 0.9, 0.88], gc = o.gutter || DARK, tr = D.trim, ends = o.ends || [1, 1], ey = h - ov * pitch, yr = h + rise, HD = hd + ov;
  const X = (u, y, v) => [cx + ux * u + vx * v, y, cz + uz * u + vz * v];
  const eu = [-(hw + (ends[0] ? ov : 0)), hw + (ends[1] ? ov : 0)], rl = Math.max(hw - hd, 0), ru = [ends[0] ? -rl : -hw, ends[1] ? rl : hw];
  const poly = (pts, uv) => {
    const a = pts[0], b = pts[1], c = pts[2]; let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1, f = ny < 0, g = f ? -1 / l : 1 / l, i0 = R.n;
    pts.forEach((q, k) => { R.v(q[0], q[1], q[2], nx * g, ny * g, nz * g, uv[k][0] / m, uv[k][1] / m); R.c(col[0], col[1], col[2]); });
    const I = pts.map((_, k) => i0 + k); if (f) I.reverse(); R.tri(I[0], I[1], I[2]); if (I.length > 3) R.tri(I[0], I[2], I[3]);
  };
  const sl = Math.hypot(HD, yr - ey);
  const eave = (a, b, ox, oz) => { let W = wallFrame(a[0], a[2], b[0], b[2]); if (W.nx * ox + W.nz * oz < 0) W = wallFrame(b[0], b[2], a[0], a[2]);
    box(tr, W, 0, W.L, ey - 0.2, ey - 0.01, 0, ov, fc, 0, F | Bt | Lf | Rt); box(tr, W, 0, W.L, ey - 0.12, ey - 0.02, ov, ov + 0.11, gc, 0, F | Bt | Lf | Rt | Tp); };
  const rc = [col[0] * 0.3 + 0.07, col[1] * 0.3 + 0.07, col[2] * 0.3 + 0.08];
  const cap = (A, B) => { const dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1, px = dz / l * 0.13, pz = -dx / l * 0.13, up = 0.06;
    const q = [[A[0] - px, A[1] + up, A[2] - pz], [A[0] + px, A[1] + up, A[2] + pz], [B[0] + px, B[1] + up, B[2] + pz], [B[0] - px, B[1] + up, B[2] - pz]];
    const ny = (q[1][2] - q[0][2]) * (q[3][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[3][2] - q[0][2]); if (ny > 0) tr.flatQuad(q[0], q[1], q[2], q[3], null, rc); else tr.flatQuad(q[3], q[2], q[1], q[0], null, rc); };
  for (const t of [1, -1]) {
    poly([X(eu[0], ey, t * HD), X(eu[1], ey, t * HD), X(ru[1], yr, 0), X(ru[0], yr, 0)], [[eu[0], 0], [eu[1], 0], [ru[1], sl], [ru[0], sl]]);
    eave(X(eu[0], 0, t * hd), X(eu[1], 0, t * hd), vx * t, vz * t);
  }
  for (const e of [0, 1]) { if (!ends[e]) continue; const s = e ? 1 : -1;
    poly([X(eu[e], ey, -HD), X(eu[e], ey, HD), X(ru[e], yr, 0)], [[-HD, 0], [HD, 0], [0, Math.hypot(eu[e] - ru[e], yr - ey)]]);
    eave(X(s * hw, 0, -HD), X(s * hw, 0, HD), ux * s, uz * s);
    for (const t of [1, -1]) cap(X(ru[e], yr, 0), X(eu[e], ey, t * HD)); }
  if (ru[1] - ru[0] > 0.05) cap(X(ru[0], yr, 0), X(ru[1], yr, 0));
}

// ---------- measured buildings: a row of blocks along one footprint wall, each with its own front, height and roof ----------
const WHITE3 = [1, 1, 1];
function bandsOf(k, H) {
  const um = k.mat || 'renderWall', gm = k.matG || um, uc = k.c ? col(k.c) : um === 'brickWall' ? [0.97, 0.93, 0.9] : um === 'stone' ? WHITE3 : [0.9, 0.89, 0.85], gc = k.cg ? col(k.cg) : gm === um ? uc : gm === 'brickWall' ? [0.97, 0.93, 0.9] : [0.9, 0.89, 0.85];
  const gH = k.gH || 0; return gH && (gm !== um || k.cg) ? [{ y0: 0, y1: gH, mat: gm, c: gc }, { y0: gH, y1: H + 9, mat: um, c: uc }] : [{ y0: 0, y1: H + 9, mat: um, c: uc }];
}
const cloneOpen = (list, dx = 0) => (list || []).map(o => ({ ...o, x: o.x - dx, doors: o.doors && o.doors.map(d => ({ ...d })) }));
function dormer(D, Wf, o, H, pitch, k, seed, rr) {
  const sb = o.back ?? 0.35, yb = H + sb * pitch, h = o.h || 1.45, yt = yb + h, w = o.w || 1.3, x = o.x, c = col(o.c || '#3b3e44'), N = [Wf.nx, Wf.nz], T = [Wf.tx, Wf.tz];
  const lx = Wf.jx + T[0] * x - N[0] * sb, lz = Wf.jz + T[1] * x - N[1] * sb; const W = wallFrame(lx, lz, lx + T[0] * w, lz + T[1] * w);
  D.walls.__d = D.walls.__d || new GeoBuf({ color: 3 });
  buildWall(D, W, { H: yt, bands: [{ y0: yb, y1: yt + 1, mat: '__d', c }], open: [{ k: 'win', x: 0.14, y: yb + 0.18, w: w - 0.28, h: h - 0.3, s: o.s || 's11', fc: o.fc || '#f3f3ef', sill: '#e9e7e0', r: 0.06 }] }, seed, rr);
  const len = h / pitch, tr = D.trim;
  for (const sx of [0, 1]) { const a = sx ? W.L : 0; const p0 = P(W, a, yb, 0), p1 = P(W, a, yt, 0), p2 = P(W, a, yt, -len); if (sx) tr.flatQuad(p0, p2, p1, p1, null, mul(c, 0.85)); else tr.flatQuad(p0, p1, p2, p2, null, mul(c, 0.85)); }
  const rd = o.rise ?? w * 0.42, lr = (h + rd) / pitch + 0.2, cx = (lx + T[0] * w / 2) - N[0] * (lr / 2 - 0.2), cz = (lz + T[1] * w / 2) - N[1] * (lr / 2 - 0.2);
  gable3d(D, D.roof(k.roofMat || 'slate'), cx, cz, N[0], N[1], T[0], T[1], lr / 2, w / 2, yt, rd, D.m(k.roofMat || 'slate'), WHITE3, { ov: 0.12, og: 0.1, gmat: '__d', gc: c, fascia: col(o.fc || '#f3f3ef'), gutter: col(o.fc || '#f3f3ef'), noRidge: 1 });
}
export function buildBlocks(D, frameOf, BD, seed, rr) {
  let q = 0;
  for (const k of BD.blocks) {
    const W0 = frameOf(k.wall ?? BD.wall); if (!W0) continue; const set = k.set || 0, x0 = k.x0 ?? 0, x1 = k.x1 ?? W0.L, w = x1 - x0, dp = k.depth || 8, H = k.H;
    const lx = W0.jx + W0.tx * x0 + W0.nx * set, lz = W0.jz + W0.tz * x0 + W0.nz * set, rx = lx + W0.tx * w, rz = lz + W0.tz * w, N = [W0.nx, W0.nz], T = [W0.tx, W0.tz];
    const Wf = wallFrame(lx, lz, rx, rz, x0); const bands = k.bands || bandsOf(k, H); const sd = seed + (q++) * 3.7;
    if (k.room) registerRoom({ key: Math.round(lx * 10) + ',' + Math.round(lz * 10), room: k.room, x: lx, z: lz, tx: T[0], tz: T[1], w, dp, H, gH: k.gH || 0, open: cloneOpen(k.open, x0), backOpen: cloneOpen(k.backOpen) });
    if (k.front !== false) buildWall(D, Wf, { H, bands, open: cloneOpen(k.open, x0), strings: k.strings, plinth: k.plinth, quoins: k.quoins, pipe: k.pipe == null ? k.pipe : k.pipe - x0, pipeC: k.pipeC, signs: (k.signs || []).map(g => ({ ...g, x: g.x - x0 })) }, sd, rr);
    const sb = k.side ? bandsOf(k.side, H) : [{ ...bands[bands.length - 1], y0: 0 }];
    const blx = lx - N[0] * dp, blz = lz - N[1] * dp, brx = rx - N[0] * dp, brz = rz - N[1] * dp;
    if (k.left !== false) buildWall(D, wallFrame(blx, blz, lx, lz, x0 - dp), { H, bands: sb, open: cloneOpen(k.leftOpen) }, sd + 1, rr);
    if (k.right !== false) buildWall(D, wallFrame(rx, rz, brx, brz, x1), { H, bands: sb, open: cloneOpen(k.rightOpen) }, sd + 2, rr);
    if (k.back !== false) { const Wb = wallFrame(brx, brz, blx, blz, x1 + dp), bo = cloneOpen(k.backOpen); buildWall(D, Wb, { H, bands: sb, open: bo, pipe: k.backPipe, pipeC: k.backPipeC }, sd + 3, rr);
      if (k.fit) { const hs = sd * 12.9898 + x0 * 3.17; wallFittings(D, Wb, 'rear', 'house', w, H, H > 3.6 ? 2 : 1, Math.min(H, 2.7), bo, q => Math.abs(Math.sin(hs + q * 78.233) * 43758.5453) % 1); } }
    const rf = k.roof || { t: 'par' }, rm = rf.mat || 'slate', cx = (lx + rx) / 2 - N[0] * dp / 2, cz = (lz + rz) / 2 - N[1] * dp / 2, top = bands[bands.length - 1];
    const ro = { gmat: rf.gmat || (k.side && k.side.mat) || top.mat, gc: rf.gc ? col(rf.gc) : k.side ? sb[sb.length - 1].c : top.c, fascia: col(rf.fascia || '#f1f0ec'), gutter: col(rf.gutter || '#1c1c1c'), ov: rf.ov, og: rf.og, gcR: rf.gcR ? col(rf.gcR) : null };
    let pitch = 0.6;
    if (k.collide !== false) D.boxes.push([cx, cz, w / 2, dp / 2, Math.atan2(T[1], T[0]), H + 2]);
    const rcol = rf.c ? col(rf.c) : WHITE3;
    if (rf.t === 'none') { /* walls only: a neighbouring block carries the roof */ }
    else if (rf.t === 'hip') {   // perp: ridge runs front to back, and ext carries the roof further back into the roof behind it
      const ext = rf.ext || 0, Hh = H + (rf.lift || 0), ho = { ...ro, ends: rf.ends };
      if (rf.perp) { const rise = rf.rise ?? w / 2 * 0.75; hip3d(D, D.roof(rm), cx - N[0] * ext / 2, cz - N[1] * ext / 2, N[0], N[1], T[0], T[1], (dp + ext) / 2, w / 2, Hh, rise, D.m(rm), rcol, ho); }
      else { const rise = rf.rise ?? dp / 2 * 0.75; hip3d(D, D.roof(rm), cx, cz, T[0], T[1], N[0], N[1], w / 2, dp / 2, Hh, rise, D.m(rm), rcol, ho);
        for (const c of k.chim || []) { const cd = c.dd || 0, cxx = lx + T[0] * (c.x - x0) - N[0] * (dp / 2 + cd), czz = lz + T[1] * (c.x - x0) - N[1] * (dp / 2 + cd), top = Hh + rise - Math.abs(cd) * rise / (dp / 2); chimney3d(D, cxx, czz, T[0], T[1], N[0], N[1], top - 0.6, Hh + rise + (c.h || 1.0), { w: c.w, d: c.d, mat: c.mat || 'renderWall', c: c.c ? col(c.c) : [0.62, 0.6, 0.55], pots: c.pots }); } }
    }
    else if (rf.t === 'flat') { const R = D.roof('flatRoof'), m = D.m('flatRoof'), y = H - (rf.parapet ?? 0.25); R.flatQuad([lx, y, lz], [rx, y, rz], [brx, y, brz], [blx, y, blz], [lx / m, lz / m, rx / m, rz / m, brx / m, brz / m, blx / m, blz / m], WHITE3); if (rf.coping !== false) for (const Wc of [Wf]) box(D.fine, Wc, 0, Wc.L, H, H + 0.07, -0.3, 0.05, col(rf.coping || '#c9c6bd'), 0, ALL); }
    else if (rf.t === 'perp') { const rise = rf.rise ?? w / 2 * 0.75; gable3d(D, D.roof(rm), cx, cz, N[0], N[1], T[0], T[1], dp / 2, w / 2, H, rise, D.m(rm), rcol, ro); }
    else { const rise = rf.rise ?? Math.min(dp / 2 * 0.7, 3.6); pitch = rise / (dp / 2); gable3d(D, D.roof(rm), cx, cz, T[0], T[1], N[0], N[1], w / 2, dp / 2, H, rise, D.m(rm), rcol, { ...ro, noGable: rf.noGable });
      for (const c of k.chim || []) { const cxx = lx + T[0] * (c.x - x0) - N[0] * dp / 2, czz = lz + T[1] * (c.x - x0) - N[1] * dp / 2; chimney3d(D, cxx, czz, T[0], T[1], N[0], N[1], H + rise - 0.6, H + rise + (c.h || 1.0), { w: c.w, d: c.d, mat: c.mat || 'renderWall', c: c.c ? col(c.c) : c.mat === 'brickWall' ? [0.95, 0.9, 0.86] : [0.62, 0.6, 0.55], pots: c.pots }); }
      for (const d of k.dormers || []) dormer(D, Wf, { ...d, x: d.x - x0 }, H, pitch, { roofMat: rm }, sd + d.x, rr); }
  }
}

// ---------- free-standing things: boundary walls, railings, canopies, plain boxes, lettering ----------
function obox2(D, mat, px, pz, ang, a, c, y0, y1, colr, top = true, bottom = false) {
  const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux; const C = [[px - ux * a - vx * c, pz - uz * a - vz * c], [px + ux * a - vx * c, pz + uz * a - vz * c], [px + ux * a + vx * c, pz + uz * a + vz * c], [px - ux * a + vx * c, pz - uz * a + vz * c]];
  const buf = mat ? D.wall(mat) : D.trim, m = mat ? D.m(mat) : 0;
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; let W = wallFrame(C[i][0], C[i][1], C[j][0], C[j][1]); if ((C[i][0] + C[j][0] - 2 * px) * W.nx + (C[i][1] + C[j][1] - 2 * pz) * W.nz < 0) W = wallFrame(C[j][0], C[j][1], C[i][0], C[i][1]); face(buf, W, [0, y0, 0], [W.L, y0, 0], [W.L, y1, 0], [0, y1, 0], colr, m); }
  const cap = (y, up) => { const t = D.trim; const Q = [[C[0][0], y, C[0][1]], [C[1][0], y, C[1][1]], [C[2][0], y, C[2][1]], [C[3][0], y, C[3][1]]]; const ax = Q[1][0] - Q[0][0], az = Q[1][2] - Q[0][2], bx = Q[3][0] - Q[0][0], bz = Q[3][2] - Q[0][2]; const ccw = az * bx - ax * bz > 0; if (ccw === up) t.flatQuad(Q[0], Q[1], Q[2], Q[3], null, up ? colr : mul(colr, 0.75)); else t.flatQuad(Q[3], Q[2], Q[1], Q[0], null, up ? colr : mul(colr, 0.75)); };
  if (top) cap(y1, true); if (bottom) cap(y0, false);
}
const PADS = { grass: ['green', 'grass'], concrete: ['yard', 'concrete'], paving: ['plaza', 'paving'], gravel: ['gravel', 'gravel'], asphaltOld: ['lot', 'asphaltOld'], pavement: ['walk', 'pavement'] };   // pad name -> [ground material, texture set]
export function buildExtras(D, list) {
  for (const e of list) {
    if (e.k === 'wall' || e.k === 'rail') {
      const base = e.k === 'wall' ? e.h : (e.base || 0), t = e.t || 0.34, mat = e.mat || 'stone', c = e.c && e.k === 'wall' ? col(e.c) : e.bc ? col(e.bc) : WHITE3, m = D.m(mat), rc = col(e.c || '#1f6f73');
      for (let i = 0; i < e.pts.length - 1; i++) { const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1];
        for (const W of [wallFrame(ax, az, bx, bz), wallFrame(bx, bz, ax, az)]) {
          // a tall thin painted wall is a site hoarding: sheets 2.44 m wide, each a shade different from its neighbour, with the joint showing between them
          if (base >= 1.8 && e.plain && t <= 0.16) { for (let x = 0, k = 0; x < W.L - 0.05; x += 2.44, k++) { const x1 = Math.min(W.L, x + 2.44), sh = 0.84 + 0.3 * (Math.abs(Math.sin((ax + bz) * 3.7 + k * 12.9898) * 43758.5453) % 1);
              box(D.trim, W, x, x1, 0, base, 0, t / 2, mul(c, sh), 0, F | Tp | (x === 0 ? Lf : 0) | (x1 >= W.L ? Rt : 0)); if (x > 0) box(D.trim, W, x - 0.035, x + 0.035, 0, base + 0.04, t / 2, t / 2 + 0.03, mul(c, 0.5), 0, F | Tp); }   /* a post at every joint, standing a little proud */
            for (const y of [0.45, base - 0.3]) box(D.trim, W, 0, W.L, y - 0.03, y + 0.03, t / 2, t / 2 + 0.02, mul(c, 0.68), 0, F | Tp);
        box(D.trim, W, 0, W.L, 0, 0.2, t / 2, t / 2 + 0.025, [0.2, 0.2, 0.2], 0, F | Tp); }   /* two rails and a dark kickboard */
          else if (base > 0) { box(e.plain ? D.trim : D.wall(mat), W, 0, W.L, 0, base, 0, t / 2, c, e.plain ? 0 : m, e.cope === false ? F | Lf | Rt | Tp : F | Lf | Rt); if (e.cope !== false) box(D.trim, W, -0.02, W.L + 0.02, base, base + 0.06, 0, t / 2 + 0.03, col(e.cope || '#9a978e'), 0, F | Tp | Lf | Rt); }
          if (e.k === 'rail') { const h = e.h || 1.1, y0 = base + 0.06, f = D.fine; for (const y of [y0 + 0.1, y0 + h - 0.12]) box(f, W, 0, W.L, y - 0.02, y + 0.02, -0.015, 0.015, rc, 0, F | Tp);
            for (let x = 0.07; x < W.L; x += 0.125) box(f, W, x - 0.011, x + 0.011, y0, y0 + h, -0.01, 0.01, rc, 0, F);
            const np = Math.max(1, Math.round(W.L / 2.2)); for (let q = 0; q <= np; q++) { const x = W.L * q / np; box(f, W, x - 0.035, x + 0.035, y0, y0 + h + 0.16, -0.035, 0.035, rc, 0, F | Lf | Rt | Tp); } } }
        D.segs.push(ax, az, bx, bz, base + (e.k === 'rail' ? (e.h || 1.1) : 0) + 0.3); }
      for (const p of e.piers || []) { const pw = e.pw || 0.3; obox2(D, mat, p[0], p[1], p[2] || 0, pw, pw, 0, p[3] || base + 0.6, c, false); obox2(D, null, p[0], p[1], p[2] || 0, pw + 0.04, pw + 0.04, p[3] || base + 0.6, (p[3] || base + 0.6) + 0.07, col(e.cope || '#9a978e'), true, true); }
    } else if (e.k === 'canopy') {
      const fc = col(e.c || '#1f4fa8'); obox2(D, null, e.x, e.z, e.ang, e.hw, e.hd, e.y, e.y + (e.t || 0.75), fc, true, false);
      obox2(D, null, e.x, e.z, e.ang, e.hw - 0.02, e.hd - 0.02, e.y - 0.01, e.y, col(e.under || '#e9e9e6'), false, true);
      if (e.band) obox2(D, null, e.x, e.z, e.ang, e.hw + 0.01, e.hd + 0.01, e.y + 0.08, e.y + 0.2, col(e.band), false, false);
      const ux = Math.cos(e.ang), uz = Math.sin(e.ang); for (const [u, v] of e.cols || []) { const px = e.x + ux * u - uz * v, pz = e.z + uz * u + ux * v; obox2(D, null, px, pz, e.ang, 0.17, 0.17, 0, e.y, col(e.colC || '#e8e8e4'), false); D.boxes.push([px, pz, 0.2, 0.2, e.ang, e.y]); }
    } else if (e.k === 'box') {   // fine: a small thing, drawn only near the player and casting no shadow
      obox2(e.fine === 2 ? (D._yard ||= Object.assign(Object.create(D), { trim: D.yard })) : e.fine ? (D._fine ||= Object.assign(Object.create(D), { trim: D.fine })) : D, e.mat || null, e.x, e.z, e.ang || 0, e.hw, e.hd, e.y0 || 0, e.y1, e.mat && !e.c ? WHITE3 : col(e.c || '#888'), true, (e.y0 || 0) > 0.05); if (e.collide !== false && (e.y0 || 0) < 1) D.boxes.push([e.x, e.z, e.hw, e.hd, e.ang || 0, e.y1]);
    } else if (e.k === 'post') {   // a round post: bollard, lamp column, flagpole. r = radius; top: 'dome' rounds the head off
      const t = e.fine === 2 ? D.yard : e.fine ? D.fine : D.trim, n = e.n || 10, r = e.r || 0.15, y0 = e.y0 || 0, y1 = e.y1, c = col(e.c || '#e9e9e4'), dome = e.top === 'dome' ? r * 0.55 : e.top === 'point' ? r * 2.2 : 0;
      for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1), i0 = t.n;
        t.v(e.x + c0 * r, y0, e.z + s0 * r, c0, 0, s0); t.v(e.x + c1 * r, y0, e.z + s1 * r, c1, 0, s1); t.v(e.x + c1 * r, y1, e.z + s1 * r, c1, 0, s1); t.v(e.x + c0 * r, y1, e.z + s0 * r, c0, 0, s0); for (let k = 0; k < 4; k++) t.c(c[0], c[1], c[2]); t.quad(i0, i0 + 3, i0 + 2, i0 + 1);
        const j0 = t.n, ny = dome ? 0.8 : 1, nh = dome ? 0.6 : 0; t.v(e.x + c0 * r, y1, e.z + s0 * r, c0 * nh, ny, s0 * nh); t.v(e.x + c1 * r, y1, e.z + s1 * r, c1 * nh, ny, s1 * nh); t.v(e.x, y1 + dome, e.z, 0, 1, 0); for (let k = 0; k < 3; k++) t.c(c[0], c[1], c[2]); t.tri(j0, j0 + 2, j0 + 1); }
      if (e.collide !== false && y0 < 1) D.boxes.push([e.x, e.z, r, r, 0, y1]);
    } else if (e.k === 'pad') {   // a flat patch of ground: lawn, driveway, path
      const pm = PADS[e.mat] || PADS.concrete, R = D.roof(pm[0]), m = D.m(pm[1]), y = e.y ?? 0.04; let q = e.pts, ar = 0; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; ar += q[i][0] * q[j][1] - q[j][0] * q[i][1]; } if (ar > 0) q = [q[0], q[3], q[2], q[1]];
      R.flatQuad(...q.map(p => [p[0], y, p[1]]), q.flatMap(p => [p[0] / m, p[1] / m]), e.c ? col(e.c) : WHITE3);
    } else if (e.k === 'sign') {
      const nx = Math.sin(e.face), nz = Math.cos(e.face); D.signs.push({ x: e.x, z: e.z, y: e.y, w: e.w, h: e.h, dx: -nz, dz: nx, nx, nz, text: e.text, style: e.style || 'bold', bgHex: e.bg || '#1f4fa8', bg: col(e.bg || '#1f4fa8'), fg: e.fg || '#ffffff' });
    }
  }
}

// ---------- descriptions for buildings nobody has measured ----------
const DOOR_COLS = ['#22382c', '#7a1f25', '#1d2f4f', '#1c1c1c', '#4a2f1c', '#e9e7e0', '#0f4c5c', '#5a1d32', '#2f4a3a', '#c8b560'];
// Building-wide choices, the same for a whole block of an estate (er, er2 are the block's random numbers).
export function autoStyle(kind, er, er2, rr) {
  const pvc = kind !== 'town' || rr() < 0.45; const fc = !pvc ? (rr() < 0.75 ? '#f1efe8' : '#2b2b2b') : er2 < 0.8 ? '#f4f4f1' : er2 < 0.9 ? '#4a3524' : '#3c4046';
  return { win: kind === 'town' ? (pvc ? 'c1' : rr() < 0.6 ? 's22' : 's11') : er < 0.5 ? 'c2t' : er < 0.8 ? 'c2' : 'c3t', fc, door: DOOR_COLS[Math.floor(rr() * DOOR_COLS.length)], doorS: kind === 'town' ? 'panel' : er2 < 0.5 ? 'pvc' : er2 < 0.8 ? 'glazed' : 'panel',
    sur: kind === 'town' && rr() < 0.4 ? '#e6e2d8' : null, sill: kind === 'town' ? '#b9b5aa' : null, gutter: er2 < 0.6 ? '#1c1c1c' : '#f0f0ee', mirror: rr() < 0.5, canopy: kind === 'house' && er > 0.7 };
}
// role: 'front' | 'street' | 'rear' | 'side'.  st = autoStyle(...).  Returns the list of openings.
export function autoWall(kind, role, L, H, levels, gH, uH, st, rr, shop) {
  const open = []; const win = (x, y, w, h, s) => open.push({ k: 'win', x, y, w, h, s: s || st.win, fc: st.fc, sur: st.sur, sill: st.sill || true });
  if (L < 1.6 || role === 'blind') return open;
  if (kind === 'house') {
    if (role === 'front' || role === 'rear') {
      const units = L > 10.5 ? Math.max(1, Math.round(L / 6.6)) : 1, U = L / units;
      for (let u = 0; u < units; u++) {
        const mir = ((u & 1) === 1) !== st.mirror, at = f => u * U + (mir ? 1 - f : f) * U, put = (f, w) => at(f) - w / 2;
        if (levels <= 1) {
          if (role === 'front') { if (U > 9) { open.push({ k: 'door', x: put(0.5, 1.0), w: 1.0, h: 2.1, c: st.door, fc: st.fc, s: st.doorS, canopy: st.canopy }); win(put(0.2, 1.7), 0.9, 1.7, 1.25); win(put(0.8, 1.7), 0.9, 1.7, 1.25); } else { open.push({ k: 'door', x: put(0.3, 0.95), w: 0.95, h: 2.1, c: st.door, fc: st.fc, s: st.doorS, canopy: st.canopy }); if (U > 4.2) win(put(0.7, Math.min(1.8, U * 0.34)), 0.9, Math.min(1.8, U * 0.34), 1.25); } }
          else { open.push({ k: 'door', x: put(0.25, 0.9), w: 0.9, h: 2.05, c: '#f4f4f1', fc: st.fc, s: 'glazed' }); if (U > 4) win(put(0.68, 1.3), 1.05, 1.3, 1.05); }
        } else {
          const y2 = gH + 0.95, h2 = Math.min(1.2, H - y2 - 0.35);
          if (role === 'front') {
            if (U > 4.4) { open.push({ k: 'door', x: put(0.2, 0.95), w: 0.95, h: 2.1, c: st.door, fc: st.fc, s: st.doorS, canopy: st.canopy }); const gw = Math.min(2.2, U * 0.36); win(put(0.65, gw), 0.85, gw, 1.35); win(put(0.24, 1.0), y2, 1.0, h2); win(put(0.67, Math.min(1.6, gw)), y2, Math.min(1.6, gw), h2); }
            else { open.push({ k: 'door', x: put(0.27, 0.9), w: 0.9, h: 2.1, c: st.door, fc: st.fc, s: st.doorS }); win(put(0.7, U * 0.3), 0.9, U * 0.3, 1.3); win(put(0.5, Math.min(1.2, U * 0.4)), y2, Math.min(1.2, U * 0.4), h2); }
          } else { open.push({ k: 'door', x: put(0.2, 0.9), w: 0.9, h: 2.05, c: '#f4f4f1', fc: st.fc, s: 'glazed' }); if (U > 4) win(put(0.62, 1.3), 1.05, 1.3, 1.05); win(put(0.26, 0.65), y2 + 0.25, 0.65, h2 - 0.25, 'c1'); if (U > 4) win(put(0.68, 1.15), y2, 1.15, h2); }
        }
      }
    } else if (role === 'side' && L > 5.5 && levels > 1 && rr() < 0.3) win(L / 2 - 0.3, gH + 1.15, 0.6, 0.9, 'c1');
    else if (role === 'sideOpen' && L > 3.6) {   // a gable end that looks out on open ground: a landing window, often a small ground-floor window, sometimes a side door
      const q = rr(), q2 = rr();
      if (levels > 1 && q < 0.7) win(L / 2 - 0.3, gH + 1.15, 0.6, 0.9, 'c1');
      if (q2 < 0.5 && L > 4.5) win(L * 0.3 - 0.45, 1.05, 0.9, 1.0);
      if (q2 > 0.72 && L > 6) open.push({ k: 'door', x: L * 0.72 - 0.45, w: 0.9, h: 2.05, c: '#f4f4f1', fc: st.fc, s: 'glazed' });
    }
    return open;
  }
  // street buildings, offices and flats: a regular rhythm of upper windows over a shopfront or a door and windows
  const isStreet = role === 'front' || role === 'street';
  const n = Math.max(1, Math.round(L / (kind === 'town' ? 2.7 : 3.0))); const bw = L / n;
  const flank = role === 'sideOpen' && L > 4;   // a side wall with open ground beside it: windows like a rear wall
  if (!isStreet && !(role === 'rear' && L > 5) && !flank) return open;
  const ww = kind === 'town' ? Math.max(0.8, Math.min(1.2, bw * 0.42)) : Math.min(1.5, bw * 0.5);
  for (let s = 1; s < levels; s++) { const fy = gH + (s - 1) * uH, wh = Math.min(uH - 1.05, kind === 'town' ? ww * 1.6 : 1.35), sy = fy + (kind === 'town' ? 0.8 : 0.95); if (wh < 0.5) continue;
    for (let k = 0; k < n; k++) { if (!isStreet && rr() < 0.4) continue; win(bw * (k + 0.5) - ww / 2, sy, ww, s === levels - 1 && levels > 2 ? wh * 0.88 : wh); } }
  if (isStreet && shop && shop.length && L >= 3.2) { const ns = shop.length, sw = (L - 0.3) / ns;
    shop.forEach((sh, q) => { const x = 0.15 + q * sw + (ns > 1 ? 0.06 : 0), w = sw - (ns > 1 ? 0.12 : 0), dw = Math.min(1.0, w * 0.32), dx = w > 6.5 ? (w - dw) / 2 : (rr() < 0.5 ? 0.5 : w - 0.5 - dw);
      open.push({ k: 'shop', x, w, h: gH, c: sh.c, text: sh.text, style: sh.style, fg: sh.fg, pub: sh.pub, doors: [{ x: Math.max(0.3, dx), w: dw }] }); }); }
  else if (isStreet) { const dk = Math.floor(n / 2); for (let k = 0; k < n; k++) { if (k === dk && role === 'front') open.push({ k: 'door', x: bw * (k + 0.5) - 0.5, w: 1.0, h: Math.min(2.5, gH - 0.3), c: st.door, fc: st.fc, fan: gH > 2.9 ? 0.4 : 0, s: 'panel', sur: st.sur }); else win(bw * (k + 0.5) - ww / 2, 0.85, ww, Math.min(gH - 1.4, ww * 1.6)); } }
  else if (flank) { for (let k = 0; k < n; k++) if (rr() < 0.45) win(bw * (k + 0.5) - ww / 2, 1.0, ww, Math.min(gH - 1.5, ww * 1.3)); }
  else if (L > 4) { open.push({ k: 'door', x: 0.6, w: 0.9, h: 2.05, c: '#3a3d42', fc: st.fc, s: 'panel' }); if (L > 7) for (let k = 2; k < n; k++) if (rr() < 0.4) win(bw * (k + 0.5) - ww / 2, 1.05, ww, Math.min(gH - 1.6, ww * 1.2)); }
  return open;
}

// ---------- the things fixed to an ordinary wall ----------
// Alarm boxes, meter cabinets, boiler flues, soil pipes, vents and (behind shops) cooling units and extract ducts. Small, cheap
// and everywhere in a real town; without them a rendered wall reads as a blank box. h(k) is a random number in 0..1 that is
// fixed for this wall, so the same building always carries the same fittings.
export function wallFittings(D, W, role, kind, L, H, levels, gH, open, h) {
  if (L < 2.4 || role === 'blind') return;
  const clear = (x0, x1, y0, y1) => { if (x0 < 0.25 || x1 > L - 0.25 || y1 > H - 0.1) return false; for (const o of open || []) { const oy = o.k === 'win' ? o.y : 0, oh = o.k === 'shop' ? o.h + 0.6 : o.h; if (x1 > o.x - 0.18 && x0 < o.x + o.w + 0.18 && y1 > oy - 0.18 && y0 < oy + oh + 0.3) return false; } return true; };
  const WHITE = lin('#ecebe6'), GREY = lin('#8b8f93'), DARK = lin('#2c2e31'), BROWN = lin('#5b4a3c');
  const house = kind === 'house';
  if (role === 'front' || role === 'street') {
    // intruder alarm box high on the front
    if (h(1) < (house ? 0.5 : 0.6)) { const c = lin(['#f2f2f0', '#e2b900', '#2b5aa3', '#c5352c', '#f2f2f0'][Math.floor(h(2) * 5)]), y = Math.min(H - 0.75, house ? (levels > 1 ? gH + 1.75 : H - 0.6) : gH + 0.45);
      for (const x of [h(3) < 0.5 ? 0.45 : L - 0.75, L / 2 - 0.15, L * 0.33]) if (clear(x, x + 0.26, y, y + 0.3)) { box(D.fine, W, x, x + 0.26, y, y + 0.3, 0, 0.09, c, 0); box(D.fine, W, x + 0.09, x + 0.17, y + 0.02, y + 0.07, 0.09, 0.1, lin('#d23a2a'), 0, F); break; } }
    // electricity or gas meter cabinet low on the wall
    if (house && h(4) < 0.62) { const c = h(5) < 0.7 ? WHITE : BROWN; for (const x of [h(6) < 0.5 ? 0.35 : L - 0.8, L - 0.8, 0.35]) if (clear(x, x + 0.42, 0.45, 1.05)) { box(D.fine, W, x, x + 0.42, 0.45, 1.05, 0, 0.05, c, 0); box(D.fine, W, x + 0.03, x + 0.39, 0.48, 1.02, 0.05, 0.058, mul(c, 0.9), 0, F); break; } }
    // outside light beside the door
    if (house) { const d = (open || []).find(o => o.k === 'door'); if (d && h(7) < 0.7) { const x = d.x + d.w + 0.22; if (clear(x, x + 0.12, 1.85, 2.1)) { box(D.fine, W, x, x + 0.12, 1.85, 2.1, 0, 0.1, DARK, 0); box(D.fine, W, x + 0.02, x + 0.1, 1.88, 2.04, 0.1, 0.13, lin('#f1eedf'), 0); } } }
    return;
  }
  // rear and open side walls
  if (house) {
    if (h(1) < 0.75) { const x = h(2) < 0.5 ? 0.45 : L - 0.56; if (clear(x - 0.05, x + 0.16, 0, H - 0.15)) { box(D.trim, W, x, x + 0.11, 0, H + 0.35, 0.03, 0.14, DARK, 0); for (const y of [0.9, H * 0.55, H - 0.3]) box(D.fine, W, x - 0.02, x + 0.13, y, y + 0.05, 0, 0.15, DARK, 0); } }   // soil and vent pipe
    if (h(3) < 0.55) for (const x of [L * 0.5, L * 0.36, L * 0.7]) if (clear(x, x + 0.14, 1.75, 1.95)) { box(D.fine, W, x, x + 0.14, 1.78, 1.92, 0, 0.2, GREY, 0); box(D.fine, W, x - 0.03, x + 0.17, 1.75, 1.95, 0, 0.02, GREY, 0); break; }   // boiler flue
    if (h(4) < 0.6) for (const x of [L * 0.62, L * 0.2, L * 0.8]) if (clear(x, x + 0.22, 2.1, 2.32)) { box(D.fine, W, x, x + 0.22, 2.1, 2.32, 0, 0.025, WHITE, 0); for (let k = 0; k < 4; k++) box(D.fine, W, x + 0.02, x + 0.2, 2.125 + k * 0.05, 2.14 + k * 0.05, 0.025, 0.035, GREY, 0, F | Tp); break; }   // kitchen vent
    if (role === 'sideOpen' && h(5) < 0.4) { const x = L - 0.9; if (clear(x, x + 0.42, 0.45, 1.05)) box(D.fine, W, x, x + 0.42, 0.45, 1.05, 0, 0.05, WHITE, 0); }
    if (h(6) < 0.3) for (const x of [L * 0.82, L * 0.12]) if (clear(x, x + 0.5, 0.05, 0.6)) { box(D.fine, W, x, x + 0.5, 0.05, 0.55, 0.02, 0.32, lin(h(7) < 0.5 ? '#3f6b3a' : '#4a4d52'), 0); box(D.fine, W, x - 0.02, x + 0.52, 0.55, 0.6, 0, 0.35, lin('#2f3236'), 0); break; }   // wheelie bin against the wall
    return;
  }
  // behind shops and offices: cooling units on brackets, pipes, an extract duct, a mesh vent
  const units = L > 6 ? 1 + Math.floor(h(1) * 2.4) : h(1) < 0.5 ? 1 : 0;
  for (let k = 0; k < units; k++) { const x = 0.8 + h(10 + k) * Math.max(0.1, L - 2.4), y = h(20 + k) < 0.5 ? 0.25 : gH + 0.3; if (!clear(x, x + 0.85, y - 0.1, y + 0.7)) continue;
    box(D.trim, W, x, x + 0.85, y, y + 0.62, 0.08, 0.42, lin('#d9dbd8'), 0); box(D.fine, W, x + 0.08, x + 0.52, y + 0.08, y + 0.54, 0.42, 0.43, lin('#3b3e42'), 0, F); box(D.fine, W, x + 0.05, x + 0.1, y - 0.08, y, 0, 0.42, GREY, 0); box(D.fine, W, x + 0.75, x + 0.8, y - 0.08, y, 0, 0.42, GREY, 0); }
  if (h(2) < 0.7) { const x = h(3) < 0.5 ? 0.4 : L - 0.52; if (clear(x - 0.05, x + 0.17, 0, H - 0.15)) box(D.trim, W, x, x + 0.11, 0, H + 0.3, 0.03, 0.14, DARK, 0); }
  if (h(4) < 0.22 && L > 6) { const x = L * (0.3 + h(5) * 0.4); if (clear(x, x + 0.45, 2.2, H - 0.2)) { box(D.trim, W, x, x + 0.45, 2.3, H + 0.9, 0.04, 0.46, lin('#b9bcbd'), 0); box(D.fine, W, x - 0.04, x + 0.49, H + 0.9, H + 0.98, 0, 0.5, lin('#9a9d9f'), 0); } }   // kitchen extract duct up past the eaves
  if (h(6) < 0.5) for (const x of [L * 0.55, L * 0.25]) if (clear(x, x + 0.5, 2.3, 2.7)) { box(D.fine, W, x, x + 0.5, 2.3, 2.7, 0, 0.03, GREY, 0); break; }
}

// ---------- glass with a room behind it ----------
// Each pane carries its size, a random number and a kind (0 house, 1 shop, 2 obscured door glass). The fragment shader follows the view ray into an
// imaginary room behind the pane and shades its walls, floor, ceiling and curtains, so windows have depth and change as you walk past.
export function createGlassMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x06080a, roughness: 0.05, metalness: 0, envMapIntensity: 1.5 });
  const U = mat.userData; U.uDay = { value: 1 }; U.uLit = { value: 0 };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uDay = U.uDay; sh.uniforms.uLit = U.uLit;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;\nattribute float aLit;\nvarying vec3 vGW;\nvarying vec3 vGN;\nvarying vec4 vWin;\nvarying float vLit;\nvarying vec2 vLoc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vGN = normalize( mat3( modelMatrix ) * normal ); vWin = color; vLit = aLit; vLoc = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uDay; uniform float uLit; varying vec3 vGW; varying vec3 vGN; varying vec4 vWin; varying float vLit; varying vec2 vLoc;
      float gtmH( float n ) { return fract( sin( n * 91.345 ) * 47453.5453 ); }
      // the wall of a shop, by the sort of shop: 0 shelves of stock, 1 clothes on rails, 2 a cafe counter and menu boards, 3 an office
      vec3 gtmShop( float sty, float u, float yy, float seed, vec3 wallC, float r1, float r2, float r3 ) { vec3 c = wallC * 0.75;
            if ( sty > 2.5 ) { c = vec3( 0.78, 0.79, 0.8 ) * ( 0.85 + 0.15 * r1 );
              if ( yy < 0.78 ) c = mix( vec3( 0.3, 0.24, 0.18 ), vec3( 0.2, 0.22, 0.26 ), r2 );
              else { vec2 cd = vec2( fract( u * 2.4 + r3 ), fract( ( yy - 0.95 ) * 1.9 ) ); if ( yy > 0.95 && yy < 2.5 && cd.x > 0.14 && cd.x < 0.86 && cd.y > 0.12 && cd.y < 0.88 ) { float id = floor( u * 2.4 + r3 ) * 3.1 + floor( ( yy - 0.95 ) * 1.9 ) * 7.7 + seed; c = cd.y > 0.45 ? mix( vec3( 0.3, 0.45, 0.6 ), vec3( 0.55, 0.5, 0.35 ), gtmH( id ) ) * ( 0.7 + 0.5 * gtmH( id + 1.0 ) ) : vec3( 0.93 ) * ( 0.85 + 0.15 * step( 0.5, fract( cd.y * 14.0 ) ) ); } } }
            else if ( sty > 1.5 ) { c = mix( vec3( 0.5, 0.38, 0.27 ), vec3( 0.62, 0.55, 0.42 ), r1 );
              if ( yy < 1.05 ) c = vec3( 0.2, 0.13, 0.09 ) * ( 0.8 + 0.4 * step( 0.5, fract( u * 1.6 ) ) );
              else if ( yy > 1.75 && yy < 2.35 ) { float bx = fract( u * 0.7 + r2 ); if ( bx > 0.08 && bx < 0.92 ) { c = vec3( 0.07, 0.08, 0.08 ); float lx = fract( bx * 3.0 ); c += step( 0.55, fract( yy * 11.0 ) ) * step( 0.1, lx ) * step( lx, 0.75 ) * vec3( 0.5, 0.48, 0.4 ) * gtmH( floor( yy * 11.0 ) + floor( bx * 3.0 ) * 4.0 + seed ); } }
              else if ( yy > 1.1 && yy < 1.6 && fract( u * 0.9 + r3 ) < 0.3 ) c = vec3( 0.75, 0.72, 0.66 ) * ( 0.6 + 0.4 * gtmH( floor( u * 0.9 + r3 ) + seed ) ); }
            else if ( sty > 0.5 ) { c = wallC * 0.9; float gx = u * 6.5 + r2 * 3.0, gi = floor( gx ), gr = gtmH( gi * 3.7 + seed );
              if ( yy > 0.7 + 0.35 * gtmH( gi + 2.0 + seed ) && yy < 1.62 && fract( gx ) > 0.12 && fract( u * 0.5 + r3 ) > 0.12 ) c = mix( vec3( 0.12, 0.13, 0.17 ), vec3( gtmH( gi * 1.3 + seed ), gtmH( gi * 2.9 + seed ), gtmH( gi * 5.3 + seed ) ), 0.55 * step( 0.4, gr ) ) * 0.8 + 0.08;
              if ( abs( yy - 1.66 ) < 0.02 ) c = vec3( 0.55 );
              if ( yy < 0.3 ) c = wallC * 0.5; }
            else if ( yy < 2.0 ) { float sx = floor( u * 5.5 ), sy = floor( yy * 2.6 ); float sg = gtmH( sx * 2.3 + sy * 5.1 + seed ); vec3 stock = mix( vec3( 0.2 + 0.45 * sg ), vec3( gtmH( sx * 7.1 + sy * 3.3 + seed ), gtmH( sx * 1.3 + sy * 9.1 + seed ), gtmH( sx * 5.7 + sy + seed ) ), 0.3 ) * 0.6; c = mix( vec3( 0.13, 0.12, 0.11 ), stock, step( 0.14, fract( yy * 2.6 ) ) * step( 0.1, fract( u * 5.5 ) ) * step( fract( yy * 2.6 ), 0.55 + 0.4 * sg ) ); } return c; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 gV = normalize( vGW - cameraPosition ), gN = normalize( vGN ), gT = vec3( gN.z, 0.0, - gN.x );
        vec3 rd = vec3( dot( gV, gT ), gV.y, max( 0.03, - dot( gV, gN ) ) );
        float gw = vWin.x, gh = vWin.y, seed = vWin.z, kind = vWin.w;
        float r1 = gtmH( seed ), r2 = gtmH( seed + 1.7 ), r3 = gtmH( seed + 4.1 );
        float shop = step( 0.5, kind ) * step( kind, 1.5 ), frost = step( 1.5, kind );
        float sty = floor( ( kind - 1.0 ) * 10.0 + 0.5 ) * shop;   // what sort of shop is behind the glass: 0 shelves of stock, 1 clothes on rails, 2 cafe or takeaway, 3 an office with cards in the window
        float D = mix( 3.0 + r1 * 1.8, 7.0, shop ), ax = mix( 0.4 + r2 * 1.2, 2.0, shop ), fl = mix( 0.8 + r3 * 0.25, 0.5, shop ), cl = mix( 0.3, 0.45, shop );
        vec3 ro = vec3( vLoc, 0.0 );
        float tb = D / rd.z;
        float tx = rd.x > 0.0 ? ( gw + ax - ro.x ) / max( rd.x, 1e-4 ) : ( - ax - ro.x ) / min( rd.x, -1e-4 );
        float ty = rd.y > 0.0 ? ( gh + cl - ro.y ) / max( rd.y, 1e-4 ) : ( - fl - ro.y ) / min( rd.y, -1e-4 );
        float tt = min( tb, min( tx, ty ) ); vec3 q = ro + rd * tt;
        vec3 wallC = mix( vec3( 0.80, 0.74, 0.62 ), vec3( 0.62, 0.70, 0.74 ), r1 ) * ( 0.7 + 0.3 * r2 );
        vec3 c;
        if ( tt == tb ) { c = wallC; float fx = fract( q.x * 0.37 + r2 ); float top = - fl + mix( 0.8 + r3 * 0.9, 2.0, shop ); if ( q.y < top && fx < mix( 0.55, 0.9, shop ) ) c *= mix( vec3( 0.42, 0.34, 0.28 ), vec3( 0.75 ), shop * step( 0.5, fract( q.y * 2.1 ) ) ); if ( shop < 0.5 && q.y > top + 0.25 && q.y < top + 0.85 && fx > 0.15 && fx < 0.4 ) c = vec3( 0.25, 0.3, 0.36 ) + r3 * 0.3;
          if ( shop > 0.5 ) c = gtmShop( sty, q.x, q.y + fl, seed, wallC, r1, r2, r3 ); }
        else if ( tt == tx ) c = shop > 0.5 ? gtmShop( sty > 2.5 ? 0.0 : sty, q.z * 1.0 + 3.0, q.y + fl, seed + 9.0, wallC, r1, r2, r3 ) * 0.8 : wallC * 0.8;
        else c = rd.y > 0.0 ? mix( vec3( 0.85 ), vec3( 0.5 ) + 1.5 * step( 0.78, fract( q.z * 0.42 + 0.2 ) ) * step( fract( q.x * 0.45 + r2 ), 0.62 ), shop ) : mix( vec3( 0.34, 0.25, 0.17 ), vec3( 0.5, 0.48, 0.45 ), shop );
        float dep = exp( - q.z * mix( 0.42, 0.16, shop ) );
        float lamp = vLit * uLit;
        vec3 warm = mix( vec3( 1.0, 0.78, 0.5 ), vec3( 0.95, 0.95, 1.0 ), shop );
        vec3 room = c * ( dep * mix( 0.22, 0.2, shop ) * uDay + shop * 0.12 * step( 0.05, uDay ) + lamp * warm * ( 0.45 + 0.55 * dep ) );   // shops keep their lights on through the day
        // curtains, nets and blinds just behind the glass
        vec3 cp = ro + rd * ( 0.07 / rd.z ); float cover = 0.0; vec3 cc = vec3( 0.0 );
        if ( shop < 0.5 ) {
          float cf = gw * ( 0.1 + r3 * 0.17 ); float fold = 0.78 + 0.22 * sin( cp.x * 42.0 );
          vec3 cur = mix( vec3( 0.86, 0.82, 0.74 ), mix( vec3( 0.45, 0.2, 0.2 ), vec3( 0.25, 0.32, 0.42 ), r1 ), step( 0.55, r2 ) ) * fold;
          if ( cp.x < cf || cp.x > gw - cf ) { cover = 1.0; cc = cur; }
          else if ( r1 > 0.62 ) { cover = 0.55; cc = vec3( 0.92 ) * ( 0.9 + 0.1 * sin( cp.x * 90.0 ) ); }
          else if ( r1 < 0.22 && cp.y > gh * ( 0.45 + r2 * 0.4 ) ) { cover = 1.0; cc = vec3( 0.88, 0.86, 0.8 ) * ( 0.85 + 0.15 * step( 0.5, fract( cp.y * 28.0 ) ) ); }
        }
        // what a shop puts in its window, half a metre behind the glass (cards hang right against it): seen from along the street this is what fills the pane
        if ( shop > 0.5 ) {
          if ( sty > 2.5 ) { vec3 kp = ro + rd * ( 0.06 / rd.z ); vec2 cd = vec2( fract( kp.x * 2.6 + r3 ), fract( ( kp.y - 0.25 ) * 2.2 ) );
            if ( kp.y > 0.25 && kp.y < 1.6 && kp.x > 0.12 && kp.x < gw - 0.12 && cd.x > 0.1 && cd.x < 0.9 && cd.y > 0.1 && cd.y < 0.9 ) { float id = floor( kp.x * 2.6 + r3 ) * 3.1 + floor( ( kp.y - 0.25 ) * 2.2 ) * 7.7 + seed; cover = 1.0;
              cc = cd.y > 0.42 ? mix( vec3( 0.3, 0.45, 0.6 ), vec3( 0.55, 0.5, 0.35 ), gtmH( id ) ) * ( 0.7 + 0.5 * gtmH( id + 1.0 ) ) : vec3( 0.9 ) * ( 0.8 + 0.2 * step( 0.5, fract( cd.y * 16.0 ) ) ); } }
          else { vec3 dp = ro + rd * ( 0.5 / rd.z ); float du = dp.x * 1.7 + r2 * 5.0, di = floor( du ), df = fract( du ), dh = gtmH( di * 2.7 + seed ), dk = gtmH( di * 6.1 + seed + 2.0 );
            vec3 hue = vec3( gtmH( di * 1.3 + seed ), gtmH( di * 2.9 + seed ), gtmH( di * 5.3 + seed ) );
            if ( dp.y < 0.06 ) { cover = 1.0; cc = vec3( 0.42, 0.4, 0.37 ); }
            else if ( sty > 1.5 ) { if ( dk > 0.72 && abs( df - 0.5 ) < 0.3 && dp.y < 1.0 ) { cover = 1.0; cc = vec3( 0.06, 0.07, 0.07 ) + 0.5 * step( 0.6, fract( dp.y * 9.0 ) ) * step( abs( df - 0.5 ), 0.22 ) * step( 0.25, dp.y ); }
              else if ( dk < 0.45 && ( ( abs( dp.y - 0.3 ) < 0.025 && abs( df - 0.5 ) < 0.36 ) || ( dp.y < 0.3 && abs( df - 0.5 ) < 0.03 ) ) ) { cover = 1.0; cc = vec3( 0.3, 0.22, 0.15 ); } }
            else if ( sty > 0.5 ) { if ( dk > 0.3 ) { float ax2 = abs( df - 0.5 );
                if ( ( dp.y > 0.5 && dp.y < 1.22 && ax2 < 0.19 - 0.05 * smoothstep( 0.9, 0.6, dp.y ) ) ) { cover = 1.0; cc = mix( vec3( 0.2, 0.22, 0.28 ), hue, 0.5 ) * ( 0.75 + 0.25 * sin( df * 40.0 ) ); }
                else if ( length( vec2( ax2 * 0.59, dp.y - 1.36 ) ) < 0.085 || ( dp.y > 1.2 && dp.y < 1.3 && ax2 < 0.05 ) ) { cover = 1.0; cc = vec3( 0.72, 0.68, 0.62 ); }
                else if ( dp.y < 0.5 && ax2 < 0.025 ) { cover = 1.0; cc = vec3( 0.12 ); } } }
            else if ( dk > 0.22 && df > 0.1 && df < 0.9 && dp.y < 0.12 + dh * 0.7 ) { cover = 1.0; cc = mix( vec3( 0.55, 0.5, 0.42 ), hue, 0.55 ) * ( 0.8 + 0.2 * step( 0.5, fract( dp.y * 5.0 + dh ) ) ); } } }
        vec3 curLit = cc * ( mix( 0.3, 0.42, shop ) * uDay + lamp * warm * 0.55 );
        vec3 outC = mix( room, curLit, cover );
        outC = mix( outC, vec3( 0.55, 0.58, 0.6 ) * ( 0.22 * uDay + lamp * 0.6 ), frost );
        totalEmissiveRadiance += outC;
      }`)
      // The sky map holds no buildings, so every pane mirrored bright sky and shop fronts read as drawn blinds. A pane really mirrors whatever stands across the
      // street up to the roofline, which is far darker than sky: darken the mirror image below an uneven skyline that sits lower for upstairs windows.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 gV = normalize( vGW - cameraPosition ), gN = normalize( vGN ); vec3 gR = reflect( gV, gN );
        float az = atan( gR.z, gR.x ) * 5.0, sk = mix( gtmH( floor( az ) ), gtmH( floor( az ) + 1.0 ), smoothstep( 0.35, 0.65, fract( az ) ) );
        float lim = clamp( ( 8.0 + sk * 5.0 - vGW.y ) / 13.0, 0.02, 0.75 );
        reflectedLight.indirectSpecular *= mix( vec3( 0.2, 0.19, 0.18 ), vec3( 1.0 ), smoothstep( lim - 0.03, lim + 0.03, gR.y ) ); }`);
  };
  mat.customProgramCacheKey = () => 'gtm-glass3d-c';
  return mat;
}
