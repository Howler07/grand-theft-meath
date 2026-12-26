// Side content: taxi fares, courier runs, vehicle recovery, time trials, lost front pages, garages, the sports
// shop, the safehouse and small roadside encounters. One job runs at a time; everything is torn down in end().
import * as THREE from 'three';
import { ACTIVITIES, BARKS, PLACES } from './story.js';
import { WEAPONS } from './weapons.js';
import { FoodJob, HotRun, sellSite, kitchens } from './paidjobs.js';
import { spot, off, Markers } from './worldutil.js';
import { F } from '../world/roadgraph.js';
import { paintMaterial, PAINTS } from '../entities/vehiclemodels.js';
import { randomVehicleKey } from '../entities/vehicle.js';
import { clamp, clamp01, fmtMoney, pick } from '../core/util.js';

const _v = new THREE.Vector3();
const DEPOT = 'Boyne Parcel Depot', GARAGE2 = 'Second Gear Motors';
const OUT_OF_CAR = 15, STOPPED = 1.5;
const R = Math.random;
const any = a => pick(a, R());
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Waypoints are rough; each is snapped to a junction on a main road and joined up by the road graph.
const COURSES = [
  { id: 'flowerhill', name: 'The Flower Hill Climb', way: [[150, -200], [288, -511], [271, -1114], [200, -1300], [-250, -1420], [-650, -1600]] },
  { id: 'railway', name: 'Railway Street Dash', way: [[-236, 156], [-131, 392], [-190, 850], [-330, 1300], [-330, 1750], [-270, 2600]] },
  { id: 'athlumney', name: 'The Athlumney Loop', way: [[930, 180], [1590, 300], [1700, 900], [1300, 1090], [900, 1000], [720, 850], [650, 120]] },
];
const MEDALS = [{ name: 'Bronze', speed: 11, pay: 50 }, { name: 'Silver', speed: 14, pay: 120 }, { name: 'Gold', speed: 17, pay: 250 }];

// Lost front pages: rough position, then metres along the road and metres in from the footpath line.
const PAGES = [
  [16, 2, 0, 1], [-150, 92, 0, -0.4], [50, 72, 0, 0.3], [53, -79, 0, 0.6], [-131, 392, -5, 0.3], [-60, 198, 4, 0.8],
  [-296, -35, 0, 0.8], [297, -550, 0, 0.6], [418, 578, 0, 1], [610, 315, 0, 1.5], [-657, -775, 0, 1.5], [-1003, 1302, 0, 1.5],
];

const SHOP = {
  hello: [
    "Rathbawn Sporting Goods. We sell sport. Some of it's quite loud.",
    "Browse away. The till's watching, and so am I.",
    "Is it for a match? Which side? No, don't tell me.",
    "Mind the tent. It's been up since June and nobody can get it down.",
    "We'd a sale on last week. You missed it. So did everyone.",
    "No refunds. There's a sign. There's a second sign about the first sign.",
  ],
  hurley: "That's ash. It'll outlast your knees.",
  gun: "For the clay pigeons, is it? They've had it coming.",
  ammo: "That's a great many clay pigeons.",
  poor: "You're short. You're close, the way Dublin's close.",
  no: "There's nothing under this counter but my lunch.",
  bye: "Safe home. Close the door, I'm heating the county.",
};
const STRANDED = {
  call: ["Hello! You there! Are you any good with cars?", "Over here! It's making the noise again!", "You wouldn't have a minute? Or a mechanic?"],
  talk: ["It coughed twice and died. Like an uncle of mine.", "The light's been on since Easter. I thought it was decorative.", "I rang for help. They said between two and Thursday."],
  yes: ["You're very good. I'll bring the good umbrella.", "Lovely. I'll leave a note on the dash. It'll know where I am."],
  no: ["No bother. I've a flask and a crossword.", "Grand so. I'll wave at someone else."],
  bye: ["That's me. Here, take this, and don't argue. Well, argue a bit.", "Smashing. I'll go back for the car when I'm over it."],
};
const WALLET = {
  owner: ["My wallet! I'd only checked every pocket nine times.", "You found it! And the library card. I'm back in business.", "You're a decent sort. I was about to blame the dog."],
  keep: "Finders keepers, says you. The photo of the greyhound looks disappointed.",
};

// ------------------------------------------------------------------------------------------------ jobs
// Every job has: update(dt), describe(o) filling { text, sub, timer }, target {x,z} | null, dispose(silent).

