// MapView: 2D canvas renderer for the round HUD minimap and the full-screen town map.
// Land, water and buildings are prerendered once into an offscreen canvas; roads, rails, routes,
// labels and icons are drawn as vectors on top. World x = east, z = south (north-up: screen = world x,z).
// Forward direction for a heading h is (sin h, cos h).

const BASE_PPM = 0.6;      // prerendered base map resolution, px per metre
const MAX_SCALE = 2.5, HOME_SCALE = 0.35, CRISP_SCALE = 1.2;
const CELL = 200;          // road grid cell, metres
const TAU = Math.PI * 2;
const COND = '"Barlow Condensed", "Arial Narrow", sans-serif';

const C = {
  outside: '#0f171a', land: '#1d2a2e', farm: '#223236', meadow: '#213433', park: '#24382f', pitch: '#2a4535', wood: '#1f3329', scrub: '#21342c', yard: '#2a3338', gravel: '#343b3c',
  school: '#273539', water: '#2c5f86', bank: '#477a97', walk: '#313d43', plaza: '#4c575d', building: '#3a4650', warm: '#4a4a4b', edge: '#53616c', warmEdge: '#6a6660',
  casing: '#0c1215', rail: '#0b1012', railTie: '#647078', text: '#f3efe4', muted: '#aeb9ba', gold: '#f2c230', halo: 'rgba(8,13,15,.88)', river: '#a8d4ee', route: '#ff5fa2',
};
// ground layers of a tile, painted back to front
const LAYERS = [['farm', C.farm], ['meadow', C.meadow], ['school', C.school], ['park', C.park], ['cem', C.park], ['pitch', C.pitch], ['play', C.pitch], ['scrub', C.scrub], ['wood', C.wood],
  ['yard', C.yard], ['fyard', C.yard], ['lot', C.yard], ['gravel', C.gravel], ['bank', C.bank], ['water', C.water], ['walk', C.walk], ['plaza', C.plaza]];

// road styles in paint order. w = width in metres, min = minimum width in canvas px on the full map
const ROADS = [
  { w: 3.2, min: 0.5, color: '#667077', from: 0.55 },  // 0 driveways + parking aisles
  { w: 4.2, min: 0.7, color: '#7d868c', from: 0 },     // 1 service
  { w: 6.4, min: 1.3, color: '#aeb4b8', from: 0 },     // 2 unclassified / residential
  { w: 8.4, min: 2.4, color: '#d8d8d0', from: 0 },     // 3 secondary / tertiary
  { w: 6.5, min: 1.8, color: '#d9d0b2', from: 0 },     // 4 primary / secondary links
  { w: 10, min: 3.2, color: '#e8d9a8', from: 0 },      // 5 primary
  { w: 11.5, min: 3.8, color: '#efc46a', from: 0 },    // 6 motorway + link
];
const styleOf = e => e.cls === 8 ? (e.flags & 192 ? 0 : 1) : e.cls >= 6 ? 2 : e.cls >= 4 ? 3 : e.cls === 3 ? 4 : e.cls === 2 ? 5 : 6;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const RAIL_DASH = [7, 7], NO_DASH = [];

export class MapView {
  constructor(world) {
    this.world = world; this.view = null; this.base = null;
    this._index = null; this._bld = new Map(); this._grad = new Map(); this._boxes = [];
  }

  async prerender(onProgress) {
    const w = this.world; this._ensureIndex();
    const cv = makeCanvas(Math.ceil((w.maxX - w.minX) * BASE_PPM), Math.ceil((w.maxZ - w.minZ) * BASE_PPM));
    const g = cv.getContext('2d', { alpha: false });
    g.fillStyle = C.land; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(BASE_PPM, 0, 0, BASE_PPM, -w.minX * BASE_PPM, -w.minZ * BASE_PPM);
    g.lineJoin = 'round';
    const tiles = w.tiles.filter(Boolean), total = tiles.length * 2;
    let done = 0;
    const step = async () => { if (++done % 8 === 0) { onProgress?.(done / total); await new Promise(r => setTimeout(r, 0)); } };
    // two passes so that no tile's ground can paint over a neighbour's overhanging buildings
    for (const t of tiles) { this._paintGround(g, t); await step(); }
    for (const t of tiles) {
      const b = this._buildings(t);
      g.fillStyle = C.building; g.fill(b.cool); g.fillStyle = C.warm; g.fill(b.warm);
      await step();
    }
    this.base = cv; onProgress?.(1);
  }

