// More ways to earn: food runs for the town's restaurants, driving jobs with the Garda already behind you, and a list
// of cars somebody wants. They plug into Activities the same way the taxi and the parcels do.
//  - Spudrunner (food): collect from a real food place in town and bring it to a door while it is hot and in one piece.
//    Heat falls with time, corners and knocks spill it, and good deliveries in a row raise the pay.
//  - The hot run: a car, a bag and a head start of nothing. Lose the Garda, then bring the bag to the far side of town.
//  - The list: three models at a time that a man at the lock-ups will pay for, by value and condition.
import { VEHICLES } from '../entities/vehiclemodels.js';
import { clamp, clamp01, fmtMoney, pick } from '../core/util.js';

const R = Math.random, any = a => pick(a, R()), dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz), plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const FOODS = { fast_food: ['a snack box and two cans', 'four batter burgers', 'a spice bag, extra spicy', 'a large single and curry sauce', 'two kebabs and a garlic cheese chip'], cafe: ['a full Irish in a box', 'two toasted specials and a flat white', 'scones for a meeting nobody wants to be at'], restaurant: ['a family curry', 'two steaks and the good chips', 'a set dinner for three', 'a lasagne the size of a doorstep'] };
const HOT = ["Still steaming! You're a credit to the roads.", 'That was quick. Suspiciously quick.', "Lovely. I'll put in a word with the potato."], WARM = ["It's grand. Warm is a type of hot.", 'Thanks. The microwave will finish what you started.'], COLD = ["That's a salad now.", 'I rang about this in a previous life.', 'Cold, and on its side. Like my uncle.'], SPILT = ['Is this soup? I ordered a burger.', "There's more on the bag than in it."];

// the front door of a food place, a step out from the wall towards the road
export function kitchens(g) {
  if (g._kitchens) return g._kitchens; const W = g.world, out = [];
  for (const p of W.pois) { if (!/^(fast_food|restaurant|cafe)$/.test(p.cat) || Math.hypot(p.x, p.z) > 1300) continue; const n = W.graph.nearest(p.x, p.z, 60); if (!n) continue; const d = Math.hypot(n.x - p.x, n.z - p.z) || 1; out.push({ x: p.x + (n.x - p.x) / d * 1.5, z: p.z + (n.z - p.z) / d * 1.5, cat: p.cat, name: p.name || W.nameGen.make(p.id, p.cat).text }); }
  return g._kitchens = out;
}