class TaxiJob {
  constructor(A, v) {
    this.A = A; this.game = A.game; this.v = v; this.state = 'seek'; this.wait = 1.2; this.out = 0; this.fares = 0; this.earned = 0; this.a = null; this.m = null; this.target = null;
    this.hp = v.health; this.sp = v.speed; A.intro(ACTIVITIES.taxi.intro);
  }
  update(dt) {
    const A = this.A, p = this.game.player, v = this.v;
    if (v.disposed || v.sinking || v.health <= 0) { A.fail(this, ACTIVITIES.taxi.fail[0]); return; }
    const inside = p.state === 'driving' && p.vehicle === v;
    if (inside) this.out = 0; else { this.out += dt; if (this.out > OUT_OF_CAR) { this.finish(); return; } }
    if (this.game.input.pressed('KeyT') && !this.game.inputBlocked) { this.finish(); return; }
    const stopped = inside && Math.abs(v.speed) < STOPPED;
    switch (this.state) {
      case 'seek': this.wait -= dt; if (this.wait <= 0) this.offer(); break;
      case 'pickup': {
        const d = dist(v.x, v.z, this.a.x, this.a.z);
        if (d < 45) A.wave(this.a, dt);
        if (stopped && d < 6) { this.state = 'board'; A.startBoarding(this); A.unmark(this); }
        break;
      }
      case 'board':
        if (Math.abs(v.speed) > 3 && dist(v.x, v.z, this.a.x, this.a.z) > 9) { this.state = 'pickup'; this.a.idle(p); this.mark(this.a.x, this.a.z, 3); break; }
        if (A.boarding(this, dt)) this.depart();
        break;
      case 'ride': this.ride(dt, stopped); break;
      case 'alight': this.wait -= dt; if (this.wait <= 0) this.alight(); break;
    }
  }
  mark(x, z, r) { this.A.unmark(this); this.m = this.A.markers.add(x, z, { r }); this.target = { x, z }; }
  offer() {
    const s = this.A.randomStop(this.v.x, this.v.z, 250, 600); if (!s) { this.wait = 3; return; }
    this.a = this.A.cast(any(['shopper', 'commuter', 'business', 'tourist']), s.x, s.z, s.h - Math.PI / 2); this.a.idle(this.game.player);
    this.mark(s.px, s.pz, 3); this.state = 'pickup'; this.game.audio.playOneShot('ui_select', { volume: 0.5 });
  }
  depart() {
    const v = this.v, s = this.A.randomStop(v.x, v.z, 400, 1300); if (!s) { this.A.fail(this, 'The fare forgot where they were going. So did you.'); return; }
    this.d = dist(v.x, v.z, s.px, s.pz); this.par = this.d / 9 + 25; this.t = 0; this.hits = 0; this.hitCool = 0; this.chat = 16; this.hp = v.health; this.sp = v.speed;
    this.mark(s.px, s.pz, 3.6); this.state = 'ride'; this.A.bark(this.a, 'taxi_fare_hello', 'Fare');
  }
  ride(dt, stopped) {
    const v = this.v; this.t += dt; this.hitCool -= dt; this.chat -= dt;
    if (this.hitCool <= 0 && (this.hp - v.health > 0.03 || Math.abs(v.speed - this.sp) > 6)) { this.hits++; this.hitCool = 1; if (this.chat < 13) { this.chat = 16; this.A.bark(this.a, 'taxi_fare_scared', 'Fare'); } }
    this.hp = v.health; this.sp = v.speed;
    if (this.chat <= 0) { this.chat = 22; if (this.t > this.par * 0.75) this.A.bark(this.a, 'taxi_fare_hurry', 'Fare'); }
    if (stopped && dist(v.x, v.z, this.target.x, this.target.z) < 7) { this.state = 'alight'; this.wait = 0.5; this.A.unmark(this); this.target = null; }
  }
  tip() { return 0.6 * Math.max(0, 1 - this.hits * 0.22) * clamp01(1 - (this.t - this.par) / this.par); }
  alight() {
    const A = this.A, base = 8 + this.d * 0.016, tip = base * this.tip(), sum = Math.round(base + tip);
    A.bark(this.a, this.hits > 2 ? 'taxi_fare_scared' : 'taxi_fare_thanks', 'Fare'); A.dismiss(this.a); this.a = null;
    A.pay(sum, tip >= 1 ? `Fare, with a ${fmtMoney(tip)} tip` : 'Fare, no tip'); this.fares++; this.earned += sum;
    const s = A.side('taxi'); s.fares = (s.fares || 0) + 1; s.earned = (s.earned || 0) + sum; this.state = 'seek'; this.wait = 3;
  }
  finish() {
    const n = this.fares, e = this.earned; this.A.close(this);
    this.game.ui.toast(n ? `Shift over: ${plural(n, 'fare')}, ${fmtMoney(e)}` : 'Shift over. Not a single fare.', n ? 'success' : 'info');
    if (n) this.game.ui.showSubtitle('', any(ACTIVITIES.taxi.success), 4);
  }
  describe(o) {
    const tot = this.fares ? ` · ${plural(this.fares, 'fare')}, ${fmtMoney(this.earned)}` : '';
    if (this.out > 0) { o.text = 'Get back in the car'; o.sub = 'Or the shift is over' + tot; o.timer = OUT_OF_CAR - this.out; return; }
    o.sub = 'T to finish up' + tot;
    if (this.state === 'seek') o.text = 'Waiting on a fare';
    else if (this.state === 'pickup') o.text = 'Collect the fare';
    else if (this.state === 'board') o.text = 'Hold on till they get in';
    else if (this.state === 'ride') { o.text = 'Drop the fare off'; const left = this.par - this.t; if (left > 0) o.timer = left; else o.sub = 'Running late, the tip is shrinking' + tot; }
    else o.text = 'Dropping off';
  }
  dispose() { this.A.unmark(this); if (this.a) this.A.dismiss(this.a); this.a = null; }
}

class CourierJob {
  constructor(A) {
    this.A = A; this.game = A.game; this.stops = []; this.i = 0; this.earned = 0; this.m = null; this.target = null; this.time = 0;
    let x = A.game.player.x, z = A.game.player.z; const n = R() < 0.5 ? 4 : 5;
    for (let k = 0; k < n; k++) { const s = A.randomStop(x, z, 300, 1100, { street: residential, avoid: this.stops }); if (!s) continue; this.time += (dist(x, z, s.px, s.pz) / 7.5 + 30) * 1.35; /* straight-line metres: the roads are about 1.4 times longer */ this.stops.push(s); x = s.px; z = s.pz; }
    this.total = this.time; this.empty = !this.stops.length; if (this.empty) return; this.next(); A.intro(ACTIVITIES.courier.intro);
  }
  next() { const s = this.stops[this.i]; this.A.unmark(this); this.m = this.A.markers.add(s.x, s.z, { r: 1.3 }); this.target = { x: s.x, z: s.z }; }
  update(dt) {
    const A = this.A, p = this.game.player; if (this.empty) { A.close(this); this.game.ui.toast('No parcels today. Try again in a bit.', 'info'); return; }
    this.time -= dt; if (this.time <= 0) { A.fail(this, any(ACTIVITIES.courier.fail), this.earned ? `${plural(this.i, 'parcel')} delivered, ${fmtMoney(this.earned)}` : null); return; }
    if (A.quitKey(dt)) { A.fail(this, 'The parcels are going back to the depot, where parcels go to think.'); return; }
    this.d = dist(p.x, p.z, this.target.x, this.target.z);
    if (p.state !== 'foot' || this.d > 1.7 || !A.prompt('E Hand over the parcel')) return;
    p.char.play('interact', 0.6); this.game.audio.playOneShot('checkpoint', { volume: 0.6 }); A.bark(null, 'courier_customer', 'Customer');
    this.i++; this.earned += 35; const s = A.side('courier'); s.parcels = (s.parcels || 0) + 1; A.pay(35, 'Parcel delivered');
    if (this.i < this.stops.length) { this.next(); return; }
    const bonus = Math.round(clamp(this.time * 0.4, 0, 100)); s.runs = (s.runs || 0) + 1; if (bonus > 0) A.pay(bonus, 'Time bonus'); A.win(this, any(ACTIVITIES.courier.success), `Run finished: ${fmtMoney(this.earned + bonus)}`);
  }
  describe(o) {
    o.timer = this.time; const near = this.d < 30; o.text = near && this.game.player.state === 'driving' ? 'Get out and bring it to the door' : `Deliver parcel ${this.i + 1} of ${this.stops.length}`;
    o.sub = 'T twice to give up';
  }
  dispose() { this.A.unmark(this); }
}

class RecoveryJob {
  constructor(A, home) {
    this.A = A; this.game = A.game; this.home = home; this.time = 720; this.m = null; this.target = null; this.v = null; this.got = false;
    const p = A.game.player, s = A.randomStop(p.x, p.z, 600, 1500, { clear: true }); if (!s) return;
    const v = this.v = this.game.vehicles.spawn(randomVehicleKey(R()), s.px, s.pz, s.h, { owner: 'player', health: 0.35, asleep: true });
    v.keep = true; v.in.handbrake = true; v.invulnerable = true; this.m = A.markers.add(s.px, s.pz, { r: 3.2 }); this.target = { x: s.px, z: s.pz }; A.intro(ACTIVITIES.recovery.intro);
  }
  update(dt) {
    const A = this.A, p = this.game.player, v = this.v;
    if (!v) { A.close(this); this.game.ui.toast('Nothing to collect at the minute.', 'info'); return; }
    this.time -= dt; if (this.time <= 0) { A.fail(this, ACTIVITIES.recovery.fail[2]); return; }
    if (v.disposed || v.sinking || v.health <= 0) { A.fail(this, ACTIVITIES.recovery.fail[0]); return; }
    if (A.quitKey(dt)) { A.fail(this, ACTIVITIES.recovery.fail[1]); return; }
    const inside = p.state === 'driving' && p.vehicle === v;
    if (!this.got) {
      this.target.x = v.x; this.target.z = v.z; if (!inside) return;
      this.got = true; v.invulnerable = false; A.unmark(this); this.m = A.markers.add(this.home.px, this.home.pz, { r: 3.6 }); this.game.audio.playOneShot('checkpoint', { volume: 0.6 }); return;
    }
    this.target.x = inside ? this.home.px : v.x; this.target.z = inside ? this.home.pz : v.z;
    if (!inside || Math.abs(v.speed) > STOPPED || dist(v.x, v.z, this.home.px, this.home.pz) > 5) return;
    const sum = Math.round(90 + 170 * clamp01(v.health / 0.35)), s = A.side('recovery'); s.cars = (s.cars || 0) + 1; this.done = true;
    A.pay(sum, 'Recovery'); A.win(this, any(ACTIVITIES.recovery.success), null);
    A.fade(() => { if (v.disposed) return; if (p.vehicle === v) p.exitVehicle(); this.game.vehicles.remove(v); });
  }
  describe(o) {
    if (!this.v) return; o.timer = this.time; const inside = this.game.player.vehicle === this.v;
    o.text = !this.got ? 'Find the broken-down car' : inside ? `Bring it back to ${PLACES.garage}` : 'Get back in the broken-down car';
    o.sub = this.got ? `Condition ${Math.round(this.v.health * 100)}%, every knock costs you` : 'T twice to give up';
  }
  dispose() { this.A.unmark(this); const v = this.v; if (v && !v.disposed) { v.invulnerable = false; v.keep = false; v.loose = true; } }
}

