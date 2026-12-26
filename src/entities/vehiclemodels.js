// Vehicle types, their handling, and the visuals. Detailed bodies come from vehicleassets.js; the procedural bodies below are the fallback.
// Model space: origin on the ground under the car's centre, +Z forward, +X left, +Y up (right-hand-drive: driver sits at -X).
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { vehicleAsset, vehicleMaterials, vehiclePaintMap, tunePaint, liveryGeometry } from './vehicleassets.js';
import { mulberry32, pick, smoothstep, lerp } from '../core/util.js';

// ---------- specifications (appearance + handling) ----------
export const VEHICLES = {
  // handling: slip = slip angle (rad) of peak tyre grip (small = sharp), lat = sideways grip against braking grip (0.9 if not given),
  // bal = rear grip against front (>1 understeers),
  // tc = how much wheelspin traction control lets through in a bend, lift = lift-off oversteer on rear-drive cars, esc = strength of the yaw steadying in a slide (2.2 if not given), relax = tyre lag (m). roll now scales the visible body lean.
  hatch:   { name: 'Tolka Spark',        cat: 'Small hatchback', len: 3.95, wid: 1.72, hgt: 1.48, wb: 2.50, wheelR: 0.30, clr: 0.17, hood: 0.80, hoodH: 0.72, belt: 0.93, rear: 'hatch',  mass: 1050, t100: 12.5, vmax: 168, drive: 'fwd', mu: 1.18, steer: 0.62, steerRate: 4.2, k: 1.7, damp: 0.42, travel: 0.16, roll: 0.55, brake: 1.0, wet: 0.72, slip: 0.125, bal: 1.05, tc: 0, relax: 0.4, engine: 'small', value: 6500 },
  saloon:  { name: 'Slaney Avenir',      cat: 'Family saloon',   len: 4.66, wid: 1.82, hgt: 1.45, wb: 2.74, wheelR: 0.32, clr: 0.16, hood: 1.05, hoodH: 0.74, belt: 0.95, rear: 'saloon', mass: 1420, t100: 9.8,  vmax: 205, drive: 'fwd', mu: 1.20, steer: 0.56, steerRate: 3.6, k: 1.6, damp: 0.42, travel: 0.17, roll: 0.55, brake: 1.0, wet: 0.74, slip: 0.13, bal: 1.05, tc: 0, relax: 0.45, engine: 'saloon', value: 14000 },
  estate:  { name: 'Erne Tourer',        cat: 'Estate car',      len: 4.78, wid: 1.83, hgt: 1.49, wb: 2.78, wheelR: 0.32, clr: 0.16, hood: 1.02, hoodH: 0.74, belt: 0.95, rear: 'estate', mass: 1560, t100: 10.4, vmax: 198, drive: 'fwd', mu: 1.17, steer: 0.54, steerRate: 3.3, k: 1.5, damp: 0.4,  travel: 0.18, roll: 0.6,  brake: 0.95, wet: 0.74, slip: 0.135, bal: 1.06, tc: 0, relax: 0.5, engine: 'diesel', value: 16000 },
  van:     { name: 'Brosna Carrier',     cat: 'Small van',       len: 4.85, wid: 1.94, hgt: 1.96, wb: 3.00, wheelR: 0.33, clr: 0.19, hood: 0.62, hoodH: 0.98, belt: 1.12, rear: 'van',    mass: 1950, t100: 15.5, vmax: 152, drive: 'fwd', mu: 1.05, steer: 0.5,  steerRate: 2.5, k: 1.5, damp: 0.38, travel: 0.19, roll: 0.82, brake: 0.8,  wet: 0.68, slip: 0.155, lat: 0.86, bal: 1.07, tc: 0, relax: 0.7, engine: 'van', value: 12000 },
  suv:     { name: 'Corrib Terrain',     cat: 'SUV',             len: 4.62, wid: 1.90, hgt: 1.69, wb: 2.72, wheelR: 0.36, clr: 0.22, hood: 0.98, hoodH: 0.93, belt: 1.10, rear: 'suv',    mass: 1850, t100: 9.4,  vmax: 196, drive: 'awd', mu: 1.15, steer: 0.52, steerRate: 3.0, k: 1.45, damp: 0.4, travel: 0.22, roll: 0.78, brake: 0.92, wet: 0.86, slip: 0.15, bal: 1.04, tc: 0.03, relax: 0.6, engine: 'suv', value: 28000 },
  fourx4:  { name: 'Moy Ranger 4x4',     cat: 'Four-wheel drive', len: 4.86, wid: 1.94, hgt: 1.90, wb: 2.90, wheelR: 0.40, clr: 0.27, hood: 1.08, hoodH: 1.08, belt: 1.22, rear: 'box',    mass: 2250, t100: 13.5, vmax: 150, drive: 'awd', mu: 1.10, steer: 0.5,  steerRate: 2.4, k: 1.25, damp: 0.36, travel: 0.28, roll: 0.9,  brake: 0.82, wet: 0.92, slip: 0.165, lat: 0.88, bal: 1.05, tc: 0.03, relax: 0.7, engine: 'diesel', value: 24000 },
  luxury:  { name: 'Liffey Regent',      cat: 'Luxury car',      len: 5.08, wid: 1.90, hgt: 1.47, wb: 3.05, wheelR: 0.34, clr: 0.15, hood: 1.28, hoodH: 0.76, belt: 0.97, rear: 'saloon', mass: 1980, t100: 6.4,  vmax: 245, drive: 'rwd', mu: 1.26, steer: 0.5,  steerRate: 3.0, k: 1.35, damp: 0.46, travel: 0.18, roll: 0.5,  brake: 1.1,  wet: 0.74, slip: 0.125, lat: 0.92, bal: 1.03, tc: 0.28, lift: 0.12, esc: 1.9, relax: 0.45, engine: 'v6', value: 65000 },
  sports:  { name: 'Shannon GT-S',       cat: 'Sports car',      len: 4.42, wid: 1.92, hgt: 1.26, wb: 2.60, wheelR: 0.34, clr: 0.12, hood: 1.22, hoodH: 0.62, belt: 0.82, rear: 'coupe',  mass: 1360, t100: 4.3,  vmax: 272, drive: 'rwd', mu: 1.46, steer: 0.6,  steerRate: 5.2, k: 2.6, damp: 0.5,  travel: 0.11, roll: 0.3,  brake: 1.3,  wet: 0.6,  slip: 0.095, lat: 1.0, bal: 1.02, tc: 0.5, lift: 0.18, esc: 1.5, relax: 0.3, engine: 'sport', value: 85000 },
  police:  { name: 'Slaney Interceptor', cat: 'Garda car',       len: 4.70, wid: 1.83, hgt: 1.46, wb: 2.76, wheelR: 0.33, clr: 0.16, hood: 1.05, hoodH: 0.75, belt: 0.95, rear: 'estate', mass: 1600, t100: 6.3,  vmax: 232, drive: 'awd', mu: 1.34, steer: 0.58, steerRate: 4.2, k: 1.9, damp: 0.46, travel: 0.15, roll: 0.45, brake: 1.2,  wet: 0.84, slip: 0.11, lat: 0.96, bal: 1.04, tc: 0.05, relax: 0.35, engine: 'v6', value: 0, police: true },
  citycar: { name: 'Nore Pico',          cat: 'City car',        len: 3.55, wid: 1.60, hgt: 1.52, wb: 2.30, wheelR: 0.285, clr: 0.18, hood: 0.72, hoodH: 0.76, belt: 0.92, rear: 'suv',   mass: 880,  t100: 14.5, vmax: 152, drive: 'fwd', mu: 1.13, steer: 0.66, steerRate: 4.4, k: 1.65, damp: 0.4, travel: 0.16, roll: 0.72, brake: 0.95, wet: 0.72, slip: 0.13, bal: 1.06, tc: 0, relax: 0.4, engine: 'small', value: 3500 },
  // The player's own car: a compact electric crossover, modelled for this game with no maker's name or badge. Not in traffic: there is only the one.
  // electric: one gear, no idle, a battery in place of a tank (kWh, see TANKS in vehicle.js) and a motor in place of an engine (audio.js).
  eqb:     { name: 'Tara Volta',         cat: 'Electric SUV',    len: 4.68, wid: 1.83, hgt: 1.70, wb: 2.83, wheelR: 0.36, clr: 0.17, hood: 0.95, hoodH: 0.95, belt: 1.12, rear: 'suv',    mass: 2105, t100: 7.7,  vmax: 168, drive: 'awd', mu: 1.2,  steer: 0.53, steerRate: 3.2, k: 1.5,  damp: 0.42, travel: 0.2,  roll: 0.6,  brake: 1.0,  wet: 0.86, slip: 0.14, bal: 1.04, tc: 0.02, relax: 0.55, engine: 'electric', electric: true, value: 54000 },
  // big: kept to the wider roads and never put in a parking bay.  paints: colours used instead of PAINTS
  tractor: { name: 'Boyne Drover',       cat: 'Farm tractor',    len: 4.58, wid: 2.23, hgt: 2.90, wb: 2.56, wheelR: 0.56, clr: 0.46, hood: 1.70, hoodH: 1.40, belt: 1.53, rear: 'box',    mass: 4600, t100: 34,   vmax: 46,  drive: 'awd', mu: 0.95, steer: 0.62, steerRate: 1.7, k: 1.7, damp: 0.5,  travel: 0.14, roll: 0.45, brake: 0.62, wet: 0.88, slip: 0.18, lat: 0.8, bal: 1.05, tc: 0, relax: 0.8, engine: 'diesel', value: 38000, big: true, paints: ['#2f6b34', '#a3201c', '#27508c', '#2f6b34', '#a3201c', '#c4551a'] },
  bus:     { name: 'Blackwater Midi',    cat: 'Single-deck bus', len: 9.05, wid: 2.42, hgt: 3.08, wb: 4.65, wheelR: 0.465, clr: 0.30, hood: 0.40, hoodH: 0.78, belt: 1.30, rear: 'box',   mass: 8200, t100: 30,   vmax: 98,  drive: 'rwd', mu: 0.98, steer: 0.66, steerRate: 1.5, k: 1.2, damp: 0.45, travel: 0.18, roll: 0.7,  brake: 0.68, wet: 0.72, slip: 0.17, lat: 0.82, bal: 1.08, tc: 0, relax: 0.9, engine: 'van', value: 60000, big: true, paints: ['#e8e8e6', '#b9bcc0', '#d8d2c2', '#1f3a5f', '#7c1d1f', '#2f4a3a'] },
};
export const PAINTS = ['#b9bcc0', '#1c1d20', '#e8e8e6', '#3d4852', '#7c1d1f', '#1f3a5f', '#5d6b73', '#2f4a3a', '#8e9aa3', '#c9c3b4', '#4a2e2a', '#28527a', '#9a2424', '#d8d2c2', '#0f5c7a'];
const SPORT_PAINTS = ['#c21d1d', '#f0b90b', '#0d5fb3', '#e85d04', '#1b1b1d', '#e8e8e6', '#1d8a4f'];

