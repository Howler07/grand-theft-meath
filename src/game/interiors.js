// Buildings you can walk into. The first is the flat over the takeaway on Flower Hill ("The Spare Room"): a street door that
// opens, a hall and a flight of stairs, and upstairs a living room with a kitchen, a bedroom and a bathroom, all built as real
// geometry inside the building's own walls. The windows are the real openings of the street front, so the view out is the town.
//
// Everything is laid out in the building's own frame: u along the street front from its left end as seen from outside, d into
// the building from the face of the front wall, y up. The street front itself (door opening, windows) is described in
// data/buildings/flower-hill.json; the two must agree.
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { damp } from '../core/util.js';

const FY = 3.0, CY = 5.3;                 // upstairs floor and ceiling
const RISE = FY / 16, GOING = 3.8 / 16;   // the stairs: sixteen steps from d 1.5 to d 5.3
const OUT = 0, HALL = 1, LAND = 2, LIV = 3, BATH = 4, BED = 5;
const UP = [0, OUT, HALL, LAND, LIV, LIV];   // each room's way back towards the street
// doorways between rooms: [room, the room beyond it, a point this side, a point through it]
const PORTALS = [[OUT, HALL, 0.78, -1.0, 0.8, 0.95], [HALL, LAND, 0.8, 4.9, 0.85, 6.0], [LAND, LIV, 1.15, 6.25, 2.1, 6.0], [LIV, BATH, 2.3, 4.0, 2.3, 2.8], [LIV, BED, 4.37, 4.0, 4.37, 2.75]];

