// Lock-ups you can buy: three-bay garages that stand on real clear ground in the town. Until one is yours its shutters are down
// and there is a board outside. Once bought, a shutter rolls up as you come to it, three more cars can be registered to you, there
// is a bench for repairs and parts, and with the shutters down nobody looking for you can see in: sit tight and they give up.
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { clamp, damp, fmtMoney } from '../core/util.js';

// centre, the way the shutters face, metres from the front to the road's edge (tools/find_clear.mjs)
export const LOTS = [
  { id: 'athlumney', name: 'the Athlumney lock-up', x: 859.3, z: 430.3, h: 1.038, gap: 3, price: 6500, wall: 'renderWall', tint: 0xcfc9b8 },
  { id: 'proudstown', name: 'the Proudstown Road lock-up', x: 313.6, z: -712.7, h: -1.507, gap: 3, price: 9000, wall: 'brickWall', tint: 0xffffff },
  { id: 'leighsbrook', name: 'the Leighsbrook Lane lock-up', x: -185.5, z: 367.5, h: -2.11, gap: 7, price: 14000, wall: 'stone', tint: 0xffffff },
];
const W = 12.4, D = 8, H = 3.15, BAYS = [-4, 0, 4], DW = 3.2, DH = 2.5, T = 0.22, SPACES = 3, LIE_LOW = 7;

// boxes gathered into one geometry, with textures laid out in metres
class Boxes {
  constructor(m) { this.m = m; this.p = []; this.n = []; this.t = []; this.i = []; }
  box(x0, x1, y0, y1, z0, z1) {
    const q = (a, b, c, d, n, uv) => { const k = this.p.length / 3; for (const v of [a, b, c, d]) { this.p.push(...v); this.n.push(...n); } for (const v of uv) this.t.push(v / this.m); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [-z1, y0, -z0, y0, -z0, y1, -z1, y1]); q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [z0, y0, z1, y0, z1, y1, z0, y1]);
    q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [x0, -z1, x1, -z1, x1, -z0, x0, -z0]); q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [x0, z0, x1, z0, x1, z1, x0, z1]);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [x0, y0, x1, y0, x1, y1, x0, y1]); q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [-x1, y0, -x0, y0, -x0, y1, -x1, y1]); return this;
  }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2)); g.setIndex(this.i); return g; }
}
export { Boxes };

function board(lines, bg = '#f3f1e8', ink = '#17321f') {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 320; const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 512, 320); g.fillStyle = ink; g.fillRect(0, 0, 512, 84); g.textAlign = 'center'; g.fillStyle = bg; g.font = 'bold 58px Arial'; g.fillText(lines[0], 256, 62); g.fillStyle = ink; g.font = 'bold 36px Arial'; lines.slice(1).forEach((t, i) => g.fillText(t, 256, 150 + i * 58, 480));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