class TrialJob {
  constructor(A, c, v) {
    this.A = A; this.game = A.game; this.c = c; this.v = v; this.i = 0; this.t = 0; this.out = 0; this.count = 3; this.said = 4; this.m = null; this.m2 = null; this.target = c.cps[0]; this.held = true;
    this.gold = c.length / MEDALS[2].speed; v.teleport(c.start.rx, c.start.rz, c.start.h); this.game.cam.snap(c.start.h); this.game.player.control = false; this.mark(); A.intro(ACTIVITIES.timetrial.intro);
    this.sub = MEDALS.map(m => `${m.name} ${mmss(c.length / m.speed)}`).reverse().join(' · ');
  }
  mark() {
    const A = this.A, a = this.c.cps[this.i], b = this.c.cps[this.i + 1]; A.unmark(this); this.m = A.markers.add(a.x, a.z, { r: 7, h: 4, color: b ? '#ffd447' : '#7dff8a' });
    if (b) this.m2 = A.markers.add(b.x, b.z, { r: 7, h: 1.2, color: '#58c7ff', blip: false }); this.target = a;
  }
  release() { if (this.held) { this.held = false; this.game.player.control = true; } }
  update(dt) {
    const A = this.A, g = this.game, p = g.player, v = this.v;
    if (v.disposed || v.sinking || v.health <= 0) { A.fail(this, "That's the car finished. The road won."); return; }
    if (this.count > 0) { const n = Math.ceil(this.count); if (n < this.said) { this.said = n; g.audio.playOneShot('ui_select', { volume: 0.7 }); } this.count -= dt; if (this.count > 0) return; this.release(); g.audio.playOneShot('checkpoint', { volume: 0.8 }); }
    this.t += dt; if (this.t > this.gold * 3) { A.fail(this, any(ACTIVITIES.timetrial.fail)); return; }
    if (A.quitKey(dt)) { A.fail(this, 'Called it a day. The chalk is safe.'); return; }
    if (p.state === 'driving' && p.vehicle === v) this.out = 0; else { this.out += dt; if (this.out > 10) A.fail(this, ACTIVITIES.timetrial.fail[2]); return; }
    if (dist(v.x, v.z, this.target.x, this.target.z) > 8.5) return;
    this.i++; if (this.i < this.c.cps.length) { g.audio.playOneShot('checkpoint', { volume: 0.7 }); this.mark(); return; }
    this.complete();
  }
  complete() {
    const A = this.A, g = this.game, P = g.profile, c = this.c, t = Math.round(this.t * 100) / 100; let medal = 0; for (let i = 0; i < 3; i++) if (t <= c.length / MEDALS[i].speed) medal = i + 1;
    const best = P.trials[c.id], had = A.side('medals')[c.id] || 0; let sum = 0; for (let i = had; i < medal; i++) sum += MEDALS[i].pay;
    if (!best || t < best) P.trials[c.id] = t; if (medal > had) A.side('medals')[c.id] = medal;
    const what = medal ? MEDALS[medal - 1].name : 'No medal'; g.ui.showBanner(what, `${c.name} · ${t.toFixed(1)} s`); if (sum) A.pay(sum, medal - had > 1 ? `${what} and everything below it` : `${what} medal`);
    A.win(this, medal ? any(ACTIVITIES.timetrial.success) : ACTIVITIES.timetrial.fail[0], best && t < best ? `Best time, by ${(best - t).toFixed(1)} s` : null);
  }
  describe(o) {
    if (this.count > 0) { o.text = `${this.c.name}: ${Math.ceil(this.count)}`; o.sub = this.sub; return; }
    if (this.out > 0) { o.text = 'Get back in the car'; o.timer = 10 - this.out; return; }
    o.text = `Checkpoint ${this.i + 1} of ${this.c.cps.length}`; o.sub = this.sub; o.timer = this.t;
  }
  dispose() { this.release(); this.A.unmark(this); }
}

// Lift for a stranded motorist.
class LiftJob {
  constructor(A, a) { this.A = A; this.game = A.game; this.a = a; this.state = 'walk'; this.t = 0; this.out = 0; this.v = null; this.m = null; this.target = null; a.follow(A.game.player, 2.4); }
  update(dt) {
    const A = this.A, p = this.game.player, v = this.v; this.t += dt;
    if (A.quitKey(dt)) { A.fail(this, 'They said they would walk. They said it twice.'); return; }
    if (this.state === 'walk') {
      if (this.t > 150) { A.fail(this, 'They got tired of waiting and rang a cousin.'); return; }
      const c = p.vehicle; if (p.state === 'driving' && Math.abs(c.speed) < STOPPED && dist(c.x, c.z, this.a.x, this.a.z) < 14) { this.v = c; this.state = 'board'; A.startBoarding(this); } return;
    }
    if (v.disposed || v.sinking || v.health <= 0) { A.fail(this, 'Two breakdowns in one day. They took it well.'); return; }
    if (this.state === 'board') {
      if (p.vehicle !== v || dist(v.x, v.z, this.a.x, this.a.z) > 18) { this.state = 'walk'; this.a.follow(p, 2.4); return; }
      if (!A.boarding(this, dt)) return; const s = A.randomStop(v.x, v.z, 400, 900); if (!s) { A.fail(this, 'They have decided to stay with the car.'); return; }
      this.pay = Math.round(clamp(40 + (dist(v.x, v.z, s.px, s.pz) - 400) * 0.1, 40, 90)); this.m = A.markers.add(s.px, s.pz, { r: 3.6 }); this.target = { x: s.px, z: s.pz }; this.state = 'ride'; return;
    }
    if (p.state === 'driving' && p.vehicle === v) this.out = 0; else { this.out += dt; if (this.out > OUT_OF_CAR) { A.fail(this, 'They got out and walked. They looked happier.'); } return; }
    if (Math.abs(v.speed) > STOPPED || dist(v.x, v.z, this.target.x, this.target.z) > 7) return;
    A.say(this.a, any(STRANDED.bye), 'Motorist'); A.dismiss(this.a); this.a = null; const s = A.side('events'); s.lifts = (s.lifts || 0) + 1; A.pay(this.pay, 'For the lift'); A.close(this);
  }
  describe(o) {
    if (this.state === 'ride') { if (this.out > 0) { o.text = 'Get back in the car'; o.timer = OUT_OF_CAR - this.out; } else { o.text = 'Give them a lift'; o.sub = `Worth ${fmtMoney(this.pay)}`; } }
    else { o.text = this.state === 'board' ? 'Hold on till they get in' : 'Get into a car and let them catch up'; o.sub = 'T twice to leave them to it'; }
  }
  dispose() { this.A.unmark(this); if (this.a) this.A.dismiss(this.a); this.a = null; }
}

