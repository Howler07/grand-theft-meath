// Weapon definitions and the models held in a character's right hand. All fictional makes, modelled for this game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const WEAPONS = {
  fists: { id: 'fists', name: 'Fists', melee: true, dmg: 15, reach: 1.3, rate: 0.4, anims: ['punch', 'punchL'], animT: 0.36 },
  hurley: { id: 'hurley', name: 'Hurley', melee: true, dmg: 36, reach: 1.95, rate: 0.62, anims: ['swing'], animT: 0.5 },
  pistol: { id: 'pistol', name: 'Corrib 9', clip: 12, dmg: 30, rate: 0.19, auto: false, spread: 0.012, recoil: 0.02, range: 90, sound: 'gun_pistol', reload: 1.25, price: 450, ammoPrice: 60, ammoPack: 36, pellets: 1 },
  smg: { id: 'smg', name: 'Lagan K7', clip: 30, dmg: 18, rate: 0.085, auto: true, spread: 0.03, recoil: 0.011, range: 70, sound: 'gun_smg', reload: 1.7, price: 1100, ammoPrice: 90, ammoPack: 90, twoHand: true, pellets: 1 },
  // a hurling ball struck off the hurley: knocks people and street furniture over, bounces, and can be picked up again
  sliotar: { id: 'sliotar', name: 'Sliotar', thrown: true, clip: 12, dmg: 38, rate: 0.75, speed: 42, anims: ['swing'], animT: 0.5, ammoPrice: 15, ammoPack: 6 },
  // a length of waste pipe that fires potatoes: a slow, heavy lob that flattens people, dents cars and bursts where it
  // lands. Harmless enough that nobody rings Meath Patrol over the noise, and it never runs out: this is Meath.
  spudgun: { id: 'spudgun', name: 'Spud Gun', launch: true, endless: true, clip: 4, dmg: 55, rate: 0.7, speed: 30, spread: 0.01, recoil: 0.045, reload: 1.9, sound: 'spud_thump', twoHand: true, pellets: 1 },
  shotgun: { id: 'shotgun', name: 'Slaney Twelve', clip: 6, dmg: 13, rate: 0.85, auto: false, spread: 0.075, recoil: 0.06, range: 36, sound: 'gun_shotgun', reload: 2.2, price: 1500, ammoPrice: 80, ammoPack: 18, twoHand: true, pellets: 8 },
};
export const WEAPON_ORDER = ['fists', 'hurley', 'pistol', 'smg', 'shotgun', 'sliotar', 'spudgun'];

const M = {
  ash: new THREE.MeshStandardMaterial({ color: 0xd9c08a, roughness: 0.7 }), tape: new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.9 }),
  pipe: new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.55 }), collar: new THREE.MeshStandardMaterial({ color: 0xc9682a, roughness: 0.6 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.45, metalness: 0.7 }), poly: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.8 }), wood: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.6 }),
};
const box = (g, m, w, h, d, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };

// The modelled weapons (tools/blender/build_weapons.py): assets/models/weapons/<id>.glb, muzzle along -Y, top +Z, origin at the right hand's grip.
// PLACE puts that grip in the hand: [y, z, tilt]. The barrel then lies where the aiming code expects it, a little above the fist.
const MODELS = {}, PLACE = { pistol: [-0.07, 0.034, 0], smg: [-0.07, 0.028, 0], shotgun: [-0.07, 0.039, 0], spudgun: [-0.07, 0.005, 0], hurley: [-0.07, 0.02, -0.95] };
let loading = null;
// Resolves when the models are in memory. Never rejects: a weapon whose file is missing keeps its simple stand-in.
export function loadWeaponModels(renderer) {
  return loading || (loading = (async () => {
    const loader = new GLTFLoader();
    await Promise.all([...Object.keys(PLACE), 'sliotar'].map(async id => {
      try { const g = await loader.loadAsync(`./assets/models/weapons/${id}.glb`); g.scene.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.frustumCulled = false; for (const t of [o.material.map, o.material.normalMap, o.material.roughnessMap, o.material.metalnessMap]) if (t) renderer?.initTexture(t); }); MODELS[id] = g.scene; }
      catch (e) { console.warn('Weapon model missing, using the simple one:', id, e); }
    }));
  })());
}
export const weaponModel = id => MODELS[id] || null;