// ---- geometry: boxes, cylinders and pictures gathered per material, in metres of the building frame
export class Geo {
  constructor() { this.m = {}; this.c = new THREE.Color(); }
  buf(name) { return this.m[name] || (this.m[name] = { p: [], n: [], c: [], uv: [], i: [] }); }
  quad(name, a, b, c, d, n, col, uv) {
    const B = this.buf(name), i0 = B.p.length / 3, k = this.c.set(col); for (const v of [a, b, c, d]) { B.p.push(v[0], v[1], v[2]); B.n.push(n[0], n[1], n[2]); B.c.push(k.r, k.g, k.b); }
    for (let i = 0; i < 4; i++) { if (uv) B.uv.push(uv[i * 2], uv[i * 2 + 1]); else { const v = [a, b, c, d][i]; if (n[1]) B.uv.push(v[0], v[2]); else if (n[0]) B.uv.push(v[2], v[1]); else B.uv.push(v[0], v[1]); } }
    B.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  // a box from u0..u1, y0..y1, d0..d1
  box(name, u0, u1, y0, y1, d0, d1, col, skip = '') {
    const x0 = u0, x1 = u1, z0 = -d1, z1 = -d0;
    if (!skip.includes('u+')) this.quad(name, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    if (!skip.includes('u-')) this.quad(name, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    if (!skip.includes('y+')) this.quad(name, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
    if (!skip.includes('y-')) this.quad(name, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col);
    if (!skip.includes('d-')) this.quad(name, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    if (!skip.includes('d+')) this.quad(name, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);
  }
  // an upright cylinder (or cone, or tub: r0 at the bottom, r1 at the top)
  cyl(name, u, d, y0, y1, r0, r1, col, seg = 14, cap = true) {
    const B = this.buf(name), k = this.c.set(col), i0 = B.p.length / 3, sl = (r0 - r1) / Math.max(1e-4, y1 - y0);
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), nl = Math.hypot(1, sl); for (const [y, r] of [[y0, r0], [y1, r1]]) { B.p.push(u + c * r, y, -d + s * r); B.n.push(c / nl, sl / nl, s / nl); B.c.push(k.r, k.g, k.b); B.uv.push(i / seg * 2, y); } }
    for (let i = 0; i < seg; i++) { const a = i0 + i * 2; B.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    if (cap && r1 > 0.001) { const c0 = B.p.length / 3; B.p.push(u, y1, -d); B.n.push(0, 1, 0); B.c.push(k.r, k.g, k.b); B.uv.push(0.5, 0.5); for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; B.p.push(u + Math.cos(a) * r1, y1, -d + Math.sin(a) * r1); B.n.push(0, 1, 0); B.c.push(k.r, k.g, k.b); B.uv.push(0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2); } for (let i = 0; i < seg; i++) B.i.push(c0, c0 + 2 + i, c0 + 1 + i); }
  }
  // a square bar between two points (handrails, flexes, taps)
  beam(name, a, b, w, col) {
    const A = new THREE.Vector3(a[0], a[1], -a[2]), Bv = new THREE.Vector3(b[0], b[1], -b[2]), t = Bv.clone().sub(A).normalize(), s = new THREE.Vector3().crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), q = new THREE.Vector3().crossVectors(s, t), h = w / 2;
    const P = (o, i, j) => [o.x + s.x * h * i + q.x * h * j, o.y + s.y * h * i + q.y * h * j, o.z + s.z * h * i + q.z * h * j];
    for (const [n, i, j, i2, j2] of [[s, 1, -1, 1, 1], [q, 1, 1, -1, 1], [s.clone().negate(), -1, 1, -1, -1], [q.clone().negate(), -1, -1, 1, -1]]) this.quad(name, P(A, i, j), P(Bv, i, j), P(Bv, i2, j2), P(A, i2, j2), [n.x, n.y, n.z], col);
  }
  // a picture from the atlas (a 4 x 4 sheet), on a wall or lying on something. side is the way it faces.
  pic(cell, side, at, a0, a1, b0, b1, name = 'art', col = '#ffffff') {
    const cx = cell % 4, cy = Math.floor(cell / 4), e = 0.004, U0 = cx / 4 + e, U1 = (cx + 1) / 4 - e, V0 = 1 - (cy + 1) / 4 + e, V1 = 1 - cy / 4 - e, uv = [U0, V0, U1, V0, U1, V1, U0, V1];
    if (side === 'd+') this.quad(name, [a1, b0, -at], [a0, b0, -at], [a0, b1, -at], [a1, b1, -at], [0, 0, -1], col, uv);
    else if (side === 'd-') this.quad(name, [a0, b0, -at], [a1, b0, -at], [a1, b1, -at], [a0, b1, -at], [0, 0, 1], col, uv);
    else if (side === 'u+') this.quad(name, [at, b0, -a0], [at, b0, -a1], [at, b1, -a1], [at, b1, -a0], [1, 0, 0], col, uv);
    else if (side === 'u-') this.quad(name, [at, b0, -a1], [at, b0, -a0], [at, b1, -a0], [at, b1, -a1], [-1, 0, 0], col, uv);
    else this.quad(name, [a0, at, -b0], [a1, at, -b0], [a1, at, -b1], [a0, at, -b1], [0, 1, 0], col, uv);
  }
  // a wall with openings. axis 'd': it runs along u, t0..t1 thick in d; axis 'u': it runs along d. holes are [a0, a1, y0, y1].
  wall(name, axis, t0, t1, a0, a1, y0, y1, col, holes = [], skirt = 0) {
    const piece = (p0, p1, q0, q1) => { if (p1 - p0 < 0.004 || q1 - q0 < 0.004) return; if (axis === 'd') this.box(name, p0, p1, q0, q1, t0, t1, col); else this.box(name, t0, t1, q0, q1, p0, p1, col);
      if (skirt && q0 === y0) for (const sd of [1, 2]) if (skirt & sd) { const s0 = sd === 1 ? t0 - 0.014 : t1, s1 = sd === 1 ? t0 : t1 + 0.014; if (axis === 'd') this.box('paint', p0, p1, q0, q0 + 0.1, s0, s1, '#f3f1ec', 'y-'); else this.box('paint', s0, s1, q0, q0 + 0.1, p0, p1, '#f3f1ec', 'y-'); } };
    let at = a0; for (const h of holes.slice().sort((p, q) => p[0] - q[0])) { piece(at, h[0], y0, y1); piece(h[0], h[1], y0, h[2]); piece(h[0], h[1], h[3], y1); at = h[1]; } piece(at, a1, y0, y1);
  }
  meshes(mats) {
    const out = []; for (const name in this.m) { const B = this.m[name], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); g.setIndex(B.i); const m = new THREE.Mesh(g, mats[name]); m.receiveShadow = name !== 'pane' && name !== 'glow'; m.castShadow = name === 'plaster'; if (name === 'pane' || name === 'frost') m.renderOrder = 3; out.push(m); }
    return out;
  }
}

// ---- textures, drawn once
export function canvas(w, h, draw) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }
export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
let TEX = null;
export function textures() {
  if (TEX) return TEX; const T = TEX = {};
  T.wood = canvas(512, 512, (c, w, h) => { const r = rng(7); for (let row = 0; row < 8; row++) { let x = -r() * 200; while (x < w) { const len = 150 + r() * 200, v = 205 + r() * 40; c.fillStyle = `rgb(${v},${v - 6},${v - 14})`; c.fillRect(x, row * 64, len, 64); for (let i = 0; i < 26; i++) { c.fillStyle = `rgba(90,70,50,${0.03 + r() * 0.06})`; c.fillRect(x, row * 64 + r() * 64, len, 1); } c.fillStyle = 'rgba(40,30,20,0.55)'; c.fillRect(x + len - 1.5, row * 64, 1.5, 64); x += len; } c.fillStyle = 'rgba(40,30,20,0.5)'; c.fillRect(0, row * 64, w, 1.5); } });
  T.tile = canvas(256, 256, (c, w) => { const r = rng(3); c.fillStyle = '#9a9a96'; c.fillRect(0, 0, w, w); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 238 + r() * 14; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); const g = c.createLinearGradient(i * 128, j * 128, i * 128 + 128, j * 128 + 128); g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0.06)'); c.fillStyle = g; c.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); } });
  T.fabric = canvas(256, 256, (c, w) => { const r = rng(11); c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, w, w); for (let y = 0; y < w; y += 2) for (let x = 0; x < w; x += 2) { const v = 200 + r() * 55; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, y, 2, 2); } for (let i = 0; i < w; i += 4) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(i, 0, 1, w); c.fillRect(0, i, w, 1); } });
  T.plaster = canvas(256, 256, (c, w) => { const r = rng(5); c.fillStyle = '#f4f4f4'; c.fillRect(0, 0, w, w); for (let i = 0; i < 2600; i++) { const v = 232 + r() * 23; c.fillStyle = `rgba(${v},${v},${v},0.5)`; c.fillRect(r() * w, r() * w, 1 + r() * 3, 1 + r() * 2); } });
  // the picture sheet: sixteen 256 px squares
  T.art = canvas(1024, 1024, (c) => {
    const r = rng(21), cell = (i, f) => { c.save(); c.translate((i % 4) * 256, Math.floor(i / 4) * 256); c.beginPath(); c.rect(0, 0, 256, 256); c.clip(); f(); c.restore(); };
    const crayon = (col, w = 5) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; };
    const wob = (pts) => { c.beginPath(); pts.forEach((p, i) => { const x = p[0] + (r() - 0.5) * 3, y = p[1] + (r() - 0.5) * 3; if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke(); };
    cell(0, () => {   // a child's drawing of a unicorn
      c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, 256, 256); crayon('#9ad3ef', 9); for (let i = 0; i < 9; i++) wob([[10, 14 + i * 7], [246, 12 + i * 7]]); crayon('#6fbf5e', 9); for (let i = 0; i < 5; i++) wob([[8, 222 + i * 7], [248, 224 + i * 7]]);
      crayon('#f6c945', 10); c.beginPath(); c.arc(214, 44, 20, 0, 7); c.stroke(); c.fillStyle = '#ffffff'; c.strokeStyle = '#7a6f86'; c.lineWidth = 5; c.beginPath(); c.ellipse(120, 150, 62, 36, 0, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.ellipse(186, 98, 28, 22, -0.5, 0, 7); c.fill(); c.stroke();
      for (const x of [78, 104, 140, 164]) wob([[x, 178], [x - 2, 224]]); crayon('#f2b62c', 7); wob([[196, 80], [214, 40]]); wob([[204, 82], [214, 40]]);
      const rb = ['#e8474c', '#f39a2b', '#f6d23a', '#58b85c', '#4b8fe0', '#9a5fd0']; rb.forEach((k, i) => { crayon(k, 6); wob([[166 - i * 4, 84 + i * 5], [150 - i * 6, 108 + i * 7], [140 - i * 7, 132 + i * 4]]); wob([[62 - i * 2, 138 + i * 3], [40 - i * 2, 160 + i * 6], [34, 190 + i * 4]]); });
      c.fillStyle = '#2c2c34'; c.beginPath(); c.arc(194, 94, 3.5, 0, 7); c.fill(); crayon('#d9468f', 5); c.font = 'bold 30px sans-serif'; c.fillStyle = '#d9468f'; c.fillText('HOME', 18, 214);
    });
    cell(1, () => {   // and of the four of them outside the house
      c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, 256, 256); crayon('#6fbf5e', 9); for (let i = 0; i < 4; i++) wob([[8, 226 + i * 7], [248, 228 + i * 7]]); crayon('#f6c945', 9); c.beginPath(); c.arc(40, 40, 20, 0, 7); c.stroke(); for (let i = 0; i < 8; i++) { const a = i * 0.785; wob([[40 + Math.cos(a) * 28, 40 + Math.sin(a) * 28], [40 + Math.cos(a) * 40, 40 + Math.sin(a) * 40]]); }
      crayon('#c4533d', 6); wob([[150, 120], [150, 222], [240, 222], [240, 120], [150, 120]]); wob([[142, 122], [195, 70], [248, 122]]); crayon('#4b8fe0', 5); wob([[186, 222], [186, 180], [206, 180], [206, 222]]);
      const man = (x, h, col, dress) => { crayon('#3a3a44', 4); c.beginPath(); c.arc(x, 222 - h, h * 0.16, 0, 7); c.stroke(); crayon(col, 6); if (dress) wob([[x, 222 - h * 0.82], [x - h * 0.2, 222 - h * 0.3], [x + h * 0.2, 222 - h * 0.3], [x, 222 - h * 0.82]]); else wob([[x, 222 - h * 0.84], [x, 222 - h * 0.36]]); crayon('#3a3a44', 4); wob([[x - h * 0.2, 222 - h * 0.62], [x + h * 0.2, 222 - h * 0.62]]); wob([[x, 222 - h * 0.36], [x - h * 0.12, 222]]); wob([[x, 222 - h * 0.36], [x + h * 0.12, 222]]); };
      man(36, 120, '#2e7d5b'); man(76, 106, '#3f9a5d', true); man(108, 66, '#e8474c', true); man(132, 40, '#2c3f7a');
    });
    cell(2, () => {   // a print: a river, a bridge and a low sun
      const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#f1d9a8'); g.addColorStop(0.5, '#e8b98a'); g.addColorStop(0.51, '#6f8f8a'); g.addColorStop(1, '#2f4b55'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); c.fillStyle = '#fbeec6'; c.beginPath(); c.arc(176, 96, 24, 0, 7); c.fill();
      c.fillStyle = '#3d4a3f'; c.beginPath(); c.moveTo(0, 130); c.bezierCurveTo(60, 96, 110, 116, 256, 108); c.lineTo(256, 134); c.lineTo(0, 134); c.fill(); c.fillStyle = '#4c443c'; c.fillRect(0, 124, 256, 12); for (let i = 0; i < 5; i++) { c.fillStyle = '#6f8f8a'; c.beginPath(); c.ellipse(30 + i * 50, 137, 17, 13, 0, Math.PI, 0); c.fill(); }
      c.strokeStyle = 'rgba(255,240,200,0.35)'; c.lineWidth = 2; for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(140 + r() * 70, 150 + i * 8); c.lineTo(170 + r() * 60, 150 + i * 8); c.stroke(); }
    });
    cell(3, () => { c.fillStyle = '#f7f5ee'; c.beginPath(); c.arc(128, 128, 124, 0, 7); c.fill(); c.strokeStyle = '#22252a'; c.lineWidth = 9; c.beginPath(); c.arc(128, 128, 119, 0, 7); c.stroke(); c.fillStyle = '#22252a'; for (let i = 0; i < 12; i++) { c.save(); c.translate(128, 128); c.rotate(i * Math.PI / 6); c.fillRect(-3, -108, 6, i % 3 ? 12 : 24); c.restore(); } c.lineCap = 'round'; c.lineWidth = 9; c.beginPath(); c.moveTo(128, 128); c.lineTo(168, 86); c.stroke(); c.lineWidth = 6; c.beginPath(); c.moveTo(128, 128); c.lineTo(76, 176); c.stroke(); });
    cell(4, () => {   // a shelf of books
      c.fillStyle = '#2a2420'; c.fillRect(0, 0, 256, 256); const cols = ['#8c2f2a', '#2f5d8c', '#d9c8a0', '#3f6b4a', '#c9772f', '#5b3f70', '#e2dccf', '#23282e', '#b8433f', '#3d7d86']; let x = 3; while (x < 250) { const w = 10 + r() * 20, h = 170 + r() * 76, k = cols[Math.floor(r() * cols.length)]; c.fillStyle = k; c.fillRect(x, 256 - h, w, h); c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(x + 2, 256 - h + 16, w - 4, 3); c.fillRect(x + 2, 256 - h + 24, w - 4, 2); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + w - 1.5, 256 - h, 1.5, h); x += w + 1; }
    });
    cell(5, () => {   // the rug
      c.fillStyle = '#8f3f35'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#e3d2b0'; c.lineWidth = 8; c.strokeRect(14, 14, 228, 228); c.strokeStyle = '#27445a'; c.lineWidth = 5; c.strokeRect(30, 30, 196, 196); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) & 1 ? '#27445a' : '#e3d2b0'; c.save(); c.translate(64 + i * 43, 64 + j * 43); c.rotate(Math.PI / 4); c.fillRect(-11, -11, 22, 22); c.restore(); } for (let i = 0; i < 5000; i++) { c.fillStyle = `rgba(0,0,0,${r() * 0.12})`; c.fillRect(r() * 256, r() * 256, 2, 2); }
    });
    cell(6, () => {   // KidA's duvet: unicorns, stars and rainbows on pink
      c.fillStyle = '#f6c1d6'; c.fillRect(0, 0, 256, 256); const star = (x, y, s, k) => { c.fillStyle = k; c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i & 1 ? s * 0.45 : s; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.fill(); };
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = 32 + i * 64 + (j & 1 ? 32 : 0), y = 32 + j * 64; if ((i + j) % 3 === 0) { ['#e8474c', '#f6d23a', '#58b85c', '#4b8fe0'].forEach((k, n) => { c.strokeStyle = k; c.lineWidth = 4; c.beginPath(); c.arc(x, y + 8, 20 - n * 4.5, Math.PI, 0); c.stroke(); }); } else if ((i + j) % 3 === 1) star(x, y, 13, '#fff3b0'); else { c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(x, y + 4, 15, 9, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(x + 13, y - 7, 7, 6, -0.5, 0, 7); c.fill(); c.strokeStyle = '#f2b62c'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 15, y - 12); c.lineTo(x + 20, y - 24); c.stroke(); c.strokeStyle = '#c86bd0'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 8, y - 10); c.lineTo(x - 2, y - 2); c.stroke(); } }
    });
    cell(7, () => { const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#2f6fb8'); g.addColorStop(0.62, '#9cc7ec'); g.addColorStop(0.63, '#4f8a4a'); g.addColorStop(1, '#2f5f33'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); c.fillStyle = 'rgba(255,255,255,0.9)'; for (const [x, y, s] of [[60, 50, 26], [96, 44, 20], [180, 76, 22]]) { c.beginPath(); c.ellipse(x, y, s * 1.6, s * 0.7, 0, 0, 7); c.fill(); } c.fillStyle = 'rgba(10,20,40,0.75)'; c.fillRect(0, 206, 256, 34); c.fillStyle = '#ffffff'; c.font = 'bold 20px sans-serif'; c.fillText('MEATH TODAY  ·  DRY SPELLS', 8, 230); });   // what is on the telly: the local forecast
    cell(8, () => {   // the calendar in the kitchen
      c.fillStyle = '#fbfaf6'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#b3262c'; c.fillRect(0, 0, 256, 60); c.fillStyle = '#ffffff'; c.font = 'bold 34px sans-serif'; c.fillText('DECEMBER', 34, 44); c.fillStyle = '#33363c'; c.font = '17px sans-serif'; for (let i = 0; i < 31; i++) c.fillText(String(i + 1), 14 + (i % 7) * 34, 92 + Math.floor(i / 7) * 36); c.strokeStyle = '#b3262c'; c.lineWidth = 3; c.beginPath(); c.arc(124, 194, 15, 0, 7); c.stroke();
    });
    cell(9, () => { c.fillStyle = '#e9eef0'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 9; i++) { c.fillStyle = i & 1 ? '#7fb5c9' : '#e9eef0'; c.fillRect(0, i * 29, 256, 29); } for (let i = 0; i < 4000; i++) { c.fillStyle = `rgba(255,255,255,${r() * 0.25})`; c.fillRect(r() * 256, r() * 256, 2, 2); } });   // bath mat and towels
    cell(10, () => { c.fillStyle = '#b08a3a'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#1c1c1c'; c.font = 'bold 150px serif'; c.textAlign = 'center'; c.fillText('1A', 128, 180); });   // the number on the door
    cell(11, () => { c.fillStyle = '#5a4a36'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 9000; i++) { const v = 60 + r() * 70; c.fillStyle = `rgb(${v + 20},${v},${v - 25})`; c.fillRect(r() * 256, r() * 256, 2, 3); } c.fillStyle = 'rgba(20,16,10,0.75)'; c.font = 'bold 46px sans-serif'; c.textAlign = 'center'; c.fillText('FÁILTE', 128, 144); });   // the door mat
  });
  T.art.wrapS = T.art.wrapT = THREE.ClampToEdgeWrapping;
  return T;
}