const C = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
function colorize(geo, rgb) { const n = geo.attributes.position.count; const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = rgb[0]; a[i * 3 + 1] = rgb[1]; a[i * 3 + 2] = rgb[2]; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; }
const boxG = (w, h, d, x, y, z, rgb) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z); g.deleteAttribute('uv'); return rgb ? colorize(g, rgb) : g; };

// polyline -> Shape with rounded corners. pts: [z, y, radius]
function roundedShape(pts) {
  const s = new THREE.Shape(); const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n]; const r = p[2] || 0;
    if (r <= 0) { if (i === 0) s.moveTo(p[0], p[1]); else s.lineTo(p[0], p[1]); continue; }
    const d1 = Math.hypot(p[0] - a[0], p[1] - a[1]), d2 = Math.hypot(b[0] - p[0], b[1] - p[1]); const rr = Math.min(r, d1 * 0.45, d2 * 0.45);
    const x1 = p[0] + (a[0] - p[0]) / d1 * rr, y1 = p[1] + (a[1] - p[1]) / d1 * rr, x2 = p[0] + (b[0] - p[0]) / d2 * rr, y2 = p[1] + (b[1] - p[1]) / d2 * rr;
    if (i === 0) s.moveTo(x1, y1); else s.lineTo(x1, y1); s.quadraticCurveTo(p[0], p[1], x2, y2);
  }
  s.closePath(); return s;
}
// Extrude a (z,y) side profile across the car's width and convert to car space.
function extrudeProfile(shape, width, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 8, steps: 1 });
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i); p.setXYZ(i, (width - bevel * 2) / 2 - sz, sy, sx); }
  g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g;
}

