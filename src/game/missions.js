// Story missions. The framework runs each mission as a list of stages (checkpoints); a stage is a generator
// script that yields once per frame. Dialogue comes from story.js; places are resolved against the real road map.
import { MISSIONS as TXT, CHARACTERS } from './story.js';
import { spot, off, Markers, CAST_LOOKS } from './worldutil.js';
import { Driver } from './driver.js';
import { clamp, fmtMoney } from '../core/util.js';
import * as THREE from 'three';

const ORDER = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']; const _v = new THREE.Vector3();
const park = s => ({ x: s.px, z: s.pz, h: s.h }); const mmss = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

function places(g) {
  const S = (x, z, side, back) => spot(g, x, z, side, back);
  return { bull: { x: 15.8, z: 9.4, h: -2.3 }, square: S(27, 18), office: S(288, -511), shop: S(243, -382), yard: S(-742, 919), brews: S(-448, 198), pub: S(418, 578), weir: S(292, 140), garage: S(271, -1114), compound: S(-1507, 914), pickup: S(-123, 421), prospect: S(-296, -35), hughie: S(385, -864), cathal: S(1300, 444), green: S(-60, 198), station: S(-187, -226), clinic: S(-651, 236) };
}

// ------------------------------------------------------------------------------------------------ one attempt at a mission
class Run {
  constructor(ms, id, def) { this.ms = ms; this.g = ms.game; this.id = id; this.def = def; this.T = TXT[id]; this.P = ms.P; this.cars = {}; this.actors = {}; this.marks = []; this.watchers = []; this.tickers = []; this.vars = {}; this.snap = {}; this.stage = 0; this.gen = null; this.failed = null; this.time = 0; this.objText = null; this.objSub = null; this.navTo = null; this.lastBark = {}; this.onImpact = null; this.drivers = []; this.hits = 0; }
  // ----- entities -----
  car(name, key, pose, o = {}) { let v = this.cars[name]; if (v && !v.disposed) return v; v = this.g.vehicles.spawn(key, pose.px ?? pose.x, pose.pz ?? pose.z, pose.h || 0, { color: o.color, taxi: o.taxi, owner: o.owner === undefined ? 'player' : o.owner, health: o.health }); v.keep = true; v.loose = true; v.in.handbrake = true; if (o.noEnter) v.noEnter = true; if (o.name) v.name = o.name; v.mission = name; this.cars[name] = v; return v; }
  actor(name, cast, pos, o = {}) {
    let a = this.actors[name]; if (a && !a.removed) return a; const friend = (o.team || 'friend') === 'friend'; const lookFn = CAST_LOOKS[cast];
    a = this.g.actors.spawn({ name: CHARACTERS[cast]?.short || name, look: lookFn ? lookFn(o.i || 0) : undefined, role: o.role, team: o.team || 'friend', x: pos.x, z: pos.z, heading: pos.h ?? 0, invulnerable: o.invulnerable ?? friend, keep: true, health: o.health, weapon: o.weapon, skill: o.skill, run: o.run,
      onHit: (act, src) => { if (friend && (src === this.g.player || src?.playerDriven)) this.fail('fail_generic'); } });
    a.cast = cast; this.actors[name] = a; return a;
  }
  drive(v, o) { const d = new Driver(this.g, v, o); d.car = v; this.drivers.push(d); v.in.handbrake = false; return d; }
  hide(a) { a.hidden = true; a.char.group.visible = false; a.idle(); a.x = 1e5; }
  show(a, pos) { a.hidden = false; a.char.group.visible = true; a.x = pos.x; a.z = pos.z; }
  // ----- hud -----
  obj(key, sub) { this.objText = key ? (this.T.objectives[key] || key) : null; this.objSub = sub || null; }
  mark(x, z, o = {}) { const m = this.ms.markers.add(x, z, o); this.marks.push(m); return m; }
  unmark(m) { this.ms.markers.remove(m); const i = this.marks.indexOf(m); if (i >= 0) this.marks.splice(i, 1); }
  toast(t, k) { this.g.ui.toast(t, k || 'info'); }
  bark(beat) { const L = this.T.beats[beat]; if (!L || !L.length) return; let i = Math.floor(Math.random() * L.length); if (L.length > 1 && i === this.lastBark[beat]) i = (i + 1) % L.length; this.lastBark[beat] = i; this.g.dialogue.bark(L[i]); const a = Object.values(this.actors).find(x => x.cast === L[i][0]); a?.say(2.5); }
  barkEvery(beat, min, max, cond) { const t = { beat, min, max, cond, t: min * 0.6 }; this.tickers.push(t); return t; }
  stopBarks() { this.tickers.length = 0; }
  watch(fn) { this.watchers.push(fn); }
  fail(key) { if (!this.failed) this.failed = key; }
  dist(o) { const p = this.g.player; return Math.hypot(p.x - o.x, p.z - o.z); }
  // ----- script helpers (use with yield*) -----
  *wait(s) { let t = 0; while (t < s) t += yield; }
  *until(fn) { while (!fn()) yield; }
  *talk(beat, actors, o = {}) { const lines = this.T.beats[beat] || []; let done = false, pick = -1; this.g.dialogue.talk(lines, { actors: actors || {}, phone: o.phone, choice: o.choice ? this.T.choices[o.choice] : null, onDone: i => { done = true; pick = i; } }); while (!done) yield; return pick; }
  *reach(pos, o = {}) {
    const g = this.g, p = g.player; const car = o.vehicle || o.car; const r = o.r ?? (car ? 7 : 2.8); if (o.obj) this.obj(o.obj, o.sub); const mk = this.mark(pos.x, pos.z, { r: Math.max(1.5, r * 0.8), follow: o.follow ? pos : null }); this.navTo = pos;
    try { for (;;) { yield; const d = Math.hypot(p.x - pos.x, p.z - pos.z); let ok = d < r; if (o.vehicle && !(p.state === 'driving' && p.vehicle === o.vehicle)) { ok = false; if (p.state !== 'driving') this.objSub = 'Get back in the ' + o.vehicle.name; } else if (o.vehicle) this.objSub = o.sub || null;
        if (ok && o.foot && p.state !== 'foot') { ok = false; g.hud.prompt = 'F Get out'; } if (ok && o.stop !== false && p.state === 'driving' && Math.abs(p.vehicle.speed) > 1.6) ok = false; if (ok && o.prompt) { g.hud.prompt = 'E ' + o.prompt; ok = g.input.pressed('KeyE'); } if (ok) break; } }
    finally { this.unmark(mk); this.navTo = null; }
  }
  *enter(v, objKey, sub) { const p = this.g.player; if (objKey) this.obj(objKey, sub); const mk = this.mark(v.x, v.z, { r: 2.6, follow: v }); this.navTo = v; try { while (!(p.state === 'driving' && p.vehicle === v)) yield; } finally { this.unmark(mk); this.navTo = null; } }
  *onFoot() { const p = this.g.player; while (p.state !== 'foot') { if (p.state === 'driving' && Math.abs(p.vehicle.speed) < 2) this.g.hud.prompt = 'F Get out'; yield; } }
  *board(list, v, seats) { const g = this.g; let t = 0; for (;;) { const dt = yield; t += dt; let all = true; list.forEach((a, i) => { if (a.vehicle === v) return; all = false; if (a.vehicle) a.exit(); if (a.hidden) return; v.doorWorld(seats[i], _v); const d = Math.hypot(a.x - _v.x, a.z - _v.z); if ((d < 1.7 || t > 14) && Math.abs(v.speed) < 2.5) { a.enter(v, seats[i]); g.audio.playOneShot('door_close', { position: v.pos, volume: 0.6 }); } else if (a.order.type !== 'goto' || Math.hypot(a.order.x - _v.x, a.order.z - _v.z) > 1) a.goTo(_v.x, _v.z, true); }); if (all) return; if (Math.abs(v.speed) > 2.5) this.objSub = 'Stop so they can get in'; } }
  leave(a, to) { if (a.vehicle) a.exit(); a.goTo(to.x, to.z, false, x => this.hide(x)); }
  *fadeTo(fn) { const g = this.g; g.player.control = false; g.ui.fade(true, 0.4); yield* this.wait(0.5); fn(); yield* this.wait(0.15); g.ui.fade(false, 0.6); g.player.control = true; }
}