  _paintGround(g, t) {
    const layers = t.data.g; if (!layers) return;
    for (const [name, color] of LAYERS) {
      const L = layers[name]; if (!L) continue;
      g.beginPath();
      for (const l of Array.isArray(L) ? L : [L]) {
        const v = l.v, ix = l.i;
        for (let k = 0; k < ix.length; k += 3) {
          const a = ix[k] * 2; let b = ix[k + 1] * 2, c = ix[k + 2] * 2;
          // force one winding so triangles merge into a single area under the non-zero rule
          if ((v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]) < 0) { const s = b; b = c; c = s; }
          g.moveTo(t.ox + v[a] / 10, t.oz + v[a + 1] / 10); g.lineTo(t.ox + v[b] / 10, t.oz + v[b + 1] / 10); g.lineTo(t.ox + v[c] / 10, t.oz + v[c + 1] / 10); g.closePath();
        }
      }
      g.fillStyle = color; g.fill();
      // hairline stroke hides anti-aliasing seams between tiles (not for thin features, which it would fatten)
      if (name !== 'walk' && name !== 'bank' && name !== 'water') { g.strokeStyle = color; g.lineWidth = 0.8 / BASE_PPM; g.stroke(); }
    }
  }

  // cached per-tile building (and water) paths in world coordinates
  _buildings(t) {
    let r = this._bld.get(t); if (r) return r;
    r = { cool: new Path2D(), warm: new Path2D(), water: new Path2D() };
    for (const b of t.data.b || []) {
      const p = b.p; if (!p || p.length < 6) continue;
      const x = t.ox + p[0] / 10, z = t.oz + p[1] / 10;
      addRing(x * x + z * z < 420 * 420 ? r.warm : r.cool, p, t.ox, t.oz);
    }
    for (const ring of t.data.wr || []) addRing(r.water, ring, t.ox, t.oz);
    this._bld.set(t, r); return r;
  }

  // road grid, per-style paths, rail path and label chains
  _ensureIndex() {
    if (this._index) return this._index;
    const w = this.world, edges = w.graph.edges, data = w.data || {};
    const nx = Math.max(1, Math.ceil((w.maxX - w.minX) / CELL)), nz = Math.max(1, Math.ceil((w.maxZ - w.minZ) / CELL));
    const cells = Array.from({ length: nx * nz }, () => []);
    const n = edges.length, style = new Uint8Array(n), box = new Float32Array(n * 4);
    const paths = ROADS.map(() => new Path2D());
    const named = new Map();
    edges.forEach((e, i) => {
      const { px, pz } = e, p = paths[style[i] = styleOf(e)];
      let x0 = px[0], x1 = px[0], z0 = pz[0], z1 = pz[0];
      p.moveTo(px[0], pz[0]);
      for (let k = 1; k < px.length; k++) { p.lineTo(px[k], pz[k]); x0 = Math.min(x0, px[k]); x1 = Math.max(x1, px[k]); z0 = Math.min(z0, pz[k]); z1 = Math.max(z1, pz[k]); }
      box.set([x0, z0, x1, z1], i * 4);
      const cx0 = clamp(Math.floor((x0 - w.minX) / CELL), 0, nx - 1), cx1 = clamp(Math.floor((x1 - w.minX) / CELL), 0, nx - 1);
      const cz0 = clamp(Math.floor((z0 - w.minZ) / CELL), 0, nz - 1), cz1 = clamp(Math.floor((z1 - w.minZ) / CELL), 0, nz - 1);
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) cells[cx + cz * nx].push(i);
      if (e.name && e.cls <= 7) {
        let list = named.get(e.name); if (!list) named.set(e.name, list = []);
        const pts = []; for (let k = 0; k < px.length; k++) pts.push(px[k], pz[k]);
        list.push({ pts, cls: e.cls });
      }
    });
    const rail = new Path2D();
    for (const r of data.rails || []) addLine(rail, r.p);
    const roadNames = [];
    for (const [name, list] of named) for (const c of chain(list)) roadNames.push({ name, ...c });
    roadNames.sort((a, b) => a.cls - b.cls || b.len - a.len);
    const rivers = new Map(), riverNames = [];
    for (const r of data.rivers || []) { let l = rivers.get(r.n); if (!l) rivers.set(r.n, l = []); l.push({ pts: r.p, cls: 0 }); }
    for (const [name, list] of rivers) for (const c of chain(list)) riverNames.push({ name, ...c });
    riverNames.sort((a, b) => b.len - a.len);
    return this._index = { nx, nz, cells, style, box, paths, rail, roadNames, riverNames, stamp: new Int32Array(n), run: 0, buckets: ROADS.map(() => []) };
  }

  // ---------------------------------------------------------------- minimap
  drawMinimap(canvas, state) {
    const g = canvas.getContext('2d'), I = this._ensureIndex(), w = this.world;
    const W = canvas.width, R = W / 2, k = W / 256, { x, z, heading = 0 } = state;
    const zoom = state.zoom || 150, ppm = R / zoom, rot = heading - Math.PI;
    const cos = Math.cos(rot), sin = Math.sin(rot);

    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, canvas.height);
    g.save(); g.beginPath(); g.arc(R, R, R - 0.5, 0, TAU); g.clip();
    g.fillStyle = C.outside; g.fillRect(0, 0, W, W);

    // world space, heading up
    g.translate(R, R); g.rotate(rot); g.scale(ppm, ppm); g.translate(-x, -z);
    const reach = zoom * 1.45;
    if (this.base) {
      g.imageSmoothingEnabled = true;
      g.drawImage(this.base, (x - reach - w.minX) * BASE_PPM, (z - reach - w.minZ) * BASE_PPM, reach * 2 * BASE_PPM, reach * 2 * BASE_PPM, x - reach, z - reach, reach * 2, reach * 2);
    }
    if (ppm > 1) this._crisp(g, x - zoom, z - zoom, x + zoom, z + zoom, false);
    g.lineCap = 'round'; g.lineJoin = 'round';
    this._rails(g, I, 1.8 * k / ppm);

    // gather nearby edges by style
    const r = zoom * 1.5, x0 = x - r, x1 = x + r, z0 = z - r, z1 = z + r;
    const { nx, nz, cells, stamp, style, box, buckets } = I, run = ++I.run;
    for (let s = 0; s < buckets.length; s++) buckets[s].length = 0;
    const cx1 = clamp(Math.floor((x1 - w.minX) / CELL), 0, nx - 1), cz1 = clamp(Math.floor((z1 - w.minZ) / CELL), 0, nz - 1);
    for (let cz = clamp(Math.floor((z0 - w.minZ) / CELL), 0, nz - 1); cz <= cz1; cz++) {
      for (let cx = clamp(Math.floor((x0 - w.minX) / CELL), 0, nx - 1); cx <= cx1; cx++) {
        const list = cells[cx + cz * nx];
        for (let j = 0; j < list.length; j++) {
          const i = list[j]; if (stamp[i] === run) continue; stamp[i] = run;
          const b = i * 4; if (box[b] > x1 || box[b + 2] < x0 || box[b + 1] > z1 || box[b + 3] < z0) continue;
          buckets[style[i]].push(i);
        }
      }
    }
    const edges = w.graph.edges, minPx = 1.4 * k;
    for (let pass = 0; pass < 2; pass++) {
      for (let s = 0; s < ROADS.length; s++) {
        const list = buckets[s]; if (!list.length) continue;
        g.beginPath();
        for (let j = 0; j < list.length; j++) {
          const { px, pz } = edges[list[j]];
          g.moveTo(px[0], pz[0]); for (let p = 1; p < px.length; p++) g.lineTo(px[p], pz[p]);
        }
        const width = Math.max(ROADS[s].w * ppm, minPx);
        g.strokeStyle = pass ? ROADS[s].color : C.casing; g.lineWidth = (pass ? width : width + 2.4 * k) / ppm; g.stroke();
      }
    }
    if (state.route) this._route(g, state.route, state.routeColor, 5 * k / ppm);
    g.setTransform(1, 0, 0, 1, 0, 0);

    let grad = this._grad.get(W);
    if (!grad) {
      grad = g.createRadialGradient(R, R, R * 0.62, R, R, R);
      grad.addColorStop(0, 'rgba(5,9,11,0)'); grad.addColorStop(1, 'rgba(5,9,11,.55)');
      this._grad.set(W, grad);
    }
    g.fillStyle = grad; g.fillRect(0, 0, W, W);
    g.restore();
    g.beginPath(); g.arc(R, R, R - 1.5 * k, 0, TAU); g.lineWidth = 2 * k; g.strokeStyle = 'rgba(6,10,12,.8)'; g.stroke();

    // blips stay upright; objectives and waypoints are pinned to the rim when out of range
    const blips = state.blips, size = 16 * k, rim = R - 15 * k;
    if (blips) for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < blips.length; i++) {
        const b = blips[i], pinned = b.type === 'objective' || b.type === 'waypoint';
        if (pinned !== (pass === 1)) continue;
        const dx = (b.x - x) * ppm, dz = (b.z - z) * ppm;
        let sx = dx * cos - dz * sin, sy = dx * sin + dz * cos;
        const d = Math.hypot(sx, sy);
        if (pinned) { if (d > rim) { sx *= rim / d; sy *= rim / d; } } else if (d > R - 5 * k) continue;
        drawIcon(g, b.type, R + sx, R + sy, size, b.color, b.label);
      }
    }
    // north marker on the rim: north (0,-1) rotated into screen space
    const nX = R + sin * (R - 11 * k), nY = R - cos * (R - 11 * k);
    g.beginPath(); g.arc(nX, nY, 8.5 * k, 0, TAU); g.fillStyle = '#10171a'; g.fill(); g.lineWidth = 1.2 * k; g.strokeStyle = C.gold; g.stroke();
    g.fillStyle = C.text; g.font = `800 ${Math.round(13 * k)}px ${COND}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nX, nY + 0.8 * k);

    drawArrow(g, R, R, 21 * k, 0);
  }

  // crisp vector buildings (and optionally water) for tiles touching a world rectangle; ctx must be in world space
  _crisp(g, x0, z0, x1, z1, big) {
    const w = this.world, T = w.TILE || 250;
    const nx = Math.round((w.maxX - w.minX) / T), nz = Math.round((w.maxZ - w.minZ) / T);
    const ix0 = clamp(Math.floor((x0 - w.minX) / T), 0, nx - 1), ix1 = clamp(Math.floor((x1 - w.minX) / T), 0, nx - 1);
    const iz0 = clamp(Math.floor((z0 - w.minZ) / T), 0, nz - 1), iz1 = clamp(Math.floor((z1 - w.minZ) / T), 0, nz - 1);
    if (big) { // all water first, so it never covers a neighbouring tile's buildings
      g.fillStyle = C.water;
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) { const t = w.tiles[ix + iz * nx]; if (t) g.fill(this._buildings(t).water); }
      g.lineWidth = 0.5; g.lineJoin = 'miter';
    }
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const t = w.tiles[ix + iz * nx]; if (!t) continue;
      const b = this._buildings(t);
      g.fillStyle = C.building; g.fill(b.cool); g.fillStyle = C.warm; g.fill(b.warm);
      if (big) { g.strokeStyle = C.edge; g.stroke(b.cool); g.strokeStyle = C.warmEdge; g.stroke(b.warm); }
    }
  }

  _rails(g, I, width) {
    g.lineCap = 'butt';
    g.strokeStyle = C.rail; g.lineWidth = width * 1.9; g.stroke(I.rail);
    g.setLineDash(RAIL_DASH); g.strokeStyle = C.railTie; g.lineWidth = width; g.stroke(I.rail); g.setLineDash(NO_DASH);
    g.lineCap = 'round';
  }

  _route(g, pts, color, width) {
    if (pts.length < 4) return;
    g.beginPath(); g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = C.casing; g.lineWidth = width * 1.65; g.stroke();
    g.strokeStyle = color || C.route; g.lineWidth = width; g.stroke();
  }

  // ---------------------------------------------------------------- full map
  drawMap(canvas, state) {
    const g = canvas.getContext('2d'), I = this._ensureIndex(), w = this.world;
    if (!this.view) this.resetView(canvas, state.player?.x ?? 0, state.player?.z ?? 0);
    const W = canvas.width, H = canvas.height, k = W / 1600, { cx, cz, scale: s } = this.view;
    const ox = W / 2 - cx * s, oz = H / 2 - cz * s;
    const x0 = -ox / s, z0 = -oz / s, x1 = x0 + W / s, z1 = z0 + H / s;

    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0); g.setLineDash(NO_DASH);
    g.fillStyle = C.outside; g.fillRect(0, 0, W, H);
    g.setTransform(s, 0, 0, s, ox, oz);
    if (this.base) {
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(this.base, w.minX, w.minZ, this.base.width / BASE_PPM, this.base.height / BASE_PPM);
    }
    if (s > CRISP_SCALE) this._crisp(g, x0 - 30, z0 - 30, x1 + 30, z1 + 30, true);
    g.lineCap = 'round'; g.lineJoin = 'round';
    this._rails(g, I, Math.max(1.8, 1.2 * k / s));
    // minimum widths shrink when the whole town is in view, to keep it readable
    const fat = k * clamp(s / HOME_SCALE, 0.7, 1);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < ROADS.length; i++) {
        const R = ROADS[i]; if (s < R.from * k) continue;
        const width = Math.max(R.w * s, R.min * fat);
        g.strokeStyle = pass ? R.color : C.casing; g.lineWidth = (pass ? width : width + clamp(width * 0.35, 1.1 * k, 3 * k)) / s;
        g.stroke(I.paths[i]);
      }
    }
    if (state.route) this._route(g, state.route, state.routeColor, Math.max(5 * k, 5 * s) / s);

    g.setTransform(1, 0, 0, 1, 0, 0);
    this._labels(g, I, W, H, k, s, ox, oz);

    const size = 24 * k;
    for (const b of state.blips || []) {
      const sx = ox + b.x * s, sy = oz + b.z * s;
      if (sx < -size || sy < -size || sx > W + size || sy > H + size) continue;
      drawIcon(g, b.type, sx, sy, size, b.color, b.label);
    }
    if (state.waypoint) drawIcon(g, 'waypoint', ox + state.waypoint.x * s, oz + state.waypoint.z * s, 28 * k, null);
    const p = state.player;
    if (p) {
      const sx = ox + p.x * s, sy = oz + p.z * s;
      g.beginPath(); g.arc(sx, sy, 19 * k, 0, TAU); g.fillStyle = 'rgba(242,194,48,.18)'; g.fill(); g.lineWidth = 1.5 * k; g.strokeStyle = 'rgba(242,194,48,.7)'; g.stroke();
      drawArrow(g, sx, sy, 27 * k, Math.PI - (p.heading || 0));
    }
    this._furniture(g, W, H, k, s);
    g.restore();
  }

  _labels(g, I, W, H, k, s, ox, oz) {
    const boxes = this._boxes; boxes.length = 0; placedNames.length = 0;
    const zs = s / k; // zoom relative to a 1600 px wide canvas
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';

    const labels = this.world.labels || [];
    const put = (l, size, color, weight, spacing) => {
      const sx = ox + l.x * s, sy = oz + l.z * s;
      if (sx < -100 || sy < -30 || sx > W + 100 || sy > H + 30) return;
      const px = Math.round(size * k), text = String(l.n).toUpperCase();
      g.font = `${weight} ${px}px ${COND}`; g.letterSpacing = `${spacing * k}px`;
      const hw = g.measureText(text).width / 2 + 4 * k, hh = px * 0.6;
      if (!claim(boxes, sx, sy, hw, hh)) return;
      g.strokeStyle = C.halo; g.lineWidth = 4 * k; g.strokeText(text, sx, sy); g.fillStyle = color; g.fillText(text, sx, sy);
    };
    for (const l of labels) if (l.k === 'place:town' && zs < 1.1) put(l, 40, C.text, 800, 6);
    for (const l of labels) if (l.k === 'place:suburb' || l.k === 'place:village') put(l, 23, C.text, 800, 3);
    if (zs >= 0.3) for (const l of labels) if (l.k === 'place:locality' || l.k === 'place:hamlet' || l.k === 'place:neighbourhood') put(l, 18, C.muted, 600, 2.5);
    if (zs >= 0.75) for (const l of labels) if (!String(l.k).startsWith('place:')) put(l, 17, '#f0d78c', 600, 0.8);
    g.letterSpacing = '0px';

    if (zs >= 0.25) {
      g.font = `italic 600 ${Math.round(18 * k)}px ${COND}`;
      for (const r of I.riverNames) pathLabels(g, r, `River ${r.name}`.replace('River Kells Blackwater', 'Kells Blackwater'), C.river, boxes, W, H, k, s, ox, oz, 650);
    }
    if (zs >= 0.55) {
      for (const r of I.roadNames) {
        if (r.cls > 5 && zs < 1.15) continue;
        g.font = `600 ${Math.round((r.cls > 5 ? 15 : 17) * k)}px ${COND}`;
        pathLabels(g, r, r.name, C.text, boxes, W, H, k, s, ox, oz, 420);
      }
    }
  }

  // vignette, frame, compass rose and scale bar
  _furniture(g, W, H, k, s) {
    const key = `${W}x${H}`;
    let grad = this._grad.get(key);
    if (!grad) {
      grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.hypot(W, H) / 2);
      grad.addColorStop(0, 'rgba(4,8,10,0)'); grad.addColorStop(1, 'rgba(4,8,10,.55)');
      this._grad.set(key, grad);
    }
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.lineWidth = 6 * k; g.strokeStyle = 'rgba(6,10,12,.75)'; g.strokeRect(3 * k, 3 * k, W - 6 * k, H - 6 * k);
    g.lineWidth = 1.2 * k; g.strokeStyle = 'rgba(242,194,48,.42)'; g.strokeRect(10 * k, 10 * k, W - 20 * k, H - 20 * k);

    // compass
    const x = W - 70 * k, y = 80 * k, r = 34 * k;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = 'rgba(14,20,23,.82)'; g.fill(); g.lineWidth = 1.5 * k; g.strokeStyle = 'rgba(242,194,48,.55)'; g.stroke();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, dx = Math.sin(a), dy = -Math.cos(a), len = r * (i ? 0.62 : 0.72), wd = 7 * k;
      for (const side of [1, -1]) { // two-tone points
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * len, y + dy * len); g.lineTo(x - dy * wd * side + dx * wd, y + dx * wd * side + dy * wd); g.closePath();
        g.fillStyle = i ? (side > 0 ? '#cfd3cc' : '#7f8a8d') : (side > 0 ? C.gold : '#a9841c'); g.fill();
      }
    }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${Math.round(18 * k)}px ${COND}`;
    g.lineWidth = 4 * k; g.strokeStyle = C.halo; g.strokeText('N', x, y - r - 11 * k); g.fillStyle = C.text; g.fillText('N', x, y - r - 11 * k);

    // scale bar: longest round length that fits in about 220 px
    let m = 25; for (const v of [50, 100, 250, 500, 1000, 2000]) if (v * s <= 220 * k) m = v;
    const len = m * s, bx = 40 * k, by = H - 40 * k, h = 7 * k;
    g.fillStyle = 'rgba(14,20,23,.82)'; g.fillRect(bx - 14 * k, by - 32 * k, len + 28 * k, 52 * k);
    g.fillStyle = C.text; g.fillRect(bx, by, len, h);
    g.fillStyle = C.gold; g.fillRect(bx, by, len / 4, h); g.fillRect(bx + len / 2, by, len / 4, h);
    g.font = `600 ${Math.round(18 * k)}px ${COND}`; g.fillStyle = C.text; g.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, bx + len / 2, by - 14 * k);
  }

  // ---------------------------------------------------------------- view control
  _fit(canvas) { const w = this.world; return Math.min(canvas.width / (w.maxX - w.minX), canvas.height / (w.maxZ - w.minZ)); }
  _clampView() {
    const v = this.view, w = this.world;
    v.cx = clamp(v.cx, w.minX, w.maxX); v.cz = clamp(v.cz, w.minZ, w.maxZ);
  }
  resetView(canvas, x, z) { this.view = { cx: x, cz: z, scale: clamp(HOME_SCALE, this._fit(canvas), MAX_SCALE) }; this._clampView(); }
  zoomAt(canvas, deltaY, nx, ny) {
    if (!this.view) this.resetView(canvas, 0, 0);
    const v = this.view, p = this.mapToWorld(canvas, nx, ny);
    v.scale = clamp(v.scale * Math.exp(-deltaY * 0.0015), this._fit(canvas), MAX_SCALE);
    v.cx = p.x - (nx - 0.5) * canvas.width / v.scale; v.cz = p.z - (ny - 0.5) * canvas.height / v.scale;
    this._clampView();
  }
  pan(canvas, dxPixels, dyPixels) {
    if (!this.view) this.resetView(canvas, 0, 0);
    this.view.cx -= dxPixels / this.view.scale; this.view.cz -= dyPixels / this.view.scale;
    this._clampView();
  }
  mapToWorld(canvas, nx, ny) {
    if (!this.view) this.resetView(canvas, 0, 0);
    const { cx, cz, scale } = this.view;
    return { x: cx + (nx - 0.5) * canvas.width / scale, z: cz + (ny - 0.5) * canvas.height / scale };
  }

  dispose() {
    if (this.base) this.base.width = this.base.height = 0;
    this.base = this._index = this.view = null; this._bld.clear(); this._grad.clear();
  }
}

