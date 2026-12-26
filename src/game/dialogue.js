// Conversations (blocking, with choices and cinematic camera) and one-line subtitles ("barks").
import * as THREE from 'three';
import { CHARACTERS, BARKS } from './story.js';
import { GROUPS } from '../physics/physics.js';

const NAMES = { male: ['Cian Brady', 'Cian'], female: ['Aoife Farrelly', 'Aoife'] };
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Dialogue {
  constructor(game) { this.game = game; this.conv = null; this.queue = []; this.barkT = 0; this.gapT = 0; this.cine = { pos: new THREE.Vector3(), look: new THREE.Vector3() }; }
  get blocking() { return !!this.conv; }
  text(s) { const n = NAMES[this.game.player?.sex] || NAMES.male; return String(s).replace(/\{name\}/g, n[0]).replace(/\{first\}/g, n[1]); }
  line(l) { const sex = this.game.player?.sex || 'male'; const v = l[2] && l[2][sex]; return this.text(v || l[1]); }
  who(id) { const n = NAMES[this.game.player?.sex] || NAMES.male; if (id === 'you') return { name: n[0], short: n[1], role: '' }; const c = CHARACTERS[id] || {}; return { name: c.name || '', short: c.short || c.name || '', role: c.role || '' }; }
  // lines: [[speaker, text, variants?], ...]; opts: { actors: { id: actor }, phone, choice: { prompt, options: [{ label, lines, flag }] }, onDone(choiceIndex) }
  talk(lines, opts = {}) { if (this.conv) this.finish(true); this.conv = { lines: lines.slice(), i: -1, opts, picked: -1, choosing: false }; this.queue.length = 0; this.barkT = 0; this.next(); }
  next() {
    const c = this.conv, g = this.game; if (!c) return; c.i++;
    if (c.i >= c.lines.length) {
      const ch = c.opts.choice; if (ch && c.picked < 0) { c.choosing = true; const w = this.who('you'); g.ui.showDialogue({ speaker: w.name, role: '', text: this.text(ch.prompt || '…'), choices: ch.options.map(o => this.text(o.label)), canAdvance: false }); this.frame('you', c); return; }
      this.finish(false); return;
    }
    const l = c.lines[c.i], w = this.who(l[0]); const txt = this.line(l); g.ui.showDialogue({ speaker: w.name, role: c.opts.phone && l[0] !== 'you' ? 'On the phone' : w.role, text: txt, choices: null, canAdvance: true });
    const a = c.opts.actors?.[l[0]]; if (a?.say) a.say(1.2 + txt.length * 0.045); this.frame(l[0], c);
  }
  // over-the-shoulder shot of whoever is speaking
  frame(id, c) {
    const g = this.game, p = g.player; const first = Object.values(c.opts.actors || {})[0]; if (!first || p.state === 'driving' || first.vehicle) { g.cam.cine = null; return; }
    const you = id === 'you' || !c.opts.actors[id]; const S = you ? p : c.opts.actors[id], L = you ? first : p; const sx = S.x, sz = S.z, lx = L.x, lz = L.z; let dx = lx - sx, dz = lz - sz; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const side = you ? -0.7 : 0.7; const hS = (S.height || S.char?.look?.height || 1.75), hL = (L.height || L.char?.look?.height || 1.75);
    this.cine.pos.set(lx + dx * 1.15 + dz * side, hL * 0.93, lz + dz * 1.15 - dx * side); this.cine.look.set(sx, hS * 0.86, sz);
    // keep the camera out of walls
    _a.set(lx, hL * 0.9, lz); _b.copy(this.cine.pos).sub(_a); const len = _b.length(); _b.normalize(); const free = g.physics.sweepSphere(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, len, GROUPS.qCamera); if (free < len - 0.05) this.cine.pos.copy(_a).addScaledVector(_b, Math.max(0.3, free - 0.1));
    g.cam.cine = this.cine;
  }
  advance() { const c = this.conv; if (!c || c.choosing) return; this.next(); }
  choose(i) { const c = this.conv; if (!c || !c.choosing) return; const o = c.opts.choice.options[i]; if (!o) return; c.choosing = false; c.picked = i; c.lines = (o.lines || []).slice(); c.i = -1; if (o.flag && this.game.profile) this.game.profile.flags[o.flag] = true; this.next(); }
  finish(aborted) { const c = this.conv; if (!c) return; this.conv = null; this.game.ui.hideDialogue(); this.game.cam.cine = null; if (!aborted) c.opts.onDone?.(c.picked); }
  abort() { this.finish(true); this.queue.length = 0; }
  // non-blocking subtitle
  bark(line, speaker) { if (!this.game.settings.subtitles) return; if (this.queue.length >= 2) this.queue.shift(); const l = Array.isArray(line) ? line : [speaker || '', line]; this.queue.push(l); }
  barkPool(pool, speaker) { const P = BARKS[pool]; if (!P || !P.length) return; const l = P[Math.floor(Math.random() * P.length)]; this.bark(Array.isArray(l) ? l[0] : l, speaker); }
  update(dt) {
    if (this.conv) return; this.barkT -= dt; if (this.barkT > 0 || !this.queue.length) return; const l = this.queue.shift(); const txt = this.line(l); const w = this.who(l[0]); const dur = Math.min(6, 1.6 + txt.length * 0.05); this.game.ui.showSubtitle(w.short, txt, dur); this.barkT = dur + 0.25;
  }
}