// ------------------------------------------------------------------------------------------------ the six missions
const D = {};
// 1. Back in Town: meet Podge, drive his cab home, fetch the messages.
D.m1 = {
  n: 1, start: P => P.bull, startPrompt: 'Meet Podge', reward: () => 150, unlock: 'Taxi fares at Halfway Cabs, a bed above the office, and the loan of Podge\'s spare car',
  setup(m, st) { const P = m.P; const pod = m.actor('podge', 'friend', st < 2 ? { x: P.bull.x, z: P.bull.z, h: P.bull.h } : off(P.office, 2, 0.6)); pod.idle(m.g.player); m.car('cab', 'saloon', st < 2 ? park(P.square) : park(P.office), { taxi: true, name: 'Halfway Cabs No. 1' }); m.actor('dympna', 'shopkeeper', off(P.shop, 0, 0.8)).idle(m.g.player); },
  watch(m) { const c = m.cars.cab; if (c && c.health <= 0.05) m.fail('fail_car'); },
  stages: [
    { at: m => ({ x: 9, z: 14, h: 0.9 }), *run(m) {
        const pod = m.actors.podge; yield* m.wait(1.2); m.toast('WASD to move, mouse to look, Shift to sprint.'); yield* m.reach(pod, { r: 3.2, obj: 'meet_podge', foot: true, follow: true }); yield* m.talk('meet', { friend: pod }, { choice: 'meet_choice' }); pod.follow(m.g.player, 2.4); } },
    { at: m => ({ x: m.P.square.x, z: m.P.square.z, h: m.P.square.h }), *run(m) {
        const g = m.g, pod = m.actors.podge, cab = m.cars.cab; pod.follow(g.player, 2.4); m.toast('Press F beside a car to get in.'); yield* m.enter(cab, 'get_in'); m.obj('get_in', 'Wait for Podge'); yield* m.board([pod], cab, [1]);
        m.toast('W accelerate, S brake and reverse, Space handbrake. We drive on the left.'); m.barkEvery('drive', 10, 15, () => g.player.state === 'driving'); m.onImpact = (v, dv) => { if (v === cab && dv > 3) m.bark('bad_driving'); };
        yield* m.reach(park(m.P.office), { vehicle: cab, obj: 'go_office' }); m.stopBarks(); m.onImpact = null; m.obj('see_flat', 'Get out of the car'); yield* m.onFoot(); pod.exit(); pod.goTo(off(m.P.office, 2, 0.6).x, off(m.P.office, 2, 0.6).z, false, a => a.idle(g.player));
        yield* m.reach(off(m.P.office, 2, 0.6), { r: 3.5, obj: 'see_flat', foot: true }); yield* m.talk('flat', { friend: pod }); } },
    { at: m => off(m.P.office, 0, 0), *run(m) {
        const g = m.g, pod = m.actors.podge, dy = m.actors.dympna; pod.idle(g.player); yield* m.talk('shop_ask', { friend: pod }); yield* m.reach(dy, { r: 2.6, obj: 'go_shop', foot: true }); m.obj('buy_milk'); yield* m.talk('shop', { shopkeeper: dy }); g.audio.playOneShot('cash', { volume: 0.5 }); g.profile.money = Math.max(0, g.profile.money - 4); m.toast('Milk and a paper: €4', 'money');
        yield* m.reach(pod, { r: 3, obj: 'return_office', foot: true }); yield* m.talk('end', { friend: pod }); } },
  ],
  done(m) { const g = m.g, s = spot(g, 288, -511, 1, 9); const v = g.vehicles.spawn('hatch', s.px, s.pz, s.h, { color: '#1f3a5f', owner: 'player', asleep: true }); v.in.handbrake = true; v.keep = true; v.loose = true; v.name = 'Halfway Cabs No. 2'; g.starterCar = v; },
};
// 2. First Job: three drops in the removals van.
D.m2 = {
  n: 2, start: P => P.yard, startPrompt: 'Ask for Malachy', reward: m => m.g.profile.flags.pay_haggled ? 260 : 200, bonus: m => m.vars.cargo >= 80 ? 60 : 0, unlock: 'Courier runs', stats: m => [['Cargo intact', Math.round(m.vars.cargo) + '%'], ['Time left', mmss(Math.max(0, m.vars.left || 0))]],
  setup(m, st) { const P = m.P, g = m.g; m.actor('quill', 'fixer', off(P.yard, 3, 1)).idle(g.player); m.actor('benny', 'yardhand', off(P.yard, -3, 1.2)).idle(g.player); const at = [P.yard, P.yard, P.brews, P.pub, P.weir][st]; m.car('van', 'van', { ...off({ ...at, x: at.px, z: at.pz }, st === 0 ? -7 : 0, 0), h: at.h + (st <= 1 ? Math.PI : 0) }, { color: '#e9e6dc', name: 'Quill Removals van' }); m.actor('attracta', 'customer', off(P.brews, 0, 0.8)).idle(g.player); m.actor('tompat', 'landlord', off(P.pub, 0, 0.8)).idle(g.player); m.actor('leonard', 'nervous', off(P.weir, 0, 0.8)).idle(g.player); if (st === 0) { m.vars.cargo = 100; m.vars.timer = null; } else { m.vars.timer = Math.max(m.vars.timer || 0, [0, 840, 640, 480, 320][st]); m.vars.cargo = Math.max(m.vars.cargo || 0, 35); m.vars.lateSaid = false; } },
  watch(m, dt) { const v = m.cars.van; if (v && v.health <= 0.05) m.fail('fail_van'); if (m.vars.cargo <= 0) m.fail('fail_cargo'); if (m.vars.timer != null && !m.g.dialogue.blocking) { m.vars.timer -= dt; if (m.vars.timer <= 0) m.fail('fail_time'); if (m.vars.timer < 75 && !m.vars.lateSaid) { m.vars.lateSaid = true; m.bark('late'); } } if (m.vars.timer != null) m.objSub = 'Cargo ' + Math.round(Math.max(0, m.vars.cargo)) + '%'; },
  hook(m) { m.onImpact = (v, dv) => { if (v !== m.cars.van) return; const before = m.vars.cargo; m.vars.cargo -= Math.max(0, dv - 2) * 2.6; if (Math.floor(before / 15) !== Math.floor(m.vars.cargo / 15)) m.bark('cargo_damage'); }; },
  stages: [
    { at: m => off(m.P.yard, 0, 0), *run(m) { const q = m.actors.quill; yield* m.talk('brief', { fixer: q }, { choice: 'pay_choice' }); m.bark('load'); yield* m.enter(m.cars.van, 'get_van'); m.vars.timer = 840; m.bark('load'); } },
    { at: m => ({ ...park(m.P.yard), car: 'van' }), *run(m) { yield* m.reach(park(m.P.brews), { vehicle: m.cars.van, obj: 'drop1' }); yield* m.talk('drop1', { customer: m.actors.attracta }); m.g.audio.playOneShot('door_close', { volume: 0.5 }); } },
    { at: m => ({ ...park(m.P.brews), car: 'van' }), *run(m) { yield* m.reach(park(m.P.pub), { vehicle: m.cars.van, obj: 'drop2' }); yield* m.talk('drop2', { landlord: m.actors.tompat }); } },
    { at: m => ({ ...park(m.P.pub), car: 'van' }), *run(m) { yield* m.reach(park(m.P.weir), { vehicle: m.cars.van, obj: 'drop3' }); yield* m.talk('drop3', { nervous: m.actors.leonard }, { choice: 'box_choice' }); } },
    { at: m => ({ ...park(m.P.weir), car: 'van' }), *run(m) { yield* m.reach(park(m.P.yard), { vehicle: m.cars.van, obj: 'return_van' }); m.vars.left = m.vars.timer; m.vars.timer = null; m.objSub = null; yield* m.onFoot(); yield* m.reach(m.actors.quill, { r: 3.2, obj: 'return_van', foot: true }); yield* m.talk('end', { fixer: m.actors.quill }); } },
  ],
};
// 3. Wrong Place, Wrong Time: an envelope, Kyle and his lads, then Meath Patrol.
D.m3 = {
  n: 3, start: P => off(P.office, 2, 0.6), startPrompt: 'Answer the phone', reward: () => 350, unlock: 'Rathbawn Sporting Goods will sell you more than hurleys', env: { time: 20.4, weather: 'rain' },
  setup(m, st) { const P = m.P, g = m.g; m.actor('podge', 'friend', off(P.office, 2, 0.6)).idle(g.player); if (st <= 1) m.actor('iggy', 'contact', off(P.weir, 2, 1)).idle(g.player); g.police.enabled = st >= 2; },
  stages: [
    { at: m => off(m.P.office, 0, 0), *run(m) { const g = m.g; g.audio.playOneShot('phone_ring', { volume: 0.8 }); yield* m.wait(1.4); yield* m.talk('call', {}, { phone: true }); yield* m.reach(park(m.P.weir), { r: 16, obj: 'go_lockups', stop: false }); } },
    { at: m => ({ x: m.P.weir.x, z: m.P.weir.z, h: m.P.weir.h }), *run(m) {
        const g = m.g, P = m.P, p = g.player, ig = m.actors.iggy; yield* m.reach(ig, { r: 2.8, obj: 'meet_contact', foot: true }); yield* m.talk('contact', { contact: ig }); g.audio.playOneShot('pickup', { volume: 0.6 }); m.toast('Envelope collected'); ig.flee(p);
        // Kyle's car pulls up
        const s = spot(g, P.weir.rx - P.weir.dx * 110, P.weir.rz - P.weir.dz * 110); const suv = m.car('plum', 'suv', { px: s.rx, pz: s.rz, h: Math.atan2(P.weir.rx - s.rx, P.weir.rz - s.rz) }, { color: '#4b2a55', owner: null, noEnter: true, name: 'Midnight Plum 4x4' }); const drv = m.drive(suv, { maxSpeed: 15 }); drv.goTo(P.weir.rx - P.weir.dx * 9, P.weir.rz - P.weir.dz * 9, { stopDist: 7 }); m.obj('fight', 'Someone is coming'); let t = 0; while (!drv.arrived && t < 16) t += yield; drv.stop();
        const names = ['kyle', 'lad1', 'lad2']; const th = names.map((n, i) => { suv.doorWorld(i, _v); return m.actor(n, i === 0 ? 'enforcer' : 'thug', { x: _v.x, z: _v.z, h: suv.heading }, { team: 'enemy', invulnerable: false, health: i === 0 ? 150 : 85, skill: i === 0 ? 0.6 : 0.35, i, role: 'thug' }); }); g.audio.playOneShot('door_close', { position: suv.pos, volume: 0.7 });
        for (const a of th) a.follow(p, 3.2); yield* m.wait(1.6); const pick = yield* m.talk('rivals', { enforcer: th[0], thug: th[1] }, { choice: 'fight_choice' }); if (pick === 1) th[0].damage(25, 0, 0, null);
        for (const a of th) a.attack(p); const hp = off(P.weir, -6, 0.3); const hm = m.mark(hp.x, hp.z, { r: 0.9, color: '#9fe870', type: 'objective', blip: false }); m.obj('fight', g.combat.has('hurley') ? null : 'There is a hurley by the wall'); m.barkEvery('fight', 7, 11); let got = g.combat.has('hurley'), said = 0;
        while (th.some(a => a.health > 0)) { const dt = yield; said -= dt; if (!got && Math.hypot(p.x - hp.x, p.z - hp.z) < 1.7) { got = true; g.combat.give('hurley'); g.combat.select('hurley'); m.unmark(hm); m.bark('hurley'); m.obj('fight'); } if (said <= 0 && p.health < 60) { said = 9; m.bark('fight_you'); } }
        if (!got) m.unmark(hm); m.stopBarks(); } },
    { at: m => ({ x: m.P.weir.x, z: m.P.weir.z, h: m.P.weir.h }), *run(m) { const g = m.g; g.police.enabled = true; yield* m.wait(1); m.bark('sirens'); g.police.set(2); m.obj('escape', 'Stay out of sight until they give up'); m.barkEvery('escape', 12, 18); yield* m.wait(2); yield* m.until(() => g.police.level === 0); m.stopBarks(); m.bark('lost_them'); } },
    { at: m => ({ x: m.P.weir.x, z: m.P.weir.z, h: m.P.weir.h }), *run(m) { const pod = m.actors.podge; yield* m.reach(pod, { r: 3.2, obj: 'go_home', foot: true }); yield* m.talk('end', { friend: pod }); } },
  ],
  cleanup(m) { m.g.police.enabled = true; },
};
// 4. A Favour Owed: take back Mossy's rally car.
D.m4 = {
  n: 4, start: P => off(P.garage, 0, 0.8), startPrompt: 'Talk to Bríd', reward: () => 600, bonus: m => (m.cars.rally?.health ?? 0) >= 0.85 ? 200 : 0, unlock: 'Free repairs and vehicle recovery jobs at Sheerin Rally & Repair', stats: m => [['Car condition', Math.round((m.cars.rally?.health ?? 0) * 100) + '%']],
  setup(m, st) { const P = m.P, g = m.g; m.actor('brid', 'mechanic', off(P.garage, 0, 0.8)).idle(g.player); const cp = off({ ...P.compound, x: P.compound.px, z: P.compound.pz }, 30, 0); const r = m.car('rally', 'sports', st >= 3 ? park(P.compound) : { px: cp.x, pz: cp.z, h: P.compound.h }, { color: '#f4f2ec', name: 'Vantry 1800 Rallye' }); if (st < 2) { const gp = off(P.compound, 21, 0.4); m.actor('seamie', 'guard', { x: gp.x, z: gp.z, h: P.compound.h + Math.PI }, { team: 'enemy', invulnerable: false, health: 110, skill: 0.4 }); } m.vars.rally0 = r.health; },
  watch(m) { const r = m.cars.rally; if (r && r.health < 0.12) m.fail('fail_wrecked'); },
  stages: [
    { at: m => off(m.P.garage, 2, 0), *run(m) { yield* m.talk('brief', { mechanic: m.actors.brid }); yield* m.reach(m.P.compound, { r: 45, obj: 'go_compound', stop: false }); } },
    { at: m => off(m.P.compound, -8, 0), *run(m) {
        const g = m.g, p = g.player, gd = m.actors.seamie, car = m.cars.rally; m.obj('take_car', 'Crouch (C) to slip past the guard'); m.barkEvery('approach', 9, 14); const mk = m.mark(car.x, car.z, { r: 2.6, follow: car }); m.navTo = car; let seenT = 0, alerted = false;
        while (!(p.state === 'driving' && p.vehicle === car)) { const dt = yield; if (alerted || gd.health <= 0) continue; const dx = p.x - gd.x, dz = p.z - gd.z, d = Math.hypot(dx, dz); const front = (dx * Math.sin(gd.heading) + dz * Math.cos(gd.heading)) / (d || 1); const vis = d < (p.crouching ? 5 : 15) && front > 0.25 || d < 2.5; seenT = vis ? seenT + dt : Math.max(0, seenT - dt); if (seenT > 0.8) { alerted = true; m.stopBarks(); m.bark('guard'); gd.attack(p); m.objSub = 'You have been spotted'; } }
        m.unmark(mk); m.navTo = null; m.stopBarks(); m.vars.alerted = alerted; m.bark('in_car'); } },
    { at: m => ({ ...park(m.P.compound), car: 'rally' }), *run(m) {
        const g = m.g, p = g.player, P = m.P, rally = m.cars.rally; yield* m.wait(1.5); const ch = [['plum', 'suv', '#4b2a55', 70], ['lads', 'hatch', '#22262b', 95]].map(([n, key, col, back]) => { const s = spot(g, p.x - Math.sin(rally.heading) * back, p.z - Math.cos(rally.heading) * back); const v = m.car(n, key, { px: s.rx, pz: s.rz, h: Math.atan2(p.x - s.rx, p.z - s.rz) }, { color: col, owner: null, noEnter: true, name: n === 'plum' ? 'Midnight Plum 4x4' : undefined }); const d = m.drive(v, { maxSpeed: n === 'plum' ? 27 : 25, style: 'ram', care: 0.6 }); d.chase(p); return d; });
        m.obj('shake'); m.barkEvery('chase', 9, 14); m.onImpact = (v, dv) => { if (v === rally && dv > 3) m.bark('scratch'); }; let clear = 0; m.chasers = ch;
        let ct = 0; const base = ch.map(d => d.maxSpeed); while (clear < 5) { const dt = yield; ct += dt; ch.forEach((d, i) => { d.maxSpeed = Math.max(15, base[i] - Math.max(0, ct - 50) * 0.11); }); const near = ch.some(d => !d.dead && d.dist < 150); clear = near ? 0 : clear + dt; m.objSub = near ? null : 'Keep going, they are dropping back'; }
        m.stopBarks(); m.chasers = null; for (const d of ch) d.stop(); m.toast('You have shaken them', 'success'); } },
    { at: m => ({ ...park(m.P.compound), car: 'rally' }), *run(m) { const g = m.g, rally = m.cars.rally; yield* m.reach(park(m.P.garage), { vehicle: rally, obj: 'deliver', sub: null }); if (rally.health < 0.35) { m.fail('fail_wrecked'); return; } yield* m.onFoot(); rally.noEnter = true; yield* m.reach(m.actors.brid, { r: 3.2, obj: 'deliver', foot: true }); yield* m.talk('deliver', { mechanic: m.actors.brid }); yield* m.talk('end', { mechanic: m.actors.brid }); } },
  ],
};
// 5. The Getaway: drive Hughie and Cathal to Prospect House and back out again.
D.m5 = {
  n: 5, start: P => off(P.yard, 3, 1), startPrompt: 'Talk to Malachy', reward: () => 1500, unlock: 'A lot of money, and a bad feeling', env: { time: 14.2, weather: 'cloudy' },
  setup(m, st) { const P = m.P, g = m.g; m.actor('quill', 'fixer', off(P.yard, 3, 1)).idle(g.player); const where = [P.yard, P.pickup, P.prospect, P.prospect, P.weir, P.yard][st]; if (st < 4) m.car('getaway', 'estate', off({ ...where, x: where.px, z: where.pz }, st === 0 ? -8 : 0, 0), { color: '#5c6166', name: 'Borrowed estate' }); if (st >= 3 && st <= 4) D.m5.swapCar(m);
    const dp = st === 0 ? off(P.pickup, 0, 0.8) : null; const h = m.actor('hughie', 'duo1', dp || { x: g.player.x, z: g.player.z }), c = m.actor('cathal', 'duo2', dp ? off(P.pickup, 1.2, 0.9) : { x: g.player.x, z: g.player.z }); h.idle(g.player); c.idle(g.player); m.vars.seated = st >= 1 && st <= 4; },
  swapCar(m) { const P = m.P; return m.car('swap', 'hatch', off({ ...P.weir, x: P.weir.px, z: P.weir.pz }, 9, 0), { color: '#8a2c1d', name: 'Clean hatchback' }); },
  watch(m) { const g = m.g; const v = g.player.vehicle; if (m.vars.riding && v && v.health <= 0.05) m.fail('fail_car'); },
  stages: [
    { at: m => off(m.P.yard, 0, 0), *run(m) { const g = m.g, car = m.cars.getaway, h = m.actors.hughie, c = m.actors.cathal; yield* m.talk('brief', { fixer: m.actors.quill }); yield* m.enter(car, 'pickup', 'Take the estate'); yield* m.reach(park(m.P.pickup), { vehicle: car, obj: 'pickup' }); m.obj('pickup', 'Wait for them to get in'); yield* m.board([h, c], car, [2, 3]); yield* m.talk('pickup', { duo1: h, duo2: c }); } },
    { at: m => ({ ...park(m.P.pickup), car: 'getaway', riders: true }), *run(m) {
        const g = m.g, P = m.P, p = g.player, car = m.cars.getaway, h = m.actors.hughie, c = m.actors.cathal; m.vars.riding = true; yield* m.reach(park(P.prospect), { vehicle: car, obj: 'go_office' }); const door = off(P.prospect, 5, 3); m.leave(h, door); m.leave(c, door); m.obj('wait', 'Stay with the car'); m.vars.riding = false; m.barkEvery('wait', 8, 11); let t = 38; const home = park(P.prospect);
        while (t > 0) { const dt = yield; t -= dt; m.vars.timer = t; const d = Math.hypot(p.x - home.x, p.z - home.z); if (d > 55) { m.fail('fail_abandon'); return; } if (d > 16) m.objSub = 'Get back to Prospect House'; else m.objSub = 'Stay with the car'; }
        m.vars.timer = null; m.stopBarks(); for (let i = 0; i < 3; i++) g.audio.playOneShot('bell', { volume: 0.9 }); m.show(h, door); m.show(c, off(P.prospect, 6, 3)); m.obj('wait', 'They are coming. Be in the car'); const v = () => p.vehicle || car; while (p.state !== 'driving') yield; yield* m.board([h, c], v(), [2, 3]); m.vars.riding = true; m.bark('go'); } },
    { at: m => ({ ...park(m.P.prospect), car: 'getaway', riders: true }), *run(m) { const g = m.g; m.vars.riding = true; g.police.set(3); m.obj('escape', 'Break their line of sight and keep moving'); m.barkEvery('pursuit', 9, 14); yield* m.wait(2); yield* m.until(() => g.police.level === 0); m.stopBarks(); } },
    { at: m => ({ ...park(m.P.prospect), car: 'getaway', riders: true }), *run(m) { const g = m.g, P = m.P, p = g.player, h = m.actors.hughie, c = m.actors.cathal, sw = D.m5.swapCar(m); yield* m.reach(park(P.weir), { r: 12, obj: 'switch', stop: true }); m.bark('switch'); yield* m.enter(sw, 'switch', 'Change into the hatchback'); m.vars.riding = false; yield* m.board([h, c], sw, [2, 3]); m.vars.riding = true; m.bark('switch'); const old = m.cars.getaway; if (old) old.keep = false; } },
    { at: m => ({ ...off({ ...m.P.weir, x: m.P.weir.px, z: m.P.weir.pz }, 9, 0), car: 'swap', riders: true }), *run(m) { const P = m.P, h = m.actors.hughie, c = m.actors.cathal, sw = () => m.g.player.vehicle || m.cars.swap; m.vars.riding = true; yield* m.reach(park(P.hughie), { obj: 'drop_duo', sub: 'Hughie first', r: 9 }); yield* m.talk('drop1', { duo1: h, duo2: c }); m.leave(h, off(P.hughie, 6, 4)); yield* m.reach(park(P.cathal), { obj: 'drop_duo', sub: 'Then Cathal', r: 9 }); yield* m.talk('drop2', { duo2: c }); m.leave(c, off(P.cathal, 6, 4)); m.vars.riding = false; } },
    { at: m => ({ ...park(m.P.cathal), car: 'swap' }), *run(m) { const q = m.actors.quill; yield* m.reach(park(m.P.yard), { r: 12, obj: 'deliver' }); yield* m.onFoot(); yield* m.reach(q, { r: 3.2, obj: 'deliver', foot: true }); yield* m.talk('end', { fixer: q }); } },
  ],
};
// 6. Trouble in Town: the set-up, the second book and the chase.
D.m6 = {
  n: 6, start: P => off(P.green, 0, 0.8), startPrompt: 'Talk to Sergeant Halligan', reward: m => m.g.profile.flags.final_yard ? 10000 : 2500, unlock: 'Navan is yours to roam. Thank you for playing Phase One', env: { time: 18.6, weather: 'cloudy' },
  setup(m, st) { const P = m.P, g = m.g; if (st === 0) { m.actor('halligan', 'sergeant', off(P.green, 0, 0.8), { team: 'friend' }).idle(g.player); const pc = m.car('patrol', 'police', off({ ...P.green, x: P.green.px, z: P.green.pz }, 6, 0), { owner: null, noEnter: true }); pc.lightsOn = true; } if (st <= 1) m.actor('podge', 'friend', off(P.office, 2, 0.6)).idle(g.player); if (st >= 1) { m.car('ride', 'saloon', st === 1 ? off({ ...P.office, x: P.office.px, z: P.office.pz }, -8, 0) : off({ ...P.yard, x: P.yard.px, z: P.yard.pz }, -9, 0), { taxi: true, name: 'Halfway Cabs No. 1' }); } if (st >= 2) D.m6.mercCar(m); g.police.enabled = st < 2 ? true : false; },
  mercCar(m) { const P = m.P; return m.car('merc', 'luxury', { ...off({ ...P.yard, x: P.yard.px, z: P.yard.pz }, 14, 0), h: P.yard.h + Math.PI }, { color: '#101114', owner: null, noEnter: true, name: 'Malachy\'s saloon' }); },
  stages: [
    { at: m => off(m.P.green, 2, 0), *run(m) { const g = m.g, pod = m.actors.podge; yield* m.talk('sergeant', { sergeant: m.actors.halligan }); yield* m.reach(off(m.P.office, 2, 0.6), { r: 14, obj: 'go_office', stop: true }); yield* m.onFoot(); for (let i = 0; i < 14; i++) g.fx.smoke.emit(m.P.office.x + (Math.random() - 0.5) * 4, 1 + Math.random() * 2, m.P.office.z + (Math.random() - 0.5) * 4, 0, 0.6, 0, 3 + Math.random() * 2, 0.8, 1.2, 0.25, 0.25, 0.25, 0.5, -0.1, 0.3); yield* m.reach(pod, { r: 3.2, obj: 'go_office', foot: true }); yield* m.talk('office', { friend: pod }, { choice: 'final_choice' }); } },
    { at: m => off(m.P.office, 0, 0), *run(m) { const g = m.g, P = m.P, p = g.player; yield* m.reach(P.yard, { r: 16, obj: 'go_yard', stop: true }); yield* m.onFoot(); m.obj('search'); m.barkEvery('yard_search', 10, 15); const spots = [off(P.yard, -7, 1.2), off(P.yard, 8, 1.4), off(P.yard, 1, 1.6)]; for (let i = 0; i < 3; i++) { yield* m.reach(spots[i], { r: 1.8, foot: true, prompt: 'Search', obj: 'search', sub: i === 2 ? '1 place left to look' : (3 - i) + ' places left to look' }); g.audio.playOneShot('pickup', { volume: 0.5 }); m.bark('find' + (i + 1)); yield* m.wait(1.2); } m.stopBarks(); } },
    { at: m => off(m.P.yard, 0, 0), *run(m) {
        const g = m.g, P = m.P, p = g.player, merc = D.m6.mercCar(m); { const lv = p.lastVehicle; if (!m.cars.ride && !(lv && !lv.disposed && lv.health > 0.2 && Math.hypot(lv.x - p.x, lv.z - p.z) < 80)) m.car('ride', 'saloon', off({ ...P.yard, x: P.yard.px, z: P.yard.pz }, -9, 0), { taxi: true, name: 'Halfway Cabs No. 1' }); } // make sure there is something to give chase in
        const q = m.actor('quill', 'fixer', off(P.yard, 9, 1.2), { invulnerable: true }); q.goTo(off(P.yard, 3, 1).x, off(P.yard, 3, 1).z, false, a => a.idle(p)); m.obj('confront'); yield* m.reach(q, { r: 4.5, foot: true, follow: true }); yield* m.talk('confront', { fixer: q }); merc.doorWorld(0, _v); q.goTo(_v.x, _v.z, true); m.obj('chase', 'He is making for his car'); let t = 0; while (Math.hypot(q.x - _v.x, q.z - _v.z) > 1.6 && t < 9) t += yield; q.enter(merc, 0); g.audio.playOneShot('engine_start', { position: merc.pos, volume: 0.8 }); merc.noEnter = true; } },
    { at: m => ({ ...off({ ...m.P.yard, x: m.P.yard.px, z: m.P.yard.pz }, -9, 0), car: 'ride' }), *run(m) {
        const g = m.g, P = m.P, p = g.player, merc = D.m6.mercCar(m); let q = m.actors.quill; if (!q || q.removed) { q = m.actor('quill', 'fixer', { x: merc.x, z: merc.z }); } if (q.vehicle !== merc) q.enter(merc, 0); const drv = m.drive(merc, { maxSpeed: 23, care: 1 }); drv.flee(p); merc.lightsOn = true; m.obj('chase', 'Ram him or box him in'); m.barkEvery('chase', 10, 15); const mk = m.mark(merc.x, merc.z, { r: 3, follow: merc, color: '#ff5a4d', type: 'enemy' }); m.navTo = merc; let far = 0, slow = 0, h0 = merc.health;
        for (;;) { const dt = yield; const d = Math.hypot(p.x - merc.x, p.z - merc.z); far = d > 380 ? far + dt : 0; if (far > 6) { m.fail('fail_escaped'); return; } m.vars.chaseT = (m.vars.chaseT || 0) + dt; slow = m.vars.chaseT > 9 && Math.abs(merc.speed) < 2.2 && d < 14 ? slow + dt : Math.max(0, slow - dt * 0.5); if (merc.health < 0.45 || drv.dead || slow > 3.5 || merc.health < h0 - 0.4) break; drv.maxSpeed = d > 120 ? 17 : 23; m.objSub = d > 150 ? 'He is getting away' : 'Ram him or box him in'; }
        drv.stop(); m.stopBarks(); m.unmark(mk); m.navTo = null; m.obj('stop', 'Get out and walk up to his car'); g.audio.playOneShot('engine_stall', { position: merc.pos, volume: 0.8 }); yield* m.wait(1.2); yield* m.onFoot(); yield* m.reach(merc, { r: 5, foot: true, follow: true }); if (q.vehicle) q.exit(); q.idle(p); q.hands = 1; yield* m.wait(0.8); yield* m.talk('stopped', { fixer: q });
        // endings
        const law = !g.profile.flags.final_yard; g.profile.flags.ending = law ? 'law' : 'yard'; m.obj('finish'); const sg = m.actor('halligan', 'sergeant', { x: q.x + 2.2, z: q.z + 1.5 }, {}); const pod = m.actor('podge2', 'friend', { x: p.x + 1.6, z: p.z + 1.2 }, {}); sg.idle(p); pod.idle(p); yield* m.fadeTo(() => { g.env.time = law ? 9.2 : 22.4; if (!law) { m.hide(sg); } });
        yield* m.talk(law ? 'ending_law' : 'ending_yard', { sergeant: sg, friend: pod, fixer: q }); yield* m.talk(law ? 'epilogue_law' : 'epilogue_yard', {}); } },
  ],
  cleanup(m) { m.g.police.enabled = true; },
};

