// Wires the gameplay systems into the Game object: saves, respawn rules, traffic, pedestrians, actors, combat,
// the Garda, dialogue, story missions and side activities. main.js calls the hooks installed here
// (preUpdate, midUpdate, postUpdate, sessionStart, sessionEnd, addBlips, on* events).
import { SAVE_KEY, VERSION, REGIONS, saveSettings } from '../core/config.js';
import { Traffic } from './traffic.js';
import { PedestrianManager } from '../entities/pedestrians.js';
import { Actors } from './actors.js';
import { Combat } from './combat.js';
import { Police } from './police.js';
import { Dialogue } from './dialogue.js';
import { Missions } from './missions.js';
import { Activities } from './activities.js';
import { spot } from './worldutil.js';
import { Destruct, Chaos } from './destruct.js';
import { Pickups } from './pickups.js';
import { VehicleDamage } from '../entities/vehicledamage.js';
import { Fuel } from './fuel.js';
import { Garage } from './garage.js';
import { Interiors } from './interiors.js';
import { Properties } from './properties.js';
import { DigSite } from './digsite.js';
import { Rooms } from './rooms.js';
import { Homes } from './homes.js';
import { applyOutfit } from './outfits.js';
import { TrafficSound } from '../audio/trafficsound.js';
import { SkidMarks } from '../fx/skidmarks.js';

const AUTOSAVE_EVERY = 150; // seconds of play between autosaves (only when nothing is going on)
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

// Saves live in localStorage. Every write first keeps the previous good save as a backup, and a save that cannot
// be read or does not look right is repaired where possible or replaced by the backup, never trusted blindly.
class SaveSystem {
  constructor(game) { this.game = game; const slot = (game.params.get('slot') || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24); this.key = SAVE_KEY + (slot ? '.' + slot : ''); this.bak = this.key + '.bak'; this.recovered = null; }
  // returns a cleaned-up copy of a save, or null when it cannot be used
  static clean(d) {
    if (!d || typeof d !== 'object' || d.v !== 1) return null; const sex = d.sex === 'female' ? 'female' : d.sex === 'male' ? 'male' : null; if (!sex) return null;
    const pos = Array.isArray(d.pos) && d.pos.length >= 2 && isFinite(d.pos[0]) && isFinite(d.pos[1]) && Math.abs(d.pos[0]) < 6000 && Math.abs(d.pos[1]) < 6000 ? [+d.pos[0], +d.pos[1]] : null;
    const P = d.profile && typeof d.profile === 'object' ? d.profile : {}; const S = P.stats && typeof P.stats === 'object' ? P.stats : {};
    const strs = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string' || typeof x === 'number').slice(0, 500) : []);
    const profile = { ...P, sex, money: Math.max(0, Math.round(num(P.money, 250))), stats: { ...S, distance: Math.max(0, num(S.distance, 0)), missions: Math.max(0, num(S.missions, 0)), playTime: Math.max(0, num(S.playTime, 0)) }, flags: P.flags && typeof P.flags === 'object' ? P.flags : {}, done: strs(P.done), collected: strs(P.collected) };
    const veh = d.vehicle && typeof d.vehicle === 'object' && typeof d.vehicle.key === 'string' ? { key: d.vehicle.key, color: typeof d.vehicle.color === 'string' ? d.vehicle.color : undefined, plate: typeof d.vehicle.plate === 'string' ? d.vehicle.plate : undefined, health: Math.min(1, Math.max(0.05, num(d.vehicle.health, 1))), fuel: Math.min(1, Math.max(0, num(d.vehicle.fuel, 0.8))), own: d.vehicle.own === true ? 1 : Math.max(0, Math.min(24, Math.floor(num(d.vehicle.own, 0)))) } : null;
    return { v: 1, version: String(d.version || ''), when: num(d.when, 0), auto: !!d.auto, sex, pos, facing: num(d.facing, 2.4), health: Math.min(100, Math.max(20, num(d.health, 100))), profile, env: d.env && typeof d.env === 'object' ? d.env : null, combat: d.combat && typeof d.combat === 'object' ? d.combat : null, vehicle: veh };
  }
  parse(key) { let raw = null; try { raw = localStorage.getItem(key); } catch (e) { return { raw: null, data: null }; } if (!raw) return { raw: null, data: null }; try { return { raw, data: SaveSystem.clean(JSON.parse(raw)) }; } catch (e) { return { raw, data: null }; } }
  read() {
    const a = this.parse(this.key); if (a.data) { this.recovered = null; return a.data; }
    const b = this.parse(this.bak); if (b.data) { this.recovered = a.raw ? 'backup' : null; return b.data; }
    // nothing usable: keep the damaged text aside so it is not silently destroyed by the next save
    if (a.raw || b.raw) { this.recovered = 'lost'; try { localStorage.setItem(this.key + '.damaged', a.raw || b.raw); localStorage.removeItem(this.key); localStorage.removeItem(this.bak); } catch (e) { /* ignore */ } this.lostNote = true; } else this.recovered = null;
    return null;
  }
  summary() { const d = this.read(); if (!d) return null; const mins = Math.round((d.profile.stats.playTime || 0) / 60); const first = d.sex === 'female' ? 'Aoife' : 'Cian'; return { character: d.sex === 'female' ? 'Aoife Farrelly' : 'Cian Brady', money: d.profile.money, missions: d.profile.done.length, playTime: mins, text: `${first} · €${d.profile.money} · ${d.profile.done.length} missions · ${mins} min${this.recovered === 'backup' ? ' · restored from backup' : ''}` }; }
  load() { const d = this.read(); if (d && this.recovered === 'backup') this.game.ui.toast('The last save was damaged. Loaded the one before it.', 'warn'); return d; }
  canSave() { const g = this.game, p = g.player; return !!p && p.state !== 'dead' && p.state !== 'ko' && !(g.missions?.active && !g.missions.canSave()) && !g.missions?.result; }
  save(auto = false) {
    const g = this.game, p = g.player; if (!this.canSave()) return false;
    const pos = p.inVehicle ? [p.vehicle.x, p.vehicle.z] : [p.safe.x || p.x, p.safe.z || p.z];
    g.garage?.store(); g.dig?.save();
    const data = { v: 1, version: VERSION, when: Date.now(), auto, sex: p.sex, pos, facing: p.heading, health: Math.max(20, p.health), profile: g.profile, env: g.env.serialize(), combat: g.combat?.serialize?.() || null, vehicle: p.inVehicle ? { key: p.vehicle.key, color: p.vehicle.vis.hex, plate: p.vehicle.vis.plate, health: p.vehicle.health, fuel: p.vehicle.fuel, own: g.garage?.which(p.vehicle) || 0 } : null };
    try { const text = JSON.stringify(data); if (!SaveSystem.clean(JSON.parse(text))) return false; const old = this.parse(this.key); if (old.data) localStorage.setItem(this.bak, old.raw); localStorage.setItem(this.key, text); this.recovered = null; return true; } catch (e) { return false; }
  }
  clear() { try { localStorage.removeItem(this.key); localStorage.removeItem(this.bak); } catch (e) { /* ignore */ } }
}

