// The player's own car: a black Tara Volta (the electric crossover, vehicle key 'eqb') that is always somewhere in the town.
// It is parked in the yard behind the Flower Hill flat, beside its wall charger, until it is driven away; wherever it is
// left it stays, and a save remembers the place, the charge and the damage. If it is wrecked it is back in the yard,
// repaired, the next time the game is loaded.
import * as THREE from 'three';
import { VEHICLES, paintMaterial } from '../entities/vehiclemodels.js';
import { CHARACTERS } from './story.js';
import { fmtMoney } from '../core/util.js';

// The workshop, at either repair garage or the paint shop: repairs, a respray in a colour you choose, pulling the
// tracker out of a car that is not yours, putting a car in your name, and parts.
//  - Dearer cars have a tracker. Drive one off and the owner has the Garda on to it within a couple of minutes, and
//    again every while after that, until a garage takes the tracker out.
//  - A car in your name is kept: it stays where you leave it, shows on the map and is saved with its colour and parts.
//    Up to three, besides your own.
const COLOURS = [['Black', '#0b0c0e'], ['Pearl white', '#e8e8e6'], ['Silver', '#b9bcc0'], ['Gunmetal', '#3d4852'], ['Rally red', '#9a2424'], ['Navy', '#1f3a5f'], ['Racing green', '#2f4a3a'], ['Sand', '#c9c3b4'], ['Burnt orange', '#c8591c'], ['Sky blue', '#3f86b8'], ['Wine', '#5a1622'], ['Mustard', '#c9a227']];
const PARTS = [
  { k: 'engine', max: 2, items: [['Engine remap: quicker off the line', 900], ['Stage two: bigger turbo and exhaust', 1900]], ev: [['Motor software: quicker off the line', 900], ['Stage two: uprated inverter and cooling', 1900]] },
  { k: 'brakes', max: 1, items: [['Performance brakes: stops a good deal shorter', 450]] },
  { k: 'tyres', max: 1, items: [['Sticky tyres: more grip in the bends', 550]] },
  { k: 'armour', max: 1, items: [['Body bracing and skid plates: takes far less damage', 1200]] },
];
const TRACK = 140, TRACK_AGAIN = 100, TRACKER_FEE = 250, RESPRAY_FEE = 150, MAX_REG = 3;
const regFee = v => Math.round(Math.max(150, (v.spec.value || 0) * 0.03) / 10) * 10;
CHARACTERS.fitter = CHARACTERS.fitter || { name: 'Mechanic', short: 'Mechanic', role: 'Garage', bio: '' };

export const OWN_KEY = 'eqb', OWN_COLOR = '#08090b';
// the yard behind the flat, and the charger on the wall beside the space
const YARD = { x: 310.2, z: -503.6, h: 1.32 };
export const HOME_CHARGER = { x: YARD.x - Math.cos(YARD.h) * 1.9, z: YARD.z + Math.sin(YARD.h) * 1.9, r: 6.5, name: 'the charger at the flat', home: true, ev: true };