function buildModel(key) {
  const S = VEHICLES[key]; const L = S.len, W = S.wid, H = S.hgt, c = S.clr, R = S.wheelR; const zf = L / 2, zr = -L / 2;
  const fa = zf - (L - S.wb) * 0.47, ra = fa - S.wb; // axle positions (slightly more rear overhang)
  const belt = S.belt, hoodH = S.hoodH, zCowl = zf - S.hood, cowlH = belt - 0.02; const rear = S.rear;
  const arch = R + 0.07;
  // ---- lower body side profile (clockwise from front-bottom, over the top, to rear-bottom, then underside with arches)
  const top = [[zf - 0.05, c + 0.04, 0.05], [zf, c + 0.24, 0.07], [zf - 0.02, hoodH * 0.8, 0.1], [zf - 0.13, hoodH, 0.12], [zCowl, cowlH, 0.05]];
  if (rear === 'saloon') top.push([zr + L * 0.2, belt, 0.06], [zr + 0.1, belt - 0.02, 0.1], [zr, belt - 0.3, 0.08], [zr + 0.03, c + 0.06, 0.05]);
  else if (rear === 'coupe') top.push([zr + L * 0.16, belt + 0.02, 0.1], [zr + 0.06, belt - 0.02, 0.1], [zr, belt - 0.26, 0.08], [zr + 0.04, c + 0.06, 0.05]);
  else if (rear === 'van') { top.push([zCowl - 1.25, cowlH + 0.02, 0], [zCowl - 1.27, H - 0.02, 0.1], [zr + 0.04, H - 0.04, 0.12], [zr, belt, 0.03], [zr + 0.02, c + 0.08, 0.05]); }
  else top.push([zr + 0.1, belt, 0.1], [zr, belt - 0.25, 0.06], [zr + 0.03, c + 0.06, 0.05]);
  const shape = roundedShape(top.map(p => [p[0], p[1], p[2]]));
  // underside with wheel arches: rebuild as explicit path
  const body = new THREE.Shape(); const pts = shape.getPoints(10); body.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) body.lineTo(pts[i].x, pts[i].y);
  const last = pts[pts.length - 1]; body.lineTo(ra - arch, c + 0.04); body.absarc(ra, R * 0.98, arch, Math.PI, 0, true); body.lineTo(fa - arch, c + 0.04); body.absarc(fa, R * 0.98, arch, Math.PI, 0, true); body.closePath();
  const halfW = (z, y) => { const az = Math.abs(z); const nose = z > 0 ? 0.15 : 0.1; const t = smoothstep(L / 2 - 0.95, L / 2, az); return (W / 2) * (1 - nose * t * t) * (1 - 0.035 * smoothstep(0.55, belt, y)) * (y < c + 0.25 ? 0.97 : 1); };
  let lower = extrudeProfile(body, W, 0.055); { const p = lower.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setX(i, x / (W / 2) * halfW(z, y)); } }
  // ---- greenhouse
  let gz0 = zCowl + 0.03, wsTop, roofRear, rearBase, roofDrop = 0.02;
  const cabH = H - belt;
  if (rear === 'saloon') { wsTop = gz0 - cabH * 1.25; roofRear = zr + L * 0.34; rearBase = zr + L * 0.2 + 0.02; }
  else if (rear === 'coupe') { wsTop = gz0 - cabH * 1.7; roofRear = wsTop - 0.55; rearBase = zr + L * 0.16 + 0.05; roofDrop = 0.04; }
  else if (rear === 'hatch') { wsTop = gz0 - cabH * 1.05; roofRear = zr + 0.48; rearBase = zr + 0.14; }
  else if (rear === 'estate') { wsTop = gz0 - cabH * 1.2; roofRear = zr + 0.36; rearBase = zr + 0.12; }
  else if (rear === 'suv') { wsTop = gz0 - cabH * 0.95; roofRear = zr + 0.4; rearBase = zr + 0.13; }
  else if (rear === 'box') { wsTop = gz0 - cabH * 0.5; roofRear = zr + 0.16; rearBase = zr + 0.1; }
  else { wsTop = gz0 - cabH * 0.62; roofRear = zCowl - 1.3; rearBase = zCowl - 1.3; } // van cab
  const gh = roundedShape([[gz0, belt - 0.03, 0], [wsTop, H, rear === 'box' ? 0.05 : 0.14], [roofRear, H - roofDrop, rear === 'van' ? 0 : 0.12], [rearBase, belt - 0.03, 0]]);
  const Wg = W * 0.93; const tumble = y => 1 - 0.14 * Math.max(0, (y - belt) / (H - belt)) * (rear === 'box' || rear === 'van' ? 0.45 : 1);
  const ghHalf = (z, y) => halfW(z, belt) / (W / 2) * (Wg / 2) * tumble(y);
  let glassAll = extrudeProfile(gh, Wg, 0.035); { const p = glassAll.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setX(i, x / (Wg / 2) * ghHalf(z, y)); } }
  // split greenhouse triangles: roof (upward-facing) -> paint, rest -> glass
  const gp = glassAll.attributes.position; const roofTris = [], glassTris = [];
  for (let i = 0; i < gp.count; i += 3) { const ax = gp.getX(i), ay = gp.getY(i), az = gp.getZ(i), bx = gp.getX(i + 1), by = gp.getY(i + 1), bz = gp.getZ(i + 1), cx = gp.getX(i + 2), cy = gp.getY(i + 2), cz = gp.getZ(i + 2); const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; ny /= l; const mid = (ay + by + cy) / 3; (ny > 0.8 && mid > H - 0.12 ? roofTris : glassTris).push(ax, ay, az, bx, by, bz, cx, cy, cz); }
  const fromTris = a => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g; };
  const roofGeo = fromTris(roofTris), glassGeo = fromTris(glassTris);
  // pillars: thin painted strips lying on the tumbled side glass
  const paintParts = [lower, roofGeo];
  const sideStrip = (z0, y0, z1, y1, w) => { for (const sx of [1, -1]) { const dz = z1 - z0, dy = y1 - y0, l = Math.hypot(dz, dy) || 1; const pz = -dy / l * w / 2, py = dz / l * w / 2; const P = [[z0 - pz, y0 - py], [z0 + pz, y0 + py], [z1 + pz, y1 + py], [z1 - pz, y1 - py]].map(([z, y]) => [sx * (ghHalf(z, y) + 0.008), y, z]); const order = sx > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; const a = []; for (const i of order) a.push(...P[i]); paintParts.push(fromTris(a)); } };
  const pillarW = rear === 'box' ? 0.09 : 0.075;
  sideStrip(gz0 - 0.02, belt, wsTop - 0.02, H - 0.03, pillarW); sideStrip(rearBase + 0.03, belt, roofRear + 0.02, H - 0.04, rear === 'saloon' || rear === 'coupe' ? 0.16 : 0.1);
  const bz = (wsTop + roofRear) / 2 + (rear === 'saloon' ? 0.1 : 0.25); if (rear !== 'van' && rear !== 'coupe') sideStrip(bz, belt, bz - 0.02, H - 0.04, 0.08);
  if (rear === 'estate' || rear === 'suv' || rear === 'box') { const dz2 = (bz + roofRear) / 2 - 0.1; sideStrip(dz2, belt, dz2, H - 0.04, 0.08); }
  sideStrip(wsTop, H - 0.035, roofRear, H - 0.045, 0.05); sideStrip(gz0, belt + 0.01, rearBase, belt + 0.01, 0.035);
  let paint = mergeGeometries(paintParts.map(g => { g.deleteAttribute('normal'); return g.index ? g.toNonIndexed() : g; }), false); paint = toCreasedNormals(paint, 0.72);
  const glass = toCreasedNormals(glassGeo, 0.6);
  // ---- trim / details (vertex-coloured)
  const D = []; const dark = C('#101113'), plastic = C('#1b1c1f'), chrome = C('#b9bdc2'), seat = C('#2a2b30'), tyre = C('#0c0c0d');
  D.push(boxG(W - 0.5, R * 1.25, (fa - ra) + arch * 2 + 0.1, 0, c + R * 0.62, (fa + ra) / 2, dark)); // underbody tub (hides see-through arches)
  D.push(boxG(halfW(zf - 0.02, 0.4) * 2 - 0.5, 0.17, 0.05, 0, hoodH * 0.72, zf - 0.005, dark)); // grille
  D.push(boxG(halfW(zf, 0.3) * 2 - 0.25, 0.1, 0.05, 0, c + 0.19, zf - 0.01, plastic), boxG(halfW(zr, 0.3) * 2 - 0.25, 0.1, 0.05, 0, c + 0.19, zr + 0.01, plastic)); // bumper inserts
  for (const sx of [1, -1]) { D.push(boxG(0.07, 0.09, 0.17, sx * (halfW(gz0 - 0.15, belt) + 0.07), belt + 0.06, gz0 - 0.2, plastic)); // mirrors
    for (const dz of rear === 'coupe' || rear === 'van' ? [gz0 - 0.95] : [gz0 - 0.95, bz - 0.85]) D.push(boxG(0.012, 0.022, 0.14, sx * (halfW(dz, belt - 0.12) + 0.004), belt - 0.12, dz, chrome)); // door handles
    for (const dz of rear === 'van' ? [gz0 - 0.05, gz0 - 1.2] : rear === 'coupe' ? [gz0 - 0.08, gz0 - 1.25] : [gz0 - 0.08, bz, bz - 1.0]) D.push(boxG(0.008, belt - c - 0.2, 0.012, sx * (halfW(dz, 0.6) + 0.002), (belt + c) / 2 + 0.06, dz, dark)); // door shut lines
    if (rear === 'suv' || rear === 'box') { D.push(boxG(0.03, 0.12, L - 0.5, sx * (W / 2 - 0.005), c + 0.1, 0, plastic)); D.push(boxG(0.03, 0.03, (wsTop - roofRear) * 0.9, sx * (ghHalf(0, H) - 0.07), H + 0.035, (wsTop + roofRear) / 2, plastic)); }
  }
  if (rear === 'coupe') { D.push(boxG(W * 0.78, 0.03, 0.2, 0, belt + 0.14, zr + 0.14, C('#141416'))); for (const sx of [1, -1]) D.push(boxG(0.04, 0.14, 0.06, sx * W * 0.3, belt + 0.06, zr + 0.14, C('#141416'))); }
  if (rear === 'box') D.push(new THREE.CylinderGeometry(R * 0.92, R * 0.92, 0.22, 14).rotateX(Math.PI / 2).translate(0, belt - 0.12, zr - 0.1).toNonIndexed());
  // interior: seats, dash, wheel
  const seatZ = gz0 - 0.95, rowZ = rear === 'coupe' || rear === 'van' ? [seatZ] : [seatZ, seatZ - 0.95];
  for (const z of rowZ) for (const sx of [1, -1]) { D.push(boxG(0.46, 0.14, 0.48, sx * 0.37, c + 0.27, z + 0.05, seat), boxG(0.44, 0.6, 0.12, sx * 0.37, c + 0.6, z - 0.22, seat), boxG(0.2, 0.15, 0.09, sx * 0.37, c + 0.97, z - 0.24, seat)); }
  D.push(boxG(Wg * 0.86, 0.14, 0.26, 0, belt - 0.02, gz0 - 0.28, C('#1a1b1e')));
  D.push(new THREE.TorusGeometry(0.17, 0.018, 6, 14).rotateX(-0.45).translate(-0.37, belt + 0.07, gz0 - 0.52).toNonIndexed());
  D.push(boxG(Wg * 0.9, 0.04, (gz0 - rearBase) * 0.96, 0, c + 0.1, (gz0 + rearBase) / 2, C('#151517'))); // cabin floor
  if (S.police) { D.push(boxG(1.1, 0.05, 0.3, 0, H + 0.04, (wsTop + roofRear) / 2 + 0.25, C('#d8d8d8'))); }
  const details = toCreasedNormals(mergeGeometries(D.map(g => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); if (!g.attributes.color) colorize(g, tyre); return g.index ? g.toNonIndexed() : g; }), false), 0.6);
  // ---- lights
  const hlY = hoodH * 0.86, hlX = halfW(zf - 0.1, hlY) - 0.27;
  const head = mergeGeometries([1, -1].map(sx => boxG(0.36, 0.11, 0.1, sx * hlX, hlY, zf - 0.075 - 0.05)), false);
  const tlY = belt - 0.14, tlX = halfW(zr + 0.05, tlY) - 0.2, tw = rear === 'van' || rear === 'box' ? 0.1 : 0.34, th = rear === 'van' || rear === 'box' ? 0.3 : 0.1;
  const tail = mergeGeometries([1, -1].map(sx => boxG(tw, th, 0.08, sx * (rear === 'van' || rear === 'box' ? halfW(zr, tlY) - 0.09 : tlX), tlY, zr + 0.035)), false);
  // plates (UVs set per instance through plane geometry)
  const plateF = new THREE.PlaneGeometry(0.52, 0.11).translate(0, c + 0.3, zf + 0.022); const plateR = new THREE.PlaneGeometry(0.52, 0.11).rotateY(Math.PI).translate(0, rear === 'van' || rear === 'box' ? c + 0.3 : belt - 0.3, zr - 0.012);
  // ---- wheel
  const tw2 = Math.min(0.26, R * 0.72); const prof = [[R * 0.62, -tw2 / 2], [R * 0.9, -tw2 / 2], [R, -tw2 / 2 + 0.035], [R, tw2 / 2 - 0.035], [R * 0.9, tw2 / 2], [R * 0.62, tw2 / 2]].map(p => new THREE.Vector2(p[0], p[1]));
  const tyreG = colorize(new THREE.LatheGeometry(prof, 18).toNonIndexed(), tyre); const rimParts = [tyreG];
  const rimC = key === 'sports' ? C('#2a2b2e') : C('#aeb3b8');
  rimParts.push(colorize(new THREE.CylinderGeometry(R * 0.63, R * 0.63, tw2 * 0.7, 16, 1, true).toNonIndexed(), C('#3a3c40')));
  rimParts.push(colorize(new THREE.CylinderGeometry(R * 0.2, R * 0.22, 0.05, 10).translate(0, tw2 / 2 - 0.02, 0).toNonIndexed(), rimC));
  for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(R * 0.14, 0.03, R * 0.62).translate(0, tw2 / 2 - 0.035, R * 0.33).rotateY(i / 5 * Math.PI * 2).toNonIndexed(); rimParts.push(colorize(g, rimC)); }
  rimParts.push(colorize(new THREE.CylinderGeometry(R * 0.6, R * 0.6, 0.02, 16).translate(0, -tw2 / 2 + 0.02, 0).toNonIndexed(), C('#121213')));
  const wheel = toCreasedNormals(mergeGeometries(rimParts.map(g => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g; }), false), 0.7); wheel.rotateZ(-Math.PI / 2); // axle along X, outer face toward +X
  const track = W - tw2 - 0.1;
  return { key, spec: S, paint, glass, details, head, tail, plateF, plateR, wheel, fa, ra, track, seatZ, belt, bz, roofZ: (wsTop + roofRear) / 2, doorX: W / 2 + 0.55, halfW };
}

