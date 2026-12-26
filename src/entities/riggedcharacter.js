// A realistic character: shared skinned model + motion-captured clips, posed by a small layered blender.
// Same public interface as the procedural character (see character.js). Model space: feet at y = 0, facing +Z, left = +X.
import * as THREE from 'three';
import { people, chooseAvatar } from './characterassets.js';
import { TAU, clamp, clamp01, lerp, smoothstep } from '../core/util.js';

const IDENT = new THREE.Matrix4();
let NB = 0, HIP = 0, B = null, PARENT = null, ALL, BODY, UPPER, ARMS, ARM_R, FING_R, HEADN; // bone index lists, filled on first use
let P0, P1, D, X, invs = {}; // scratch poses and model-space chain
function setup() {
  NB = people.bones.length; HIP = NB * 4; B = people.index; PARENT = people.parent; const names = people.bones, all = names.map((_, i) => i); const under = (i, r) => { while (i >= 0) { if (i === r) return true; i = PARENT[i]; } return false; };
  ALL = all; BODY = all.filter(i => !/^f[LR]\d/.test(names[i])); UPPER = all.filter(i => under(i, B.spine)); ARMS = all.filter(i => under(i, B.clavL) || under(i, B.clavR)); ARM_R = all.filter(i => under(i, B.clavR)); FING_R = all.filter(i => /^fR/.test(names[i])); HEADN = [B.neck, B.head];
  P0 = new Float32Array(HIP + 3); P1 = new Float32Array(HIP + 3); D = new Float32Array(NB * 4); X = new Float32Array(NB * 3);
  for (const s of ['m', 'f']) invs[s] = people.bind[s].map(p => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
}

// ---- quaternion helpers on flat arrays ----
const qmul = (o, i, a, j, b, k) => { const ax = a[j], ay = a[j + 1], az = a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3]; o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz; };
const T1 = new Float32Array(4), T2 = new Float32Array(4), T3 = new Float32Array(4);
const qinvmul = (o, i, a, j, b, k) => { T3[0] = -a[j]; T3[1] = -a[j + 1]; T3[2] = -a[j + 2]; T3[3] = a[j + 3]; qmul(o, i, T3, 0, b, k); };
const axisq = (o, x, y, z, a) => { const s = Math.sin(a / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = Math.cos(a / 2); return o; };
const rot = (q, i, x, y, z, out) => { const qx = q[i], qy = q[i + 1], qz = q[i + 2], qw = q[i + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x); out[0] = x + qw * tx + qy * tz - qz * ty; out[1] = y + qw * ty + qz * tx - qx * tz; out[2] = z + qw * tz + qx * ty - qy * tx; return out; };
const fromTo = (o, a, b) => { const la = Math.hypot(a[0], a[1], a[2]) || 1, lb = Math.hypot(b[0], b[1], b[2]) || 1; const ax = a[0] / la, ay = a[1] / la, az = a[2] / la, bx = b[0] / lb, by = b[1] / lb, bz = b[2] / lb; let w = 1 + ax * bx + ay * by + az * bz, x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; if (w < 1e-4) { w = 0; x = 0; y = 1; z = 0; } const l = Math.hypot(x, y, z, w); o[0] = x / l; o[1] = y / l; o[2] = z / l; o[3] = w / l; return o; };

// Blend the clip at time t into pose `out` with weight w for the listed bones. hip: also blend the hip position.
function sample(out, clip, t, w, list, hip = true) {
  if (w <= 0) return; let f = t * clip.fps; const last = clip.n - 1; if (clip.loop) { f %= last; if (f < 0) f += last; } else f = clamp(f, 0, last);
  const a = Math.min(last, Math.floor(f)), b = Math.min(last, a + 1), k = f - a, q = clip.q, A = a * HIP, C = b * HIP, full = w >= 0.999;
  for (let n = 0; n < list.length; n++) {
    const i = list[n] * 4, i0 = A + i, i1 = C + i; let x = q[i0] + (q[i1] - q[i0]) * k, y = q[i0 + 1] + (q[i1 + 1] - q[i0 + 1]) * k, z = q[i0 + 2] + (q[i1 + 2] - q[i0 + 2]) * k, v = q[i0 + 3] + (q[i1 + 3] - q[i0 + 3]) * k;
    if (!full) { const s = x * out[i] + y * out[i + 1] + z * out[i + 2] + v * out[i + 3] < 0 ? -w : w, r = 1 - w; x = out[i] * r + x * s; y = out[i + 1] * r + y * s; z = out[i + 2] * r + z * s; v = out[i + 3] * r + v * s; }
    const l = 1 / (Math.sqrt(x * x + y * y + z * z + v * v) || 1); out[i] = x * l; out[i + 1] = y * l; out[i + 2] = z * l; out[i + 3] = v * l;
  }
  if (hip) { const h = clip.hip, ww = full ? 1 : w; for (let j = 0; j < 3; j++) { const v = h[a * 3 + j] + (h[b * 3 + j] - h[a * 3 + j]) * k; out[HIP + j] += (v - out[HIP + j]) * ww; } }
}
function mixPose(out, src, w, list, hip) {
  if (w <= 0) return; for (let n = 0; n < list.length; n++) { const i = list[n] * 4; const s = out[i] * src[i] + out[i + 1] * src[i + 1] + out[i + 2] * src[i + 2] + out[i + 3] * src[i + 3] < 0 ? -w : w, r = 1 - w; const x = out[i] * r + src[i] * s, y = out[i + 1] * r + src[i + 1] * s, z = out[i + 2] * r + src[i + 2] * s, v = out[i + 3] * r + src[i + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + v * v) || 1); out[i] = x * l; out[i + 1] = y * l; out[i + 2] = z * l; out[i + 3] = v * l; }
  if (hip) for (let j = 0; j < 3; j++) out[HIP + j] += (src[HIP + j] - out[HIP + j]) * w;
}
// Model-space rotation and position of one bone (and its parents).
const _r = [0, 0, 0];
function chain(P, bind, i) { const p = PARENT[i]; if (p < 0) { for (let k = 0; k < 4; k++) D[i * 4 + k] = P[i * 4 + k]; for (let k = 0; k < 3; k++) X[i * 3 + k] = P[HIP + k]; return; } chain(P, bind, p); qmul(D, i * 4, D, p * 4, P, i * 4); rot(D, p * 4, bind[i][0] - bind[p][0], bind[i][1] - bind[p][1], bind[i][2] - bind[p][2], _r); for (let k = 0; k < 3; k++) X[i * 3 + k] = X[p * 3 + k] + _r[k]; }
// Turn a bone in model space without moving what hangs below it differently: P[bone] = parent^-1 * q * D[bone].
function turn(P, bind, i, q) { chain(P, bind, i); const p = PARENT[i]; qmul(T1, 0, q, 0, D, i * 4); if (p >= 0) qinvmul(P, i * 4, D, p * 4, T1, 0); else for (let k = 0; k < 4; k++) P[i * 4 + k] = T1[k]; }
// Two-bone arm IK: put the wrist of side s ('L' / 'R') at (x, y, z); pole = direction the elbow should point. keep: hold the hand's model-space rotation.
const _a = [0, 0, 0], _b = [0, 0, 0], _q1 = new Float32Array(4), _q2 = new Float32Array(4), _q3 = new Float32Array(4), _hq = new Float32Array(4);
function reach(P, bind, s, x, y, z, w, pole, keep) {
  if (w <= 0.001) return; const u = B['arm' + s], f = B['fore' + s], h = B['hand' + s], c = PARENT[u]; chain(P, bind, h); const sx = X[u * 3], sy = X[u * 3 + 1], sz = X[u * 3 + 2], ex = X[f * 3], ey = X[f * 3 + 1], ez = X[f * 3 + 2], hx = X[h * 3], hy = X[h * 3 + 1], hz = X[h * 3 + 2];
  x = lerp(hx, x, w); y = lerp(hy, y, w); z = lerp(hz, z, w); const l1 = Math.hypot(ex - sx, ey - sy, ez - sz), l2 = Math.hypot(hx - ex, hy - ey, hz - ez); let dx = x - sx, dy = y - sy, dz = z - sz, d = Math.hypot(dx, dy, dz) || 1e-4; dx /= d; dy /= d; dz /= d; d = Math.min(d, (l1 + l2) * 0.995); const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), r = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // elbow direction: blend of where it is now and the pole, made perpendicular to the reach
  let px = lerp(ex - sx, pole[0] * l1, 0.75 * w), py = lerp(ey - sy, pole[1] * l1, 0.75 * w), pz = lerp(ez - sz, pole[2] * l1, 0.75 * w); const k = px * dx + py * dy + pz * dz; px -= dx * k; py -= dy * k; pz -= dz * k; const pl = Math.hypot(px, py, pz) || 1; const nx = sx + dx * a + px / pl * r, ny = sy + dy * a + py / pl * r, nz = sz + dz * a + pz / pl * r;
  for (let i = 0; i < 4; i++) _hq[i] = D[h * 4 + i]; _a[0] = ex - sx; _a[1] = ey - sy; _a[2] = ez - sz; _b[0] = nx - sx; _b[1] = ny - sy; _b[2] = nz - sz; fromTo(_q1, _a, _b); qmul(_q3, 0, _q1, 0, D, u * 4); qinvmul(P, u * 4, D, c * 4, _q3, 0);
  rot(_q1, 0, hx - ex, hy - ey, hz - ez, _a); _b[0] = sx + dx * d - nx; _b[1] = sy + dy * d - ny; _b[2] = sz + dz * d - nz; fromTo(_q2, _a, _b); qmul(T1, 0, _q2, 0, _q1, 0); qmul(T2, 0, T1, 0, D, f * 4); qinvmul(P, f * 4, _q3, 0, T2, 0);
  if (keep) qinvmul(P, h * 4, T2, 0, _hq, 0);
}