class LockUp {
  constructor(sys, lot) { this.sys = sys; this.lot = lot; this.s = Math.sin(lot.h); this.c = Math.cos(lot.h); this.open = [0, 0, 0]; this.quiet = 0; this.owned = false; this.build(); }
  local(x, z, o) { const dx = x - this.lot.x, dz = z - this.lot.z; o.u = dx * this.c - dz * this.s; o.f = dx * this.s + dz * this.c; return o; }
  world(u, f) { return { x: this.lot.x + u * this.c + f * this.s, z: this.lot.z - u * this.s + f * this.c }; }
  build() {
    const g = this.sys.game, M = this.sys.mats(this.lot), grp = this.grp = new THREE.Group(), lot = this.lot; grp.position.set(lot.x, 0, lot.z); grp.rotation.y = lot.h;
    const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; grp.add(m); return m; }, w = W / 2, d = D / 2, solids = [], wall = new Boxes(M.m), inner = new Boxes(M.m);
    const put = (...b) => { wall.box(...b); solids.push(b); };
    put(-w, -w + T, 0, H, -d, d); put(w - T, w, 0, H, -d, d); put(-w + T, w - T, 0, H, -d, -d + T);
    let u = -w + T; for (const b of BAYS) { put(u, b - DW / 2, 0, DH, d - T, d); u = b + DW / 2; } put(u, w - T, 0, DH, d - T, d); put(-w + T, w - T, DH, H, d - T, d);
    add(wall.build(), M.wall); inner.box(-w + T, w - T, 0, H - 0.02, -d + T, -d + T + 0.012).box(-w + T, -w + T + 0.012, 0, H - 0.02, -d + T, d - T).box(w - T - 0.012, w - T, 0, H - 0.02, -d + T, d - T); add(inner.build(), M.inner, false);
    const roof = new Boxes(2.4); roof.box(-w - 0.18, w + 0.18, H - 0.02, H + 0.1, -d - 0.2, d + 0.25); solids.push([-w, w, H, H + 0.1, -d, d]); add(roof.build(), M.roof);
    const fl = new Boxes(4); fl.box(-w + T, w - T, -0.1, 0.022, -d + T, d); fl.box(-w, w, -0.1, 0.014, d, d + lot.gap - 1.9); add(fl.build(), M.floor, false);
    // strip lights, a bench with a vice, shelves, tyres and a drum
    const lamp = new Boxes(1); for (const b of BAYS) lamp.box(b - 0.6, b + 0.6, H - 0.12, H - 0.06, -0.9, -0.76); add(lamp.build(), M.lamp, false);
    const wood = new Boxes(1.2); wood.box(-w + 0.35, -w + 3, 0.86, 0.93, -d + 0.25, -d + 0.85); for (const x of [-w + 0.42, -w + 2.86]) for (const z of [-d + 0.32, -d + 0.72]) wood.box(x, x + 0.08, 0, 0.86, z, z + 0.08); for (const y of [1.45, 1.95]) wood.box(-w + 0.35, -w + 3, y, y + 0.04, -d + 0.24, -d + 0.55); add(wood.build(), M.wood);
    const bits = new Boxes(1); [[0.5, 0.8, 0.22], [0.9, 1.05, 0.3], [1.2, 1.55, 0.18], [1.7, 1.85, 0.26], [2.1, 2.5, 0.2]].forEach(([a, b, h], i) => bits.box(-w + 0.35 + a, -w + 0.35 + b, (i % 2 ? 1.99 : 1.49), (i % 2 ? 1.99 : 1.49) + h, -d + 0.28, -d + 0.5)); bits.box(-w + 1.1, -w + 1.28, 0.93, 1.12, -d + 0.6, -d + 0.86).box(-w + 1.9, -w + 2.4, 0.93, 1.13, -d + 0.35, -d + 0.62); add(bits.build(), M.red);
    for (let i = 0; i < 4; i++) { const t = add(new THREE.TorusGeometry(0.24, 0.1, 10, 22), M.rubber); t.rotation.x = Math.PI / 2; t.position.set(w - 0.7, 0.12 + i * 0.2, -d + 0.65); } const drum = add(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 18), M.blue); drum.position.set(w - 1.5, 0.44, -d + 0.6); solids.push([w - 1.05, w - 0.35, 0, 0.85, -d + 0.3, -d + 1], [-w + 0.35, -w + 3, 0, 0.95, -d + 0.25, -d + 0.85]);
    // shutters: ribbed, hung from the top and drawn up
    const sl = new Boxes(1); for (let y = 0; y < DH; y += 0.125) sl.box(-DW / 2, DW / 2, -y - 0.118, -y, -0.02 - (Math.round(y / 0.125) % 2) * 0.012, 0.015); const sg = sl.build(); this.shut = BAYS.map(b => { const m = add(sg, M.shutter); m.position.set(b, DH, d - 0.12); return m; });
    const pole = add(new THREE.CylinderGeometry(0.045, 0.045, 2.3, 8), M.pole); pole.position.set(w - 0.4, 1.15, d + 0.9); this.sign = add(new THREE.BoxGeometry(1.5, 0.94, 0.05), [M.pole, M.pole, M.pole, M.pole, new THREE.MeshStandardMaterial({ roughness: 0.6 }), M.pole]); this.sign.position.set(w - 0.4, 1.95, d + 0.96);
    this.sale = board(['FOR SALE', 'Lock-up, three bays', fmtMoney(lot.price), 'Power and shutters']); this.mine = board(['PRIVATE', 'Shutters in use', 'Do not block']);
    g.scene.add(grp); grp.updateMatrixWorld(true);
    const P = g.physics.world, body = this.body = P.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lot.x, 0, lot.z).setRotation({ x: 0, y: Math.sin(lot.h / 2), z: 0, w: Math.cos(lot.h / 2) })), col = b => P.createCollider(RAPIER.ColliderDesc.cuboid((b[1] - b[0]) / 2, (b[3] - b[2]) / 2, (b[5] - b[4]) / 2).setTranslation((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2).setCollisionGroups(GROUPS.static).setFriction(0.4), body);
    for (const b of solids) col(b); this.doors = BAYS.map(b => col([b - DW / 2, b + DW / 2, 0, DH, d - 0.16, d - 0.04])); this.buyAt = this.world(w - 0.4, d + 1.9);
  }
  own(on) { this.owned = on; const m = this.sign.material[4]; m.map = on ? this.mine : this.sale; m.needsUpdate = true; }
  update(dt) {
    const g = this.sys.game, p = g.player, d2 = (p.x - this.lot.x) ** 2 + (p.z - this.lot.z) ** 2; this.grp.visible = d2 < 420 * 420; if (d2 > 60 * 60 && this.open.every(o => o === 0)) return;
    const L = this.local(p.x, p.z, this.L || (this.L = {})), inside = Math.abs(L.u) < W / 2 - 0.2 && L.f < D / 2 - 0.3 && L.f > -D / 2, deep = inside && L.f < D / 2 - 2.4, hot = g.police.level > 0; let shut = true;
    for (let i = 0; i < 3; i++) {
      let want = this.owned && Math.abs(L.u - BAYS[i]) < 2.3 && L.f > -1.5 && L.f < D / 2 + 9.5 && !(deep && (hot || p.state === 'foot' && L.f < D / 2 - 3)); if (!want && this.open[i] > 0) for (const v of g.vehicles.list) { this.local(v.x, v.z, this.V || (this.V = {})); if (Math.abs(this.V.u - BAYS[i]) < 2.4 && Math.abs(this.V.f - D / 2) < v.spec.len / 2 + 0.25) { want = true; break; } }
      const o = this.open[i], to = clamp(o + (want ? 1 : -1) * dt / 1.3, 0, 1); if (to !== o) { if (o === 0 || o === 1) g.audio.playOneShot('door_open', { position: { x: this.lot.x, y: 1.5, z: this.lot.z }, volume: 0.9, pitch: 0.5 }); this.open[i] = to; this.shut[i].scale.y = Math.max(0.05, 1 - to * 0.95); this.shut[i].updateMatrixWorld(); this.doors[i].setEnabled(to < 0.55); } if (to > 0.05) shut = false;
    }
    this.sys.hidden = inside && shut;
    if (!this.owned) { if (p.state === 'foot' && Math.hypot(p.x - this.buyAt.x, p.z - this.buyAt.z) < 2.2 && g.activities.prompt(`E Buy ${this.lot.name}, ${fmtMoney(this.lot.price)}`)) this.sys.buy(this); return; }
    if (hot && this.sys.hidden && !g.police.seen) { this.quiet += dt; if (!g.hud.prompt) g.hud.prompt = 'Shutters down. Sit tight.'; if (this.quiet > LIE_LOW) { this.quiet = 0; g.police.clear(false); } } else this.quiet = 0;
    if (inside && !hot && !g.activities.job && !g.missions?.active) { const v = p.state === 'driving' ? p.vehicle : null; if (v ? Math.abs(v.speed) < 0.5 && L.f < D / 2 - 2 : L.u < -W / 2 + 3.4 && L.f < -D / 2 + 1.9) { const c = v || this.sys.nearest(this); if (c && g.activities.prompt(`E Bench: ${c.name}`)) g.garage.workshop(c, {}); } }
  }
}

