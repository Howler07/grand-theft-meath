// Environment: day/night cycle, sky dome, sun & moon lighting, shadows, fog, Irish weather, rain, street-light pool.
import * as THREE from 'three';
import { clamp01, lerp, smoothstep, damp, mulberry32 } from '../core/util.js';
import { worldTime, windAmount } from './foliage.js';
import { DAY_LENGTH } from '../core/config.js';

const WEATHER = {
  clear:  { cloud: 0.24, rain: 0,    fog: 0,    wind: 0.2 },
  cloudy: { cloud: 0.5,  rain: 0,    fog: 0,    wind: 0.35 }, // bright with broken cloud
  overcast: { cloud: 0.86, rain: 0,  fog: 0.04, wind: 0.35 },
  rain:   { cloud: 0.95, rain: 0.6,  fog: 0.12, wind: 0.5 },
  storm:  { cloud: 1.0,  rain: 1.0,  fog: 0.35, wind: 1.0 },
  fog:    { cloud: 0.6,  rain: 0,    fog: 1.0,  wind: 0.05 },
};
// what tends to follow what (it rains a lot in Meath, but it also clears up)
const NEXT = { clear: ['clear', 'cloudy', 'cloudy', 'clear', 'fog'], cloudy: ['clear', 'overcast', 'cloudy', 'rain', 'clear'], overcast: ['rain', 'cloudy', 'rain', 'cloudy'], rain: ['overcast', 'rain', 'storm', 'cloudy', 'clear'], storm: ['rain', 'overcast', 'rain'], fog: ['clear', 'cloudy', 'clear'] };
const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const KEYS = [ // by sine of sun elevation
  { e: -0.35, zen: C(0.012, 0.018, 0.045), hor: C(0.03, 0.04, 0.075), sun: C(0.55, 0.65, 0.95), sunI: 0.42, hemi: 0.28, hemiC: C(0.42, 0.48, 0.7) },
  { e: -0.10, zen: C(0.04, 0.06, 0.16),    hor: C(0.16, 0.14, 0.2),   sun: C(0.6, 0.65, 0.9),   sunI: 0.3, hemi: 0.29, hemiC: C(0.44, 0.47, 0.68) },
  { e: 0.00,  zen: C(0.2, 0.27, 0.46),     hor: C(0.84, 0.52, 0.36),  sun: C(1, 0.5, 0.25),     sunI: 0.7,  hemi: 0.22, hemiC: C(0.62, 0.58, 0.66) },
  { e: 0.12,  zen: C(0.28, 0.42, 0.68),    hor: C(0.88, 0.74, 0.58),  sun: C(1, 0.74, 0.48),    sunI: 3.2,  hemi: 0.15,  hemiC: C(0.7, 0.73, 0.82) },
  { e: 0.35,  zen: C(0.29, 0.47, 0.75),    hor: C(0.72, 0.8, 0.88),   sun: C(1, 0.94, 0.85),    sunI: 5.8,  hemi: 0.1, hemiC: C(0.75, 0.82, 0.95) },
  { e: 1.0,   zen: C(0.26, 0.45, 0.76),    hor: C(0.7, 0.79, 0.88),   sun: C(1, 0.965, 0.9),    sunI: 6.4,  hemi: 0.1, hemiC: C(0.75, 0.82, 0.95) },
];
const GREY = C(0.56, 0.59, 0.63);

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
// uEnv = 1 renders the version used for reflections / ambient light: no sun disc, a soft built-up skyline and lit ground below the horizon.
const SKY_FRAG = `
uniform vec3 uSunDir, uMoonDir, uSunColor, uZenith, uHorizon, uCloudColor, uCloudShade, uGround; uniform float uNight, uCloud, uTime, uSunDisc, uEnv; uniform sampler2D uNoise; varying vec3 vDir;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dens(vec2 p){ float b = texture2D(uNoise, p).r * 0.5 + texture2D(uNoise, p.yx * 2.17 + 0.31).r * 0.27; return b + texture2D(uNoise, p * 4.9 + 0.13).r * 0.14 + texture2D(uNoise, p.yx * 11.3).r * 0.09; }
void main(){
  vec3 d = normalize(vDir); float h = max(d.y, 0.0);
  vec3 sky = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.2));           // optical depth falls off quickly away from the horizon
  float mu = max(dot(d, uSunDir), 0.0);
  float mie = 0.0045 / pow(max(1.0 + 0.7225 - 1.7 * mu, 0.02), 1.5); // Henyey-Greenstein forward glow, g = 0.85
  sky += uSunColor * uSunDisc * (mie * 1.6 + pow(mu, 5.0) * 0.07 + smoothstep(0.99985, 0.99995, mu) * 30.0 * (1.0 - uEnv));
  if (uNight > 0.01) {
    vec3 c = floor(d * 520.0); float s = step(0.9984, hash(c)) * (0.5 + 0.5 * hash(c + 3.1)); sky += vec3(0.85, 0.9, 1.0) * s * uNight * smoothstep(0.02, 0.25, d.y) * (1.0 - uCloud);
    float md = dot(d, uMoonDir); sky += vec3(0.95, 0.97, 1.0) * smoothstep(0.99955, 0.9997, md) * uNight * 2.0 * (1.0 - uCloud * 0.8) + vec3(0.3, 0.35, 0.5) * pow(max(md, 0.0), 60.0) * 0.25 * uNight;
  }
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.09) * 0.075 + vec2(uTime * 0.0011, uTime * 0.0005);
    float n = dens(uv), edge = mix(0.66, 0.3, uCloud), t = clamp((n - edge) / 0.2, 0.0, 1.0); float cover = smoothstep(0.04, 0.5, t);
    if (cover > 0.0) {
      vec2 sd = normalize(uSunDir.xz + 1e-4) * 0.016; float toSun = max(0.0, dens(uv + sd) - edge) + 0.6 * max(0.0, dens(uv + sd * 2.2) - edge); // light has to cross the cloud lying towards the sun
      float lit = exp(-toSun * mix(7.0, 3.2, uCloud)) ; vec3 cc = mix(uCloudShade, uCloudColor, clamp(lit * 1.15 - t * 0.12, 0.0, 1.0)); cc += uSunColor * uSunDisc * mie * 1.2 * (1.0 - t);
      cc = mix(uHorizon, cc, smoothstep(0.0, 0.28, d.y)); sky = mix(sky, cc, cover * mix(0.93, 1.0, uCloud) * smoothstep(0.0, 0.12, d.y));
    }
  }
  if (uEnv > 0.5) {
    // the light the sky lends to shade is cool, not ink blue: clouds, haze and light bounced off the town wash it out
    sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.5) * vec3(1.04, 1.0, 0.97);
    float a = atan(d.z, d.x); float roof = 0.07 + 0.06 * texture2D(uNoise, vec2(a * 0.7, 0.3)).r + 0.05 * step(0.5, texture2D(uNoise, vec2(a * 1.9, 0.7)).r);
    sky = mix(sky, mix(uGround * 1.25, uHorizon * 0.55, 0.45), 1.0 - smoothstep(roof - 0.012, roof + 0.012, d.y)); sky = mix(sky, uGround, 1.0 - smoothstep(-0.05, 0.0, d.y));
  } else sky = mix(sky, uHorizon, smoothstep(0.02, -0.02, d.y));
  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Environment {
  constructor(game) {
    this.game = game; const scene = this.scene = game.scene;
    this.time = 9.5; this.dayCount = 0; this.timeScale = 1; this.weather = 'clear'; this.weatherTimer = 240; this.rng = mulberry32((Date.now() & 0xffff) + 7);
    this.cur = { ...WEATHER.clear }; this.wetness = 0; this.wetUniform = { value: 0 }; this.night = 0; this.lightning = 0;
    this.sunDir = new THREE.Vector3(0, 1, 0); this.moonDir = new THREE.Vector3(0, 1, 0); this.lightDir = new THREE.Vector3(0, 1, 0);
    this.fogColor = new THREE.Color(); scene.fog = new THREE.Fog(0x9fb4c8, 200, 600);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xa0c0ff, 0x58503f, 1); scene.add(this.hemi);
    this.shadowRange = 70;
    // pooled street lights (real lights near the player)
    this.lampLights = []; this.lampList = []; this.lampTimer = 0;
  }
  init(noiseTex, quality) {
    this.uniforms = { uSunDir: { value: this.sunDir }, uMoonDir: { value: this.moonDir }, uSunColor: { value: new THREE.Color(1, 1, 1) }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uCloudColor: { value: new THREE.Color(1, 1, 1) }, uCloudShade: { value: new THREE.Color(0.5, 0.55, 0.62) }, uGround: { value: new THREE.Color(0.2, 0.19, 0.17) }, uEnv: { value: 0 }, uNight: { value: 0 }, uCloud: { value: 0.2 }, uTime: { value: 0 }, uSunDisc: { value: 1 }, uNoise: { value: noiseTex } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat); this.sky.scale.setScalar(4000); this.sky.frustumCulled = false; this.sky.renderOrder = 20; /* drawn last among opaque objects so hidden sky costs nothing */ this.sky.matrixAutoUpdate = true; this.scene.add(this.sky);
    this.envScene = new THREE.Scene(); const envMat = mat.clone(); envMat.uniforms = { ...this.uniforms, uEnv: { value: 1 } }; this.envSky = new THREE.Mesh(this.sky.geometry, envMat); this.envSky.scale.setScalar(100); this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(this.game.renderer); this.envTimer = 0; this.envTarget = null;
    this.applyQuality(quality); this.makeRain(quality.rain); this.updateLighting(0, true); this.updateEnvMap(true);
  }
  applyQuality(q) {
    const s = this.game.settings; const r = this.game.renderer; const sh = s.shadows;
    r.shadowMap.enabled = sh !== 'off'; this.sun.castShadow = sh !== 'off'; const size = sh === 'high' ? 4096 : 2048; this.shadowRange = sh === 'high' ? 72 : 48;
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    const c = this.sun.shadow.camera; c.left = c.bottom = -this.shadowRange; c.right = c.top = this.shadowRange; c.near = 1; c.far = 480; c.updateProjectionMatrix(); this.sun.shadow.bias = -0.00015; this.sun.shadow.normalBias = sh === 'high' ? 0.035 : 0.05;
    // street-light pool size
    const want = q.lights; while (this.lampLights.length > want) { const l = this.lampLights.pop(); this.scene.remove(l); l.dispose(); }
    while (this.lampLights.length < want) { const l = new THREE.PointLight(0xffd9a0, 0, 26, 1.6); l.castShadow = false; this.scene.add(l); this.lampLights.push(l); }
    if (this.rain && this.rainCount !== q.rain) { this.scene.remove(this.rain); this.rain.geometry.dispose(); this.makeRain(q.rain); }
  }
  makeRain(count) {
    this.rainCount = count; const pos = new Float32Array(count * 6), end = new Float32Array(count * 2); const r = mulberry32(99);
    for (let i = 0; i < count; i++) { const x = r() * 40, y = r() * 22, z = r() * 40; pos.set([x, y, z, x, y, z], i * 6); end[i * 2] = 0; end[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainU = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(0.1, 0) }, uAlpha: { value: 0 }, uLight: { value: 1 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.rainU, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute float aEnd; uniform float uTime; uniform vec3 uCam; uniform vec2 uWind; varying float vA;
        void main(){ vec3 p = position; float sp = 17.0 + fract(p.x * 7.13) * 6.0; p.y = mod(p.y - uTime * sp, 22.0); p.xz = mod(p.xz + uWind * (22.0 - p.y) * 0.35 - uCam.xz, 40.0) - 20.0; p.y += -6.0; p += vec3(uCam.x, uCam.y, uCam.z); p.y += aEnd * 0.75; p.xz -= uWind * aEnd * 0.28; vA = 1.0 - aEnd * 0.6; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uAlpha, uLight; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.72, 0.78, 0.86) * uLight, uAlpha * vA); }` });
    this.rain = new THREE.LineSegments(g, m); this.rain.frustumCulled = false; this.rain.renderOrder = 5; this.rain.visible = false; this.scene.add(this.rain);
  }
  setWeather(name, instant) { if (!WEATHER[name]) return; this.weather = name; this.weatherTimer = 150 + this.rng() * 260; if (instant) { Object.assign(this.cur, WEATHER[name]); this.wetness = this.cur.rain > 0 ? 1 : 0; } }
  get isRaining() { return this.cur.rain > 0.12; }
  get hour() { return this.time; }

  update(dt, camera, focus) {
    // clock
    this.time += dt * 24 / DAY_LENGTH * this.timeScale; if (this.time >= 24) { this.time -= 24; this.dayCount++; }
    // weather state machine
    this.weatherTimer -= dt * this.timeScale; if (this.weatherTimer <= 0) { const opts = NEXT[this.weather]; this.setWeather(opts[Math.floor(this.rng() * opts.length)]); }
    const tgt = WEATHER[this.weather]; const k = 0.12; for (const key of ['cloud', 'rain', 'fog', 'wind']) this.cur[key] = damp(this.cur[key], tgt[key], k, dt);
    this.wetness = clamp01(this.wetness + (this.cur.rain > 0.1 ? dt * 0.05 * (0.5 + this.cur.rain) : -dt * 0.008)); this.wetUniform.value = this.wetness;
    // lightning
    if (this.weather === 'storm' && this.rng() < dt * 0.06) { this.lightning = 1; this.game.audio?.playOneShot('thunder', { volume: 0.9 }); }
    this.lightning = Math.max(0, this.lightning - dt * 3.5);
    worldTime.value += dt; windAmount.value = this.cur.wind; this.updateLighting(dt, false);
    // sky + rain follow the camera
    this.sky.position.copy(camera.position); this.uniforms.uTime.value += dt * (1 + this.cur.wind * 4);
    const rainA = this.cur.rain; this.rain.visible = rainA > 0.03 && !this.indoors; if (this.rain.visible) { this.rainU.uTime.value += dt; this.rainU.uCam.value.copy(camera.position); this.rainU.uWind.value.set(0.25 + this.cur.wind * 0.9, 0.1 + this.cur.wind * 0.3); this.rainU.uAlpha.value = Math.min(0.34, rainA * 0.4); }
    // The shadow frustum is pushed ahead of the camera (so 72 m of radius covers ~120 m of street) and snapped to whole
    // texels in light space, which keeps shadow edges still while the player moves.
    const R = this.shadowRange, texel = 2 * R / this.sun.shadow.mapSize.x, L = this.lightDir; camera.getWorldDirection(_v); const hl = Math.hypot(_v.x, _v.z) || 1, push = R * 0.66 * Math.min(1, hl * 1.4);
    _t.set(focus.x + _v.x / hl * push, 0, focus.z + _v.z / hl * push); _r.set(0, 1, 0).cross(L).normalize(); _u.copy(L).cross(_r);
    const a = _t.dot(_r), b = _t.dot(_u), c = _t.dot(L); _t.set(0, 0, 0).addScaledVector(_r, Math.round(a / texel) * texel).addScaledVector(_u, Math.round(b / texel) * texel).addScaledVector(L, c);
    this.sun.target.position.copy(_t); this.sun.position.copy(_t).addScaledVector(L, 240); this.sun.target.updateMatrixWorld();
    // environment map refresh
    this.envTimer -= dt; if (this.envTimer <= 0) this.updateEnvMap(false);
    // street lights
    this.lampTimer -= dt; if (this.lampTimer <= 0) { this.lampTimer = 0.35; this.assignLamps(focus); }
    const li = this.night > 0.02 ? this.night * 55 : 0; for (const l of this.lampLights) l.intensity = damp(l.intensity, l.userData.room ? l.userData.room : l.userData.on ? li : 0, 6, dt);
    // a burst of light from an explosion borrows the last (farthest) lamp of the pool for half a second, so the number of lights, and with it every shader, stays as it is
    const F = this.flashAt, LL = this.lampLights; if (F && LL.length) { const l = LL[LL.length - 1]; F.t -= dt;
      if (F.t > 0) { const k = (F.t / 0.55) ** 2; l.position.set(F.x, F.y, F.z); l.color.setRGB(1, 0.62, 0.3); l.distance = 46; l.intensity = 520 * k * F.power; if (LL.length > 1 && LL[0].intensity < 0.02) LL[0].intensity = 0.02; /* the lamp loop is skipped while the first lamp is dark */ }
      else { l.color.setHex(0xffd9a0); l.distance = 26; l.intensity = 0; l.userData.on = false; this.flashAt = null; this.lampTimer = 0; } }
  }
  flash(x, y, z, power = 1) { this.flashAt = { x, y, z, t: 0.55, power }; }
  assignLamps(focus) {
    const w = this.game.world, LL = this.lampLights; if (!w || !LL.length) return;
    // the lamps of a room the player is in or near come first (game/interiors.js), day and night; street lights take what is left
    const R = this.roomLights || [], n = Math.min(R.length, LL.length);
    for (let i = 0; i < LL.length; i++) { const l = LL[i], r = i < n ? R[i] : null; if (r) { l.position.set(r.x, r.y, r.z); l.color.setHex(r.c || 0xffe2bd); l.distance = r.range || 9; l.userData.room = r.i || 6; } else if (l.userData.room) { l.userData.room = 0; l.color.setHex(0xffd9a0); l.distance = 26; l.intensity = 0; } }
    if (this.night < 0.02) { for (let i = n; i < LL.length; i++) LL[i].userData.on = false; return; }
    const near = w.lampsNear(focus.x, focus.z, 70, this.lampList);
    for (let i = n; i < LL.length; i++) { const l = LL[i], p = near[i - n]; if (p) { l.position.set(p.x, p.y - 0.25, p.z); l.userData.on = true; } else l.userData.on = false; }
  }
  updateLighting(dt, force) {
    const t = this.time; const dayT = (t - 6) / 14.5; // 06:00 sunrise .. 20:30 sunset
    const th = Math.PI * dayT; const elev = Math.sin(th) * 0.78 * (dayT >= 0 && dayT <= 1 ? 1 : 0.55); const e = elev; // sine of elevation (approx)
    const ce = Math.sqrt(Math.max(0, 1 - e * e)); this.sunDir.set(Math.cos(th) * ce, e, Math.sin(th) * ce * 0.85 + 0.2).normalize();
    this.moonDir.set(-this.sunDir.x * 0.8, Math.max(0.25, -this.sunDir.y + 0.35), -this.sunDir.z * 0.6 + 0.3).normalize();
    // palette interpolation
    let a = KEYS[0], b = KEYS[KEYS.length - 1]; for (let i = 0; i < KEYS.length - 1; i++) if (e >= KEYS[i].e && e <= KEYS[i + 1].e) { a = KEYS[i]; b = KEYS[i + 1]; break; } if (e < KEYS[0].e) b = a = KEYS[0];
    const f = a === b ? 0 : clamp01((e - a.e) / (b.e - a.e)); const U = this.uniforms; if (!U) return;
    const cloud = this.cur.cloud, over = smoothstep(0.45, 1, cloud); const dayF = smoothstep(-0.1, 0.2, e);
    U.uZenith.value.copy(a.zen).lerp(b.zen, f); U.uHorizon.value.copy(a.hor).lerp(b.hor, f);
    const grey = _c.copy(GREY).multiplyScalar(0.12 + 0.88 * dayF); U.uZenith.value.lerp(grey, over * 0.85); U.uHorizon.value.lerp(_c2.copy(grey).multiplyScalar(1.12), over * 0.9 + this.cur.fog * 0.1);
    if (this.cur.fog > 0.3) U.uZenith.value.lerp(U.uHorizon.value, (this.cur.fog - 0.3) * 1.2);
    U.uSunColor.value.copy(a.sun).lerp(b.sun, f); U.uSunDisc.value = (1 - over * 0.95) * dayF; U.uCloud.value = cloud;
    const lum = 0.018 + 0.982 * dayF; U.uCloudColor.value.setRGB(1.5, 1.48, 1.45).lerp(_c.copy(U.uSunColor.value).multiplyScalar(1.4), 0.35).lerp(_c.setRGB(0.62, 0.65, 0.69), over * 0.85).multiplyScalar(lum);
    U.uCloudShade.value.setRGB(0.5, 0.56, 0.66).lerp(_c.setRGB(0.27, 0.29, 0.33), over).multiplyScalar(lum);
    this.night = 1 - smoothstep(-0.12, 0.06, e); U.uNight.value = this.night;
    // light source: sun by day, moon by night
    const sunI = lerp(a.sunI, b.sunI, f) * (1 - over * 0.86); const useMoon = e < -0.04;
    this.lightDir.copy(useMoon ? this.moonDir : this.sunDir); if (!useMoon && this.lightDir.y < 0.08) { this.lightDir.y = 0.08; this.lightDir.normalize(); }
    this.sun.color.copy(U.uSunColor.value); this.sun.intensity = sunI + this.lightning * 4;
    const hemi = lerp(a.hemi, b.hemi, f); this.hemi.intensity = hemi * (1 + over * 0.25) + this.lightning * 2.5; this.hemi.color.copy(a.hemiC).lerp(b.hemiC, f).lerp(GREY, over * 0.6); this.hemi.groundColor.setRGB(0.33, 0.31, 0.26).multiplyScalar(0.6 + 0.4 * dayF);
    { const sunUp = Math.max(0, this.lightDir.y) * this.sun.intensity * 0.32 * 0.2; U.uGround.value.copy(this.sun.color).multiplyScalar(sunUp).add(_c.copy(U.uHorizon.value).multiplyScalar(0.11)); U.uGround.value.g *= 0.97; U.uGround.value.b *= 0.86; } // ground bounce: ~20 % albedo lit by sun + sky
    // fog
    const rd = this.game.settings.renderDistance; const fogAmt = clamp01(this.cur.fog + this.cur.rain * 0.14);
    this.fogColor.copy(U.uHorizon.value); this.scene.fog.color.copy(this.fogColor);
    this.scene.fog.near = lerp(rd * 0.11, 2, Math.pow(fogAmt, 0.6)); /* damp Irish air: a faint haze from the end of the street on, thickening towards the edge of what is drawn */ this.scene.fog.far = lerp(rd + 70, 130, Math.pow(fogAmt, 1.4));
    // night-driven emissives
    const M = this.game.world?.materials; if (M) { M.lampHead.emissiveIntensity = this.night * 7; M.lightPool.opacity = this.night * 0.85; }
    const fm = this.game.world?.facade?.material; if (fm) fm.emissiveIntensity = this.night * 1.5 + (1 - dayF) * 0.3 + over * 0.12 * dayF; if (M) { const gu = M.glass3d.userData; gu.uLit.value = this.night * 1.4 + (1 - dayF) * 0.35 + over * 0.1 * dayF; gu.uDay.value = dayF * (1 - over * 0.35); } const lw = this.game.world?.lmWindow; if (lw) lw.emissiveIntensity = this.night * 1.1;
    // under a clear sky shade is properly dark beside sunlit ground; under cloud the sky is the only light
    this.scene.environmentIntensity = lerp(0.9, 0.52 + over * 0.62, dayF); this.dayFactor = dayF; this.elev = e;
    this.game.renderer.toneMappingExposure = lerp(1.95, 1.9, this.night) + over * 0.3 * dayF;
    { const cp = this.game.composer; if (cp) { cp.wet = this.wetness; if (!cp.noiseTex) cp.noiseTex = this.game.world?.T?.noise?.map || null; } }   // wet ground mirrors the scene (fx/pipeline.js)
    { const sm = this.game.fx?.smoke?.mat.uniforms.light; if (sm) sm.value = lerp(0.1, 1, dayF) * (1 - over * 0.25); if (this.rainU?.uLight) this.rainU.uLight.value = lerp(0.3, 1, dayF); }   // smoke, dust and rain are only as bright as the daylight
  }
  updateEnvMap(force) {
    const key = Math.round(this.time * 6) + '|' + Math.round(this.cur.cloud * 8); if (!force && key === this._envKey) { this.envTimer = 2; return; }
    this._envKey = key; this.envTimer = 3; const old = this.envTarget; this.envTarget = this.pmrem.fromScene(this.envScene, 0, 1, 1000); this.scene.environment = this.envTarget.texture; if (old) old.dispose();
  }
  serialize() { return { time: this.time, day: this.dayCount, weather: this.weather }; }
  restore(s) { if (!s) return; this.time = s.time ?? 9.5; this.dayCount = s.day || 0; this.setWeather(s.weather || 'clear', true); }
}
const _c = new THREE.Color(), _c2 = new THREE.Color(), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
