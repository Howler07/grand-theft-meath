// Lightweight CPU particle pool drawn as soft point sprites (smoke, dust, sparks, spray).
import * as THREE from 'three';

const VS = `attribute float size; attribute vec4 pcolor; varying vec4 vC; uniform float scale;
void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = min(512.0, size * scale / max(0.1, -mv.z)); gl_Position = projectionMatrix * mv; }`;
const FS = `varying vec4 vC; uniform float light; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d) * 4.0; if (r > 1.0) discard; float a = (1.0 - r); gl_FragColor = vec4(vC.rgb * light, vC.a * a * a); }`;   // light: how much daylight falls on smoke and dust (sparks ignore it)

export class Particles {
  constructor(scene, max = 1200, additive = false) {
    this.max = max; this.n = 0; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.grow = new Float32Array(max); this.grav = new Float32Array(max); this.alpha = new Float32Array(max); this.drag = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { scale: { value: 600 }, light: { value: 1 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points); this.alive = 0;
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, r, g, b, alpha = 1, gravity = 0, drag = 0) {
    const i = this.cursor; this.cursor = (i + 1) % this.max; const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z; this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i4] = r; this.col[i4 + 1] = g; this.col[i4 + 2] = b; this.col[i4 + 3] = alpha; this.alpha[i] = alpha;
    this.life[i] = this.maxLife[i] = life; this.size[i] = size; this.grow[i] = grow; this.grav[i] = gravity; this.drag[i] = drag;
  }
  update(dt, viewportH) {
    if (viewportH) this.mat.uniforms.scale.value = viewportH * 0.9; let alive = 0;
    const { pos, vel, life, maxLife, col, size, grow, grav, alpha, drag } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue; life[i] -= dt; const i3 = i * 3;
      if (life[i] <= 0) { size[i] = 0; col[i * 4 + 3] = 0; continue; } alive++;
      const d = 1 - drag[i] * dt; vel[i3] *= d; vel[i3 + 2] *= d; vel[i3 + 1] = vel[i3 + 1] * d - grav[i] * dt;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt; if (pos[i3 + 1] < 0.02 && grav[i] > 0) { pos[i3 + 1] = 0.02; vel[i3 + 1] *= -0.3; }
      size[i] += grow[i] * dt; const t = life[i] / maxLife[i]; col[i * 4 + 3] = alpha[i] * Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 8 + 0.2);
    }
    if (alive || this.alive) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.pcolor.needsUpdate = true; this.geo.attributes.size.needsUpdate = true; }
    this.alive = alive; this.points.visible = alive > 0;
  }
}
