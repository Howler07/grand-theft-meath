// Builds the renderable content (and collision description) of one 250 m world tile.
import * as THREE from 'three';
import { GeoBuf } from './geobuf.js';
import { buildTileBuildingsSteps } from './buildings.js';
import { housePlot } from './plots.js';
import { buildRoadSigns } from './roadsigns.js';
import { buildRoadDetail, createRoadDecalMaterial } from './roaddetail.js';
import { listLandmarks, buildLandmark } from './landmarks.js';
import { F, NF } from './roadgraph.js';
import { hash2, mulberry32 } from '../core/util.js';

const KERB = 0.13;
const COVER_TINT = { base: [0.93, 0.98, 0.9], park: [1, 1.02, 0.96], pitch: [0.82, 1.08, 0.78], play: [1.25, 0.8, 0.6], cem: [0.88, 0.94, 0.84], scrub: [0.72, 0.84, 0.6], school: [0.96, 1, 0.92], garden: [0.9, 1.0, 0.84] };
const FIELD_TINTS = [[1, 1, 1], [0.92, 1.05, 0.85], [1.08, 1.04, 0.82], [0.86, 0.98, 0.84], [1.12, 1.0, 0.75], [0.95, 1.08, 0.9], [1.02, 0.95, 0.8], [0.9, 1.0, 0.95]];
const WHITE = [0.86, 0.86, 0.84], YELLOW = [0.83, 0.62, 0.1];
const GROUND = { order: 0.5 }; // after walls, so ground hidden behind buildings is rejected by the depth test
const tmpP = { x: 0, z: 0, dx: 0, dz: 0 }, tmpQ = { x: 0, z: 0, dx: 0, dz: 0 };
const dummy = new THREE.Object3D(); const col = new THREE.Color();

export class TileBuilder {
  constructor(world) { this.world = world; this.M = world.materials; this.P = world.props; this.facade = world.facade; }

  // Build a whole tile now (loading screen, tests).
  build(tile) { const it = this.buildSteps(tile); let r; do r = it.next(); while (!r.done); return r.value; }
  // The same work as a generator that pauses between sections, so World.update can spread one tile over several frames.
  *buildSteps(tile) {
    const w = this.world, td = tile.data, M = this.M; const ox = tile.ox, oz = tile.oz;
    const group = new THREE.Group(); group.name = `tile_${tile.ix}_${tile.iz}`; group.matrixAutoUpdate = false;
    const near = new THREE.Group(); near.matrixAutoUpdate = false; group.add(near); // small props, hidden at distance
    const colSpec = { boxes: [], segs: [], cyl: [], thin: [], poles: [], walkV: [], walkI: [] };
    const add = (geo, mat, { cast = false, recv = true, parent = group, order = 0 } = {}) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; if (order) m.renderOrder = order; parent.add(m); return m; };

