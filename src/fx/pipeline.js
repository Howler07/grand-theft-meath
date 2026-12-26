// Frame pipeline: HDR scene (MSAA) -> optional half-res ambient occlusion -> optional quarter-res bloom -> one final
// full-screen pass (AO, bloom, exposure, tone curve, grade, dither). Far cheaper on integrated GPUs than EffectComposer with
// UnrealBloom + GTAO, because the scene is rendered once and there is only a single full-resolution post pass.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mat = (uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, defines, depthTest: false, depthWrite: false, toneMapped: false });
const DEPTH = 'uniform highp sampler2D tDepth; uniform vec2 uNF; float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; return uNF.x * uNF.y / (uNF.y - (uNF.y - uNF.x) * d); }';
const PACK = 'vec2 packZ(float z){ float v = clamp(z / 160.0, 0.0, 0.9999) * 255.0; return vec2(floor(v) / 255.0, fract(v)); } float unpackZ(vec2 p){ return (p.x * 255.0 + p.y) / 255.0 * 160.0; }';

const AO_FRAG = `varying vec2 vUv; uniform vec2 uTan, uTexel; uniform float uRadius, uProj; ${DEPTH} ${PACK}
vec3 P(vec2 uv){ float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
void main(){
  vec3 p = P(vUv); float z = -p.z; if (z > 120.0) { gl_FragColor = vec4(1.0, packZ(z), 1.0); return; }
  vec3 r = P(vUv + vec2(uTexel.x, 0.0)) - p, l = p - P(vUv - vec2(uTexel.x, 0.0)), t = P(vUv + vec2(0.0, uTexel.y)) - p, b = p - P(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float rad = min(uRadius * uProj / z, 0.12); float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832; float occ = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float k = (float(i) + 0.5) / float(SAMPLES), a = float(i) * 2.39996 + ign; vec2 o = vec2(cos(a), sin(a) * uTan.x / uTan.y) * rad * sqrt(k);
    vec3 v = P(vUv + o) - p; float d2 = dot(v, v); float f = max(0.0, 1.0 - d2 / (uRadius * uRadius * 2.2));
    occ += f * max(0.0, dot(v, n) - 0.012 - z * 0.0012) / (sqrt(d2) + 0.02);
  }
  float ao = clamp(1.0 - occ * 1.9 / float(SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(60.0, 115.0, z)), packZ(z), 1.0);
}`;
const BLUR_FRAG = `varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir; ${PACK}
void main(){ vec4 c = texture2D(tAO, vUv); float z = unpackZ(c.yz), s = c.x, w = 1.0;
  for (int i = -2; i <= 2; i++) { if (i == 0) continue; vec4 q = texture2D(tAO, vUv + uDir * float(i)); float k = max(0.0, 1.0 - abs(unpackZ(q.yz) - z) / (0.12 + z * 0.03)); s += q.x * k; w += k; }
  gl_FragColor = vec4(s / w, c.yz, 1.0); }`;