// ---------- shared materials ----------
const models = {}; const paintMats = new Map(); let M = null, plateAtlas = null;
export function getModel(key) { return models[key] || (models[key] = vehicleAsset(key) ? assetModel(key) : fallbackModel(key)); }
function fallbackModel(key) { const m = buildModel(key), g = m.paint, n = g.attributes.position.count; if (vehiclePaintMap()) { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(8 / 1024), 2)); } return m; }
function assetModel(key) {
  const { near, far, meta: t } = vehicleAsset(key), S = VEHICLES[key]; const plate = (p, rear) => { const g = new THREE.PlaneGeometry(0.52, 0.11).rotateX(-p.tilt); if (rear) g.rotateY(Math.PI); return g.translate(p.x || 0, p.y, p.z); };
  const m = { key, spec: S, asset: true, near, far, fa: t.fa, ra: t.ra, track: t.track, trackR: t.trackR, wheelRB: t.wheelRB, seat: t.seat, seatZ: t.seat[2] + 0.1, belt: S.belt, roofZ: t.roofZ, roofY: t.roofY, plateF: plate(t.plateF, false), plateR: plate(t.plateR, true), halfW: () => S.wid / 2 };
  if (S.police) { const z0 = t.ra + t.wheelR * 0.2, z1 = t.fa - t.wheelR * 1.25; m.livery = { near: liveryGeometry(near.paint, z0, z1, 0.5, 0.98), far: liveryGeometry(far.paint, z0, z1, 0.5, 0.98) }; }
  return m;
}
function mats(physical) {
  if (M) return M;
  M = { glass: new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.84, envMapIntensity: 1.7 }),
    details: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 }),
    headOff: new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.15, metalness: 0.4, emissive: 0xfff4d8, emissiveIntensity: 0.0 }), headOn: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1cf, emissiveIntensity: 5 }),
    tailOff: new THREE.MeshStandardMaterial({ color: 0x5a0a0a, roughness: 0.25, emissive: 0xff1a10, emissiveIntensity: 0.05 }), tailOn: new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff1a10, emissiveIntensity: 1.4 }), tailBrake: new THREE.MeshStandardMaterial({ color: 0xaa0a0a, emissive: 0xff2a18, emissiveIntensity: 6 }),
    blueOn: new THREE.MeshStandardMaterial({ color: 0x2244ff, emissive: 0x2a5cff, emissiveIntensity: 9 }), blueOff: new THREE.MeshStandardMaterial({ color: 0x1a2a66, roughness: 0.2 }), physical };
  M.glass.depthWrite = false;
  return M;
}
export function paintMaterial(hex, physical) {
  const k = hex + (physical ? 'p' : 's'); let m = paintMats.get(k); if (m) return m;
  m = physical ? new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.45, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25 }) : new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.5 });
  if (vehiclePaintMap()) tunePaint(m); paintMats.set(k, m); return m;
}
// Irish-format registration plates: YYS-CC-NNNN, white with a blue EU band, county name in Irish above.
const COUNTIES = [['MH', 'AN MH\u00cd'], ['MH', 'AN MH\u00cd'], ['MH', 'AN MH\u00cd'], ['D', 'BAILE \u00c1THA CLIATH'], ['LH', 'L\u00da'], ['CN', 'AN CABH\u00c1N'], ['WH', 'AN IARMH\u00cd'], ['KE', 'CILL DARA']];
const PCOLS = 4, PROWS = 16;
function getPlates() {
  if (plateAtlas) return plateAtlas; const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 2048; const g = cv.getContext('2d'); g.scale(2, 2); const r = mulberry32(2024); const cw = 256, ch = 64; const list = [];
  for (let i = 0; i < PCOLS * PROWS; i++) { const x = (i % PCOLS) * cw, y = Math.floor(i / PCOLS) * ch; const [cc, ga] = pick(COUNTIES, r()); const yr = 8 + Math.floor(r() * 17); const text = `${String(yr).padStart(2, '0')}${yr >= 13 ? (r() < 0.5 ? 1 : 2) : ''}-${cc}-${100 + Math.floor(r() * (cc === 'D' ? 48000 : cc === 'MH' ? 14800 : 7800))}`; list.push(text);
    g.fillStyle = '#f4f4f0'; g.fillRect(x, y, cw, ch); g.fillStyle = '#1d3f9c'; g.fillRect(x, y, 30, ch); g.fillStyle = '#f5d21a'; g.beginPath(); g.arc(x + 15, y + 20, 7, 0, 7); g.lineWidth = 2; g.strokeStyle = '#f5d21a'; g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.fillText('IRL', x + 15, y + 52);
    g.fillStyle = '#111'; g.font = '9px Arial'; g.fillText(ga, x + 142, y + 12); g.font = 'bold 40px "Arial Narrow", Arial'; g.textBaseline = 'alphabetic'; g.fillText(text, x + 142, y + 54, 208); g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, cw - 2, ch - 2); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  plateAtlas = { tex, list, mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.1 }) }; return plateAtlas;
}
function plateGeo(base, idx) { const g = base.clone(); const u0 = (idx % PCOLS) / PCOLS, v1 = 1 - Math.floor(idx / PCOLS) / PROWS, u1 = u0 + 1 / PCOLS, v0 = v1 - 1 / PROWS; const uv = g.attributes.uv; uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0); return g; }
const plateGeoCache = new Map();

