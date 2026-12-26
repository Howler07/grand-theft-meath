// Meath Patrol: the fictional police response. Crimes that are witnessed raise heat (0 to 5 shields); units are
// sent from a distance, pursue by road, search the last place you were seen and give up if you stay out of sight.
import * as THREE from 'three';
import { clamp, mulberry32 } from '../core/util.js';
import { GROUPS } from '../physics/physics.js';
import { F } from '../world/roadgraph.js';
import { Driver } from './driver.js';

const POINTS = { theft: 1.0, carjack: 1.2, ram: 0.5, hitPed: 1.3, assault: 1.0, gunfire: 1.6, brandish: 0.7, vandal: 0.4, hitOfficer: 2.0, speeding: 0.5 };
const CAP = { theft: 1, vandal: 1, speeding: 1, ram: 2, brandish: 2, carjack: 2, assault: 2, hitPed: 3, gunfire: 4, hitOfficer: 5 };
const UNITS = [0, 1, 1, 2, 3, 4];
const LP = { x: 0, z: 0, dx: 0, dz: 0 }, _v = new THREE.Vector3();

export class Police {
  constructor(game) { this.game = game; this.rng = mulberry32(31337); this.units = []; this.officers = []; this.enabled = true; this.minLevel = 0; this.maxLevel = 5; this.reset(); }
  reset() { this.heat = 0; this.seen = false; this.seenT = 99; this.searching = false; this.escapeT = 0; this.evadeT = 0; this.last = { x: 0, z: 0 }; this.spawnT = 0; this.checkT = 0; this.bustT = 0; this.busting = false; this.barkT = 4; this.fired = 0; this.sirenT = 0; this.speedT = 0; }
  get level() { return Math.max(this.minLevel, Math.min(this.maxLevel, Math.floor(this.heat + 1e-6))); }
  serialize() { return 0; }
  clear(quiet = true) { for (const u of this.units.slice()) this.dropUnit(u, true); for (const o of this.officers.slice()) this.game.actors.remove(o); this.officers.length = 0; this.reset(); this.minLevel = 0; this.maxLevel = 5; if (!quiet) this.game.ui.showBanner('escaped'); }
  set(level) { const p = this.game.player; this.heat = Math.max(this.heat, level + 0.5); this.last.x = p.x; this.last.z = p.z; this.seenT = 0; this.escapeT = 0; this.searching = false; }

