// Damage you can see on a car: panels crumple where they were hit, glass crazes and then goes, bits of trim fall
// off, a wheel starts to wobble, the engine steams, and a car that is finished burns out and is left charred.
// Non-graphic: nothing here hurts anyone. vehicle.js does not know about this file; it listens to the events the
// vehicle already sends (onVehicleImpact, onVehicleWrecked, onVehicleRemoved) and is updated once a frame.
import * as THREE from 'three';
import { paintMaterial } from './vehiclemodels.js';
import { clamp } from '../core/util.js';

const MAX_DEFORMED = 14, SEE = 95;            // how many cars keep their own crumpled copy of the bodywork, and how near the camera a hit must be to bother
const PARTS = ['paint', 'details', 'glass', 'head', 'tail'];
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
const rnd = (a, b) => a + Math.random() * (b - a);
let charred = null, crazed = null, trimMat = null, bumperGeo = null, panelGeo = null;

export class VehicleDamage {
  constructor(game) {
    this.game = game; this.states = new Map(); this.deformed = 0;
    // Scorch marks: a small pool of flat black stains, one laid where each car blows up, the oldest reused. Made here, hidden, so the
    // loading-screen warm-up has already drawn one before the first blast.
    try {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d'), im = c.createImageData(128, 128), D = im.data; let sd = 5; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const rays = []; for (let i = 0; i < 28; i++) rays.push(0.72 + rr() * 0.28);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const u = (x - 63.5) / 63.5, w = (y - 63.5) / 63.5, r = Math.hypot(u, w), t = (Math.atan2(w, u) / 6.2832 + 0.5) * 28, i0 = Math.floor(t) % 28, f = t - Math.floor(t), edge = rays[i0] * (1 - f) + rays[(i0 + 1) % 28] * f;
        const k = r / edge, al = k >= 1 ? 0 : Math.min(1, (1 - k) * 2.4) * (0.55 + 0.4 * Math.min(1, (1 - k) * 1.6)) * (0.88 + rr() * 0.12); const o = (y * 128 + x) * 4; D[o] = D[o + 1] = D[o + 2] = 6; D[o + 3] = Math.round(al * 255); }
      c.putImageData(im, 0, 0); const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, fog: true }), geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      this.scorches = []; this.scorchN = 0; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.renderOrder = 2; game.scene.add(m); this.scorches.push(m); }
    } catch (e) { this.scorches = null; }
  }
  // the ground under a blast is left black
  scorch(x, y, z) { if (!this.scorches || !(y < 0.4)) return; const m = this.scorches[this.scorchN++ % this.scorches.length], s = rnd(6.5, 8); m.position.set(x, Math.max(0, y) + 0.035, z); m.rotation.y = rnd(0, 6.283); m.scale.set(s, 1, s * rnd(0.85, 1)); m.visible = true; }
  state(v) { let s = this.states.get(v); if (!s) { s = { v, geo: null, base: null, glass: 0, gstate: null, wheel: -1, wob: 0, fire: 0, burnt: false, parts: 0, hp: v.health, steamT: 0, fireT: 0, dentT: 0, glassMat: null, alarm: 0, alarmT: 0, alarmed: 0, lights: false, hang: null, hangEnd: 0 }; this.states.set(v, s); } return s; }
  near(v) { const c = this.game.camera.position; return (v.x - c.x) ** 2 + (v.z - c.z) ** 2 < SEE * SEE; }

  // ---- events ----
  // a collision: dv is the change of speed in one step. The side that was hit is the side the car was pushed from.
  impact(v, dv) {
    if (dv < 2.2 || !this.near(v)) return; const lv = v.body.linvel(); let wx = lv.x - v.pvx, wz = lv.z - v.pvz; const l = Math.hypot(wx, wz); if (!(l >= 0.5)) return; wx /= l; wz /= l;
    const s = Math.sin(v.heading), c = Math.cos(v.heading), dz = wx * s + wz * c, dx = wx * c - wz * s, hw = v.spec.wid / 2, hl = v.spec.len / 2, k = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dz) / hl, 1e-3);
    const str = clamp((dv - 1.8) / 9, 0.06, 1), st = this.state(v); this.alarm(v, st); this.dent(st, -dx * k + rnd(-0.25, 0.25), rnd(0.4, 0.75), -dz * k + rnd(-0.2, 0.2), str, dx, dz);
    if (dv > 5.5) this.breakGlass(st, -dx * k, v.spec.belt + 0.2, -dz * k * 0.6, dv > 10 ? 2 : 1, 1.2 + str);
    const end = -dz * k > 0 ? 1 : -1, lengthwise = Math.abs(dz) > Math.abs(dx);
    if (dv > 6.5 && st.parts < 2) this.shed(st, end, lengthwise); else if (dv > 4.2 && lengthwise && !st.hang && !st.parts) this.hang(st, end);
    if (dv > 7.5 && st.wheel < 0) { let best = 0, bd = 1e9; v.wheels.forEach((w, i) => { const d = (w.lx + dx * k) ** 2 + (w.lz + dz * k) ** 2; if (d < bd) { bd = d; best = i; } }); st.wheel = best; st.wob = clamp(0.05 + str * 0.12, 0.05, 0.16); }
  }
  // a knock at a point in the world: a bullet, a sliotar, a hurley, a lamp post going under the bumper
  poke(v, wx, wy, wz, str) {
    if (!v || v.disposed || !this.near(v) || !Number.isFinite(wx + wy + wz)) return; const g = v.vis.group; _v.set(wx, wy, wz); g.worldToLocal(_v); const st = this.state(v), l = Math.hypot(_v.x, _v.z) || 1; this.alarm(v, st);
    if (_v.y > v.spec.belt - 0.05 && str >= 0.25) { this.breakGlass(st, _v.x, _v.y, _v.z, str > 0.8 || st.glass ? 2 : 1, 0.55 + str * 0.5); if (_v.y > v.spec.belt + 0.1) return; }
    this.dent(st, _v.x, clamp(_v.y, 0.3, v.spec.belt), _v.z, str, -_v.x / l, -_v.z / l);
  }
  // a parked car that is knocked or hit sets its alarm off: lamps flashing and the two-tone wail, for a few seconds
  alarm(v, st) { if (!v.parked || v.playerDriven || v.health <= 0 || st.alarm > 0 || st.alarmed >= 2) return; st.alarm = rnd(6, 9); st.alarmT = 0; st.alarmed = (st.alarmed || 0) + 1; st.lights = v.lightsOn; }
  wrecked(v) {
    const st = this.state(v), g = this.game; st.fire = 24; st.fireT = 0; g.audio.playOneShot('whump', { position: v.pos, volume: 0.9 }); g.peds?.alarm(v.x, v.z, 30, 'crash');
    if (g.fx && this.near(v)) { this.front(v, _v); for (let i = 0; i < 26; i++) g.fx.sparks.emit(_v.x, _v.y, _v.z, rnd(-4, 4), rnd(2, 7), rnd(-4, 4), rnd(0.4, 0.9), 0.14, 0.2, 1, 0.6, 0.2, 1, 6, 0.6); this.breakGlass(st, 0, v.spec.belt + 0.2, 0, 2, 9); }
    if (v.playerDriven) { g.cam.addShake(0.6); g.chaos?.add(20, null); if (g.player?.vehicle === v) g.ui?.toast?.('The car is on fire. Get out and get clear.', 'warn'); }
    st.boom = false; st.mine = !!v.playerDriven || !!v.touched || !!v.shotByPlayer;
  }
  // The tank goes up a few seconds into the fire: a fireball and a column of smoke, a shove and a dent for every car close by, anyone
  // standing near is thrown, the street furniture round it is flattened and the wreck itself hops. The fire then burns on as before.
  explode(st) {
    const v = st.v, g = this.game, fx = g.fx, x = v.x, z = v.z, y = (v.vis.group.position.y || 0) + 0.8, R = 10; st.boom = true;
    g.audio.playOneShot('crash_big', { position: v.pos, volume: 1 }); g.audio.playOneShot('whump', { position: v.pos, volume: 1.5, pitch: 0.6 }); g.audio.playOneShot('thunder', { position: v.pos, volume: 0.45, pitch: 1.5 });
    g.peds?.alarm(x, z, 60, 'gunshot');
    g.env?.flash?.(x, y + 1.4, z, 1);
    this.scorch(x, y - 0.8, z);
    if (fx && this.near(v)) {
      for (let i = 0; i < 38; i++) { const a = rnd(0, 6.283), r = rnd(0, 1.5), up = rnd(0, 1); fx.sparks.emit(x + Math.cos(a) * r, y + rnd(-0.3, 0.9), z + Math.sin(a) * r, Math.cos(a) * rnd(0.5, 4.5) * (1 - up * 0.6), 1.5 + up * 8, Math.sin(a) * rnd(0.5, 4.5) * (1 - up * 0.6), rnd(0.5, 1.05), rnd(1.5, 2.8), -0.9, 1, rnd(0.3, 0.7), 0.05, 0.9, -1.2, 1.4); }
      for (let i = 0; i < 20; i++) fx.sparks.emit(x, y, z, rnd(-11, 11), rnd(3, 13), rnd(-11, 11), rnd(0.6, 1.3), 0.07, 0, 1, 0.75, 0.3, 1, 9, 0.5);   // burning scraps thrown wide
      for (let i = 0; i < 16; i++) fx.smoke.emit(x + rnd(-1.2, 1.2), y + rnd(0.3, 1.8), z + rnd(-1.2, 1.2), rnd(-1.3, 1.3), rnd(2.5, 6), rnd(-1.3, 1.3), rnd(2.6, 4.4), rnd(0.9, 1.5), 2.2, 0.04, 0.04, 0.04, 0.7, -0.3, 0.4);
    }
    try {
      if (v.mode === 'sim' && v.body) { v.body.wakeUp?.(); v.body.applyImpulse({ x: rnd(-1, 1) * v.mass, y: v.mass * 4.6, z: rnd(-1, 1) * v.mass }, true); v.body.applyTorqueImpulse({ x: rnd(-1, 1) * v.mass * 0.9, y: rnd(-1, 1) * v.mass * 0.5, z: rnd(-1, 1) * v.mass * 0.9 }, true); }
      for (const o of g.vehicles.list) {
        if (o === v || o.disposed) continue; const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz); if (d > R) continue; const f = 1 - d / R, ux = dx / (d || 1), uz = dz / (d || 1);
        if (o.mode === 'sim' && o.body) { o.body.wakeUp?.(); o.body.applyImpulse({ x: ux * o.mass * 5.5 * f, y: o.mass * 1.8 * f, z: uz * o.mass * 5.5 * f }, true); }
        this.poke(o, o.x - ux * 0.8, 0.7, o.z - uz * 0.8, 0.35 + f * 0.65); this.poke(o, o.x - ux * 0.5, o.spec.belt + 0.3, o.z - uz * 0.5, 1); o.damage(0.5 * f);
      }
      const near = g.peds?.near(x, z, R - 1) || []; for (const p of near) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), f = 1 - d / (R - 1); g.peds.damage(p, 25 + 90 * f, dx, dz, st.mine ? 'player' : null); }
      const pl = g.player; if (pl) { const d = Math.hypot(pl.pos.x - x, pl.pos.z - z); if (pl.vehicle === v) pl.damage(75, 'fire'); else if (!pl.vehicle && d < R - 1) pl.damage(Math.round(70 * (1 - d / (R - 1))), 'fire'); g.cam.addShake(clamp(1.3 - d / 35, 0, 1)); if (d < 70) g.chaos?.add(40, null); }
      g.destruct?.blast?.(x, z, 6.5, st.mine); g.destruct?.shock?.(x, z, 20);
    } catch (e) { console.warn('explosion', e); }
  }
  forget(v) { const st = this.states.get(v); if (!st) return; this.restore(st); this.states.delete(v); }
  clear() { for (const st of this.states.values()) this.restore(st); this.states.clear(); if (this.scorches) for (const m of this.scorches) m.visible = false; }

  // ---- bodywork ----
  front(v, out) { return out.set(0, v.spec.hoodH + 0.08, v.spec.len / 2 - 0.55).applyQuaternion(v.vis.group.quaternion).add(v.vis.group.position); }
  // give this car its own copy of the close-up bodywork so it can be bent
  own(st) {
    if (st.geo) return true; const vis = st.v.vis; if (vis.far) return false;
    if (this.deformed >= MAX_DEFORMED) { let worst = null, wd = 0; const c = this.game.camera.position; for (const o of this.states.values()) { if (!o.geo || o.v.playerDriven) continue; const d = (o.v.x - c.x) ** 2 + (o.v.z - c.z) ** 2; if (d > wd) { wd = d; worst = o; } } if (!worst) return false; this.unbend(worst); }
    st.geo = {}; st.base = {};
    for (const k of PARTS) {
      const m = vis[k]; if (!m || !m.geometry?.attributes?.position) continue; st.base[k] = m.geometry; const gc = m.geometry.clone();
      // packed or interleaved attributes (the loaded car models) are unpacked to plain floats so they can be edited
      for (const name of ['position', 'normal']) { const at = gc.attributes[name]; if (at && (at.isInterleavedBufferAttribute || !(at.array instanceof Float32Array))) { const f = new Float32Array(at.count * 3); for (let i = 0; i < at.count; i++) { f[i * 3] = at.getX(i); f[i * 3 + 1] = at.getY(i); f[i * 3 + 2] = at.getZ(i); } gc.setAttribute(name, new THREE.BufferAttribute(f, 3)); } }
      gc.attributes.position.setUsage(THREE.DynamicDrawUsage); st.geo[k] = gc; m.geometry = gc;
    }
    // window panes carry a colour and an opacity per corner, so one pane can craze or go while the others stay clear
    const gg = st.geo.glass;
    if (gg) {
      const n = gg.attributes.position.count, col = new Float32Array(n * 4), old = gg.attributes.color, own = !!vis.glass.material.vertexColors && !!old, base = vis.glass.material.color;
      for (let i = 0; i < n; i++) { if (own) { col[i * 4] = old.getX(i); col[i * 4 + 1] = old.getY(i); col[i * 4 + 2] = old.getZ(i); col[i * 4 + 3] = old.itemSize > 3 ? old.getW(i) : 1; } else { col[i * 4] = base.r; col[i * 4 + 1] = base.g; col[i * 4 + 2] = base.b; col[i * 4 + 3] = 1; } }
      gg.setAttribute('color', new THREE.BufferAttribute(col, 4)); st.gstate = new Uint8Array(n); if (!own) { st.glassMat = vis.glass.material; vis.glass.material = glassFor(vis.glass.material); }
    }
    this.deformed++; return true;
  }
  unbend(st) {
    if (!st.geo) return; const vis = st.v.vis, m = vis.model;
    for (const k of PARTS) { const g = st.geo[k]; if (!g) continue; if (vis[k].geometry === g) vis[k].geometry = st.base[k]; g.dispose(); }
    if (m.asset) { const G = vis.far ? m.far : m.near; vis.paint.geometry = G.paint; vis.details.geometry = G.trim; vis.glass.geometry = G.glass; vis.head.geometry = G.head; vis.tail.geometry = G.tail; }
    if (st.glassMat) { vis.glass.material = st.glassMat; st.glassMat = null; } st.geo = st.base = null; st.glass = 0; this.deformed--;
  }
  restore(st) {
    const v = st.v, vis = v.vis; this.unbend(st); for (const w of v.wheels) w.vis.pivot.rotation.z = 0; st.wheel = -1; st.wob = 0; st.fire = 0; st.parts = 0; this.unhang(st); if (st.alarm > 0) { st.alarm = 0; v.lightsOn = st.lights; }
    if (st.burnt) { st.burnt = false; vis.paint.material = paintMaterial(vis.hex, this.game.quality.physicalPaint); }
  }
  // push the metal in around a point (car space), along (dx, dz)
  dent(st, x, y, z, str, dx, dz) {
    const now = this.game.time; if (now - st.dentT < 0.08 || !(str >= 0.04) || !Number.isFinite(x + y + z + dx + dz)) return; st.dentT = now; if (!this.own(st)) return;
    const R = 0.4 + str * 0.85, R2 = R * R, depth = 0.05 + str * 0.26, vis = st.v.vis;
    for (const k of PARTS) {
      const g = st.geo[k]; if (!g) continue; const pos = g.attributes.position, base = st.base[k].attributes.position.array, a = pos.array, nor = g.attributes.normal ? g.attributes.normal.array : null; let touched = false;
      for (let i = 0; i < a.length; i += 3) {
        const ex = a[i] - x, ey = (a[i + 1] - y) * 0.75, ez = a[i + 2] - z, d2 = ex * ex + ey * ey + ez * ez; if (d2 > R2) continue; const f = 1 - Math.sqrt(d2) / R, w = f * f * depth, j = Math.sin(a[i] * 31.7 + a[i + 1] * 17.3 + a[i + 2] * 23.1 + str * 9) * 0.35;
        let nx = a[i] + dx * w + dz * w * j * 0.5, ny = a[i + 1] - w * (0.18 + j * 0.4), nz = a[i + 2] + dz * w - dx * w * j * 0.5;
        // never let a panel travel more than a hand's width or so from where it was made
        const ox = nx - base[i], oy = ny - base[i + 1], oz = nz - base[i + 2], ol = Math.hypot(ox, oy, oz); if (ol > 0.42) { const q = 0.42 / ol; nx = base[i] + ox * q; ny = base[i + 1] + oy * q; nz = base[i + 2] + oz * q; }
        a[i] = nx; a[i + 1] = ny; a[i + 2] = nz; touched = true;
        if (nor && k !== 'glass') { const t = f * (0.5 + str) * 0.9; let ax = nor[i] + j * t, ay = nor[i + 1] + Math.cos(a[i + 2] * 41.3 + a[i] * 13.7) * t * 0.6, az = nor[i + 2] - j * t * 0.7; const al = Math.hypot(ax, ay, az) || 1; nor[i] = ax / al; nor[i + 1] = ay / al; nor[i + 2] = az / al; }
      }
      if (touched) { pos.needsUpdate = true; if (nor) g.attributes.normal.needsUpdate = true; }
    }
  }
  // glass near a point crazes (level 1) or falls out (level 2)
  breakGlass(st, x, y, z, level, R) {
    if (!this.own(st)) return; const g = st.geo.glass, game = this.game; if (!g) return; const pos = g.attributes.position.array, col = g.attributes.color.array, gs = st.gstate, R2 = R * R; let n = 0, gone = 0;
    for (let i = 0, c = 0; i < pos.length; i += 3, c += 4) {
      const ex = pos[i] - x, ey = pos[i + 1] - y, ez = pos[i + 2] - z; if (ex * ex + ey * ey + ez * ez > R2) continue; n++;
      const j = c >> 2; if (level >= 2 && gs[j] < 2) { gs[j] = 2; col[c] = 0.004; col[c + 1] = 0.004; col[c + 2] = 0.005; col[c + 3] = 0; gone++; } else if (level === 1 && gs[j] === 0) { gs[j] = 1; const w = rnd(0.45, 0.8); col[c] = w; col[c + 1] = w * 1.03; col[c + 2] = w * 1.05; col[c + 3] = Math.max(col[c + 3], rnd(0.7, 0.92)); gone++; }
    }
    if (!gone) return; g.attributes.color.needsUpdate = true; st.glass = Math.max(st.glass, level); const v = st.v;
    _v.set(x, y, z).applyQuaternion(v.vis.group.quaternion).add(v.vis.group.position); game.audio.playOneShot('glass_break', { position: _v, volume: level >= 2 ? 0.75 : 0.45, pitch: level >= 2 ? 1 : 1.35 });
    if (game.fx) for (let i = 0; i < (level >= 2 ? 16 : 7); i++) game.fx.sparks.emit(_v.x + rnd(-0.4, 0.4), _v.y + rnd(-0.2, 0.2), _v.z + rnd(-0.4, 0.4), rnd(-2.5, 2.5), rnd(0, 3), rnd(-2.5, 2.5), rnd(0.4, 0.8), 0.055, 0, 0.8, 0.92, 1, 0.9, 9, 0.5);
  }
  // a bumper or a strip of trim comes away
  trim() { if (!trimMat) { trimMat = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.75, metalness: 0.1 }); bumperGeo = new THREE.BoxGeometry(1, 0.2, 0.13); panelGeo = new THREE.BoxGeometry(0.06, 0.16, 1); } }
  // a bumper knocked loose at one end: it droops there until a harder knock takes it off altogether
  hang(st, end) {
    const v = st.v; if (st.hang || !this.near(v) || v.vis.far) return; this.trim(); const S = v.spec, m = new THREE.Mesh(bumperGeo, trimMat), side = Math.random() < 0.5 ? -1 : 1;
    m.scale.set(S.wid * 0.86, 0.5, 0.4); m.position.set(side * 0.04, 0.3, end * (S.len / 2 + 0.005)); m.rotation.set(0, side * end * 0.05, side * 0.3); m.castShadow = true; v.vis.group.add(m); st.hang = m; st.hangEnd = end;
    this.game.audio.playOneShot('plastic_thud', { position: v.pos, volume: 0.45, pitch: 1.3 });
  }
  unhang(st) { if (st.hang) { st.hang.parent?.remove(st.hang); st.hang = null; } }
  shed(st, end, lengthwise) {
    const v = st.v, D = this.game.destruct; if (!D || !D.loose) return; st.parts++; const S = v.spec, g = v.vis.group; this.trim(); if (lengthwise && st.hangEnd === end) this.unhang(st);
    const bumper = lengthwise, w = bumper ? S.wid * 0.92 : S.len * 0.3; if (bumper) _v.set(0, 0.42, end * (S.len / 2 + 0.05)); else _v.set((Math.random() < 0.5 ? -1 : 1) * (S.wid / 2 + 0.04), 0.4, rnd(-0.6, 0.6)); _v.applyQuaternion(g.quaternion).add(g.position);
    const lv = v.body.linvel(); D.loose(bumper ? bumperGeo : panelGeo, bumper ? trimMat : v.vis.paint.material, bumper ? w : 1, 1, bumper ? 1 : w, bumper ? w / 2 : 0.03, 0.1, bumper ? 0.065 : w / 2, 6, _v.x, _v.y, _v.z, g.quaternion, lv.x * 0.6 + rnd(-1.5, 1.5), rnd(1.5, 3), lv.z * 0.6 + rnd(-1.5, 1.5), 16);
    this.game.audio.playOneShot('plastic_thud', { position: _v, volume: 0.6, pitch: 1.2 });
  }

  // ---- every frame ----
  update(dt) {
    const g = this.game, fx = g.fx; if (!this.states.size) return;
    for (const st of this.states.values()) {
      const v = st.v, vis = v.vis; if (v.disposed) { this.unhang(st); this.states.delete(v); if (st.geo) { for (const k of PARTS) st.geo[k]?.dispose(); this.deformed--; } continue; }
      if (v.health > st.hp + 0.12) { this.restore(st); st.hp = v.health; continue; } st.hp = v.health;   // it has been to the garage
      // the distance model has no dents; put the bent copy back when the car is close again
      if (st.geo && !vis.far && vis.paint.geometry !== st.geo.paint) for (const k of PARTS) if (st.geo[k]) vis[k].geometry = st.geo[k];
      if (st.wheel >= 0) { const w = v.wheels[st.wheel]; w.vis.pivot.rotation.z = Math.sin(w.spin) * st.wob * (v.health < 0.3 ? 1.6 : 1); }
      else if (v.health < 0.35 && v.health > 0) { st.wheel = Math.floor(Math.random() * 4); st.wob = 0.07; }
      if (st.alarm > 0) { st.alarm -= dt; st.alarmT -= dt; const off = st.alarm <= 0 || !v.parked || v.playerDriven || v.health <= 0; if (off) { st.alarm = 0; v.lightsOn = st.lights; } else { v.lightsOn = (st.alarm * 2.4 % 1) < 0.5; if (st.alarmT <= 0) { st.alarmT = 0.46; if (this.near(v)) g.audio.playOneShot('car_alarm', { position: v.pos, volume: 0.5 }); } } }
      if (!fx || !this.near(v)) continue;
      // steam from a sore engine (the heavier smoke below 45% is the vehicle's own)
      if (v.health < 0.78 && v.health >= 0.45 && v.engineOn) { st.steamT -= dt; if (st.steamT <= 0) { st.steamT = 0.1 + (v.health - 0.45) * 1.2; this.front(v, _v); fx.smoke.emit(_v.x + rnd(-0.3, 0.3), _v.y, _v.z + rnd(-0.3, 0.3), rnd(-0.2, 0.2), rnd(0.8, 1.4), rnd(-0.2, 0.2), 1.3, 0.25, 0.9, 0.92, 0.93, 0.95, 0.16 + (0.78 - v.health) * 0.5, -0.2, 0.5); } }
      // burn-out: flames from under the bonnet, then a charred shell
      if (st.fire > 0) {
        st.fire -= dt; st.fireT -= dt; const hot = clamp(st.fire / 6, 0, 1), big = st.fire > 5 ? 1 : st.fire / 5;
        if (st.fireT <= 0) {
          st.fireT = 0.03; const S = v.spec, q = vis.group.quaternion, P = vis.group.position, cabin = st.fire < 19 && Math.random() < 0.45;
          // flames: a bright core and a redder tongue above it, from under the bonnet and, once it has taken hold, the cabin
          if (cabin) _v.set(rnd(-0.5, 0.5), S.belt + rnd(0, 0.25), (vis.model.roofZ || 0) + rnd(-0.7, 0.7)); else _v.set(rnd(-0.6, 0.6), S.hoodH + rnd(-0.05, 0.1), S.len / 2 - rnd(0.25, 1.1)); _v.applyQuaternion(q).add(P);
          fx.sparks.emit(_v.x, _v.y, _v.z, rnd(-0.25, 0.25), rnd(2.2, 3.8) * big, rnd(-0.25, 0.25), rnd(0.4, 0.7), 0.42 * big + 0.1, -0.55, 1, rnd(0.22, 0.36), 0.03, 0.5 * hot + 0.12, -1.2, 0.5);
          fx.sparks.emit(_v.x + rnd(-0.1, 0.1), _v.y - 0.05, _v.z + rnd(-0.1, 0.1), 0, rnd(1.6, 2.6) * big, 0, rnd(0.22, 0.38), 0.24 * big + 0.06, -0.4, 1, rnd(0.62, 0.8), 0.22, 0.55 * hot + 0.1, -1, 0.5);
          if (Math.random() < 0.55) fx.smoke.emit(_v.x + rnd(-0.3, 0.3), _v.y + 0.8, _v.z + rnd(-0.3, 0.3), rnd(-0.3, 0.3), rnd(1.8, 2.8), rnd(-0.3, 0.3), 2.8, 0.55, 1.5, 0.05, 0.05, 0.05, 0.55, -0.4, 0.3);
          if (Math.random() < 0.07) fx.sparks.emit(_v.x, _v.y + 0.3, _v.z, rnd(-3, 3), rnd(2, 6), rnd(-3, 3), rnd(0.5, 1), 0.06, 0, 1, 0.7, 0.3, 1, 7, 0.4);
        }
        // sitting in it is a bad idea
        if (v.playerDriven && st.fire < 20 && g.player?.vehicle === v && g.player.control && g.player.state === 'driving' && g.player.health > 15) { st.hurtT = (st.hurtT || 0) - dt; if (st.hurtT <= 0) { st.hurtT = 1; g.player.damage(7, 'fire'); } }
        if (!st.boom && st.fire < 18.5) this.explode(st);
        if (!st.burnt && st.fire < 21) { st.burnt = true; vis.paint.material = charred || (charred = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.95, metalness: 0.15 })); }
      }
    }
  }
}
// One see-through material for damaged glass per original glass material: white, with the pane colour and its
// opacity carried per corner so a crazed pane reads pale and a missing one reads as a dark opening.
const glassMats = new Map();
function glassFor(m) { let d = glassMats.get(m); if (!d) { d = m.clone(); d.color.set(0xffffff); d.vertexColors = true; d.roughness = Math.max(m.roughness ?? 0, 0.18); d.needsUpdate = true; glassMats.set(m, d); } return d; }