const BRIGHT_FRAG = `varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uTexel; uniform float uThreshold;
vec3 s(vec2 o){ vec3 c = min(texture2D(tIn, vUv + o * uTexel).rgb, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uThreshold, uThreshold * 1.8, l); return c / (1.0 + l * 0.25); }
void main(){ gl_FragColor = vec4((s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.25, 1.0); }`;
const DOWN_FRAG = `varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uTexel;
void main(){ vec3 c = texture2D(tIn, vUv).rgb * 4.0; c += texture2D(tIn, vUv + uTexel).rgb + texture2D(tIn, vUv - uTexel).rgb + texture2D(tIn, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tIn, vUv + vec2(-uTexel.x, uTexel.y)).rgb; gl_FragColor = vec4(c / 8.0, 1.0); }`;
const UP_FRAG = `varying vec2 vUv; uniform sampler2D tIn, tAdd; uniform vec2 uTexel;
void main(){ vec3 c = vec3(0.0); for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; c += texture2D(tIn, vUv + vec2(cos(a), sin(a)) * uTexel * 1.4).rgb; } gl_FragColor = vec4(c * 0.125 * 0.85 + texture2D(tAdd, vUv).rgb, 1.0); }`;
const FINAL_FRAG = `varying vec2 vUv; uniform sampler2D tScene; uniform float uGrade, uSharp, uGrain, uSeed; uniform vec2 uPx;
float cl(vec2 o){ vec3 q = texture2D(tScene, vUv + o * uPx).rgb; float l = dot(q, vec3(0.2126, 0.7152, 0.0722)); return l / (1.0 + l); }
#include <tonemapping_pars_fragment>
#ifdef USE_BLOOM
uniform sampler2D tBloom; uniform float uBloom;
#endif
#ifdef USE_AO
uniform sampler2D tAO; uniform vec2 uAOSize; ${DEPTH} ${PACK}
float aoAt(vec2 uv){ float z = viewZ(uv); if (z > 115.0) return 1.0; vec2 q = uv * uAOSize - 0.5, b = floor(q), f = q - b; float s = 0.0, w = 0.0;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i - (i / 2) * 2), float(i / 2)); vec4 t = texture2D(tAO, (b + o + 0.5) / uAOSize); vec2 m = mix(1.0 - f, f, o); float k = (m.x * m.y + 0.02) / (0.02 + abs(unpackZ(t.yz) - z) / z); s += t.x * k; w += k; } return s / w; }
// Wet ground mirrors what stands on it. The world is flat, so a pixel is ground when it lies within a hand's width of height 0;
// from there a ray is marched along the mirrored view direction through the depth buffer and the scene colour it lands on is
// blended in: strongly in standing water (the same noise the ground materials use for puddles), faintly on merely damp ground.
uniform float uWet; uniform vec3 uUp, uCamPos; uniform mat3 uCamRot; uniform vec2 uTanR; uniform sampler2D tNoise;
vec2 scr(vec3 q){ return q.xy / (-q.z * uTanR) * 0.5 + 0.5; }
vec3 wetReflect(vec3 c, vec2 uv){
  float z = viewZ(uv); if (z > 110.0) return c;
  vec3 p = vec3((uv * 2.0 - 1.0) * uTanR * z, -z);
  if (abs(dot(p, uUp) + uCamPos.y) > 0.2) return c;
  if (c.g > c.r * 1.12 && c.g > c.b * 1.2) return c;
  vec3 w = uCamRot * p + uCamPos;
  float n = texture2D(tNoise, w.xz * 0.021).r * 0.65 + texture2D(tNoise, w.xz * 0.093).r * 0.35, puddle = smoothstep(0.52, 0.68, n);
  vec3 V = normalize(p); vec2 rip = texture2D(tNoise, w.xz * 0.83).rg - 0.5;
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(-V, uUp), 0.0, 1.0), 5.0);
  float k = uWet * mix(0.2, 1.0, puddle) * clamp(fres * 2.4 + 0.1, 0.0, 0.85) * (1.0 - smoothstep(70.0, 110.0, z));
  if (k < 0.02) return c;
  vec3 R = normalize(reflect(V, uUp) + vec3(rip, 0.0) * mix(0.05, 0.012, puddle));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t0 = 0.0, t = 0.3 + ign * 0.12; vec2 hit = vec2(-1.0);
  for (int i = 0; i < 11; i++) {
    vec3 q = p + R * t; if (q.z > -0.2) break; vec2 s = scr(q); if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
    float d = -q.z - viewZ(s);
    if (d > 0.04 && d < (t - t0) * 1.4 + 0.8) {
      float a = t0, b = t; for (int j = 0; j < 5; j++) { float m = (a + b) * 0.5; vec3 qm = p + R * m; if (-qm.z - viewZ(scr(qm)) > 0.04) b = m; else a = m; }
      hit = scr(p + R * b); break;
    }
    t0 = t; t *= 1.55;
  }
  if (hit.x < 0.0) return c;
  vec2 e = smoothstep(vec2(0.0), vec2(0.07), hit) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - hit);
  return mix(c, min(texture2D(tScene, hit).rgb, vec3(10.0)), k * e.x * e.y);
}
#endif
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  // the slight edge contrast a lens and sensor give: worked out on brightness only, in a compressed range so a street lamp does not ring
  if (uSharp > 0.0) { float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722)); l0 = l0 / (1.0 + l0); float lb = (cl(vec2(1.0, 0.0)) + cl(vec2(-1.0, 0.0)) + cl(vec2(0.0, 1.0)) + cl(vec2(0.0, -1.0))) * 0.25; c *= clamp(1.0 + uSharp * (l0 - lb) / max(l0, 0.04), 0.7, 1.5); }
  #ifdef USE_AO
    if (uWet > 0.01) c = wetReflect(c, vUv);
    float ao = aoAt(vUv); float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)); c *= mix(vec3(1.0), mix(vec3(ao), vec3(1.0), clamp(lum * 0.35 - 0.1, 0.0, 0.55)), 0.95); // sunlit surfaces keep more light than shaded ones
  #endif
  #ifdef USE_BLOOM
    c += texture2D(tBloom, vUv).rgb * uBloom;
  #endif
  c = AgXToneMapping(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(mix(vec3(l), c, 1.03), 0.0); c = pow(c, vec3(uGrade)); // AgX alone is deliberately low contrast
  c *= mix(vec3(0.955, 1.0, 1.045), vec3(1.03, 1.005, 0.965), smoothstep(0.02, 0.6, l)); // shade leans cool, sunlit surfaces warm, as on film
  vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.28;
  c = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
  { vec2 gp = gl_FragCoord.xy + uSeed * vec2(117.0, 59.0); float gn = fract(sin(dot(gp, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(gp, vec2(39.346, 11.135))) * 24634.6345) - 1.0; c += gn * uGrain * (1.0 - 0.55 * dot(c, vec3(0.333))); } // sensor grain, strongest in the dark
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Pipeline {
  constructor(renderer, scene, camera, { samples = 4, bloom = true, ao = false, aoSamples = 9 } = {}) {
    this.r = renderer; this.scene = scene; this.camera = camera; this.samples = samples; this.useBloom = bloom; this.useAO = ao; this.w = this.h = 0; this.pr = 1; this.quad = new FullScreenQuad(null);
    const U = v => ({ value: v }), V2 = () => U(new THREE.Vector2()); this.nf = V2();
    this.final = mat({ tScene: U(null), toneMappingExposure: U(1), uGrade: U(1.42), uSharp: U(0.5), uGrain: U(0.016), uSeed: U(0), uPx: V2(), tBloom: U(null), uBloom: U(0.16), tAO: U(null), uAOSize: V2(), tDepth: U(null), uNF: this.nf, uWet: U(0), uUp: U(new THREE.Vector3(0, 1, 0)), uCamPos: U(new THREE.Vector3()), uCamRot: U(new THREE.Matrix3()), uTanR: V2(), tNoise: U(null) }, FINAL_FRAG, { ...(bloom ? { USE_BLOOM: 1 } : {}), ...(ao ? { USE_AO: 1 } : {}) });
    if (ao) { this.ao = mat({ tDepth: U(null), uNF: this.nf, uTan: V2(), uTexel: V2(), uRadius: U(1.6), uProj: U(1) }, AO_FRAG, { SAMPLES: aoSamples }); this.blur = mat({ tAO: U(null), uDir: V2() }, BLUR_FRAG); }
    if (bloom) { this.bright = mat({ tIn: U(null), uTexel: V2(), uThreshold: U(1.6) }, BRIGHT_FRAG); this.down = mat({ tIn: U(null), uTexel: V2() }, DOWN_FRAG); this.up = mat({ tIn: U(null), tAdd: U(null), uTexel: V2() }, UP_FRAG); }
  }
  setPixelRatio(pr) { this.pr = pr; }
  setSize(w, h) {
    const W = Math.max(8, Math.floor(w * this.pr)), H = Math.max(8, Math.floor(h * this.pr)); if (W === this.w && H === this.h) return; this.w = W; this.h = H; this.freeTargets();
    // packed 32-bit HDR: half the bandwidth of RGBA16F, which matters a lot with 4x MSAA on shared memory
    const hdr = (a, b, o = {}) => { const t = new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F', depthBuffer: false, ...o }); return t; };
    this.main = hdr(W, H, { depthBuffer: true, samples: this.samples }); if (this.useAO) this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    if (this.useAO) { const a = W >> 1, b = H >> 1, o = { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; this.ao1 = new THREE.WebGLRenderTarget(a, b, o); this.ao2 = new THREE.WebGLRenderTarget(a, b, o); }
    if (this.useBloom) { this.mips = []; this.ups = []; let a = W >> 2, b = H >> 2; for (let i = 0; i < 5 && b > 6; i++) { this.mips.push(hdr(a, b)); if (i) this.ups.push(hdr(this.mips[i - 1].width, this.mips[i - 1].height)); a >>= 1; b >>= 1; } }
  }
  freeTargets() { for (const t of [this.main, this.ao1, this.ao2, ...(this.mips || []), ...(this.ups || [])]) if (t) { t.depthTexture?.dispose(); t.dispose(); } this.main = this.ao1 = this.ao2 = null; this.mips = this.ups = null; }
  dispose() { this.freeTargets(); for (const m of [this.final, this.ao, this.blur, this.bright, this.down, this.up]) m?.dispose(); }
  pass(material, target) { this.quad.material = material; this.r.setRenderTarget(target); this.quad.render(this.r); }
  render() {
    const r = this.r, cam = this.camera, F = this.final.uniforms; if (!this.main) return; const auto = r.autoClear;
    r.setRenderTarget(this.main); r.autoClear = true; r.render(this.scene, cam); r.autoClear = false; const shadowAuto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    if (this.useAO) {
      const A = this.ao.uniforms, th = Math.tan(cam.fov * Math.PI / 360); this.nf.value.set(cam.near, cam.far); A.uTan.value.set(th * cam.aspect, th); A.uTexel.value.set(1 / this.w, 1 / this.h).multiplyScalar(1.5); A.uProj.value = 0.5 / (th * cam.aspect); A.tDepth.value = F.tDepth.value = this.main.depthTexture;
      this.pass(this.ao, this.ao1); const B = this.blur.uniforms; B.tAO.value = this.ao1.texture; B.uDir.value.set(1 / this.ao1.width, 0); this.pass(this.blur, this.ao2); B.tAO.value = this.ao2.texture; B.uDir.value.set(0, 1 / this.ao1.height); this.pass(this.blur, this.ao1);
      F.tAO.value = this.ao1.texture; F.uAOSize.value.set(this.ao1.width, this.ao1.height);
      // wet-ground reflections: `wet` (0..1) and `noiseTex` are set by the environment; nothing is paid for them in dry weather
      F.uWet.value = this.noiseTex ? (this.wet || 0) : 0; if (F.uWet.value > 0.01) { const e = cam.matrixWorld.elements; F.tNoise.value = this.noiseTex; F.uUp.value.set(e[1], e[5], e[9]); F.uCamPos.value.set(e[12], e[13], e[14]); F.uCamRot.value.setFromMatrix4(cam.matrixWorld); F.uTanR.value.set(th * cam.aspect, th); }
    }
    if (this.useBloom) {
      const m = this.mips; this.bright.uniforms.tIn.value = this.main.texture; this.bright.uniforms.uTexel.value.set(1 / this.w, 1 / this.h); this.pass(this.bright, m[0]);
      for (let i = 1; i < m.length; i++) { this.down.uniforms.tIn.value = m[i - 1].texture; this.down.uniforms.uTexel.value.set(1 / m[i - 1].width, 1 / m[i - 1].height); this.pass(this.down, m[i]); }
      let src = m[m.length - 1]; for (let i = m.length - 2; i >= 0; i--) { const u = this.up.uniforms; u.tIn.value = src.texture; u.tAdd.value = m[i].texture; u.uTexel.value.set(1 / src.width, 1 / src.height); this.pass(this.up, this.ups[i]); src = this.ups[i]; }
      F.tBloom.value = src.texture;
    }
    F.uPx.value.set(1 / this.w, 1 / this.h); F.uSeed.value = Math.random(); F.tScene.value = this.main.texture; F.toneMappingExposure.value = r.toneMappingExposure; this.pass(this.final, null); r.autoClear = auto; r.shadowMap.autoUpdate = shadowAuto;
  }
}
