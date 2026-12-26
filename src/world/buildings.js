// Procedural building generator: turns OSM footprints into textured Irish-looking buildings.
// Walls of every building in a tile share ONE atlas material (one draw call); roofs are grouped by material.
import { REAL_NAMES } from '../core/config.js';
import { WEATHER } from './weathershader.js';
import * as THREE from 'three';
import { GeoBuf } from './geobuf.js';
import { claimBuilding } from './landmarks.js';
import { mulberry32, hash2, pick } from '../core/util.js';
import { gardenKit } from './gardenkit.js';
const NO_GARDENS = typeof location !== 'undefined' && /[?&]nogardens/.test(location.search);   // for measuring what the garden furniture costs
import { Detail, wallFrame, buildWall, buildBlocks, buildExtras, gable3d, chimney3d, autoStyle, autoWall, wallFittings, lin as hexLin } from './facade3d.js';

const FACADES = ['houseUpper', 'houseGround', 'brickUpper', 'brickGround', 'townUpper', 'shopGround', 'pubGround', 'officeUpper', 'officeGround', 'apartUpper', 'industrial', 'shedWall', 'churchWall', 'stoneUpper', 'stoneGround'];
const lin = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const HOUSE_TINTS = ['#ece7da', '#e6dfcd', '#f0ede6', '#ddd9d0', '#e5d9b8', '#d9d4c6', '#e9e1d0', '#cfd3d0', '#e8d8c4', '#dcd0b8', '#e3cfa8', '#d8dcd6'].map(lin);
const TOWN_TINTS = ['#efece4', '#e9e4d6', '#f3f0e8', '#dedad0', '#e7dfca', '#d6d6d2', '#ece2cf', '#c9ccca', '#f0ead9', '#e2ddd2', '#d8d2c2', '#eae6dc', '#e6cf8f', '#aebfcc', '#dba894', '#b9c9ae', '#e3c7a0', '#c4b08a', '#9fb3c4', '#d9b9a5', '#bd6a52', '#e0b24f', '#6f93b0', '#84a188'].map(lin);
const FRONT_TINTS = ['#1f3d2e', '#7a1f25', '#1d2f4f', '#262626', '#5b3a1e', '#0f4c5c', '#6b1d3a', '#243b2f', '#3a2a4d', '#8a2c1d', '#12333f', '#4a3b22'].map(lin);
const INDUSTRIAL_TINTS = ['#b8bcc0', '#8c959c', '#5f7a6a', '#3f5f7f', '#d6d2c4', '#7d8a94', '#9aa39b', '#c4c8c2'].map(lin);
const SHED_TINTS = ['#b9b6ae', '#c9c4b8', '#a8a59c', '#d2cec2'].map(lin);
const OFFICE_TINTS = ['#e3e1da', '#cfd4d6', '#d9cdb8', '#b9bec2', '#e8e4d8', '#c7b79a'].map(lin);
const BRAND_COLORS = ['#0b5d3b', '#b3202a', '#123c7a', '#e0a81c', '#5a2a82', '#0e7c86', '#d2571d', '#1c1c1c'];
const WHITE = [1, 1, 1];

// Stack every facade texture into one tall atlas (with gutters to stop mip bleeding between rows).
export function createFacadeAtlas(T, renderer) {
  const W = T.houseUpper.map.image.width, GUT = Math.round(W / 64);
  let H = 0; const rows = {}; const place = [];
  for (const name of FACADES) { const h = T[name].map.image.height; place.push({ name, y: H + GUT, h }); H += h + GUT * 2; }
  const HT = THREE.MathUtils.ceilPowerOfTwo(H);
  const mk = (key, fill) => {
    const c = document.createElement('canvas'); c.width = W; c.height = HT; const g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, W, HT);
    for (const p of place) { const img = T[p.name][key]?.image; if (!img) continue; g.drawImage(img, 0, p.y); g.drawImage(img, 0, 0, W, 1, 0, p.y - GUT, W, GUT); g.drawImage(img, 0, p.h - 1, W, 1, 0, p.y + p.h, W, GUT); }
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
  };
  const map = mk('map', '#888'); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = mk('normalMap', '#8080ff'); const roughnessMap = mk('roughnessMap', '#ffcc00'); const emissiveMap = mk('emissiveMap', '#000'); emissiveMap.colorSpace = THREE.SRGBColorSpace;
  for (const p of place) rows[p.name] = { v0: 1 - (p.y + p.h) / HT, v1: 1 - p.y / HT, storey: T[p.name].storey };
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, metalness: 0, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true });
  material.normalScale.set(0.9, 0.9);
  material.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit;\nvarying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit;')
      .replace('#include <color_fragment>', 'vec4 gtmOrm = texture2D( roughnessMap, vRoughnessMapUv );\n diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, gtmOrm.b ) * vColor.a * mix( 1.0, gtmOrm.r, 0.9 );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vLit;');
    // the same weather as every other wall in the town
    sh.uniforms.uWNoise = { value: T.noise.map };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WEATHER.vertPars).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WEATHER.vertMain);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WEATHER.fragPars).replace('vColor.a * mix( 1.0, gtmOrm.r, 0.9 );', 'vColor.a * mix( 1.0, gtmOrm.r, 0.9 );\n' + WEATHER.fragMain(0.8));
  };
  material.customProgramCacheKey = () => 'gtm-facade-wth';
  return { material, rows };
}

const U_EPS = 0.004;
// One facade bay (quad). a = right-hand end seen from outside, b = left-hand end.
function bay(buf, ax, az, bx, bz, y0, y1, nx, nz, row, col, tint, s0, s1, lit) {
  const uR = (col + 1) / 4 - U_EPS, uL = col / 4 + U_EPS; const i = buf.n;
  buf.v(ax, y0, az, nx, 0, nz, uR, row.v0); buf.v(ax, y1, az, nx, 0, nz, uR, row.v1); buf.v(bx, y1, bz, nx, 0, nz, uL, row.v1); buf.v(bx, y0, bz, nx, 0, nz, uL, row.v0);
  buf.c(tint[0], tint[1], tint[2], s0); buf.c(tint[0], tint[1], tint[2], s1); buf.c(tint[0], tint[1], tint[2], s1); buf.c(tint[0], tint[1], tint[2], s0);
  buf.lit.push(lit, lit, lit, lit); buf.quad(i, i + 1, i + 2, i + 3);
}
function wallTri(buf, p0, p1, p2, nx, nz, row, tint) { // blank-wall triangle (gables), p2 = apex
  const uL = 0.75 + U_EPS, uR = 1 - U_EPS, i = buf.n;
  buf.v(p0[0], p0[1], p0[2], nx, 0, nz, uR, row.v0); buf.v(p2[0], p2[1], p2[2], nx, 0, nz, (uL + uR) / 2, row.v1); buf.v(p1[0], p1[1], p1[2], nx, 0, nz, uL, row.v0);
  for (let k = 0; k < 3; k++) { buf.c(tint[0], tint[1], tint[2], 1); buf.lit.push(0); } buf.tri(i, i + 1, i + 2);
}