// One-shot actions: clip, moment of impact in the clip (s), end of the useful part, bones used while moving.
const ACT = { punch: ['cross', 0.24, 0.95, 0.42], punchL: ['jab', 0.2, 0.8, 0.42], swing: ['swing', 0.55, 1.35, 0.42], hit: ['hit', 0.1, 0.33, 0.3], pickup: ['pickup', 0.35, 0.83, 0.5], interact: ['interact', 0.7, 1.6, 0.5], wave: ['wave', 1.2, 2.5, 0.5], reload: ['reload', 0, 1.67, 0] };
const GAITS = ['stroll', 'walk', 'jog', 'run', 'sprint'];
const _e = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0), _m = new THREE.Matrix4(), _v = new THREE.Vector3();
let seq = 0; const phoneGeo = new THREE.BoxGeometry(0.036, 0.075, 0.009), phoneMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.35 });

const HOLD_L = [0.33, 1.16, 0.24], HOLD_R = [0.1, 1.36, 0.3];   // where the hands go when a small child is carried (model space); an owner may give its own as holdL / holdR
export class RiggedCharacter {
  constructor(look) {
    if (!B) setup(); const av = this.avatar = chooseAvatar(look), sx = this.sex = av.sex, bind = this.bind = av.bind || people.bind[sx]; this.look = look; this.rigged = true; av.users++; this.clips = av.clips || people.clips[sx];   // a child brings her own skeleton and clips
    if (av.bind && !av.invs) av.invs = av.bind.map(p => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    const s = this.scale = (look.height || av.height) / av.height; this.k = (look.height || av.height) / 1.78; this.hipY = bind[0][1] * s;
    const bones = this.bones = people.bones.map((n, i) => { const b = new THREE.Bone(); b.name = n; const p = PARENT[i], o = p < 0 ? [0, 0, 0] : bind[p]; b.position.set(bind[i][0] - o[0], bind[i][1] - o[1], bind[i][2] - o[2]); b.matrixAutoUpdate = false; b.updateMatrix(); return b; }); bones.forEach((b, i) => { if (PARENT[i] >= 0) bones[PARENT[i]].add(b); });
    if (look.headScale) bones[B.head].scale.setScalar(look.headScale); if (look.legScale) for (const b of [B.thighL, B.thighR]) bones[b].scale.set(1.08, look.legScale, 1.08); if (look.armScale) for (const b of [B.armL, B.armR]) bones[b].scale.set(look.armScale, 1.05, 1.05);   /* a baby: short, chubby limbs */   /* a small child's head is larger for her height than the model's */ this.skeleton = new THREE.Skeleton(bones, av.invs || invs[sx]); this.group = new THREE.Group(); this.root = new THREE.Group(); this.body = new THREE.Group(); const g = look.role ? 1 + clamp((look.build || 1) - 1.03, -0.12, 0.17) * 0.35 : 1; this.body.scale.set(s * g, s, s * g); this.group.add(this.root); this.root.add(this.body); this.body.add(bones[0]);
    this.lods = av.lods.map((geo, i) => { const m = new THREE.SkinnedMesh(geo, av.material); m.bind(this.skeleton, IDENT); m.boundingSphere = geo.boundingSphere.clone(); m.castShadow = m.receiveShadow = true; m.visible = i === 0; this.body.add(m); return m; }); this.lod = 0;
    // weapon / prop anchor in the right hand: arm along -Y, +Z up when the arm is raised to aim
    this.anchor = new THREE.Group(); this.anchor.name = 'handR'; bones[B.handR].add(this.anchor); this.placeAnchor();
    // animation parameters (set by the owner each frame)
    this.speed = 0; this.phase = Math.random() * TAU; this.crouch = 0; this.air = 0; this.aim = 0; this.aimPitch = 0; this.sit = 0; this.steer = 0; this.ko = 0; this.handsUp = 0; this.talk = 0; this.listen = 0; this.phone = 0; this.carry = 0; this.hold = 0; this.cling = 0; this.lean = 0; this.twoHand = 0; this.lookYaw = 0;
    this.action = null; this.actionT = 0; this.actionDur = 0; this.idleT = Math.random() * 10; this.onStep = null; this.flinch = 0; this.hitWas = 0; this.over = null; this.stoop = look.age === 'old' ? 1 : 0;
    this.seed = seq++; this.idleAlt = null; this.idleW = 0; this.idleNext = 4 + Math.random() * 12; this.fallT = -1; this.fallW = 0; this.upT = -1; this.tiltWas = 0; this.spin = 0; this.airT = 0; this.landT = 9; this.wasAir = false; this.pose = new Float32Array(HIP + 3); this.update(0.016, true);
  }
  // mesh currently drawn (owners toggle castShadow on it)
  get mesh() { return this.lods[this.lod]; }
  setLod(i) { i = Math.min(i, this.lods.length - 1); if (i === this.lod) return; const s = this.mesh.castShadow; this.mesh.visible = false; this.lod = i; this.mesh.visible = true; this.mesh.castShadow = s; }
  get handR() { return this.anchor; }
  get head() { return this.bones[B.head]; }
  bonePos(name, out) { const b = this.bones[B[name] ?? 0]; b.updateWorldMatrix(true, false); return out.setFromMatrixPosition(b.matrixWorld); }
  play(action, dur) {
    this.action = action; this.actionT = 0; this.actionDur = dur; const a = ACT[action]; if (!a) return; const clip = this.clips[a[0]]; if (!clip) return;
    if (action === 'reload') { this.over = { clip, t: 0, end: clip.dur, rate: clip.dur / dur, age: 0, action }; return; }
    const lead = Math.max(0.03, dur * a[3]), rate = clamp(a[1] / lead, 0.9, action === 'swing' ? 2 : 1.7); this.over = { clip, t: Math.max(0, a[1] - rate * lead), end: a[2], rate, age: 0, action, impact: a[1] };
  }
  dispose() { this.avatar.users--; this.skeleton.dispose(); }
  // The aim clip holds a pistol level: solve the hand-to-weapon rotation from it so the barrel points exactly forward.
  placeAnchor() {
    P1.fill(0); sample(P1, this.clips.aim, 0, 1, ALL); chain(P1, this.bind, B.handR); const q = new THREE.Quaternion(D[B.handR * 4], D[B.handR * 4 + 1], D[B.handR * 4 + 2], D[B.handR * 4 + 3]).invert(); this.anchor.quaternion.copy(q).multiply(_e.setFromAxisAngle(_ax, -Math.PI / 2)); this.anchor.position.copy(_v.set(0, -0.015, 0.02).applyQuaternion(q)); this.anchor.scale.setScalar(1 / this.scale);
  }

  update(dt, snap = false) {
    const C = this.clips, P = this.pose, bind = this.bind, list = this.lod && !this.anchor.children.length ? BODY : ALL, S = this.scale; this.idleT += dt; const sp = Math.max(0, this.speed), moving = sp > 0.15, sit = clamp01(this.sit), t = this.idleT + this.seed * 1.37;
    // ---- standing still ----
    if (sit < 1) {
      sample(P, C.idle, t, 1, list); this.idleNext -= dt; if (this.idleNext <= 0) { if (this.idleAlt) { this.idleAlt = null; this.idleNext = 6 + Math.random() * 14; } else { this.idleAlt = Math.random() < 0.6 ? C.idle2 : C.look; this.altT = 0; this.idleNext = this.idleAlt.dur - 0.5; this.altClip = this.idleAlt; } }
      if (this.altClip) { this.altT += dt; this.idleW = clamp01(this.idleW + (this.idleAlt ? dt : -dt) * 2); sample(P, this.altClip, this.altT, smoothstep(0, 1, this.idleW), list); if (!this.idleAlt && this.idleW <= 0) this.altClip = null; }
      const still = 1 - smoothstep(0.05, 0.6, sp); if (this.listen > 0) sample(P, C.listen, t, this.listen * still, list);
      if (this.talk > 0) sample(P, this.seed & 1 ? C.talk : C.talk2, t, this.talk * still, list); if (this.phone > 0) sample(P, C.phone, t, this.phone * still, list);
      // ---- walking and running: neighbouring gaits blended in phase, played at the rate that keeps the feet planted ----
      const cr = clamp01(this.crouch), prev = this.phase;
      if (moving) {
        const v = sp / S; let i = 0; while (i < GAITS.length - 2 && v > C[GAITS[i + 1]].speed) i++; if (this.stoop && i === 0 && v < 1.6) i = 0; const a = C[GAITS[i]], b = C[GAITS[i + 1]]; let k = clamp01((v - a.speed) / (b.speed - a.speed)); k = this.stoop && i === 0 ? k * 0.4 : k; const stride = lerp(a.speed * a.dur, b.speed * b.dur, k), cs = C.crouchwalk.speed * C.crouchwalk.dur;
        this.phase += v / lerp(stride, cs, cr) * TAU * dt; const u = ((this.phase / TAU) % 1 + 1) % 1, w = smoothstep(0.1, 0.65, sp);
        if (cr < 1) { sample(P1, a, u * a.dur, 1, list); sample(P1, b, u * b.dur, k, list); mixPose(P, P1, w, list, true); }
        if (this.onStep) { const h0 = Math.floor(prev / Math.PI), h1 = Math.floor(this.phase / Math.PI); if (h0 !== h1) this.onStep(); }
        if (cr > 0) { sample(P1, this.handsUp > 0.3 ? C.cower : C.crouch, t, 1, list); sample(P1, C.crouchwalk, u * C.crouchwalk.dur, w, list); mixPose(P, P1, cr, list, true); }
      } else if (cr > 0) sample(P, this.handsUp > 0.3 ? C.cower : C.crouch, t, cr, list);
      if (this.talk > 0 && still < 1) sample(P, C.talk, t, this.talk * (1 - still), ARMS, false); if (this.phone > 0 && still < 1) { sample(P, C.phone, t, this.phone * (1 - still), ARM_R, false); sample(P, C.phone, t, this.phone * (1 - still) * 0.6, HEADN, false); }
      // ---- jumping, falling, landing ----
      const air = clamp01(this.air); if (air > 0.3) { if (!this.wasAir) { this.wasAir = true; this.airT = 0; } this.airT += dt; } else if (this.wasAir) { this.wasAir = false; this.landT = this.airT > 0.3 ? 0 : 9; }
      if (air > 0) { const js = C.jumpstart, tt = 0.12 + this.airT * 1.6; sample(P1, js, tt, 1, list); sample(P1, C.air, this.airT, smoothstep(0.35, 0.6, this.airT), list); P1[HIP + 1] = Math.max(P1[HIP + 1], bind[0][1] - 0.04); mixPose(P, P1, smoothstep(0, 1, air), list, true); }
      if (this.landT < 1) { this.landT += dt; const w = (1 - smoothstep(0.12, 0.6, this.landT)) * (moving ? 0.35 : 0.75) * (1 - air); sample(P, C.land, 0.1 + this.landT * 1.5, w, list); }
      if (this.stoop || this.lean) { axisq(T2, 1, 0, 0, this.stoop * 0.07 + this.lean); const q = T2.slice(); turn(P, bind, B.spine, q); axisq(q, 1, 0, 0, this.stoop * 0.07); turn(P, bind, B.chest, q); axisq(q, 1, 0, 0, -this.stoop * 0.1); turn(P, bind, B.head, q); }
    }
    // ---- seated: driving pose with the hands on the wheel, or a relaxed passenger ----
    if (sit > 0) {
      const g = this.group.position, passenger = this.look.passenger || (!this.look.model && (g.x > 0.05 || g.z < -0.9)); sample(P1, passenger ? C.sit : C.drive, t, 1, list); if (passenger && this.talk > 0) sample(P1, C.talk, t, this.talk * 0.7, ARMS, false); P1[HIP] = 0; P1[HIP + 1] = bind[0][1]; P1[HIP + 2] = 0;
      if (!passenger && Math.abs(this.steer) > 0.01) this.wheel(P1); mixPose(P, P1, sit, list, true);
    }
    if (this.carry > 0) { reach(P, bind, 'L', 0.17, 1.08, 0.34, this.carry, POLE_L, false); reach(P, bind, 'R', -0.17, 1.08, 0.34, this.carry, POLE_R, false); }
    // holding a small child against the chest: one arm under her, the other round her back
    if (this.hold > 0) { const a = this.holdL || HOLD_L, b = this.holdR || HOLD_R; reach(P, bind, 'L', a[0], a[1], a[2], this.hold, POLE_L, false); reach(P, bind, 'R', b[0], b[1], b[2], this.hold, POLE_R, false); }
    // a carried child puts her arms up round the neck of whoever has her
    if (this.cling > 0) { const y = P[HIP + 1] + 0.42, z = P[HIP + 2] + 0.2; reach(P, bind, 'L', P[HIP] + 0.16, y, z, this.cling, UP_L, false); reach(P, bind, 'R', P[HIP] - 0.16, y, z, this.cling, UP_R, false); }
    if (this.handsUp > 0) { const w = smoothstep(0, 1, this.handsUp), y = P[HIP + 1] + (this.crouch > 0.5 ? 0.62 : 0.8), z = P[HIP + 2] + 0.16 + this.crouch * 0.12; reach(P, bind, 'L', P[HIP] + 0.33, y, z, w, UP_L, false); reach(P, bind, 'R', P[HIP] - 0.33, y, z, w, UP_R, false); }
    // ---- aiming ----
    if (this.aim > 0.001) this.aimPose(P, moving, list);
    if (this.anchor.children.length) sample(P, C.aim, 0, 1, FING_R, false);
    // ---- one-shot actions, layered over whatever the legs are doing ----
    if (this.action) { this.actionT += dt; if (this.actionT >= this.actionDur) this.action = null; }
    if (this.flinch > 0) { if (this.flinch > this.hitWas + 0.3 && !this.over && sit <= 0) this.over = { clip: C.hithead, t: 0.03, end: 0.43, rate: 1.1, age: 0, action: 'hit' }; this.hitWas = this.flinch; this.flinch = Math.max(0, this.flinch - dt * 4); } else this.hitWas = 0;
    const o = this.over; if (o) {
      o.t += dt * o.rate * (o.impact && o.t > o.impact + 0.08 ? 0.75 : 1); o.age += dt; const w = Math.min(smoothstep(0, 0.07, o.age), 1 - smoothstep(o.end - 0.28 * Math.min(1, o.end), o.end, o.t)); const legs = o.action === 'wave' ? 0 : 1 - smoothstep(0.2, 1.4, sp);
      if (o.action === 'wave') sample(P, o.clip, o.t, w, ARM_R, false); else { if (o.action !== 'reload') sample(P, o.clip, o.t, w * legs * (1 - sit) * (1 - this.crouch), LEGS(), true); this.upper(P, o.clip, o.t, w * (o.action === 'hit' ? 0.85 : 1), list); } if (o.t >= o.end) this.over = null;
    }
    this.falling(P, dt, list);
    if (Math.abs(this.lookYaw) > 0.01 && this.fallW < 0.1) { axisq(T2, 0, 1, 0, this.lookYaw * 0.35); const q = T2.slice(); turn(P, bind, B.neck, q); axisq(q, 0, 1, 0, this.lookYaw * 0.5); turn(P, bind, B.head, q); }
    if (this.phone > 0.4 && !this.phoneMesh) { const m = this.phoneMesh = new THREE.Mesh(phoneGeo, phoneMat); m.position.set(0.012, -0.085, 0.03); this.bones[B.handR].add(m); this.placePhone(m); } if (this.phoneMesh) this.phoneMesh.visible = this.phone > 0.4 && !this.lod;
    // ---- write the pose ----
    const bones = this.bones; for (let n = 0; n < list.length; n++) { const i = list[n], b = bones[i], j = i * 4; b.quaternion.set(P[j], P[j + 1], P[j + 2], P[j + 3]); if (i === 0) b.position.set(P[HIP], P[HIP + 1], P[HIP + 2]); b.updateMatrix(); b.matrixWorldNeedsUpdate = true; }
  }
  placePhone(m) { const h = B.handR, f = B.fR20, a = this.bind[h], b = this.bind[f]; m.position.set((b[0] - a[0]) * 0.85, (b[1] - a[1]) * 0.85, (b[2] - a[2]) * 0.85); const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), c = new THREE.Vector3(...this.bind[B.fR40]).sub(new THREE.Vector3(...this.bind[B.fR10])).normalize(), n = new THREE.Vector3().crossVectors(c, u).normalize(); if (n.x < 0) n.negate(); c.crossVectors(u, n); m.quaternion.setFromRotationMatrix(_m.makeBasis(c, u, n)); m.position.addScaledVector(n, 0.032); }
  // Upper body from a clip, keeping its facing in model space whatever the hips are doing.
  upper(P, clip, t, w, list) { if (w <= 0) return; const b = B.spine, bind = this.bind; P1.set(P); sample(P1, clip, t, 1, ALL, false); chain(P1, bind, b); for (let k = 0; k < 4; k++) _hq[k] = D[b * 4 + k]; chain(P, bind, PARENT[b]); qinvmul(P1, b * 4, D, PARENT[b] * 4, _hq, 0); mixPose(P, P1, w, UPPER, false); }
  aimPose(P, moving, list) {
    const w = clamp01(this.aim), bind = this.bind, C = this.clips, long = this.twoHand > 0.5, q = _q3b; P2 ||= new Float32Array(HIP + 3); if (!moving && this.crouch < 0.5) sample(P, C.aim, 0, w, LEGS(), true); P2.set(P); this.upper(P2, C.aim, 0, 1, list);
    // pitch shared by the back and the shoulders so the barrel follows the camera exactly; long guns turn the body side-on
    const pitch = clamp(this.aimPitch, -1.1, 1.1); if (long) { axisq(q, 0, 1, 0, -0.5); turn(P2, bind, B.spine, q); axisq(q, 0, 1, 0, 0.4); turn(P2, bind, B.head, q); } axisq(q, 1, 0, 0, -pitch * 0.35); turn(P2, bind, B.spine, q); turn(P2, bind, B.chest, q); axisq(q, 1, 0, 0, -pitch * 0.3);
    if (!long) { turn(P2, bind, B.clavL, q); turn(P2, bind, B.clavR, q); }
    else {
      chain(P2, bind, B.armR); const sx = X[B.armR * 3], sy = X[B.armR * 3 + 1], sz = X[B.armR * 3 + 2], cp = Math.cos(pitch), si = Math.sin(pitch), at = (f, u) => [sy + u * cp + f * si, sz + f * cp - u * si]; const h = B.handR; chain(P2, bind, h);
      axisq(q, 1, 0, 0, -pitch); chain(P1.fill(0) && (sample(P1, C.aim, 0, 1, ALL), P1), bind, h); qmul(_aimq, 0, q, 0, D, h * 4); const [ry, rz] = at(0.3, -0.05); reach(P2, bind, 'R', sx + 0.07, ry, rz, 1, POLE_R, false); chain(P2, bind, B.foreR); qinvmul(P2, h * 4, D, B.foreR * 4, _aimq, 0); const [ly, lz] = at(0.56, -0.07); reach(P2, bind, 'L', sx + 0.1, ly, lz, 1, POLE_L, false);
    }
    mixPose(P, P2, w, UPPER, false);
  }
  // hands follow the steering wheel round
  wheel(P) {
    const bind = this.bind; chain(P, bind, B.handL); const lx = X[B.handL * 3], ly = X[B.handL * 3 + 1], lz = X[B.handL * 3 + 2]; chain(P, bind, B.handR); const rx = X[B.handR * 3], ry = X[B.handR * 3 + 1], rz = X[B.handR * 3 + 2]; const cx = (lx + rx) / 2, cy = (ly + ry) / 2, cz = (lz + rz) / 2; axisq(_q3b, 0, 0.35, -0.937, clamp(this.steer, -1, 1) * 1.0);
    rot(_q3b, 0, lx - cx, ly - cy, lz - cz, _w); reach(P, bind, 'L', cx + _w[0], cy + _w[1], cz + _w[2], 1, POLE_L, false); rot(_q3b, 0, rx - cx, ry - cy, rz - cz, _w); reach(P, bind, 'R', cx + _w[0], cy + _w[1], cz + _w[2], 1, POLE_R, false);
  }
  // Owners knock a character down by tipping the group over (rotation.x up to 1.45, y + 0.18). Here that tilt is cancelled
  // and read as a cue: a motion-captured fall plays instead, then getting up when the tilt is released.
  falling(P, dt, list) {
    const rx = this.group.rotation.x, tilt = clamp01(Math.abs(rx) / 1.45), C = this.clips; if (this.root.rotation.x !== -rx) this.root.rotation.x = -rx; { const y = -0.18 * tilt; this.root.position.set(0, y * Math.cos(rx), -y * Math.sin(rx)); }
    if (tilt > 0.02 && this.fallT < 0 && this.upT < 0) { this.fallT = 0; this.back = rx > 0 ? Math.PI : 0; this.fallW = 0; }
    if (this.fallT < 0 && this.upT < 0) { this.tiltWas = tilt; return; } if (this.tiltWas - tilt > 0.5) { this.fallT = this.upT = -1; this.fallW = 0; this.spin = 0; this.body.rotation.y = 0; this.over = null; this.tiltWas = tilt; return; }
    if (this.fallT >= 0) { this.fallT += dt; this.fallW = clamp01(this.fallW + dt * 7); this.spin = lerp(this.spin, this.back, 1 - Math.exp(-9 * dt)); if (tilt < 0.97 && tilt < this.tiltWas - 1e-4) { this.upT = 0; this.downT = this.fallT; this.fallT = -1; } }
    if (this.upT >= 0) { this.upT += dt; const e = C.getup.dur / 1.5, k = this.speed > 0.6 && tilt < 0.05 ? 1 : 0; if (k) this.upT += dt * 0.6; sample(P1, C.fall, 0.25 + this.downT * 1.7, 1, list); sample(P1, C.getup, this.upT * 1.5, smoothstep(0, 0.22, this.upT), list); this.fallW = 1 - smoothstep(e - 0.3, e, this.upT); this.spin = this.back * (1 - smoothstep(e * 0.4, e, this.upT)); if (this.upT >= e) { this.upT = -1; this.fallW = 0; this.spin = 0; } }
    else sample(P1, C.fall, 0.25 + this.fallT * 1.7, 1, list);
    mixPose(P, P1, this.fallW, list, true); this.body.rotation.y = this.spin; this.tiltWas = tilt;
  }
}
let P2 = null, legs = null; const LEGS = () => legs || (legs = ALL.filter(i => !UPPER.includes(i)));
const POLE_L = [0.45, -0.85, -0.25], POLE_R = [-0.45, -0.85, -0.25], UP_L = [0.75, -0.65, 0.1], UP_R = [-0.75, -0.65, 0.1], _q3b = new Float32Array(4), _aimq = new Float32Array(4), _w = [0, 0, 0];
