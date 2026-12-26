// Light glows: the soft halo of every headlight, tail light and brake light, and the pin-points of street lamps across the
// town at night. One additive point cloud each, so hundreds of lights cost two draw calls. The values are HDR (above 1), so
// the bloom pass spreads the near ones; far ones stay visible as dots a couple of pixels wide instead of vanishing.
import * as THREE from 'three';

const VS = `attribute vec4 aCol; attribute float aSize; uniform float uScale, uMinPx, uMaxPx, uFar; varying vec4 vC;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = max(0.5, -mv.z); float px = aSize * uScale / d; gl_PointSize = clamp(px, uMinPx, uMaxPx);
  // a light too small to fill its minimum dot fades instead of staying at full strength
  vC = aCol; vC.a *= clamp(px / uMinPx, 0.12, 1.0) * (1.0 - smoothstep(uFar * 0.72, uFar, d)); gl_Position = projectionMatrix * mv; }`;
const FS = `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard; float core = exp(-r * r * 14.0), halo = pow(1.0 - r, 2.6) * 0.34; gl_FragColor = vec4(vC.rgb * (core + halo) * vC.a, 1.0); }`;

class GlowCloud {
  constructor(scene, max, far, minPx, maxPx) {
    this.max = max; this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { uScale: { value: 600 }, uMinPx: { value: minPx }, uMaxPx: { value: maxPx }, uFar: { value: far } }, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.visible = false; scene.add(this.points); this.n = 0;
  }
  begin() { this.n = 0; }
  add(x, y, z, r, g, b, a, size) { const i = this.n; if (i >= this.max) return; this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a; this.size[i] = size; this.n++; }
  end() { this.geo.setDrawRange(0, this.n); this.points.visible = this.n > 0; if (this.n) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true; } }
}

const SIG_R = [4.4, 0.22, 0.1], SIG_A = [4.2, 2.3, 0.15], SIG_G = [0.25, 4.0, 1.7];
export class LightGlow {
  constructor(game) {
    this.game = game; this.cars = new GlowCloud(game.scene, 600, 420, 2.2, 150); this.lamps = new GlowCloud(game.scene, 2600, 1500, 1.6, 90); this.sigs = new GlowCloud(game.scene, 240, 320, 1.4, 46); this.lampT = 0; this.lampNight = -1;
  }
  update(dt) {
    const g = this.game, env = g.env, cam = g.camera.position, night = env.night || 0, h = g.renderer.domElement.height; if (!g.vehicles) return;
    this.cars.mat.uniforms.uScale.value = this.lamps.mat.uniforms.uScale.value = h * 0.9;
    // ---- vehicles: two headlights seen from the front, two tail lights from behind, brighter under braking
    const C = this.cars; C.begin(); const dayBrake = 0.3 + 0.7 * night, fogK = 1 + (env.cur?.fog || 0) * 1.5 + (env.cur?.rain || 0) * 0.8;
    for (const v of g.vehicles.list) {
      if (v.disposed || v.health <= 0.05) continue; const run = v.engineOn || v.mode === 'rail', on = v.lightsOn || (night > 0.35 && run), brake = v.braking && run; if (!on && !brake) continue;
      const dx = cam.x - v.x, dz = cam.z - v.z, d2 = dx * dx + dz * dz; if (d2 > 400 * 400) continue; const d = Math.sqrt(d2) || 1, S = v.spec, G = v.vis.group, q = G.quaternion;
      // forward and right axes of the car body in the world
      const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y), rx = 1 - 2 * (q.y * q.y + q.z * q.z), ry = 2 * (q.x * q.y + q.w * q.z), rz = 2 * (q.x * q.z - q.w * q.y);
      const facing = (fx * dx + fz * dz) / d, px = G.position.x, py = G.position.y, pz = G.position.z, hw = S.wid * 0.36, hl = S.len / 2;
      if (on && facing > -0.05) { const a = Math.min(1, (facing + 0.05) * 1.6), k = (0.55 + 0.45 * night) * a, yy = S.hoodH - 0.08; for (const s of [-1, 1]) C.add(px + fx * (hl + 0.1) + rx * hw * s, py + yy + fy * hl, pz + fz * (hl + 0.1) + rz * hw * s, 5.0 * k, 4.6 * k, 3.7 * k, 1, 1.5 * fogK); }
      if ((on || brake) && facing < 0.05) { const a = Math.min(1, (0.05 - facing) * 1.6), k = (brake ? 2.3 * dayBrake : 0.75 * night) * a, yy = S.belt - 0.12; for (const s of [-1, 1]) C.add(px - fx * (hl + 0.1) + rx * hw * 1.08 * s, py + yy - fy * hl, pz - fz * (hl + 0.1) + rz * hw * 1.08 * s, 3.2 * k, 0.16 * k, 0.1 * k, 1, (brake ? 0.62 : 0.5) * fogK); }
      if (v.siren && v.vis.extra?.length) { const fl = Math.floor(g.time * 7) % 2 ? 1 : -1; C.add(px + rx * 0.32 * fl, py + S.hgt + 0.12, pz + rz * 0.32 * fl, 0.5, 1.2, 6.0, 1, 1.5); }
    }
    C.end();
    // ---- traffic signals: the lit lens of each head that faces the camera, by day as well as by night
    { const Sg = this.sigs; Sg.mat.uniforms.uScale.value = h * 0.9; Sg.begin(); const sk = 0.5 + 0.8 * night;
      for (const t of g.world.built) { const H = t.signalHeads, P = t.sigPos, D = t.sigDir; if (!H || !H.length || !P || !t.group || !t.group.visible) continue;
        for (const hd of H) { const st = hd.state; if (!st) continue; const k = st === 'r' ? 0 : st === 'g' ? 2 : 1, o = (hd.index * 3 + k) * 3, x = P[o], y = P[o + 1], z = P[o + 2], dx = cam.x - x, dz = cam.z - z; if (dx * dx + dz * dz > 67600) continue;
          const fs = D[hd.index * 2], fc = D[hd.index * 2 + 1]; if (dx * fs + dz * fc < 0.5) continue; const c = k === 0 ? SIG_R : k === 1 ? SIG_A : SIG_G; Sg.add(x + fs * 0.06, y, z + fc * 0.06, c[0] * sk, c[1] * sk, c[2] * sk, 1, 0.4 * fogK); } }
      Sg.end(); }
    // ---- street lamps: rebuilt once a second from the tiles that are loaded
    const L = this.lamps; this.lampT -= dt;
    if (night < 0.03) { if (L.points.visible) { L.begin(); L.end(); this.lampNight = -1; } return; }
    if (this.lampT <= 0 || Math.abs(night - this.lampNight) > 0.04) { this.lampT = 1; this.lampNight = night; L.begin(); const k = night * 1.25;
      for (const t of g.world.built) { const A = t.lamps; if (!A || !t.group || !t.group.visible) continue; for (let i = 0; i < A.length; i += 3) L.add(A[i], A[i + 1] - 0.08, A[i + 2], 3.4 * k, 2.6 * k, 1.5 * k, 1, 0.8); }
      L.end(); }
  }
}