// Livery decal texture for Garda cars: plain lettering and the blue and yellow blocks, no crest.
let liveryTex = null;
function getLivery() { if (liveryTex) return liveryTex; const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 1024, 128); const bw = 128; for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e3ee26' : '#1b3fa8'; g.fillRect(i * bw, 34, bw, 60); } g.fillStyle = '#e3ee26'; g.fillRect(0, 100, 1024, 10); g.fillStyle = '#10204f'; g.font = 'bold 30px "Barlow Condensed", "Arial Narrow", Arial'; g.textAlign = 'center'; g.fillText('GARDA', 512, 28); liveryTex = new THREE.CanvasTexture(cv); liveryTex.colorSpace = THREE.SRGBColorSpace; return liveryTex; }

// Soft occlusion blob on the ground under the car (sun shadows alone leave cars floating on overcast days).
let blobGeo = null, blobMat = null;
function shadowBlob(S) {
  if (!blobMat) { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d'), im = g.createImageData(64, 128); for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const dx = Math.max(0, Math.abs(x - 31.5) / 32 - 0.52) / 0.48, dy = Math.max(0, Math.abs(y - 63.5) / 64 - 0.74) / 0.26, k = Math.max(0, 1 - Math.hypot(dx, dy)); im.data[(y * 64 + x) * 4 + 3] = 215 * k * k * (3 - 2 * k); } g.putImageData(im, 0, 0);
    blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }); blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); }
  const m = new THREE.Mesh(blobGeo, blobMat); m.scale.set(S.wid * 1.5, 1, S.len * 1.2); m.position.y = 0.035; m.renderOrder = 2; return m;
}