    // ---------- ground layers ----------
    const g = td.g || {};
    const flat = (layers, y, metres, colorFn) => {
      const buf = new GeoBuf({ color: colorFn ? 3 : 0 }); let any = false;
      for (const [L, c] of layers) { if (!L) continue; const list = Array.isArray(L) ? L : [L];
        for (const l of list) { const base = buf.n; const v = l.v; const cc = typeof c === 'function' ? c(l) : c;
          for (let i = 0; i < v.length; i += 2) { const x = ox + v[i] / 10, z = oz + v[i + 1] / 10; buf.v(x, l.y ? (l.y[i / 2] ? -1.05 : 0) : y, z, 0, 1, 0, x / metres, z / metres); if (colorFn) buf.c(cc[0], cc[1], cc[2]); }
          for (let i = 0; i < l.i.length; i += 3) buf.tri(base + l.i[i], base + l.i[i + 2], base + l.i[i + 1]); any = true; } }
      return any ? buf : null;
    };
    // winding: earcut output orientation varies with ring direction, so make every triangle face up
    const fixUp = buf => { const p = buf.pos, ix = buf.idx; for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3; const ny = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]); if (ny < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } return buf; };
    const mm = M.metres;
    let b;
    if ((b = flat([[g.road]], 0, mm.asphalt))) add(fixUp(b).build(), M.road, GROUND);
    if ((b = flat([[g.lot]], 0, mm.asphaltOld))) add(fixUp(b).build(), M.lot, GROUND);
    if ((b = flat([[g.gravel]], 0, mm.gravel))) add(fixUp(b).build(), M.gravel, GROUND);
    if ((b = flat([[g.wood]], 0, mm.forestFloor))) add(fixUp(b).build(), M.wood, GROUND);
    const pasture = g.farm ? g.farm.filter(l => l.k % 3 !== 0) : null, tillage = g.farm ? g.farm.filter(l => l.k % 3 === 0) : null;
    if ((b = flat([[g.base, COVER_TINT.base], [g.park, COVER_TINT.park], [g.pitch, COVER_TINT.pitch], [g.play, COVER_TINT.play], [g.cem, COVER_TINT.cem], [g.scrub, COVER_TINT.scrub], [g.school, COVER_TINT.school], [g.garden, COVER_TINT.garden], [pasture, l => FIELD_TINTS[l.k % 8]]], 0, mm.grass, true))) add(fixUp(b).build(), M.green, GROUND);
    if ((b = flat([[g.meadow, l => FIELD_TINTS[(l.k + 3) % 8]]], 0, mm.meadow, true))) add(fixUp(b).build(), M.meadow, GROUND);
    if (tillage && (b = flat([[tillage, l => FIELD_TINTS[(l.k + 5) % 8]]], 0, mm.field, true))) add(fixUp(b).build(), M.field, GROUND);
    if ((b = flat([[g.yard, [0.95, 0.95, 0.95]], [g.fyard, [0.8, 0.76, 0.68]], [g.ubase, [0.86, 0.85, 0.83]]], 0, mm.concrete, true))) add(fixUp(b).build(), M.yard, GROUND);
    if (g.bank && (b = flat([[g.bank]], 0, mm.bank))) { fixUp(b); const geo = b.build(); geo.computeVertexNormals(); add(geo, M.bank); }
    if (g.water && (b = flat([[g.water]], -0.95, 6))) add(fixUp(b).build(), M.water);
    // raised footpaths + plazas with kerb faces
    for (const [name, mat, metres] of [['walk', M.walk, mm.pavement], ['plaza', M.plaza, mm.paving]]) {
      const buf = flat([[g[name]]], KERB, metres); if (!buf) continue; fixUp(buf);
      const v0 = colSpec.walkV.length / 3; for (let i = 0; i < buf.pos.length; i++) colSpec.walkV.push(buf.pos[i]); for (const i of buf.idx) colSpec.walkI.push(v0 + i);
      if (name === 'walk' && g.kerb) { const k = g.kerb, kb = new GeoBuf({}), km = mm.kerb || 1, top = KERB + 0.004; for (let i = 0; i < k.length; i += 4) { const x0 = ox + k[i] / 10, z0 = oz + k[i + 1] / 10, x1 = ox + k[i + 2] / 10, z1 = oz + k[i + 3] / 10; const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.02) continue; const nx = (z1 - z0) / L, nz = -(x1 - x0) / L; const u = (x0 + z0) / km, i0 = kb.n; kb.v(x0, 0, z0, nx, 0, nz, u, 0); kb.v(x0, top, z0, nx, 0, nz, u, KERB / km); kb.v(x1, top, z1, nx, 0, nz, u + L / km, KERB / km); kb.v(x1, 0, z1, nx, 0, nz, u + L / km, 0); kb.quad(i0, i0 + 1, i0 + 2, i0 + 3); const i1 = kb.n, w2 = 0.15; for (const [x, z, o, uu] of [[x0, z0, 0, u], [x0, z0, w2, u], [x1, z1, w2, u + L / km], [x1, z1, 0, u + L / km]]) kb.v(x - nx * o, top, z - nz * o, 0, 1, 0, uu, (0.13 + o) / km); kb.quad(i1, i1 + 1, i1 + 2, i1 + 3);
        const c0 = colSpec.walkV.length / 3; colSpec.walkV.push(x0, 0, z0, x0, KERB, z0, x1, KERB, z1, x1, 0, z1); colSpec.walkI.push(c0, c0 + 1, c0 + 2, c0, c0 + 2, c0 + 3); } if (!kb.empty) add(kb.build(), M.kerb, GROUND); }
      add(buf.build(), mat, GROUND);
    }

    yield;
    // ---------- road markings ----------
    const mk = new GeoBuf({ color: 3, uv: false });
    for (const e of tile.edges) this.edgeMarkings(mk, e);
    for (const c of tile.crossings) this.crossing(mk, c);
    if (td.ps) for (let i = 0; i < td.ps.length; i += 3) { const x = td.ps[i], z = td.ps[i + 1], a = td.ps[i + 2]; const dx = Math.cos(a), dz = Math.sin(a); for (const s of [-1, 1]) { const px = x - dz * 1.2 * s, pz = z + dx * 1.2 * s; quadAt(mk, px - dx * 2.3, pz - dz * 2.3, px + dx * 2.3, pz + dz * 2.3, 0.05, 0.02, WHITE); } }
    // sports pitches: white lines on the grass. The rectangle is the mapped one; the markings follow the rule book for the game (1 Gaelic games, 2 soccer, 3 rugby), not a photo. INFERRED.
    if (td.pit) for (let i = 0; i < td.pit.length; i += 6) pitchLines(mk, td.pit[i], td.pit[i + 1], td.pit[i + 2], td.pit[i + 3], td.pit[i + 4], td.pit[i + 5]);
    if (!mk.empty) add(mk.build(), M.marking, { order: 1 });
    // manholes, gullies, trench repairs, crack sealing, wheel tracks and oil stains
    { const rd = buildRoadDetail(tile, this.world.graph, td); if (rd) add(rd, M.roadDecal || (M.roadDecal = createRoadDecalMaterial(this.world.game?.renderer)), { order: 1 }); }

    yield;
    // ---------- buildings ----------
    const B = yield* buildTileBuildingsSteps(td, ox, oz, this.facade.rows, w.graph, w.nameGen, mm, w.data);
    yield;
    if (!B.walls.empty) add(B.walls.build(), this.facade.material, { cast: true });
    yield;
    for (const k in B.roofs) if (!B.roofs[k].empty) { add(B.roofs[k].build(), M[k], { cast: true }); yield; }
    for (const k in B.photos) if (!B.photos[k].empty) { add(B.photos[k].build(), w.facadePhotoMaterial(+k), { cast: true }); yield; }
    // each of these is a merge of thousands of small pieces, so each gets a frame of its own
    { const D3 = B.detail; for (const k in D3.roofs) if (!D3.roofs[k].empty) { add(D3.roofs[k].build(), M[k] || M.slate, { cast: true }); yield; } for (const k in D3.walls) if (!D3.walls[k].empty) { add(D3.walls[k].build(), M[k] || M.renderWall, { cast: true }); yield; }
      if (!D3.trim.empty) { add(D3.trim.build(), M.trim, { cast: true }); yield; } if (!D3.fine.empty) { add(D3.fine.build(), M.trim, { parent: near }); yield; } if (!D3.yard.empty) { const close = new THREE.Group(); close.matrixAutoUpdate = false; close.visible = false; group.add(close); tile.close = close; add(D3.yard.build(), M.trim, { parent: close }); yield; } if (!D3.glass.empty) add(D3.glass.build(), M.glass3d, { recv: false, cast: true }); /* panes cast shadows: a building is not a lantern the sun shines straight through */ }
    colSpec.boxes = B.boxes; colSpec.segs = B.segs; colSpec.cyl = B.cyl;
    yield;
    if (B.signs.length) this.signs(B.signs, near, tile);
    yield;
    // ---------- landmarks (hand-modelled, see landmarks.js) ----------
    { const T = w.data.tile || 250, lms = B.landmarks.slice(); for (const L of listLandmarks(w.data)) if (L.kind === 'free' && L.x >= ox && L.x < ox + T && L.z >= oz && L.z < oz + T) lms.push({ key: L.key, info: { x: L.x, z: L.z, worldData: w.data } });
      for (const l of lms) { try { const R = buildLandmark(l.key, l.info, {}); group.add(R.group); for (const b of R.boxes) colSpec.boxes.push(b); for (const c of R.cyl) colSpec.cyl.push(c); R.group.traverse(o => { if (o.material && o.material.name === 'lm-window') w.lmWindow = o.material; }); } catch (err) { console.warn('landmark failed', l.key, err); } } }

    yield;
    // ---------- soft contact shadow where walls meet the ground ----------
    { const cb = new GeoBuf({ color: 4, uv: false }), Y = KERB + 0.012; const strip2 = (x0, z0, x1, z1, nx, nz) => { let p = 0, pa = 0.5; for (const [w2, a] of [[0.22, 0.24], [0.9, 0]]) { const i = cb.n; for (const [x, z, o, al] of [[x0, z0, p, pa], [x1, z1, p, pa], [x1, z1, w2, a], [x0, z0, w2, a]]) { cb.v(x + nx * o, Y, z + nz * o, 0, 1, 0); cb.c(0, 0, 0, al); } cb.quad(i, i + 1, i + 2, i + 3); p = w2; pa = a; } };
      for (const b of colSpec.boxes) { if (b[5] < 1.5) continue; const ux = Math.cos(b[4]), uz = Math.sin(b[4]), vx = -uz, vz = ux; for (const s of [1, -1]) { strip2(b[0] + ux * b[2] * s - vx * b[3], b[1] + uz * b[2] * s - vz * b[3], b[0] + ux * b[2] * s + vx * b[3], b[1] + uz * b[2] * s + vz * b[3], ux * s, uz * s); strip2(b[0] + vx * b[3] * s - ux * b[2], b[1] + vz * b[3] * s - uz * b[2], b[0] + vx * b[3] * s + ux * b[2], b[1] + vz * b[3] * s + uz * b[2], vx * s, vz * s); } }
      for (let i = 0; i < colSpec.segs.length; i += 5) { const [x0, z0, x1, z1] = colSpec.segs.slice(i, i + 4), L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.2) continue; const nx = (z1 - z0) / L, nz = -(x1 - x0) / L; strip2(x0, z0, x1, z1, nx, nz); strip2(x0, z0, x1, z1, -nx, -nz); }
      if (!cb.empty) add(cb.build(), M.contact, { recv: false, parent: near, order: 1 }); }

    yield;
    // ---------- barriers (walls, hedges, fences) + bridge parapets ----------
    const bufs = { stone: new GeoBuf({ color: 3 }), renderWall: new GeoBuf({ color: 3 }), blockWall: new GeoBuf({ color: 3 }), dash: new GeoBuf({ color: 3 }), hedge: new GeoBuf({ color: 3 }), fence: new GeoBuf({ color: 3 }) };
    for (const br of td.bar || []) {
      const p = br.p; const hsh = hash2(Math.round(p[0]), Math.round(p[1]), 7);
      let key, h, th, c = [1, 1, 1], y0 = 0;
      if (br.k === 1) { key = 'hedge'; h = 1.5 + hsh * 0.7; th = 1.0; c = [0.8 + hsh * 0.25, 0.9 + hsh * 0.15, 0.8]; if (br.lo) { h = 0.55; th = 0.6; } } else if (br.k === 2) { key = 'fence'; h = 1.55; th = 0.08; c = [0.8, 0.75, 0.68]; }
      // inferred boundaries between neighbouring plots (tools/build_world.mjs): 5 rendered block wall, 6 timber panel fence, 7 yard wall. One look per estate.
      else if (br.k >= 5) { const eh = hash2(Math.floor(p[0] / 200), Math.floor(p[1] / 200), 31); if (br.k === 6) { key = 'fence'; h = 1.8; th = 0.07; c = [0.62 + eh * 0.2, 0.52 + eh * 0.16, 0.42 + eh * 0.12]; } else if (br.k === 7) { key = eh < 0.5 ? 'stone' : 'renderWall'; h = 2.1 + eh * 0.5; th = 0.34; c = key === 'stone' ? [0.95, 0.95, 0.95] : [0.74, 0.73, 0.7]; } else { const look = hash2(Math.floor(p[0] / 200), Math.floor(p[1] / 200), 57); key = look < 0.55 ? 'blockWall' : look < 0.8 ? 'dash' : 'renderWall'; h = 1.7 + eh * 0.25; th = 0.22; const t = key === 'blockWall' ? 0.92 + eh * 0.16 : 0.66 + eh * 0.22; c = [t, t * 0.985, t * 0.95]; } } else { key = hsh < 0.55 ? 'stone' : 'renderWall'; h = 1.0 + hsh * 0.5; th = 0.3; c = key === 'renderWall' ? [0.9, 0.88, 0.82] : [1, 1, 1]; }
      // a field hedgerow (8) is not a clipped garden hedge: taller, thicker, darker, and a different height every few metres
      if (br.k === 8) { for (let i = 2; i < p.length; i += 2) { const v = hash2(Math.floor(p[i] / 300), Math.floor(p[i + 1] / 300), 19), v2 = hash2(Math.round(p[i] * 5), Math.round(p[i + 1] * 2), 23), hh = 2.0 + v * 0.6, t = 0.6 + v2 * 0.2; const hv = (x, z) => hh + (hash2(Math.round(x * 2), Math.round(z * 2), 29) - 0.4) * 0.75; hedgerow(bufs.hedge, p[i - 2], p[i - 1], p[i], p[i + 1], hv(p[i - 2], p[i - 1]), hv(p[i], p[i + 1]), mm.hedge || 2, [t * 0.92, t, t * 0.8]); colSpec.thin.push(p[i - 2], p[i - 1], p[i], p[i + 1], hh, 1.4); } continue; }
      for (let i = 2; i < p.length; i += 2) { strip(bufs[key], p[i - 2], p[i - 1], p[i], p[i + 1], y0, h, th, mm[key] || 2, c); colSpec.thin.push(p[i - 2], p[i - 1], p[i], p[i + 1], h, Math.max(th, 0.25)); if (br.k === 5 || br.k === 7) strip(bufs.renderWall, p[i - 2], p[i - 1], p[i], p[i + 1], h, h + 0.07, th + 0.1, mm.renderWall || 2, [c[0] * 1.12, c[1] * 1.12, c[2] * 1.12]); }
    }
    // headstones (tools/build_world.mjs): an upright slab on a plinth, some with a shoulder or a cross. Flag 4 = old ground: greyer, shorter, leaning rows. Solid.
    if (td.hs) for (let i = 0; i < td.hs.length; i += 4) { const x = td.hs[i], z = td.hs[i + 1], a = td.hs[i + 2], f = td.hs[i + 3], k = f & 3, old = f & 4, hv = hash2(Math.round(x * 3), Math.round(z * 3), 41), rx = Math.cos(a), rz = Math.sin(a);
      const hw = (k === 2 ? 0.16 : 0.3 + hv * 0.12), H = (old ? 0.7 : 0.95) + hv * 0.45 + (k === 2 ? 0.5 : 0), sh = old ? 0.5 + hv * 0.22 : (hv < 0.34 ? 0.2 : hv < 0.6 ? 0.52 : 0.78 + hv * 0.16), col = old ? [sh * 0.98, sh, sh * 0.9] : [sh, sh, sh * 1.03], B = bufs.renderWall;   /* cut and polished stone, not rubble walling */
      if (!old) strip(B, x - rx * (hw + 0.1), z - rz * (hw + 0.1), x + rx * (hw + 0.1), z + rz * (hw + 0.1), 0, 0.14, 0.34, 1.2, col);   // an old slab stands straight in the grass
      strip(B, x - rx * hw, z - rz * hw, x + rx * hw, z + rz * hw, old ? 0 : 0.14, H, old ? 0.1 : 0.12, 1.2, col);
      if (k === 1) strip(B, x - rx * hw * 0.6, z - rz * hw * 0.6, x + rx * hw * 0.6, z + rz * hw * 0.6, H, H + 0.14, 0.12, 1.2, col);
      if (k === 2) strip(B, x - rx * 0.36, z - rz * 0.36, x + rx * 0.36, z + rz * 0.36, H - 0.42, H - 0.2, 0.12, 1.2, col);
      if (!old && hv > 0.5) strip(B, x - rx * hw - rz * 0.16, z - rz * hw + rx * 0.16, x - rx * hw - rz * 2.0, z - rz * hw + rx * 2.0, 0, 0.1, 0.1, 1.2, col), strip(B, x + rx * hw - rz * 0.16, z + rz * hw + rx * 0.16, x + rx * hw - rz * 2.0, z + rz * hw + rx * 2.0, 0, 0.1, 0.1, 1.2, col), strip(B, x - rx * hw - rz * 2.0, z - rz * hw + rx * 2.0, x + rx * hw - rz * 2.0, z + rz * hw + rx * 2.0, 0, 0.1, 0.1, 1.2, col);   /* kerb round the plot */
      colSpec.thin.push(x - rx * hw, z - rz * hw, x + rx * hw, z + rz * hw, Math.min(H, 1.2), 0.3); }
    // play equipment (tools/build_world.mjs): 0 swings, 1 slide tower, 2 climbing frame, 3 see-saw, 4 bench. Painted steel and timber. The uprights are solid.
    if (td.pg) for (let i = 0; i < td.pg.length; i += 4) { const x = td.pg[i], z = td.pg[i + 1], a = td.pg[i + 2], k = td.pg[i + 3], rx = Math.cos(a), rz = Math.sin(a), nx = -rz, nz = rx, B = bufs.renderWall;
      const RED = [1.5, 0.22, 0.18], BLU = [0.2, 0.5, 1.5], YEL = [1.7, 1.25, 0.15], GRN = [0.25, 1.0, 0.35], STEEL = [0.75, 0.78, 0.8], WOOD = [0.75, 0.5, 0.3];
      const at = (u, v) => [x + rx * u + nx * v, z + rz * u + nz * v];
      const post = (u, v, y0, y1, w, c, solid) => { const q = at(u, v); strip(B, q[0] - rx * w / 2, q[1] - rz * w / 2, q[0] + rx * w / 2, q[1] + rz * w / 2, y0, y1, w, 2, c); strip(B, q[0] - nx * w / 2, q[1] - nz * w / 2, q[0] + nx * w / 2, q[1] + nz * w / 2, y0, y1, w, 2, c); if (solid) colSpec.poles.push(q[0], q[1], Math.max(w, 0.1), Math.min(y1, 2.5)); };
      const bar = (u0, v0, u1, v1, y0, y1, th, c) => { const p = at(u0, v0), q = at(u1, v1); strip(B, p[0], p[1], q[0], q[1], y0, y1, th, 2, c); };
      if (k === 0) { for (const e of [-1.7, 1.7]) for (const v of [-0.7, 0.7]) post(e, v, 0, 2.3, 0.09, BLU, v < 0); bar(-1.7, 0, 1.7, 0, 2.22, 2.32, 0.1, BLU); for (const e of [-1.7, 1.7]) bar(e, -0.7, e, 0.7, 2.22, 2.32, 0.09, BLU);
        for (const su of [-0.8, 0.8]) { for (const d of [-0.22, 0.22]) post(su + d, 0, 0.5, 2.22, 0.045, [0.5, 0.52, 0.55]); bar(su - 0.25, 0, su + 0.25, 0, 0.45, 0.5, 0.18, [0.12, 0.12, 0.12]); } }
      else if (k === 1) { for (const u of [-0.6, 0.6]) for (const v of [-0.6, 0.6]) post(u, v, 0, 2.7, 0.1, RED, u < 0 && v < 0 || u > 0 && v > 0); bar(-0.65, 0, 0.65, 0, 1.42, 1.5, 1.3, WOOD); bar(-0.8, 0, 0.8, 0, 2.7, 2.82, 1.6, YEL);
        for (const u of [-0.6, 0.6]) bar(u, -0.6, u, 0.6, 2.2, 2.28, 0.06, RED);
        { const p0 = at(-0.3, 0.6), p1 = at(0.3, 0.6), p2 = at(0.3, 3.6), p3 = at(-0.3, 3.6), uv = [0, 0, 0, 1, 1, 1, 1, 0]; B.flatQuad([p0[0], 1.5, p0[1]], [p3[0], 0.25, p3[1]], [p2[0], 0.25, p2[1]], [p1[0], 1.5, p1[1]], uv, STEEL); B.flatQuad([p1[0], 1.5, p1[1]], [p2[0], 0.25, p2[1]], [p3[0], 0.25, p3[1]], [p0[0], 1.5, p0[1]], uv, STEEL);
          for (const u of [-0.3, 0.3]) { const a0 = at(u, 0.6), a1 = at(u, 3.6); B.flatQuad([a0[0], 1.5, a0[1]], [a0[0], 1.72, a0[1]], [a1[0], 0.47, a1[1]], [a1[0], 0.25, a1[1]], uv, YEL); B.flatQuad([a1[0], 0.25, a1[1]], [a1[0], 0.47, a1[1]], [a0[0], 1.72, a0[1]], [a0[0], 1.5, a0[1]], uv, YEL); } post(-0.3, 3.6, 0, 0.3, 0.06, STEEL); post(0.3, 3.6, 0, 0.3, 0.06, STEEL); }
        for (let y = 0.3; y < 1.4; y += 0.3) bar(-0.35, -0.72, 0.35, -0.72, y, y + 0.04, 0.05, STEEL); for (const u of [-0.35, 0.35]) post(u, -0.72, 0, 1.5, 0.05, STEEL); }
      else if (k === 2) { for (const u of [-1.2, 0, 1.2]) for (const v of [-1.2, 0, 1.2]) post(u, v, 0, u === 0 && v === 0 ? 2.6 : 1.9, 0.06, GRN, Math.abs(u) + Math.abs(v) > 2);
        for (const y of [0.65, 1.3, 1.9]) for (const e of [-1.2, 0, 1.2]) { bar(-1.2, e, 1.2, e, y - 0.025, y + 0.025, 0.05, YEL); bar(e, -1.2, e, 1.2, y - 0.025, y + 0.025, 0.05, YEL); } }
      else if (k === 3) { post(0, 0, 0, 0.55, 0.14, STEEL, true); bar(-1.6, 0, 1.6, 0, 0.55, 0.63, 0.2, RED); for (const e of [-1.35, 1.35]) { post(e, 0, 0.63, 0.95, 0.03, STEEL); bar(e - 0.02, -0.2, e - 0.02, 0.2, 0.92, 0.96, 0.03, STEEL); } }
      else { for (const e of [-0.7, 0.7]) post(e, 0, 0, 0.42, 0.07, [0.2, 0.2, 0.2]); bar(-0.9, 0, 0.9, 0, 0.42, 0.48, 0.42, WOOD); bar(-0.9, -0.2, 0.9, -0.2, 0.55, 0.9, 0.05, WOOD); for (const e of [-0.7, 0.7]) post(e, -0.2, 0.42, 0.9, 0.05, [0.2, 0.2, 0.2]); colSpec.thin.push(...at(-0.9, 0), ...at(0.9, 0), 0.5, 0.45); } }
    // a grandstand beside a pitch (tools/build_world.mjs marks which side faces the play): tiers of seats rising to a back wall under a cantilever roof.
    // The footprint and height are the mapped ones. The tiers, the seat colours (the county's green and gold) and the roof are INFERRED.
    const drawStand = (cx, cz, hw, hd, a, H, sg, roofed) => { const ux = Math.cos(a), uz = Math.sin(a), vx = -Math.sin(a) * sg, vz = Math.cos(a) * sg, B = bufs.renderWall;
      const at = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v], CONC = [0.78, 0.78, 0.76], GRN = [0.16, 0.62, 0.3], GOLD = [1.5, 1.15, 0.2], DARK = [0.3, 0.32, 0.35], UV = [0, 0, 0, 1, 1, 1, 1, 0];
      const wall = (u0, v0, u1, v1, y0, y1, th, c, solid) => { const p = at(u0, v0), q = at(u1, v1); strip(B, p[0], p[1], q[0], q[1], y0, y1, th, 2, c); if (solid) colSpec.thin.push(p[0], p[1], q[0], q[1], Math.min(y1, 4), Math.max(th, 0.3)); };
      const quad2 = (p0, p1, p2, p3, c) => { B.flatQuad(p0, p1, p2, p3, UV, c); B.flatQuad(p3, p2, p1, p0, UV, c); };
      // back wall: to the roof on a stand, a chest-high wall behind the top step of a terrace (drawn below, once the height is known)
      if (roofed) wall(-hw, -hd, hw, -hd, 0, H, 0.3, CONC, true);
      wall(-hw, hd, hw, hd, 0, 1.1, 0.2, [1.1, 1.1, 1.1], true);                                // pitch-side wall
      const N = Math.max(roofed ? 6 : 3, Math.min(roofed ? 14 : 30, Math.floor((2 * hd - 2.5) / 0.8))), tread = (2 * hd - 2.5) / N, rise = roofed ? Math.min(0.42, (H - 3.6) / N) : 0.18, nSec = Math.max(2, Math.round(2 * hw / 12)), secW = 2 * hw / nSec;
      for (let k = 0; k < N; k++) { const v = hd - 1.0 - k * tread, y = 0.5 + k * rise; wall(-hw, v, hw, v, y, y + rise, 0.08, roofed ? CONC : [0.7, 0.7, 0.68]);                              // riser, the full length
        if (roofed) for (let sI = 0; sI < nSec; sI++) { const u0 = -hw + sI * secW + 0.6, u1 = -hw + (sI + 1) * secW - 0.6, c = (sI + (k >= N - 3 ? 1 : 0)) % 4 === 3 ? GOLD : GRN; const p0 = at(u0, v - 0.12), p1 = at(u1, v - 0.12), p2 = at(u1, v - tread + 0.1), p3 = at(u0, v - tread + 0.1), ys = y + rise + 0.38;
          B.flatQuad([p0[0], ys, p0[1]], [p3[0], ys, p3[1]], [p2[0], ys, p2[1]], [p1[0], ys, p1[1]], UV, c); B.flatQuad([p0[0], ys, p0[1]], [p1[0], ys, p1[1]], [p2[0], ys, p2[1]], [p3[0], ys, p3[1]], UV, c);   // a bank of seats, as one coloured slab above the step
          const b0 = at(u0, v - tread + 0.1), b1 = at(u1, v - tread + 0.1); strip(B, b0[0], b0[1], b1[0], b1[1], y + rise, y + rise + 0.75, 0.05, 2, [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8]); }
        const t0 = at(-hw, v), t1 = at(hw, v), t2 = at(hw, v - tread), t3 = at(-hw, v - tread), yt = y + rise; quad2([t0[0], yt, t0[1]], [t3[0], yt, t3[1]], [t2[0], yt, t2[1]], [t1[0], yt, t1[1]], roofed ? CONC : [0.56, 0.56, 0.54]); }
      const topY = 0.5 + N * rise;
      if (!roofed) { wall(-hw, -hd, hw, -hd, 0, topY + 1.15, 0.25, CONC, true); H = topY + 1.15;
        for (let k = 3; k < N - 1; k += 4) { const v = hd - 1.0 - k * tread - tread * 0.5, y = 0.5 + (k + 1) * rise; for (let sI = 0; sI < nSec; sI++) { const u0 = -hw + sI * secW + 1.2, u1 = -hw + (sI + 1) * secW - 1.2; wall(u0, v, u1, v, y + 1.0, y + 1.1, 0.08, [0.14, 0.42, 0.2]); for (const u of [u0, (u0 + u1) / 2, u1]) { const q = at(u, v); strip(B, q[0] - ux * 0.04, q[1] - uz * 0.04, q[0] + ux * 0.04, q[1] + uz * 0.04, y, y + 1.05, 0.08, 2, [0.14, 0.42, 0.2]); } } } }   // crush barriers
      for (const e of [-hw, hw]) { const p0 = at(e, -hd), p1 = at(e, hd - 1), p2 = at(e, hd); quad2([p0[0], 0, p0[1]], [p0[0], H, p0[1]], [p1[0], Math.max(2.2, topY * 0.45), p1[1]], [p1[0], 0, p1[1]], CONC); colSpec.thin.push(p0[0], p0[1], p2[0], p2[1], 3, 0.3); }   // end walls, raked with the seats
      if (roofed) { const r0 = at(-hw - 0.6, -hd - 0.6), r1 = at(hw + 0.6, -hd - 0.6), r2 = at(hw + 0.6, hd + 0.5), r3 = at(-hw - 0.6, hd + 0.5), yb = H + 0.1, yf = H + 1.6;
        quad2([r0[0], yb, r0[1]], [r3[0], yf, r3[1]], [r2[0], yf, r2[1]], [r1[0], yb, r1[1]], DARK);                                                                           // cantilever roof, tipped up to the pitch
        quad2([r3[0], yf - 0.5, r3[1]], [r3[0], yf + 0.05, r3[1]], [r2[0], yf + 0.05, r2[1]], [r2[0], yf - 0.5, r2[1]], GRN);                                                  // fascia
        for (let u = -hw + 3; u <= hw - 3; u += Math.max(8, (2 * hw - 6) / Math.round((2 * hw - 6) / 10))) { const c0 = at(u, -hd + 0.5), c1 = at(u, hd - 1.5); quad2([c0[0], H - 0.5, c0[1]], [c0[0], H + 0.2, c0[1]], [c1[0], H + 1.45, c1[1]], [c1[0], H + 1.15, c1[1]], [0.85, 0.85, 0.85]); } } };   // roof beams
    for (const b of td.b || []) if (b.gs) drawStand(tile.ox + b.o[0], tile.oz + b.o[1], b.o[2], b.o[3], b.o[4], Math.max(7, b.h / 10), b.gs, true);
    if (td.ter) for (let i = 0; i < td.ter.length; i += 6) drawStand(td.ter[i], td.ter[i + 1], td.ter[i + 2], td.ter[i + 3], td.ter[i + 4], 4, td.ter[i + 5], false);   // the open terrace opposite
    // goals at each end of a pitch: Gaelic and rugby posts stand tall with a crossbar, soccer goals are a low frame. They are solid.
    if (td.pit) for (let i = 0; i < td.pit.length; i += 6) { const cx = td.pit[i], cz = td.pit[i + 1], hl = td.pit[i + 2], a = td.pit[i + 4], sp = td.pit[i + 5], ux = Math.cos(a), uz = Math.sin(a), W = sp === 1 ? 6.5 : sp === 3 ? 5.6 : 7.32, H = sp === 1 ? 11 : sp === 3 ? 10 : 2.44, bar = sp === 1 ? 2.5 : sp === 3 ? 3 : 2.44, PC = [1.5, 1.5, 1.5], D = sp === 1 ? 1.8 : 1.6, NH = sp === 1 ? 2.45 : 2.4;
      for (const e of [-1, 1]) { const gx = cx + ux * hl * e, gz = cz + uz * hl * e;
        for (const s2 of [-1, 1]) { const px = gx - uz * W / 2 * s2, pz = gz + ux * W / 2 * s2; strip(bufs.renderWall, px - ux * 0.06, pz - uz * 0.06, px + ux * 0.06, pz + uz * 0.06, 0, H, 0.12, 2, PC); strip(bufs.renderWall, px + uz * 0.06, pz - ux * 0.06, px - uz * 0.06, pz + ux * 0.06, 0, H, 0.12, 2, PC); colSpec.poles.push(px, pz, 0.09, Math.min(H, 4));
          const bx = px + ux * D * e, bz = pz + uz * D * e; if (sp !== 3) for (const y of [0.04, NH / 2, NH]) strip(bufs.renderWall, px, pz, bx, bz, y - 0.015, y + 0.015, 0.03, 2, PC); }
        strip(bufs.renderWall, gx - uz * W / 2, gz + ux * W / 2, gx + uz * W / 2, gz - ux * W / 2, bar - 0.06, bar + 0.06, 0.12, 2, PC);
        // the net: a coarse grid of thin white cords on the back plane, which reads as netting from any distance a player sees it at
        if (sp !== 3) { const ox = gx + ux * D * e, oz = gz + uz * D * e, L0 = [ox - uz * W / 2, oz + ux * W / 2], L1 = [ox + uz * W / 2, oz - ux * W / 2];
          for (let y = 0.04; y <= NH + 0.01; y += NH / 4) strip(bufs.renderWall, L0[0], L0[1], L1[0], L1[1], y - 0.012, y + 0.012, 0.024, 2, PC);
          for (let k = 0; k <= 10; k++) { const t = k / 10, x = L0[0] + (L1[0] - L0[0]) * t, z = L0[1] + (L1[1] - L0[1]) * t; strip(bufs.renderWall, x - uz * 0.03, z + ux * 0.03, x + uz * 0.03, z - ux * 0.03, 0, NH, 0.024, 2, PC); } } } }
    for (const bg of tile.bridges) {
      const p = bg.p, off = bg.w / 2 + 0.2; const key = bg.foot ? 'fence' : 'stone';
      for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1]; const L = Math.hypot(dx, dz) || 1; const nx = dz / L * off, nz = -dx / L * off;
        for (const s of [1, -1]) {
          // a footway mapped along a road bridge shares that bridge's deck: its own railing would stand in the carriageway
          if (bg.foot) { const mx = (p[i - 2] + p[i]) / 2 + nx * s, mz = (p[i - 1] + p[i + 1]) / 2 + nz * s; let onDeck = false; for (const rb of tile.bridges) { if (rb.foot) continue; const q = rb.p; for (let k = 2; k < q.length && !onDeck; k += 2) { const ex = q[k] - q[k - 2], ez = q[k + 1] - q[k - 1], l2 = ex * ex + ez * ez || 1; const t = Math.max(-0.15, Math.min(1.15, ((mx - q[k - 2]) * ex + (mz - q[k - 1]) * ez) / l2)); if (Math.hypot(q[k - 2] + ex * t - mx, q[k - 1] + ez * t - mz) < rb.w / 2 + 0.1) onDeck = true; } if (onDeck) break; } if (onDeck) continue; }
          strip(bufs[key], p[i - 2] + nx * s, p[i - 1] + nz * s, p[i] + nx * s, p[i + 1] + nz * s, -1.5, 1.05, bg.foot ? 0.08 : 0.4, mm[key] || 2, [1, 1, 1]); colSpec.thin.push(p[i - 2] + nx * s, p[i - 1] + nz * s, p[i] + nx * s, p[i + 1] + nz * s, 1.05, 0.4); } }
    }
    yield;
    // ---------- house plots: front boundary wall or hedge with gate piers, a side divider and a driveway or garden path ----------
    { const drive = new GeoBuf({}); const mp = mm.pavement || 2.4;
      for (const b of td.b || []) {
        if (!b.nd && w.data && w.data.bdesc && w.data.bdesc[b.id] && w.data.bdesc[b.id].blocks) continue;   // described street: its gardens are described too
        const pl = housePlot(b, ox, oz, w.graph); if (!pl) continue; const { L, g, style: key, wide, side, t0, t1, P } = pl; let h, th, c;
        if (key === 'renderWall') { h = 0.82; th = 0.22; c = [0.9, 0.88, 0.82]; } else if (key === 'hedge') { h = 1.15; th = 0.7; c = [0.82, 0.93, 0.8]; } else { h = 0.9; th = 0.3; c = [1, 1, 1]; }
        const wall = (a, c2, hh = h, tt = th) => { strip(bufs[key], a[0], a[1], c2[0], c2[1], 0, hh, tt, mm[key] || 2, c); colSpec.thin.push(a[0], a[1], c2[0], c2[1], hh, Math.max(tt, 0.25)); };
        if (t0 > 0.5) wall(P(0, g), P(t0, g)); if (L - t1 > 0.5) wall(P(t1, g), P(L, g));
        if (key !== 'hedge') for (const t of [t0, t1]) wall(P(t - 0.18, g), P(t + 0.18, g), h + 0.22, 0.38);                      // gate piers
        const far = wide ? (side ? 0.12 : L - 0.12) : 0.12; wall(P(far, g), P(far, 0.35)); if (!wide) wall(P(L - 0.12, g), P(L - 0.12, 0.35));  // dividers between plots
        const q0 = P(t0, g + 0.02), q1 = P(t1, g + 0.02), q2 = P(t1, 0.04), q3 = P(t0, 0.04), Y = 0.035;                              // driveway or path slab
        drive.flatQuad([q0[0], Y, q0[1]], [q3[0], Y, q3[1]], [q2[0], Y, q2[1]], [q1[0], Y, q1[1]], [q0[0] / mp, q0[1] / mp, q3[0] / mp, q3[1] / mp, q2[0] / mp, q2[1] / mp, q1[0] / mp, q1[1] / mp]);
      }
      if (!drive.empty) { const N = drive.nor; if (N[1] < 0) { for (let k = 0; k < N.length; k += 3) { N[k] = 0; N[k + 1] = 1; N[k + 2] = 0; } const I = drive.idx; for (let k = 0; k < I.length; k += 3) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; } } add(drive.build(), M.walk, { recv: true }); }
    }
    for (const k in bufs) if (!bufs[k].empty) add(bufs[k].build(), M[k], { cast: true });
    // loose leaf cards break up the box outline of hedges
    if (this.P.leafCardMaterial) { const lb = new GeoBuf({ color: 3 }); let left = 1600;
      for (const br of td.bar || []) { if (br.k !== 1 && br.k !== 8) continue; const p = br.p, hh = br.k === 8 ? 2.0 + hash2(Math.floor(p[0] / 300), Math.floor(p[1] / 300), 19) * 0.6 : br.lo ? 0.55 : 1.5 + hash2(Math.round(p[0]), Math.round(p[1]), 7) * 0.7;
        for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], L = Math.hypot(dx, dz); if (L < 0.3) continue; const ux = dx / L, uz = dz / L;
          for (let s = 0.3; s < L && left > 0; s += 0.62, left--) { const q = hash2(Math.round(s * 10) + i * 97, Math.round(p[0] * 7), 3), q2 = hash2(Math.round(s * 10) + i * 31, Math.round(p[1] * 7), 4), side = [0, 1, -1][Math.floor(q * 3)], sz = 0.95 + q2 * 0.45, a = q2 * 6.283; const cx = p[i - 2] + ux * s - uz * side * 0.5, cz = p[i - 1] + uz * s + ux * side * 0.5, cy = side ? hh * (0.35 + q2 * 0.5) : hh - 0.08;
            const ex = Math.cos(a) * sz / 2, ez = Math.sin(a) * sz / 2, tilt = side ? 0.25 : (q - 0.16) * 1.2, i0 = lb.n, n = side ? [-uz * side * 0.8, 0.6, ux * side * 0.8] : [0, 1, 0]; const t = (side ? 0.42 : 0.6) + q2 * 0.2;
            for (const [k, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { lb.v(cx + ex * k - ez * tilt * v, cy + (v - 0.5) * sz * 0.9, cz + ez * k + ex * tilt * v, n[0], n[1], n[2], (k + 1) / 2, 0.05 + v * 0.95); lb.c(t, t, t * 0.95); } lb.quad(i0, i0 + 1, i0 + 2, i0 + 3); } } }
      if (!lb.empty) add(lb.build(), this.P.leafCardMaterial, { parent: near }); }

    yield;
    // ---------- trees ----------
    tile.treeLod = null;
    if (td.tr && td.tr.length) {
      // every tree picks its near or far model by its own distance to the player (World.updateTrees), not by tile
      const hi = new THREE.Group(), lo = new THREE.Group(); hi.matrixAutoUpdate = lo.matrixAutoUpdate = false; group.add(hi, lo); tile.treeLod = { entries: [], px: 1e9, pz: 1e9, R: 0 };
      const sets = this.P.treeSets || [[this.P.treeBroadleaf], [this.P.treeConifer], [this.P.treeSmall]]; const lists = new Map();
      for (let i = 0; i < td.tr.length; i += 4) { const x = td.tr[i], z = td.tr[i + 1], set = sets[td.tr[i + 3] | 0]; const own = hash2(Math.round(x * 2), Math.round(z * 2), 41) < 0.2; const h = own ? hash2(Math.round(x * 7), Math.round(z * 7), 43) : hash2(Math.floor(x / 45), Math.floor(z / 45), 47); const K = set[Math.floor(h * set.length) % set.length]; if (!lists.has(K)) lists.set(K, []); lists.get(K).push(i); }
      lists.forEach((list, K) => {
        const trunk = new THREE.InstancedMesh(K.trunk.geometry, K.trunk.material, list.length), canopy = new THREE.InstancedMesh(K.canopy.geometry, K.canopy.material, list.length), lod = new THREE.InstancedMesh(K.lod.geometry, K.lod.material, list.length);
        const E = { trunk, canopy, lod, n: list.length, M: new Float32Array(list.length * 16), C: new Float32Array(list.length * 3), X: new Float32Array(list.length), Z: new Float32Array(list.length), near: list.length }; tile.treeLod.entries.push(E);
        list.forEach((ti, n) => {
          const x = td.tr[ti], z = td.tr[ti + 1], s = td.tr[ti + 2]; const r = hash2(Math.round(x * 3), Math.round(z * 3), 11);
          dummy.position.set(x, 0, z); dummy.rotation.set(0, r * 6.283, 0); dummy.scale.set(s * (0.9 + r * 0.25), s, s * (0.9 + r * 0.25)); dummy.updateMatrix();
          trunk.setMatrixAt(n, dummy.matrix); canopy.setMatrixAt(n, dummy.matrix); lod.setMatrixAt(n, dummy.matrix); dummy.matrix.toArray(E.M, n * 16); E.X[n] = x; E.Z[n] = z;
          const r2 = hash2(Math.round(x * 5), Math.round(z * 5), 23); col.setRGB(0.78 + r2 * 0.3, 0.86 + r * 0.22, 0.7 + r2 * 0.2); canopy.setColorAt(n, col); lod.setColorAt(n, col); col.toArray(E.C, n * 3);
          colSpec.poles.push(x, z, 0.28 * s, 3);
        });
        for (const m of [trunk, canopy, lod]) { m.castShadow = true; m.receiveShadow = m !== canopy; m.matrixAutoUpdate = false; m.computeBoundingSphere(); }
        canopy.receiveShadow = true; canopy.instanceMatrix = trunk.instanceMatrix; hi.add(trunk, canopy); lo.add(lod);
        // the near crown's shadow is cast by the far version's few cards: drawing every leaf card into the shadow map cost several ms
        const proxy = new THREE.InstancedMesh(K.lod.geometry, K.lod.material, list.length); proxy.instanceMatrix = trunk.instanceMatrix; proxy.castShadow = true; proxy.matrixAutoUpdate = false; proxy.computeBoundingSphere();
        proxy.onBeforeRender = () => { proxy.count = 0; }; proxy.onAfterRender = () => { proxy.count = E.near; }; proxy.onBeforeShadow = () => { proxy.count = E.near; }; E.proxy = proxy; E.far = E.shadowed = 0; lod.onBeforeShadow = () => { lod.count = E.shadowed; }; lod.onBeforeRender = () => { lod.count = E.far; }; canopy.castShadow = false; hi.add(proxy);
      });
    }

    yield;
    // ---------- street furniture ----------
    const byKind = {};
    for (const p of td.pr || []) (byKind[p[0]] ||= []).push(p);
    tile.lamps = [];
    const inst = (K, list, fn, mat, cast = true) => { if (!K || !list.length) return null; const m = new THREE.InstancedMesh(K.geometry, mat || K.material, list.length); list.forEach((p, n) => { fn(p, n); dummy.updateMatrix(); m.setMatrixAt(n, dummy.matrix); }); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; m.computeBoundingSphere(); near.add(m); return m; };
    // footpaths stand a kerb above the road: stand furniture on top of them
    const onWalk = (x, z) => { const V = colSpec.walkV, I = colSpec.walkI; for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; const d = (V[b] - V[a]) * (V[c + 2] - V[a + 2]) - (V[c] - V[a]) * (V[b + 2] - V[a + 2]); if (Math.abs(d) < 1e-6) continue; const u = ((x - V[a]) * (V[c + 2] - V[a + 2]) - (V[c] - V[a]) * (z - V[a + 2])) / d, v = ((V[b] - V[a]) * (z - V[a + 2]) - (x - V[a]) * (V[b + 2] - V[a + 2])) / d; if (u >= 0 && v >= 0 && u + v <= 1) return true; } return false; };
    const ground = (x, z) => onWalk(x, z) ? KERB : 0;
    const centre = p => p[4] === 2 || Math.hypot(p[1], p[2]) < 300; // heritage street furniture in the town centre
    const place = () => p => { dummy.position.set(p[1], ground(p[1], p[2]), p[2]); dummy.rotation.set(0, p[3] || 0, 0); dummy.scale.set(1, 1, 1); };
    if (byKind.lamp) {
      const old = byKind.lamp.filter(centre), rest = byKind.lamp.filter(p => !centre(p)), big = rest.filter(p => p[4]), small = rest.filter(p => !p[4]);
      for (const [list, K, H] of [[old, this.P.lampHeritage, this.P.lampHeritageHead], [big, this.P.lamp, this.P.lampHead], [small, this.P.lampSmall, this.P.lampSmallHead]]) {
        if (!list.length) continue; inst(K, list, place()); const heads = inst(H, list, place(), M.lampHead, false); if (heads) heads.receiveShadow = false;
        const lp = K.lightPos; const pools = list.map(p => { const s = Math.sin(p[3]), c = Math.cos(p[3]); return [0, p[1] + s * lp[2], p[2] + c * lp[2]]; });
        const pm = new THREE.InstancedMesh(w.poolGeo, M.lightPool, list.length); pools.forEach((p, n) => { dummy.position.set(p[1], KERB + 0.04, p[2]); dummy.rotation.set(0, 0, 0); const sc = K === this.P.lampSmall ? 0.72 : K === this.P.lampHeritage ? 0.85 : 1; dummy.scale.set(sc, 1, sc); dummy.updateMatrix(); pm.setMatrixAt(n, dummy.matrix); tile.lamps.push(p[1], lp[1], p[2]); }); pm.matrixAutoUpdate = false; pm.renderOrder = 2; pm.computeBoundingSphere(); near.add(pm);
        for (const p of list) colSpec.poles.push(p[1], p[2], 0.11, 6);
      }
    }
    // dress the town-centre footpaths beside the heritage columns: bollards, litter bins and finger posts
    { const add = { bollard: [], bin: [], fingerPost: [] };
      for (const p of byKind.lamp || []) { if (!centre(p)) continue; const a = p[3] || 0, h = hash2(Math.round(p[1] * 3), Math.round(p[2] * 3), 71);
        const put = (kind, along, out, r) => { const x = p[1] + Math.cos(a) * along + Math.sin(a) * out, z = p[2] - Math.sin(a) * along + Math.cos(a) * out; if (onWalk(x, z) && onWalk(x + Math.sin(a) * 0.3, z + Math.cos(a) * 0.3)) add[kind].push(['x', x, z, r]); };
        if (h < 0.42) for (const d of [-3.2, -1.6, 1.6, 3.2]) put('bollard', d, 0.15, a);
        if (h > 0.3 && h < 0.62) put('bin', 0.9, -0.1, a);
        if (h > 0.88) put('fingerPost', -1.2, -0.1, a); }
      for (const [kind, r, hh] of [['bollard', 0.12, 1], ['bin', 0.3, 1], ['fingerPost', 0.1, 3]]) if (add[kind].length) { const list = kind === 'bin' ? (byKind.bin || []).concat(add.bin) : add[kind]; if (kind === 'bin') byKind.bin = list; else { inst(this.P[kind], list, place()); for (const p of list) colSpec.poles.push(p[1], p[2], r, hh); } } }
    if (byKind.bin) { const dual = byKind.bin.filter(p => centre(p) && p[0] === 'bin'); if (dual.length) { inst(this.P.binDual, dual, place()); for (const p of dual) colSpec.poles.push(p[1], p[2], 0.6, 1.4); byKind.bin = byKind.bin.filter(p => !dual.includes(p)); } }
    const simple = { bench: [0.9, 0.9], bin: [0.3, 1], postbox: [0.3, 1.5], busStop: [0.08, 2.6], bollard: [0.12, 1], bikeRack: [0.5, 0.8], statue: [0.7, 3], infoBoard: [0.4, 1.2] };
    // countryside: field gates in the roadside hedgerows, and pole lines with their wires (tools/build_world.mjs)
    // cattle (inferred, tools/build_world.mjs): five breeds in two poses, a little spread in size; each is a solid obstacle
    if (byKind.cow && this.P.cow) { for (let v = 0; v < 10; v++) { const list = byKind.cow.filter(p => ((p[4] | 0) & 1) + (((p[4] >> 4) % 5) << 1) === v);
        inst(this.P.cow[v], list, p => { const sc = 0.9 + ((p[4] >> 1) & 7) * 0.035; dummy.position.set(p[1], 0, p[2]); dummy.rotation.set(0, p[3] || 0, 0); dummy.scale.set(sc, sc, sc); }); }
      for (const p of byKind.cow) colSpec.poles.push(p[1], p[2], 0.6, 1.4); }
    if (byKind.fieldGate && this.P.fieldGate) { inst(this.P.fieldGate, byKind.fieldGate, p => { dummy.position.set(p[1], 0, p[2]); dummy.rotation.set(0, p[3] || 0, 0); dummy.scale.set(1, 1, 1); }); for (const p of byKind.fieldGate) { const c = Math.cos(p[3] || 0), s2 = Math.sin(p[3] || 0); colSpec.thin.push(p[1] - c * 2.3, p[2] + s2 * 2.3, p[1] + c * 2.3, p[2] - s2 * 2.3, 1.3, 0.3); } }
    if (byKind.telegraphPole && this.P.telegraphPole) { inst(this.P.telegraphPole, byKind.telegraphPole, p => { dummy.position.set(p[1], 0, p[2]); dummy.rotation.set(0, p[3] || 0, 0); dummy.scale.set(1, 1, 1); });
      const wv = []; for (const p of byKind.telegraphPole) { colSpec.poles.push(p[1], p[2], 0.16, 8); if (p.length < 7) continue;
        const ax = Math.cos(p[3]), az = -Math.sin(p[3]), bx = Math.cos(p[6]), bz = -Math.sin(p[6]), fz0 = [Math.sin(p[3]) * 0.12, Math.cos(p[3]) * 0.12], fz1 = [Math.sin(p[6]) * 0.12, Math.cos(p[6]) * 0.12], span = Math.hypot(p[4] - p[1], p[5] - p[2]), sag = span * span / 2600;
        for (const [o, y] of [[-0.72, 7.84], [-0.48, 7.84], [0.48, 7.84], [0.72, 7.84], [-0.54, 7.39], [0.54, 7.39]]) { let lx = p[1] + ax * o + fz0[0], ly = y, lz = p[2] + az * o + fz0[1];
          for (let k = 1; k <= 8; k++) { const t = k / 8, x = (p[1] + ax * o + fz0[0]) * (1 - t) + (p[4] + bx * o + fz1[0]) * t, z = (p[2] + az * o + fz0[1]) * (1 - t) + (p[5] + bz * o + fz1[1]) * t, yy = y - sag * 4 * t * (1 - t); wv.push(lx, ly, lz, x, yy, z); lx = x; ly = yy; lz = z; } } }
      if (wv.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3)); g.computeBoundingSphere(); const wm = M.wire || (M.wire = new THREE.LineBasicMaterial({ color: 0x0d0d0f, transparent: true, opacity: 0.85 })); const L = new THREE.LineSegments(g, wm); L.matrixAutoUpdate = false; group.add(L); } }
    const kmap = { bench: 'bench', bin: 'bin', postbox: 'postbox', busstop: 'busStop', bollard: 'bollard', bike: 'bikeRack', statue: 'statue', info: 'infoBoard' };
    if (byKind.statue) { const keep = []; for (const p of byKind.statue) { if (Math.hypot(p[1] - 12.3, p[2] - 5.4) < 12) (byKind.bull || (byKind.bull = [])).push(p); else keep.push(p); } byKind.statue = keep.length ? keep : null; }
    if (byKind.bull) { inst(this.P.bull, byKind.bull, p => { dummy.position.set(p[1], KERB, p[2]); dummy.rotation.set(0, 2.2, 0); dummy.scale.set(1, 1, 1); }); for (const p of byKind.bull) colSpec.poles.push(p[1], p[2], 1.5, 2.4); }
    for (const k in kmap) if (byKind[k]) { const K = this.P[kmap[k]]; inst(K, byKind[k], place()); const s = simple[kmap[k]]; for (const p of byKind[k]) colSpec.poles.push(p[1], p[2], s[0], s[1]); }
    // road signs placed by the world builder (speed limits, roundabout warnings, chevron boards): any sign the prop library has
    for (const k in byKind) if ((k.startsWith('sign') || k === 'chevron') && this.P[k] && this.P[k].geometry) { inst(this.P[k], byKind[k], place()); for (const p of byKind[k]) colSpec.poles.push(p[1], p[2], 0.05, k === 'chevron' ? 1.4 : 2.6); }
    // street name plates and direction signs
    for (const R of buildRoadSigns(td, w, M.trim, ground, colSpec)) { const m = add(R.geo, R.mat, { cast: true, parent: near }); for (const o of R.own) { if (o.isTexture) (tile.ownTextures ||= []).push(o); else (tile.ownMaterials ||= []).push(o); } }
    if (byKind.tank) { inst(this.P.tank, byKind.tank, p => { dummy.position.set(p[1], 0, p[2]); dummy.rotation.set(0, 0, 0); dummy.scale.set(p[3], 4 + p[3] * 1.3, p[3]); }); for (const p of byKind.tank) colSpec.poles.push(p[1], p[2], p[3], 6); }

    yield;
    // ---------- traffic signals + regulatory signs ----------
    tile.signalHeads = [];
    const sigList = [], stopList = [], yieldList = [];
    for (const node of tile.nodes) {
      for (const { e, out } of node.edges) {
        if (e.cls > 7 || (e.flags & F.TUNNEL)) continue; const arriving = out ? -1 : 1; if (e.oneway && out) continue; // traffic arrives at this node only along b-end of one-way edges
        const trim = Math.min(e.len * 0.45, node.trim + 1.2); const s = out ? trim : e.len - trim; w.graph.pointAt(e, s, tmpP); const tx = tmpP.dx * arriving, tz = tmpP.dz * arriving; const lx = tz, lz = -tx; const off = e.width / 2 + 0.75;
        let px = tmpP.x + lx * off, pz = tmpP.z + lz * off; const ang = Math.atan2(-tx, -tz); const ctrl = out ? e.ca : e.cb;
        // Where two roads merge, the left kerb of one arm is the other arm's carriageway: a post there stands in the road. Use the right-hand kerb instead, or leave the sign out.
        { const inRoad = (x, z) => { const nr = w.graph.nearest(x, z, 14, q => q !== e && q.cls <= 8 && !(q.flags & F.TUNNEL)); return !!nr && nr.d < nr.edge.width / 2 + 0.2; };
          if (inRoad(px, pz)) { const qx = tmpP.x - lx * off, qz = tmpP.z - lz * off; if (!inRoad(qx, qz)) { px = qx; pz = qz; } else if (!node.signal) continue; } }
        if (node.signal) { sigList.push(['sig', px, pz, ang]); tile.signalHeads.push({ node, e, index: sigList.length - 1 }); colSpec.poles.push(px, pz, 0.1, 3.2); }
        else if (ctrl === 2) { stopList.push(['s', px, pz, ang]); colSpec.poles.push(px, pz, 0.05, 2.5); }
        else if (ctrl === 1 || (node.yieldEdges && node.yieldEdges.has(e.id) && e.cls <= 6 && node.edges.length >= 3 && hash2(node.id, e.id, 3) < 0.6)) { yieldList.push(['y', px, pz, ang]); colSpec.poles.push(px, pz, 0.05, 2.5); }
      }
    }
    inst(this.P.signStop, stopList, place()); inst(this.P.signYield, yieldList, place());
    if (sigList.length) {
      inst(this.P.trafficLight, sigList, place()); const L = this.P.trafficLight.lenses; const lens = new THREE.InstancedMesh(w.lensGeo, M.signalLens, sigList.length * 3); let n = 0; const sp = tile.sigPos = new Float32Array(sigList.length * 9), sd = tile.sigDir = new Float32Array(sigList.length * 2); sigList.forEach((p, i) => { sd[i * 2] = Math.sin(p[3]); sd[i * 2 + 1] = Math.cos(p[3]); });
      for (const p of sigList) for (const key of ['red', 'amber', 'green']) { const lp = L[key]; const s = Math.sin(p[3]), c = Math.cos(p[3]); dummy.position.set(p[1] + s * lp[2] + c * lp[0], lp[1] + ground(p[1], p[2]), p[2] + c * lp[2] - s * lp[0]); sp[n * 3] = dummy.position.x; sp[n * 3 + 1] = dummy.position.y; sp[n * 3 + 2] = dummy.position.z; dummy.rotation.set(0, p[3], 0); dummy.scale.setScalar(L.radius); dummy.updateMatrix(); lens.setMatrixAt(n, dummy.matrix); lens.setColorAt(n, col.setRGB(0.05, 0.05, 0.05)); n++; }
      lens.matrixAutoUpdate = false; lens.computeBoundingSphere(); near.add(lens); tile.lensMesh = lens;
    }
    yield;
    group.updateMatrixWorld(true);
    tile.group = group; tile.near = near; tile.col = colSpec;
    return group;
  }

  // Centre lines, edge lines, stop / yield bars for one road edge.
  edgeMarkings(mk, e) {
    const G = this.world.graph; if (e.cls > 7 || (e.flags & (F.TUNNEL | F.ROUNDABOUT)) || e.len < 6) return;
    const nA = G.nodes[e.a], nB = G.nodes[e.b]; const tA = Math.min(e.len * 0.4, nA.trim), tB = Math.min(e.len * 0.4, nB.trim); const s0 = tA, s1 = e.len - tB; if (s1 - s0 < 2) return;
    const urban = !!(e.flags & F.URBAN); const half = e.width / 2; const centreZone = Math.hypot(nA.x, nA.z) < 750;
    if (!e.oneway && e.cls <= 6 && e.width >= 5.5) {
      const solid = 11; // solid approach lines near junctions
      if (nA.edges.length >= 3 && s1 - s0 > 30) this.line(mk, e, s0, s0 + solid, 0, 0.1, WHITE, 0, 0); if (nB.edges.length >= 3 && s1 - s0 > 30) this.line(mk, e, s1 - solid, s1, 0, 0.1, WHITE, 0, 0);
      const a = s0 + (nA.edges.length >= 3 && s1 - s0 > 30 ? solid + 2 : 0), b = s1 - (nB.edges.length >= 3 && s1 - s0 > 30 ? solid + 2 : 0); if (b - a > 3) this.line(mk, e, a, b, 0, 0.1, WHITE, e.cls <= 4 ? 4 : 2.5, e.cls <= 4 ? 5 : 5);
    }
    if (e.cls === 0) { this.line(mk, e, 0, e.len, 0, 0.12, WHITE, 6, 12); this.line(mk, e, 0, e.len, half - 0.9, 0.14, YELLOW, 0, 0); this.line(mk, e, 0, e.len, -half + 0.9, 0.14, YELLOW, 0, 0); return; }
    if (e.cls <= 5) {
      if (!urban) { this.line(mk, e, s0, s1, half - 0.18, 0.1, YELLOW, 2, 2); this.line(mk, e, s0, s1, -half + 0.18, 0.1, YELLOW, 2, 2); }
      else if (centreZone) for (const s of [1, -1]) { this.line(mk, e, s0, s1, s * (half - 0.2), 0.07, YELLOW, 0, 0); this.line(mk, e, s0, s1, s * (half - 0.36), 0.07, YELLOW, 0, 0); }
    }
    // stop / yield bars
    for (const end of [0, 1]) {
      const node = end ? nB : nA; if (e.oneway && !end) continue; if (node.edges.length < 3 && !node.signal) continue;
      const ctrl = end ? e.cb : e.ca; const sig = !!node.signal; const yields = node.yieldEdges && node.yieldEdges.has(e.id); if (!sig && !ctrl && !yields) continue;
      const s = end ? s1 - 0.4 : s0 + 0.4; G.pointAt(e, s, tmpP); const dir = end ? 1 : -1; const lx = tmpP.dz * dir, lz = -tmpP.dx * dir; // left of travel
      const from = e.oneway ? -half + 0.3 : 0.1, to = half - 0.3; const solid = sig || ctrl === 2; const w2 = solid ? 0.2 : 0.12;
      if (solid) quadAt(mk, tmpP.x + lx * from, tmpP.z + lz * from, tmpP.x + lx * to, tmpP.z + lz * to, w2, 0.02, WHITE);
      else for (let d = from; d < to - 0.3; d += 0.9) quadAt(mk, tmpP.x + lx * d, tmpP.z + lz * d, tmpP.x + lx * (d + 0.5), tmpP.z + lz * (d + 0.5), w2, 0.02, WHITE);
    }
  }
  line(mk, e, s0, s1, off, width, color, dash, gap) {
    const G = this.world.graph; const step = dash || 4; const period = dash ? dash + gap : step;
    for (let s = s0; s < s1 - 0.2; s += period) { const a = s, b = Math.min(s1, s + step); G.pointAt(e, a, tmpP); G.pointAt(e, b, tmpQ); quadAt(mk, tmpP.x + tmpP.dz * off, tmpP.z - tmpP.dx * off, tmpQ.x + tmpQ.dz * off, tmpQ.z - tmpQ.dx * off, width / 2, 0.02, color); }
  }
  crossing(mk, c) {
    const G = this.world.graph; const n = G.nearest(c[0], c[1], 8, e => e.cls <= 8); if (!n) return; const half = n.edge.width / 2 - 0.25; const dx = n.dx, dz = n.dz, lx = dz, lz = -dx;
    if (c[3]) { for (const s of [-1.3, 1.3]) for (let d = -half; d < half - 0.2; d += 0.6) quadAt(mk, n.x + dx * s + lx * d, n.z + dz * s + lz * d, n.x + dx * s + lx * (d + 0.3), n.z + dz * s + lz * (d + 0.3), 0.06, 0.02, WHITE); }
    else for (let d = -half; d < half - 0.3; d += 1.0) quadAt(mk, n.x + lx * (d + 0.25) - dx * 1.3, n.z + lz * (d + 0.25) - dz * 1.3, n.x + lx * (d + 0.25) + dx * 1.3, n.z + lz * (d + 0.25) + dz * 1.3, 0.25, 0.02, WHITE);
  }

  // Shop signs: one canvas atlas per tile.
  signs(list, parent, tile) {
    const COLS = 2, ROWS = 16, CW = 512, CH = 64; const cv = document.createElement('canvas'); cv.width = COLS * CW; cv.height = ROWS * CH; const g = cv.getContext('2d'); const buf = new GeoBuf({});
    list.slice(0, COLS * ROWS).forEach((s, i) => {
      const cx = (i % COLS) * CW, cy = Math.floor(i / COLS) * CH; const bg = s.bgHex || '#' + new THREE.Color(s.bg[0] * 0.92, s.bg[1] * 0.92, s.bg[2] * 0.92).getHexString();
      g.save(); g.beginPath(); g.rect(cx, cy, CW, CH); g.clip(); g.fillStyle = bg; g.fillRect(cx, cy, CW, CH);
      if (s.style !== 'board') { g.strokeStyle = s.fg; g.globalAlpha = 0.5; g.lineWidth = 2; g.strokeRect(cx + 5, cy + 5, CW - 10, CH - 10); g.globalAlpha = 1; }
      const aspect = s.w / s.h, sx = (CW / CH) / aspect; // horizontal squeeze so letters keep their proportions on the wall
      g.translate(cx + CW / 2, cy + CH / 2); g.scale(sx, 1); g.fillStyle = s.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      let font = s.style === 'pub' ? 'bold 40px Georgia, "Times New Roman", serif' : s.style === 'bold' || s.style === 'board' ? '800 42px "Barlow Condensed", "Arial Narrow", Arial, sans-serif' : 'italic bold 38px Georgia, "Times New Roman", serif';
      g.font = font; const text = s.style === 'pub' || s.style === 'board' ? s.text.toUpperCase() : s.text; const maxW = (CW - 40) / sx; const tw = g.measureText(text).width; if (tw > maxW) g.scale(maxW / tw, 1);
      if (s.style === 'pub') { g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowOffsetX = 2; g.shadowOffsetY = 2; }
      g.fillText(text, 0, 2); g.restore();
      const u0 = cx / cv.width, u1 = (cx + CW) / cv.width, v1 = 1 - cy / cv.height, v0 = 1 - (cy + CH) / cv.height; const hw = s.w / 2, hh = s.h / 2; const i0 = buf.n;
      // +dx end is the LEFT side as seen from outside (see buildings.js), so text u runs from +dx to -dx
      buf.v(s.x + s.dx * hw, s.y - hh, s.z + s.dz * hw, s.nx, 0, s.nz, u0, v0); buf.v(s.x - s.dx * hw, s.y - hh, s.z - s.dz * hw, s.nx, 0, s.nz, u1, v0); buf.v(s.x - s.dx * hw, s.y + hh, s.z - s.dz * hw, s.nx, 0, s.nz, u1, v1); buf.v(s.x + s.dx * hw, s.y + hh, s.z + s.dz * hw, s.nx, 0, s.nz, u0, v1); buf.quad(i0, i0 + 1, i0 + 2, i0 + 3);
    });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0 });
    const m = new THREE.Mesh(buf.build(), mat); m.matrixAutoUpdate = false; m.receiveShadow = true; parent.add(m); tile.ownTextures = [tex]; tile.ownMaterials = [mat];
  }
}