// Bring a found wallet back to its owner.
class WalletJob {
  constructor(A, owner, cash) { this.A = A; this.game = A.game; this.a = owner; this.cash = cash; this.t = 0; this.target = { x: owner.x, z: owner.z }; this.m = A.markers.add(owner.x, owner.z, { r: 1.4 }); }
  update(dt) {
    const A = this.A, p = this.game.player; this.t += dt; if (this.t > 180 || dist(p.x, p.z, this.a.x, this.a.z) > 300) { A.fail(this, 'The owner went home to look down the back of the couch.'); return; }
    if (A.quitKey(dt)) { A.fail(this, 'You left it on a wall, where wallets go to be found.'); return; }
    A.wave(this.a, dt); if (p.state !== 'foot' || dist(p.x, p.z, this.a.x, this.a.z) > 2.4 || !A.prompt('E Hand back the wallet')) return;
    p.char.play('interact', 0.6); A.say(this.a, any(WALLET.owner), 'Owner'); const s = A.side('events'); s.wallets = (s.wallets || 0) + 1; A.pay(Math.max(10, Math.round(this.cash * 0.2)), 'Honesty'); A.close(this);
  }
  describe(o) { o.text = 'Bring the wallet to its owner'; o.sub = 'They are the one patting every pocket'; }
  dispose() { this.A.unmark(this); if (this.a) this.A.dismiss(this.a); this.a = null; }
}

// ------------------------------------------------------------------------------------------------ manager

export class Activities {
  constructor(game) { this.game = game; this.on = false; this.job = null; this._obj = { text: '', sub: '', timer: undefined }; }
  get busy() { return !!this.job; }

  // ---------------- session ----------------
  start() {
    if (this.on) this.end(); const g = this.game, P = g.profile; this.on = true; this.markers = new Markers(g); this.job = null; this.event = null; this.fx = null; this.leavers = []; this.junk = []; this.lastLine = {};
    this.quiet = 0; this.siteT = 0; this.pageT = 0; this.waveT = 0; this.quitT = 0; this.eventT = 180 + R() * 180; this.nearPage = null; this.pageBlip = { x: 0, z: 0, type: 'collectible' };
    P.collected = P.collected || []; P.trials = P.trials || {}; P.side = P.side || {};
    this.buildSites(); this.buildPages(); this.refreshSites();
  }
  end() {
    if (!this.on) return; this.cancel(true); if (this.fx) { this.fx = null; this.game.ui.fade(false, 0); if (this.game.player) this.game.player.control = true; }
    for (const l of this.leavers) this.game.actors.remove(l.a); for (const j of this.junk) if (!j.v.disposed) this.game.vehicles.remove(j.v); this.leavers.length = this.junk.length = 0;
    this.markers.clear(); for (const q of this.pages) if (q.mesh) this.game.scene.remove(q.mesh); this.pages.length = 0; this.sites.length = 0;
    for (const k in this.art) this.art[k].dispose(); this.art = null; this.nearPage = null; this.on = false;
  }
  cancel(silent) {
    if (this.event) this.clearEvent(); const j = this.job; if (!j) return; this.close(j); if (!silent) this.game.ui.toast('Job called off', 'info');
  }

  // ---------------- job plumbing ----------------
  begin(job) { this.job = job; this.quitT = 0; if (this.event) this.clearEvent(); this.siteT = 0; }
  close(job) { job.dispose(); if (this.job === job) this.job = null; this.siteT = 0; this.quiet = 0.4; }
  // Closing and opening lines take over the subtitle from any chat still queued up.
  narrate(line) { const D = this.game.dialogue; if (D?.queue) { D.queue.length = 0; D.barkT = Math.max(D.barkT, 4); } this.game.ui.showSubtitle('', line, 5); }
  win(job, line, toast) { this.close(job); this.game.audio.playOneShot('mission_pass', { volume: 0.5 }); this.narrate(line); if (toast) this.game.ui.toast(toast, 'success'); }
  fail(job, line, toast) { this.close(job); this.game.audio.playOneShot('mission_fail', { volume: 0.45 }); this.narrate(line); this.game.ui.toast(toast || 'Job over', 'warn'); }
  intro(lines) { this.narrate(any(lines)); }
  unmark(job) { if (job.m) this.markers.remove(job.m); if (job.m2) this.markers.remove(job.m2); job.m = job.m2 = null; }
  side(k) { const S = this.game.profile.side; return S[k] || (S[k] = {}); }
  pay(n, reason) {
    const g = this.game; n = Math.round(n); if (n <= 0) return; if (g.pay) { g.pay(n, reason); return; }
    g.profile.money += n; g.ui.toast(`+${fmtMoney(n)} · ${reason}`, 'money'); g.audio.playOneShot('cash', { volume: 0.6 });
  }
  charge(n) { const g = this.game; if (n > 0) { if (g.profile.money < n) return false; g.profile.money -= n; g.audio.playOneShot('cash', { volume: 0.6 }); } return true; }
  // Shows a prompt this frame; true on the frame its key is pressed. Prompts already claimed by another system win.
  prompt(text, key = 'KeyE') {
    const g = this.game; if (this.quiet > 0 || this.fx || g.hud.prompt) return false; g.hud.prompt = text;
    if (g.inputBlocked || !g.input.pressed(key)) return false; g.input.justPressed.delete(key); this.quiet = 0.3; return true;
  }
  // Giving up takes two presses of T within three seconds.
  quitKey(dt) {
    this.quitT -= dt; const g = this.game; if (g.inputBlocked || !g.input.pressed('KeyT')) return false; if (this.quitT > 0) return true;
    this.quitT = 3; g.ui.toast('Press T again to give up', 'info'); return false;
  }
  say(actor, text, name) { this.game.dialogue?.bark(text, name); actor?.say(1 + text.length * 0.05); }
  bark(actor, pool, name) { const P = BARKS[pool]; let i = Math.floor(R() * P.length); if (i === this.lastLine[pool]) i = (i + 1) % P.length; this.lastLine[pool] = i; this.say(actor, P[i], name); }
  cast(role, x, z, heading) { return this.game.actors.spawn({ role, x, z, heading, team: 'neutral', invulnerable: true, keep: true }); }
  wave(a, dt) { this.waveT -= dt; if (this.waveT <= 0) { this.waveT = 2.4; if (!a.vehicle) a.char.play('wave', 1.2); } }
  // Send someone on their way: out of the car, off down the footpath, gone once nobody is looking.
  dismiss(a) {
    if (!a || a.removed) return; if (a.vehicle) { if (a.vehicle.disposed) { this.game.actors.remove(a); return; } a.exit(); this.game.audio.playOneShot('door_close', { position: a.pos, volume: 0.5 }); }
    const s = spot(this.game, a.x, a.z), k = R() < 0.5 ? 1 : -1; a.goTo(s.x + s.dx * 25 * k, s.z + s.dz * 25 * k); this.leavers.push({ a, t: 0 });
  }
  startBoarding(job) { const v = job.v, two = v.key === 'sports' || v.key === 'van'; job.boardT = 0; job.seat = two ? 1 : v.hitsPoint(job.a.x, job.a.z, 99)?.lx < 0 ? 2 : 3; v.doorWorld(job.seat, _v); job.a.goTo(_v.x, _v.z, false, null, 0.6); }
  boarding(job, dt) {
    const v = job.v, a = job.a; job.boardT += dt; if (Math.abs(v.speed) > 3) return false; v.doorWorld(job.seat, _v); const d = dist(a.x, a.z, _v.x, _v.z);
    if (d > 1.1 && job.boardT < 9) { if (a.order.type === 'goto') { a.order.x = _v.x; a.order.z = _v.z; } else a.goTo(_v.x, _v.z, false, null, 0.6); return false; }
    a.idle(); a.enter(v, job.seat); this.game.audio.playOneShot('door_close', { position: v.pos, volume: 0.6 }); return true;
  }
  // Fade out, do something, fade back in. Runs on game time so it cannot outlive the session.
  fade(fn, after) { if (this.fx) return; this.game.ui.fade(true, 0.5); this.game.player.control = false; this.fx = { t: 0, fn, after, done: false }; }
  updateFade(dt) {
    const x = this.fx; x.t += dt; if (!x.done && x.t > 0.6) { x.done = true; x.fn(); }
    if (x.t > 1) { this.fx = null; this.game.ui.fade(false, 0.6); this.game.player.control = true; this.quiet = 0.3; x.after?.(); }
  }