// Houses nobody photographed borrow a real Navan house front of the same kind (data/facades.json -> "library", picked by hand
// from the street photos). One design per neighbourhood block, as on a real estate.
function borrowFront(lib, b, X, Z, n, cx, cz) {
  if (b.f < 0 || b.fd > 45 || b.t !== 0 || b.s) return null;
  if (Math.hypot(cx, cz) < 620 && b.l >= 2) return null;   // town-centre shops keep their own fronts
  const list = lib[b.l >= 2 ? 'house2' : 'house1']; if (!list || !list.length) return null;
  const j = (b.f + 1) % n, L = Math.hypot(X[j] - X[b.f], Z[j] - Z[b.f]); if (L < 4) return null;
  if (hash2(Math.floor(cx / 90), Math.floor(cz / 90), 31) < 0.15) return null;   // a few blocks keep the generated houses, for variety
  const k0 = Math.floor(hash2(Math.floor(cx / 90), Math.floor(cz / 90), 17) * list.length);
  for (let q = 0; q < list.length; q++) {
    const d = list[(k0 + q) % list.length]; const rep = Math.max(1, Math.round(L / d.L)); const st = L / (rep * d.L);
    if (st > 0.78 && st < 1.3) return { walls: { [b.f]: { a: d.a, r: d.r, H: d.H, rep, mir: 1 } }, h: d.h || d.H, c: d.c, lib: 1 };
  }
  return null;
}

function styleFor(b, r, er, er2, dC, hasShop) {
  const t = b.t; const S = { ground: 'houseGround', upper: 'houseUpper', tint: WHITE, tintG: null, roof: 'slate', groundH: 0, kind: 'house', parapet: 0 };
  if (t === 0) {
    const brick = er < 0.22; S.ground = brick ? 'brickGround' : 'houseGround'; S.upper = brick && er2 < 0.6 ? 'brickUpper' : 'houseUpper';
    const base = HOUSE_TINTS[Math.floor(er2 * HOUSE_TINTS.length) % HOUSE_TINTS.length]; const v = 0.95 + r() * 0.1; S.tint = [base[0] * v, base[1] * v, base[2] * v]; if (r() < 0.12) S.tint = pick(HOUSE_TINTS, r());
    S.roof = er2 < 0.42 ? 'rooftile' : 'slate';
  } else if (t === 1) { S.ground = S.upper = 'shedWall'; S.tint = pick(SHED_TINTS, r()); S.roof = r() < 0.5 ? 'metalRoof' : 'flatRoof'; S.kind = 'shed'; }
  else if (t === 2) {
    const area = b.o[2] * b.o[3] * 4;
    if (dC < 620 && area < 1100 && b.l >= 2) { S.kind = 'town'; S.ground = (b.s === 'pub' || b.s === 'bar' || b.s === 'nightclub') ? 'pubGround' : 'shopGround'; S.upper = 'townUpper'; { const q = r(); S.tint = TOWN_TINTS[q < 0.72 ? Math.floor(q / 0.72 * 12) : q < 0.93 ? 12 + Math.floor((q - 0.72) / 0.21 * 8) : 20 + Math.floor((q - 0.93) / 0.07 * 4)]; if (hash2(b.id, 11, 4) < 0.15) { S.upper = 'brickUpper'; S.tint = [0.97, 0.93, 0.9]; } } S.tintG = pick(FRONT_TINTS, r()); S.groundH = Math.min(3.3, b.h / 10 * 0.46); S.roof = 'slate'; S.parapet = b.r === 0 ? 0.4 : 0; }
    else if (area > 500 || b.l === 1) { S.kind = 'bigbox'; S.ground = S.upper = 'industrial'; S.tint = pick(INDUSTRIAL_TINTS, r()); S.roof = (b.r === 0 && area > 2500) ? 'flatRoof' : 'metalRoof'; S.parapet = 0.5; }
    else { S.kind = 'office'; S.ground = 'officeGround'; S.upper = 'officeUpper'; S.tint = pick(OFFICE_TINTS, r()); S.roof = b.r ? 'slate' : 'flatRoof'; S.parapet = 0.4; }
  } else if (t === 3 || t === 9) { S.kind = 'industrial'; S.ground = S.upper = 'industrial'; S.tint = pick(INDUSTRIAL_TINTS, r()); S.roof = 'metalRoof'; S.parapet = 0.3; }
  else if (t === 4) { S.kind = 'church'; S.ground = S.upper = 'churchWall'; S.roof = 'slate'; }
  else if (t === 5) { S.kind = 'apart'; S.ground = er < 0.5 ? 'brickGround' : 'houseGround'; S.upper = 'apartUpper'; S.tint = pick(OFFICE_TINTS, r()); S.roof = b.r ? 'slate' : 'flatRoof'; S.parapet = 0.4; }
  else if (t === 6) { S.kind = 'office'; const brick = r() < 0.45; S.ground = brick ? 'brickGround' : 'officeGround'; S.upper = brick ? 'brickUpper' : 'officeUpper'; S.tint = pick(OFFICE_TINTS, r()); S.roof = b.r ? 'slate' : 'flatRoof'; S.parapet = 0.4; }
  // A big block in the middle of town is a shopping centre, a supermarket or a cinema: brick or render with a glazed ground floor on the street and
  // long blank walls elsewhere, not the profiled-metal shed that suits the business parks. INFERRED from the kind of building; no photo of each.
  if ((S.kind === 'bigbox' || S.kind === 'industrial') && dC < 520 && b.o[2] * b.o[3] * 4 > 900) { const q = hash2(b.id, 5, 31); S.retail = true; S.ground = 'officeGround'; if (q < 0.55) { S.upper = b.l > 1 ? 'brickUpper' : 'officeGround'; S.tint = b.l > 1 ? [0.97, 0.93, 0.9] : pick(OFFICE_TINTS, r()); S.tintG = pick(OFFICE_TINTS, r()); } else { S.upper = b.l > 1 ? 'officeUpper' : 'officeGround'; S.tint = pick(OFFICE_TINTS, r()); } S.roof = 'flatRoof'; S.parapet = 0.7; }
  if (b.ov) { const o = b.ov;
    if (S.kind === 'house' && o.fc) { S.kind = 'town'; S.ground = 'shopGround'; S.upper = 'townUpper'; S.groundH = Math.min(3.3, b.h / 10 * 0.46); }
    if (S.kind === 'house' || S.kind === 'town' || S.kind === 'office' || S.kind === 'apart') {
      const shopG = S.ground === 'shopGround' || S.ground === 'pubGround';
      if (o.w === 'brick') { S.upper = 'brickUpper'; S.tint = [0.97, 0.93, 0.9]; if (!shopG) { S.ground = 'brickGround'; S.tintG = null; } }
      else if (o.w === 'stone') { S.upper = 'stoneUpper'; S.tint = WHITE; if (!shopG) { S.ground = 'stoneGround'; S.tintG = null; } }
      else if (o.w === 'render') { S.upper = S.kind === 'house' ? 'houseUpper' : 'townUpper'; if (S.kind === 'house') S.ground = 'houseGround'; if (!o.c && S.tint[0] > 0.96 && S.tint[1] < 0.95) S.tint = pick(TOWN_TINTS.slice(0, 12), r()); }
      if (o.g === 'brick') { S.ground = 'brickGround'; S.tintG = null; S.groundH = 0; }
      if (o.c) S.tint = lin(o.c); if (o.fc) S.tintG = lin(o.fc); S.roof = 'slate'; } }
  return S;
}