export function installSystems(game) {
  const ui = game.ui; game.saves = new SaveSystem(game);
  // --- traffic: poses are set before the physics step
  game.traffic = new Traffic(game); { const prev = game.preUpdate; game.preUpdate = dt => { prev?.(dt); game.traffic.update(dt); }; const pr = game.onVehicleRemoved; game.onVehicleRemoved = v => { pr?.(v); if (v.ai) game.traffic.detach(v.ai, true); }; }
  game.peds = new PedestrianManager(game);
  game.actors = new Actors(game); game.dialogue = new Dialogue(game); game.combat = new Combat(game); game.police = new Police(game); game.missions = new Missions(game); game.activities = new Activities(game);
  // chaos layer: breakable street furniture, loose pickups, visible car damage, the combo counter
  game.destruct = new Destruct(game); game.pickups = new Pickups(game); game.vdamage = new VehicleDamage(game); game.chaos = new Chaos(game);
  game.fuel = new Fuel(game); game.garage = new Garage(game); game.interiors = new Interiors(game); game.rooms = new Rooms(game); game.homes = new Homes(game); game.properties = new Properties(game); game.dig = new DigSite(game); game.trafficSound = new TrafficSound(game); game.skids = new SkidMarks(game);
  game.family = [];
  game.setFamily = () => false;
  // Breakage, pickups and car damage are decoration: if any of it ever throws, say so once and carry on without it
  // rather than stop the game.
  let chaosFaults = 0, tickDt = 0; const chaosTick = () => { game.destruct.update(tickDt); game.vdamage.update(tickDt); game.pickups.update(tickDt); game.chaos.update(tickDt); }; const chaosLayer = fn => { if (chaosFaults > 3) return; try { fn(); } catch (e) { chaosFaults++; console.error('chaos layer fault ' + chaosFaults + (chaosFaults > 3 ? ' (switched off)' : ''), e); } };

  // --- per-frame order: player, then combat (reads the player's aim), physics, then everyone else
  game.midUpdate = dt => { game.combat.update(dt); };
  let autoT = AUTOSAVE_EVERY, hintT = 4, hintN = 0;
  game.postUpdate = dt => {
    game.actors.update(dt); game.police.update(dt); game.missions.update(dt); game.activities.update(dt); game.dialogue.update(dt); game.peds.update(dt); game.fuel.update(dt); game.garage.update(dt); game.interiors.update(dt); game.rooms.update(dt); game.homes.update(dt); game.properties.update(dt); game.dig.update(dt); game.trafficSound.update(dt); game.skids.update(dt); for (const f of game.family) f.update(dt);
    tickDt = dt; chaosLayer(chaosTick); hintT -= dt; if (hintT <= 0 && hintN > 0) { hintT = 28; if (game.combat.wheelUsed || game.profile.flags.wheel) { hintN = 0; game.profile.flags.wheel = 1; } else if (game.player.state === 'foot' && !game.dialogue.blocking && !game.missions.result) { hintN--; ui.hint('Tab', 'Hold for the weapon wheel · 1 to 7 quick select', 9); } }
    autoT -= dt; if (autoT <= 0) { const p = game.player; const calm = game.state === 'playing' && !game.missions.active && !game.activities.busy && game.police.level === 0 && !game.dialogue.blocking && p.control && (p.state === 'foot' || p.state === 'driving'); if (calm && game.saves.save(true)) { autoT = AUTOSAVE_EVERY; ui.toast('Autosaved', 'info'); } else autoT = 10; }
  };
  game.addBlips = b => { game.missions.addBlips(b); game.activities.addBlips(b); game.police.addBlips(b); game.fuel.addBlips(b); game.garage.addBlips(b); game.rooms.addBlips(b); game.properties.addBlips(b); game.dig.addBlips(b); for (const L of game.family) if (L.onFoot && Math.hypot(L.x - game.player.x, L.z - game.player.z) > 6) b.push({ x: L.x, z: L.z, type: 'friend', color: '#ff8ad0' }); };

  // --- events from the world
  game.onCrime = (kind, pos, sev) => game.police.crime(kind, pos, sev);
  game.onVehicleImpact = (v, dv) => { chaosLayer(() => { game.vdamage.impact(v, dv); if (dv > 4.5) game.destruct.carHitsWall(v); }); game.missions.onImpact(v, dv); };
  { const pr = game.onVehicleRemoved; game.onVehicleRemoved = v => { pr?.(v); chaosLayer(() => game.vdamage.forget(v)); }; }
  game.onVehicleWrecked = v => chaosLayer(() => game.vdamage.wrecked(v));
  // armed opponents the player puts down leave rounds behind, and now and then something for the bruises
  game.onActorDown = (a, source) => chaosLayer(() => {
    const p = game.player; if (a.looted || !source || !(source === p || source.playerDriven)) return; a.looted = true; const r = () => (Math.random() - 0.5) * 3;
    if (a.weapon && !a.weapon.melee) game.pickups.spawn('ammo', a.x, a.z, 12 + Math.floor(Math.random() * 13), r(), r()); if (a.team === 'enemy') game.pickups.burst(a.x, a.z, 8 + Math.random() * 30); if (Math.random() < 0.3) game.pickups.spawn('health', a.x, a.z, 25, r(), r());
  });
  // people the player knocks down drop what was in their pockets (once each)
  game.onPedDown = (ped, source) => chaosLayer(() => {
    const p = game.player; if (ped.looted || !source || !(source === p || source === 'player' || source.playerDriven)) return; ped.looted = true;
    game.pickups.burst(ped.x, ped.z, 3 + Math.floor(Math.random() * Math.random() * 38), ped.vx * 0.4, ped.vz * 0.4); game.chaos.add(12, null);
  });
  game.pay = (n, reason) => { n = Math.round(n); if (n <= 0) return; game.profile.money += n; ui.toast(`+€${n} · ${reason}`, 'money'); game.audio.playOneShot('cash', { volume: 0.6 }); };

  // --- where you wake up: the clinic on Brews Hill side of town, or outside the Garda station
  const HOME = { clinic: [-651, 236], station: [-187, -226], start: REGIONS.navan.spawn };
  game.respawn = (kind = 'clinic', instant = false) => {
    const p = game.player; if (!p) return; const c = HOME[kind] || HOME.clinic; const s = kind === 'start' ? { x: c[0], z: c[1], h: 2.4 } : spot(game, c[0], c[1]);
    if (p.vehicle) p.leaveVehicleInstant(); p.state = 'foot'; p.control = true; p.health = 100; p.stamina = 100; p.teleport(s.x, s.z, s.h); game.police.clear(true); game.cam.snap(s.h); ui.fade?.(false, instant ? 0.6 : 1); game.world.prebuild(s.x, s.z, 220, () => {}); autoT = Math.min(autoT, 20);
  };
  // falling in the river
  let swimBusy = false;
  game.onPlayerSwim = fromCar => {
    if (swimBusy) return; swimBusy = true; const p = game.player; p.control = false; ui.fade?.(true, 0.35);
    setTimeout(() => { if (game.player !== p) { swimBusy = false; return; } const s = p.safe; p.teleport(s.x, s.z, p.facing); p.control = true; p.damage(fromCar ? 12 : 6, 'water'); game.cam.snap(p.facing); ui.fade?.(false, 0.6); ui.toast(fromCar ? 'That one sleeps with the salmon now.' : 'The Boyne is colder than it looks.', 'warn'); swimBusy = false; }, 650);
  };
  // knocked out: a mission in progress fails (retry from its checkpoint); otherwise wake up at the clinic, lighter in the pocket
  game.onPlayerDown = () => {
    const p = game.player; game.activities.cancel(true); if (game.missions.onPlayerDown()) return;
    ui.showBanner?.('knockedout'); game.audio.playOneShot('mission_fail', { volume: 0.6 });
    setTimeout(() => { if (game.player === p) ui.fade?.(true, 0.8); }, 1600);
    setTimeout(() => { if (game.player !== p) return; const fee = Math.min(game.profile.money, 120); game.profile.money -= fee; game.respawn('clinic'); ui.toast(fee ? `Patched up. The clinic kept €${fee}.` : 'Patched up, free of charge. This time.', 'info'); }, 2700);
  };
  // lifted by the Garda: a fine, firearms confiscated, back on the street outside the station
  game.onArrested = () => {
    const p = game.player; game.activities.cancel(true); if (game.missions.onArrested()) return;
    const level = Math.max(1, game.police.level); p.control = false; ui.showBanner?.('arrested', 'Lifted by the Garda'); game.audio.playOneShot('mission_fail', { volume: 0.6 });
    setTimeout(() => { if (game.player === p) ui.fade?.(true, 0.8); }, 1500);
    setTimeout(() => { if (game.player !== p) return; const fine = Math.min(game.profile.money, 60 * level); game.profile.money -= fine; const had = ['pistol', 'smg', 'shotgun'].some(id => game.combat.has(id)); game.combat.confiscate(); game.respawn('station'); ui.toast(`Released with a caution${fine ? ` and a €${fine} fine` : ''}${had ? '. They kept the firearms' : ''}.`, 'warn'); }, 2600);
  };

  // --- session
  game.sessionStart = (data, fresh) => {
    const p = game.player, G = game.world.graph; autoT = AUTOSAVE_EVERY;
    game.actors.clear(); game.police.clear(true); game.dialogue.abort(); game.combat.reset(data?.combat || null); game.destruct.clear(); game.pickups.clear(); game.chaos.reset();
    // everyone starts with something to swing and something to throw; a fresh game also gets a pistol
    { const cb = game.combat, first = fresh || !data; if (!cb.has('hurley')) cb.give('hurley', 0, true); if (!cb.has('sliotar')) cb.give('sliotar', 12, true); if (!cb.has('spudgun')) cb.give('spudgun', 0, true); if (first && !cb.has('pistol')) cb.give('pistol', 60, true); if (first) cb.select('hurley'); hintT = 5; hintN = game.profile.flags.wheel ? 0 : 3; }
    let ownIn = null;   // the save put the player in their own car
    if (data?.vehicle) { let v = null; try { v = game.vehicles.spawn(data.vehicle.key, p.x, p.z, p.facing, { color: data.vehicle.color, plate: data.vehicle.plate, owner: 'player' }); } catch (e) { v = null; } if (v) { v.health = data.vehicle.health ?? 1; v.fuel = data.vehicle.fuel ?? 0.8; v.loose = true; p.enterVehicle(v, true); if (data.vehicle.own) ownIn = v; } }
    game.dig.start();   /* the ground has to be there before the cars parked in it */ game.garage.start(data, fresh, ownIn, data?.vehicle?.own || 0);   // the player's own car, where it was left (a new game: at the kerb beside you)
    game.missions.start(data, fresh && !game.params.has('nostory') && !game.input.touch);   /* no opening story on a phone: it is there to explore and drive */ game.activities.start();
    game.fuel.start(); game.interiors.start(); game.rooms.start(); game.homes.start(); game.properties.start(); if (game.profile.outfit && game.profile.outfit !== 'own') applyOutfit(game, game.profile.outfit);
    for (const f of game.family) { const k = f.key, all = game.params.get('family'), want = all !== null ? all !== '0' : game.params.has(k) ? game.params.get(k) !== '0' : !!game.settings[k]; f.setActive(want); ui.setFamily?.(k, want); }
  };
  game.sessionEnd = () => { game.trafficSound.clear(); game.skids.clear(); for (const f of game.family) f.clear(); game.destruct.clear(); game.pickups.clear(); game.chaos.reset(); game.timeScale = 1; ui.hideHint?.(); game.missions.end(); game.activities.end(); game.dialogue.abort(); game.police.clear(true); game.actors.clear(); game.traffic.clear(); game.peds.clear(); };
}