// ---------------------------------------------------------------- helpers
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

// tile-local decimetre ring [x0,z0,x1,z1...] into a world-space path
function addRing(path, p, ox, oz) {
  path.moveTo(ox + p[0] / 10, oz + p[1] / 10);
  for (let i = 2; i < p.length; i += 2) path.lineTo(ox + p[i] / 10, oz + p[i + 1] / 10);
  path.closePath();
}
function addLine(path, p) {
  path.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
}

// join same-named polylines end to end -> [{pts, cum, len, cls}]
function chain(list) {
  const key = (p, i) => `${Math.round(p[i])},${Math.round(p[i + 1])}`;
  const ends = new Map(), used = new Set(), out = [];
  for (const s of list) for (const i of [0, s.pts.length - 2]) { const k = key(s.pts, i); let a = ends.get(k); if (!a) ends.set(k, a = []); a.push(s); }
  const reversed = p => { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); return r; };
  for (const first of list) {
    if (used.has(first)) continue; used.add(first);
    let pts = first.pts.slice(), cls = first.cls;
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const k = key(pts, pts.length - 2), next = ends.get(k)?.find(s => !used.has(s));
        if (!next) break;
        used.add(next); cls = Math.min(cls, next.cls);
        const p = key(next.pts, 0) === k ? next.pts : reversed(next.pts);
        for (let i = 2; i < p.length; i++) pts.push(p[i]);
      }
      pts = reversed(pts);
    }
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]); }
    out.push({ pts, cum, len: cum[cum.length - 1], cls, x0, x1, z0, z1 });
  }
  return out;
}

