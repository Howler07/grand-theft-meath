// Things lying about to be collected: coins and notes that fall out of what the player knocks over, the odd snack
// and box of rounds, and sliotars that have come to rest. They glow, bob and spin, drift towards the player when
// close, and are taken by walking or driving over them.
import * as THREE from 'three';
import { GROUPS } from '../physics/physics.js';
import { clamp } from '../core/util.js';

const MAX = 56;
const TYPES = {
  coin: { y: 0.3, spin: 5, life: 40, glow: 0xffd24a, r: 0.55 },
  cash: { y: 0.34, spin: 1.6, life: 45, glow: 0x6fe39a, r: 0.7 },
  health: { y: 0.42, spin: 1.2, life: 90, glow: 0x7ee0a8, r: 0.8 },
  ammo: { y: 0.36, spin: 1.2, life: 90, glow: 0xffb060, r: 0.8 },
  sliotar: { y: 0.09, spin: 0, life: 120, glow: 0xffffff, r: 0.45 },
};
const _v = new THREE.Vector3();

function buildModels() {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...o }); const G = {};
  const mesh = (geo, mat) => new THREE.Mesh(geo, mat);   // no shadows: the glow on the ground does that job, and they are many
  { const g = new THREE.Group(); g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.024, 16).rotateX(Math.PI / 2), std(0xf0c040, { metalness: 0.85, roughness: 0.28, emissive: 0x6a4a08, emissiveIntensity: 0.9 }))); G.coin = g; }
  { const g = new THREE.Group(); const m1 = std(0x4fae72, { roughness: 0.7, emissive: 0x16512c, emissiveIntensity: 0.8 }), m2 = std(0xe9e4d2, { roughness: 0.8, emissive: 0x55534a, emissiveIntensity: 0.5 }); const wad = mesh(new THREE.BoxGeometry(0.3, 0.04, 0.15), m1), band = mesh(new THREE.BoxGeometry(0.05, 0.05, 0.158), m2); g.add(wad, band); g.rotation.x = 0.5; const o = new THREE.Group(); o.add(g); G.cash = o; }
  { const g = new THREE.Group(); const w = std(0xf4f4f0, { emissive: 0x555555, emissiveIntensity: 0.5 }), gr = std(0x2fae5c, { emissive: 0x0f5f2c, emissiveIntensity: 1 }); g.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.12), w)); const a = mesh(new THREE.BoxGeometry(0.15, 0.05, 0.13), gr), b = mesh(new THREE.BoxGeometry(0.05, 0.15, 0.13), gr); g.add(a, b); const h = mesh(new THREE.BoxGeometry(0.12, 0.03, 0.03), w); h.position.y = 0.115; g.add(h); G.health = g; }
  { const g = new THREE.Group(); const d = std(0x2f3b2c, { roughness: 0.7, emissive: 0x141a12, emissiveIntensity: 0.8 }), br = std(0xd9a441, { metalness: 0.8, roughness: 0.3, emissive: 0x5a3c08, emissiveIntensity: 0.8 }); g.add(mesh(new THREE.BoxGeometry(0.3, 0.16, 0.16), d)); for (let i = -2; i <= 2; i++) { const c = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 8), br); c.position.set(i * 0.05, 0.1, 0); g.add(c); } G.ammo = g; }
  { const g = new THREE.Group(); g.add(mesh(new THREE.SphereGeometry(0.06, 12, 9), std(0xf4f1e6, { roughness: 0.55, emissive: 0x77746a, emissiveIntensity: 0.5 }))); G.sliotar = g; }
  return G;
}