// Battenburg side livery with a transparent surround, wrapped onto the doors.
let sideTex = null;
function sideLivery() {
  if (sideTex) return sideTex; const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 384; const g = cv.getContext('2d'); const n = 9, bw = 2000 / n;
  for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) { g.fillStyle = (i + r) % 2 ? '#dfe91f' : '#17399c'; g.fillRect(24 + i * bw, 150 + r * 108, bw + 1, 109); }
  g.fillStyle = '#10204f'; g.font = 'bold 118px "Barlow Condensed", "Arial Narrow", Arial'; g.textAlign = 'center'; g.fillText('GARDA', 1024, 122);
  sideTex = new THREE.CanvasTexture(cv); sideTex.colorSpace = THREE.SRGBColorSpace; sideTex.anisotropy = 8; return sideTex;
}
let sideMat = null, barGeo = null, lampGeo = null, signMat = null;
// swap a detailed vehicle between its close-up and distance geometry
export function setVehicleLod(vis, far) {
  const m = vis.model; if (!m.asset || vis.far === far) return; vis.far = far; const G = far ? m.far : m.near;
  vis.paint.geometry = G.paint; vis.details.geometry = G.trim; vis.glass.geometry = G.glass; vis.head.geometry = G.head; vis.tail.geometry = G.tail; for (const w of vis.wheels) w.mesh.geometry = w.k && G.wheelb || G.wheel;
  if (vis.livery) vis.livery.forEach((d, i) => { d.geometry = m.livery[far ? 'far' : 'near'][i]; });
}