export class Properties {
  constructor(game) { this.game = game; this.list = null; this.hidden = false; }
  mats(lot) {
    const A = this.game.world, X = A.T, met = A.builder.M.metres, std = (t, o = {}) => new THREE.MeshStandardMaterial({ map: t?.map || null, normalMap: t?.normalMap || null, roughnessMap: t?.roughnessMap || null, roughness: 0.9, ...o }), glow = (t, k, o = {}) => std(t, { emissive: 0xfff1dc, emissiveMap: t?.map || null, emissiveIntensity: k, ...o });
    const S = this.shared || (this.shared = { floor: glow(X.concrete, 0.1, { color: 0xc9c5bb }), wood: glow(null, 0.05, { color: 0x8a6a45 }), red: glow(null, 0.05, { color: 0xa33226, roughness: 0.5 }), blue: glow(null, 0.04, { color: 0x28507e, roughness: 0.5 }), rubber: std(null, { color: 0x1a1a1b }), pole: std(null, { color: 0x55595c, roughness: 0.5, metalness: 0.6 }), shutter: std(null, { color: 0x6f8a84, roughness: 0.45, metalness: 0.35 }), lamp: new THREE.MeshBasicMaterial({ color: 0xfff4de, toneMapped: false }), roof: std(null, { color: 0x4d5357, roughness: 0.55, metalness: 0.5 }) });
    const w = X[lot.wall] || X.renderWall; return { ...S, m: met?.[lot.wall] || 3, wall: std(w, { color: lot.tint }), inner: glow(X.renderWall, 0.16, { color: 0xd8d6cd }) };
  }
  start() { if (!this.list) this.list = LOTS.map(l => new LockUp(this, l)); const P = this.game.profile; if (!Array.isArray(P.lots)) P.lots = []; for (const q of this.list) q.own(P.lots.includes(q.lot.id)); this.hidden = false; }
  get spaces() { return (this.game.profile?.lots?.length || 0) * SPACES; }
  nearest(q) { let b = null, bd = 99; for (const v of this.game.vehicles.list) { const L = q.local(v.x, v.z, {}); if (Math.abs(L.u) < W / 2 && Math.abs(L.f) < D / 2) { const d = Math.abs(L.u + W / 2); if (d < bd) { bd = d; b = v; } } } return b; }
  buy(q) {
    const g = this.game, P = g.profile; if (P.money < q.lot.price) { g.ui.toast(`${fmtMoney(q.lot.price)}, and you have ${fmtMoney(P.money)}. It will still be here.`, 'warn'); return; }
    if (!g.activities.charge(q.lot.price)) return; P.lots.push(q.lot.id); q.own(true); g.audio.playOneShot('checkpoint', { volume: 0.7 }); g.ui.toast(`You own ${q.lot.name}. Room for ${SPACES} more cars in your name, a bench, and shutters nobody can see through.`, 'success');
  }
  update(dt) { if (!this.list) return; this.hidden = false; let h = false; for (const q of this.list) { q.update(dt); h = h || this.hidden; } this.hidden = h; }
  addBlips(b) { for (const q of this.list || []) b.push({ x: q.lot.x, z: q.lot.z, type: 'property', color: q.owned ? '#7fd18b' : '#c9cfc9' }); }
}