export class FoodJob {
  constructor(A) {
    this.A = A; this.game = A.game; this.m = null; this.target = null; this.state = 'wait'; this.wait = 1; this.n = 0; this.earned = 0; this.streak = 0; this.drops = []; this.heat = 1; this.whole = 1; this.last = null;
    A.intro(['Spudrunner is open. Hot food pays, cold food argues.', 'You are now a Spudrunner. There is no uniform, and no dignity either.']);
  }
  mark(x, z) { this.A.unmark(this); this.m = this.A.markers.add(x, z, { r: 1.3, h: 1.2 }); this.target = { x, z }; }
  offer() {
    const p = this.game.player, K = kitchens(this.game).filter(k => k !== this.last).map(k => ({ k, d: dist(p.x, p.z, k.x, k.z) })).sort((a, b) => a.d - b.d).slice(0, 6); if (!K.length) { this.end(); return; }
    this.k = any(K).k; this.last = this.k; this.food = any(FOODS[this.k.cat]); this.mark(this.k.x, this.k.z); this.state = 'collect'; this.game.audio.playOneShot('phone_ring', { volume: 0.4 }); this.game.ui.toast(`New order: ${this.k.name}, ${this.food}`, 'info');
  }
  collect() {
    const A = this.A, k = this.k, two = this.streak >= 2 && R() < 0.5; this.drops = []; let x = k.x, z = k.z, par = 0;
    for (let i = 0; i < (two ? 2 : 1); i++) { const s = A.randomStop(x, z, i ? 150 : 350, i ? 500 : 1100, { street: e => (e.cls === 6 || e.cls === 7) && e.len > 20, avoid: this.drops }); if (!s) break; const d = dist(x, z, s.x, s.z); par += d / 8.5 + 28; this.drops.push({ x: s.x, z: s.z, px: s.px, pz: s.pz, d }); x = s.x; z = s.z; }
    if (!this.drops.length) { this.state = 'wait'; this.wait = 2; return; }
    this.par = par; this.heat = 1; this.whole = 1; this.hp = null; this.state = 'drop'; this.next(); this.game.player.char.play('interact', 0.6); this.game.audio.playOneShot('pickup', { volume: 0.6 });
    if (this.drops.length > 1) this.game.ui.toast('Two orders in the one bag', 'info');
  }
  next() { const s = this.drops[0]; this.mark(s.x, s.z); }
  spill(dt) {
    const v = this.game.player.state === 'driving' ? this.game.player.vehicle : null; if (!v) { this.hp = null; return; }
    if (this.hp && this.hp.v === v) { const hit = this.hp.h - v.health; if (hit > 0.004) this.whole -= clamp(hit * 2.2, 0.03, 0.4); } const a = Math.hypot(v.aLat || 0, v.aLong || 0); if (a > 7.2) this.whole -= (a - 7.2) * 0.022 * dt; this.whole = clamp01(this.whole); this.hp = { v, h: v.health };
  }
  update(dt) {
    const A = this.A, p = this.game.player; if (A.quitKey(dt)) { this.end(); return; }
    if (this.state === 'wait') { this.wait -= dt; if (this.wait <= 0) this.offer(); return; }
    const near = p.state === 'foot' && dist(p.x, p.z, this.target.x, this.target.z) < 1.9;
    if (this.state === 'collect') { if (near && A.prompt(`E Collect ${this.food}`)) this.collect(); return; }
    this.heat = clamp01(this.heat - dt / (this.par * 1.9)); this.spill(dt); if (near && A.prompt('E Hand it over')) this.deliver();
  }
  deliver() {
    const A = this.A, s = this.drops.shift(), q = this.heat * 0.6 + this.whole * 0.4, good = this.heat > 0.4 && this.whole > 0.6; this.game.player.char.play('interact', 0.6); this.game.audio.playOneShot('checkpoint', { volume: 0.6 });
    this.streak = good ? this.streak + 1 : 0; const mult = 1 + Math.min(this.streak, 6) * 0.15, fee = 9 + s.d * 0.018, tip = good ? fee * q * 0.9 : 0, sum = Math.round((fee + tip) * mult);
    A.bark(null, 'courier_customer', 'Customer'); A.say(null, any(this.whole < 0.5 ? SPILT : this.heat > 0.55 ? HOT : this.heat > 0.3 ? WARM : COLD), 'Customer');
    A.pay(sum, good ? (this.streak > 1 ? `Hot and whole, ${this.streak} in a row` : 'Delivered hot') : 'Delivered, no tip'); this.n++; this.earned += sum; const S = A.side('food'); S.orders = (S.orders || 0) + 1; S.earned = (S.earned || 0) + sum; S.best = Math.max(S.best || 0, this.streak);
    if (this.drops.length) { this.next(); return; } A.unmark(this); this.target = null; this.state = 'wait'; this.wait = 2.5;
  }
  end() { const n = this.n, e = this.earned; this.A.close(this); this.game.ui.toast(n ? `Signed off: ${plural(n, 'order')}, ${fmtMoney(e)}` : 'Signed off. The chips are relieved.', n ? 'success' : 'info'); }
  describe(o) {
    const tot = this.n ? ` · ${plural(this.n, 'order')}, ${fmtMoney(this.earned)}` : ''; o.sub = 'T twice to sign off' + tot;
    if (this.state === 'wait') o.text = 'Waiting on an order'; else if (this.state === 'collect') o.text = `Collect from ${this.k.name}`;
    else { o.text = this.drops.length > 1 ? 'Bring the first order to the door' : 'Bring it to the door'; o.sub = `Heat ${Math.round(this.heat * 100)}% · In one piece ${Math.round(this.whole * 100)}%${tot}`; }
  }
  dispose() { this.A.unmark(this); }
}