// Create the visual for one vehicle instance.
export function createVehicleVisual(key, { color, physical = true, plateIndex = 0, taxi = false } = {}) {
  const m = getModel(key), S = m.spec, MM = mats(physical); const P = getPlates(); const group = new THREE.Group(); const body = new THREE.Group(); group.add(body, shadowBlob(S));
  const hex = color || (S.police ? '#f2f2ee' : key === 'sports' ? pick(SPORT_PAINTS, Math.random()) : pick(PAINTS, Math.random()));
  if (m.asset) return assetVisual(m, { hex, physical, plateIndex, taxi, group, body });
  const mk = (geo, mat, cast = true) => { const o = new THREE.Mesh(geo, mat); o.castShadow = cast; o.receiveShadow = true; body.add(o); return o; };
  const paint = mk(m.paint, paintMaterial(hex, physical)); const details = mk(m.details, MM.details); const glass = mk(m.glass, MM.glass, false); glass.renderOrder = 3;
  const head = mk(m.head, MM.headOff, false), tail = mk(m.tail, MM.tailOff, false);
  const pi = plateIndex % (PCOLS * PROWS); const pk = key + pi; let pg = plateGeoCache.get(pk); if (!pg) { pg = [plateGeo(m.plateF, pi), plateGeo(m.plateR, pi)]; plateGeoCache.set(pk, pg); }
  const plates = [mk(pg[0], P.mat, false), mk(pg[1], P.mat, false)];
  const extra = [];
  if (S.police) {
    const lg = new THREE.BoxGeometry(0.42, 0.09, 0.2); const l1 = mk(lg, MM.blueOff, false), l2 = mk(lg, MM.blueOff, false); l1.position.set(0.3, S.hgt + 0.11, m.roofZ + 0.25); l2.position.set(-0.3, S.hgt + 0.11, m.roofZ + 0.25); extra.push(l1, l2);
    const lm = new THREE.MeshStandardMaterial({ map: getLivery(), roughness: 0.4, metalness: 0.2 }); const lh = 0.42, ll = S.len * 0.62;
    for (const sx of [1, -1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(ll, lh), lm); d.position.set(sx * (m.halfW(0, S.belt - 0.3) + 0.004), S.belt - 0.3, -0.1); d.rotation.y = sx * Math.PI / 2; body.add(d); }
  }
  if (taxi) { const tg = new THREE.BoxGeometry(0.5, 0.14, 0.16); const tm = new THREE.MeshStandardMaterial({ color: 0xf5c518, emissive: 0xf5c518, emissiveIntensity: 0.6 }); const t = mk(tg, tm, false); t.position.set(0, S.hgt + 0.08, m.roofZ + 0.1); }
  const wheels = []; const hw = m.track / 2;
  for (const [sx, z] of [[1, m.fa], [-1, m.fa], [1, m.ra], [-1, m.ra]]) { const pivot = new THREE.Group(); const w = new THREE.Mesh(m.wheel, MM.details); w.castShadow = true; if (sx < 0) w.rotation.y = Math.PI; pivot.add(w); pivot.position.set(sx * hw, S.wheelR, z); group.add(pivot); wheels.push({ pivot, mesh: w, sx, z, x: sx * hw }); }
  return { group, body, paint, details, glass, head, tail, plates, wheels, extra, model: m, spec: S, hex, plate: P.list[pi], mats: MM };
}

