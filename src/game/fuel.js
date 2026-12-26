// Fuel and charge. The car the player drives burns it; traffic never runs dry. Tanks are filled on the forecourt of any of
// the town's filling stations (the 'fuel' points in data/buildings.json), paid for by the litre, or topped up at the roadside
// for a call-out fee if the tank runs dry out in the country. An electric car (spec.electric) charges instead: at the same
// forecourts by the kilowatt-hour, or for nothing at the charger behind the flat (game/garage.js).
import { fmtMoney } from '../core/util.js';
import { HOME_CHARGER } from './garage.js';

export const PRICE = 1.86;            // euro a litre
export const KWH = 0.48;              // euro a kilowatt-hour at a forecourt charger
const FLOW = 9, FLOW_EV = 5.5;        // litres, or kilowatt-hours, a second (quicker than life: nobody wants to stand there)
const CALLOUT = 60, CALLOUT_L = 12;   // roadside rescue: the fee, and the litres (or kWh) it puts in

export class Fuel {
  constructor(game) { this.game = game; this.stations = []; this.filling = null; this.warned = null; this.dry = null; this.rescueT = 0; this.at = null; }
  start() { this.stations = (this.game.world.data.extras || []).filter(e => e.k === 'fuel').map(e => ({ x: e.x, z: e.z, r: e.r || 10, name: e.name || 'Filling station' })); this.stations.push({ ...HOME_CHARGER }); this.filling = null; this.warned = null; this.dry = null; this.rescueT = 0; }
  // ev: the car is electric (the charger at the flat is no use to a petrol car)
  nearest(x, z, ev = false) { let best = null, bd = 1e9; for (const s of this.stations) { if (s.ev && !ev) continue; const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } } return best; }
  stationAt(x, z, ev = false) { for (const s of this.stations) if ((!s.ev || ev) && Math.hypot(s.x - x, s.z - z) < s.r) return s; return null; }

  update(dt) {
    const g = this.game, p = g.player, v = p?.state === 'driving' ? p.vehicle : null; if (!v || v.health <= 0) { this.stop(); this.at = null; this.rescueT = 0; return; }
    const EV = !!v.spec.electric, unit = EV ? 'kWh' : 'L';
    const st = this.at = this.stationAt(v.x, v.z, EV), still = Math.abs(v.speed) < 1.2, E = () => p.control && !g.inputBlocked && g.input.pressed('KeyE');
    const price = st?.home ? 0 : EV ? KWH : PRICE;
    // warnings
    if (v.fuel <= 0) { if (this.dry !== v) { this.dry = v; g.ui.toast(EV ? (st ? 'Battery flat. Plug her in.' : 'Battery flat') : st ? 'Out of fuel. Fill her up.' : 'Out of fuel', 'warn'); g.audio.playOneShot(EV ? 'ui_back' : 'engine_stall', { volume: 0.7 }); } }
    else { if (this.dry === v) this.dry = null; if (v.fuel < 0.12 && this.warned !== v) { this.warned = v; const n = this.nearest(v.x, v.z, EV); g.ui.toast(EV ? (n ? `Battery is low. Nearest charger: ${n.name}` : 'Battery is low') : n ? `Fuel is low. Nearest pumps: ${n.name}` : 'Fuel is low', 'warn'); g.audio.playOneShot('ui_back', { volume: 0.6 }); } if (v.fuel > 0.3 && this.warned === v) this.warned = null; }
    // at the pumps, or on the charger
    if (this.filling) {
      const f = this.filling; if (f.v !== v || !st || !still) { this.stop(EV ? 'Unplugged' : 'Nozzle back on the hook'); return; }
      const want = Math.min((EV ? FLOW_EV : FLOW) * dt, (1 - v.fuel) * v.tank, price > 0 ? Math.max(0, g.profile.money - f.cost) / price : 1e9); f.litres += want; f.cost += want * price; v.fuel = Math.min(1, v.fuel + want / v.tank);
      const paid = Math.floor(f.cost) - f.paid; if (paid > 0) { g.profile.money -= paid; f.paid += paid; }
      f.tick -= dt; if (f.tick <= 0) { f.tick = 0.22; g.audio.playOneShot('ui_move', { volume: 0.22, pitch: 0.7 + v.fuel * 0.5 }); }
      const bill = price > 0 ? fmtMoney(Math.floor(f.cost)) : 'free';
      g.hud.prompt = EV ? `Charging: ${Math.round(v.fuel * 100)}% · ${f.litres.toFixed(1)} kWh · ${bill}   E Stop` : `Filling: ${f.litres.toFixed(1)} L · ${bill}   E Stop`;
      if (v.fuel >= 0.999 || want <= 1e-6 || E()) { const full = v.fuel >= 0.999, amount = `${f.litres.toFixed(1)} ${unit}`, cost = price > 0 ? ` for ${fmtMoney(f.paid)}` : ''; this.stop(full ? `${EV ? 'Fully charged' : 'Full tank'}: ${amount}${cost}` : price > 0 && g.profile.money < 1 ? 'That is all the cash you have' : `${amount}${cost}`, full ? 'success' : 'info'); }
      return;
    }
    if (st && still && v.fuel < 0.97 && !g.hud.prompt) {
      const cost = Math.ceil((1 - v.fuel) * v.tank * price);
      g.hud.prompt = EV ? (st.home ? 'E Plug in at the flat · free' : `E Charge at ${st.name} · about ${fmtMoney(cost)}`) : `E Fill the tank at ${st.name} · about ${fmtMoney(cost)}`;
      if (E()) { g.input.justPressed.delete('KeyE'); if (price > 0 && g.profile.money < 2) g.ui.toast(EV ? 'The charger wants paying, and you are broke' : 'The pump wants paying, and you are broke', 'warn'); else { this.filling = { v, litres: 0, cost: 0, paid: 0, tick: 0 }; g.audio.playOneShot('door_close', { volume: 0.5, pitch: 1.4 }); } }
    } else if (!st && v.fuel <= 0 && still) {   // dry, and nowhere near a pump
      if (this.rescueT > 0) { this.rescueT -= dt; g.hud.prompt = EV ? 'A van with a charger is on its way…' : 'A can of petrol is on its way…'; if (this.rescueT <= 0) { v.fuel = Math.min(1, CALLOUT_L / v.tank); this.dry = null; g.ui.toast(EV ? `${CALLOUT_L} kWh in the battery. Find a charger.` : `${CALLOUT_L} litres in the tank. Find a pump.`, 'success'); g.audio.playOneShot('repair', { volume: 0.5 }); } }
      else if (!g.hud.prompt) { g.hud.prompt = EV ? `E Roadside charge, ${fmtMoney(CALLOUT)}` : `E Roadside fuel, ${fmtMoney(CALLOUT)}`; if (E()) { g.input.justPressed.delete('KeyE'); if (g.profile.money < CALLOUT) g.ui.toast(`A call-out is ${fmtMoney(CALLOUT)}. It is a long walk otherwise`, 'warn'); else { g.profile.money -= CALLOUT; this.rescueT = 4; g.audio.playOneShot('cash', { volume: 0.5 }); } } }
    }
  }
  stop(text, kind = 'info') { if (!this.filling) return; this.filling = null; if (text) this.game.ui.toast(text, kind); this.game.audio.playOneShot('door_close', { volume: 0.5, pitch: 1.2 }); }
  // the pumps (and, for an electric car, the charger at the flat) show on the map while you are driving
  addBlips(b) { const p = this.game.player, v = p?.state === 'driving' ? p.vehicle : null; if (!v) return; const ev = !!v.spec.electric; for (const s of this.stations) if (!s.ev || ev) b.push({ x: s.x, z: s.z, type: 'fuel', color: s.home ? '#35e07a' : '#f2c21b' }); }
}