export class Pickups {
  constructor(game) {
    this.game = game; this.items = []; this.live = 0; this.streak = 0; this.streakT = 0; this.soundT = 0; this.models = buildModels();
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'), gr = c.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(cv); this.glowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.glowMats = {};
    for (const k in TYPES) this.glowMats[k] = new THREE.MeshBasicMaterial({ map: this.glowTex, color: TYPES[k].glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.haloMats = {}; for (const k in TYPES) this.haloMats[k] = new THREE.SpriteMaterial({ map: this.glowTex, color: TYPES[k].glow, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: true });
  }
  make() { const group = new THREE.Group(), glow = new THREE.Mesh(this.glowGeo, this.glowMats.coin), halo = new THREE.Sprite(this.haloMats.coin); glow.renderOrder = 2; group.add(glow, halo); group.visible = false; this.game.scene.add(group); const it = { on: false, group, glow, halo, model: null, kinds: {}, gy: 0, type: '', value: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, rest: false, ph: Math.random() * 6 }; this.items.push(it); return it; }
  // value: euro for coin and cash, points for health, rounds for ammo. vx, vz: how it is thrown out.
  spawn(type, x, z, value = 1, vx = 0, vz = 0, still = false) {
    const T = TYPES[type]; if (!T) return null; let it = null, oldest = null; for (const q of this.items) { if (!q.on) { it = q; break; } if (!oldest || q.t > oldest.t) oldest = q; }
    if (!it) it = this.items.length < MAX ? this.make() : oldest; if (!it) return null;
    // do not throw it through a wall
    const sp = Math.hypot(vx, vz); if (sp > 0.2) { const h = this.game.physics.castRay(x, 0.5, z, vx / sp, 0, vz / sp, sp * 0.8 + 0.4, GROUPS.qSight); if (h) { const k = Math.max(0, h.toi - 0.4) / (sp * 0.8 + 0.4); vx *= k; vz *= k; } }
    if (it.model) it.model.visible = false; it.model = it.kinds[type] || (it.kinds[type] = it.group.add(this.models[type].clone()).children.at(-1)); it.model.visible = true; it.gy = this.ground(x, z); it.glow.material = this.glowMats[type]; it.halo.material = this.haloMats[type]; const s = T.r * 2; it.glow.scale.set(s, 1, s); it.halo.scale.set(T.r * 1.5, T.r * 1.5, 1);
    it.on = true; it.type = type; it.value = value; it.x = x; it.z = z; it.y = still ? T.y : 0.5; it.vx = vx; it.vz = vz; it.vy = still ? 0 : 3 + Math.random() * 1.5; it.t = 0; it.rest = !!still; it.group.visible = true; it.group.position.set(x, it.gy, z); return it;
  }
  ground(x, z) { const h = this.game.physics.castRay(x, 1.5, z, 0, -1, 0, 2.5, GROUPS.qWheel); return h ? Math.max(0, 1.5 - h.toi) : 0; }
  // a little shower of coins and notes worth about `total` euro
  burst(x, z, total, vx = 0, vz = 0) { let left = Math.max(1, Math.round(total)), n = 0; while (left > 0 && n < 6) { const v = left >= 20 && Math.random() < 0.6 ? 20 : left >= 10 && Math.random() < 0.6 ? 10 : left >= 5 ? 5 : left >= 2 ? 2 : 1; left -= v; n++; const a = Math.random() * 6.283, s = 1 + Math.random() * 2; this.spawn(v >= 5 ? 'cash' : 'coin', x, z, v, vx + Math.sin(a) * s, vz + Math.cos(a) * s); } }
  clear() { for (const it of this.items) { it.on = false; it.group.visible = false; } this.live = 0; }
  take(it) {
    const g = this.game, p = g.player, ui = g.ui, cb = g.combat;
    if (it.type === 'coin' || it.type === 'cash') { g.profile.money += it.value; ui.cashPop?.(`+€${it.value}`); const S = g.profile.stats; S.found = (S.found || 0) + it.value; this.streak = this.streakT > 0 ? Math.min(12, this.streak + 1) : 0; this.streakT = 1.2; if (this.soundT <= 0) { this.soundT = 0.05; g.audio.playOneShot(it.type === 'cash' ? 'cash' : 'coin', { volume: it.type === 'cash' ? 0.4 : 0.5, pitch: 1 + this.streak * 0.05 }); } }
    else if (it.type === 'health') { if (p.health >= 100) return false; p.heal(it.value); ui.cashPop?.(`+${it.value} health`); g.audio.playOneShot('pickup', { volume: 0.5 }); }
    else if (it.type === 'ammo') { const id = cb && !cb.weapon.melee && !cb.weapon.thrown && !cb.weapon.endless ? cb.current : cb?.has('pistol') ? 'pistol' : cb?.has('smg') ? 'smg' : cb?.has('shotgun') ? 'shotgun' : null; if (!id) return false; cb.give(id, it.value, true); ui.cashPop?.(`+${it.value} rounds`, 'gold'); g.audio.playOneShot('reload', { volume: 0.4 }); }
    else if (it.type === 'sliotar') { const a = cb?.ammo.sliotar; if (!a || !cb.has('sliotar') || a.clip >= 12) return false; a.clip++; g.audio.playOneShot('pickup', { volume: 0.3, pitch: 1.3 }); }
    return true;
  }
  update(dt) {
    const g = this.game, p = g.player; if (!p) return; this.soundT -= dt; this.streakT -= dt; let live = 0;
    const car = p.state === 'driving' && p.vehicle ? p.vehicle : null, px = car ? car.x : p.x, pz = car ? car.z : p.z, reach = car ? 2.3 : 0.95, pull = car ? 4.2 : 3, alive = p.state === 'foot' || p.state === 'driving', time = g.time;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]; if (!it.on) continue; live++; const T = TYPES[it.type]; it.t += dt;
      if (!it.rest) { it.vy -= 12 * dt; it.x += it.vx * dt; it.z += it.vz * dt; it.y += it.vy * dt; if (it.y <= T.y && it.vy < 0) { it.y = T.y; if (it.vy < -2.5) { it.vy *= -0.35; it.vx *= 0.5; it.vz *= 0.5; } else { it.rest = true; it.vx = it.vz = it.vy = 0; it.gy = this.ground(it.x, it.z); } } }
      const dx = px - it.x, dz = pz - it.z, d2 = dx * dx + dz * dz;
      if (alive && it.t > 0.45 && d2 < pull * pull) {
        const d = Math.sqrt(d2) || 1;
        if (d < reach) { if (this.take(it)) { it.on = false; it.group.visible = false; if (g.fx) for (let k = 0; k < 5; k++) g.fx.sparks.emit(it.x, it.y + 0.1, it.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.35, 0.07, 0, 1, 0.9, 0.5, 0.9, 3, 1); continue; } }
        else if (it.rest && (it.type === 'coin' || it.type === 'cash' || (it.type === 'sliotar' && g.combat?.ammo.sliotar.clip < 12))) { const k = (1 - d / pull) * 9 * dt; it.x += dx / d * k; it.z += dz / d * k; }
      }
      if (it.t > T.life || d2 > 160 * 160) { it.on = false; it.group.visible = false; continue; }
      const bob = it.rest && T.spin ? Math.sin(time * 3 + it.ph) * 0.05 : 0, o = it.group; o.position.set(it.x, it.gy, it.z); it.model.position.y = it.y + bob; if (T.spin) it.model.rotation.y = time * T.spin + it.ph; it.halo.position.y = it.y + bob;
      const left = T.life - it.t; o.visible = left > 5 || Math.floor(time * 8) % 2 === 0; const gs = T.r * 2 * (1 + Math.sin(time * 4 + it.ph) * 0.12); it.glow.scale.set(gs, 1, gs); it.glow.position.y = 0.03 + (d2 < 900 ? 0 : 0.02);
    }
    this.live = live;
  }
}