// Hand space: the arm runs along -Y, +Z is "up" when the arm is raised to aim.
export function weaponMesh(id) {
  const g = new THREE.Group();
  { const key = id === 'sliotar' ? 'hurley' : id, m = MODELS[key], pl = PLACE[key]; if (m && pl) { const c = m.clone(); c.position.set(0, pl[0], pl[1]); c.rotation.x = pl[2]; g.add(c); return g; } }
  if (id === 'hurley' || id === 'sliotar') {
    const s = new THREE.Group(); box(s, M.tape, 0.03, 0.2, 0.034, 0, -0.02, 0); box(s, M.ash, 0.028, 0.5, 0.036, 0, -0.36, 0); box(s, M.ash, 0.022, 0.2, 0.085, 0, -0.69, 0.012); box(s, M.ash, 0.02, 0.1, 0.12, 0, -0.82, 0.02); s.rotation.x = -0.95; s.position.set(0, -0.07, 0.02); g.add(s);
  } else if (id === 'pistol') {
    box(g, M.steel, 0.028, 0.19, 0.036, 0, -0.14, 0.075); box(g, M.poly, 0.03, 0.05, 0.11, 0, -0.07, 0.03).rotation.x = 0.2; box(g, M.poly, 0.02, 0.05, 0.012, 0, -0.12, 0.045);
  } else if (id === 'smg') {
    box(g, M.steel, 0.045, 0.34, 0.06, 0, -0.17, 0.085); box(g, M.poly, 0.034, 0.05, 0.11, 0, -0.07, 0.03).rotation.x = 0.2; box(g, M.poly, 0.03, 0.045, 0.2, 0, -0.2, -0.02); box(g, M.steel, 0.022, 0.12, 0.022, 0, -0.4, 0.09); box(g, M.poly, 0.03, 0.2, 0.04, 0, 0.1, 0.07);
  } else if (id === 'shotgun') {
    box(g, M.steel, 0.036, 0.62, 0.04, 0, -0.38, 0.085); box(g, M.wood, 0.045, 0.2, 0.05, 0, -0.36, 0.05); box(g, M.wood, 0.04, 0.3, 0.075, 0, 0.12, 0.055).rotation.x = -0.12; box(g, M.wood, 0.034, 0.05, 0.1, 0, -0.07, 0.03).rotation.x = 0.2;
  } else if (id === 'spudgun') {
    const cyl = (m, r, h, y, z) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), m); b.position.set(0, y, z); b.castShadow = true; g.add(b); return b; };
    cyl(M.pipe, 0.03, 0.62, -0.42, 0.085); cyl(M.collar, 0.036, 0.05, -0.12, 0.085); cyl(M.pipe, 0.05, 0.24, 0.02, 0.085); cyl(M.collar, 0.054, 0.04, 0.15, 0.085); cyl(M.collar, 0.034, 0.03, -0.72, 0.085);
    box(g, M.poly, 0.034, 0.05, 0.11, 0, -0.07, 0.03).rotation.x = 0.2; box(g, M.poly, 0.03, 0.045, 0.1, 0, -0.34, 0.035);
  }
  g.traverse(o => { o.frustumCulled = false; });
  return g;
}

// Short-lived bullet streaks.
export class Tracers {
  constructor(scene, n = 14) {
    this.items = []; for (let i = 0; i < n; i++) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)); const mat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }); const l = new THREE.Line(geo, mat); l.frustumCulled = false; l.visible = false; scene.add(l); this.items.push({ l, t: 0 }); } this.k = 0;
  }
  fire(ax, ay, az, bx, by, bz) { const it = this.items[this.k]; this.k = (this.k + 1) % this.items.length; const p = it.l.geometry.attributes.position; p.setXYZ(0, ax, ay, az); p.setXYZ(1, bx, by, bz); p.needsUpdate = true; it.t = 0.07; it.l.visible = true; it.l.material.opacity = 0.9; }
  update(dt) { for (const it of this.items) if (it.t > 0) { it.t -= dt; it.l.material.opacity = Math.max(0, it.t / 0.07) * 0.9; if (it.t <= 0) it.l.visible = false; } }
}