  witnessed(x, z) {
    const g = this.game; for (const u of this.units) if (!u.leaving && Math.hypot(u.v.x - x, u.v.z - z) < 85) return true; for (const o of this.officers) if (!o.down && Math.hypot(o.x - x, o.z - z) < 60) return true;
    for (const ai of g.traffic?.cars || []) if (ai.police && Math.hypot(ai.x - x, ai.z - z) < 75) { this.adopt(ai); return true; }
    const night = g.env.night > 0.5; let n = 0; for (const q of g.peds?.near(x, z, night ? 28 : 45, this._buf || (this._buf = [])) || []) if (!q.down) n++; if (n >= 1) return true;
    for (const ai of g.traffic?.cars || []) if (Math.hypot(ai.x - x, ai.z - z) < 30) return true; return false;
  }
  // kind: theft | carjack | ram | hitPed | assault | gunfire | brandish | vandal | hitOfficer | speeding
  crime(kind, pos, sev = 1) {
    const g = this.game, p = g.player; if (!this.enabled || !p || p.state === 'dead') return; const x = pos?.x ?? p.x, z = pos?.z ?? p.z; const loud = kind === 'gunfire' || kind === 'hitOfficer';
    if (kind === 'gunfire') this.fired = 30; if (!loud && !this.witnessed(x, z)) return; const cap = (CAP[kind] ?? 2) + 0.99; if (this.heat >= cap) { if (this.level > 0) { this.escapeT = 0; } return; }
    const before = this.level; this.heat = Math.min(cap, this.heat + (POINTS[kind] ?? 0.5) * clamp(sev, 0.3, 1) * (loud && !this.witnessed(x, z) ? 0.6 : 1));
    if (this.level > before) { g.audio.playOneShot('wanted_up', { volume: 0.7 }); this.last.x = p.x; this.last.z = p.z; this.seenT = Math.min(this.seenT, 2); this.escapeT = 0; this.searching = false; if (before === 0) g.ui.toast('Someone has rung Meath Patrol.', 'warn'); }
  }
  adopt(ai) { const v = ai.v; this.game.traffic.detach(ai, true); if (v.mode !== 'sim') v.setMode('sim'); this.addUnit(v); }
  addUnit(v) { const g = this.game; v.siren = true; v.lightsOn = true; v.loose = true; v.keep = true; const u = { v, drv: new Driver(g, v, { maxSpeed: 34, style: 'tail' }), deployed: false, leaving: false, siren: null, t: 0, wanderT: 0 }; v.unit = u; this.units.push(u); return u; }
  dropUnit(u, remove) { const i = this.units.indexOf(u); if (i >= 0) this.units.splice(i, 1); u.siren?.dispose(); u.siren = null; const v = u.v; v.siren = false; v.unit = null; v.keep = false; if (remove && !v.disposed && this.game.player?.vehicle !== v) this.game.vehicles.remove(v); else { v.in.drive = 0; v.in.brake = 1; v.in.handbrake = true; } }
  spawnUnit() {
    const g = this.game, p = g.player, G = g.world.graph; const pv = p.vehicle; const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    for (let k = 0; k < 10; k++) {
      const a = this.rng() * Math.PI * 2, r = 150 + this.rng() * 90; let x = this.last.x + Math.sin(a) * r, z = this.last.z + Math.cos(a) * r; if (this.level >= 3 && pv && (x - p.x) * fx + (z - p.z) * fz < 0 && this.rng() < 0.6) continue;
      const n = G.nearest(x, z, 60, e => e.cls <= 6 && e.len > 20 && !(e.flags & F.TUNNEL)); if (!n) continue; const e = n.edge; G.lanePoint(e, 1, 0, clamp(n.s, 4, e.len - 4), LP); let dir = 1; if (!e.oneway && LP.dx * (p.x - LP.x) + LP.dz * (p.z - LP.z) < 0) { dir = -1; G.lanePoint(e, -1, 0, clamp(n.s, 4, e.len - 4), LP); }
      if (Math.hypot(LP.x - p.x, LP.z - p.z) < 120 || g.traffic?.inView(LP.x, LP.z, 4)) continue; let clear = true; for (const o of g.vehicles.list) if ((o.x - LP.x) ** 2 + (o.z - LP.z) ** 2 < 100) { clear = false; break; } if (!clear) continue;
      const v = g.vehicles.spawn('police', LP.x, LP.z, Math.atan2(LP.dx, LP.dz), {}); const u = this.addUnit(v); v.body.setLinvel({ x: LP.dx * 10, y: 0, z: LP.dz * 10 }, true); return u;
    }
    return null;
  }
  deploy(u) {
    const g = this.game; u.deployed = true; u.drv.stop(); const armed = this.level >= 3;
    for (const seat of [0, 1]) { if (this.officers.length >= 6) break; u.v.doorWorld(seat, _v); const o = g.actors.spawn({ role: 'police', team: 'police', x: _v.x, z: _v.z, heading: u.v.heading, health: 130, skill: 0.55, weapon: armed ? 'pistol' : null, run: 5.2 }); o.unit = u; this.officers.push(o); }
    g.audio.playOneShot('door_open', { position: u.v.pos, volume: 0.7 });
  }
  canSee(x, z, range) { const p = this.game.player; const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d > range) return false; if (d < 6) return true; return !this.game.physics.castRay(x, 1.5, z, dx / d, 0, dz / d, d - 1, GROUPS.qSight); }

  update(dt) {
    const g = this.game, p = g.player; if (!p) return; const lvl = this.level; this.fired -= dt;
    // patrol cars in traffic notice blatant speeding
    if (lvl === 0) { this.speedT -= dt; if (this.speedT <= 0) { this.speedT = 1; const pv = p.vehicle; if (pv && p.state === 'driving' && Math.abs(pv.speed) > 23) for (const ai of g.traffic?.cars || []) if (ai.police && Math.hypot(ai.x - p.x, ai.z - p.z) < 45) { this.crime('speeding', p, 1); this.heat = Math.max(this.heat, 1); break; } } }
    if (lvl === 0) { if (this.heat > 0 && this.heat < 1) this.heat = Math.max(0, this.heat - dt * 0.035); if (this.minLevel === 0) { for (const u of this.units) u.leaving = true; } }
    else {
      if (this.heat < this.minLevel) this.heat = this.minLevel + 0.5;
      this.checkT -= dt; if (this.checkT <= 0) { this.checkT = 0.25; const range = g.env.night > 0.5 ? 55 : 80; let seen = false; for (const u of this.units) if (!u.leaving && !u.drv.dead && this.canSee(u.v.x, u.v.z, range)) { seen = true; break; } if (!seen) for (const o of this.officers) if (!o.down && this.canSee(o.x, o.z, 50)) { seen = true; break; } this.seen = seen; }
      if (this.seen) { this.seenT = 0; this.last.x = p.x; this.last.z = p.z; this.searching = false; this.escapeT = 0; if (p.speed > 9) { this.evadeT += dt; if (this.evadeT > 50 && this.heat < 3.99) { this.evadeT = 0; this.heat = Math.min(3.99, this.heat + 1); g.audio.playOneShot('wanted_up', { volume: 0.7 }); } } }
      else { this.seenT += dt; if (this.seenT > 5) { if (!this.searching) { this.searching = true; this.say('patrol_search'); } this.escapeT += dt; if (this.escapeT > 12 + lvl * 6 && this.minLevel === 0) { this.escaped(); return; } } }
      // send more units, from a distance
      this.spawnT -= dt; const alive = this.units.filter(u => !u.leaving && !u.drv.dead).length; if (alive < UNITS[lvl] && this.spawnT <= 0) { this.spawnT = alive === 0 ? 1.5 : 7; this.spawnUnit(); }
      this.barkT -= dt; if (this.barkT <= 0 && this.seen) { this.barkT = 9 + this.rng() * 8; this.say('patrol_pursuit'); }
    }
    // units
    let sir = 0; this.sirenT -= dt; const sirenTick = this.sirenT <= 0; if (sirenTick) this.sirenT = 1;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i], v = u.v, d = Math.hypot(v.x - p.x, v.z - p.z); u.t += dt; if (v.disposed) { this.dropUnit(u, false); continue; }
      if (v.playerDriven) { this.dropUnit(u, false); v.siren = false; this.crime('hitOfficer', p, 1); continue; }
      if (u.leaving) { if (u.drv.mode !== 'flee') { u.drv.flee(p, { maxSpeed: 16 }); v.siren = false; u.siren?.setActive(false); } u.drv.update(dt); if (d > 150 && !g.traffic?.inView(v.x, v.z, 4) || d > 260) this.dropUnit(u, true); continue; }
      if (u.drv.dead) { if (!u.deployed && d < 60) this.deploy(u); v.siren = v.health > 0; if (d > 200) this.dropUnit(u, true); continue; }
      if (d > 380) { this.dropUnit(u, true); continue; }
      u.drv.style = lvl >= 3 ? 'ram' : 'tail'; u.drv.care = lvl >= 4 ? 0.5 : 1;
      const onFoot = p.state !== 'driving';
      if (!u.deployed) {
        if (this.seen || this.seenT < 4) { if (u.drv.mode !== 'chase') u.drv.chase(p); if (d < (onFoot ? 17 : 7) && Math.abs(v.speed) < 3.5 && (onFoot || Math.abs(p.speed) < 2) && this.seen) this.deploy(u); }
        else { u.wanderT -= dt; if (u.drv.mode !== 'goto' || u.wanderT <= 0 || u.drv.arrived) { u.wanderT = 12; const a = this.rng() * 6.28, r = Math.hypot(v.x - this.last.x, v.z - this.last.z) > 60 ? 0 : 40 + this.rng() * 90; u.drv.goTo(this.last.x + Math.sin(a) * r, this.last.z + Math.cos(a) * r, { stopDist: 9, maxSpeed: 20 }); } }
        u.drv.update(dt);
      } else { u.drv.update(dt); if ((!onFoot && Math.abs(p.speed) > 5 && d > 18) || (d > 70 && this.seenT > 2)) { // suspect drove off: officers back in, resume
          let home = true; for (const o of this.officers) if (o.unit === u && !o.down && !o.vehicle) { if (Math.hypot(o.x - v.x, o.z - v.z) < 3.2) { g.actors.remove(o); this.officers.splice(this.officers.indexOf(o), 1); } else { home = false; v.doorWorld(0, _v); if (o.order.type !== 'goto') o.goTo(_v.x, _v.z, true); } } if (home) { u.deployed = false; u.drv.chase(p); } } }
      if (sirenTick) g.traffic?.alarm(v.x, v.z, 38, 'siren');
      if (v.siren && sir < 2 && d < 220) { sir++; if (!u.siren) { u.siren = g.audio.createSiren(v.pos); u.siren.setActive(true); } u.siren.setPosition(v.pos); } else if (u.siren) { u.siren.dispose(); u.siren = null; }
    }
    // officers on foot
    let near = false; const onFoot = p.state === 'foot' || p.state === 'ko';
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i]; if (o.removed) { this.officers.splice(i, 1); continue; } if (o.down) continue; const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (lvl === 0) { if (d > 70 || !g.actors.inView(o.x, o.z)) { g.actors.remove(o); this.officers.splice(i, 1); } else if (o.order.type !== 'idle') o.idle(); continue; }
      const u = o.unit; const busy = u && this.units.includes(u) && !u.deployed; if (busy && o.order.type === 'goto') continue;
      const lethal = lvl >= 3 && (this.fired > 0 || (!g.combat?.weapon.melee && onFoot && lvl >= 4)); if (lethal && o.weapon.id !== 'pistol') o.arm('pistol');
      if (this.seen || d < 25) { if (lethal) { if (o.order.type !== 'attack') o.attack(p); } else if (o.order.type !== 'follow') o.follow(p, 0.95); } else if (o.order.type !== 'goto' && Math.hypot(o.x - this.last.x, o.z - this.last.z) > 6) o.goTo(this.last.x, this.last.z, true);
      if (onFoot ? d < 1.55 : (p.vehicle && Math.abs(p.vehicle.speed) < 1.3 && d < 3.4)) near = true;
    }
    if (!onFoot && lvl > 0 && p.vehicle && Math.abs(p.vehicle.speed) < 1 && p.vehicle.health <= 0) for (const u of this.units) if (Math.hypot(u.v.x - p.x, u.v.z - p.z) < 9) near = true;
    if (near && lvl > 0 && p.state !== 'dead') { this.bustT += dt * (onFoot ? (p.moveSpeed > 4.6 ? 0.25 : 1) : 0.5); if (this.bustT > 1.1) this.bust(); } else this.bustT = Math.max(0, this.bustT - dt * 0.7);
  }
  say(pool) { this.game.dialogue?.barkPool(pool, 'patrol'); }
  escaped() { const g = this.game; this.heat = 0; this.searching = false; this.seen = false; this.escapeT = 0; this.evadeT = 0; for (const u of this.units) u.leaving = true; g.ui.showBanner('escaped'); g.audio.playOneShot('wanted_clear', { volume: 0.7 }); this.say('patrol_lost'); g.onEscaped?.(); }
  bust() { if (this.busting) return; this.busting = true; this.bustT = 0; this.say('patrol_arrest'); this.game.onArrested?.(); }
  addBlips(b) { for (const u of this.units) if (!u.leaving && this.level > 0) b.push({ x: u.v.x, z: u.v.z, type: 'police' }); for (const o of this.officers) if (!o.down && this.level > 0) b.push({ x: o.x, z: o.z, type: 'police' }); }
}