// reserve a screen rectangle; false if it collides with an earlier label
function claim(boxes, x, y, hw, hh) {
  for (let i = 0; i < boxes.length; i += 4) if (Math.abs(x - boxes[i]) < hw + boxes[i + 2] && Math.abs(y - boxes[i + 1]) < hh + boxes[i + 3]) return false;
  boxes.push(x, y, hw, hh); return true;
}

function at(line, d, out) {
  const { pts, cum } = line; let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const t = clamp((d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), 0, 1), a = (i - 1) * 2;
  out.x = pts[a] + (pts[a + 2] - pts[a]) * t; out.y = pts[a + 1] + (pts[a + 3] - pts[a + 1]) * t;
  return out;
}

const P0 = { x: 0, y: 0 }, P1 = { x: 0, y: 0 }, placedNames = [];
// draw text along a polyline, letter by letter, repeated about every `every` px, never upside down
function pathLabels(g, line, text, color, boxes, W, H, k, s, ox, oz, every) {
  if (ox + line.x1 * s < 0 || ox + line.x0 * s > W || oz + line.z1 * s < 0 || oz + line.z0 * s > H) return;
  const widths = []; let tw = 0;
  for (const ch of text) { const w = g.measureText(ch).width; widths.push(w); tw += w; }
  const len = line.len * s; if (len < tw + 8 * k) return;
  const count = Math.max(1, Math.floor(len / (every * k + tw))), h = 9 * k;
  for (let n = 0; n < count; n++) {
    const start = (len * (n + 0.5) / count - tw / 2) / s, end = start + tw / s;
    at(line, (start + end) / 2, P0);
    const mx = ox + P0.x * s, my = oz + P0.y * s;
    if (mx < 0 || my < 0 || mx > W || my > H) continue;
    if (placedNames.some(q => q.text === text && Math.hypot(q.x - mx, q.y - my) < 340 * k)) continue;
    at(line, start, P0); at(line, end, P1);
    const flip = P1.x < P0.x;
    const glyphs = []; let run = 0, prev = null, ok = true;
    for (let i = 0; i < widths.length; i++) {
      const d = run + widths[i] / 2; run += widths[i];
      const a = flip ? end - d / s : start + d / s, half = Math.max(widths[i] / 2, 4 * k) / s * (flip ? -1 : 1);
      at(line, a - half, P0); at(line, a + half, P1);
      const ang = Math.atan2(P1.y - P0.y, P1.x - P0.x);
      if (prev !== null && Math.abs(Math.atan2(Math.sin(ang - prev), Math.cos(ang - prev))) > 0.4) { ok = false; break; }
      prev = ang;
      at(line, a, P0); glyphs.push(ox + P0.x * s, oz + P0.y * s, ang);
    }
    if (!ok) continue;
    // collision test with a chain of small boxes, committed only if all are free
    const mark = boxes.length;
    let free = true;
    for (let i = 0; i < glyphs.length && free; i += 3) {
      for (let j = 0; j < mark; j += 4) if (Math.abs(glyphs[i] - boxes[j]) < h * 0.6 + boxes[j + 2] && Math.abs(glyphs[i + 1] - boxes[j + 1]) < h * 0.6 + boxes[j + 3]) { free = false; break; }
    }
    if (!free) continue;
    for (let i = 0; i < glyphs.length; i += 3) boxes.push(glyphs[i], glyphs[i + 1], h * 0.6, h * 0.6);
    placedNames.push({ text, x: mx, y: my });
    g.strokeStyle = C.halo; g.lineWidth = 3.6 * k; g.fillStyle = color;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0, j = 0; i < glyphs.length; i += 3, j++) {
        const c = Math.cos(glyphs[i + 2]), sn = Math.sin(glyphs[i + 2]);
        g.setTransform(c, sn, -sn, c, glyphs[i], glyphs[i + 1]);
        if (pass) g.fillText(text[j], 0, 0); else g.strokeText(text[j], 0, 0);
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}

// player arrow centred on (x,y), pointing up when angle = 0
function drawArrow(g, x, y, size, angle) {
  g.save(); g.translate(x, y); g.rotate(angle);
  g.beginPath(); g.moveTo(0, -size * 0.6); g.lineTo(size * 0.45, size * 0.46); g.lineTo(0, size * 0.22); g.lineTo(-size * 0.45, size * 0.46); g.closePath();
  g.lineJoin = 'round'; g.lineWidth = size * 0.18; g.strokeStyle = '#0a1012'; g.stroke();
  g.fillStyle = '#fdfaf0'; g.fill();
  g.restore();
}

const BADGES = { taxi: ['#f2c230', 'T'], courier: ['#e08a3c', 'C'], recovery: ['#d9633c', 'R'], shop: ['#4caf7d', '€'], food: ['#ff8f4a', 'F'], hotrun: ['#ff5a4d', 'H'], list: ['#c9a4ff', 'L'], property: ['#7fd18b', 'P'], dig: ['#d8b26a', 'D'], garage: ['#8fa6b5'], safehouse: ['#5fb36a'] };

// draws a blip centred on (x,y); the waypoint pin's tip sits at (x,y)
function drawIcon(g, type, x, y, size, color, label) {
  const r = size / 2, edge = Math.max(1.5, size * 0.11);
  g.save(); g.translate(x, y); g.setLineDash(NO_DASH);
  g.lineJoin = 'round'; g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const paint = fill => { g.lineWidth = edge * 2; g.strokeStyle = '#0a1012'; g.stroke(); g.fillStyle = fill; g.fill(); };
  const disc = (fill, rad = r) => { g.beginPath(); g.arc(0, 0, rad, 0, TAU); paint(fill); };
  const letter = (t, fill) => { g.fillStyle = fill; g.font = `800 ${Math.round(size * 0.82)}px ${COND}`; g.fillText(t, 0, size * 0.05); };
  const poly = (...p) => { g.beginPath(); g.moveTo(p[0] * r, p[1] * r); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * r, p[i + 1] * r); g.closePath(); };
  switch (type) {
    case 'mission': disc(color || C.gold); if (label) letter(String(label).slice(0, 1).toUpperCase(), '#16120a'); break;
    case 'objective': poly(0, -1.1, 0.95, 0, 0, 1.1, -0.95, 0); paint(color || '#ffe23a'); break;
    case 'waypoint':
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-r * 0.25, -r * 0.6, -r * 0.78, -r * 0.8, -r * 0.78, -r * 1.35);
      g.arc(0, -r * 1.35, r * 0.78, Math.PI, TAU); g.bezierCurveTo(r * 0.78, -r * 0.8, r * 0.25, -r * 0.6, 0, 0); g.closePath();
      paint(color || '#e546d8');
      g.beginPath(); g.arc(0, -r * 1.35, r * 0.28, 0, TAU); g.fillStyle = '#fff'; g.fill(); break;
    case 'police': disc(color || '#3d7bff', r * 0.72); g.lineWidth = edge * 0.7; g.strokeStyle = '#fff'; g.stroke(); break;
    case 'taxi': case 'courier': case 'recovery': case 'shop': case 'food': case 'hotrun': case 'list': case 'property': case 'dig':
      disc(color || BADGES[type][0]); letter(BADGES[type][1], '#12100a'); break;
    case 'garage': // open-ended spanner on a badge
      disc(color || BADGES.garage[0]); g.rotate(Math.PI / 4);
      g.strokeStyle = '#10171a'; g.lineWidth = r * 0.3; g.beginPath(); g.moveTo(0, -r * 0.1); g.lineTo(0, r * 0.62); g.stroke();
      g.lineCap = 'butt'; g.lineWidth = r * 0.24; g.beginPath(); g.arc(0, -r * 0.35, r * 0.3, -Math.PI / 2 + 0.75, Math.PI * 1.5 - 0.75); g.stroke(); break;
    case 'safehouse':
      disc(color || BADGES.safehouse[0]); poly(0, -0.68, 0.68, -0.08, 0.46, -0.08, 0.46, 0.56, -0.46, 0.56, -0.46, -0.08, -0.68, -0.08); g.fillStyle = '#10171a'; g.fill(); break;
    case 'race': { // chequered flag
      g.strokeStyle = '#0a1012'; g.lineWidth = edge * 2.6; g.beginPath(); g.moveTo(-r * 0.7, -r * 0.85); g.lineTo(-r * 0.7, r); g.stroke();
      g.strokeStyle = color || '#f3efe4'; g.lineWidth = edge; g.stroke();
      const x0 = -r * 0.62, y0 = -r * 0.85, cw = r * 0.4, ch = r * 0.36;
      g.lineWidth = edge * 1.6; g.strokeStyle = '#0a1012'; g.strokeRect(x0, y0, cw * 4, ch * 3);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { g.fillStyle = (i + j) & 1 ? '#14191b' : (color || '#f3efe4'); g.fillRect(x0 + i * cw, y0 + j * ch, cw, ch); }
      break;
    }
    case 'collectible': disc(color || '#5fe07a', r * 0.42); break;
    case 'vehicle': g.beginPath(); g.rect(-r * 0.42, -r * 0.68, r * 0.84, r * 1.36); paint(color || '#f4f6f6'); g.fillStyle = '#39464d'; g.fillRect(-r * 0.3, -r * 0.34, r * 0.6, r * 0.28); break;
    case 'enemy': disc(color || '#e5484d', r * 0.55); break;
    case 'friend': disc(color || '#45d4e8', r * 0.55); break;
    default: disc(color || '#fff', r * 0.5);
  }
  g.restore();
}