  // ---------------- places ----------------
  // Kerbside spot on a proper road, kept clear of the junction at either end.
  roadSpot(x, z, maxCls = 7, side = 1, along = 0) {
    const G = this.game.world.graph, n = G.nearest(x, z, 300, e => e.cls >= 2 && e.cls <= maxCls && !(e.flags & (F.TUNNEL | F.ROUNDABOUT | F.LINK)) && e.len > 12); if (!n) return spot(this.game, x, z, side);
    const e = n.edge, o = G.pointAt(e, clamp(n.s + along, Math.min(8, e.len / 2), Math.max(e.len - 8, e.len / 2)), { x: 0, z: 0, dx: 0, dz: 0 }); return spot(this.game, o.x, o.z, side);
  }
  // Random roadside spot whose straight-line distance is in range and which can be reached by road without a silly detour.
  randomStop(x, z, dMin, dMax, { clear = false, street = townRoad, avoid = null } = {}) {
    const g = this.game, W = g.world, G = W.graph; let best = null, bs = 1e9, routes = 0;
    for (let k = 0; k < 60 && routes < 5; k++) {
      const a = R() * Math.PI * 2, r = dMin + (dMax - dMin) * R(), tx = x + Math.sin(a) * r, tz = z + Math.cos(a) * r; if (!W.inBounds(tx, tz, 250) || (k < 45 && Math.hypot(tx, tz) > Math.max(1700, Math.hypot(x, z)))) continue;
      const n = G.nearest(tx, tz, 70, k < 45 ? street : anyRoad); if (!n) continue; const s = spot(g, n.x, n.z, R() < 0.5 ? 1 : -1); if (!s.edge || !anyRoad(s.edge)) continue;
      const d = dist(x, z, s.px, s.pz); if (d < dMin || d > dMax || W.isWater(s.x, s.z)) continue; if (clear && !this.isClear(s.px, s.pz)) continue; if (avoid?.some(o => dist(o.px, o.pz, s.px, s.pz) < 150)) continue;
      const rt = G.routePoints(x, z, s.px, s.pz); routes++; if (!rt) continue; const sc = rt.length / d; if (sc < bs) { bs = sc; best = s; } if (sc < 1.7) break;
    }
    return best;
  }
  isClear(x, z) { for (const s of this.game.world.parking) if (Math.abs(s.x - x) < 5.5 && Math.abs(s.z - z) < 5.5) return false; for (const v of this.game.vehicles.list) if (Math.abs(v.x - x) < 6 && Math.abs(v.z - z) < 6) return false; return true; }

  buildSites() {
    this.sites = []; const has = id => this.game.profile.done.includes(id);
    const site = (x, z, r, type, color, use, open, job, foot) => { const s = { x, z, r, use, open, job, foot, m: this.markers.add(x, z, { r, type, color, h: foot ? 1.2 : 1 }) }; this.sites.push(s); return s; };
    const office = this.roadSpot(288, -511), depot = this.roadSpot(-452, 928), g1 = this.garage = this.roadSpot(271, -1114), g2 = this.roadSpot(772, 1049, 4), paint = this.roadSpot(-493, 870), shop = this.roadSpot(-136, 372);
    // the recovery ring sits a little up the road from the repair ring
    let rec = null; for (const k of [16, -16, 26, -26, 38, -38]) { rec = this.roadSpot(g1.rx + g1.dx * k, g1.rz + g1.dz * k); if (dist(rec.px, rec.pz, g1.px, g1.pz) > 11) break; }
    site(office.px, office.pz, 3, 'taxi', '#f2c230', v => { if (this.prompt('E Start taxi shift')) this.startTaxi(v); }, () => has('m1'), true, false);
    site(office.x, office.z, 1.1, 'safehouse', '#5fb36a', () => { if (this.prompt(`E ${PLACES.flat}`)) this.safehouse(); }, () => has('m1'), false, true);
    site(depot.px, depot.pz, 3, 'courier', '#e08a3c', () => { if (this.prompt('E Start courier run')) this.begin(new CourierJob(this)); }, null, true, false);
    // food runs start at any of three food places in the middle of town; the hot run and the list are down at the lock-ups
    const K = kitchens(this.game), from = (x, z) => K.slice().sort((a, b) => dist(a.x, a.z, x, z) - dist(b.x, b.z, x, z))[0]; for (const k of new Set([from(42, 33), from(-190, 110), from(216, -297)])) if (k) site(k.x, k.z, 1.2, 'food', '#ff8f4a', () => { if (this.prompt('E Start a food delivery shift')) this.begin(new FoodJob(this)); }, null, true, true);
    const lk = this.roadSpot(292, 140), ls = this.roadSpot(lk.rx + lk.dx * 34, lk.rz + lk.dz * 34);
    site(lk.x, lk.z, 1.2, 'hotrun', '#ff5a4d', () => { if (this.prompt('E Take the hot run')) this.begin(new HotRun(this, lk)); }, null, true, true);
    site(ls.px, ls.pz, 3, 'list', '#c9a4ff', v => sellSite(this, v), null, true, null);
    site(rec.px, rec.pz, 2.6, 'recovery', '#d9633c', () => { if (this.prompt('E Collect a broken-down car')) this.begin(new RecoveryJob(this, this.garage)); }, () => has('m4'), true, null);
    site(g1.px, g1.pz, 2.8, 'garage', '#8fd0ff', v => this.workshop(v, has('m4')), null, false, false);
    site(g2.px, g2.pz, 2.8, 'garage', '#8fd0ff', v => this.workshop(v, false), null, false, false);
    site(paint.px, paint.pz, 2.8, 'garage', '#d58cff', v => this.workshop(v, false), null, false, false);
    site(shop.x, shop.z, 1.1, 'shop', '#4caf7d', () => { if (this.prompt(`E ${PLACES.equipment}`)) this.shop(any(SHOP.hello)); }, null, false, true);
    for (const c of COURSES) { const k = this.buildCourse(c); if (!k) continue; site(k.start.px, k.start.pz, 3, 'race', '#f3efe4', v => { if (this.prompt(`E ${k.name}${this.game.profile.trials[k.id] ? `, best ${mmss(this.game.profile.trials[k.id])}` : ''}`)) this.begin(new TrialJob(this, k, v)); }, null, true, false); }
  }
  refreshSites() { const hide = !!this.game.missions?.active; for (const s of this.sites) { const on = !hide && (!s.job || !this.job) && (!s.open || s.open()); s.live = on; s.m.mesh.visible = on; s.m.blip = on; } }
  updateSites() {
    const p = this.game.player, v = p.state === 'driving' ? p.vehicle : null; if (!v && p.state !== 'foot') return; if (v && Math.abs(v.speed) > STOPPED) return;
    for (const s of this.sites) { if (!s.live || (s.foot === true && v) || (s.foot === false && !v)) continue; const dx = p.x - s.x, dz = p.z - s.z, r = s.r + 0.4; if (dx * dx + dz * dz < r * r) { s.use(v); return; } }
    if (v && v.taxi && !this.job && this.game.profile.done.includes('m1') && this.prompt('T Start taxi shift', 'KeyT')) this.startTaxi(v);
  }
  startTaxi(v) { if (v.health <= 0) { this.game.ui.toast('Nobody is getting into that', 'warn'); return; } this.begin(new TaxiJob(this, v)); }