// ------------------------------------------------------------------------------------------------ runner
export class Missions {
  constructor(game) { this.game = game; this.markers = new Markers(game); this.active = null; this.result = null; this.startMark = null; this.P = null; this.autoT = 0; this.defs = D; }
  start(data, fresh) { this.P = places(this.game); this.active = null; this.result = null; this.refreshStart(); this.autoT = fresh ? 1.5 : 0; }
  end() { if (this.active) this.cleanup(this.active, true); this.active = null; this.result = null; this.markers.clear(); this.startMark = null; }
  next() { const done = this.game.profile?.done || []; return ORDER.find(id => !done.includes(id)) || null; }
  canSave() { return !this.active; }
  refreshStart() { if (this.startMark) { this.markers.remove(this.startMark); this.startMark = null; } const id = this.next(); if (!id || this.active) return; const s = D[id].start(this.P); this.startMark = this.markers.add(s.x, s.z, { r: 1.6, color: '#f0b840', type: 'mission' }); this.startMark.id = id; }
  hudObjective() { const a = this.active; return a && a.objText ? { text: a.objText, sub: a.objSub, timer: a.vars.timer ?? null } : null; }
  navTarget() { const a = this.active; if (!a || !a.navTo) return null; const n = a.navTo; this._nav = this._nav || { x: 0, z: 0 }; this._nav.x = n.x; this._nav.z = n.z; return this._nav; }
  addBlips(b) { this.markers.addBlips(b); const a = this.active; if (!a) return; for (const k in a.actors) { const x = a.actors[k]; if (x.removed || x.hidden || x.vehicle || x.health <= 0) continue; b.push({ x: x.x, z: x.z, type: x.team === 'enemy' ? 'enemy' : 'friend' }); } if (a.chasers) for (const d of a.chasers) if (!d.dead) b.push({ x: d.v.x, z: d.v.z, type: 'enemy' }); }
  onImpact(v, dv) { this.active?.onImpact?.(v, dv); }
  onArrested() { if (!this.active) return false; this.failNow(TXT[this.active.id].fail.fail_caught ? 'fail_caught' : 'arrested', 'station'); return true; }
  onPlayerDown() { if (!this.active) return false; this.failNow(TXT[this.active.id].fail.fail_down ? 'fail_down' : 'down', 'clinic'); return true; }