// Struck sliotars: a few pooled balls on simple ballistics. `hit(ball, info)` decides what a contact does and returns
// true when the ball should carry on (it has already been reflected), false when it is spent.
const BALL_G = 7.5;
export class Balls {
  constructor(game, n = 8) {
    this.game = game; this.items = []; const geo = new THREE.SphereGeometry(0.055, 10, 8), mat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.55, emissive: 0x55524a, emissiveIntensity: 0.35 }); this.mat = mat; this.spud = new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 0.9 });
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.castShadow = true; game.scene.add(m); this.items.push({ m, on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, bounces: 0, trail: 0 }); } this.k = 0; this.live = 0;
  }
  // w: the weapon it came from (a sliotar when left out); a potato is bigger, browner and tumbles
  launch(x, y, z, vx, vy, vz, w = null) { const b = this.items[this.k]; this.k = (this.k + 1) % this.items.length; b.on = true; b.x = x; b.y = y; b.z = z; b.vx = vx; b.vy = vy; b.vz = vz; b.t = 0; b.bounces = 0; b.w = w; const spud = !!(w && w.launch); b.m.material = spud ? this.spud : this.mat; if (spud) b.m.scale.set(1.9, 1.35, 1.4); else b.m.scale.set(1, 1, 1); b.m.visible = true; b.m.position.set(x, y, z); return b; }
  clear() { for (const b of this.items) { b.on = false; b.m.visible = false; } }
  update(dt, onHit, onRest) {
    const g = this.game; let live = 0;
    for (const b of this.items) {
      if (!b.on) continue; live++; b.t += dt; b.vy -= BALL_G * dt; const sp = Math.hypot(b.vx, b.vy, b.vz), d = sp * dt;
      if (d > 1e-5) {
        const dx = b.vx / sp, dy = b.vy / sp, dz = b.vz / sp; const info = onHit(b, dx, dy, dz, d, sp);
        if (info === false) { b.on = false; b.m.visible = false; continue; }
        if (info && info.t !== undefined) { // bounced: the callback has set the new velocity
          b.x += dx * info.t; b.y += dy * info.t; b.z += dz * info.t; b.bounces++;
        } else { b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; }
      }
      if (b.y < 0.06) { b.y = 0.06; if (b.vy < 0) { b.vy = -b.vy * 0.45; b.vx *= 0.7; b.vz *= 0.7; b.bounces++; if (Math.abs(b.vy) > 1.2) g.audio.playOneShot('ball_bounce', { position: b.m.position, volume: Math.min(0.6, Math.abs(b.vy) * 0.08) }); if (Math.abs(b.vy) < 0.7) b.vy = 0; } }
      if (b.y <= 0.07 && b.vy === 0) { const k = Math.exp(-1.6 * dt); b.vx *= k; b.vz *= k; }
      b.m.position.set(b.x, b.y, b.z); if (b.w && b.w.launch) { b.m.rotation.x += dt * 11; b.m.rotation.z += dt * 7; }
      if (b.t > 0.03 && sp > 14 && g.fx) { b.trail -= dt; if (b.trail <= 0) { b.trail = 0.012; g.fx.smoke.emit(b.x, b.y, b.z, 0, 0, 0, 0.22, 0.09, -0.3, 1, 1, 0.95, 0.35, 0, 0); } }
      if (b.t > 9 || (b.y <= 0.07 && Math.hypot(b.vx, b.vz) < 0.6 && b.vy === 0) || b.bounces > 7) { b.on = false; b.m.visible = false; onRest?.(b); }
    }
    this.live = live;
  }
}