export class Garage {
  constructor(game) { this.game = game; this.car = null; this.reg = []; this.box = null; }
  // data: the save being loaded (or null); fresh: a new game. inCar: the car the save put the player in, when it was this one.
  // which: 1 when the save put the player in their own car, 2 + n when in the nth car registered to them
  start(data, fresh, inCar = null, which = 0) {
    const g = this.game, c = g.profile.car && typeof g.profile.car === 'object' ? g.profile.car : null; this.car = null; this.reg = []; this.chargerProp();
    const ok = r => r && typeof r === 'object' && VEHICLES[r.key] && r.key !== 'police' && Number.isFinite(r.x) && Number.isFinite(r.z), upOf = r => { const u = r && r.up && typeof r.up === 'object' ? r.up : {}, n = (k, m) => Math.max(0, Math.min(m, Math.floor(+u[k] || 0))); return { engine: n('engine', 2), brakes: n('brakes', 1), tyres: n('tyres', 1), armour: n('armour', 1) }; }, hex = (r, d) => r && typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : d;
    const list = Array.isArray(g.profile.cars) ? g.profile.cars.filter(ok).slice(0, this.max) : [];
    list.forEach((r, i) => { let v = null; if (inCar && which === 2 + i && inCar.key === r.key) v = inCar; else { try { v = g.vehicles.spawn(r.key, r.x, r.z, Number.isFinite(r.h) ? r.h : 0, { y: +r.y || undefined, color: hex(r, undefined), plate: r.plate, owner: 'player', asleep: true, fuel: Math.min(1, Math.max(0, +r.fuel || 0.5)), health: Math.min(1, Math.max(0.05, +r.health || 1)) }); v.in.handbrake = true; } catch (e) { v = null; } } if (v) { v.tune(upOf(r)); this.enrol(v); } });
    if (inCar && which === 1) { inCar.tune(upOf(c)); this.adopt(inCar); return; }
    let at = YARD, fuel = 0.92, health = 1;
    if (fresh) { const s = this.kerbNear(g.player.x, g.player.z); if (s) at = s; fuel = 0.8; }
    else if (c && Number.isFinite(c.x) && Number.isFinite(c.z) && c.health > 0.02) { at = { x: c.x, y: +c.y || undefined, z: c.z, h: Number.isFinite(c.h) ? c.h : 0 }; fuel = Math.min(1, Math.max(0, +c.fuel || 0)); health = Math.min(1, Math.max(0.05, +c.health || 1)); }
    let v = null; try { v = g.vehicles.spawn(OWN_KEY, at.x, at.z, at.h, { y: at.y, color: fresh ? OWN_COLOR : hex(c, OWN_COLOR), owner: 'player', asleep: true, fuel, health, up: fresh ? null : upOf(c) }); } catch (e) { console.warn('Own car could not be placed', e); return; }
    v.in.handbrake = true; this.adopt(v); if (fresh) g.starterCar = v;
  }
  // how many cars can be in your name: three, and three more for every lock-up you own
  get max() { const L = this.game.profile.lots; return MAX_REG + (Array.isArray(L) ? L.length : 0) * 3 + (this.game.dig?.spaces || 0); }
  adopt(v) { v.keep = true; v.loose = true; v.tag = 'own'; v.owner = 'player'; v.tracker = 0; this.car = v; }
  enrol(v) { v.keep = true; v.loose = true; v.tag = 'reg'; v.owner = 'player'; v.stolen = false; v.tracker = 0; if (!this.reg.includes(v)) this.reg.push(v); while (this.reg.length > this.max) { const o = this.reg.shift(); o.keep = false; o.tag = null; } }
  // which car of yours the player is driving, the way a save records it: 0 none, 1 your own, 2 + n a registered one
  which(v) { return !v ? 0 : v === this.car ? 1 : this.reg.includes(v) ? 2 + this.reg.indexOf(v) : 0; }
  // a place at the kerb a few metres up the road from (x, z)
  kerbNear(x, z) {
    const G = this.game.world.graph, n = G.nearest(x, z, 80, e => e.cls <= 7 && e.len > 25); if (!n) return null;
    const lp = {}; G.lanePoint(n.edge, 1, 0, Math.min(n.edge.len - 6, n.s + 9), lp); const off = n.edge.width / 4 + 2.1;
    return { x: lp.x + lp.dz * off, z: lp.z - lp.dx * off, h: Math.atan2(lp.dx, lp.dz) };
  }
  // what a save keeps
  store() {
    const P = this.game.profile, r3 = n => Math.round(n * 1000) / 1000, rec = v => ({ key: v.key, color: v.vis?.hex, plate: v.vis?.plate, x: Math.round(v.x * 100) / 100, y: v.y < -0.3 ? Math.round(v.y * 100) / 100 : undefined, z: Math.round(v.z * 100) / 100, h: r3(v.heading), fuel: r3(v.fuel), health: r3(v.health), up: { ...v.up } }), live = v => v && !v.disposed && v.health > 0.02 && !v.sinking;
    this.reg = this.reg.filter(live); P.cars = this.reg.map(rec); P.car = live(this.car) ? rec(this.car) : null;
  }
  get isOwn() { const p = this.game.player; return !!p && p.state === 'driving' && p.vehicle === this.car; }
  update(dt = 0) {
    const g = this.game, p = g.player; if (this.car && this.car.disposed) this.car = null; if (this.reg.some(v => v.disposed)) this.reg = this.reg.filter(v => !v.disposed);
    // the tracker in a car that is not yours
    const v = p && p.state === 'driving' ? p.vehicle : null; if (!v || v.tag || v.key === 'police' || !v.stolen || g.missions?.active || g.activities?.job) return;
    if (v.tracker === undefined) { v.tracker = (v.spec.value || 0) >= 24000 ? TRACK : 0; if (v.tracker) g.ui.toast('This one has a tracker. The owner will have the Garda on to it in a couple of minutes unless a garage pulls it.', 'warn'); }
    if (v.tracker > 0) { v.tracker -= dt; if (v.tracker <= 0) { v.tracker = TRACK_AGAIN; if (g.police?.enabled && g.police.level < 2) { g.police.set(Math.max(1, g.police.level)); g.audio.playOneShot('wanted_up', { volume: 0.7 }); g.ui.toast('The tracker has given the car away. The Garda know where it is.', 'warn'); } } }
  }
  // ---- the workshop ----
  say(line, prompt, options) { this.game.dialogue.talk([['fitter', line]], { choice: { prompt, options: options.map(o => ({ label: o[0], lines: o[2] ? [['fitter', o[2]]] : [] })) }, onDone: i => options[i]?.[1]?.() }); }
  workshop(v, o = {}, line = 'What are we doing to it?') {
    const g = this.game, A = g.activities, P = g.profile, dmg = Math.round((1 - v.health) * 100), fix = o.free ? 0 : Math.max(20, dmg), mine = !!v.tag, opt = [];
    if (dmg >= 1) opt.push([`Repair it, ${fix ? fmtMoney(fix) : 'on the house'}`, () => { if (!A.charge(fix)) return this.workshop(v, o, `That is ${fmtMoney(fix)}, and you have not got it.`); A.fix(v); this.workshop(v, o, 'Good as new, near enough.'); }]);
    opt.push([`Respray, ${fmtMoney(RESPRAY_FEE)}`, () => this.colours(v, o, 0)]);
    if (v.tracker > 0 || (v.tracker === undefined && v.stolen && (v.spec.value || 0) >= 24000)) opt.push([`Pull the tracker, ${fmtMoney(TRACKER_FEE)}`, () => { if (!A.charge(TRACKER_FEE)) return this.workshop(v, o, 'Two fifty for the tracker. Come back when you have it.'); v.tracker = 0; g.audio.playOneShot('repair', { volume: 0.6 }); this.workshop(v, o, 'There it is, behind the dash. It is in the bin now.'); }]);
    if (!mine && v.key !== 'police') opt.push([`Put it in your name, ${fmtMoney(regFee(v))}`, () => this.register(v, o)]);
    opt.push(['Parts', () => this.parts(v, o)]); opt.push(['Nothing, thanks', null]);
    this.say(line, `${v.name}${mine ? ', yours' : ''} · you have ${fmtMoney(P.money)}`, opt);
  }
  register(v, o) {
    const g = this.game, A = g.activities, fee = regFee(v);
    if (v.tracker > 0 || v.tracker === undefined && v.stolen && (v.spec.value || 0) >= 24000) return this.workshop(v, o, 'Not with a live tracker in it. That comes out first.');
    if (g.police?.level > 0) return this.workshop(v, o, 'Not today. Come back when nobody is looking for it.');
    if (this.reg.length >= this.max && !this.full) { this.full = true; return this.workshop(v, o, `You have ${this.max} in your name already. Put this one in and the oldest comes out, unless you buy a lock-up for more room. Ask again if you are sure.`); } this.full = false;
    if (!A.charge(fee)) return this.workshop(v, o, `The paperwork is ${fmtMoney(fee)}. You have not got it.`);
    this.enrol(v); g.ui.toast(`${v.name}: registered to you. It stays where you leave it and shows on the map.`, 'success'); this.workshop(v, o, `${v.vis.plate}. The plate stays with the car, but the logbook says it is yours now.`);
  }
  colours(v, o, page) {
    const g = this.game, A = g.activities, pol = g.police, list = COLOURS.filter(c => c[1] !== v.vis.hex), n = 4, pages = Math.ceil(list.length / n), at = page % pages;
    const opt = list.slice(at * n, at * n + n).map(c => [c[0], () => {
      if (pol?.level > 0 && pol.seen) return this.workshop(v, o, 'Not with the Garda looking in the window.'); if (v.key === 'police') return this.workshop(v, o, 'They would like to keep their name off that one.');
      if (!A.charge(RESPRAY_FEE)) return this.workshop(v, o, 'A coat of paint is a hundred and fifty. You have not got it.');
      A.fade(() => { if (v.disposed) return; v.vis.paint.material = paintMaterial(c[1], g.quality.physicalPaint); v.vis.hex = c[1]; if (pol?.level > 0 && !pol.seen) pol.clear(false); g.audio.playOneShot('repair', { volume: 0.6 }); }, () => g.ui.toast(`${c[0]}. Same driver, unfortunately.`, 'success'));
    }]);
    opt.push(['More colours', () => this.colours(v, o, at + 1)]); opt.push(['Back', () => this.workshop(v, o)]); this.say('Pick one.', `Respray, ${fmtMoney(RESPRAY_FEE)}`, opt);
  }
  parts(v, o, line = 'What does it need?') {
    const g = this.game, A = g.activities, U = v.up, opt = [];
    for (const P of PARTS) { const lv = U[P.k] || 0; if (lv >= P.max) continue; const it = (v.spec.electric && P.ev ? P.ev : P.items)[lv]; opt.push([`${it[0]}, ${fmtMoney(it[1])}`, () => { if (!A.charge(it[1])) return this.parts(v, o, `That is ${fmtMoney(it[1])}. You have not got it.`); v.tune({ ...U, [P.k]: lv + 1 }); g.audio.playOneShot('repair', { volume: 0.7 }); g.ui.toast('Fitted', 'success'); this.parts(v, o, 'Fitted. Mind it for the first few miles.'); }]); }
    opt.push(['Back', () => this.workshop(v, o)]); this.say(opt.length > 1 ? line : 'There is nothing left to bolt on to it.', `${v.name} · you have ${fmtMoney(g.profile.money)}`, opt);
  }
  // where the car is, on the map, while you are not in it
  addBlips(b) { const p = this.game.player; for (const v of [this.car, ...this.reg]) if (v && !v.disposed && v.health > 0 && p?.vehicle !== v) b.push({ x: v.x, z: v.z, type: 'mission', color: v === this.car ? '#e9edf0' : '#9fd3ff', label: v === this.car ? 'V' : 'C' }); }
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