export class Interiors {
  constructor(game) { this.game = game; this.built = false; this.doorA = 0; this.doorOpen = false; this.tv = false; this.near = false; this.in = false; this.self = { value: 0.2 }; this.quiet = 0; }

  // called when a session starts: the town's map is loaded by then
  start() {
    if (!this.built) this.build(); const g = this.game; this.doorA = 0; this.doorOpen = false; this.leaf.rotation.y = 0; this.setTv(false); this.in = this.near = false; g.env.roomLights = null; g.env.indoors = false;
  }
  uv(x, z) { const rx = x - this.ox, rz = z - this.oz; return [rx * this.tx + rz * this.tz, rx * this.ix + rz * this.iz]; }
  world(u, d, out) { out.x = this.ox + this.tx * u + this.ix * d; out.z = this.oz + this.tz * u + this.iz * d; return out; }
  zone(x, y, z) { const [u, d] = this.uv(x, z); if (u < 0 || u > 6.8 || d < 0 || d > 7.6) return OUT; if (u < 1.45 && d < 5.3) return HALL; if (y < FY - 0.6) return HALL; if (u < 1.5) return LAND; if (d > 3.4) return LIV; return u < 3.25 ? BATH : BED; }
  inside(x, y, z) { return this.built && this.zone(x, y, z) !== OUT; }
  // Where someone following the player should head for when the two are in different rooms: the doorway on the way, or null.
  route(from, to) {
    if (!this.built) return null; const a = this.zone(from.x, from.y, from.z), b = this.zone(to.x, to.y, to.z); if (a === b) return null;
    let next = UP[a], rev = true; for (let z = b; z !== OUT; z = UP[z]) if (UP[z] === a) { next = z; rev = false; break; }
    const P = PORTALS.find(q => rev ? q[1] === a && q[0] === next : q[0] === a && q[1] === next); if (!P) return null;
    const nu = rev ? P[4] : P[2], nd = rev ? P[5] : P[3], fu = rev ? P[2] : P[4], fd = rev ? P[3] : P[5], [u, d] = this.uv(from.x, from.z);
    const ll = Math.hypot(fu - nu, fd - nd), al = ((u - nu) * (fu - nu) + (d - nd) * (fd - nd)) / ll, off = Math.abs((u - nu) * (fd - nd) - (d - nd) * (fu - nu)) / ll, past = Math.hypot(u - nu, d - nd) < 0.4 || (al > 0 && off < 0.4); return this.world(past ? fu : nu, past ? fd : nd, _o);
  }