  // ---------------- time trial courses ----------------
  buildCourse(c) {
    const G = this.game.world.graph, main = e => e.cls >= 2 && e.cls <= 5 && !(e.flags & F.TUNNEL), A = G.nearest(c.way[0][0], c.way[0][1], 200, main); if (!A) return null;
    A.s = clamp(A.s, Math.min(12, A.edge.len / 2), Math.max(A.edge.len - 12, A.edge.len / 2)); G.pointAt(A.edge, A.s, A);
    const nodes = []; for (let i = 1; i < c.way.length; i++) { const n = G.nearest(c.way[i][0], c.way[i][1], 500, main); if (n) nodes.push(n.s > n.edge.len / 2 ? n.edge.b : n.edge.a); }
    // leave the first road by whichever end gives the shorter run without doubling back
    const E = A.edge; let best = null; for (const dir of E.oneway ? [1] : [1, -1]) { const from = dir > 0 ? E.b : E.a, r = G.route(from, nodes[0]); if (!r || r[0]?.edge === E) continue; let l = dir > 0 ? E.len - A.s : A.s; for (const q of r) l += q.edge.len; if (!best || l < best.l) best = { l, dir, path: r }; } if (!best) return null;
    const path = best.path; for (let i = 1; i < nodes.length; i++) { const r = G.route(nodes[i - 1], nodes[i]); if (!r) return null; for (const q of r) path.push(q); }
    const start = spot(this.game, A.x, A.z, best.dir), pts = [A.x, A.z];
    const walk = (e, dir, s0) => { if (dir > 0) { for (let k = 0; k < e.n; k++) if (e.cum[k] > s0) pts.push(e.px[k], e.pz[k]); } else for (let k = e.n - 1; k >= 0; k--) if (e.cum[k] < s0) pts.push(e.px[k], e.pz[k]); };
    walk(E, best.dir, A.s); for (const q of path) walk(q.edge, q.dir, q.dir > 0 ? -1 : q.edge.len + 1);
    let length = 0; for (let i = 2; i < pts.length; i += 2) length += dist(pts[i], pts[i + 1], pts[i - 2], pts[i - 1]);
    const n = Math.max(3, Math.round(length / 200)), step = length / n, cps = []; let at = 0, want = step;
    for (let i = 2; i < pts.length; i += 2) { const x0 = pts[i - 2], z0 = pts[i - 1], l = dist(pts[i], pts[i + 1], x0, z0); while (l > 0 && want <= at + l && cps.length < n - 1) { const k = (want - at) / l; cps.push({ x: x0 + (pts[i] - x0) * k, z: z0 + (pts[i + 1] - z0) * k }); want += step; } at += l; }
    cps.push({ x: pts[pts.length - 2], z: pts[pts.length - 1] }); return { id: c.id, name: c.name, start, cps, length };
  }

  // ---------------- garages ----------------
  // any garage: repairs, respray, trackers, registration and parts (src/game/garage.js)
  workshop(v, free) { if ((this.job instanceof RecoveryJob && this.job.v === v) || this.job instanceof TrialJob || !v) return; if (this.prompt('E Workshop: repair, respray, tracker, register, parts')) this.game.garage.workshop(v, { free }); }
  repair(v, free) {
    const g = this.game, dmg = Math.round((1 - v.health) * 100); if ((this.job instanceof RecoveryJob && this.job.v === v) || this.job instanceof TrialJob) return;
    if (dmg < 1) { if (!g.hud.prompt && this.quiet <= 0) g.hud.prompt = 'Nothing wrong with it. Yet.'; return; }
    const cost = free ? 0 : Math.max(20, dmg); if (!this.prompt(`E Repair, ${cost ? fmtMoney(cost) : 'free'}`)) return;
    if (!this.charge(cost)) { g.ui.toast(`That's ${fmtMoney(cost)}, and you don't have it`, 'warn'); return; }
    this.fix(v); this.bark(null, 'garage_greeting', free ? 'mechanic' : 'Garage'); g.ui.toast('Good as new, near enough', 'success');
  }
  fix(v) { v.repair(); if (v.playerDriven) v.engineOn = true; this.game.audio.playOneShot('repair', { volume: 0.7 }); }
  respray(v) {
    const g = this.game, pol = g.police; if ((this.job instanceof RecoveryJob && this.job.v === v) || this.job instanceof TrialJob || !this.prompt(`E ${PLACES.respray}, €150`)) return;
    if (pol?.level > 0 && pol.seen) { g.ui.toast('Not with the Garda looking in the window', 'warn'); return; } if (v.key === 'police') { g.ui.toast('They would like to keep their name off that one', 'warn'); return; }
    if (!this.charge(150)) { g.ui.toast("A second coat is €150. You haven't the price of a first", 'warn'); return; }
    this.fade(() => { if (v.disposed) return; const c = any(PAINTS.filter(q => q !== v.vis.hex)); v.vis.paint.material = paintMaterial(c, g.quality.physicalPaint); v.vis.hex = c; this.fix(v); if (pol?.level > 0 && !pol.seen) pol.clear(false); }, () => g.ui.toast('New colour. Same driver, unfortunately', 'success'));
  }