// Build all buildings of a tile. Returns { walls: GeoBuf, roofs: {name: GeoBuf}, signs: [], boxes: [], segs: [] }.
// The buildings of one tile. A generator, so a busy town-centre tile can be built a few buildings a frame while the player is on the move.
export function buildTileBuildings(...a) { const it = buildTileBuildingsSteps(...a); let r; do r = it.next(); while (!r.done); return r.value; }
export function* buildTileBuildingsSteps(td, ox, oz, rows, graph, nameGen, metres, wd) {
  const walls = new GeoBuf({ color: 4, lit: true }); const roofs = {}; const signs = [], boxes = [], segs = [], cyl = [], landmarks = [], photos = {};
  const photoBuf = k => photos[k] || (photos[k] = new GeoBuf({}));
  const D = new Detail(metres);   // real geometry for houses and street buildings (facade3d.js)
  const roofBuf = name => roofs[name] || (roofs[name] = new GeoBuf({ color: 3 }));
  let tStep = performance.now();   // hand back to the frame every millisecond and a half, however many buildings that is: five detailed ones in a row took 20 ms
  for (const b of td.b || []) {
    if (performance.now() - tStep > 1.5) { yield; tStep = performance.now(); }
    if (b.gs) continue;   // a grandstand facing a pitch is an open stand, built by the tile builder
    const n = b.p.length / 2; const X = new Float32Array(n), Z = new Float32Array(n);
    for (let i = 0; i < n; i++) { X[i] = ox + b.p[i * 2] / 10; Z[i] = oz + b.p[i * 2 + 1] / 10; }
    // real street photos for this building's walls (tools/facade_photos.py -> data/facades.json)
    let F = wd && wd.facades ? wd.facades.buildings[b.id] : null;
    const BD = wd && wd.bdesc && !b.nd ? wd.bdesc[b.id] : null;   // measured from photos (data/buildings.json)
    const mh = wd && wd.heights ? wd.heights[b.id] : 0;   // eaves height measured from the street photos' 3D points
    const DET = b.t === 0 || b.t === 2 || b.t === 5 || b.t === 6;   // kinds built as real geometry; decided for good once the style is known
    if (DET && F) F = F.h && !F.lib ? { h: F.h, walls: {}, flat: 1 } : null;   // flat photo fronts are retired for these: only the measured height is kept
    const h = BD && BD.h ? BD.h : mh ? mh : F && F.h ? F.h : b.h / 10; const rr = mulberry32(b.id * 7919 + 13); rr();
    const cx = ox + b.o[0], cz = oz + b.o[1], hw = b.o[2], hd = b.o[3], ang = b.o[4]; const dC = Math.hypot(cx, cz);
    const er = hash2(Math.floor(cx / 110), Math.floor(cz / 110), 5), er2 = hash2(Math.floor(cx / 110), Math.floor(cz / 110), 9);
    // hand-modelled landmarks replace the generic building
    if (wd) { const pf = wd.facades && wd.facades.buildings[b.id]; const lk = pf && pf.lm === 0 ? null : claimBuilding(wd, cx, cz, hw, hd); if (lk) { let front = null; if (b.f >= 0) { const i = b.f, j = (i + 1) % n, dx = X[j] - X[i], dz = Z[j] - Z[i], l = Math.hypot(dx, dz) || 1; front = { ax: X[i], az: Z[i], bx: X[j], bz: Z[j], nx: dz / l, nz: -dx / l }; } landmarks.push({ key: lk, info: { cx, cz, hw, hd, ang, h, X, Z, front, worldData: wd } }); continue; } }
    // a building measured from photos as a row of blocks along its street wall: its own fronts, heights and roofs
    if (BD && BD.blocks) { buildBlocks(D, i => { const j = (i + 1) % n; return i >= 0 && i < n ? wallFrame(X[j], Z[j], X[i], Z[i]) : null; }, BD, (b.id % 9973) * 0.37, rr); continue; }
    // ---- special cases
    if (b.t === 8) { roundTower(roofBuf('stone'), roofBuf('slate'), cx, cz, Math.max(2.2, Math.min(hd, 3.2)), h, metres); cyl.push([cx, cz, Math.max(2.2, Math.min(hd, 3.2)), h]); continue; }
    if (b.t === 7) { ruin(roofBuf('stone'), X, Z, n, h, b.id, metres.stone); for (let i = 0; i < n; i++) { const j = (i + 1) % n; segs.push(X[i], Z[i], X[j], Z[j], h * 0.7); } continue; }
    const S = styleFor(b, rr, er, er2, dC, !!b.s);
    const det = S.kind === 'house' || S.kind === 'town' || S.kind === 'office' || S.kind === 'apart';
    if (BD) applyMeasured(S, BD);
    if (F && F.c) { S.tint = F.c; S.tintG = F.c; if (S.kind === 'town') { S.ground = S.upper; } }
    const levels = BD && BD.levels ? BD.levels : (F && F.h) || mh ? Math.max(1, Math.round(h / (S.kind === 'house' ? 2.75 : 3.1))) : Math.max(1, b.l); let gH = BD && BD.gH ? BD.gH : S.groundH || h / levels; if (levels === 1) gH = h; const uH = levels > 1 ? (h - gH) / (levels - 1) : 0;
    const gRow = rows[S.ground], uRow = rows[S.upper]; const tintG = S.tintG || S.tint;
    // ---- walls
    let longestRear = -1, lrLen = 0;
    const edgeInfo = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const dx = X[j] - X[i], dz = Z[j] - Z[i]; const L = Math.hypot(dx, dz); if (L < 0.05) { edgeInfo.push(null); continue; }
      const nx = dz / L, nz = -dx / L; let street = i === b.f && b.fd < 40;
      if (!street && L > 3.5 && (S.kind === 'town' || S.kind === 'office' || S.kind === 'bigbox')) { const mx = (X[i] + X[j]) / 2, mz = (Z[i] + Z[j]) / 2; const nr = graph.nearest(mx + nx * 2, mz + nz * 2, 16, e => e.cls <= 7); if (nr && ((nr.x - mx) * nx + (nr.z - mz) * nz) > 2 && nr.d < 13) street = true; }
      edgeInfo.push({ L, nx, nz, street }); if (i !== b.f && L > lrLen) { lrLen = L; longestRear = i; }
    }
    let signDone = false;
    if (det) { detailedWalls(D, b, X, Z, n, S, h, levels, gH, uH, edgeInfo, longestRear, BD, rr, er, er2, nameGen); signDone = true; }
    for (let i = 0; i < n && !det; i++) {
      const E = edgeInfo[i]; if (!E) continue; const j = (i + 1) % n; const { L, nx, nz, street } = E; const front = i === b.f;
      const PW = F && F.walls[i];
      if (PW) { // photo wall: texture column 0 is vertex j (left when seen from the street), column 1 is vertex i
        const P = photoBuf(PW.a), r = PW.r, i0 = P.n, yT = PW.H, v0 = 1 - (r[1] + r[3]), v1 = 1 - r[1];
        const rep = PW.rep || 1;
        if (rep === 1) { P.v(X[i], 0, Z[i], nx, 0, nz, r[0] + r[2], v0); P.v(X[i], yT, Z[i], nx, 0, nz, r[0] + r[2], v1); P.v(X[j], yT, Z[j], nx, 0, nz, r[0], v1); P.v(X[j], 0, Z[j], nx, 0, nz, r[0], v0); P.quad(i0, i0 + 1, i0 + 2, i0 + 3); }
        else for (let q = 0; q < rep; q++) { // a borrowed front repeated along a terrace; every second copy mirrored, as semi-detached pairs are
          const t0 = q / rep, t1 = (q + 1) / rep, ax = X[i] + (X[j] - X[i]) * t0, az = Z[i] + (Z[j] - Z[i]) * t0, bx = X[i] + (X[j] - X[i]) * t1, bz = Z[i] + (Z[j] - Z[i]) * t1; const fl = PW.mir && (q & 1); const uA = fl ? r[0] : r[0] + r[2], uB = fl ? r[0] + r[2] : r[0]; const k0 = P.n;
          P.v(ax, 0, az, nx, 0, nz, uA, v0); P.v(ax, yT, az, nx, 0, nz, uA, v1); P.v(bx, yT, bz, nx, 0, nz, uB, v1); P.v(bx, 0, bz, nx, 0, nz, uB, v0); P.quad(k0, k0 + 1, k0 + 2, k0 + 3);
        }
        if (front) signDone = true; continue;
      }
      const nB = L < 2.1 ? 1 : Math.max(1, Math.round(L / 3)); const blankOnly = L < 2.1;
      for (let s = 0; s < levels; s++) {
        const y0 = s === 0 ? 0 : gH + (s - 1) * uH, y1 = s === 0 ? gH : gH + s * uH; const row = s === 0 ? gRow : uRow; const tint = s === 0 ? tintG : S.tint;
        const top = s === levels - 1; const yTop = top ? y1 + S.parapet : y1;
        for (let k = 0; k < nB; k++) {
          const t0 = k / nB, t1 = (k + 1) / nB; const ax = X[i] + (X[j] - X[i]) * t0, az = Z[i] + (Z[j] - Z[i]) * t0, bx = X[i] + (X[j] - X[i]) * t1, bz = Z[i] + (Z[j] - Z[i]) * t1;
          let col = 3; const q = rr();
          if (!blankOnly) {
            switch (S.kind) {
              case 'house': if (s === 0) { if (front) col = k === Math.floor(nB / 2) ? 1 : 0; else if (i === longestRear && L > 5) col = k === Math.floor(nB / 2) ? 2 : (q < 0.6 ? 0 : 3); else col = (L > 6.5 && q < 0.35) ? 0 : 3; } else { if (front) col = q < 0.5 ? 0 : 1; else if (i === longestRear && L > 5) col = q < 0.45 ? 0 : q < 0.7 ? 2 : 3; else col = (L > 6.5 && q < 0.3) ? 2 : 3; } break;
              case 'shed': col = s === 0 && front ? (k === 0 && L > 2.7 && b.fd < 25 ? 0 : 1) : (q < 0.2 ? 2 : 3); break;
              case 'town': if (s === 0) col = street ? (nB === 1 ? 1 : nB === 2 ? k : [0, 1, 2][(k + (nB > 3 ? 2 : 0)) % 3]) : 3; else col = street ? Math.floor(q * 3) : (L > 5 && q < 0.35 ? Math.floor(q * 9) % 3 : 3); break;
              case 'office': if (s === 0) col = (front && k === Math.floor(nB / 2)) ? 1 : (street || q < 0.6 ? (q < 0.5 ? 0 : 2) : 3); else col = street || q < 0.7 ? Math.floor(q * 3) % 3 : 3; break;
              case 'apart': if (s === 0) col = (front && k === Math.floor(nB / 2)) ? 1 : (q < 0.7 ? 0 : 3); else col = q < 0.3 ? 0 : q < 0.8 ? 1 + Math.floor(q * 10) % 2 : 3; break;
              case 'bigbox': case 'industrial': if (S.retail) { col = s === 0 ? ((front || street) && L > 5 ? (k % 3 === 1 ? 1 : (q < 0.5 ? 0 : 2)) : (q < 0.12 ? 0 : 3)) : ((front || street) && q < 0.4 ? Math.floor(q * 7.5) % 3 : 3); break; }
                col = (s === 0 && (front || street) && L > 5) ? ((k % 4 === 1) ? 1 : (k % 4 === 3 ? 2 : 0)) : (q < 0.5 ? 0 : 3); if (s > 0) col = q < 0.5 ? 0 : 3; break;
              case 'church': col = L > 7 ? [1, 0, 1, 2][k % 4] : (nB === 1 && L > 3.2 ? 0 : 3); break;
            }
          }
          const lit = (col !== 3 && rr() < (s === 0 && (S.kind === 'town') ? 0.85 : 0.55)) ? 1 : 0;
          bay(walls, ax, az, bx, bz, y0, yTop, nx, nz, row, col, tint, s === 0 ? 0.84 : 1, 1, lit);
        }
      }
      // shop sign on the front edge
      const cat = b.s || (S.kind === 'town' && hash2(b.id, 3, 1) < 0.8 ? 'shop' : null);
      if (front && cat && !signDone && L > 3 && (S.kind === 'town' || S.kind === 'bigbox' || S.kind === 'office') && b.fd < 45) {
        signDone = true; const real = REAL_NAMES && b.pn ? b.pn : null; const nm = real ? { text: real[0], style: nameGen.styleFor(cat) } : nameGen.make(b.id, cat); const dx = (X[j] - X[i]) / L, dz = (Z[j] - Z[i]) / L;
        // several real businesses share a long frontage: one fascia each
        const nSig = real && S.kind === 'town' ? Math.max(1, Math.min(real.length, Math.floor(L / 4.5))) : 1; const segL = L / nSig;
        for (let q = 1; q < nSig; q++) { const cx2 = X[i] + dx * segL * (q + 0.5), cz2 = Z[i] + dz * segL * (q + 0.5); const dark2 = (tintG[0] + tintG[1] + tintG[2]) < 0.9; signs.push({ x: cx2 + nx * 0.06, z: cz2 + nz * 0.06, y: gH * 0.9, w: Math.min(segL * 0.84, 7), h: gH * 0.12, dx, dz, nx, nz, text: real[q], style: 'serif', bg: tintG, fg: dark2 ? '#e9d28a' : '#1c1a17' }); }
        const mx = nSig > 1 ? X[i] + dx * segL * 0.5 : (X[i] + X[j]) / 2, mz = nSig > 1 ? Z[i] + dz * segL * 0.5 : (Z[i] + Z[j]) / 2; const Lq = segL;
        if (S.kind === 'town') { const dark = (tintG[0] + tintG[1] + tintG[2]) < 0.9; signs.push({ x: mx + nx * 0.06, z: mz + nz * 0.06, y: gH * 0.9, w: Math.min(Lq * 0.84, 7), h: gH * 0.12, dx, dz, nx, nz, text: nm.text, style: nm.style, bg: tintG, fg: dark ? '#e9d28a' : '#1c1a17' }); }
        else { const bc = pick(BRAND_COLORS, rr()); signs.push({ x: mx + nx * 0.12, z: mz + nz * 0.12, y: Math.min(h - 1.1, Math.max(3.4, h * 0.72)), w: Math.min(Lq * 0.55, 11), h: Math.min(1.5, h * 0.2), dx, dz, nx, nz, text: nm.text, style: 'board', bgHex: bc, fg: '#ffffff' }); }
      }
    }
    // ---- roof
    const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux; const m = metres[S.roof] || 2;
    if (b.r === 1) {
      const pitch = S.kind === 'church' ? 1.15 : S.kind === 'industrial' || S.kind === 'bigbox' ? 0.22 : S.kind === 'shed' ? 0.3 : 0.68; const col = S.roof === 'metalRoof' ? pick(INDUSTRIAL_TINTS, rr()) : WHITE; const cRow = rows[F || S.upper === 'brickUpper' ? 'brickUpper' : S.upper === 'stoneUpper' ? 'stoneUpper' : 'houseUpper']; const cTint = F ? [0.74, 0.5, 0.42] : S.tint;
      // Irish street buildings carry their ridge parallel to the street: narrow-fronted plots get a pitched front range and a flat rear return
      let across = false, sf = 1;
      if (b.f >= 0 && b.fd < 32 && (S.kind === 'town' || S.kind === 'office' || S.kind === 'apart' || (S.kind === 'house' && hw / hd < 2.3))) { const j = (b.f + 1) % n; const fx = X[j] - X[b.f], fz = Z[j] - Z[b.f]; const fl = Math.hypot(fx, fz) || 1; if (Math.abs(fx * ux + fz * uz) / fl < 0.5 && hw > hd * 1.12) { across = true; sf = ((X[j] + X[b.f]) / 2 - cx) * ux + ((Z[j] + Z[b.f]) / 2 - cz) * uz > 0 ? 1 : -1; } }
      if (!across) {
        const rise = BD && BD.rise ? BD.rise : S.kind === 'church' ? hd * pitch : Math.min(hd * pitch, F ? 3.0 : 4.4);
        if (det) { gable3d(D, roofBuf(S.roof), cx, cz, ux, uz, vx, vz, hw, hd, h, rise, m, col, S.d3); chimneys3d(D, BD, S, cx, cz, ux, uz, vx, vz, hw, h, rise, rr, S.kind === 'house' ? (hw > 7 ? 2 : hw > 3 ? 1 : 0) : 0); }
        else gableRoof(roofBuf(S.roof), walls, cx, cz, ux, uz, vx, vz, hw, hd, h, rise, rise / hd, m, col, uRow, S.tint);
        if (!det && S.kind === 'house' && hw > 3) { const s = rr() < 0.5 ? 1 : -1; chimney(walls, cx + ux * (hw - 0.9) * s, cz + uz * (hw - 0.9) * s, ux, uz, vx, vz, h + rise - 0.5, h + rise + 1.05, cRow, cTint); if (hw > 7 && rr() < 0.7) chimney(walls, cx - ux * (hw - 0.9) * s, cz - uz * (hw - 0.9) * s, ux, uz, vx, vz, h + rise - 0.5, h + rise + 1.05, cRow, cTint); }
        if (S.kind === 'church') spire(roofBuf('stone'), roofBuf('slate'), cx + ux * (hw - 2.2), cz + uz * (hw - 2.2), Math.min(2.6, hd * 0.6), h + rise * 0.5, metres);
      } else {
        const depth = hw * 2; const dp = depth > 12.5 ? Math.min(9.5, depth * 0.55) : depth; const half = dp / 2; const fcx = cx + ux * sf * (hw - half), fcz = cz + uz * sf * (hw - half); const rise = Math.min(half * pitch, 3.3);
        if (det) { gable3d(D, roofBuf(S.roof), fcx, fcz, vx, vz, ux, uz, hd, half, h, rise, m, col, S.d3); chimneys3d(D, BD, S, fcx, fcz, vx, vz, ux, uz, hd, h, rise, rr, S.kind !== 'apart' ? (hd > 5 ? 2 : 1) : 0); }
        else gableRoof(roofBuf(S.roof), walls, fcx, fcz, vx, vz, ux, uz, hd, half, h, rise, rise / half, m, col, uRow, S.tint);
        if (!det && S.kind !== 'apart') { const s = rr() < 0.5 ? 1 : -1; chimney(walls, fcx + vx * (hd - 0.55) * s, fcz + vz * (hd - 0.55) * s, vx, vz, ux, uz, h + rise - 0.6, h + rise + 1.0, cRow, cTint); }
        if (dp < depth) { const R = roofBuf('flatRoof'), mm = metres.flatRoof || 4; const rh = hw - half, rcx = cx - ux * sf * half, rcz = cz - uz * sf * half, i0 = R.n, y = h + 0.03; let k = 0; for (const [a, c] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) { const px = rcx + ux * rh * a + vx * hd * c, pz = rcz + uz * rh * a + vz * hd * c; R.v(px, y, pz, 0, 1, 0, px / mm, pz / mm); R.c(1, 1, 1); k++; } R.quad(i0, i0 + 1, i0 + 2, i0 + 3); }
      }
    } else if (b.r === 2 && b.rv) {
      const R = roofBuf(S.roof); const bx0 = ox + b.c[0], bz0 = oz + b.c[1]; const rv = b.rv, ri = b.ri; const col = WHITE;
      for (let k = 0; k < ri.length; k += 3) {
        let a = ri[k] * 3, c = ri[k + 1] * 3, d = ri[k + 2] * 3;
        let p0 = [bx0 + rv[a] / 100, h + rv[a + 1] / 100, bz0 + rv[a + 2] / 100], p1 = [bx0 + rv[c] / 100, h + rv[c + 1] / 100, bz0 + rv[c + 2] / 100], p2 = [bx0 + rv[d] / 100, h + rv[d + 1] / 100, bz0 + rv[d + 2] / 100];
        let e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2], e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
        let nX = e1y * e2z - e1z * e2y, nY = e1z * e2x - e1x * e2z, nZ = e1x * e2y - e1y * e2x; if (nY < 0) { const t = p1; p1 = p2; p2 = t; nX = -nX; nY = -nY; nZ = -nZ; }
        const nl = Math.hypot(nX, nY, nZ); if (nl < 1e-6) continue; nX /= nl; nY /= nl; nZ /= nl;
        // slope-aligned UV basis: t along the eave (horizontal), bt up the slope
        let tx = -nZ, tz = nX; const tl = Math.hypot(tx, tz); if (tl < 1e-4) { tx = 1; tz = 0; } else { tx /= tl; tz /= tl; }
        const btx = nY * tz, bty = nZ * tx - nX * tz, btz = -nY * tx; const i0 = R.n;
        for (const p of [p0, p1, p2]) { R.v(p[0], p[1], p[2], nX, nY, nZ, (p[0] * tx + p[2] * tz) / m, (p[0] * btx + p[1] * bty + p[2] * btz) / m); R.c(col[0], col[1], col[2]); }
        R.tri(i0, i0 + 1, i0 + 2);
      }
    } else { // flat roof cap
      const R = roofBuf(S.roof === 'slate' || S.roof === 'rooftile' ? 'flatRoof' : S.roof); const mm = metres[S.roof === 'slate' || S.roof === 'rooftile' ? 'flatRoof' : S.roof] || 4; const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(X[i], Z[i]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []); const i0 = R.n; const col = S.roof === 'metalRoof' ? pick(INDUSTRIAL_TINTS, rr()) : FLAT_TINT; const y = h + (S.parapet ? 0.02 : 0.0) + (S.parapet ? S.parapet - 0.3 : 0);
      for (let i = 0; i < n; i++) { R.v(X[i], y, Z[i], 0, 1, 0, X[i] / mm, Z[i] / mm); R.c(col[0], col[1], col[2]); }
      for (const t of tris) { // ensure upward-facing winding
        const ax = X[t[1]] - X[t[0]], az = Z[t[1]] - Z[t[0]], bx = X[t[2]] - X[t[0]], bz = Z[t[2]] - Z[t[0]]; if (az * bx - ax * bz > 0) R.tri(i0 + t[0], i0 + t[1], i0 + t[2]); else R.tri(i0 + t[0], i0 + t[2], i0 + t[1]);
      }
      roofKit(D, X, Z, n, cx, cz, Math.cos(ang), Math.sin(ang), hw, hd, y, polyArea(X, Z, n), b.id || 1, S.roof === 'metalRoof');
    }
    // ---- collider
    const area = polyArea(X, Z, n); let asBox = area / (hw * hd * 4) > 0.86;
    // A box is the cheap collider for a nearly rectangular footprint, but the corner it fills in (the notch of an L) must not be in a street: that is a wall nobody can see.
    if (asBox && area / (hw * hd * 4) < 0.975 && graph) { const ux = Math.cos(ang), uz = Math.sin(ang); for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const px = cx + ux * hw * su - uz * hd * sv, pz = cz + uz * hw * su + ux * hd * sv; const nr = graph.nearest(px, pz, 12, e => e.cls <= 8); if (nr && nr.d < nr.edge.width / 2 + 0.3) { asBox = false; break; } } }
    if (asBox) boxes.push([cx, cz, hw, hd, ang, h + 1.5]); else for (let i = 0; i < n; i++) { const j = (i + 1) % n; segs.push(X[i], Z[i], X[j], Z[j], h + 1.5); }
  }
  if (wd && wd.extras) { const T = wd.tile || 250; buildExtras(D, wd.extras.filter(e => { const x = e.pts ? e.pts[0][0] : e.x, z = e.pts ? e.pts[0][1] : e.z; return x >= ox && x < ox + T && z >= oz && z < oz + T; })); }
  if (td.gk && !NO_GARDENS) { yield; gardenKit(D, td.gk); }   // what stands in the back gardens
  for (const s of D.signs) signs.push(s); for (const q of D.boxes) boxes.push(q); for (const v of D.segs) segs.push(v);
  return { walls, roofs, signs, boxes, segs, cyl, landmarks, photos, detail: D };
}
const FLAT_TINT = [1.3, 1.26, 1.2];
// What stands on a flat roof: air handling plant, a stair or lift overrun, rows of roof lights on the big sheds and malls, and the lap
// lines of the roof sheets. INFERRED from the size of the roof alone; nothing here is surveyed.
function roofKit(D, X, Z, n, cx, cz, ux, uz, hw, hd, y, area, seed, metal) {
  if (area < 160) return; const T = D.trim, vx = -uz, vz = ux; let s = (seed * 2654435761) >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const inside = (px, pz) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((Z[i] > pz) !== (Z[j] > pz) && px < (X[j] - X[i]) * (pz - Z[i]) / (Z[j] - Z[i]) + X[i]) c = !c; return c; };
  const at = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  const fits = (u, v, a, b, mg = 1.2) => { for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const w = at(u + p * (a + mg), v + q * (b + mg)); if (!inside(w[0], w[1])) return false; } return true; };
  const box = (u, v, a, b, y0, y1, col, top = col) => { const C = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([p, q]) => at(u + p, v + q));
    for (let i = 0; i < 4; i++) { const p = C[i], q = C[(i + 1) % 4], k = i % 2 ? 0.8 : 1; T.flatQuad([q[0], y0, q[1]], [p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]], null, [col[0] * k, col[1] * k, col[2] * k]); }
    T.flatQuad([C[3][0], y1, C[3][1]], [C[2][0], y1, C[2][1]], [C[1][0], y1, C[1][1]], [C[0][0], y1, C[0][1]], null, top); };
  const placed = []; const free = (u, v, a, b) => placed.every(q => Math.abs(q[0] - u) > q[2] + a + 0.8 || Math.abs(q[1] - v) > q[3] + b + 0.8);
  const put = (a, b, tries, f) => { for (let t = 0; t < tries; t++) { const u = (rnd() * 2 - 1) * Math.max(0, hw - a - 1.5), v = (rnd() * 2 - 1) * Math.max(0, hd - b - 1.5); if (fits(u, v, a, b) && free(u, v, a, b)) { placed.push([u, v, a, b]); f(u, v); return true; } } return false; };
  // rows of roof lights down the length of a big roof
  if (area > 1100 && hd > 9) { const rows = hd > 30 ? 3 : hd > 16 ? 2 : 1, gl = [0.5, 0.62, 0.7], kerb = [0.5, 0.5, 0.5];
    for (let r = 0; r < rows; r++) { const v = (rows === 1 ? 0 : (r / (rows - 1) - 0.5) * hd * 1.1); for (let u = -hw + 7; u < hw - 7; u += 13) if (fits(u, v, 3.2, 0.9, 2) && rnd() < 0.9) { placed.push([u, v, 3.2, 0.9]); box(u, v, 3.3, 1.0, y, y + 0.22, kerb); box(u, v, 3.1, 0.8, y + 0.22, y + 0.5, gl, [0.62, 0.76, 0.84]); } } }
  // stair or lift overrun
  if (area > 420 && !metal) put(1.9, 1.5, 12, (u, v) => { const c = [0.66, 0.65, 0.62]; box(u, v, 1.9, 1.5, y, y + 2.5, c, [0.34, 0.34, 0.35]); box(u, v, 2.02, 1.62, y + 2.5, y + 2.6, [0.42, 0.42, 0.43]); });
  // plant: boxed air handling units, each with a darker fan grille on top, and the odd long duct
  const units = Math.min(12, Math.max(1, Math.floor(area / (metal ? 900 : 380)))); const PC = [[0.66, 0.68, 0.7], [0.72, 0.71, 0.66], [0.56, 0.58, 0.6]];
  for (let i = 0; i < units; i++) { const a = 0.7 + rnd() * 1.3, b = 0.55 + rnd() * 0.6, hh = 0.8 + rnd() * 0.9, col = PC[Math.floor(rnd() * 3)];
    put(a, b, 10, (u, v) => { box(u, v, a + 0.12, b + 0.12, y, y + 0.14, [0.3, 0.3, 0.31]); box(u, v, a, b, y + 0.14, y + 0.14 + hh, col); box(u, v, a * 0.72, b * 0.72, y + 0.14 + hh, y + 0.2 + hh, [0.16, 0.16, 0.17]); }); }
  if (area > 700 && !metal) for (let i = 0; i < 2; i++) { const a = 3 + rnd() * 5; put(a, 0.3, 8, (u, v) => { box(u, v, a, 0.3, y + 0.25, y + 0.75, [0.7, 0.71, 0.72]); for (const e of [-a + 0.4, a - 0.4]) box(u + e, v, 0.08, 0.34, y, y + 0.25, [0.3, 0.3, 0.31]); }); }
  // lap lines of the roof sheets on the big roofs: thin dark strips, kept inside the outline
  if (area > 1500 && !metal) { const lap = [0.2, 0.2, 0.21]; for (let u = -hw + 6 + rnd() * 6; u < hw - 3; u += 11) for (let v = -hd; v < hd; v += 5) { const a = at(u, v), b2 = at(u, v + 5); if (!inside(a[0], a[1]) || !inside(b2[0], b2[1])) continue; const w = 0.09; T.flatQuad([a[0] - ux * w, y + 0.012, a[1] - uz * w], [b2[0] - ux * w, y + 0.012, b2[1] - uz * w], [b2[0] + ux * w, y + 0.012, b2[1] + uz * w], [a[0] + ux * w, y + 0.012, a[1] + uz * w], null, lap); } }
}
function polyArea(X, Z, n) { let a = 0; for (let i = 0, j = n - 1; i < n; j = i++) a += X[j] * Z[i] - X[i] * Z[j]; return Math.abs(a / 2); }