  begin(id, stage = 0, retry = false, vars = null) {
    const g = this.game, def = D[id]; if (!def) return; if (this.startMark) { this.markers.remove(this.startMark); this.startMark = null; } g.activities?.cancel?.(true); g.dialogue.abort();
    const a = this.active = new Run(this, id, def); a.stage = stage; if (vars) a.vars = JSON.parse(JSON.stringify(vars)); g.waypoint = null; this.result = null;
    if (def.env && (stage === 0 || retry)) { if (!retry) g.env.time = def.env.time; g.env.setWeather(def.env.weather, false); }
    const p = g.player; if (retry) { if (p.vehicle) p.leaveVehicleInstant(); p.state = 'foot'; p.health = Math.max(p.health, 70); p.stamina = 100; g.police.clear(true); }
    def.setup(a, stage); def.hook?.(a);
    if (retry) { const at = def.stages[stage].at(a); const car = at.car ? a.cars[at.car] : null; if (car) { car.teleport(at.x, at.z, at.h || 0); p.teleport(at.x + 2, at.z, at.h || 0); p.enterVehicle(car, true); if (at.riders) { let s = 2; for (const k in a.actors) { const x = a.actors[k]; if (x.cast === 'duo1' || x.cast === 'duo2') x.enter(car, s++); } } } else p.teleport(at.x, at.z, at.h || 0); g.cam.snap(at.h || 0); g.ui.fade(false, 0.6); }
    else { g.ui.showMissionIntro(def.n, a.T.title, a.T.tagline || ''); g.audio.playOneShot('mission_start', { volume: 0.7 }); }
    a.snap[stage] = JSON.parse(JSON.stringify(a.vars)); a.gen = def.stages[stage].run(a);
  }
  update(dt) {
    const g = this.game, p = g.player; this.markers.update(dt); const a = this.active;
    if (!a) {
      if (this.autoT > 0) { this.autoT -= dt; if (this.autoT <= 0 && this.next() === 'm1') this.begin('m1'); return; }
      const sm = this.startMark; if (sm && p.state !== 'dead' && !g.dialogue.blocking && !g.activities?.busy) { const d = Math.hypot(p.x - sm.x, p.z - sm.z); const ok = p.state === 'foot' ? d < 2.6 : (p.state === 'driving' && d < 7 && Math.abs(p.vehicle.speed) < 2); if (ok) { if (g.police.level > 0) g.hud.prompt = 'Lose Meath Patrol first'; else { g.hud.prompt = 'E ' + (D[sm.id].startPrompt || 'Start') + '  ·  ' + TXT[sm.id].title; if (g.input.pressed('KeyE')) this.begin(sm.id); } } }
      return;
    }
    a.time += dt;
    try {
      a.def.watch?.(a, dt); for (const w of a.watchers) w(dt); for (const d of a.drivers) d.update(dt);
      for (const t of a.tickers) { t.t -= dt; if (t.t <= 0) { t.t = t.min + Math.random() * (t.max - t.min); if (!g.dialogue.blocking && (!t.cond || t.cond())) a.bark(t.beat); } }
      if (!a.failed) { const r = a.gen.next(dt); if (r.done && !a.failed) { a.stage++; a.watchers.length = 0; a.tickers.length = 0; if (a.stage >= a.def.stages.length) { this.complete(); return; } a.snap[a.stage] = JSON.parse(JSON.stringify(a.vars)); a.gen = a.def.stages[a.stage].run(a); g.audio.playOneShot('checkpoint', { volume: 0.4 }); } }
    } catch (err) { console.error('mission script error', err); a.failed = a.failed || 'error'; }
    if (a.failed) this.failNow(a.failed);
  }
  cleanup(a, all) {
    const g = this.game; try { a.gen?.return(); } catch (e) { /* ignore */ } a.def.cleanup?.(a); g.dialogue.abort(); for (const m of a.marks.slice()) this.markers.remove(m); a.marks.length = 0; const pv = g.player?.vehicle;
    for (const k in a.actors) g.actors.remove(a.actors[k]); for (const k in a.cars) { const v = a.cars[k]; if (v.disposed) continue; v.keep = false; if (v === pv && !all) { v.noEnter = false; continue; } if (v === pv) g.player.leaveVehicleInstant(); g.vehicles.remove(v); }
    a.drivers.length = 0; a.chasers = null;
  }
  failNow(key, respawn) {
    const g = this.game, a = this.active; if (!a) return; const T = TXT[a.id]; const reason = T.fail[key] || (key === 'arrested' ? 'Meath Patrol lifted you before the job was done.' : key === 'down' ? 'You were knocked out before the job was done.' : key === 'fail_generic' ? 'That is not how you treat your friends.' : 'The job fell apart.');
    const spoken = T.beats[key]?.[0]; this.result = { type: 'fail', id: a.id, stage: a.stage, vars: a.snap[a.stage] || {}, respawn: respawn || null }; this.cleanup(a, true); this.active = null; if (spoken) g.ui.showSubtitle(g.dialogue.who(spoken[0]).short, g.dialogue.line(spoken), 5);
    g.audio.playOneShot('mission_fail', { volume: 0.7 }); g.state = 'paused'; g.input.unlock(); g.ui.showMissionFailed({ title: T.title, reason });
  }
  complete() {
    const g = this.game, a = this.active, def = a.def, T = a.T; const reward = def.reward ? def.reward(a) : 0, bonus = def.bonus ? def.bonus(a) : 0; const stats = [['Time', mmss(a.time)], ...(def.stats ? def.stats(a) : [])];
    g.profile.money += reward + bonus; if (!g.profile.done.includes(a.id)) g.profile.done.push(a.id); g.profile.stats.missions = g.profile.done.length; this.result = { type: 'pass', id: a.id }; this.cleanup(a, false); this.active = null; def.done?.(a);
    g.audio.playOneShot('mission_pass', { volume: 0.8 }); g.state = 'paused'; g.input.unlock(); g.ui.showMissionComplete({ title: T.title, reward, bonus, stats, unlocked: def.unlock || null });
  }
  retry() { const r = this.result, g = this.game; if (!r || r.type !== 'fail') return; g.ui.hideMissionFailed?.(); g.state = 'playing'; g.ui.fade(true, 0.01); this.begin(r.id, r.stage, true, r.vars); g.resume(); }
  abandon() { const r = this.result, g = this.game; if (this.active) { this.cleanup(this.active, true); this.active = null; } g.ui.hideMissionFailed?.(); this.result = null; if (r?.respawn) g.respawn?.(r.respawn, true); else if (g.player.state === 'dead') g.respawn?.('clinic', true); this.refreshStart(); }
  continueAfterResult() { const g = this.game; g.ui.hideMissionComplete?.(); const r = this.result; this.result = null; this.refreshStart(); g.saveGame(false); const n = this.next(); if (r?.type === 'pass') { if (n) g.ui.toast('Next job: ' + TXT[n].title + '. Look for the gold marker on the map (M).', 'info'); else g.ui.toast('That is the story told. The town is yours.', 'success'); } }
}