function assetVisual(m, { hex, physical, plateIndex, taxi, group, body }) {
  const S = m.spec, MM = mats(physical), P = getPlates(), A = vehicleMaterials(), G = m.near;
  const mk = (geo, mat, cast = false) => { const o = new THREE.Mesh(geo, mat); o.castShadow = cast; o.receiveShadow = true; body.add(o); return o; };
  const paint = mk(G.paint, paintMaterial(hex, physical), true), details = mk(G.trim, A.trim), glass = mk(G.glass, A.glass); glass.renderOrder = 3; glass.receiveShadow = false;
  const head = mk(G.head, MM.headOff), tail = mk(G.tail, MM.tailOff), ind = [mk(G.indL, A.ind), mk(G.indR, A.ind)]; for (const o of ind) o.visible = false;
  const pi = plateIndex % (PCOLS * PROWS), pk = m.key + pi; let pg = plateGeoCache.get(pk); if (!pg) { pg = [plateGeo(m.plateF, pi), plateGeo(m.plateR, pi)]; plateGeoCache.set(pk, pg); }
  const plates = [mk(pg[0], P.mat), mk(pg[1], P.mat)], extra = []; let livery = null;
  if (S.police) {
    if (!sideMat) { sideMat = new THREE.MeshStandardMaterial({ map: sideLivery(), roughness: 0.35, metalness: 0.05, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); barGeo = new THREE.CapsuleGeometry(0.075, 1.12, 4, 14).rotateZ(Math.PI / 2).scale(1, 0.62, 1.7); lampGeo = new THREE.CapsuleGeometry(0.078, 0.34, 4, 14).rotateZ(Math.PI / 2).scale(1, 0.66, 1.74); }
    livery = m.livery.near.map(g => { const d = mk(g, sideMat); d.renderOrder = 1; return d; });
    const y = m.roofY + 0.075, z = m.roofZ + 0.2, bar = mk(barGeo, barMat(), true); bar.position.set(0, y, z); for (const sx of [1, -1]) { const l = mk(lampGeo, MM.blueOff); l.position.set(sx * 0.4, y + 0.002, z); extra.push(l); }
  }
  if (taxi) { const t = mk(new THREE.CapsuleGeometry(0.07, 0.4, 4, 12).rotateZ(Math.PI / 2).scale(1, 1, 0.8), signMat || (signMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, emissive: 0xf5c518, emissiveIntensity: 0.6 }))); t.position.set(0, m.roofY + 0.07, m.roofZ + 0.2); }
  const wheels = [];
  for (const [sx, z, tr] of [[1, m.fa, m.track], [-1, m.fa, m.track], [1, m.ra, m.trackR], [-1, m.ra, m.trackR]]) { const pivot = new THREE.Group(), w = new THREE.Mesh(G.wheel, A.trim); w.castShadow = w.receiveShadow = true; if (sx < 0) w.rotation.y = Math.PI; pivot.add(w); pivot.position.set(sx * tr / 2, S.wheelR, z); group.add(pivot); wheels.push({ pivot, mesh: w, sx, z, x: sx * tr / 2 }); }
  if (m.wheelRB) for (const w of wheels) if (w.z < 0) { w.mesh.geometry = G.wheelb; w.mesh.position.y = m.wheelRB - S.wheelR; w.k = S.wheelR / m.wheelRB; }   // bigger back wheels (tractor): sit higher, turn slower
  return { group, body, paint, details, glass, head, tail, plates, wheels, extra, ind, livery, far: false, model: m, spec: S, hex, plate: P.list[pi], mats: MM };
}
let _bar = null; const barMat = () => _bar || (_bar = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.3, metalness: 0.1 }));