  // ---------------- shop ----------------
  menu(line, prompt, options, extra) { this.game.dialogue.talk([['narrator', line]], { choice: { prompt, options: options.map(o => ({ label: o[0], lines: o[2] ? [['narrator', o[2]]] : [] })) }, onDone: i => options[i]?.[1]?.(), ...extra }); }
  shop(line) {
    const g = this.game, guns = g.profile.done.includes('m3'), opt = []; if (!g.combat.has('hurley')) opt.push([`${WEAPONS.hurley.name}, €40`, () => this.buy(40, () => g.combat.give('hurley'), SHOP.hurley)]);
    if (guns) { opt.push(['Something louder', () => this.shopGuns()]); if (GUNS.some(id => g.combat.has(id))) opt.push(['Ammunition', () => this.shopAmmo()]); } else opt.push(['Anything stronger?', () => this.shop(SHOP.no)]);
    opt.push(['Leave', null, SHOP.bye]); this.menu(line, `You have ${fmtMoney(g.profile.money)}.`, opt);
  }
  shopGuns() {
    const g = this.game, opt = GUNS.map(id => { const W = WEAPONS[id]; return g.combat.has(id) ? [`${W.name}, already yours`, () => this.shop('You have one of those. I remember. I remember everyone.')] : [`${W.name}, ${fmtMoney(W.price)}`, () => this.buy(W.price, () => g.combat.give(id, W.ammoPack), SHOP.gun)]; });
    opt.push(['Back', () => this.shop('Take your time.')]); this.menu('Back room. Wipe your feet.', 'What are you after?', opt);
  }
  shopAmmo() {
    const g = this.game, opt = GUNS.filter(id => g.combat.has(id)).map(id => { const W = WEAPONS[id]; return [`${W.ammoPack} for the ${W.name}, ${fmtMoney(W.ammoPrice)}`, () => this.buy(W.ammoPrice, () => g.combat.give(id, W.ammoPack), SHOP.ammo)]; });
    opt.push(['Back', () => this.shop('Take your time.')]); this.menu('By the box. No, I will not split a box.', 'What are you after?', opt);
  }
  buy(price, give, line) { if (!this.charge(price)) { this.shop(SHOP.poor); return; } give(); this.shop(line); }

  // ---------------- safehouse ----------------
  safehouse() {
    const g = this.game; this.menu('The spare room above Halfway Cabs. The kettle works. The window has opinions.', 'What now?', [
      ['Save game', () => g.saveGame(true)],
      ['Sleep for eight hours', () => { if (g.police?.level > 0) { g.ui.toast('Hard to nod off with sirens outside', 'warn'); return; } this.fade(() => { const s = g.env.serialize(); s.time += 8; if (s.time >= 24) { s.time -= 24; s.day = (s.day || 0) + 1; } g.env.restore(s); g.player.heal(100); }, () => g.saveGame(true)); }],
      ['Leave', null]]);
  }