export class HotRun {
  constructor(A, home) {
    this.A = A; this.game = A.game; this.m = null; this.target = null; const g = A.game, S = A.side('hotrun'); this.lvl = Math.min(4, 2 + Math.floor((S.done || 0) / 2)); this.time = 420;
    const s = A.randomStop(home.px, home.pz, 1100, 1900, { clear: true }); this.s = s; if (!s) return; const key = any(['luxury', 'saloon', 'suv', 'hatch']);
    const v = this.v = g.vehicles.spawn(key, home.px + home.dx * 9, home.pz + home.dz * 9, home.h, { owner: 'player' }); v.keep = true; v.tag = 'job'; this.state = 'get'; this.m = A.markers.add(v.x, v.z, { r: 2.8 }); this.target = { x: v.x, z: v.z };
    A.intro(['There is a bag in the boot and a man on the phone. Neither wants a chat.', 'Take the car, lose the Garda, drop the bag. In that order.']);
  }
  update(dt) {
    const A = this.A, g = this.game, p = g.player, v = this.v; if (!v) { A.close(this); g.ui.toast('Nothing moving today. Try again in a bit.', 'info'); return; }
    if (v.disposed || v.sinking || v.health <= 0) { A.fail(this, 'The bag is on fire. The man on the phone has hung up.'); return; } if (A.quitKey(dt)) { A.fail(this, 'You left the car and the bag. Somebody will be along.'); return; }
    const inside = p.state === 'driving' && p.vehicle === v;
    if (this.state === 'get') { if (!inside) return; this.state = 'lose'; g.police.set(this.lvl); g.audio.playOneShot('wanted_up', { volume: 0.7 }); g.ui.toast('Somebody rang it in before you had the belt on.', 'warn'); A.unmark(this); this.target = null; return; }
    this.time -= dt; if (this.time <= 0) { A.fail(this, 'Too late. The man on the phone has gone for his dinner.'); return; }
    if (this.state === 'lose') { if (g.police.level === 0) { this.state = 'drop'; this.m = A.markers.add(this.s.px, this.s.pz, { r: 3.4 }); this.target = { x: this.s.px, z: this.s.pz }; g.audio.playOneShot('checkpoint', { volume: 0.6 }); } return; }
    if (g.police.level > 0) { this.state = 'lose'; A.unmark(this); this.target = null; return; }
    if (!inside || Math.abs(v.speed) > 1.5 || dist(v.x, v.z, this.s.px, this.s.pz) > 6) return;
    const S = A.side('hotrun'), sum = Math.round(260 + this.lvl * 130 + this.time * 0.6 + 200 * v.health); S.done = (S.done || 0) + 1; A.pay(sum, 'The run'); A.win(this, any(['Bag delivered. Nobody asked, nobody told.', 'Clean away. The next one will be warmer.']), null);
    A.fade(() => { if (v.disposed) return; if (p.vehicle === v) p.exitVehicle(); g.vehicles.remove(v); });
  }
  describe(o) {
    if (!this.v) return; o.sub = 'T twice to give up'; const inside = this.game.player.vehicle === this.v; if (this.state !== 'get') o.timer = this.time;
    o.text = this.state === 'get' ? `Get in the ${this.v.name}` : !inside ? 'Get back in the car with the bag' : this.state === 'lose' ? 'Lose the Garda' : 'Bring the bag to the drop'; if (this.state === 'drop') o.sub = `Car ${Math.round(this.v.health * 100)}%, it counts towards the pay`;
  }
  dispose() { this.A.unmark(this); const v = this.v; if (v && !v.disposed) { v.keep = false; v.loose = true; v.tag = null; } }
}

// ---- the list ----
const WANTED = ['hatch', 'saloon', 'estate', 'van', 'suv', 'fourx4', 'luxury', 'sports', 'citycar', 'tractor'];
const price = k => Math.round((180 + VEHICLES[k].value * 0.065) / 10) * 10;
export function theList(A) { const S = A.side('list'); if (!Array.isArray(S.want) || S.want.some(k => !WANTED.includes(k)) || !S.want.length) { const L = WANTED.slice(), dear = ['luxury', 'sports', 'suv', 'tractor']; S.want = [any(dear)]; while (S.want.length < 3) { const k = any(L); if (!S.want.includes(k)) S.want.push(k); } } return S; }
export function sellSite(A, v) {
  const g = A.game, S = theList(A);
  if (!v) { if (A.prompt('E Look at the list')) A.menu(`"I am looking for ${S.want.map(k => `a ${VEHICLES[k].name}, ${fmtMoney(price(k))}`).join('; ')}. The three of them and there is a drink in it for you."`, 'Bring one here in good order', [['Right so', null]]); return; }
  if (v.key === 'police') { if (!g.hud.prompt) g.hud.prompt = 'Not a chance. Take it away.'; return; } if (v.tag) { if (!g.hud.prompt) g.hud.prompt = "That one is in your name. He doesn't do paperwork."; return; }
  if (!S.want.includes(v.key)) { if (!g.hud.prompt) g.hud.prompt = `Not on the list. He wants: ${S.want.map(k => VEHICLES[k].name).join(', ')}`; return; }
  if (g.police.level > 0) { if (!g.hud.prompt) g.hud.prompt = 'Lose the Garda first'; return; }
  const cut = v.tracker > 0 ? 250 : 0, sum = Math.max(60, Math.round(price(v.key) * (0.35 + 0.65 * v.health) - cut)); if (!A.prompt(`E Hand over the ${v.name}, ${fmtMoney(sum)}${cut ? ' (less the tracker)' : ''}`)) return;
  S.want.splice(S.want.indexOf(v.key), 1); S.sold = (S.sold || 0) + 1; const done = !S.want.length;
  A.fade(() => { const p = g.player; if (p.vehicle === v) p.exitVehicle(); if (!v.disposed) g.vehicles.remove(v); A.pay(sum, v.name); if (done) { A.pay(1200, 'The full list'); S.lists = (S.lists || 0) + 1; theList(A); } }, () => g.ui.toast(done ? 'That is the list done. There is a new one up already.' : `Still wanted: ${S.want.map(k => VEHICLES[k].name).join(', ')}`, 'success'));
}