// thin flat quad on the ground along a->b with half-width hw
// The lines of a pitch centred on (cx, cz), half-length hl along angle a, half-width hs.
function pitchLines(mk, cx, cz, hl, hs, a, sp) {
  const ux = Math.cos(a), uz = Math.sin(a), Y = 0.05, HW = 0.09, C = [0.93, 0.93, 0.9];
  const P = (u, v) => [cx + ux * u - uz * v, cz + uz * u + ux * v], ln = (u0, v0, u1, v1) => { const p = P(u0, v0), q = P(u1, v1); quadAt(mk, p[0], p[1], q[0], q[1], HW, Y, C); };
  const arc = (u, v, r, a0, a1, n = 14) => { for (let k = 0; k < n; k++) { const t0 = a0 + (a1 - a0) * k / n, t1 = a0 + (a1 - a0) * (k + 1) / n; ln(u + Math.cos(t0) * r, v + Math.sin(t0) * r, u + Math.cos(t1) * r, v + Math.sin(t1) * r); } };
  ln(-hl, -hs, hl, -hs); ln(-hl, hs, hl, hs); ln(-hl, -hs, -hl, hs); ln(hl, -hs, hl, hs); ln(0, -hs, 0, hs);
  for (const e of [-1, 1]) { const g = hl * e;
    if (sp === 1) { for (const d of [13, 20, 45, 65]) if (d < hl - 4) ln(g - d * e, -hs, g - d * e, hs);            // 13 m, 20 m, 45 m and 65 m lines
      ln(g, -7, g - 4.5 * e, -7); ln(g, 7, g - 4.5 * e, 7); ln(g - 4.5 * e, -7, g - 4.5 * e, 7);                         // small rectangle
      ln(g, -9.5, g - 13 * e, -9.5); ln(g, 9.5, g - 13 * e, 9.5);                                                         // large rectangle, closed by the 13 m line
      arc(g - 20 * e, 0, 13, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? Math.PI * 1.5 : Math.PI / 2, 12); }              // the semicircle on the 20 m line
    else if (sp === 3) { for (const d of [22, 5]) if (d < hl - 4) ln(g - d * e, -hs, g - d * e, hs); ln(10 * e, -hs, 10 * e, hs); }
    else { const bw = Math.min(20.16, hs - 2), bd = Math.min(16.5, hl * 0.3); ln(g, -bw, g - bd * e, -bw); ln(g, bw, g - bd * e, bw); ln(g - bd * e, -bw, g - bd * e, bw);
      ln(g, -9.16, g - 5.5 * e, -9.16); ln(g, 9.16, g - 5.5 * e, 9.16); ln(g - 5.5 * e, -9.16, g - 5.5 * e, 9.16); } }
  if (sp === 2) arc(0, 0, Math.min(9.15, hs - 3), 0, Math.PI * 2, 28);
}
function quadAt(buf, ax, az, bx, bz, hw, y, c) {
  const dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz) || 1; const nx = dz / L * hw, nz = -dx / L * hw; const i = buf.n;
  buf.v(ax + nx, y, az + nz, 0, 1, 0); buf.v(ax - nx, y, az - nz, 0, 1, 0); buf.v(bx - nx, y, bz - nz, 0, 1, 0); buf.v(bx + nx, y, bz + nz, 0, 1, 0);
  for (let k = 0; k < 4; k++) buf.c(c[0], c[1], c[2]); buf.quad(i, i + 1, i + 2, i + 3);
}
// extruded wall strip segment (two faces + top)
// A field hedgerow in section: broad at the foot, fullest at knee height, drawn in to a narrow uneven top. ha and hb are its heights at the two ends,
// so the top line rises and falls along the run instead of being cut dead level like a garden hedge.
function hedgerow(buf, ax, az, bx, bz, ha, hb, m, c) {
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 0.05) return; const nx = dz / L, nz = -dx / L; const PR = [[0.8, 0], [1.02, 0.4], [0.66, 0.82], [0.2, 1]];
  for (const sd of [1, -1]) for (let k = 0; k < 3; k++) { const [w0, f0] = PR[k], [w1, f1] = PR[k + 1], sh = k === 2 ? 1.08 : k === 0 ? 0.78 : 0.94, cc = [c[0] * sh, c[1] * sh, c[2] * sh];
    const A0 = [ax + nx * w0 * sd, ha * f0, az + nz * w0 * sd], A1 = [ax + nx * w1 * sd, ha * f1, az + nz * w1 * sd], B0 = [bx + nx * w0 * sd, hb * f0, bz + nz * w0 * sd], B1 = [bx + nx * w1 * sd, hb * f1, bz + nz * w1 * sd];
    const v0 = ha * f0 / m, v1 = ha * f1 / m, uv = sd > 0 ? [0, v0, 0, v1, L / m, v1, L / m, v0] : [L / m, v0, L / m, v1, 0, v1, 0, v0];
    if (sd > 0) buf.flatQuad(A0, A1, B1, B0, uv, cc); else buf.flatQuad(B0, B1, A1, A0, uv, cc); }
  const w = PR[3][0], cc = [c[0] * 1.12, c[1] * 1.12, c[2] * 1.12]; buf.flatQuad([ax + nx * w, ha, az + nz * w], [ax - nx * w, ha, az - nz * w], [bx - nx * w, hb, bz - nz * w], [bx + nx * w, hb, bz + nz * w], [0, 0, 0, 0.4 / m, L / m, 0.4 / m, L / m, 0], cc);
}
function strip(buf, ax, az, bx, bz, y0, y1, th, m, c) {
  const dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz); if (L < 0.05) return; const nx = dz / L * th / 2, nz = -dx / L * th / 2; const h = y1 - y0;
  const uv = [0, 0, 0, h / m, L / m, h / m, L / m, 0];
  buf.flatQuad([ax + nx, y0, az + nz], [ax + nx, y1, az + nz], [bx + nx, y1, bz + nz], [bx + nx, y0, bz + nz], uv, c);
  buf.flatQuad([bx - nx, y0, bz - nz], [bx - nx, y1, bz - nz], [ax - nx, y1, az - nz], [ax - nx, y0, az - nz], uv, c);
  buf.flatQuad([ax + nx, y1, az + nz], [ax - nx, y1, az - nz], [bx - nx, y1, bz - nz], [bx + nx, y1, bz + nz], [0, 0, 0, th / m, L / m, th / m, L / m, 0], c);
}