// Double-pitched roof: ridge along (ux,uz) with half-length hw, eaves at +-hd along (vx,vz); also closes the two gable walls.
function gableRoof(R, walls, cx, cz, ux, uz, vx, vz, hw, hd, h, rise, pitch, m, col, row, tint) {
  const ov = 0.32, og = 0.18;
  // soffit under the whole roof at wall-head height: a wall that runs a little askew to the roof's box would otherwise leave a slot of sky under the gable
  { const i0 = R.n, y = h - 0.015, S = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + ux * hw * a + vx * hd * b, cz + uz * hw * a + vz * hd * b]); for (const q of S) { R.v(q[0], y, q[1], 0, -1, 0, q[0] / m, q[1] / m); R.c(col[0] * 0.7, col[1] * 0.7, col[2] * 0.7); }
    const ax = S[1][0] - S[0][0], az = S[1][1] - S[0][1], bx = S[3][0] - S[0][0], bz = S[3][1] - S[0][1]; if (az * bx - ax * bz > 0) R.quad(i0 + 3, i0 + 2, i0 + 1, i0); else R.quad(i0, i0 + 1, i0 + 2, i0 + 3); }
  for (const s of [1, -1]) {
    const ex = cx + vx * s * (hd + ov), ez = cz + vz * s * (hd + ov), ey = h - ov * pitch; const L2 = hw + og; const slope = Math.hypot(hd + ov, rise + ov * pitch);
    let nX = vx * s * pitch, nY = 1, nZ = vz * s * pitch; const nl = Math.hypot(nX, nY, nZ); nX /= nl; nY /= nl; nZ /= nl; const i0 = R.n;
    const P = [[ex - ux * L2 * s, ey, ez - uz * L2 * s], [ex + ux * L2 * s, ey, ez + uz * L2 * s], [cx + ux * L2 * s, h + rise, cz + uz * L2 * s], [cx - ux * L2 * s, h + rise, cz - uz * L2 * s]];
    const uvs = [0, 0, 2 * L2 / m, 0, 2 * L2 / m, slope / m, 0, slope / m];
    for (let k = 0; k < 4; k++) { R.v(P[k][0], P[k][1], P[k][2], nX, nY, nZ, uvs[k * 2], uvs[k * 2 + 1]); R.c(col[0], col[1], col[2]); }
    // winding must face up whichever handedness the (u,v) frame has
    const ax = P[1][0] - P[0][0], az = P[1][2] - P[0][2], bx = P[3][0] - P[0][0], bz = P[3][2] - P[0][2]; if (az * bx - ax * bz > 0) R.quad(i0, i0 + 1, i0 + 2, i0 + 3); else R.quad(i0 + 3, i0 + 2, i0 + 1, i0);
  }
  for (const s of [1, -1]) { const gx = cx + ux * hw * s, gz = cz + uz * hw * s; const p0 = [gx - vx * hd, h, gz - vz * hd], p1 = [gx + vx * hd, h, gz + vz * hd], top = [gx, h + rise, gz]; const cr = (p1[0] - p0[0]) * (uz * s) - (p1[2] - p0[2]) * (ux * s); if (cr < 0) wallTri(walls, p0, p1, top, ux * s, uz * s, row, tint); else wallTri(walls, p1, p0, top, ux * s, uz * s, row, tint); }
}
function chimney(buf, px, pz, ux, uz, vx, vz, y0, y1, row, tint) {
  const a = 0.32, c = 0.5; const C = [[px - ux * a - vx * c, pz - uz * a - vz * c], [px + ux * a - vx * c, pz + uz * a - vz * c], [px + ux * a + vx * c, pz + uz * a + vz * c], [px - ux * a + vx * c, pz - uz * a + vz * c]];
  const blank = { v0: row.v0 + (row.v1 - row.v0) * 0.4, v1: row.v0 + (row.v1 - row.v0) * 0.8, storey: row.storey };
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; const dx = C[j][0] - C[i][0], dz = C[j][1] - C[i][1]; const L = Math.hypot(dx, dz); let nx = dz / L, nz = -dx / L; if ((C[i][0] + C[j][0] - 2 * px) * nx + (C[i][1] + C[j][1] - 2 * pz) * nz < 0) { nx = -nx; nz = -nz; bay(buf, C[j][0], C[j][1], C[i][0], C[i][1], y0, y1, nx, nz, blank, 3, tint, 0.9, 0.8, 0); } else bay(buf, C[i][0], C[i][1], C[j][0], C[j][1], y0, y1, nx, nz, blank, 3, tint, 0.9, 0.8, 0); }
  // cap
  const i0 = buf.n; for (const p of C) { buf.v(p[0], y1, p[1], 0, 1, 0, 0.9, blank.v0); buf.c(0.25, 0.22, 0.2, 1); buf.lit.push(0); } buf.quad(i0, i0 + 3, i0 + 2, i0 + 1);
}
function roundTower(stone, slate, cx, cz, r, h, metres) {
  const N = 18, m = metres.stone || 2; const i0 = stone.n;
  for (let k = 0; k <= N; k++) { const a = k / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); const taper = 0.82; stone.v(cx + c * r, 0, cz + s * r, c, 0.05, s, k / N * Math.PI * 2 * r / m, 0); stone.c(1, 1, 1); stone.v(cx + c * r * taper, h, cz + s * r * taper, c, 0.05, s, k / N * Math.PI * 2 * r / m, h / m); stone.c(1, 1, 1); }
  for (let k = 0; k < N; k++) { const a = i0 + k * 2; stone.quad(a, a + 1, a + 3, a + 2); }
  const j0 = slate.n; const rt = r * 0.86, ch = r * 1.6; for (let k = 0; k <= N; k++) { const a = k / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); slate.v(cx + c * rt, h, cz + s * rt, c * 0.8, 0.6, s * 0.8, k / N * 4, 0); slate.c(0.7, 0.7, 0.7); slate.v(cx, h + ch, cz, c * 0.8, 0.6, s * 0.8, k / N * 4, 1); slate.c(0.7, 0.7, 0.7); }
  for (let k = 0; k < N; k++) { const a = j0 + k * 2; slate.tri(a, a + 1, a + 2); }
}
function spire(stone, slate, cx, cz, r, baseY, metres) { // simple square bell tower with pyramid spire
  const m = metres.stone || 2, top = baseY + 9; const C = [[cx - r, cz - r], [cx + r, cz - r], [cx + r, cz + r], [cx - r, cz + r]];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; const a = C[i], b = C[j]; stone.flatQuad([a[0], 0, a[1]], [a[0], top, a[1]], [b[0], top, b[1]], [b[0], 0, b[1]], [0, 0, 0, top / m, 2 * r / m, top / m, 2 * r / m, 0], [1, 1, 1]); }
  const ap = [cx, top + r * 4.2, cz]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; const a = C[i], b = C[j]; const i0 = slate.n; const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz; const l = Math.hypot(mx, mz) || 1; const nx = mx / l * 0.95, nz = mz / l * 0.95; slate.v(a[0], top, a[1], nx, 0.3, nz, 0, 0); slate.c(0.8, 0.8, 0.8); slate.v(ap[0], ap[1], ap[2], nx, 0.3, nz, 0.5, 2); slate.c(0.8, 0.8, 0.8); slate.v(b[0], top, b[1], nx, 0.3, nz, 1, 0); slate.c(0.8, 0.8, 0.8); slate.tri(i0, i0 + 1, i0 + 2); }
}
function ruin(stone, X, Z, n, h, id, m) { // roofless stone shell with a ragged skyline, both faces
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n; const hi = h * (0.5 + 0.5 * hash2(i, id, 3)), hj = h * (0.5 + 0.5 * hash2(j % n, id, 3)); const L = Math.hypot(X[j] - X[i], Z[j] - Z[i]);
    const uv = [0, 0, 0, hi / m, L / m, hj / m, L / m, 0];
    stone.flatQuad([X[i], 0, Z[i]], [X[i], hi, Z[i]], [X[j], hj, Z[j]], [X[j], 0, Z[j]], uv, [0.9, 0.9, 0.88]);
    stone.flatQuad([X[j], 0, Z[j]], [X[j], hj, Z[j]], [X[i], hi, Z[i]], [X[i], 0, Z[i]], uv, [0.6, 0.6, 0.6]);
  }
}

