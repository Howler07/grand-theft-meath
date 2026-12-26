// The player's own car: a black Tara Volta (the electric crossover, vehicle key 'eqb') that is always somewhere in the town.
// It is parked in the yard behind the Flower Hill flat, beside its wall charger, until it is driven away; wherever it is
// left it stays, and a save remembers the place, the charge and the damage. If it is wrecked it is back in the yard,
// repaired, the next time the game is loaded.
import * as THREE from 'three';

export const OWN_KEY = 'eqb', OWN_COLOR = '#08090b';
// the yard behind the flat, and the charger on the wall beside the space
const YARD = { x: 310.2, z: -503.6, h: 1.32 };
export const HOME_CHARGER = { x: YARD.x - Math.cos(YARD.h) * 1.9, z: YARD.z + Math.sin(YARD.h) * 1.9, r: 6.5, name: 'the charger at the flat', home: true, ev: true };

export class Garage {
  constructor(game) { this.game = game; this.car = null; this.box = null; }
  // data: the save being loaded (or null); fresh: a new game. inCar: the car the save put the player in, when it was this one.
  start(data, fresh, inCar = null) {
    const g = this.game, c = g.profile.car && typeof g.profile.car === 'object' ? g.profile.car : null; this.car = null; this.chargerProp();
    if (inCar) { this.adopt(inCar); return; }
    let at = YARD, fuel = 0.92, health = 1;
    if (fresh) { const s = this.kerbNear(g.player.x, g.player.z); if (s) at = s; fuel = 0.8; }
    else if (c && Number.isFinite(c.x) && Number.isFinite(c.z) && c.health > 0.02) { at = { x: c.x, z: c.z, h: Number.isFinite(c.h) ? c.h : 0 }; fuel = Math.min(1, Math.max(0, +c.fuel || 0)); health = Math.min(1, Math.max(0.05, +c.health || 1)); }
    let v = null; try { v = g.vehicles.spawn(OWN_KEY, at.x, at.z, at.h, { color: OWN_COLOR, owner: 'player', asleep: true, fuel, health }); } catch (e) { console.warn('Own car could not be placed', e); return; }
    v.in.handbrake = true; this.adopt(v); if (fresh) g.starterCar = v;
  }
  adopt(v) { v.keep = true; v.loose = true; v.tag = 'own'; v.owner = 'player'; this.car = v; }
  // a place at the kerb a few metres up the road from (x, z)
  kerbNear(x, z) {
    const G = this.game.world.graph, n = G.nearest(x, z, 80, e => e.cls <= 7 && e.len > 25); if (!n) return null;
    const lp = {}; G.lanePoint(n.edge, 1, 0, Math.min(n.edge.len - 6, n.s + 9), lp); const off = n.edge.width / 4 + 2.1;
    return { x: lp.x + lp.dz * off, z: lp.z - lp.dx * off, h: Math.atan2(lp.dx, lp.dz) };
  }
  // what a save keeps
  store() {
    const v = this.car, P = this.game.profile; if (!v || v.disposed || v.health <= 0.02 || v.sinking) { P.car = null; return; }
    P.car = { x: Math.round(v.x * 100) / 100, z: Math.round(v.z * 100) / 100, h: Math.round(v.heading * 1000) / 1000, fuel: Math.round(v.fuel * 1000) / 1000, health: Math.round(v.health * 1000) / 1000 };
  }
  get isOwn() { const p = this.game.player; return !!p && p.state === 'driving' && p.vehicle === this.car; }
  update() { const v = this.car; if (v && v.disposed) this.car = null; }
  // where the car is, on the map, while you are not in it
  addBlips(b) { const v = this.car, p = this.game.player; if (v && !v.disposed && v.health > 0 && p?.vehicle !== v) b.push({ x: v.x, z: v.z, type: 'mission', color: '#e9edf0', label: 'V' }); }
  // the wall charger: a white box on a post with a green light and a coiled lead
  chargerProp() {
    if (this.box) return; const g = this.game, grp = this.box = new THREE.Group(), std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...o });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; grp.add(m); return m; };
    add(new THREE.BoxGeometry(0.09, 1.25, 0.09), std(0x2b2f33, { metalness: 0.6 }), 0, 0.625, 0);
    add(new THREE.BoxGeometry(0.3, 0.42, 0.14), std(0xf1f3f4, { roughness: 0.35 }), 0, 1.3, 0.02);
    add(new THREE.BoxGeometry(0.2, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x35e07a, toneMapped: false }), 0, 1.4, 0.095);
    add(new THREE.TorusGeometry(0.12, 0.018, 8, 20), std(0x17191b, { roughness: 0.8 }), 0, 1.02, 0.07);
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 10), std(0x17191b, { roughness: 0.7 }), 0.12, 1.12, 0.09).rotation.x = Math.PI / 2;
    grp.position.set(HOME_CHARGER.x, 0, HOME_CHARGER.z); grp.rotation.y = YARD.h + Math.PI / 2; g.scene.add(grp);
  }
}
