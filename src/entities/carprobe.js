// Real reflections on the car you are in (or standing beside): a small cube map of the street is taken from the car's
// own position, one face every few frames, and the car's paint and glass reflect that instead of the general sky map.
// Only one car has it at a time, and only on the presets that set `carReflections`, because each face is another draw
// of the scene (about 1.7 ms on the machine this was written on; one face every fourth frame keeps the average near half a millisecond).
import * as THREE from 'three';

const SIDES = [0, 1, 4, 5], SIZE = 128, EVERY = 4, REACH = 26, NEAR = 70, LEAVE = /^(propMaterial|signMaterial|barkMaterial)$/;   // +x, -x, +z, -z; up and down are refreshed once a round

export class CarProbe {
  constructor(game) { this.game = game; this.rt = null; this.cam = null; this.car = null; this.paint = null; this.glass = null; this.paint0 = null; this.glass0 = null; this.queue = []; this.round = 0; this.wait = 0; this.ready = false; this.pos = new THREE.Vector3(); }
  on() { return !!this.game.quality.carReflections && !this.game.device?.phone; }
  // which car gets it: the one being driven, otherwise the last one driven or your own if you are standing near it
  pick() {
    const g = this.game, p = g.player; if (!p) return null; if (p.state === 'driving' && p.vehicle && !p.vehicle.disposed) return p.vehicle;
    const c = g.camera.position; let best = null, bd = REACH * REACH; for (const v of [p.lastVehicle, g.garage?.car, ...(g.garage?.reg || [])]) { if (!v || v.disposed || !v.vis) continue; const d = (v.x - c.x) ** 2 + (v.z - c.z) ** 2; if (d < bd) { bd = d; best = v; } }
    return best;
  }
  build() {
    this.rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: false }); this.cam = new THREE.CubeCamera(0.45, 240, this.rt);
    this.cam.coordinateSystem = this.game.renderer.coordinateSystem; this.cam.updateCoordinateSystem();
  }
  clone(m) { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; if (Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) { const k = m.customProgramCacheKey(); c.customProgramCacheKey = () => k + '|probe'; } c.envMap = this.rt.texture; c.envMapIntensity = 1; return c; }
  attach() {
    const vis = this.car.vis; if (vis.paint.material !== this.paint) { this.paint?.dispose(); this.paint0 = vis.paint.material; this.paint = this.clone(this.paint0); vis.paint.material = this.paint; }
    if (vis.glass && vis.glass.material !== this.glass) { this.glass?.dispose(); this.glass0 = vis.glass.material; this.glass = this.clone(this.glass0); this.glass.envMapIntensity = 1.15; vis.glass.material = this.glass; }
  }
  detach() {
    const vis = this.car?.vis; if (vis) { if (vis.paint.material === this.paint) vis.paint.material = this.paint0; if (vis.glass && vis.glass.material === this.glass) vis.glass.material = this.glass0; }
    this.paint?.dispose(); this.glass?.dispose(); this.paint = this.glass = this.paint0 = this.glass0 = null; this.car = null; this.ready = false; this.queue.length = 0; this.round = 0; this.wait = 0;
  }
  // What the reflection can do without: tiles more than a street away, garden furniture, signs, trunks, wires and
  // particles, and cars and people beyond the end of the street. Worked out afresh for every face, so that nothing the
  // game hid in the meantime is switched back on.
  skip() {
    const g = this.game, v = this.car, H = this.hide || (this.hide = []), x = v.x, z = v.z, W = g.world, T = (W.TILE || 250) / 2 + NEAR; H.length = 0;
    for (const t of W.tiles.values ? W.tiles.values() : Object.values(W.tiles)) { const G = t.group; if (!G || !G.visible) continue; if (Math.abs(t.cx - x) > T || Math.abs(t.cz - z) > T) { H.push(G); continue; }
      for (const c of G.children) if (c.visible && (c.isPoints || c.isLine || (c.isInstancedMesh && LEAVE.test(c.material?.name || '')))) H.push(c); }
    for (const o of g.scene.children) { if (!o.visible || o === v.vis.group) continue; if (o.isPoints || o.isLine) { H.push(o); continue; } if (!(o.isGroup || o.isMesh) || (o.position.x === 0 && o.position.z === 0)) continue; const dx = o.position.x - x, dz = o.position.z - z; if (dx * dx + dz * dz > 55 * 55) H.push(o); }
    return H;
  }
  face(i) {
    const g = this.game, r = g.renderer, v = this.car, p = g.player, grp = v.vis.group, ch = p.vehicle === v ? p.char?.group : null;
    const rt0 = r.getRenderTarget(), cf = r.getActiveCubeFace(), ml = r.getActiveMipmapLevel(), tm = r.toneMapping, au = r.shadowMap.autoUpdate, ac = r.autoClear, gv = grp.visible, cv = ch?.visible, mw = g.scene.matrixWorldAutoUpdate;
    this.cam.position.set(v.x, (v.pos?.y ?? 0.5) + 0.75, v.z); this.cam.updateMatrixWorld(true);
    const H = this.skip(); for (const o of H) o.visible = false;
    grp.visible = false; if (ch) ch.visible = false; r.toneMapping = THREE.NoToneMapping; r.shadowMap.autoUpdate = false; r.autoClear = true; g.scene.matrixWorldAutoUpdate = false;   /* last frame's matrices will do: working them all out again costs more than the drawing */
    try { r.setRenderTarget(this.rt, i); r.render(g.scene, this.cam.children[i]); }
    finally { for (const o of H) o.visible = true; grp.visible = gv; if (ch) ch.visible = cv; r.toneMapping = tm; r.shadowMap.autoUpdate = au; r.autoClear = ac; g.scene.matrixWorldAutoUpdate = mw; r.setRenderTarget(rt0, cf, ml); }
  }
  update(dt) {
    if (!this.on()) { if (this.car) this.detach(); return; }
    const v = this.pick(); if (v !== this.car) { if (this.car) this.detach(); this.car = v; }
    if (!v) return; if (!this.rt) this.build();
    if (this.ready) this.attach();   // also puts it back after a respray or a repair swapped the paint
    // parked and nothing has moved much: a slow refresh is plenty
    const still = Math.abs(v.speed || 0) < 0.5; this.wait--; if (this.wait > 0) return;
    if (!this.queue.length) {
      if (this.round > 0) { this.rt.texture.needsPMREMUpdate = true; if (!this.ready) { this.ready = true; this.attach(); } if (still && this.ready) { this.wait = 90; } }
      this.queue = this.ready ? [...SIDES, this.round % 2 ? 2 : 3] : [0, 1, 2, 3, 4, 5]; this.round++; if (this.wait > 0) return;
    }
    this.face(this.queue.shift()); this.wait = this.ready ? EVERY : 1;
  }
  dispose() { this.detach(); this.rt?.dispose(); this.rt = null; this.cam = null; }
}
