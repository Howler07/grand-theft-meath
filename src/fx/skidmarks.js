// Tyre marks. A car that locks its brakes, spins its wheels or goes sideways leaves rubber on the road: two dark bands that
// stay until newer ones use them up. One mesh, a ring of quads, no per-mark objects.
import * as THREE from 'three';

const MAX = 1800, STEP = 0.32, WIDTH = 0.19;
const _v = new THREE.Vector3();

export class SkidMarks {
  constructor(game) {
    this.game = game; this.n = 0; this.tracks = new Map();
    const g = this.geo = new THREE.BufferGeometry(); this.pos = new Float32Array(MAX * 12); this.col = new Float32Array(MAX * 16); const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: true, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 1; game.scene.add(m);
  }
  clear() { this.pos.fill(0); this.col.fill(0); this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; this.tracks.clear(); this.n = 0; }
  update(dt) {
    const g = this.game, cam = g.camera.position, wet = g.env.wetness > 0.5; let dirty = false;
    for (const v of g.vehicles.list) {
      if (v.mode !== 'sim' || v.disposed || !(v.skid > 0.32) || !v.grounded || Math.abs(v.speed) < 2 || (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2 > 140 * 140) { if (this.tracks.size) for (let i = 0; i < 4; i++) this.tracks.delete(v.id * 4 + i); continue; }
      const q = v.vis.group.quaternion, p = v.vis.group.position, a = Math.min(1, (v.skid - 0.32) * 1.9) * (wet ? 0.3 : 0.72), fronts = v.braking && !v.in.handbrake;   // locked brakes mark all four, a slide or wheelspin the driven and trailing pair
      for (let i = fronts ? 0 : 2; i < 4; i++) {
        const w = v.wheels[i]; if (!w.contact) { this.tracks.delete(v.id * 4 + i); continue; } _v.set(w.lx, 0, w.lz).applyQuaternion(q).add(p); const key = v.id * 4 + i, x = _v.x, z = _v.z, y = Math.max(0.03, _v.y + 0.03), t = this.tracks.get(key);
        if (!t) { this.tracks.set(key, { x, y, z, lx: 0, lz: 0, a, on: false }); continue; }
        const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz); if (d < STEP) continue; if (d > 3) { t.x = x; t.z = z; t.y = y; t.on = false; continue; }
        const nx = -dz / d * WIDTH / 2, nz = dx / d * WIDTH / 2, o = (this.n % MAX) * 12, c = (this.n % MAX) * 16, P = this.pos, C = this.col; this.n++;
        const ax = t.on ? t.lx : nx, az = t.on ? t.lz : nz;   // start edge reuses the last quad's end edge, so a curved mark has no gaps
        P[o] = t.x + ax; P[o + 1] = t.y; P[o + 2] = t.z + az; P[o + 3] = t.x - ax; P[o + 4] = t.y; P[o + 5] = t.z - az; P[o + 6] = x + nx; P[o + 7] = y; P[o + 8] = z + nz; P[o + 9] = x - nx; P[o + 10] = y; P[o + 11] = z - nz;
        for (let k = 0; k < 4; k++) { C[c + k * 4] = 0.02; C[c + k * 4 + 1] = 0.02; C[c + k * 4 + 2] = 0.022; C[c + k * 4 + 3] = k < 2 ? (t.on ? t.a : 0) : a; }
        t.x = x; t.y = y; t.z = z; t.lx = nx; t.lz = nz; t.a = a; t.on = true; dirty = true;
      }
    }
    if (dirty) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; }
  }
}