  // ---------------- lost front pages ----------------
  buildPages() {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 96; const c = cv.getContext('2d'); c.fillStyle = '#efe8d6'; c.fillRect(0, 0, 128, 96); c.fillStyle = '#1d1b18'; c.font = 'bold 13px serif'; c.textAlign = 'center'; c.fillText('BOYNESIDE BUGLE', 64, 15); c.fillRect(6, 20, 116, 2); c.fillRect(6, 26, 74, 8); c.fillRect(6, 37, 60, 6); c.fillStyle = '#8b8578'; c.fillRect(84, 26, 38, 30); for (let y = 50; y < 92; y += 5) { c.fillRect(6, y, 34, 2); c.fillRect(45, y, 34, 2); if (y > 58) c.fillRect(84, y, 38, 2); }
    const gc = document.createElement('canvas'); gc.width = gc.height = 64; const q = gc.getContext('2d'), gr = q.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,226,150,0.9)'); gr.addColorStop(0.4, 'rgba(255,210,110,0.28)'); gr.addColorStop(1, 'rgba(255,200,90,0)'); q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
    this.art = { tex, glowTex, paper: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35 }), glow: new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }), sheet: new THREE.BoxGeometry(0.46, 0.34, 0.018).translate(0, 0.17, 0), leather: new THREE.MeshStandardMaterial({ color: 0x5a3620, roughness: 0.7 }), wallet: new THREE.BoxGeometry(0.2, 0.05, 0.14) };
    this.pages = []; this.spin = 0;
    ACTIVITIES.collectibles.forEach((page, i) => {
      const [x, z, along, out] = PAGES[i], s = spot(this.game, x, z), o = off(s, along, out), id = 'page' + (i + 1); if (this.game.profile.collected.includes(id)) return; const g = new THREE.Group();
      // folded once: two sheets leaning on a shared top edge
      for (const k of [1, -1]) { const m = new THREE.Mesh(this.art.sheet, this.art.paper); m.position.y = -0.17; m.position.z = k * 0.045; m.rotation.x = -k * 0.22; g.add(m); }
      const glow = new THREE.Sprite(this.art.glow); glow.scale.setScalar(1.7); g.add(glow); g.position.set(o.x, 1, o.z); g.visible = false; this.game.scene.add(g); this.pages.push({ id, page, x: o.x, z: o.z, mesh: g, d: 1e9 });
    });
  }
  updatePages(dt) {
    const p = this.game.player; this.spin += dt; this.pageT -= dt; if (this.pageT <= 0) { this.pageT = 0.2; let bd = 120 * 120; this.nearPage = null; for (const q of this.pages) { q.d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; q.mesh.visible = q.d < 80 * 80; if (q.d < bd) { bd = q.d; this.nearPage = q; } } }
    const q = this.nearPage; if (!q || !q.mesh.visible) return; for (const o of this.pages) if (o.mesh.visible) { o.mesh.rotation.y = this.spin * 1.1; o.mesh.position.y = 1 + Math.sin(this.spin * 1.8) * 0.07; }
    if (p.state === 'foot' && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < 1.96 && !this.game.missions?.active) this.collect(q);
  }
  collect(q) {
    const g = this.game, C = g.profile.collected; C.push(q.id); this.pages.splice(this.pages.indexOf(q), 1); g.scene.remove(q.mesh); this.nearPage = null; this.pageT = 0; const n = C.filter(id => /^page\d+$/.test(id)).length, all = ACTIVITIES.collectibles.length;
    g.audio.playOneShot('pickup', { volume: 0.8 }); g.ui.toast(`${q.page.name} (${n} of ${all})`, 'success'); g.ui.showSubtitle('', q.page.text, 5); this.pay(60, 'Front page'); if (n === all) { this.pay(1000, 'Every front page found'); g.audio.playOneShot('mission_pass', { volume: 0.6 }); }
  }

  // ---------------- roadside events ----------------
  updateEvent(dt) {
    const g = this.game, p = g.player, e = this.event;
    if (!e) { if (g.police?.level > 0) return; this.eventT -= dt; if (this.eventT <= 0) { this.eventT = this.spawnEvent(R() < 0.5 ? 'stranded' : 'wallet') ? 180 + R() * 180 : 5; } return; }
    e.t += dt; const d = dist(p.x, p.z, e.x, e.z); if (e.t > 180 || d > 350) { this.clearEvent(); return; }
    if (e.kind === 'stranded') {
      const v = e.v; if (v.disposed) { this.clearEvent(); return; } v.lightsOn = e.t % 1 < 0.5; if (d < 70) this.wave(e.a, dt); if (d < 28 && !e.called) { e.called = true; this.say(e.a, any(STRANDED.call), 'Motorist'); }
      if (p.state === 'foot' && dist(p.x, p.z, e.a.x, e.a.z) < 2.6 && this.prompt('E See what the matter is')) this.meetMotorist(e);
    } else { e.mesh.rotation.y += dt; if (p.state === 'foot' && d < 1.8 && this.prompt('E Pick up the wallet')) this.openWallet(e); }
  }
  // ahead: metres in front of the player. Returns false when there is nowhere suitable.
  spawnEvent(kind) {
    const g = this.game, p = g.player; if (this.event || this.job) return false;
    for (let k = 0; k < 8; k++) {
      const a = p.heading + (R() - 0.5) * 1.2, r = 130 + R() * 80, n = g.world.graph.nearest(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r, 50, townRoad); if (!n) continue; const s = spot(g, n.x, n.z, R() < 0.5 ? 1 : -1), d = dist(s.x, s.z, p.x, p.z);
      if (d < 120 || d > 220 || g.world.isWater(s.x, s.z) || !this.isClear(s.px, s.pz)) continue; const lx = s.dz, lz = -s.dx;
      if (kind === 'stranded') {
        const v = g.vehicles.spawn(randomVehicleKey(R()), s.px + lx, s.pz + lz, s.h, { owner: 'player', health: 0.3 }); v.keep = true; v.noEnter = true; v.in.handbrake = true;
        const o = off(s, v.spec.len / 2 + 1.6, 0.2), act = this.cast(any(['shopper', 'business', 'commuter']), o.x, o.z, s.h - Math.PI / 2); act.idle(p); this.event = { kind, t: 0, x: v.x, z: v.z, v, a: act, called: false }; return true;
      }
      const o = spot(g, s.x + s.dx * 45, s.z + s.dz * 45), od = dist(o.x, o.z, s.x, s.z); if (od < 30 || od > 60) continue; const act = this.cast(any(['shopper', 'tourist', 'commuter']), o.x, o.z, o.h - Math.PI / 2); act.idle(p);
      const mesh = new THREE.Group(); mesh.add(new THREE.Mesh(this.art.wallet, this.art.leather)); const gl = new THREE.Sprite(this.art.glow); gl.scale.setScalar(0.9); mesh.add(gl); mesh.position.set(s.x, 0.3, s.z); g.scene.add(mesh); this.event = { kind, t: 0, x: s.x, z: s.z, mesh, a: act, cash: 25 + Math.round(R() * 95) }; return true;
    }
    return false;
  }
  clearEvent(keepActor) { const e = this.event; if (!e) return; this.event = null; if (e.v && !e.v.disposed) { if (keepActor) { e.v.lightsOn = false; this.junk.push({ v: e.v }); } else this.game.vehicles.remove(e.v); } if (e.mesh) this.game.scene.remove(e.mesh); if (e.a && !keepActor) this.game.actors.remove(e.a); }
  meetMotorist(e) {
    e.a.idle(this.game.player); this.game.dialogue.talk([['narrator', any(STRANDED.talk)], ['narrator', "You couldn't drop me down the road, could you? I'd see you right."]], { actors: { narrator: e.a }, choice: { prompt: 'Give them a lift?', options: [{ label: 'Hop in, so', lines: [['narrator', any(STRANDED.yes)]] }, { label: "I've to be somewhere", lines: [['narrator', any(STRANDED.no)]] }] },
      onDone: i => { if (this.event !== e) return; const a = e.a; this.clearEvent(true); if (i === 0) this.begin(new LiftJob(this, a)); else this.dismiss(a); } });
  }
  openWallet(e) {
    const g = this.game; g.player.char.play('pickup', 0.6); g.audio.playOneShot('pickup', { volume: 0.6 });
    g.dialogue.talk([['narrator', `A wallet. ${fmtMoney(e.cash)}, a library card and a photo of a greyhound.`]], { choice: { prompt: 'Someone is up the road, patting every pocket.', options: [{ label: 'Bring it back', lines: [] }, { label: `Keep the ${fmtMoney(e.cash)}`, lines: [['narrator', WALLET.keep]] }] },
      onDone: i => { if (this.event !== e) return; const a = e.a; this.clearEvent(true); if (i === 0) { this.begin(new WalletJob(this, a, e.cash)); return; } this.dismiss(a); this.pay(e.cash, 'Found it'); if (!g.police || g.police.witnessed(e.x, e.z)) g.onCrime?.('theft', { x: e.x, y: 0, z: e.z }, 0.4); } });
  }

  // ---------------- frame ----------------
  update(dt) {
    const g = this.game, p = g.player; if (!this.on || !p) return; this.markers.update(dt); if (this.fx) this.updateFade(dt); if (this.leavers.length || this.junk.length) this.sweep(dt);
    if (p.state === 'dead' || g.missions?.active) { if (this.job || this.event) this.cancel(true); this.siteT = Math.min(this.siteT, 0.05); }
    this.siteT -= dt; if (this.siteT <= 0) { this.siteT = 0.5; this.refreshSites(); }
    if (g.dialogue?.blocking) { this.quiet = 0.3; return; } this.quiet -= dt; this.updatePages(dt); if (p.state === 'dead' || g.missions?.active || this.fx) return;
    if (this.job) this.job.update(dt); else this.updateEvent(dt); if (!g.dialogue?.blocking && !this.fx) this.updateSites();
  }
  // people who have been dropped off and cars nobody is coming back for
  sweep(dt) {
    const g = this.game, p = g.player; for (let i = this.leavers.length - 1; i >= 0; i--) { const l = this.leavers[i]; l.t += dt; if (l.a.removed || l.t > 60 || (l.t > 6 && !g.actors.inView(l.a.x, l.a.z)) || dist(l.a.x, l.a.z, p.x, p.z) > 90) { g.actors.remove(l.a); this.leavers.splice(i, 1); } }
    for (let i = this.junk.length - 1; i >= 0; i--) { const v = this.junk[i].v; if (v.disposed || dist(v.x, v.z, p.x, p.z) > 200) { if (!v.disposed) g.vehicles.remove(v); this.junk.splice(i, 1); } }
  }

  // ---------------- HUD ----------------
  hudObjective() { if (!this.job) return null; const o = this._obj; o.text = o.sub = ''; o.timer = undefined; this.job.describe(o); return o.text ? o : null; }
  navTarget() { return this.job ? this.job.target : null; }
  addBlips(b) {
    if (!this.on) return; this.markers.addBlips(b); if (this.game.missions?.active) return; const q = this.nearPage; if (q) { this.pageBlip.x = q.x; this.pageBlip.z = q.z; b.push(this.pageBlip); }
    const e = this.event; if (e) b.push({ x: e.x, z: e.z, type: 'collectible', color: '#ffb347' });
  }
}

const GUNS = ['pistol', 'smg', 'shotgun'];
const anyRoad = e => e.cls >= 3 && e.cls <= 7 && e.len > 25 && !(e.flags & (F.TUNNEL | F.ROUNDABOUT | F.LINK | F.BRIDGE));
const residential = e => e.cls === 7 && townRoad(e);
const townRoad = e => anyRoad(e) && !!(e.flags & (F.URBAN | F.SIDEWALK));