  build() {
    const g = this.game, wd = g.world?.data; if (!wd) return; let poly = null; const T = wd.tile || 250;
    for (const t of wd.tiles) for (const b of t.b || []) if (b.id === 909921) { const ox = wd.min[0] + t.x * T, oz = wd.min[1] + t.z * T; poly = [ox + b.p[2] / 10, oz + b.p[3] / 10, ox + b.p[0] / 10, oz + b.p[1] / 10]; }
    if (!poly) return; const L = Math.hypot(poly[2] - poly[0], poly[3] - poly[1]); this.ox = poly[0]; this.oz = poly[1]; this.tx = (poly[2] - poly[0]) / L; this.tz = (poly[3] - poly[1]) / L; this.ix = this.tz; this.iz = -this.tx;
    // the frame's inward side must be the building's side: the map lists the outline either way round
    { let cx = 0, cz = 0, n = 0; for (const t of wd.tiles) for (const b of t.b || []) if (b.id === 909921) { const ox = wd.min[0] + t.x * T, oz = wd.min[1] + t.z * T; for (let i = 0; i < b.p.length; i += 2) { cx += ox + b.p[i] / 10; cz += oz + b.p[i + 1] / 10; n++; } } if ((cx / n - this.ox) * this.ix + (cz / n - this.oz) * this.iz < 0) { this.ix = -this.ix; this.iz = -this.iz; this.flip = true; } }
    this.len = L; const grp = this.group = new THREE.Group(); grp.position.set(this.ox, 0, this.oz); grp.rotation.y = Math.atan2(-this.tz, this.tx); if (this.flip) grp.scale.z = -1; grp.updateMatrixWorld(true);
    const Tx = textures(), self = this.self, lit = m => { m.onBeforeCompile = sh => { sh.uniforms.uSelf = self; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelf;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uSelf;'); }; return m; };
    const std = (map, rough, metal = 0, rep = 1, o = {}) => { let t = map; if (map && rep !== 1) { t = map.clone(); t.repeat.set(rep, rep); t.needsUpdate = true; } return lit(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: rough, metalness: metal, side: this.flip ? THREE.BackSide : THREE.FrontSide, ...o })); };
    const M = this.mats = { plaster: std(Tx.plaster, 0.93, 0, 0.6), paint: std(null, 0.5), wood: std(Tx.wood, 0.62), tile: std(Tx.tile, 0.22, 0, 1 / 0.6), fabric: std(Tx.fabric, 0.97, 0, 3), ceramic: std(null, 0.12), metal: std(null, 0.28, 0.9), mirror: std(null, 0.03, 1), art: std(Tx.art, 0.8),
      pane: new THREE.MeshStandardMaterial({ color: 0xcfe0e6, transparent: true, opacity: 0.1, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }), frost: new THREE.MeshStandardMaterial({ color: 0xf2f6f7, transparent: true, opacity: 0.82, roughness: 0.6, depthWrite: false, side: THREE.DoubleSide }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }) };
    const G = new Geo(); this.solids = []; this.furnish(G);
    for (const m of G.meshes(M)) grp.add(m);
    // the street door: a leaf hung on the left jamb, opening into the hall
    { const D = new Geo(), blue = '#1f3a5f', dark = '#182e4c'; D.box('paint', 0, 0.9, 0.01, 2.03, -0.022, 0.022, blue); for (const [y0, y1] of [[0.2, 0.86], [1.0, 1.84]]) for (const [a, b] of [[0.1, 0.41], [0.49, 0.8]]) for (const s of [-1, 1]) D.box('paint', a, b, y0, y1, s > 0 ? 0.022 : -0.03, s > 0 ? 0.03 : -0.022, dark);
      D.box('metal', 0.33, 0.57, 0.92, 0.97, -0.034, -0.022, '#c9a24a'); D.cyl('metal', 0.8, -0.05, 0.98, 1.04, 0.03, 0.03, '#c9a24a', 10); D.cyl('metal', 0.8, 0.05, 0.98, 1.04, 0.03, 0.03, '#c9a24a', 10); D.pic(10, 'd-', -0.031, 0.37, 0.53, 1.5, 1.62, 'art');
      const leaf = this.leaf = new THREE.Group(); leaf.position.set(0.325, 0, -0.2); for (const m of D.meshes(M)) leaf.add(m); grp.add(leaf); }
    // the telly's picture, switched on and off
    { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.6), new THREE.MeshBasicMaterial({ map: Tx.art, toneMapped: false, side: THREE.DoubleSide })); const uv = m.geometry.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, 0.75 + (uv.getX(i) * 0.98 + 0.01) / 4, 0.5 + (0.2 + uv.getY(i) * 0.58) / 4); m.position.set(5.7, FY + 0.96, -3.505); m.rotation.y = Math.PI; m.visible = false; this.screen = m; grp.add(m); }
    g.scene.add(grp);
    // collision: walls, floors, the stairs as a ramp, and the furniture
    const W = g.physics.world, body = this.body = W.createRigidBody(RAPIER.RigidBodyDesc.fixed()), q = grp.quaternion, v = new THREE.Vector3();
    for (const s of this.solids) { v.set((s[0] + s[1]) / 2, (s[2] + s[3]) / 2, -(s[4] + s[5]) / 2).applyMatrix4(grp.matrixWorld); W.createCollider(RAPIER.ColliderDesc.cuboid((s[1] - s[0]) / 2, (s[3] - s[2]) / 2, (s[5] - s[4]) / 2).setTranslation(v.x, v.y, v.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(s[6] ? GROUPS.ground : GROUPS.static).setFriction(0.8), body); }
    { const run = 3.8, len = Math.hypot(run, FY), phi = Math.atan2(FY, run), d0 = 1.5 - GOING / 2, qr = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), phi * (this.flip ? -1 : 1)).premultiply(q);
      v.set(0.8, FY / 2 - Math.cos(phi) * 0.1, -(d0 + run / 2) - Math.sin(phi) * 0.1).applyMatrix4(grp.matrixWorld); W.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.1, len / 2).setTranslation(v.x, v.y, v.z).setRotation({ x: qr.x, y: qr.y, z: qr.z, w: qr.w }).setCollisionGroups(GROUPS.ground).setFriction(1), body); }
    // lamps (they borrow street lights from the pool while the player is near) and the places things happen
    const pt = (u, y, d, i, range) => { const o = this.world(u, d, {}); return { x: o.x, y, z: o.z, i, range, c: 0xffe2bd }; };
    this.lights = [pt(3.9, FY + 1.95, 5.2, 7, 9), pt(0.8, 4.3, 3.0, 6, 9), pt(4.7, FY + 1.95, 1.9, 5, 8), pt(2.3, FY + 1.95, 1.9, 3, 6)];
    this.spots = { door: this.world(0.78, 0.1, {}), bed: this.world(4.45, 1.3, {}), tv: this.world(5.6, 4.35, {}), wardrobe: this.world(4.3, 2.6, {}), centre: this.world(3.4, 3.8, {}) };
    this.built = true;
  }

  // Everything in the flat. solid(...) also makes the thing something you walk into.
  furnish(G) {
    const S = this.solids, solid = (u0, u1, y0, y1, d0, d1, floor) => S.push([u0, u1, y0, y1, d0, d1, floor ? 1 : 0]), L = this.len;
    const WALL = '#ece7dc', CEIL = '#f4f2ec', WHITE = '#f3f1ec', OAK = '#b98d5c', FLOOR = '#a9825a', SAGE = '#5f7a6c';
    // ---- the building's own walls, floors and the half of it that stays shut
    solid(6.8, L, 0, 7.4, 0, 7.6); solid(0, 0.2, 0, 7.4, 0, 7.6); solid(0, 6.8, FY, 7.4, 7.35, 7.6); solid(0, 0.3, 0, 7.4, 0, 0.25); solid(1.25, 6.8, 0, 7.4, 0, 0.25); solid(0.3, 1.25, 2.06, 7.4, 0, 0.25);
    solid(1.5, 6.8, 0, FY, 0, 7.6, true); solid(0, 1.5, 0, FY, 5.18, 7.6, true); solid(0, 6.8, CY, CY + 0.25, 0, 7.6);
    solid(1.4, 1.5, 0, CY, 0.25, 5.3); solid(1.5, 1.9, FY, CY, 3.35, 3.45); solid(2.7, 3.95, FY, CY, 3.35, 3.45); solid(4.8, 6.7, FY, CY, 3.35, 3.45); solid(3.2, 3.3, FY, CY, 0.25, 3.35);
    // ---- linings: every wall face you can see from inside
    G.wall('plaster', 'd', 0.16, 0.25, 0.2, 1.4, 0, CY, WALL, [[0.31, 1.24, 0, 2.05]], 2);                                             // hall, front
    G.wall('tile', 'd', 0.16, 0.25, 1.5, 3.2, FY, CY, '#e9eef0', [[1.9, 2.85, 3.75, 4.95]]);                                           // bathroom, front
    G.wall('plaster', 'd', 0.16, 0.25, 3.3, 6.7, FY, CY, WALL, [[4.4, 5.35, 3.75, 4.95]], 2);                                          // bedroom, front
    G.wall('plaster', 'u', 0.1, 0.2, 0.25, 7.35, 0, CY, WALL, [], 2);                                                                  // north wall
    G.wall('plaster', 'd', 7.35, 7.44, 0.2, 6.7, FY, CY, WALL, [[3.6, 5.2, 3.9, 5.05]], 1);                                            // rear
    G.wall('plaster', 'u', 6.7, 6.8, 0.25, 7.35, FY, CY, WALL, [], 1);                                                                 // party wall
    G.wall('plaster', 'u', 1.4, 1.5, 0.25, 5.3, 0, CY, WALL, [], 1);                                                                   // stair wall
    G.box('paint', 1.5, 1.514, FY, FY + 0.1, 3.45, 5.3, WHITE, 'y-'); G.box('paint', 3.3, 6.7, FY, FY + 0.1, 3.336, 3.35, WHITE, 'y-');
    G.wall('plaster', 'd', 3.35, 3.45, 1.5, 6.7, FY, CY, WALL, [[1.9, 2.7, FY, FY + 2.02], [3.95, 4.8, FY, FY + 2.02]], 2);             // between front and back rooms
    G.wall('plaster', 'u', 3.2, 3.3, 0.25, 3.35, FY, CY, WALL, [], 2);                                                                 // bathroom | bedroom
    G.box('plaster', 0.2, 6.7, CY, CY + 0.03, 0.25, 7.35, CEIL, 'y+');                                                                 // ceiling
    // floors: tiles in the hall and the bathroom, boards in the living room, carpet in the bedroom
    G.box('tile', 0.2, 1.4, 0, 0.03, 0.25, 1.5, '#7f7a70', 'y-'); G.box('wood', 1.5, 6.7, FY - 0.03, FY, 3.45, 7.35, FLOOR, 'y-'); G.box('wood', 0.2, 1.5, FY - 0.03, FY, 5.3, 7.35, FLOOR, 'y-');
    G.box('fabric', 3.3, 6.7, FY - 0.03, FY, 0.25, 3.35, '#b3a691', 'y-'); G.box('tile', 1.5, 3.2, FY - 0.03, FY, 0.25, 3.35, '#aeb9bd', 'y-'); for (const [a, b] of [[1.9, 2.7], [3.95, 4.8]]) G.box('wood', a, b, FY - 0.03, FY + 0.004, 3.35, 3.45, '#8a6a48', 'y-');
    // ---- the stairs: boards, a runner, a rail on the wall
    for (let i = 0; i < 16; i++) { const d = 1.5 + i * GOING, y = (i + 1) * RISE; G.box('wood', 0.2, 1.4, i * RISE, y, d, d + GOING + 0.02, '#8a6a48', 'y-d+'); G.box('paint', 0.2, 1.4, i * RISE, y - 0.03, d - 0.002, d, WHITE, 'y-y+d+u+u-'); G.box('fabric', 0.45, 1.15, y, y + 0.012, d - 0.01, d + GOING, '#7a2f35', 'y-'); G.box('fabric', 0.45, 1.15, i * RISE, y, d - 0.014, d - 0.002, '#7a2f35', 'y-y+'); }
    G.beam('wood', [1.34, 0.95, 1.5], [1.34, 0.95 + FY, 5.3], 0.05, '#5d4630'); for (const t of [0.04, 0.5, 0.96]) G.beam('metal', [1.4, 0.95 + FY * t, 1.5 + 3.8 * t], [1.34, 0.95 + FY * t, 1.5 + 3.8 * t], 0.02, '#8b8f94');
    // ---- the hall: mat, coats, the door frame
    G.pic(11, 'y', 0.034, 0.45, 1.15, 0.36, 0.86); G.box('wood', 1.37, 1.4, 1.62, 1.72, 0.5, 1.3, '#5d4630');
    for (const [d, k, y0, w] of [[0.62, '#1c2f52', 0.85, 0.14], [0.9, '#b8323a', 1.12, 0.1], [1.17, '#3f6b4a', 0.9, 0.13]]) { G.box('fabric', 1.24, 1.37, y0, 1.68, d - w, d + w, k); G.cyl('metal', 1.36, d, 1.66, 1.7, 0.012, 0.012, '#8b8f94', 6); }
    for (const [a, b, y0, y1] of [[0.25, 0.31, 0, 2.11], [1.24, 1.3, 0, 2.11], [0.25, 1.3, 2.05, 2.11]]) G.box('paint', a, b, y0, y1, 0.25, 0.268, WHITE);
    G.cyl('glow', 0.8, 3.0, 4.34, 4.52, 0.13, 0.07, '#fff0cf', 14, false); G.beam('metal', [0.8, 4.52, 3.0], [0.8, CY, 3.0], 0.012, '#2a2a2a');
    // ---- windows: frame, glass, board and curtains on the inside of each opening
    const win = (wallD, a0, a1, y0, y1, frost, curt) => { const s = wallD < 1 ? 1 : -1, f0 = wallD < 1 ? 0.165 : 7.435, ff = f0 + s * 0.045, lo = Math.min(f0, ff), hi = Math.max(f0, ff), room = wallD < 1 ? 0.25 : 7.35;
      for (const [p, q, r0, r1] of [[a0, a0 + 0.05, y0, y1], [a1 - 0.05, a1, y0, y1], [a0, a1, y0, y0 + 0.05], [a0, a1, y1 - 0.05, y1], [(a0 + a1) / 2 - 0.02, (a0 + a1) / 2 + 0.02, y0, y1]]) G.box('paint', p, q, r0, r1, lo, hi, WHITE);
      G.quad(frost ? 'frost' : 'pane', [a0, y0, -(f0 + s * 0.02)], [a1, y0, -(f0 + s * 0.02)], [a1, y1, -(f0 + s * 0.02)], [a0, y1, -(f0 + s * 0.02)], [0, 0, s], '#ffffff');
      G.box('paint', a0 - 0.06, a1 + 0.06, y0 - 0.035, y0, Math.min(room, room + s * 0.13), Math.max(room, room + s * 0.13), WHITE);
      if (curt) { const c0 = Math.min(room + s * 0.03, room + s * 0.1), c1 = Math.max(room + s * 0.03, room + s * 0.1); for (const [p, q] of [[a0 - 0.22, a0 + 0.12], [a1 - 0.12, a1 + 0.22]]) for (let i = 0; i < 4; i++) { const w = (q - p) / 4; G.box('fabric', p + i * w, p + (i + 1) * w, y0 - 0.25, y1 + 0.12, c0 + (i & 1 ? 0.02 : 0), c1 + (i & 1 ? 0.02 : 0), i & 1 ? curt : shade(curt, 0.9)); }
        G.beam('metal', [a0 - 0.3, y1 + 0.14, room + s * 0.08], [a1 + 0.3, y1 + 0.14, room + s * 0.08], 0.025, '#3a3a3a'); } };
    win(0, 1.9, 2.85, 3.75, 4.95, true); win(0, 4.4, 5.35, 3.75, 4.95, false, '#8fa0b3'); win(7.6, 3.6, 5.2, 3.9, 5.05, false);
    // ---- doorways: architraves, and the two room doors standing open
    for (const [a, b] of [[1.9, 2.7], [3.95, 4.8]]) for (const d of [3.332, 3.45]) { G.box('paint', a - 0.07, a, FY, FY + 2.09, d, d + 0.018, WHITE); G.box('paint', b, b + 0.07, FY, FY + 2.09, d, d + 0.018, WHITE); G.box('paint', a - 0.07, b + 0.07, FY + 2.02, FY + 2.09, d, d + 0.018, WHITE); }
    G.box('paint', 1.905, 1.945, FY + 0.01, FY + 2.0, 2.56, 3.34, WHITE); G.cyl('metal', 1.97, 2.64, FY + 0.98, FY + 1.02, 0.022, 0.022, '#9aa0a6', 8); G.box('paint', 4.755, 4.795, FY + 0.01, FY + 2.0, 2.5, 3.34, WHITE); G.cyl('metal', 4.73, 2.58, FY + 0.98, FY + 1.02, 0.022, 0.022, '#9aa0a6', 8);
    // ---- kitchen along the back wall
    G.box('paint', 2.4, 6.05, FY + 0.1, FY + 0.86, 6.77, 7.35, SAGE, 'y-'); G.box('paint', 2.42, 6.03, FY, FY + 0.1, 6.83, 7.35, '#2c2c2c', 'y-'); solid(2.4, 6.72, FY, FY + 0.9, 6.75, 7.35);
    for (let u = 2.4; u < 6.0; u += 0.6083) { G.box('paint', u + 0.012, u + 0.596, FY + 0.13, FY + 0.84, 6.752, 6.77, shade(SAGE, 1.08)); G.box('metal', u + 0.5, u + 0.52, FY + 0.5, FY + 0.72, 6.73, 6.752, '#b9bcc0'); }
    G.box('wood', 2.38, 6.07, FY + 0.86, FY + 0.9, 6.72, 7.35, OAK); G.box('tile', 2.4, 6.7, FY + 0.9, FY + 1.45, 7.338, 7.35, '#eef1ef');
    G.box('metal', 4.0, 4.8, FY + 0.9, FY + 0.906, 6.84, 7.26, '#c5c8cc'); G.box('ceramic', 4.06, 4.74, FY + 0.906, FY + 0.908, 6.9, 7.2, '#8d9296'); G.beam('metal', [4.4, FY + 0.9, 7.28], [4.4, FY + 1.16, 7.28], 0.03, '#d5d8dc'); G.beam('metal', [4.4, FY + 1.15, 7.29], [4.4, FY + 1.15, 7.1], 0.026, '#d5d8dc');
    G.box('ceramic', 2.68, 3.3, FY + 0.9, FY + 0.908, 6.84, 7.26, '#141518'); for (const [u, d] of [[2.84, 6.95], [3.14, 6.95], [2.84, 7.15], [3.14, 7.15]]) G.cyl('ceramic', u, d, FY + 0.908, FY + 0.911, 0.085, 0.085, '#2d2f34', 16);
    G.box('ceramic', 2.7, 3.28, FY + 0.2, FY + 0.8, 6.74, 6.752, '#15171a'); G.box('metal', 2.74, 3.24, FY + 0.72, FY + 0.745, 6.71, 6.74, '#c5c8cc');
    for (const [a, b] of [[2.4, 3.5], [5.3, 6.05]]) { G.box('paint', a, b, FY + 1.5, FY + 2.2, 7.03, 7.35, SAGE); for (let u = a; u < b - 0.1; u += (b - a) / Math.round((b - a) / 0.5)) G.box('metal', u + 0.04, u + 0.06, FY + 1.54, FY + 1.7, 7.01, 7.03, '#b9bcc0'); }
    G.box('ceramic', 6.1, 6.7, FY, FY + 1.85, 6.72, 7.35, '#d9dde0'); G.box('paint', 6.1, 6.7, FY + 1.1, FY + 1.112, 6.716, 6.72, '#8b9095'); G.box('metal', 6.15, 6.17, FY + 1.2, FY + 1.6, 6.69, 6.72, '#aeb2b6'); G.box('metal', 6.15, 6.17, FY + 0.6, FY + 1.0, 6.69, 6.72, '#aeb2b6'); solid(6.1, 6.7, FY, FY + 1.85, 6.72, 7.35);
    G.pic(0, 'd-', 6.714, 6.28, 6.6, FY + 1.3, FY + 1.62); G.pic(8, 'd-', 7.336, 5.45, 5.75, FY + 1.02, FY + 1.36);
    G.cyl('metal', 5.6, 7.1, FY + 0.9, FY + 1.1, 0.085, 0.07, '#c9ccd0', 14); G.cyl('ceramic', 5.6, 7.1, FY + 1.1, FY + 1.12, 0.04, 0.03, '#1b1b1b', 8); G.box('ceramic', 5.9, 6.02, FY + 0.9, FY + 1.08, 6.95, 7.2, '#e9e6de');
    for (const [u, k] of [[3.62, '#d98c5f'], [3.74, '#7fb5c9'], [3.86, '#e9d48a']]) G.cyl('ceramic', u, 7.2, FY + 0.9, FY + 0.99, 0.04, 0.045, k, 10); G.cyl('ceramic', 5.25, 7.12, FY + 0.9, FY + 1.12, 0.06, 0.06, '#4c7a4a', 10); G.cyl('ceramic', 5.25, 7.12, FY + 1.12, FY + 1.3, 0.11, 0.02, '#3f7f45', 8);
    // ---- table and two chairs, with KidA's drawing on it
    G.box('wood', 2.0, 2.9, FY + 0.71, FY + 0.75, 4.55, 5.35, OAK); for (const [u, d] of [[2.06, 4.61], [2.84, 4.61], [2.06, 5.29], [2.84, 5.29]]) G.box('wood', u - 0.03, u + 0.03, FY, FY + 0.71, d - 0.03, d + 0.03, shade(OAK, 0.85), 'y-y+'); solid(2.0, 2.9, FY, FY + 0.75, 4.55, 5.35);
    const chair = (u0, u1, back) => { G.box('wood', u0, u1, FY + 0.42, FY + 0.46, 4.74, 5.16, '#d7d2c6'); for (const u of [u0 + 0.03, u1 - 0.03]) for (const d of [4.77, 5.13]) G.box('wood', u - 0.02, u + 0.02, FY, FY + 0.42, d - 0.02, d + 0.02, '#d7d2c6', 'y-y+'); const b = back > 0 ? u1 - 0.04 : u0; G.box('wood', b, b + 0.04, FY + 0.46, FY + 0.9, 4.74, 5.16, '#d7d2c6'); solid(u0, u1, FY, FY + 0.9, 4.74, 5.16); };
    chair(1.56, 1.98, -1); chair(2.92, 3.34, 1); G.pic(1, 'y', FY + 0.752, 2.22, 2.52, 4.76, 5.06); for (const [i, k] of ['#e8474c', '#4b8fe0', '#f6d23a', '#58b85c'].entries()) G.beam('paint', [2.58 + i * 0.03, FY + 0.756, 4.8], [2.66 + i * 0.03, FY + 0.756, 4.88 + i * 0.01], 0.012, k);
    G.cyl('ceramic', 2.55, 5.18, FY + 0.75, FY + 0.81, 0.07, 0.13, '#e9e6de', 14); for (const [u, d, k] of [[2.52, 5.16, '#d9502f'], [2.6, 5.2, '#e0a82e'], [2.55, 5.23, '#7fae3f']]) G.cyl('ceramic', u, d, FY + 0.8, FY + 0.86, 0.04, 0.03, k, 8);
    // ---- sofa, rug, telly, books
    const SOFA = '#52647a'; G.box('fabric', 4.45, 6.55, FY + 0.1, FY + 0.4, 5.0, 5.85, SOFA); G.box('fabric', 4.45, 6.55, FY + 0.4, FY + 0.86, 5.65, 5.85, SOFA); for (const u of [4.45, 6.37]) G.box('fabric', u, u + 0.18, FY + 0.4, FY + 0.62, 5.0, 5.65, SOFA);
    for (let i = 0; i < 3; i++) { const u = 4.64 + i * 0.578; G.box('fabric', u + 0.01, u + 0.568, FY + 0.4, FY + 0.5, 5.02, 5.64, shade(SOFA, 1.12)); G.box('fabric', u + 0.01, u + 0.568, FY + 0.5, FY + 0.82, 5.5, 5.66, shade(SOFA, 1.08)); }
    G.box('fabric', 4.68, 5.0, FY + 0.5, FY + 0.8, 5.36, 5.5, '#d9a233'); G.box('fabric', 6.0, 6.32, FY + 0.5, FY + 0.8, 5.36, 5.5, '#b8433f'); for (const u of [4.5, 6.46]) for (const d of [5.05, 5.8]) G.cyl('wood', u, d, FY, FY + 0.1, 0.025, 0.03, '#3a2c20', 6); solid(4.45, 6.55, FY, FY + 0.86, 5.0, 5.85);
    G.pic(5, 'y', FY + 0.006, 4.2, 6.6, 3.72, 4.98);
    G.box('wood', 4.95, 6.45, FY + 0.06, FY + 0.42, 3.45, 3.85, '#6b5138'); for (const u of [5.0, 6.36]) G.box('wood', u, u + 0.04, FY, FY + 0.06, 3.5, 3.8, '#2a2019'); G.box('paint', 5.45, 5.47, FY + 0.09, FY + 0.39, 3.85, 3.853, '#3d2e20'); G.box('paint', 5.95, 5.97, FY + 0.09, FY + 0.39, 3.85, 3.853, '#3d2e20'); solid(4.95, 6.45, FY, FY + 0.42, 3.45, 3.85);
    G.box('ceramic', 5.1, 6.3, FY + 0.62, FY + 1.3, 3.47, 3.5, '#0a0b0d'); G.box('ceramic', 5.55, 5.85, FY + 0.42, FY + 0.44, 3.52, 3.72, '#15171a'); G.box('ceramic', 5.67, 5.73, FY + 0.44, FY + 0.62, 3.5, 3.54, '#15171a');
    G.box('wood', 6.42, 6.7, FY, FY + 1.85, 3.95, 4.95, '#6b5138', 'u-'); for (let i = 0; i < 5; i++) { const y = FY + 0.08 + i * 0.36; G.box('wood', 6.44, 6.7, y, y + 0.025, 3.97, 4.93, '#5a4430'); if (i < 4) G.pic(4, 'u-', 6.5, 3.99, 4.91, y + 0.025, y + 0.3); } G.box('paint', 6.5, 6.7, FY + 0.08, FY + 1.82, 3.97, 4.93, '#241c15', 'u+d+d-y+y-'); solid(6.42, 6.7, FY, FY + 1.85, 3.95, 4.95);
    G.cyl('ceramic', 6.55, 4.1, FY + 1.85, FY + 2.02, 0.07, 0.09, '#c7693a', 10); G.cyl('ceramic', 6.55, 4.1, FY + 2.02, FY + 2.24, 0.12, 0.02, '#3f7f45', 8);
    // ---- radiator, pictures, the clock, the lamps
    G.box('paint', 2.85, 3.8, FY + 0.14, FY + 0.72, 3.47, 3.53, '#f1f0ec'); for (let u = 2.9; u < 3.78; u += 0.075) G.box('paint', u, u + 0.045, FY + 0.16, FY + 0.7, 3.53, 3.545, '#e4e3df', 'd+');
    const frame = (cell, side, at, a0, a1, y0, y1, k = '#2a2420') => { const o = side === 'u+' || side === 'd+' ? 0.02 : -0.02, f = 0.03; if (side[0] === 'u') G.box('wood', Math.min(at, at + o), Math.max(at, at + o), y0 - f, y1 + f, a0 - f, a1 + f, k); else G.box('wood', a0 - f, a1 + f, y0 - f, y1 + f, Math.min(at, at + o), Math.max(at, at + o), k); G.pic(cell, side, at + o * 1.08, a0, a1, y0, y1); };
    frame(2, 'd+', 3.45, 2.95, 3.7, FY + 1.15, FY + 1.75); frame(1, 'u+', 0.2, 6.0, 6.5, FY + 1.25, FY + 1.75, '#d9c7a0'); G.pic(3, 'u-', 6.69, 5.55, 5.95, FY + 1.55, FY + 1.95);
    for (const [u, d] of [[3.9, 5.2], [4.7, 1.9]]) { G.cyl('glow', u, d, FY + 1.86, FY + 2.06, 0.2, 0.1, '#ffedc8', 16, false); G.beam('metal', [u, FY + 2.06, d], [u, CY, d], 0.012, '#2a2a2a'); }
    G.cyl('ceramic', 2.35, 1.9, FY + 2.22, CY, 0.16, 0.13, '#f6f3ea', 14, false);
    // ---- bedroom: the big bed, KidA's bed, BabyC's cot, wardrobe
    G.box('wood', 4.7, 6.66, FY + 0.08, FY + 0.3, 0.5, 2.0, '#6b5138'); G.box('fabric', 4.74, 6.62, FY + 0.3, FY + 0.5, 0.53, 1.97, '#f1efe9'); G.box('fabric', 4.72, 6.16, FY + 0.47, FY + 0.56, 0.49, 2.01, '#6f8296'); G.box('fabric', 6.16, 6.3, FY + 0.5, FY + 0.565, 0.5, 2.0, '#f6f5f1');
    for (const d of [0.6, 1.3]) G.box('fabric', 6.26, 6.6, FY + 0.5, FY + 0.63, d, d + 0.6, '#fbfaf7'); G.box('fabric', 6.62, 6.7, FY + 0.15, FY + 1.15, 0.45, 2.05, '#857a6e'); solid(4.7, 6.7, FY, FY + 0.56, 0.5, 2.0);
    G.box('wood', 6.3, 6.7, FY, FY + 0.5, 2.08, 2.46, '#6b5138'); G.cyl('ceramic', 6.5, 2.27, FY + 0.5, FY + 0.72, 0.05, 0.03, '#c7c2b6', 10); G.cyl('glow', 6.5, 2.27, FY + 0.72, FY + 0.9, 0.11, 0.07, '#ffe9c0', 12, false); solid(6.3, 6.7, FY, FY + 0.5, 2.08, 2.46);
    G.box('paint', 5.3, 6.7, FY + 0.06, FY + 0.26, 2.62, 3.33, '#f7f5f0'); G.box('fabric', 5.33, 6.67, FY + 0.26, FY + 0.38, 2.65, 3.3, '#fbfaf7'); G.box('fabric', 5.32, 6.2, FY + 0.36, FY + 0.43, 2.63, 3.32, '#f6c1d6', 'y+'); G.pic(6, 'y', FY + 0.431, 5.32, 6.2, 2.63, 3.32); G.box('fabric', 6.28, 6.62, FY + 0.38, FY + 0.47, 2.72, 3.22, '#fbe3ec'); G.box('paint', 6.66, 6.7, FY + 0.06, FY + 0.7, 2.62, 3.33, '#f7f5f0'); solid(5.3, 6.7, FY, FY + 0.45, 2.62, 3.33);
    { const u = 6.12, d = 2.98, y = FY + 0.47; G.box('fabric', u - 0.09, u + 0.09, y + 0.05, y + 0.17, d - 0.06, d + 0.06, '#ffffff'); for (const [a, b] of [[-0.07, -0.04], [0.07, -0.04], [-0.07, 0.04], [0.07, 0.04]]) G.box('fabric', u + a - 0.02, u + a + 0.02, y, y + 0.06, d + b - 0.02, d + b + 0.02, '#ffffff'); G.box('fabric', u - 0.17, u - 0.07, y + 0.14, y + 0.25, d - 0.045, d + 0.045, '#ffffff'); G.cyl('ceramic', u - 0.13, d, y + 0.25, y + 0.34, 0.016, 0.001, '#f2b62c', 6, false); G.box('fabric', u - 0.08, u - 0.04, y + 0.12, y + 0.26, d - 0.02, d + 0.02, '#d86bd0'); G.box('fabric', u + 0.09, u + 0.12, y + 0.04, y + 0.17, d - 0.015, d + 0.015, '#58b0e0'); }   // her unicorn
    G.pic(0, 'd-', 3.33, 5.7, 6.3, FY + 1.2, FY + 1.8); G.box('paint', 4.86, 5.24, FY, FY + 0.34, 2.92, 3.3, '#e58fb1'); G.box('paint', 4.85, 5.25, FY + 0.34, FY + 0.37, 2.91, 3.31, '#d9749c'); solid(4.85, 5.25, FY, FY + 0.37, 2.91, 3.31);
    { const u0 = 3.42, u1 = 4.58, d0 = 0.3, d1 = 0.95, y0 = FY, W2 = '#f4f2ec'; for (const u of [u0, u1 - 0.04]) for (const d of [d0, d1 - 0.04]) G.box('paint', u, u + 0.04, y0, y0 + 0.92, d, d + 0.04, W2); for (const d of [d0, d1 - 0.03]) { G.box('paint', u0, u1, y0 + 0.88, y0 + 0.92, d, d + 0.03, W2); G.box('paint', u0, u1, y0 + 0.3, y0 + 0.34, d, d + 0.03, W2); for (let u = u0 + 0.1; u < u1 - 0.05; u += 0.085) G.box('paint', u, u + 0.018, y0 + 0.34, y0 + 0.88, d + 0.006, d + 0.024, W2, 'y+y-'); }
      for (const u of [u0, u1 - 0.03]) { G.box('paint', u, u + 0.03, y0 + 0.88, y0 + 0.92, d0, d1, W2); for (let d = d0 + 0.1; d < d1 - 0.05; d += 0.085) G.box('paint', u + 0.006, u + 0.024, y0 + 0.34, y0 + 0.88, d, d + 0.018, W2, 'y+y-'); }
      G.box('fabric', u0 + 0.04, u1 - 0.04, y0 + 0.34, y0 + 0.44, d0 + 0.03, d1 - 0.03, '#fbfaf7'); G.box('fabric', u0 + 0.3, u1 - 0.06, y0 + 0.44, y0 + 0.47, d0 + 0.04, d1 - 0.04, '#9cc3df'); G.box('fabric', u0 + 0.1, u0 + 0.24, y0 + 0.44, y0 + 0.58, d0 + 0.25, d0 + 0.39, '#a8794a'); G.box('fabric', u0 + 0.12, u0 + 0.22, y0 + 0.58, y0 + 0.68, d0 + 0.27, d0 + 0.37, '#a8794a'); solid(u0, u1, FY, FY + 0.92, d0, d1); }
    G.box('paint', 3.3, 3.9, FY, FY + 2.0, 1.9, 3.3, '#e6e0d3'); G.box('paint', 3.9, 3.905, FY + 0.05, FY + 1.97, 2.595, 2.605, '#8d877b'); for (const d of [2.5, 2.7]) G.box('metal', 3.9, 3.925, FY + 0.95, FY + 1.15, d - 0.01, d + 0.01, '#9aa0a6'); solid(3.3, 3.9, FY, FY + 2.0, 1.9, 3.3);
    // ---- bathroom: bath under the window with a screen, toilet, basin and mirror, towels
    const TL = '#e9eef0'; for (const [ax, t0, t1, a0, a1] of [['u', 1.5, 1.512, 0.25, 3.35], ['u', 3.188, 3.2, 0.25, 3.35]]) G.wall('tile', ax, t0, t1, a0, a1, FY, FY + 1.5, TL); G.wall('tile', 'd', 3.338, 3.35, 1.5, 3.2, FY, FY + 1.5, TL, [[1.83, 2.77, FY, FY + 2.1]]);
    G.box('ceramic', 1.5, 3.2, FY, FY + 0.56, 0.25, 1.0, '#f4f5f3'); G.box('ceramic', 1.58, 3.12, FY + 0.5, FY + 0.563, 0.33, 0.92, '#c9d6da', 'y-'); G.beam('metal', [1.62, FY + 0.56, 0.62], [1.62, FY + 0.72, 0.62], 0.035, '#d5d8dc'); G.beam('metal', [1.62, FY + 0.7, 0.62], [1.76, FY + 0.7, 0.62], 0.03, '#d5d8dc'); solid(1.5, 3.2, FY, FY + 0.56, 0.25, 1.0);
    G.box('pane', 2.3, 2.31, FY + 0.56, FY + 2.0, 0.28, 1.0, '#ffffff'); G.beam('metal', [1.56, FY + 1.1, 0.4], [1.56, FY + 2.05, 0.4], 0.022, '#d5d8dc'); G.beam('metal', [1.56, FY + 2.04, 0.4], [1.8, FY + 2.0, 0.55], 0.02, '#d5d8dc'); G.cyl('metal', 1.82, 0.56, FY + 1.96, FY + 1.99, 0.07, 0.07, '#d5d8dc', 12);
    G.box('ceramic', 1.512, 1.7, FY + 0.42, FY + 0.82, 1.52, 1.98, '#f4f5f3'); G.cyl('ceramic', 1.93, 1.75, FY, FY + 0.4, 0.13, 0.2, '#f4f5f3', 16); G.cyl('ceramic', 1.93, 1.75, FY + 0.4, FY + 0.43, 0.21, 0.21, '#fbfbfa', 16); G.box('metal', 1.56, 1.64, FY + 0.82, FY + 0.83, 1.71, 1.79, '#d5d8dc'); solid(1.5, 2.15, FY, FY + 0.82, 1.52, 1.98);
    G.box('ceramic', 2.78, 3.188, FY + 0.74, FY + 0.88, 1.42, 1.98, '#f4f5f3'); G.box('ceramic', 2.84, 3.14, FY + 0.87, FY + 0.883, 1.5, 1.9, '#cfd9dc', 'y-'); G.cyl('ceramic', 3.02, 1.7, FY, FY + 0.74, 0.08, 0.1, '#f4f5f3', 12); G.beam('metal', [3.12, FY + 0.88, 1.7], [3.12, FY + 1.0, 1.7], 0.028, '#d5d8dc'); G.beam('metal', [3.12, FY + 0.99, 1.7], [3.0, FY + 0.97, 1.7], 0.024, '#d5d8dc'); solid(2.78, 3.2, FY, FY + 0.88, 1.42, 1.98);
    G.box('wood', 3.16, 3.188, FY + 1.12, FY + 1.86, 1.4, 2.0, '#d7d2c6'); G.quad('mirror', [3.158, FY + 1.15, -1.97], [3.158, FY + 1.15, -1.43], [3.158, FY + 1.83, -1.43], [3.158, FY + 1.83, -1.97], [-1, 0, 0], '#e8eef2');
    G.beam('metal', [3.16, FY + 1.05, 2.4], [3.16, FY + 1.05, 3.1], 0.02, '#d5d8dc'); G.pic(9, 'u-', 3.14, 2.45, 3.05, FY + 0.5, FY + 1.06); G.box('fabric', 3.14, 3.17, FY + 0.5, FY + 1.07, 2.45, 3.05, '#d9e6ea', 'u-'); G.pic(9, 'y', FY + 0.008, 2.0, 2.75, 1.12, 1.6);
    G.cyl('ceramic', 1.62, 3.2, FY, FY + 0.3, 0.1, 0.1, '#f4f5f3', 10); G.cyl('fabric', 1.62, 3.2, FY + 0.3, FY + 0.33, 0.08, 0.08, '#b9c9d0', 10);
  }

  setTv(on) { this.tv = on; if (this.screen) this.screen.visible = on; }

  update(dt) {
    if (!this.built) return; const g = this.game, p = g.player, env = g.env, cam = g.camera.position; this.quiet = Math.max(0, this.quiet - dt);
    const dC = Math.hypot(p.pos.x - this.spots.centre.x, p.pos.z - this.spots.centre.z), near = dC < 45; this.group.visible = near || Math.hypot(cam.x - this.spots.centre.x, cam.z - this.spots.centre.z) < 120;
    if (near !== this.near) { this.near = near; env.roomLights = near ? this.lights : null; env.lampTimer = 0; }
    const z = p.state === 'foot' || p.state === 'ko' ? this.zone(p.pos.x, p.pos.y, p.pos.z) : OUT, was = this.in; this.in = z !== OUT; this.zoneNow = z;
    env.indoors = this.zone(cam.x, cam.y, cam.z) !== OUT; this.self.value = damp(this.self.value, 0.1 + 0.16 * (env.night || 0) + (g.quality?.lights ? 0 : 0.3), 2, dt);
    if (this.in !== was) g.ui.toast?.(this.in ? 'The Spare Room, Flower Hill' : 'Flower Hill', 'info');
    // the street door opens for anyone of the household who comes up to it, from either side
    const D = this.spots.door; let want = p.state === 'foot' && Math.hypot(p.pos.x - D.x, p.pos.z - D.z) < 1.9 && p.pos.y < 1.2; for (const f of g.family || []) if (f.active && f.onFoot && Math.hypot(f.pos.x - D.x, f.pos.z - D.z) < 1.5 && f.pos.y < 1.2) want = true;
    if (want !== this.doorOpen) { this.doorOpen = want; if (near) g.audio.playOneShot(want ? 'door_open' : 'door_close', { position: { x: D.x, y: 1, z: D.z }, volume: 0.6, pitch: 0.85 }); }
    this.doorA = damp(this.doorA, this.doorOpen ? 1.48 : 0, this.doorOpen ? 7 : 4, dt); this.leaf.rotation.y = this.doorA;
    // things to do at home
    if (!this.in || p.state !== 'foot' || g.inputBlocked || g.hud.prompt || this.quiet > 0) return;
    const use = text => { g.hud.prompt = text; if (!g.input.pressed('KeyE')) return false; g.input.justPressed.delete('KeyE'); this.quiet = 0.4; return true; };
    if (z === BED && Math.hypot(p.pos.x - this.spots.wardrobe.x, p.pos.z - this.spots.wardrobe.z) < 0.8) { if (use('E Change clothes')) g.rooms?.wardrobe(null, 'The wardrobe. Half of it is yours.'); }
    else if (z === BED && Math.hypot(p.pos.x - this.spots.bed.x, p.pos.z - this.spots.bed.z) < 1.3) { if (use('E Rest or save')) g.activities?.safehouse?.(); }
    else if (z === LIV && Math.hypot(p.pos.x - this.spots.tv.x, p.pos.z - this.spots.tv.z) < 1.2) { if (use(this.tv ? 'E Telly off' : 'E Telly on')) { this.setTv(!this.tv); g.audio.playOneShot('ui_select', { volume: 0.4 }); } }
  }
}
const _o = {};
export function shade(hex, k) { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); }