// ---------- houses and street buildings as real geometry (facade3d.js) ----------
const MAT3 = { brickUpper: 'brickWall', brickGround: 'brickWall', stoneUpper: 'stone', stoneGround: 'stone' };
// A measured description (data/buildings.json) overrides the guessed style.
function applyMeasured(S, BD) {
  if (BD.c) S.tint = hexLin(BD.c); if (BD.cg) S.tintG3 = hexLin(BD.cg);
  if (BD.mat) S.mat3 = BD.mat; if (BD.matG) S.matG3 = BD.matG;
  if (BD.roof) S.roof = BD.roof; if (BD.kind) S.kind = BD.kind;
}
function detailedWalls(D, b, X, Z, n, S, h, levels, gH, uH, edgeInfo, longestRear, BD, rr, er, er2, nameGen) {
  const st = Object.assign(autoStyle(S.kind, er, er2, rr), BD && BD.style);
  const um = S.mat3 || MAT3[S.upper] || 'renderWall', gm = S.matG3 || S.mat3 || MAT3[S.ground] || 'renderWall';
  const BR = [[0.97, 0.93, 0.9], [1.06, 0.9, 0.74], [0.8, 0.8, 0.82], [1.12, 1.02, 0.82], [0.9, 0.78, 0.74]][Math.floor(er * 4.999)] || [0.97, 0.93, 0.9]; const uc = um === 'renderWall' || S.mat3 ? S.tint : um === 'brickWall' ? BR : [1, 1, 1], gc = S.tintG3 || (gm === 'renderWall' ? (um === 'renderWall' ? S.tint : [0.9, 0.88, 0.82]) : gm === um ? uc : gm === 'brickWall' ? BR : [1, 1, 1]);
  const H = h + (b.r === 0 ? S.parapet || 0 : 0);
  const bands = gm === um && gc === uc || levels === 1 ? [{ y0: 0, y1: H + 1, mat: levels === 1 ? gm : um, c: levels === 1 ? gc : uc }] : [{ y0: 0, y1: gH, mat: gm, c: gc }, { y0: gH, y1: H + 1, mat: um, c: uc }];
  let fi = b.f; if (fi < 0 || !edgeInfo[fi]) { let best = 0; for (let i = 0; i < n; i++) if (edgeInfo[i] && edgeInfo[i].L > best) { best = edgeInfo[i].L; fi = i; } }
  const cat = b.s || (S.kind === 'town' && hash2(b.id, 3, 1) < 0.8 ? 'shop' : null); const tintG = S.tintG || S.tint;
  S.d3 = { gmat: um, gc: uc, gutter: hexLin(st.gutter), fascia: hexLin(st.gutter === '#1c1c1c' ? '#ecebe6' : st.gutter) };
  let u0 = 0;
  for (let i = 0; i < n; i++) {
    const E = edgeInfo[i]; if (!E) continue; const j = (i + 1) % n; const W = wallFrame(X[j], Z[j], X[i], Z[i], u0); u0 += E.L;
    // b.e (tools/build_world.mjs): bit i is set when wall i looks out on open ground and not straight into the next building
    const ex = b.e === undefined || i >= 30 ? null : !!(b.e >> i & 1);
    let role = i === fi ? 'front' : E.street ? 'street' : i === longestRear ? 'rear' : 'side';
    if (ex === true && role === 'side') role = E.L > 5 && S.kind === 'house' && Math.abs(E.nx * edgeInfo[fi].nx + E.nz * edgeInfo[fi].nz) > 0.8 ? 'rear' : 'sideOpen'; else if (ex === false && (role === 'rear' || role === 'side')) role = 'blind';
    const mw = BD && BD.walls && BD.walls[i]; let open;
    if (mw && mw.open) open = mw.open.map(o => ({ ...o, doors: o.doors && o.doors.map(d => ({ ...d })) }));
    else {
      let shops = null;
      if (S.kind === 'town' && cat && (role === 'front' || role === 'street') && E.L >= 3.2 && b.fd < 45) {
        const real = REAL_NAMES && b.pn ? b.pn : null; const ns = real ? Math.max(1, Math.min(real.length, Math.floor(E.L / 4.5))) : E.L > 11 ? Math.round(E.L / 6) : 1; shops = [];
        for (let q = 0; q < ns; q++) { const nm = real ? { text: real[q], style: nameGen.styleFor(cat) } : nameGen.make(b.id + q * 131 + (role === 'street' ? 977 : 0), cat); const c = q === 0 ? tintG : FRONT_TINTS[Math.floor(hash2(b.id, q, 7) * FRONT_TINTS.length)]; shops.push({ c, text: nm.text, style: nm.style, pub: cat === 'pub' || cat === 'bar' || cat === 'nightclub' }); }
      }
      open = E.L < 2.1 ? [] : autoWall(S.kind, role, E.L, H, levels, gH, uH, st, rr, shops);
    }
    const wdsc = { H, bands: mw && (mw.c || mw.mat) ? bands.map(q => ({ ...q, c: mw.c ? hexLin(mw.c) : q.c, mat: mw.mat || q.mat })) : bands, open, strings: mw && mw.strings, plinth: mw && mw.plinth, quoins: mw && mw.quoins,
      pipe: mw && mw.pipe !== undefined ? mw.pipe : role === 'front' && E.L > 3.5 ? 0.16 : null, pipeC: st.gutter };
    buildWall(D, W, wdsc, (b.id % 9973) * 0.37 + i * 11.3, rr);
    if (!mw) wallFittings(D, W, role, S.kind, E.L, H, levels, gH, open, k => hash2(b.id + i * 31, k, 77));
  }
}
function chimneys3d(D, BD, S, cx, cz, ux, uz, vx, vz, hw, h, rise, rr, nAuto) {
  const d3 = S.d3 || {}; const o = { mat: d3.gmat === 'brickWall' || rr() < 0.35 ? 'brickWall' : 'renderWall' }; o.c = o.mat === 'brickWall' ? [0.95, 0.9, 0.86] : d3.gc;
  if (BD && BD.chim) { for (const c of BD.chim) chimney3d(D, cx + ux * hw * (c.t * 2 - 1), cz + uz * hw * (c.t * 2 - 1), ux, uz, vx, vz, h + rise - 0.55, h + rise + (c.h || 1.0), { w: c.w, d: c.d, mat: c.mat || o.mat, c: c.c ? hexLin(c.c) : c.mat && c.mat !== o.mat ? [0.95, 0.9, 0.86] : o.c, pots: c.pots }); return; }
  if (!nAuto) return; const s = rr() < 0.5 ? 1 : -1; const at = hw - 0.75;
  chimney3d(D, cx + ux * at * s, cz + uz * at * s, ux, uz, vx, vz, h + rise - 0.55, h + rise + 1.0, o);
  if (nAuto > 1 && rr() < 0.7) chimney3d(D, cx - ux * at * s, cz - uz * at * s, ux, uz, vx, vz, h + rise - 0.55, h + rise + 1.0, o);
}
