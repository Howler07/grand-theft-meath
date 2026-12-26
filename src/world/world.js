// World: region data, tile streaming (render + physics), spatial queries.
import { fetchRetry } from '../core/retryload.js';
import { housePlot, setPlotBlockers } from './plots.js';
import * as THREE from 'three';
import { RoadGraph, F, NF } from './roadgraph.js';
import { TileBuilder } from './tilebuilder.js';
import { createFacadeAtlas } from './buildings.js';
import { createWorldMaterials } from './materials.js';
import { NameGen } from './names.js';
import { pointInRing, SpatialHash } from '../core/util.js';
import { RAPIER, GROUPS } from '../physics/physics.js';

const col = new THREE.Color();
const SIG = { r: [[1, 0.08, 0.05], [0.06, 0.05, 0.02], [0.02, 0.06, 0.03]], a: [[0.07, 0.01, 0.01], [1, 0.6, 0.05], [0.02, 0.06, 0.03]], g: [[0.07, 0.01, 0.01], [0.06, 0.05, 0.02], [0.1, 1, 0.35]] };

export class World {
  constructor(game) { this.game = game; this.scene = game.scene; this.physics = game.physics; this.tiles = []; this.built = new Set(); this.physTiles = new Set(); this.signalTimer = 0; }

  // Trees switch between the detailed model and the far cards one by one, so only those within R metres cost full detail,
  // and only far trees inside the sun's shadow box (RS metres) are drawn into the shadow map.
  updateTrees(L, px, pz, R) {
    if (L.R === R && Math.hypot(px - L.px, pz - L.pz) < 5) return; L.px = px; L.pz = pz; L.R = R; const R2 = R * R, RS2 = 85 * 85;
    for (const e of L.entries) { const hm = e.trunk.instanceMatrix.array, lm = e.lod.instanceMatrix.array, hc = e.canopy.instanceColor.array, lc = e.lod.instanceColor.array; let a = 0, b = 0;
      for (let pass = 0; pass < 2; pass++) { for (let i = 0; i < e.n; i++) { const dx = e.X[i] - px, dz = e.Z[i] - pz, d2 = dx * dx + dz * dz; if ((d2 < RS2 || d2 < R2) === !!pass) continue; const M = e.M.subarray(i * 16, i * 16 + 16), C = e.C.subarray(i * 3, i * 3 + 3);
          if (d2 < R2) { hm.set(M, a * 16); hc.set(C, a * 3); a++; } else { lm.set(M, b * 16); lc.set(C, b * 3); b++; } } if (!pass) e.shadowed = b; }
      e.near = a; e.far = b; e.trunk.count = e.canopy.count = e.proxy.count = a; e.lod.count = b; e.trunk.instanceMatrix.needsUpdate = e.lod.instanceMatrix.needsUpdate = e.canopy.instanceColor.needsUpdate = e.lod.instanceColor.needsUpdate = true;
      e.trunk.visible = e.canopy.visible = e.proxy.visible = a > 0; e.lod.visible = b > 0; }
  }
  facadePhotoMaterial(i) {
    const c = this._fpm || (this._fpm = []);
    if (!c[i]) { const tex = new THREE.TextureLoader().load(this.data.facades.atlases[i].file); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; c[i] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0 }); c[i].name = 'facade-photo'; }
    return c[i];
  }
  async load(region, textures, props, env, onProgress) {
    onProgress(0.05, 'Fetching map of ' + region.name + '…');
    const res = await fetchRetry(region.url); if (!res.ok) throw new Error('Could not load ' + region.url);
    const data = this.data = await res.json(); onProgress(0.3, 'Surveying the roads…');
    // optional: real street photos mapped onto building fronts
    try { const fr = await fetchRetry(region.url.replace(/[^/]+$/, 'facades.json')); if (fr.ok) data.facades = await fr.json(); } catch (e) { /* none yet */ }
    // measured buildings (tools: data/buildings/*.json -> data/buildings.json) and eaves heights from the photos' 3D points
    for (const [k, f] of [['bdesc', 'buildings.json'], ['heights', 'heights.json']]) { try { const fr = await fetchRetry(region.url.replace(/[^/]+$/, f)); if (fr.ok) data[k] = await fr.json(); } catch (e) { /* none yet */ } }
    if (data.bdesc && data.bdesc.b) { data.extras = data.bdesc.x || []; data.bdesc = data.bdesc.b; }
    // building ids are not unique across the map: a description only applies to the building standing where it says (b.nd marks the others)
    if (data.bdesc) for (const td of data.tiles) { const ox = data.min[0] + td.x * data.tile, oz = data.min[1] + td.z * data.tile; for (const b of td.b || []) { const d = data.bdesc[b.id]; if (d && d.at && Math.hypot(ox + b.p[0] / 10 - d.at[0], oz + b.p[1] / 10 - d.at[1]) > 60) b.nd = 1; } }
    // street furniture and planting placed by hand from the photos: trees and props join the tile lists, 'clear' removes the generated ones first
    if (data.extras) { const T = data.tile, at = (x, z) => data.tiles.find(t => t.x === Math.floor((x - data.min[0]) / T) && t.z === Math.floor((z - data.min[1]) / T));
      for (const e of data.extras) if (e.k === 'clear') for (const td of data.tiles) { const ox = data.min[0] + td.x * T, oz = data.min[1] + td.z * T; if (ox > e.x1 || ox + T < e.x0 || oz > e.z1 || oz + T < e.z0) continue; const inb = (x, z) => x >= e.x0 && x <= e.x1 && z >= e.z0 && z <= e.z1;
        if (td.pr && e.props) td.pr = td.pr.filter(p => !(e.props.includes(p[0]) && inb(p[1], p[2]))); if (td.tr && e.trees) { const o = []; for (let i = 0; i < td.tr.length; i += 4) if (!inb(td.tr[i], td.tr[i + 1])) o.push(td.tr[i], td.tr[i + 1], td.tr[i + 2], td.tr[i + 3]); td.tr = o; } }
      // nothing generated stands in a described wall: drop the props within 0.9 m and the parking bays within 1.7 m of its line
      { const near = (x, z, e, r) => { const q = e.pts; for (let i = 1; i < q.length; i++) { const ax = q[i - 1][0], az = q[i - 1][1], dx = q[i][0] - ax, dz = q[i][1] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < r) return true; } return false; };
        for (const e of data.extras) { if (e.k !== 'wall' || !e.pts || (e.h || 1) < 0.8) continue; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of e.pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
          for (const td of data.tiles) { const ox = data.min[0] + td.x * T, oz = data.min[1] + td.z * T; if (ox > x1 + 2 || ox + T < x0 - 2 || oz > z1 + 2 || oz + T < z0 - 2) continue;
            if (td.pr) td.pr = td.pr.filter(p => typeof p[1] !== 'number' || !near(p[1], p[2], e, 0.9));
            if (td.ps) { const o = []; for (let i = 0; i < td.ps.length; i += 3) if (!near(td.ps[i], td.ps[i + 1], e, 1.7)) o.push(td.ps[i], td.ps[i + 1], td.ps[i + 2]); td.ps = o; } } } }
      // 'clear' with walls: true also removes the stretches of mapped boundary wall inside the box (a wall is stored whole in the tile it starts in, so every tile is checked)
      for (const e of data.extras) if (e.k === 'clear' && e.walls) for (const td of data.tiles) { if (!td.bar) continue; const o = [];
        for (const br of td.bar) { const p = br.p; let run = [];
          for (let i = 0; i + 3 < p.length; i += 2) { const mx = (p[i] + p[i + 2]) / 2, mz = (p[i + 1] + p[i + 3]) / 2, cut = mx >= e.x0 && mx <= e.x1 && mz >= e.z0 && mz <= e.z1;
            if (cut) { if (run.length >= 4) o.push({ ...br, p: run }); run = []; } else { if (!run.length) run.push(p[i], p[i + 1]); run.push(p[i + 2], p[i + 3]); } }
          if (run.length >= 4) o.push({ ...br, p: run }); }
        td.bar = o; }
      for (const e of data.extras) { if (e.k === 'tree') { const td = at(e.x, e.z); if (td) (td.tr ||= []).push(e.x, e.z, e.s || 1, e.kind || 0); } else if (e.k === 'prop') { const td = at(e.x, e.z); if (td) (td.pr ||= []).push([e.kind, e.x, e.z, e.ang || 0, e.v ?? 0]); } }
    }
    this.region = region; this.T = textures; this.props = props; this.TILE = data.tile; this.minX = data.min[0]; this.minZ = data.min[1]; this.nx = data.nx; this.nz = data.nz;
    this.maxX = this.minX + this.nx * this.TILE; this.maxZ = this.minZ + this.nz * this.TILE;
    this.graph = new RoadGraph(data); this.nameGen = new NameGen(data.realNames || []);
    this.materials = createWorldMaterials(textures, env); this.facade = createFacadeAtlas(textures, this.game.renderer);
    this.poolGeo = new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2); this.lensGeo = new THREE.CircleGeometry(1, 14);
    // tile runtime records
    for (const td of data.tiles) this.tiles[td.x + td.z * this.nx] = { ix: td.x, iz: td.z, ox: this.minX + td.x * this.TILE, oz: this.minZ + td.z * this.TILE, cx: this.minX + (td.x + 0.5) * this.TILE, cz: this.minZ + (td.z + 0.5) * this.TILE, data: td, group: null, body: null, edges: [], nodes: [], crossings: [], bridges: [], lamps: [], signalHeads: [] };
    const G = this.graph;
    // node trims + right-of-way
    for (const n of G.nodes) {
      let mw = 0; for (const { e } of n.edges) if (e.cls <= 8) mw = Math.max(mw, e.width); n.trim = n.edges.length >= 3 ? mw / 2 + 1.6 : (n.signal ? 2 : 0); n.yieldEdges = null;
      if (n.edges.length >= 3) {
        const Y = new Set(); const inc = n.edges.map(({ e, out }) => { const k = out ? 1 : e.n - 2; return { e, ang: Math.atan2(e.pz[k] - n.z, e.px[k] - n.x) }; });
        if (n.flags & NF.MINI) inc.forEach(i => Y.add(i.e.id));
        else if (inc.some(i => i.e.flags & F.ROUNDABOUT)) inc.forEach(i => { if (!(i.e.flags & F.ROUNDABOUT)) Y.add(i.e.id); });
        else { let best = -1e9, bi = 0, bj = 1; for (let i = 0; i < inc.length; i++) for (let j = i + 1; j < inc.length; j++) { const a = inc[i], b = inc[j]; const straight = -Math.cos(a.ang - b.ang); const sc = straight * 2 + (a.e.name && a.e.name === b.e.name ? 0.8 : 0) - (a.e.cls + b.e.cls) * 0.6; if (sc > best) { best = sc; bi = i; bj = j; } } inc.forEach((i, k) => { if (k !== bi && k !== bj) Y.add(i.e.id); }); }
        for (const { e, out } of n.edges) if ((out ? e.ca : e.cb)) Y.add(e.id);
        n.yieldEdges = Y;
      }
      const t = this.tileAt(n.x, n.z); if (t) t.nodes.push(n);
    }
    for (const e of G.edges) { G.pointAt(e, e.len / 2, tmp); const t = this.tileAt(tmp.x, tmp.z); if (t) t.edges.push(e); }
    for (const c of data.crossings) { const t = this.tileAt(c[0], c[1]); if (t) t.crossings.push(c); }
    for (const b of data.bridges) { const t = this.tileAt(b.p[0], b.p[1]); if (t) t.bridges.push(b); }
    // points of interest (shopfronts) and parking bays
    setPlotBlockers(data.extras);
    this.pois = []; this.parking = []; this.poiHash = new SpatialHash(100);
    for (const t of this.tiles) { if (!t) continue; const td = t.data;
      for (const b of td.b || []) if (b.s && b.f >= 0) { const n = b.p.length / 2, i = b.f, j = (i + 1) % n; const x = t.ox + (b.p[i * 2] + b.p[j * 2]) / 20, z = t.oz + (b.p[i * 2 + 1] + b.p[j * 2 + 1]) / 20; const poi = { x, z, cat: b.s, id: b.id, name: b.pn && b.pn[0] }; this.pois.push(poi); this.poiHash.insert(x, z, poi); }
      for (const b of td.b || []) { if (!b.nd && data.bdesc && data.bdesc[b.id] && data.bdesc[b.id].blocks) continue; const pl = housePlot(b, t.ox, t.oz, this.graph); if (pl && pl.car) this.parking.push({ x: pl.car.x, z: pl.car.z, ang: pl.car.heading, tile: t, car: null, drive: true });
        if (pl && pl.shrub) (td.tr ||= []).push(Math.round(pl.shrub.x * 10) / 10, Math.round(pl.shrub.z * 10) / 10, Math.round(pl.shrub.s * 100) / 100, 2); }   // driveways, and a shrub or small tree in about half the front lawns
      if (td.ps) for (let i = 0; i < td.ps.length; i += 3) this.parking.push({ x: td.ps[i], z: td.ps[i + 1], ang: Math.PI / 2 - td.ps[i + 2], tile: t, car: null }); /* stored as long-axis angle; converted to heading */ }
    for (const e of data.extras || []) if (e.k === 'park') { const t = this.tiles.find(q => q && e.x >= q.ox && e.x < q.ox + data.tile && e.z >= q.oz && e.z < q.oz + data.tile); if (t) this.parking.push({ x: e.x, z: e.z, ang: e.h, tile: t, car: null, drive: true }); }   // described driveways
    this.labels = data.labels; this.builder = new TileBuilder(this);
    // dark underlay below everything so hairline seams never show the sky
    const ul = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), this.materials.underlay); ul.position.y = -1.6; this.scene.add(ul);
    onProgress(0.4, 'Laying tarmac…');
  }

  tileAt(x, z) { const ix = Math.floor((x - this.minX) / this.TILE), iz = Math.floor((z - this.minZ) / this.TILE); if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return null; return this.tiles[ix + iz * this.nx] || null; }
  inBounds(x, z, margin = 0) { return x > this.minX + margin && x < this.maxX - margin && z > this.minZ + margin && z < this.maxZ - margin; }

  // Is this point open water (river/canal) and not on a bridge or road?
  isWater(x, z) {
    const t = this.tileAt(x, z); if (!t || !t.data.wr) return false; const lx = (x - t.ox) * 10, lz = (z - t.oz) * 10; let inside = false;
    for (const r of t.data.wr) if (pointInRing(lx, lz, r)) { inside = true; break; }
    return inside && !this.graph.onRoad(x, z, 2.6);
  }

  // Synchronously build every tile within radius (used on the loading screen). Returns a promise so the UI can repaint.
  async prebuild(x, z, radius, onProgress) {
    const list = this.tilesNear(x, z, radius).filter(t => !t.group); let n = 0;
    for (const t of list) { this.buildTile(t); n++; if (n % 2 === 0) { onProgress(n / list.length); await new Promise(r => setTimeout(r, 0)); } }
    for (const t of this.tilesNear(x, z, 330)) this.ensurePhysics(t);
  }
  tilesNear(x, z, radius) { const out = []; const r = radius + this.TILE * 0.71; for (const t of this.tiles) { if (!t) continue; const d = Math.hypot(t.cx - x, t.cz - z); if (d < r) { t._d = d; out.push(t); } } return out.sort((a, b) => a._d - b._d); }

  buildTile(t) { if (this._job && this._job.t === t) this._job = null; const g = this.builder.build(t); this.scene.add(g); this.built.add(t); this.applySignals(t, true); }
  // Streaming: one tile is built a section at a time, a few milliseconds a frame, so a new tile does not cost a visible hitch.
  // A tile that is already close is finished at once.
  stepBuild(budget) {
    const j = this._job, t0 = performance.now(); let r;
    try { do r = j.it.next(); while (!r.done && performance.now() - t0 < budget); } catch (err) { console.warn('tile build failed', j.t.ix, j.t.iz, err); this._job = null; j.t.failed = true; return; }
    if (r.done) { this._job = null; const grp = r.value, R = this.game.renderer, cam = this.game.camera;
      // A tile built ahead of the player has its shaders compiled off the main thread before it is shown: a new kind of material
      // otherwise stops the game for a tenth of a second the first time it is drawn.
      if (budget < 1e8 && R && R.compileAsync && cam) { const t = j.t; t.hold = true; grp.visible = false; const show = () => { if (!t.hold) return; t.hold = false; if (t.group === grp) this.stagger(grp); }; try { R.compileAsync(grp, cam, this.scene).then(show, show); } catch (err) { show(); } setTimeout(show, 4000); }
      else if (budget < 1e8) this.stagger(grp);
      this.scene.add(grp); this.built.add(j.t); this.applySignals(j.t, true); this.buildCooldown = 0.05; }
  }
  // A finished tile's big meshes reach the graphics card the first time they are drawn. Drawn all in one frame that is a visible
  // hitch, so a tile built ahead of the player shows its heavy meshes a few at a time over the next frames.
  stagger(group, min = 600) { const list = this._reveal || (this._reveal = []); group.traverse(o => { if ((o.isMesh || o.isLineSegments) && !o.isInstancedMesh && o.visible && o.geometry && o.geometry.attributes.position && o.geometry.attributes.position.count > min) { o.visible = false; list.push(o); } }); }
  revealSome() { const list = this._reveal; if (!list || !list.length) return; let n = 0, k = 0; while (list.length && n < (this.revealCap || 14000) && k < 5) { const o = list.shift(); o.visible = true; k++; n += o.geometry.attributes.position ? o.geometry.attributes.position.count : 0; } }
  disposeTile(t) {
    if (!t.group) return; this.scene.remove(t.group);
    t.group.traverse(o => { if (o.geometry && o.geometry !== this.poolGeo && o.geometry !== this.lensGeo && !o.isInstancedMesh) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    for (const tex of t.ownTextures || []) tex.dispose(); for (const m of t.ownMaterials || []) m.dispose();
    t.group = null; t.near = null; t.close = null; t.nearSeen = false; t.treeLod = null; t.lensMesh = null; t.ownTextures = t.ownMaterials = null; this.built.delete(t); this.removePhysics(t); t.col = null;
  }

  // Static collision for a tile: rectangular buildings as boxes, everything else in one triangle mesh; footpaths as a drivable mesh.
  ensurePhysics(t) {
    if (t.body || !t.col) return; const W = this.physics.world, c = t.col; const body = W.createRigidBody(RAPIER.RigidBodyDesc.fixed()); t.body = body;
    for (const b of c.boxes) { const d = RAPIER.ColliderDesc.cuboid(b[2], b[5] / 2, b[3]).setTranslation(b[0], b[5] / 2, b[1]).setRotation({ x: 0, y: Math.sin(-b[4] / 2), z: 0, w: Math.cos(-b[4] / 2) }).setCollisionGroups(GROUPS.static).setFriction(0.4); W.createCollider(d, body); }
    for (const cy of c.cyl) W.createCollider(RAPIER.ColliderDesc.cylinder(cy[3] / 2, cy[2]).setTranslation(cy[0], cy[3] / 2, cy[1]).setCollisionGroups(GROUPS.static), body);
    const V = [], I = [];
    const quad = (x0, z0, x1, z1, y0, y1) => { const i = V.length / 3; V.push(x0, y0, z0, x0, y1, z0, x1, y1, z1, x1, y0, z1); I.push(i, i + 1, i + 2, i, i + 2, i + 3); };
    for (let i = 0; i < c.segs.length; i += 5) quad(c.segs[i], c.segs[i + 1], c.segs[i + 2], c.segs[i + 3], -0.5, c.segs[i + 4]);
    for (let i = 0; i < c.thin.length; i += 6) { const x0 = c.thin[i], z0 = c.thin[i + 1], x1 = c.thin[i + 2], z1 = c.thin[i + 3], h = c.thin[i + 4], th = c.thin[i + 5] / 2; const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1; const nx = dz / L * th, nz = -dx / L * th; quad(x0 + nx, z0 + nz, x1 + nx, z1 + nz, -0.5, h); quad(x1 - nx, z1 - nz, x0 - nx, z0 - nz, -0.5, h); quad(x0 - nx, z0 - nz, x0 + nx, z0 + nz, -0.5, h); quad(x1 + nx, z1 + nz, x1 - nx, z1 - nz, -0.5, h); }
    const loose = this.game.destruct?.claim(t, body);   // breakable street furniture gets its own colliders (game/destruct.js)
    for (let i = 0; i < c.poles.length; i += 4) { if (loose && loose[i >> 2]) continue; const x = c.poles[i], z = c.poles[i + 1], r = c.poles[i + 2], h = c.poles[i + 3]; quad(x - r, z - r, x + r, z - r, -0.5, h); quad(x + r, z - r, x + r, z + r, -0.5, h); quad(x + r, z + r, x - r, z + r, -0.5, h); quad(x - r, z + r, x - r, z - r, -0.5, h); }
    if (I.length) W.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(V), new Uint32Array(I)).setCollisionGroups(GROUPS.static).setFriction(0.4), body);
    if (c.walkI.length) W.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(c.walkV), new Uint32Array(c.walkI)).setCollisionGroups(GROUPS.ground).setFriction(0.9), body);
    this.physTiles.add(t);
  }
  removePhysics(t) { if (!t.body) return; this.physics.world.removeRigidBody(t.body); t.body = null; this.physTiles.delete(t); }

  applySignals(t, force) {
    if (!t.lensMesh) return; const G = this.graph; let changed = false;
    for (const h of t.signalHeads) { const st = G.signalState(h.node, h.e); if (!force && h.state === st) continue; h.state = st; const c = SIG[st]; for (let k = 0; k < 3; k++) t.lensMesh.setColorAt(h.index * 3 + k, col.setRGB(c[k][0] * 2.2, c[k][1] * 2.2, c[k][2] * 2.2)); changed = true; }
    if (changed) t.lensMesh.instanceColor.needsUpdate = true;
  }

  // Per-frame streaming. Builds at most one tile per call to avoid hitches.
  update(px, pz, dt, q) {
    const rd = this.game.settings.renderDistance; const half = this.TILE * 0.71; let best = null, bd = 1e9;
    const ix0 = Math.max(0, Math.floor((px - rd - this.TILE - this.minX) / this.TILE)), ix1 = Math.min(this.nx - 1, Math.floor((px + rd + this.TILE - this.minX) / this.TILE));
    const iz0 = Math.max(0, Math.floor((pz - rd - this.TILE - this.minZ) / this.TILE)), iz1 = Math.min(this.nz - 1, Math.floor((pz + rd + this.TILE - this.minZ) / this.TILE));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) { const t = this.tiles[ix + iz * this.nx]; if (!t || t.group || t.failed) continue; const d = Math.hypot(t.cx - px, t.cz - pz); if (d < rd + half && d < bd) { bd = d; best = t; } }
    this.buildCooldown = (this.buildCooldown || 0) - dt;
    // how long a frame may spend building: a tile the player is standing in or beside must exist now; one coming up fast gets a bigger
    // slice; anything further off is built a little at a time
    // slice; anything further off is built a little at a time, in what the rest of the frame leaves of a 60th of a second
    const spare = 14.5 - (this.game.busyMs ?? 8); const slice = d => d < 190 ? 1e9 : d < 330 ? Math.min(9, Math.max(3, spare)) : Math.min(3.5, Math.max(1.2, spare));
    this.revealSome();
    if (this._job) { const jt = this._job.t; this.stepBuild(slice(Math.hypot(jt.cx - px, jt.cz - pz))); }
    else if (best && (this.buildCooldown <= 0 || bd < 330)) { this._job = { t: best, it: this.builder.buildSteps(best) }; this.stepBuild(slice(bd)); }
    this.signalTimer -= dt; const doSig = this.signalTimer <= 0; if (doSig) this.signalTimer = 0.25;
    for (const t of this.built) {
      const d = Math.hypot(t.cx - px, t.cz - pz);
      if (d > rd + half + 260) { this.disposeTile(t); continue; }
      if (t.hold && d < 200) t.hold = false;
      t.group.visible = !t.hold && d < rd + half + 40;
      // The close-up layer (fine facade detail, signs, leaf cards) is never drawn while its tile is far off, so none of it has reached the graphics
      // card when the tile comes into range: shown all at once that was megabytes in one frame. Its first showing is spread over a few frames.
      if (t.near) { const want = d < q.propDist + half; if (want && !t.nearSeen && !t.hold) { t.nearSeen = true; if (d > 200) this.stagger(t.near, 600); } t.near.visible = want; }
      if (t.close) t.close.visible = !t.hold && d < Math.min(q.propDist, 95) + half;   // garden furniture: behind the houses, and small
      if (t.treeLod) this.updateTrees(t.treeLod, px, pz, q.treeLodDist * 0.6);
      if (d < 330) { if (!t.body) { if (!this._physThisFrame) { this.ensurePhysics(t); this._physThisFrame = true; } } } else if (d > 470 && t.body) this.removePhysics(t);
      if (doSig && d < 420) this.applySignals(t, false);
    }
    this._physThisFrame = false;
  }
  // Nearest street-lamp positions (for the real light pool), nearest first.
  lampsNear(x, z, radius, out) { out.length = 0; for (const t of this.built) { if (Math.hypot(t.cx - x, t.cz - z) > radius + this.TILE) continue; const L = t.lamps; for (let i = 0; i < L.length; i += 3) { const d = (L[i] - x) * (L[i] - x) + (L[i + 2] - z) * (L[i + 2] - z); if (d < radius * radius) out.push({ x: L[i], y: L[i + 1], z: L[i + 2], d }); } } out.sort((a, b) => a.d - b.d); return out; }
}
const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
