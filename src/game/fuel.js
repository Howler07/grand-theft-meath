// Fuel. The car the player drives burns it; traffic never runs dry. Tanks are filled on the forecourt of any of the town's
// filling stations (the 'fuel' points in data/buildings.json), paid for by the litre, or topped up at the roadside for a
// call-out fee if the tank runs dry out in the country.
import { fmtMoney } from '../core/util.js';

export const PRICE = 1.86;            // euro a litre
const FLOW = 9;                       // litres a second through the nozzle (quicker than life: nobody wants to stand there)
const CALLOUT = 60, CALLOUT_L = 12;   // roadside rescue: the fee, and the litres it puts in

export class Fuel {
  constructor(game) { this.game = game; this.stations = []; this.filling = null; this.warned = null; this.dry = null; this.rescueT = 0; this.at = null; }
  start() { this.stations = (this.game.world.data.extras || []).filter(e => e.k === 'fuel').map(e => ({ x: e.x, z: e.z, r: e.r || 10, name: e.name || 'Filling station' })); this.filling = null; this.warned = null; this.dry = null; this.rescueT = 0; }
  nearest(x, z) { let best = null, bd = 1e9; for (const s of this.stations) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } } return best; }
  stationAt(x, z) { for (const s of this.stations) if (Math.hypot(s.x - x, s.z - z) < s.r) return s; return null; }

  update(dt) {
    const g = this.game, p = g.player, v = p?.state === 'driving' ? p.vehicle : null; if (!v || v.health <= 0) { this.stop(); this.at = null; this.rescueT = 0; return; }
    const st = this.at = this.stationAt(v.x, v.z), still = Math.abs(v.speed) < 1.2, E = () => p.control && !g.inputBlocked && g.input.pressed('KeyE');
    // warnings
    if (v.fuel <= 0) { if (this.dry !== v) { this.dry = v; g.ui.toast(st ? 'Out of fuel. Fill her up.' : 'Out of fuel', 'warn'); g.audio.playOneShot('engine_stall', { volume: 0.7 }); } }
    else { if (this.dry === v) this.dry = null; if (v.fuel < 0.12 && this.warned !== v) { this.warned = v; const n = this.nearest(v.x, v.z); g.ui.toast(n ? `Fuel is low. Nearest pumps: ${n.name}` : 'Fuel is low', 'warn'); g.audio.playOneShot('ui_back', { volume: 0.6 }); } if (v.fuel > 0.3 && this.warned === v) this.warned = null; }
    // at the pumps
    if (this.filling) {
      const f = this.filling; if (f.v !== v || !st || !still) { this.stop('Nozzle back on the hook'); return; }
      const want = Math.min(FLOW * dt, (1 - v.fuel) * v.tank, Math.max(0, g.profile.money - f.cost) / PRICE); f.litres += want; f.cost += want * PRICE; v.fuel = Math.min(1, v.fuel + want / v.tank);
      const paid = Math.floor(f.cost) - f.paid; if (paid > 0) { g.profile.money -= paid; f.paid += paid; }
      f.tick -= dt; if (f.tick <= 0) { f.tick = 0.22; g.audio.playOneShot('ui_move', { volume: 0.22, pitch: 0.7 + v.fuel * 0.5 }); }
      g.hud.prompt = `Filling: ${f.litres.toFixed(1)} L · ${fmtMoney(Math.floor(f.cost))}   E Stop`;
      if (v.fuel >= 0.999 || want <= 1e-6 || E()) { const full = v.fuel >= 0.999; this.stop(full ? `Full tank: ${f.litres.toFixed(1)} L for ${fmtMoney(f.paid)}` : g.profile.money < 1 ? 'That is all the cash you have' : `${f.litres.toFixed(1)} L for ${fmtMoney(f.paid)}`, full ? 'success' : 'info'); }
      return;
    }
    if (st && still && v.fuel < 0.97 && !g.hud.prompt) {
      const cost = Math.ceil((1 - v.fuel) * v.tank * PRICE); g.hud.prompt = `E Fill the tank at ${st.name} · about ${fmtMoney(cost)}`;
      if (E()) { g.input.justPressed.delete('KeyE'); if (g.profile.money < 2) g.ui.toast('The pump wants paying, and you are broke', 'warn'); else { this.filling = { v, litres: 0, cost: 0, paid: 0, tick: 0 }; g.audio.playOneShot('door_close', { volume: 0.5, pitch: 1.4 }); } }
    } else if (!st && v.fuel <= 0 && still) {   // dry, and nowhere near a pump
      if (this.rescueT > 0) { this.rescueT -= dt; g.hud.prompt = 'A can of petrol is on its way…'; if (this.rescueT <= 0) { v.fuel = Math.min(1, CALLOUT_L / v.tank); this.dry = null; g.ui.toast(`${CALLOUT_L} litres in the tank. Find a pump.`, 'success'); g.audio.playOneShot('repair', { volume: 0.5 }); } }
      else if (!g.hud.prompt) { g.hud.prompt = `E Roadside fuel, ${fmtMoney(CALLOUT)}`; if (E()) { g.input.justPressed.delete('KeyE'); if (g.profile.money < CALLOUT) g.ui.toast(`A call-out is ${fmtMoney(CALLOUT)}. It is a long walk otherwise`, 'warn'); else { g.profile.money -= CALLOUT; this.rescueT = 4; g.audio.playOneShot('cash', { volume: 0.5 }); } } }
    }
  }
  stop(text, kind = 'info') { if (!this.filling) return; this.filling = null; if (text) this.game.ui.toast(text, kind); this.game.audio.playOneShot('door_close', { volume: 0.5, pitch: 1.2 }); }
  // the pumps show on the map while you are driving on a low tank
  addBlips(b) { const p = this.game.player, v = p?.state === 'driving' ? p.vehicle : null; if (!v) return; for (const s of this.stations) b.push({ x: s.x, z: s.z, type: 'fuel', color: '#f2c21b' }); }
}
