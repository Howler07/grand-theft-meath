// Grand Theft Meath audio: every sound is synthesised with the Web Audio API. No files, no network.
// Signal flow: source -> bus volume -> bus pause-duck -> master -> compressor -> speakers.

const clamp = (v, lo = 0, hi = 1) => (v > hi ? hi : v > lo ? v : lo); // NaN -> lo
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const num = (v, d) => (Number.isFinite(v) ? v : d);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const MAX_VOICES = 24;
const REF_DIST = 4;
const MAX_DIST = 120;
const ROLLOFF = 1.4;

// Smoothly steer an AudioParam, skipping redundant automation events.
function glide(ctx, param, value, tc = 0.08) {
  if (!Number.isFinite(value)) return;
  const last = param._target;
  if (last !== undefined && Math.abs(last - value) <= Math.abs(last) * 0.004 + 1e-5) return;
  param._target = value;
  param.setTargetAtTime(value, ctx.currentTime, tc);
}

// Percussive envelope: silent -> peak -> exponential tail -> silent.
function envelope(param, t, peak, attack, dur, hold = 0) {
  const p = Math.max(peak, 0.0002);
  const a = Math.max(attack, 0.002);
  param.value = 0;
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(p, t + a);
  if (hold > 0) param.setValueAtTime(p, t + a + hold);
  param.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + hold + 0.01));
  param.linearRampToValueAtTime(0, t + Math.max(dur, a + hold + 0.01) + 0.008);
}

function makePanner(ctx) {
  const p = ctx.createPanner();
  p.panningModel = 'equalpower';
  p.distanceModel = 'inverse';
  p.refDistance = REF_DIST;
  p.maxDistance = MAX_DIST;
  p.rolloffFactor = ROLLOFF;
  return p;
}

function placePanner(ctx, p, pos, smooth) {
  const x = num(pos.x, 0), y = num(pos.y, 0), z = num(pos.z, 0);
  if (p.positionX) {
    if (smooth) {
      glide(ctx, p.positionX, x, 0.03);
      glide(ctx, p.positionY, y, 0.03);
      glide(ctx, p.positionZ, z, 0.03);
    } else {
      p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    }
  } else p.setPosition(x, y, z);
}

// ---------------------------------------------------------------------------
// One-shot voice: a small disposable node graph.
// ---------------------------------------------------------------------------
class Voice {
  constructor(engine, dest, volume) {
    this.e = engine;
    this.ctx = engine.ctx;
    this.out = this.ctx.createGain();
    this.out.gain.value = volume;
    this.out.connect(dest);
    this.nodes = [this.out];
    this.sources = [];
    this.pending = 0;
    this.priority = volume;
    this.born = this.ctx.currentTime;
    this.done = false;
  }

  keep(n) { this.nodes.push(n); return n; }

  gain(value, dest = this.out) {
    const g = this.keep(this.ctx.createGain());
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  filter(type, freq, q = 0.7, dest = this.out) {
    const f = this.keep(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = clamp(freq, 10, this.ctx.sampleRate * 0.45);
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  run(src, t, stop, offset) {
    this.pending++;
    this.sources.push(src);
    src.onended = () => { if (--this.pending <= 0) this.dispose(); };
    if (offset === undefined) src.start(t);
    else src.start(t, offset);
    src.stop(stop);
  }

  // A piece of a recording, if it has loaded: o {gain, rate, dur, at}. False when it has not, so a recipe can fall back on synthesis.
  sample(name, t, o = {}) {
    const buf = this.e.samples?.shots[name]; if (!buf) return false;
    const src = this.keep(this.ctx.createBufferSource()), g = this.gain(0), rate = o.rate || 1, at = o.at || 0, dur = Math.min(o.dur || 99, (buf.duration - at) / rate), k = o.gain ?? 1;
    src.buffer = buf; src.playbackRate.value = rate; src.connect(g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(k, t + 0.006); g.gain.setValueAtTime(k, t + Math.max(0.006, dur - (o.fade || 0.05))); g.gain.linearRampToValueAtTime(0, t + dur);
    this.run(src, t, t + dur + 0.02, at); return true;
  }

  // Enveloped oscillator. o: {type, f, to, glide, dur, gain, a, hold, dest, detune}
  tone(t, o) {
    const osc = this.keep(this.ctx.createOscillator());
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(o.to, 1), t + (o.glide || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    const g = this.gain(0, o.dest || this.out);
    envelope(g.gain, t, o.gain ?? 0.5, o.a ?? 0.004, o.dur, o.hold || 0);
    osc.connect(g);
    this.run(osc, t, t + o.dur + 0.05);
    return osc;
  }

  // Enveloped filtered noise. o: {kind, type, f, to, q, dur, gain, a, hold, dest, rate}
  noise(t, o) {
    const src = this.keep(this.ctx.createBufferSource());
    const buf = this.e.buffers[o.kind || 'white'];
    src.buffer = buf;
    src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    const g = this.gain(0, o.dest || this.out);
    envelope(g.gain, t, o.gain ?? 0.5, o.a ?? 0.003, o.dur, o.hold || 0);
    let head = g;
    if (o.type) {
      head = this.filter(o.type, o.f, o.q ?? 0.8, g);
      if (o.to) {
        head.frequency.setValueAtTime(head.frequency.value, t);
        head.frequency.exponentialRampToValueAtTime(clamp(o.to, 10, this.ctx.sampleRate * 0.45), t + o.dur);
      }
    }
    src.connect(head);
    this.run(src, t, t + o.dur + 0.05, rand(0, buf.duration * 0.9));
    return src;
  }

  send(amount) {
    const g = this.keep(this.ctx.createGain());
    g.gain.value = amount;
    this.out.connect(g);
    g.connect(this.e.reverbSfx);
  }

  kill() {
    if (this.done) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.008);
    for (const s of this.sources) {
      try { s.stop(t + 0.05); } catch { /* already stopped */ }
    }
    this.done = true;
    this.e._dropVoice(this);
  }

  dispose() {
    this.done = true;
    for (const n of this.nodes) n.disconnect();
    this.e._dropVoice(this);
  }
}

// ---------------------------------------------------------------------------
// One-shot recipes: (voice, startTime, pitchFactor, variation 0..2, opts)
// ---------------------------------------------------------------------------
function step(v, t, p, r, surface) {
  const heel = [95, 82, 110][r] * p;
  if (surface === 'grass') {
    v.noise(t, { kind: 'pink', type: 'bandpass', f: (2300 + r * 500) * p, q: 0.7, dur: 0.13, a: 0.018, gain: 0.35 });
    v.noise(t + 0.045, { type: 'highpass', f: 3800 * p, dur: 0.08, a: 0.012, gain: 0.07 });
    v.tone(t, { f: heel * 0.8, to: 45, dur: 0.08, gain: 0.18 });
    return;
  }
  v.tone(t, { f: heel, to: 50, dur: 0.07, gain: 0.34 });
  v.noise(t, { kind: 'pink', type: 'lowpass', f: (1100 + r * 250) * p, dur: 0.065, gain: 0.45 });
  v.noise(t + 0.035 + r * 0.008, { type: 'bandpass', f: (2600 - r * 350) * p, q: 1.2, dur: 0.035, gain: 0.1 });
  if (surface === 'wet') {
    v.noise(t + 0.008, { type: 'bandpass', f: 3200 * p, to: 6500 * p, q: 0.9, dur: 0.14, a: 0.015, gain: 0.2 });
    v.tone(t + 0.02, { f: rand(500, 800) * p, to: 1500 * p, dur: 0.035, gain: 0.04 });
  }
}

function gunshot(v, t, p, kind) {
  const k = {
    pistol: { body: 190, crack: 2400, len: 0.22, boom: 0.5, tail: 0.45 },
    smg: { body: 230, crack: 3100, len: 0.13, boom: 0.38, tail: 0.28 },
    shotgun: { body: 130, crack: 1500, len: 0.42, boom: 0.85, tail: 0.8 },
  }[kind];
  const sat = v.keep(v.ctx.createWaveShaper());
  sat.curve = v.e.curveHard;
  const lp = v.filter('lowpass', 9000, 0.5);
  sat.connect(lp);
  v.noise(t, { type: 'highpass', f: 1800 * p, dur: 0.018, a: 0.001, gain: 0.55, dest: sat });
  v.noise(t, { type: 'lowpass', f: k.crack * 2 * p, to: 300, dur: k.len, a: 0.001, gain: 0.75, dest: sat });
  v.tone(t, { type: 'triangle', f: k.body * p, to: 42, dur: k.len * 0.8, a: 0.001, gain: k.boom, dest: sat });
  v.noise(t + 0.03, { kind: 'pink', type: 'bandpass', f: 800 * p, to: 260, q: 0.6, dur: k.tail, a: 0.02, gain: 0.2 });
  v.send(kind === 'shotgun' ? 0.4 : 0.25);
}

// Small metallic click: the building block for reloads, ratchets and latches.
function click(v, t, f, gain = 0.3, len = 0.028) {
  v.noise(t, { type: 'bandpass', f, q: 7, dur: len, a: 0.001, gain: gain * 1.8 });
  v.tone(t, { type: 'triangle', f: f * 0.47, to: f * 0.4, dur: len * 1.4, a: 0.001, gain: gain * 0.25 });
}

function crash(v, t, p, big) {
  const s = big ? 1 : 0.55;
  v.tone(t, { f: (big ? 90 : 140) * p, to: 32, dur: 0.5 * s + 0.1, gain: 0.75 * s });
  v.noise(t, { kind: 'brown', type: 'lowpass', f: 900 * p, to: 150, dur: 0.8 * s, a: 0.002, gain: 0.9 * s });
  v.noise(t, { type: 'bandpass', f: 1900 * p, to: 700, q: 0.7, dur: 0.35 * s, a: 0.002, gain: 0.5 * s });
  // crumpling panels: inharmonic rings and late debris
  for (let i = 0; i < (big ? 6 : 3); i++) {
    v.tone(t + rand(0, 0.08), { type: 'triangle', f: rand(230, 1400) * p, to: rand(200, 900), dur: rand(0.12, 0.45) * (big ? 1.4 : 1), gain: 0.07 });
  }
  for (let i = 0; i < (big ? 14 : 4); i++) {
    v.noise(t + rand(0.05, big ? 0.9 : 0.3), { type: 'bandpass', f: rand(900, 5000), q: 5, dur: rand(0.02, 0.07), gain: rand(0.1, 0.35) * s });
  }
  v.send(big ? 0.35 : 0.18);
}

function shards(v, t, p, n, spread) {
  for (let i = 0; i < n; i++) {
    const at = t + Math.pow(Math.random(), 1.8) * spread;
    v.tone(at, { f: rand(2200, 7600) * p, dur: rand(0.03, 0.16), a: 0.001, gain: rand(0.015, 0.07) });
    if (i % 2 === 0) v.noise(at, { type: 'highpass', f: 5000, dur: 0.02, gain: 0.14 });
  }
}

function horn(v, t, p, dur) {
  const lp = v.filter('lowpass', 2600, 0.8);
  const peak = v.filter('peaking', 900, 1.2, lp);
  peak.gain.value = 7;
  for (const f of [392, 494]) {
    v.tone(t, { type: 'sawtooth', f: f * p, dur, a: 0.018, hold: dur - 0.09, gain: 0.14, dest: peak });
    v.tone(t, { type: 'square', f: f * p * 1.004, dur, a: 0.018, hold: dur - 0.09, gain: 0.06, dest: peak });
  }
}

function chime(v, t, f, dur, gain) {
  v.tone(t, { f, dur, a: 0.006, gain });
  v.tone(t, { f: f * 2.01, dur: dur * 0.6, a: 0.004, gain: gain * 0.3 });
  v.tone(t, { type: 'triangle', f: f * 3, dur: dur * 0.3, a: 0.003, gain: gain * 0.1 });
}

function brass(v, t, midi, dur, gain) {
  const lp = v.filter('lowpass', 500, 1);
  lp.frequency.setValueAtTime(500, t);
  lp.frequency.linearRampToValueAtTime(2600, t + 0.06);
  lp.frequency.exponentialRampToValueAtTime(900, t + dur);
  for (const d of [-7, 7]) {
    v.tone(t, { type: 'sawtooth', f: mtof(midi), detune: d, dur, a: 0.025, hold: dur * 0.5, gain, dest: lp });
  }
}

// Wordless vocal: buzzy source + breath through vowel formants.
function vocal(v, t, p, { f0, to, dur, vowels, gain, breath }) {
  const size = Math.sqrt(p);
  const mix = v.gain(1);
  const formants = vowels[0].map((f, i) => {
    const bp = v.filter('bandpass', f * size, 7 + i * 2, mix);
    bp.frequency.setValueAtTime(f * size, t);
    bp.frequency.linearRampToValueAtTime(vowels[1][i] * size, t + dur);
    return bp;
  });
  const src = v.gain(1, formants[0]);
  formants.slice(1).forEach((f) => src.connect(f));
  const osc = v.tone(t, { type: 'sawtooth', f: f0 * p, to: to * p, dur, a: 0.025, hold: dur * 0.45, gain, dest: src });
  osc.detune.setValueAtTime(rand(-60, 60), t);
  osc.detune.linearRampToValueAtTime(rand(-120, 120), t + dur);
  v.noise(t, { kind: 'pink', dur, a: 0.02, gain: gain * breath, dest: src });
}

const SHOTS = {
  footstep: (v, t, p, r) => step(v, t, p, r),
  footstep_wet: (v, t, p, r) => step(v, t, p, r, 'wet'),
  footstep_grass: (v, t, p, r) => step(v, t, p, r, 'grass'),
  jump(v, t, p, r) {
    step(v, t, p * 1.1, r);
    v.noise(t + 0.02, { kind: 'pink', type: 'bandpass', f: 500 * p, to: 1300 * p, q: 1, dur: 0.2, a: 0.05, gain: 0.25 });
  },
  land(v, t, p, r) {
    v.tone(t, { f: (105 - r * 10) * p, to: 36, dur: 0.18, gain: 0.6 });
    v.noise(t, { kind: 'pink', type: 'lowpass', f: 900 * p, dur: 0.14, gain: 0.6 });
    step(v, t + 0.045, p * 0.9, (r + 1) % 3);
  },
  door_open(v, t, p, r) {
    click(v, t, (2100 + r * 200) * p, 0.25);
    click(v, t + 0.07, 1300 * p, 0.3, 0.045);
    v.noise(t + 0.09, { kind: 'pink', type: 'bandpass', f: 420 * p, to: 700, q: 2, dur: 0.22, a: 0.08, gain: 0.14 });
  },
  door_close(v, t, p, r) {
    if (v.sample('door', t, { gain: 1.1, rate: p * [1, 0.95, 1.05][r] })) return;
    v.tone(t, { f: (130 - r * 12) * p, to: 48, dur: 0.17, gain: 0.65 });
    v.noise(t, { kind: 'brown', type: 'lowpass', f: 700 * p, dur: 0.16, gain: 0.8 });
    click(v, t + 0.006, (1500 + r * 220) * p, 0.22, 0.035);
  },
  punch_swing(v, t, p, r) {
    v.noise(t, { kind: 'pink', type: 'bandpass', f: (380 + r * 90) * p, to: 1700 * p, q: 1.8, dur: 0.19, a: 0.09, gain: 0.5 });
  },
  punch_hit(v, t, p, r) {
    v.tone(t, { f: (170 - r * 20) * p, to: 45, dur: 0.14, gain: 0.7 });
    v.noise(t, { type: 'lowpass', f: (1600 + r * 300) * p, to: 250, dur: 0.1, a: 0.001, gain: 0.7 });
    v.noise(t, { type: 'bandpass', f: 2900 * p, q: 1.5, dur: 0.022, gain: 0.25 });
  },
  gun_pistol: (v, t, p) => gunshot(v, t, p, 'pistol'),
  gun_smg: (v, t, p) => gunshot(v, t, p, 'smg'),
  gun_shotgun: (v, t, p) => gunshot(v, t, p, 'shotgun'),
  reload(v, t, p, r) {
    click(v, t, 1700 * p, 0.3);
    v.noise(t + 0.06, { type: 'bandpass', f: 2300 * p, to: 900, q: 3, dur: 0.12, a: 0.03, gain: 0.18 });
    click(v, t + 0.42 + r * 0.03, 1100 * p, 0.38, 0.045);
    click(v, t + 0.66 + r * 0.04, 2600 * p, 0.28);
    click(v, t + 0.73 + r * 0.04, 1900 * p, 0.36, 0.035);
  },
  empty_click(v, t, p, r) { click(v, t, (2400 + r * 250) * p, 0.3, 0.018); },
  bullet_impact(v, t, p, r) {
    v.noise(t, { type: 'bandpass', f: (2000 + r * 900) * p, to: 500, q: 1.2, dur: 0.08, a: 0.001, gain: 0.7 });
    v.tone(t, { f: 220 * p, to: 70, dur: 0.06, gain: 0.3 });
    if (r === 2) v.tone(t + 0.01, { f: rand(2600, 3800) * p, to: 1100, dur: 0.3, a: 0.004, gain: 0.07 });
    else shards(v, t + 0.02, p * 0.5, 4, 0.18);
  },
  glass_break(v, t, p) {
    v.noise(t, { type: 'highpass', f: 2200 * p, dur: 0.22, a: 0.001, gain: 0.55 });
    v.noise(t, { type: 'bandpass', f: 900 * p, q: 1, dur: 0.09, gain: 0.35 });
    shards(v, t, p, 26, 0.7);
    v.send(0.2);
  },
  crash_small: (v, t, p) => crash(v, t, p, false),
  crash_big(v, t, p) {
    crash(v, t, p, true);
    shards(v, t + 0.05, p, 16, 0.6);
  },
  scrape(v, t, p, r) {
    const am = v.gain(0.65);
    const lfo = v.keep(v.ctx.createOscillator());
    lfo.type = 'sawtooth';
    lfo.frequency.value = 38 + r * 9;
    const depth = v.gain(0.35, am.gain);
    lfo.connect(depth);
    v.run(lfo, t, t + 0.6);
    v.noise(t, { type: 'bandpass', f: (1800 + r * 500) * p, to: 1200, q: 3.5, dur: 0.5, a: 0.04, hold: 0.2, gain: 0.55, dest: am });
    v.noise(t, { kind: 'pink', type: 'bandpass', f: 600 * p, q: 1.5, dur: 0.5, a: 0.04, hold: 0.2, gain: 0.35, dest: am });
  },
  horn(v, t, p, r) {
    if (v.sample('horn', t, { gain: 0.7, rate: p, dur: 0.17 })) { v.sample('horn', t + 0.24, { gain: 0.7, rate: p, dur: 0.24 }); return; }
    horn(v, t, p * [1, 0.94, 1.06][r], 0.16);
    horn(v, t + 0.22, p * [1, 0.94, 1.06][r], 0.2);
  },
  horn_long: (v, t, p, r) => v.sample('horn', t, { gain: 0.7, rate: p }) || horn(v, t, p * [1, 0.92, 1.05][r], 1.3),
  splash(v, t, p) {
    v.noise(t, { type: 'lowpass', f: 5000 * p, to: 500, dur: 0.6, a: 0.012, gain: 0.55 });
    v.noise(t + 0.09, { kind: 'pink', type: 'bandpass', f: 1500 * p, q: 0.6, dur: 0.75, a: 0.08, gain: 0.3 });
    v.tone(t, { f: 180 * p, to: 55, dur: 0.22, gain: 0.35 });
    for (let i = 0; i < 9; i++) {
      const f = rand(500, 1500) * p;
      v.tone(t + rand(0.1, 0.8), { f, to: f * 1.9, dur: 0.045, gain: 0.04 });
    }
  },
  pickup(v, t, p, r) {
    const base = [74, 76, 72][r];
    chime(v, t, mtof(base) * p, 0.2, 0.2);
    chime(v, t + 0.08, mtof(base + 7) * p, 0.35, 0.22);
  },
  cash(v, t, p, r) {
    click(v, t, 2200 * p, 0.25);
    v.noise(t + 0.03, { kind: 'pink', type: 'bandpass', f: 3000, q: 0.8, dur: 0.1, a: 0.03, gain: 0.12 });
    chime(v, t + 0.1, mtof(86 + r) * p, 0.45, 0.14);
    chime(v, t + 0.16, mtof(93 + r) * p, 0.55, 0.12);
  },
  // --- chaos and pickups
  coin(v, t, p, r) {
    chime(v, t, mtof(88 + r * 2) * p, 0.16, 0.13);
    chime(v, t + 0.055, mtof(95 + r * 2) * p, 0.4, 0.15);
  },
  sliotar_hit(v, t, p, r) {
    v.tone(t, { f: (520 + r * 40) * p, to: 180, dur: 0.07, gain: 0.5 });
    v.noise(t, { type: 'bandpass', f: 1900 * p, q: 1.4, dur: 0.035, a: 0.001, gain: 0.7 });
    v.noise(t + 0.01, { kind: 'pink', type: 'bandpass', f: 700 * p, to: 2400, q: 1.2, dur: 0.16, a: 0.02, gain: 0.25 });
  },
  ball_bounce(v, t, p, r) {
    v.tone(t, { f: (240 + r * 30) * p, to: 110, dur: 0.06, gain: 0.5 });
    v.noise(t, { type: 'lowpass', f: 1500 * p, dur: 0.03, a: 0.001, gain: 0.3 });
  },
  metal_clang(v, t, p, r) {
    const f = (310 + r * 70) * p;
    for (const [m, g, d] of [[1, 0.3, 0.5], [2.76, 0.16, 0.35], [5.4, 0.1, 0.22], [8.93, 0.05, 0.12]]) v.tone(t, { type: 'triangle', f: f * m, dur: d, a: 0.001, gain: g });
    v.noise(t, { type: 'bandpass', f: 2600 * p, q: 0.8, dur: 0.05, a: 0.001, gain: 0.6 });
    v.tone(t, { f: 120 * p, to: 50, dur: 0.12, gain: 0.5 });
    v.send(0.12);
  },
  plastic_thud(v, t, p, r) {
    v.tone(t, { f: (150 + r * 25) * p, to: 60, dur: 0.16, gain: 0.6 });
    v.noise(t, { kind: 'pink', type: 'bandpass', f: 520 * p, q: 1.1, dur: 0.14, a: 0.002, gain: 0.6 });
    v.noise(t + 0.05, { type: 'bandpass', f: 1300 * p, q: 2, dur: 0.08, a: 0.01, gain: 0.2 });
  },
  wood_crack(v, t, p, r) {
    for (let i = 0; i < 4; i++) { const at = t + i * 0.018 + Math.random() * 0.02; v.noise(at, { type: 'bandpass', f: rand(900, 2600) * p, q: 2.5, dur: 0.03, a: 0.001, gain: 0.55 }); }
    v.tone(t, { f: (190 + r * 30) * p, to: 70, dur: 0.14, gain: 0.5 });
    v.noise(t + 0.03, { kind: 'pink', type: 'lowpass', f: 1200, dur: 0.2, a: 0.01, gain: 0.3 });
  },
  // the spud gun: a hollow thump of air out of a pipe, and a potato arriving
  spud_thump(v, t, p) {
    v.tone(t, { f: 150 * p, to: 55, dur: 0.22, a: 0.004, gain: 0.7 });
    v.noise(t, { type: 'bandpass', f: 520 * p, to: 180, dur: 0.16, a: 0.004, gain: 0.55 });
    v.noise(t + 0.02, { type: 'highpass', f: 2400, dur: 0.09, gain: 0.12 });
  },
  spud_splat(v, t, p) {
    v.tone(t, { f: 120 * p, to: 60, dur: 0.1, a: 0.003, gain: 0.45 });
    v.noise(t, { type: 'lowpass', f: 1500 * p, to: 300, dur: 0.14, a: 0.002, gain: 0.5 });
  },
  // one sweep of a car alarm; vehicledamage.js repeats it while the alarm is going
  car_alarm(v, t, p) {
    const lp = v.filter('lowpass', 3800, 0.7);
    v.tone(t, { type: 'square', f: 1250 * p, to: 2100 * p, dur: 0.2, a: 0.01, hold: 0.12, gain: 0.11, dest: lp });
    v.tone(t + 0.21, { type: 'square', f: 2100 * p, to: 1250 * p, dur: 0.2, a: 0.01, hold: 0.12, gain: 0.11, dest: lp });
  },
  whump(v, t, p) {
    v.tone(t, { f: 90 * p, to: 30, dur: 0.6, a: 0.02, gain: 0.8 });
    v.noise(t, { kind: 'brown', type: 'lowpass', f: 600 * p, to: 120, dur: 0.9, a: 0.03, gain: 0.9 });
    v.noise(t + 0.05, { kind: 'pink', type: 'bandpass', f: 1800, to: 500, q: 0.7, dur: 0.7, a: 0.05, gain: 0.3 });
    v.send(0.25);
  },
  combo(v, t, p, r) {
    chime(v, t, mtof(79) * p, 0.12, 0.12);
    chime(v, t + 0.06, mtof(84) * p, 0.25, 0.12);
  },
  ui_move(v, t, p, r) { v.tone(t, { f: (620 + r * 25) * p, to: 700 * p, dur: 0.055, a: 0.006, gain: 0.16 }); },
  ui_select(v, t, p) {
    chime(v, t, 587 * p, 0.13, 0.18);
    chime(v, t + 0.065, 880 * p, 0.24, 0.18);
  },
  ui_back(v, t, p) {
    chime(v, t, 660 * p, 0.11, 0.15);
    chime(v, t + 0.065, 440 * p, 0.2, 0.15);
  },
  mission_start(v, t, p, r) {
    const root = [50, 52, 48][r];
    v.tone(t, { f: 90, to: 40, dur: 0.6, gain: 0.55 });
    v.noise(t, { kind: 'pink', type: 'bandpass', f: 300, to: 2600, q: 1.5, dur: 0.45, a: 0.35, gain: 0.2 });
    for (const [dt, m, d] of [[0.02, root, 0.35], [0.3, root + 7, 0.35], [0.58, root + 12, 0.9]]) {
      brass(v, t + dt, m, d, 0.08);
      brass(v, t + dt, m + 7, d, 0.05);
    }
    v.send(0.3);
  },
  mission_pass(v, t, p, r) {
    const k = [0, 2, -2][r];
    const seq = [[0, 62, 0.18], [0.16, 66, 0.18], [0.32, 69, 0.18], [0.5, 74, 1.1]];
    for (const [dt, m, d] of seq) {
      brass(v, t + dt, m + k, d, 0.09);
      chime(v, t + dt, mtof(m + k + 12), d, 0.06);
    }
    for (const m of [50, 57, 66]) brass(v, t + 0.5, m + k, 1.2, 0.045);
    v.tone(t + 0.5, { f: 120, to: 48, dur: 0.4, gain: 0.4 });
    v.send(0.3);
  },
  mission_fail(v, t, p, r) {
    const k = [0, -1, -3][r];
    brass(v, t, 62 + k, 0.3, 0.085);
    brass(v, t + 0.28, 61 + k, 0.3, 0.085);
    brass(v, t + 0.56, 57 + k, 1.1, 0.085);
    brass(v, t + 0.56, 45 + k, 1.1, 0.07);
    v.tone(t + 0.56, { f: 70, to: 32, dur: 0.9, gain: 0.4 });
    v.send(0.3);
  },
  wanted_up(v, t, p, r) {
    for (let i = 0; i < 2; i++) {
      brass(v, t + i * 0.17, 57 + r, 0.13, 0.09);
      brass(v, t + i * 0.17, 63 + r, 0.13, 0.07);
    }
    v.tone(t, { f: 110, to: 45, dur: 0.35, gain: 0.45 });
  },
  wanted_clear(v, t, p, r) {
    [69, 74, 81].forEach((m, i) => chime(v, t + i * 0.13, mtof(m + [0, -2, 2][r]), 0.6, 0.13));
    v.send(0.3);
  },
  checkpoint(v, t, p, r) {
    chime(v, t, mtof(81 + [0, -2, 2][r]) * p, 0.22, 0.18);
    chime(v, t + 0.1, mtof(88 + [0, -2, 2][r]) * p, 0.45, 0.18);
  },
  thunder(v, t, p, r) {
    if (r !== 2) v.noise(t, { type: 'bandpass', f: 1300 * p, to: 300, q: 0.6, dur: 0.35, a: 0.01, gain: 0.45 });
    v.noise(t + 0.05, { kind: 'brown', type: 'lowpass', f: 420 * p, to: 70, dur: 4.5, a: 0.12, gain: 0.95 });
    for (let i = 0; i < 5; i++) {
      v.noise(t + rand(0.2, 2.6), { kind: 'brown', type: 'lowpass', f: rand(120, 500) * p, dur: rand(0.6, 1.6), a: rand(0.06, 0.25), gain: rand(0.3, 0.7) });
    }
    v.send(0.45);
  },
  phone_ring(v, t, p, r) {
    const notes = [[76, 79, 83, 79], [74, 78, 81, 86], [79, 76, 81, 83]][r];
    for (let rep = 0; rep < 2; rep++) {
      notes.forEach((m, i) => chime(v, t + rep * 0.85 + i * 0.11, mtof(m) * p, 0.18, 0.13));
    }
  },
  text_blip(v, t, p, r) { v.tone(t, { type: 'triangle', f: (1050 + r * 110) * p, dur: 0.028, a: 0.004, gain: 0.07 }); },
  npc_gasp(v, t, p, r) {
    const vowels = [[[800, 1200, 2600], [500, 1000, 2500]], [[400, 900, 2400], [700, 1200, 2600]], [[650, 1700, 2600], [800, 1300, 2500]]][r];
    vocal(v, t, p, { f0: 170, to: 250, dur: 0.3, vowels, gain: 0.5, breath: 1.6 });
  },
  npc_shout(v, t, p, r) {
    const vowels = [[[600, 900, 2500], [760, 1250, 2600]], [[530, 1800, 2500], [380, 2100, 2800]], [[750, 1200, 2500], [450, 800, 2400]]][r];
    vocal(v, t, p, { f0: 190 + r * 15, to: 150 + r * 30, dur: 0.42 + r * 0.06, vowels, gain: 1.1, breath: 0.35 });
  },
  tyre_burst(v, t, p) {
    gunshot(v, t, p * 0.7, 'pistol');
    v.noise(t + 0.02, { type: 'bandpass', f: 3500 * p, to: 700, q: 0.8, dur: 0.9, a: 0.01, gain: 0.4 });
    for (let i = 0; i < 6; i++) v.tone(t + 0.15 + i * (0.09 + i * 0.012), { f: 90, to: 40, dur: 0.08, gain: 0.3 * (1 - i / 7) });
  },
  engine_start(v, t, p, r) {
    if (v.sample('start', t, { gain: 0.8, rate: clamp(p, 0.8, 1.25), dur: 1.9, fade: 0.9 })) return;   /* the running engine takes over as it fades */
    const lp = v.filter('lowpass', 900, 1);
    // starter motor churning, then the engine catches and settles
    const n = 5 + r;
    for (let i = 0; i < n; i++) {
      v.tone(t + i * 0.11, { type: 'sawtooth', f: 62 * p, to: 88 * p, dur: 0.095, a: 0.015, gain: 0.22, dest: lp });
      v.noise(t + i * 0.11, { type: 'bandpass', f: 1700 * p, q: 4, dur: 0.07, a: 0.01, gain: 0.12 });
    }
    const c = t + n * 0.11;
    const osc = v.tone(c, { type: 'sawtooth', f: 38 * p, dur: 1.1, a: 0.03, hold: 0.35, gain: 0.45, dest: lp });
    osc.frequency.linearRampToValueAtTime(95 * p, c + 0.25);
    osc.frequency.exponentialRampToValueAtTime(32 * p, c + 1);
    v.noise(c, { kind: 'brown', type: 'lowpass', f: 500, dur: 1, a: 0.05, gain: 0.55 });
  },
  engine_stall(v, t, p, r) {
    const lp = v.filter('lowpass', 500, 1);
    let at = t;
    for (let i = 0; i < 7 + r; i++) {
      const s = 1 - i / (9 + r);
      v.tone(at, { type: 'sawtooth', f: 52 * p * s, to: 30 * p * s, dur: 0.1, gain: 0.45 * s, dest: lp });
      v.noise(at, { kind: 'brown', type: 'lowpass', f: 450, dur: 0.09, gain: 0.5 * s });
      at += 0.055 + i * 0.016;
    }
    click(v, at + 0.05, 900, 0.2, 0.05);
  },
  repair(v, t, p, r) {
    let at = t;
    for (let burst = 0; burst < 3; burst++) {
      for (let i = 0; i < 5 + ((burst + r) % 3); i++) {
        click(v, at, (2700 + burst * 150) * p * rand(0.96, 1.04), 0.16, 0.018);
        at += 0.045;
      }
      at += 0.16;
      chime(v, at - 0.09, rand(1500, 2100) * p, 0.14, 0.05);
    }
  },
  bell(v, t, p) {
    const f = 294 * p;
    for (const [ratio, gain, dur] of [[0.5, 0.2, 4.5], [1, 0.22, 3.4], [1.19, 0.12, 2.6], [1.5, 0.07, 2], [2, 0.11, 1.8], [2.67, 0.05, 1.1], [4.1, 0.03, 0.6]]) {
      v.tone(t, { f: f * ratio, dur, a: 0.006, gain });
      if (ratio <= 1.19) v.tone(t, { f: f * ratio + 0.9, dur, a: 0.006, gain: gain * 0.35 });
    }
    v.noise(t, { type: 'bandpass', f: 1800 * p, q: 2, dur: 0.05, gain: 0.15 });
    v.send(0.4);
  },
  dog_bark(v, t, p, r) {
    const size = [1, 0.75, 1.3][r];
    for (let i = 0; i < 2 + (r % 2); i++) {
      vocal(v, t + i * rand(0.24, 0.32), p * size, {
        f0: 260, to: 150, dur: 0.14, vowels: [[700, 1300, 2500], [450, 900, 2300]], gain: 1, breath: 1,
      });
    }
    v.send(0.35);
  },
  crow(v, t, p, r) {
    const am = v.gain(0.6);
    const lfo = v.keep(v.ctx.createOscillator());
    lfo.frequency.value = 55 + r * 8;
    lfo.connect(v.gain(0.4, am.gain));
    v.run(lfo, t, t + 1.4);
    const bp = v.filter('bandpass', 1500 * p, 2.2, am);
    for (let i = 0; i < 2 + (r % 2); i++) {
      v.tone(t + i * 0.38, { type: 'sawtooth', f: 620 * p, to: 470 * p, dur: 0.26, a: 0.03, hold: 0.1, gain: 0.55, dest: bp });
      v.noise(t + i * 0.38, { type: 'bandpass', f: 2100 * p, q: 2, dur: 0.24, a: 0.03, gain: 0.12, dest: am });
    }
    v.send(0.3);
  },
};
SHOTS.gun_smg.noJitter = true;
const UI_SHOTS = new Set(['ui_move', 'ui_select', 'ui_back', 'text_blip']);
const FAR_SHOTS = new Set(['thunder', 'bell', 'crash_big', 'gun_shotgun']);

// ---------------------------------------------------------------------------
// Continuous engine
// ---------------------------------------------------------------------------
// cyl sets the firing order within one 720-degree cycle (the oscillator's fundamental).
// body: the fixed resonances of the exhaust, the silencer box and the shell [Hz, Q, dB] (the harmonics sweep through them, which
// is most of what makes a rising engine sound like an engine and not like a note going up); turbo: how much whistle and
// blow-off; pops: crackle on the overrun.
const PROFILES = {
  small: { cyl: 3, idle: 900, max: 6200, lp: 340, sweep: 2300, q: 1.6, noise: 0.22, rattle: 0.03, lump: 0.8, gain: 0.85, tilt: 0.85, drive: 'soft', body: [[128, 2.4, 5], [310, 1.8, 4], [760, 1.4, 3.5]], turbo: 0, pops: 0 },
  saloon: { cyl: 4, idle: 800, max: 6400, lp: 280, sweep: 2100, q: 1.1, noise: 0.26, rattle: 0.02, lump: 0.7, gain: 1, tilt: 1.15, drive: 'soft', body: [[104, 2.2, 5.5], [245, 1.7, 4], [590, 1.3, 3]], turbo: 0.25, pops: 0 },
  diesel: { cyl: 4, idle: 750, max: 4600, lp: 330, sweep: 1500, q: 1.4, noise: 0.34, rattle: 0.42, lump: 1.1, gain: 1, tilt: 1, drive: 'soft', body: [[92, 2.6, 6], [205, 1.8, 4.5], [520, 1.5, 3]], turbo: 0.8, pops: 0 },
  v6: { cyl: 6, idle: 700, max: 6500, lp: 240, sweep: 1900, q: 0.8, noise: 0.2, rattle: 0, lump: 0.4, gain: 1.05, tilt: 1.55, drive: 'soft', body: [[86, 2.2, 6], [190, 1.6, 4.5], [430, 1.3, 3.5]], turbo: 0.2, pops: 0.25 },
  sport: { cyl: 4, idle: 950, max: 7600, lp: 420, sweep: 4200, q: 2.4, noise: 0.34, rattle: 0.02, lump: 1, gain: 1.05, tilt: 0.7, drive: 'hard', body: [[118, 2.8, 6.5], [330, 2.2, 5.5], [880, 1.8, 4.5]], turbo: 0.6, pops: 1 },
  van: { cyl: 4, idle: 750, max: 4300, lp: 250, sweep: 1200, q: 1.3, noise: 0.4, rattle: 0.34, lump: 1.1, gain: 1.05, tilt: 1.1, drive: 'soft', body: [[84, 2.6, 6], [180, 1.8, 4.5], [460, 1.4, 3]], turbo: 0.7, pops: 0 },
  suv: { cyl: 6, idle: 750, max: 5600, lp: 220, sweep: 1600, q: 1, noise: 0.32, rattle: 0.08, lump: 0.7, gain: 1.1, tilt: 1.35, drive: 'soft', body: [[80, 2.4, 6], [175, 1.7, 4.5], [410, 1.3, 3]], turbo: 0.45, pops: 0 },
};

// Which recorded engine each type is built on. cyl, idle and max give the firing rate the loops are pitched to; bright is
// how far the filter opens; low and high shape it for the size of car; mix is how much of the synthesised engine stays in.
const RECORDED = {
  small: { set: 'petrol4', cyl: 4, idle: 900, max: 6000, pitch: 1.06, bright: 0.8, low: -3, high: -2, gain: 1, mix: 0.1 },
  saloon: { set: 'petrol4', cyl: 4, idle: 820, max: 6000, pitch: 0.96, bright: 0.75, low: 1, high: -4, gain: 1, mix: 0.12 },
  diesel: { set: 'diesel', cyl: 4, idle: 800, max: 4500, pitch: 1, bright: 0.7, low: 2, high: -2, gain: 1.5, mix: 0.16 },
  van: { set: 'diesel', cyl: 4, idle: 760, max: 4200, pitch: 0.92, bright: 0.65, low: 3, high: -2, gain: 1.6, mix: 0.18 },
  suv: { set: 'diesel', cyl: 4, idle: 780, max: 4600, pitch: 0.95, bright: 0.55, low: 3, high: -5, gain: 1.5, mix: 0.2 },
  v6: { set: 'sport', cyl: 6, idle: 680, max: 5800, pitch: 0.92, bright: 0.5, low: 2, high: -6, gain: 0.9, mix: 0.1 },
  sport: { set: 'sport', cyl: 6, idle: 760, max: 6600, pitch: 1.04, bright: 1.2, low: 1, high: 2, gain: 1.15, mix: 0.06 },
};

function engineWaves(ctx, type, prof) {
  const make = (coast) => {
    const n = 64;
    const real = new Float32Array(n), imag = new Float32Array(n);
    const c = prof.cyl;
    let seed = c * 977 + type.length * 131;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let h = 1; h < n; h++) {
      let a = (0.05 + 0.1 * rnd()) / Math.pow(h / c + 0.4, prof.tilt); // uneven cylinders
      if (h === c) a = 1;
      else if (h === c / 2 || h === Math.round(c / 2)) a = coast ? 0.95 : 0.5; // half order
      else if (h % c === 0) a = Math.pow(c / h, prof.tilt) * (coast ? 0.3 : 0.85); // 2nd order and up
      else if (coast) a *= 2.1;
      const ph = rnd() * Math.PI * 2;
      real[h] = a * Math.cos(ph);
      imag[h] = a * Math.sin(ph);
    }
    return ctx.createPeriodicWave(real, imag);
  };
  return { load: make(false), coast: make(true) };
}

const damp1 = (a, b, dt) => a + (b - a) * Math.min(1, dt * 9);   // the throttle a moment ago
class EngineSound {
  constructor(engine, profile) {
    this.e = engine;
    this.type = PROFILES[profile?.type] ? profile.type : 'saloon';
    this.pitch = clamp(num(profile?.pitch, 1), 0.4, 2.5);
    this.built = false;
    this.disposed = false;
    this.mode = null;
  }

  _build() {
    const e = this.e, ctx = e.ctx, prof = PROFILES[this.type];
    const waves = e._waves[this.type] || (e._waves[this.type] = engineWaves(ctx, this.type, prof));
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const f = (type, freq, q) => {
      const n = ctx.createBiquadFilter();
      n.type = type; n.frequency.value = freq; n.Q.value = q;
      return n;
    };
    const osc = (wave, detune) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.frequency.value = (prof.idle / 120) * this.pitch;
      o.detune.value = detune;
      return o;
    };
    const load = osc(waves.load, rand(-5, 5));
    const coast = osc(waves.coast, rand(-5, 5) + 9);
    const loadG = g(0.2), coastG = g(0.6);
    const shaper = ctx.createWaveShaper();
    shaper.curve = prof.drive === 'hard' ? e.curveHard : e.curveSoft;
    const lp = f('lowpass', prof.lp, prof.q);
    const amp = g(1);
    const out = g(0);

    const noise = ctx.createBufferSource();
    noise.buffer = e.buffers.pink;
    noise.loop = true;
    // exhaust/intake roar, chopped at the firing rate by the load oscillator
    const roarF = f('bandpass', 250, 0.8), roarAM = g(0.6), roarG = g(0);
    const chop = g(0.8);
    load.connect(chop).connect(roarAM.gain);
    noise.connect(roarF).connect(roarAM).connect(roarG).connect(amp);
    // diesel clatter
    let rattleG = null, rattleF = null;
    if (prof.rattle > 0.01) {
      rattleF = f('bandpass', 2100 * this.pitch, 1.6);
      rattleG = g(0);
      const rattleAM = g(0.15);
      chop.connect(rattleAM.gain);
      noise.connect(rattleF).connect(rattleAM).connect(rattleG).connect(amp);
    }
    // irregular lumpiness: very slow noise modulating loudness
    const wobF = f('lowpass', 18, 0.5), wobble = g(prof.lump);
    noise.connect(wobF).connect(wobble).connect(amp.gain);

    load.connect(loadG).connect(shaper);
    coast.connect(coastG).connect(shaper);
    // lp -> rev limiter cut -> the body's resonances -> amp
    const lim = g(1), limOsc = ctx.createOscillator(), limG = g(0); limOsc.type = 'square'; limOsc.frequency.value = 13; limOsc.connect(limG).connect(lim.gain);
    const body = (prof.body || []).map(([hz, q, db]) => { const n = f('peaking', hz * (0.94 + 0.12 * Math.random()) * Math.sqrt(this.pitch), q); n.gain.value = db; return n; });
    const hp = f('highpass', 28, 0.7);   // what is below hearing only eats headroom
    let tail = shaper.connect(lp).connect(lim); for (const b of body) tail = tail.connect(b); tail.connect(hp).connect(amp).connect(out);
    // turbo: a thin whistle that climbs as it spools, and the sigh of the dump valve when the throttle shuts
    let turbo = null;
    if (prof.turbo > 0.01) {
      const w = ctx.createOscillator(), wG = g(0), hiss = f('bandpass', 5200, 3), hissG = g(0), bofF = f('bandpass', 2600, 0.9), bofG = g(0);
      w.type = 'sine'; w.frequency.value = 2200; w.connect(wG).connect(out); noise.connect(hiss).connect(hissG).connect(out); noise.connect(bofF).connect(bofG).connect(out); w.start(ctx.currentTime);
      turbo = { w, wG, hiss, hissG, bofF, bofG };
    }
    // crackle in the exhaust when the throttle shuts at high revs
    let popF = null, popG = null; if (prof.pops > 0.01) { popF = f('lowpass', 1100, 1.2); popG = g(0); noise.connect(popF).connect(popG).connect(out); }
    // tyres on the road, for cars heard from outside
    const tyreF = f('bandpass', 820, 0.6), tyreG = g(0); noise.connect(tyreF).connect(tyreG).connect(out);
    // a little of it comes back off the houses
    const send = g(0.1); send.connect(e.reverbSfx);

    const t = ctx.currentTime;
    load.start(t); coast.start(t); limOsc.start(t);
    noise.start(t, rand(0, e.buffers.pink.duration * 0.9));
    this.n = { load, coast, loadG, coastG, lp, amp, out, noise, roarF, roarG, rattleG, wobble, lim, limG, limOsc, turbo, popF, popG, tyreF, tyreG, send };
    this.all = [load, coast, loadG, coastG, shaper, lp, amp, out, noise, roarF, roarAM, roarG, chop, wobF, wobble, lim, limOsc, limG, tyreF, tyreG, send, hp, ...body];
    if (rattleG) this.all.push(rattleF, rattleG); if (turbo) this.all.push(...Object.values(turbo)); if (popG) this.all.push(popF, popG);
    this.spool = 0; this.lastTh = 0; this.lastT = t; this.popT = 0; this.syn = 1; this.lim = lim;
    this.prof = prof;
    this.built = true;
    e._engines.add(this);
  }

  // Bring in the recordings: every loop of the set runs all the time, pitched to the engine's firing rate, and only the two
  // recorded nearest to that rate are heard, one pair for the pedal down and one for it up.
  _record() {
    const R = RECORDED[this.type], S = this.e.samples, L = S && S.sets[R.set]; if (!L) return; const ctx = this.e.ctx, t = ctx.currentTime;
    const lp = ctx.createBiquadFilter(), low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), sum = ctx.createGain(); lp.type = 'lowpass'; lp.frequency.value = 2500; lp.Q.value = 0.5; low.type = 'lowshelf'; low.frequency.value = 160; low.gain.value = R.low; high.type = 'highshelf'; high.frequency.value = 2600; high.gain.value = R.high;
    sum.gain.value = 0; sum.gain.setTargetAtTime(R.gain * 2.9, t, 0.15); sum.connect(low).connect(high).connect(lp).connect(this.lim);
    const parts = L.map((l) => { const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = l.buffer; src.loop = true; g.gain.value = 0; src.connect(g).connect(sum); src.start(t, rand(0, l.buffer.duration * 0.9)); return { src, g, hz: l.hz, load: l.load, trim: l.trim || 1, k: 0 }; });
    const idle = parts[0], on = parts.filter((q) => q === idle || q.load === 'on'), off = parts.filter((q) => q.load === 'off');
    this.rec = { R, lp, parts, on, off: off.length > 1 ? off : on, flat: off.length < 2 || on.length < 2 }; if (on.length < 2) this.rec.on = off; this.syn = R.mix; this.all.push(lp, low, high, sum, ...parts.flatMap((q) => [q.src, q.g]));
  }

  _mix(rpm, th, dop) {
    const { R, lp, parts, on, off, flat } = this.rec, ctx = this.e.ctx, hz = lerp(R.idle, R.max, rpm) * R.cyl / 120 * R.pitch * this.pitch * dop, load = clamp(th * 1.4); for (const q of parts) q.k = 0;
    const put = (list, amt) => { let i = 0; while (i < list.length - 1 && list[i + 1].hz < hz) i++; const a = list[i], b = list[i + 1]; if (!b || hz <= a.hz) { a.k += amt * amt; return; } const f = clamp(Math.log(hz / a.hz) / Math.log(b.hz / a.hz)); a.k += amt * amt * (1 - f); b.k += amt * amt * f; };
    put(on, Math.sqrt(load)); put(off, Math.sqrt(1 - load) * (flat ? 0.8 : 1));   /* powers add, so the level holds steady through each cross-fade */
    for (const q of parts) { glide(ctx, q.g.gain, Math.sqrt(q.k) * q.trim, 0.05); glide(ctx, q.src.playbackRate, clamp(hz / q.hz, 0.3, 4), 0.04); }
    glide(ctx, lp.frequency, clamp((1700 + 1400 * rpm + (1800 + 7000 * rpm) * th) * R.bright, 300, 16000), 0.07);
  }

  update(state = {}) {
    if (this.disposed || !this.e.ready) return;
    if (!this.built) this._build();
    if (!this.rec && this.e.samples) this._record();
    const { n, prof } = this, ctx = this.e.ctx;
    const rpm = clamp(state.rpm), shift = clamp(state.shift), th = clamp(state.throttle) * (1 - 0.85 * shift);   // the throttle is shut for the moment of a gear change
    const pos = state.position || null, dop = clamp(num(state.doppler, 1), 0.75, 1.3);
    const mode = pos ? 'world' : 'player';
    if (mode !== this.mode) {
      n.out.disconnect(); n.send.disconnect(); n.send.connect(this.e.reverbSfx);
      if (pos) {
        if (!this.panner) { this.panner = makePanner(ctx); this.panner.connect(this.e.bus.engine); }
        placePanner(ctx, this.panner, pos, false);
        n.out.connect(this.panner); this.panner.connect(n.send);
      } else { n.out.connect(this.e.bus.engine); n.out.connect(n.send); }
      this.mode = mode;
    } else if (pos) placePanner(ctx, this.panner, pos, true);
    const now = ctx.currentTime, dt = Math.min(0.1, Math.max(0, now - this.lastT)); this.lastT = now;

    const revs = lerp(prof.idle, prof.max, rpm);
    const base = (revs / 120) * this.pitch * dop;
    glide(ctx, n.load.frequency, base, 0.05);
    glide(ctx, n.coast.frequency, base, 0.05);
    const overrun = (1 - th) * clamp((rpm - 0.12) * 3), syn = this.syn; if (this.rec) this._mix(rpm, th, dop);
    glide(ctx, n.loadG.gain, (0.16 + 0.56 * th) * syn, 0.07);
    glide(ctx, n.coastG.gain, (0.52 - 0.34 * th) * syn, 0.09);
    const open = 0.2 + 0.8 * th;
    glide(ctx, n.lp.frequency, (prof.lp + prof.sweep * (0.25 * rpm + 0.75 * rpm * open) + 380 * th) * this.pitch, 0.07);
    glide(ctx, n.roarF.frequency, (170 + 900 * rpm + 250 * th) * this.pitch, 0.08);
    glide(ctx, n.roarG.gain, (this.rec ? 0.3 : 1) * prof.noise * (0.25 + 1.5 * th * (0.4 + rpm) + 0.35 * overrun), 0.07);
    if (n.rattleG) glide(ctx, n.rattleG.gain, (this.rec ? 0.25 : 1) * prof.rattle * (0.55 + 0.45 * th) * (1 - 0.5 * rpm), 0.1);
    const idleness = clamp(1 - rpm * 4);
    glide(ctx, n.wobble.gain, (this.rec ? 0.3 : 1) * prof.lump * (0.35 + 1.3 * idleness + 1.1 * overrun), 0.12);
    // on the limiter the spark is cut a dozen times a second
    const limit = !pos && rpm > 0.972 && th > 0.75 ? 0.32 : 0; glide(ctx, n.limG.gain, limit, 0.03); glide(ctx, n.lim.gain, 1 - limit, 0.03);
    // turbo: spools with load and revs, sighs when the throttle snaps shut on boost
    if (n.turbo) { const T = n.turbo, want = th * clamp((rpm - 0.18) * 2.2); this.spool += (want - this.spool) * Math.min(1, dt * (want > this.spool ? 2.6 : 5));
      glide(ctx, T.w.frequency, (2300 + 6200 * this.spool) * dop, 0.06); glide(ctx, T.wG.gain, prof.turbo * 0.012 * this.spool * this.spool, 0.08); glide(ctx, T.hissG.gain, prof.turbo * 0.05 * this.spool, 0.08); glide(ctx, T.hiss.frequency, 3600 + 3800 * this.spool, 0.1);
      if (this.lastTh > 0.55 && th < 0.2 && this.spool > 0.45) { const k = prof.turbo * this.spool * (pos ? 0.6 : 1); T.bofG.gain.cancelScheduledValues(now); T.bofG.gain.setValueAtTime(0.0001, now); T.bofG.gain.linearRampToValueAtTime(0.16 * k, now + 0.02); T.bofG.gain.exponentialRampToValueAtTime(0.0001, now + 0.42); T.bofF.frequency.cancelScheduledValues(now); T.bofF.frequency.setValueAtTime(3400, now); T.bofF.frequency.exponentialRampToValueAtTime(1300, now + 0.4); this.spool *= 0.4; } }
    // overrun crackle
    if (n.popG && !pos) { this.popT -= dt; if (overrun > 0.55 && rpm > 0.42 && this.popT <= 0) { const k = prof.pops * (0.5 + Math.random()) * overrun; n.popG.gain.cancelScheduledValues(now); n.popG.gain.setValueAtTime(0.0001, now); n.popG.gain.linearRampToValueAtTime(0.5 * k, now + 0.004); n.popG.gain.exponentialRampToValueAtTime(0.0001, now + 0.05 + Math.random() * 0.05); glide(ctx, n.popF.frequency, 700 + Math.random() * 900, 0.005); this.popT = 0.06 + Math.random() * 0.34 / Math.max(0.2, prof.pops); } }
    this.lastTh = damp1(this.lastTh, th, dt);
    // tyre roar of a car going by
    const sp = pos ? clamp(Math.abs(num(state.speed, 0)) / 32) : 0; glide(ctx, n.tyreG.gain, sp * (0.25 + 0.9 * sp) * 0.55, 0.12); glide(ctx, n.tyreF.frequency, (520 + 1100 * sp) * dop, 0.15);
    const level = prof.gain * (pos ? 0.24 : 0.27) * (0.42 + 0.22 * rpm + 0.5 * th + 0.06 * overrun) * (pos ? clamp(num(state.level, 1)) : 1);
    glide(ctx, n.out.gain, level, 0.09);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (!this.built) return;
    const t = this.e.ctx.currentTime;
    this.n.out.gain.cancelScheduledValues(t);
    this.n.out.gain.setTargetAtTime(0, t, 0.04);
    this.n.load.onended = () => {
      for (const node of this.all) node.disconnect();
      this.panner?.disconnect();
    };
    for (const s of [this.n.load, this.n.coast, this.n.noise, this.n.limOsc, this.n.turbo?.w, ...(this.rec?.parts.map((q) => q.src) || [])]) s?.stop(t + 0.3);
    this.e._engines.delete(this);
  }
}

// ---------------------------------------------------------------------------
// An electric car: no idle and no gears. A motor whine that climbs with road speed and swells under load, the fainter
// whine of the motor taking charge back when the pedal is lifted, and the low hum such cars make for people on foot
// at walking pace. Same interface as EngineSound; `rpm` is the share of top speed.
// ---------------------------------------------------------------------------
class ElectricSound {
  constructor(engine, profile) { this.e = engine; this.pitch = clamp(num(profile?.pitch, 1), 0.4, 2.5); this.built = false; this.disposed = false; this.mode = null; }
  _build() {
    const e = this.e, ctx = e.ctx, g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const f = (type, freq, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; n.Q.value = q; return n; };
    const osc = (type, hz) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz; return o; };
    const w1 = osc('sine', 200), w2 = osc('triangle', 404), w3 = osc('sawtooth', 1200), hum1 = osc('sine', 392), hum2 = osc('sine', 494);
    const whine = g(0), w3F = f('bandpass', 2600, 4), lp = f('lowpass', 5200, 0.6), humG = g(0), out = g(0);
    w1.connect(g(0.55)).connect(whine); w2.connect(g(0.2)).connect(whine); w3.connect(w3F).connect(g(0.12)).connect(whine); whine.connect(lp).connect(out);
    hum1.connect(g(0.5)).connect(humG); hum2.connect(g(0.35)).connect(humG); humG.connect(out);
    const noise = ctx.createBufferSource(); noise.buffer = e.buffers.pink; noise.loop = true;
    const windF = f('bandpass', 420, 0.5), windG = g(0); noise.connect(windF).connect(windG).connect(out);   // air and tyres: most of what an electric car sounds like at speed
    const send = g(0.1); send.connect(e.reverbSfx);
    const t = ctx.currentTime; for (const o of [w1, w2, w3, hum1, hum2]) o.start(t); noise.start(t, rand(0, e.buffers.pink.duration * 0.9));
    this.n = { w1, w2, w3, w3F, whine, humG, windF, windG, out, send, noise, hum1, hum2 }; this.all = [w1, w2, w3, w3F, whine, lp, hum1, hum2, humG, noise, windF, windG, out, send];
    this.lastT = t; this.th = 0; this.built = true; e._engines.add(this);
  }
  update(state = {}) {
    if (this.disposed || !this.e.ready) return; if (!this.built) this._build();
    const n = this.n, ctx = this.e.ctx, pos = state.position || null, dop = clamp(num(state.doppler, 1), 0.75, 1.3), mode = pos ? 'world' : 'player';
    if (mode !== this.mode) {
      n.out.disconnect(); n.send.disconnect(); n.send.connect(this.e.reverbSfx);
      if (pos) { if (!this.panner) { this.panner = makePanner(ctx); this.panner.connect(this.e.bus.engine); } placePanner(ctx, this.panner, pos, false); n.out.connect(this.panner); this.panner.connect(n.send); }
      else { n.out.connect(this.e.bus.engine); n.out.connect(n.send); }
      this.mode = mode;
    } else if (pos) placePanner(ctx, this.panner, pos, true);
    const now = ctx.currentTime, dt = Math.min(0.1, Math.max(0, now - this.lastT)); this.lastT = now;
    const sp = clamp(state.rpm), th = clamp(state.throttle); this.th = damp1(this.th, th, dt); const lift = clamp(this.th - th) + (1 - th) * clamp(sp * 5) * 0.25;   // lifted off: the motor is a generator
    const base = (150 + 2300 * Math.pow(sp, 0.8)) * this.pitch * dop;
    glide(ctx, n.w1.frequency, base, 0.06); glide(ctx, n.w2.frequency, base * 2.02, 0.06); glide(ctx, n.w3.frequency, base * 6.01, 0.06); glide(ctx, n.w3F.frequency, clamp(base * 6, 900, 7000), 0.08);
    glide(ctx, n.whine.gain, clamp(sp * 8) * (0.04 + 0.34 * th + 0.14 * lift) + 0.1 * th * clamp(1 - sp * 6), 0.08);
    glide(ctx, n.humG.gain, clamp(sp * 40) * clamp(1 - sp * 7) * 0.09, 0.2); glide(ctx, n.hum1.frequency, 392 * (1 + sp * 2.2), 0.2); glide(ctx, n.hum2.frequency, 494 * (1 + sp * 2.2), 0.2);
    const road = pos ? clamp(Math.abs(num(state.speed, 0)) / 32) : sp * 0.5; glide(ctx, n.windG.gain, road * (0.3 + 0.9 * road) * 0.5, 0.15); glide(ctx, n.windF.frequency, (380 + 900 * road) * dop, 0.15);
    glide(ctx, n.out.gain, (pos ? 0.2 * clamp(num(state.level, 1)) : 0.24), 0.09);
  }
  dispose() {
    if (this.disposed) return; this.disposed = true; if (!this.built) return;
    const t = this.e.ctx.currentTime; this.n.out.gain.cancelScheduledValues(t); this.n.out.gain.setTargetAtTime(0, t, 0.04);
    this.n.w1.onended = () => { for (const node of this.all) node.disconnect(); this.panner?.disconnect(); };
    for (const s of [this.n.w1, this.n.w2, this.n.w3, this.n.hum1, this.n.hum2, this.n.noise]) s.stop(t + 0.3);
    this.e._engines.delete(this);
  }
}

// ---------------------------------------------------------------------------
// Two-tone hi-lo siren
// ---------------------------------------------------------------------------
class Siren {
  constructor(engine, position) {
    this.e = engine;
    this.pos = { x: num(position?.x, 0), y: num(position?.y, 0), z: num(position?.z, 0) };
    this.active = false;
    this.built = false;
    this.disposed = false;
  }

  _build() {
    const ctx = this.e.ctx;
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const f = (type, freq, q) => {
      const n = ctx.createBiquadFilter();
      n.type = type; n.frequency.value = freq; n.Q.value = q;
      return n;
    };
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = rand(0.88, 0.94);
    const soften = f('lowpass', 14, 0.5);
    const depth = g(68);
    const a = ctx.createOscillator(), b = ctx.createOscillator();
    a.type = 'sawtooth'; b.type = 'square';
    a.frequency.value = b.frequency.value = 515;
    b.detune.value = 6;
    lfo.connect(soften).connect(depth);
    depth.connect(a.frequency);
    depth.connect(b.frequency);
    const ag = g(0.5), bg = g(0.22);
    const peak = f('peaking', 1250, 1.1);
    peak.gain.value = 8;
    const lp = f('lowpass', 2900, 0.7);
    const out = g(0);
    const panner = makePanner(ctx);
    placePanner(ctx, panner, this.pos, false);
    a.connect(ag).connect(peak);
    b.connect(bg).connect(peak);
    peak.connect(lp).connect(out).connect(panner).connect(this.e.bus.sfx);
    for (const o of [lfo, a, b]) o.start();
    this.n = { lfo, a, b, out, panner };
    this.all = [lfo, soften, depth, a, b, ag, bg, peak, lp, out, panner];
    this.built = true;
    this.e._sirens.add(this);
  }

  _apply() {
    if (this.disposed || !this.e.ready) return;
    if (!this.built) {
      if (!this.active) return;
      this._build();
    }
    glide(this.e.ctx, this.n.out.gain, this.active ? 0.34 : 0, this.active ? 0.12 : 0.18);
  }

  setPosition(pos) {
    if (!pos || this.disposed) return;
    this.pos.x = num(pos.x, 0); this.pos.y = num(pos.y, 0); this.pos.z = num(pos.z, 0);
    if (this.built) placePanner(this.e.ctx, this.n.panner, this.pos, true);
    else this._apply();
  }

  setActive(on) {
    this.active = !!on;
    this._apply();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (!this.built) return;
    const t = this.e.ctx.currentTime;
    this.n.out.gain.cancelScheduledValues(t);
    this.n.out.gain.setTargetAtTime(0, t, 0.05);
    this.n.a.onended = () => { for (const node of this.all) node.disconnect(); };
    for (const o of [this.n.lfo, this.n.a, this.n.b]) o.stop(t + 0.35);
    this.e._sirens.delete(this);
  }
}

// ---------------------------------------------------------------------------
// Generative music
// ---------------------------------------------------------------------------
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
// Scale degree -> MIDI note.
const deg = (root, mode, d) => root + mode[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);

// A wandering phrase: mostly steps, a few leaps, rests, ending on a chord tone.
// Returns [{at, len, d}] in sequencer steps.
function phrase(rng, steps, lengths, start, chordDeg, restChance) {
  const notes = [];
  let at = 0, d = start;
  while (at < steps) {
    const len = Math.min(lengths[(rng() * lengths.length) | 0], steps - at);
    const r = rng();
    d += r < 0.34 ? 1 : r < 0.68 ? -1 : r < 0.78 ? 2 : r < 0.88 ? -2 : r < 0.94 ? 4 : 0;
    if (d > 11) d -= 3;
    if (d < 1) d += 3;
    if (rng() >= restChance || at === 0) notes.push({ at, len, d });
    at += len;
  }
  const last = notes[notes.length - 1];
  const tones = [chordDeg, chordDeg + 2, chordDeg + 4, chordDeg + 7, chordDeg + 9];
  last.d = tones.reduce((best, c) => (Math.abs(c - last.d) < Math.abs(best - last.d) ? c : best), tones[0]);
  return notes;
}

const TRACKS = {
  // Relaxed 6/8 in D dorian: harp arpeggios, soft pad, occasional low whistle.
  explore: {
    step: 0.29, bar: 6, level: 0.8,
    onBar(m, t, bar) {
      const sec = Math.floor(bar / 8), i = bar % 8;
      if (i === 0) {
        m.prog = [[0, 6, 0, 3], [0, 4, 6, 3], [2, 6, 3, 0], [0, 2, 6, 0]][(m.rng() * 4) | 0];
        m.style = sec === 0 ? 1 : (m.rng() * 4) | 0; // 0 breathing, 1 harp, 2-3 harp + whistle
      }
      const chord = m.prog[Math.floor(i / 2) % 4];
      const dur = m.def.step * 6;
      if (i % 2 === 0) {
        m.inst.pad(t, [deg(50, DORIAN, chord), deg(50, DORIAN, chord + 4)], dur * 2, 0.05);
        m.inst.bass(t, deg(38, DORIAN, chord), dur * 1.4, 0.13);
      }
      if (m.style > 0) {
        const shapes = [[0, 4, 7, 9, 7, 4], [0, 4, 7, -1, 9, -1], [0, -1, 4, 7, -1, 9], [0, 7, -1, 4, -1, -1]];
        const shape = shapes[(m.rng() * shapes.length) | 0];
        shape.forEach((off, k) => {
          if (off >= 0 && m.rng() > 0.08) m.inst.harp(t + k * m.def.step, deg(50, DORIAN, chord + off), k === 0 ? 0.2 : 0.12, k / 6 - 0.4);
        });
      } else if (i % 2 === 1) {
        m.inst.harp(t + m.def.step * 3, deg(62, DORIAN, chord + 4), 0.1, 0.2);
      }
      if (m.style >= 2 && i % 2 === 0 && i < 6) {
        for (const n of phrase(m.rng, 10, [1, 2, 2, 3, 3], chord + 4, chord, 0.16)) {
          m.inst.whistle(t + n.at * m.def.step, deg(62, DORIAN, n.d), n.len * m.def.step * 0.95, 0.075, m.rng() < 0.2);
        }
      }
    },
  },
  // Slow 3/4 air. The motif is generated once from a fixed seed so it is recognisable: A A' B A.
  menu: {
    step: 0.46, bar: 6, level: 0.95,
    onBar(m, t, bar) {
      const s = m.def.step;
      if (!m.motif) {
        const r = seeded(20261);
        const a = [phrase(r, 12, [2, 3, 4, 1], 4, 0, 0.04), phrase(r, 12, [2, 4, 6], 5, 4, 0.04)];
        const b = [phrase(r, 12, [2, 3, 4], 9, 2, 0.04), phrase(r, 12, [3, 3, 6], 7, 0, 0)];
        m.motif = [a[0], a[1], b[0], b[1]];
      }
      const chords = [0, 5, 2, 6, 0, 5, 6, 0];
      const i = bar % 8, chord = chords[i];
      m.inst.pad(t, [deg(45, AEOLIAN, chord), deg(57, AEOLIAN, chord + 2), deg(57, AEOLIAN, chord + 4)], s * 6, 0.042);
      m.inst.bass(t, deg(33, AEOLIAN, chord), s * 5.5, 0.14);
      [0, 4, 7, 9].forEach((off, k) => m.inst.harp(t + k * 0.09, deg(57, AEOLIAN, chord + off), 0.14, k / 4 - 0.3));
      m.inst.harp(t + s * 4, deg(57, AEOLIAN, chord + 7), 0.08, 0.35);
      const loop = Math.floor(bar / 8);
      if (i % 2 === 0 && loop % 3 !== 2) {
        const which = [0, 0, 1, 0][Math.floor(i / 2)];
        const notes = which === 0 ? m.motif[i === 2 ? 1 : 0] : m.motif[2 + (loop % 2)];
        for (const n of notes) {
          m.inst.whistle(t + n.at * s, deg(69, AEOLIAN, n.d), n.len * s * 0.96, 0.085, n.len >= 3 && n.at > 0);
        }
      }
      if (i === 0) m.inst.drum(t, 'deep', 0.2);
    },
  },
  // Tense driving pulse in D dorian, 4/4 in sixteenths.
  mission: {
    step: 60 / 112 / 4, bar: 16, level: 0.8,
    onBar(m, t, bar) {
      const s = m.def.step, i = bar % 8;
      const chord = [0, 0, -2, -2, 0, 0, -1, 3][i];
      if (bar % 8 === 0) m.cell = [0, 4, 7, 4, m.rng() < 0.5 ? 8 : 6, 4, 2, 4];
      if (i % 2 === 0) m.inst.pad(t, [deg(50, DORIAN, chord), deg(50, DORIAN, chord + 4), deg(62, DORIAN, chord + 1)], s * 32, 0.035);
      for (let k = 0; k < 16; k++) {
        const at = t + k * s;
        if (k % 2 === 0) m.inst.bass(at, deg(38, DORIAN, chord), s * 1.6, k % 4 === 0 ? 0.2 : 0.13);
        if (bar > 1) {
          if (k === 0 || k === 8 || (k === 14 && i % 2)) m.inst.drum(at, 'kick', 0.4);
          if (k === 4 || k === 12) m.inst.drum(at, 'bodhran', 0.22);
          if (k % 2 === 1) m.inst.drum(at, 'shaker', 0.07);
          if (i === 7 && k >= 12) m.inst.drum(at, 'bodhran', 0.12 + (k - 12) * 0.05);
        }
        if (k % 2 === 0 || m.rng() < 0.2) m.inst.harp(at, deg(62, DORIAN, chord + m.cell[(k >> 1) % 8]), k % 4 === 0 ? 0.11 : 0.065, k % 4 < 2 ? -0.3 : 0.3, 0.35);
      }
      if (bar > 3 && i % 4 === 2) m.inst.whistle(t, deg(62, DORIAN, chord + 7 + ((m.rng() * 3) | 0)), s * 22, 0.055, true);
    },
  },
  // Fast 12/8 in A minor: bodhran and bass forward, fiddle-like bursts.
  chase: {
    step: 0.13, bar: 12, level: 0.85,
    onBar(m, t, bar) {
      const s = m.def.step, i = bar % 8;
      const chord = [0, 0, 5, 6, 0, 0, 3, 4][i];
      for (let k = 0; k < 12; k++) {
        const at = t + k * s;
        const beat = k % 3 === 0;
        if (k % 6 === 0) m.inst.drum(at, 'kick', 0.5);
        if (k % 6 === 3) m.inst.drum(at, 'snare', 0.25);
        m.inst.drum(at, 'bodhran', beat ? 0.24 : 0.09);
        if (beat || k % 3 === 2) m.inst.bass(at, deg(33, AEOLIAN, chord + (k === 11 ? 4 : 0)), s * (beat ? 1.7 : 0.9), 0.24);
        if (i === 7 && k >= 6) m.inst.drum(at, 'snare', 0.05 + (k - 6) * 0.03);
      }
      if (i % 2 === 0) m.inst.stab(t, [deg(57, AEOLIAN, chord), deg(57, AEOLIAN, chord + 4)], s * 2.4, 0.07);
      if (i % 4 === 2) m.inst.stab(t + s * 6, [deg(57, AEOLIAN, chord + 2), deg(57, AEOLIAN, chord + 7)], s * 2, 0.055);
      if (bar >= 2 && (bar % 16) < 12) {
        if (i % 2 === 0) m.riff = phrase(m.rng, 12, [1, 1, 1, 2, 3], chord + 7, chord, 0.08);
        for (const n of m.riff) m.inst.fiddle(t + n.at * s, deg(57, AEOLIAN, n.d), n.len * s * 0.9, 0.06);
      }
    },
  },
};

class Instruments {
  constructor(engine, out, wet) {
    this.e = engine;
    this.ctx = engine.ctx;
    this.out = out;
    this.wet = wet;
  }

  // Creates gain (+ optional pan) feeding the track; returns [input, cleanupNodes].
  _chain(pan, send) {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    const nodes = [g];
    let tail = g;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p);
      nodes.push(p);
      tail = p;
    }
    tail.connect(this.out);
    if (send) {
      const w = this.ctx.createGain();
      w.gain.value = send;
      tail.connect(w);
      w.connect(this.wet);
      nodes.push(w);
    }
    return [g, nodes];
  }

  _play(sources, nodes, t, stop) {
    for (const s of sources) { s.start(t); s.stop(stop); }
    sources[0].onended = () => { for (const n of [...sources, ...nodes]) n.disconnect(); };
  }

  _osc(type, freq, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    return o;
  }

  _lp(freq, dest, q = 0.6) {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  harp(t, midi, vel, pan = 0, length = 1.8) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.e._pluck(midi);
    const [g, nodes] = this._chain(pan, 0.3);
    g.gain.setValueAtTime(vel * 2, t);
    g.gain.setTargetAtTime(0, t + length * 0.6, length * 0.15);
    src.connect(g);
    this._play([src], nodes, t, t + Math.min(length * 1.3, src.buffer.duration));
  }

  pad(t, midis, dur, vel) {
    const [g, nodes] = this._chain(0, 0.35);
    const lp = this._lp(820, g);
    const oscs = [];
    for (const m of midis) {
      for (const d of [-8, 8]) {
        const o = this._osc('sawtooth', mtof(m), d);
        o.connect(lp);
        oscs.push(o);
      }
    }
    const atk = Math.min(dur * 0.35, 1.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + atk);
    g.gain.setValueAtTime(vel, t + dur * 0.85);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.7);
    this._play(oscs, [...nodes, lp], t, t + dur + 0.75);
  }

  bass(t, midi, dur, vel) {
    const [g, nodes] = this._chain(0, 0);
    const lp = this._lp(420, g);
    const a = this._osc('sine', mtof(midi)), b = this._osc('triangle', mtof(midi + 12));
    const bg = this.ctx.createGain();
    bg.gain.value = 0.35;
    a.connect(lp);
    b.connect(bg).connect(lp);
    envelope(g.gain, t, vel, 0.012, dur, dur * 0.35);
    this._play([a, b], [...nodes, lp, bg], t, t + dur + 0.05);
  }

  whistle(t, midi, dur, vel, ornament) {
    const [g, nodes] = this._chain(0.15, 0.45);
    const f = mtof(midi);
    const a = this._osc('sine', f), b = this._osc('sine', f * 2), c = this._osc('sine', f * 3);
    const bg = this.ctx.createGain(), cg = this.ctx.createGain();
    bg.gain.value = 0.18; cg.gain.value = 0.06;
    a.connect(g);
    b.connect(bg).connect(g);
    c.connect(cg).connect(g);
    const vib = this._osc('sine', 5.2), vibG = this.ctx.createGain();
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.linearRampToValueAtTime(f * 0.009, t + Math.min(dur, 0.8));
    vib.connect(vibG);
    vibG.connect(a.frequency);
    if (ornament) { // a quick "cut" grace note from above
      for (const [o, h] of [[a, 1], [b, 2], [c, 3]]) {
        o.frequency.setValueAtTime(f * h * 1.122, t);
        o.frequency.setValueAtTime(f * h, t + 0.05);
      }
    }
    const breath = this.ctx.createBufferSource();
    breath.buffer = this.e.buffers.white;
    breath.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = Math.min(f * 2, 8000); bp.Q.value = 3;
    const brG = this.ctx.createGain();
    brG.gain.value = 0.16;
    breath.connect(bp).connect(brG).connect(g);
    const atk = Math.min(0.07, dur * 0.3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + atk);
    g.gain.linearRampToValueAtTime(vel * 0.8, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.08);
    this._play([a, b, c, vib, breath], [...nodes, bg, cg, vibG, bp, brG], t, t + dur + 0.1);
  }

  fiddle(t, midi, dur, vel) {
    const [g, nodes] = this._chain(-0.2, 0.2);
    const lp = this._lp(2600, g, 1.4);
    const a = this._osc('sawtooth', mtof(midi), -5), b = this._osc('sawtooth', mtof(midi), 6);
    a.connect(lp); b.connect(lp);
    envelope(g.gain, t, vel, 0.015, dur, dur * 0.6);
    this._play([a, b], [...nodes, lp], t, t + dur + 0.05);
  }

  stab(t, midis, dur, vel) {
    const [g, nodes] = this._chain(0.25, 0.3);
    const lp = this._lp(1800, g, 1);
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(600, t + dur);
    const oscs = [];
    for (const m of midis) {
      for (const d of [-10, 10]) {
        const o = this._osc('sawtooth', mtof(m), d);
        o.connect(lp);
        oscs.push(o);
      }
    }
    envelope(g.gain, t, vel, 0.012, dur, dur * 0.3);
    this._play(oscs, [...nodes, lp], t, t + dur + 0.05);
  }

  drum(t, kind, vel) {
    const [g, nodes] = this._chain(kind === 'shaker' ? 0.35 : kind === 'bodhran' ? -0.2 : 0, kind === 'kick' ? 0 : 0.12);
    g.gain.value = 1;
    const sources = [];
    const extra = [];
    const tone = (f, to, dur, level) => {
      const o = this._osc('sine', f);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(to, t + dur);
      const eg = this.ctx.createGain();
      envelope(eg.gain, t, level, 0.003, dur);
      o.connect(eg).connect(g);
      sources.push(o); extra.push(eg);
    };
    const noise = (type, freq, dur, level) => {
      const s = this.ctx.createBufferSource();
      s.buffer = this.e.buffers.white;
      s.loop = true;
      s.loopStart = 0;
      const f = this.ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = 0.9;
      const eg = this.ctx.createGain();
      envelope(eg.gain, t, level, 0.002, dur);
      s.connect(f).connect(eg).connect(g);
      sources.push(s); extra.push(f, eg);
    };
    if (kind === 'kick') { tone(140, 44, 0.22, vel); noise('lowpass', 900, 0.03, vel * 0.3); }
    else if (kind === 'deep') { tone(85, 38, 0.9, vel); noise('lowpass', 300, 0.2, vel * 0.4); }
    else if (kind === 'bodhran') { tone(rand(120, 135), 72, 0.15, vel); noise('bandpass', 900, 0.05, vel * 0.55); }
    else if (kind === 'snare') { tone(210, 150, 0.09, vel * 0.6); noise('highpass', 1800, 0.13, vel * 0.8); }
    else noise('highpass', 6500, 0.05, vel);
    this._play(sources, [...nodes, ...extra], t, t + (kind === 'deep' ? 1 : 0.3));
  }
}

// ---------------------------------------------------------------------------
// Public engine
// ---------------------------------------------------------------------------
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this._ready = false;
    this._initPromise = null;
    this._volumes = { master: 0.8, music: 0.6, sfx: 0.9 };
    this._paused = false;
    this._track = 'none';
    this._voices = new Set();
    this._engines = new Set();
    this._sirens = new Set();
    this._waves = {};
    this._plucks = new Map();
    this._players = new Set();
    this._listener = { x: 0, y: 0, z: 0 };
    this._lastShot = new Map();
  }

  get ready() { return this._ready; }

  // Call from a user gesture. Safe to call repeatedly.
  async init() {
    if (this._ready) { await this._tryResume(); return; }
    if (!this._initPromise) {
      this._initPromise = this._init().catch((err) => {
        this._initPromise = null;
        console.warn('AudioEngine: could not start audio', err);
      });
    }
    return this._initPromise;
  }

  async _tryResume() {
    if (this.ctx?.state !== 'running') {
      // resume() can stay pending without a user gesture, so never block on it
      await Promise.race([this.ctx?.resume?.().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    }
  }

  async _init() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    await this._tryResume();
    this._makeBuffers();
    this.curveSoft = this._curve(1.6);
    this.curveHard = this._curve(3.5);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(comp);

    const g = (dest) => { const n = ctx.createGain(); n.connect(dest); return n; };
    this.bus = {};
    this.vol = {};
    this.duck = {};
    for (const name of ['sfx', 'engine', 'ambience', 'music']) {
      this.duck[name] = g(this.master);
      this.vol[name] = g(this.duck[name]);
      this.bus[name] = this.vol[name];
    }
    this.vol.ui = g(this.master);
    this.bus.ui = this.vol.ui;
    // ambience passes through a lowpass so interiors can muffle the outdoors
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 18000;
    this.muffle.Q.value = 0.5;
    this.muffle.connect(this.vol.ambience);
    this.bus.ambience = ctx.createGain();
    this.bus.ambience.connect(this.muffle);

    const reverb = (dest, seconds, level) => {
      const conv = ctx.createConvolver();
      conv.buffer = this._impulse(seconds);
      const out = ctx.createGain();
      out.gain.value = level;
      conv.connect(out).connect(dest);
      return conv;
    };
    this.reverbSfx = reverb(this.bus.sfx, 1.6, 0.7);
    this.reverbMusic = reverb(this.bus.music, 2.6, 0.8);

    this._buildLoops();
    this._ready = true;
    this.setVolumes(this._volumes);
    this.setPaused(this._paused);
    const track = this._track;
    this._track = 'none';
    this.startMusic(track);
    this._timer = setInterval(() => this._schedule(), 30);
    this._loadSamples().catch((err) => console.warn('AudioEngine: recordings did not load, using synthesis', err));
  }

  _curve(k) {
    const c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }

  _makeBuffers() {
    const ctx = this.ctx, sr = ctx.sampleRate;
    // loop buffers; the seam is crossfaded so loops never click
    const make = (seconds, fill) => {
      const len = (sr * seconds) | 0, fade = (sr * 0.05) | 0;
      const raw = new Float32Array(len + fade);
      fill(raw);
      for (let i = 0; i < fade; i++) {
        const w = i / fade;
        raw[i] = raw[i] * Math.sqrt(w) + raw[len + i] * Math.sqrt(1 - w);
      }
      const buf = ctx.createBuffer(1, len, sr);
      buf.getChannelData(0).set(raw.subarray(0, len));
      return buf;
    };
    const white = make(3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    const pink = make(4, (d) => {
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      }
    });
    const brown = make(5, (d) => {
      let v = 0;
      for (let i = 0; i < d.length; i++) {
        v = (v + (Math.random() * 2 - 1) * 0.02) / 1.02;
        d[i] = v * 3.5;
      }
    });
    // individual raindrops: short decaying resonant ticks scattered at random
    const drops = (seconds, rate, fLo, fHi, decay) => make(seconds, (d) => {
      const n = seconds * rate;
      for (let k = 0; k < n; k++) {
        const at = (Math.random() * d.length) | 0;
        const f = rand(fLo, fHi), amp = Math.pow(Math.random(), 2.5) * 0.9, tau = sr * decay * rand(0.5, 1.5);
        const len = Math.min(d.length - at, (tau * 5) | 0);
        for (let i = 0; i < len; i++) {
          d[at + i] += amp * Math.exp(-i / tau) * Math.sin((2 * Math.PI * f * i) / sr);
        }
      }
      for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i]);
    });
    this.buffers = {
      white, pink, brown,
      drops: drops(4, 260, 1800, 6500, 0.0016),
      roof: drops(4, 90, 350, 1500, 0.006),
    };
  }

  _impulse(seconds) {
    const ctx = this.ctx, len = (ctx.sampleRate * seconds) | 0;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * (0.7 - 0.55 * t);
        d[i] = lp * Math.pow(1 - t, 3) * Math.min(1, i / 400) * 0.5;
      }
    }
    return buf;
  }

  // Karplus-Strong plucked string, rendered once per note and cached.
  _pluck(midi) {
    let buf = this._plucks.get(midi);
    if (buf) return buf;
    const sr = this.ctx.sampleRate, f = mtof(midi);
    const len = (sr * 2) | 0;
    buf = this.ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = sr / f - 0.5;
    const n = Math.max(2, Math.floor(period));
    const frac = period - n;
    let prev = 0;
    for (let i = 0; i <= n; i++) {
      prev += (Math.random() * 2 - 1 - prev) * 0.45;
      d[i] = prev * 0.8;
    }
    const loss = Math.pow(0.001, 1 / (f * 2.2)); // about -60 dB after 2.2 s
    for (let i = n + 1; i < len; i++) {
      const a = d[i - n] * (1 - frac) + d[i - n - 1] * frac;
      const b = d[i - n - 1] * (1 - frac) + d[i - n - 2 < 0 ? 0 : i - n - 2] * frac;
      d[i] = loss * 0.5 * (a + b);
    }
    const fadeIn = (sr * 0.002) | 0, fadeOut = (sr * 0.05) | 0;
    for (let i = 0; i < fadeIn; i++) d[i] *= i / fadeIn;
    for (let i = 0; i < fadeOut; i++) d[len - 1 - i] *= i / fadeOut;
    this._plucks.set(midi, buf);
    return buf;
  }

  // Permanently running layers (ambience, road, skid), all silent until driven.
  _buildLoops() {
    const ctx = this.ctx;
    const layer = (kind, type, freq, q, dest, rate = 1) => {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers[kind];
      src.loop = true;
      src.playbackRate.value = rate;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(dest);
      src.start(0, rand(0, src.buffer.duration * 0.9));
      return { src, f, g };
    };
    const amb = this.bus.ambience, sfx = this.bus.sfx;
    this.loops = {
      rainHiss: layer('white', 'bandpass', 4200, 0.35, amb),
      rainBody: layer('pink', 'lowpass', 1500, 0.5, amb, 0.93),
      rainDrops: layer('drops', 'highpass', 1200, 0.5, amb),
      roof: layer('roof', 'lowpass', 2600, 0.5, amb),
      wind: layer('pink', 'bandpass', 380, 1.1, amb, 0.8),
      whistleWind: layer('white', 'bandpass', 900, 9, amb, 0.9),
      hum: layer('brown', 'lowpass', 190, 0.6, amb),
      wash: layer('pink', 'bandpass', 520, 0.55, amb, 0.7),
      rumble: layer('brown', 'lowpass', 140, 0.7, sfx, 1.1),
      tyre: layer('pink', 'bandpass', 700, 0.7, sfx),
      rush: layer('white', 'bandpass', 1300, 0.4, sfx, 0.85),
      spray: layer('white', 'highpass', 2800, 0.5, sfx, 1.07),
      squealA: layer('white', 'bandpass', 920, 28, sfx),
      squealB: layer('white', 'bandpass', 1370, 36, sfx, 0.9),
      scrub: layer('pink', 'bandpass', 1900, 1.2, sfx),
      slide: layer('white', 'bandpass', 3400, 0.7, sfx, 1.13),
    };
    // pitched, wavering component of the tyre squeal
    const tone = ctx.createOscillator(), vib = ctx.createOscillator(), vibG = ctx.createGain();
    const tf = ctx.createBiquadFilter(), tg = ctx.createGain();
    tone.type = 'sawtooth'; tone.frequency.value = 900;
    vib.frequency.value = 11; vibG.gain.value = 22;
    vib.connect(vibG).connect(tone.frequency);
    tf.type = 'bandpass'; tf.frequency.value = 1500; tf.Q.value = 2.5;
    tg.gain.value = 0;
    tone.connect(tf).connect(tg).connect(sfx);
    tone.start(); vib.start();
    this.squealTone = { osc: tone, g: tg };
    this._amb = { clock: 0, bird: 3, dog: 25, crow: 15, bell: 60, gust: 0.5, gustT: 0 };
  }

  setVolumes(v = {}) {
    for (const k of ['master', 'music', 'sfx']) {
      if (Number.isFinite(v[k])) this._volumes[k] = clamp(v[k]);
    }
    if (!this._ready) return;
    const { master, music, sfx } = this._volumes;
    glide(this.ctx, this.master.gain, master * 0.9, 0.05);
    glide(this.ctx, this.vol.music.gain, music, 0.05);
    for (const name of ['sfx', 'engine', 'ambience', 'ui']) glide(this.ctx, this.vol[name].gain, sfx, 0.05);
  }

  setPaused(paused) {
    this._paused = !!paused;
    if (!this._ready) return;
    for (const name of ['sfx', 'engine', 'ambience']) glide(this.ctx, this.duck[name].gain, this._paused ? 0 : 1, 0.09);
    glide(this.ctx, this.duck.music.gain, this._paused && this._track !== 'menu' ? 0.18 : 1, 0.15);
  }

  setListener(pos, forward, up) {
    if (!pos) return;
    const p = this._listener;
    p.x = num(pos.x, 0); p.y = num(pos.y, 0); p.z = num(pos.z, 0);
    if (!this._ready) return;
    const ctx = this.ctx, l = ctx.listener;
    const fx = num(forward?.x, 0), fy = num(forward?.y, 0), fz = num(forward?.z, -1);
    const ux = num(up?.x, 0), uy = num(up?.y, 1), uz = num(up?.z, 0);
    if (l.positionX) {
      const set = (param, v) => glide(ctx, param, v, 0.02);
      set(l.positionX, p.x); set(l.positionY, p.y); set(l.positionZ, p.z);
      set(l.forwardX, fx); set(l.forwardY, fy); set(l.forwardZ, fz);
      set(l.upX, ux); set(l.upY, uy); set(l.upZ, uz);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  update(dt, env = {}) {
    if (!this._ready) return;
    const ctx = this.ctx, L = this.loops, a = this._amb;
    const step = clamp(num(dt, 0), 0, 0.25);
    const rain = clamp(env.rain), wind = clamp(env.wind), urban = clamp(env.urban);
    const inside = clamp(env.indoorsMuffle);
    const car = !!env.inVehicle;
    const hour = ((num(env.timeOfDay, 12) % 24) + 24) % 24;
    // 0 at night, 1 in full day
    const day = clamp((hour - 5) / 2) * clamp((22 - hour) / 3);
    const dawn = Math.max(0, 1 - Math.abs(hour - 6.5) / 2);
    const set = (param, v, tc = 0.4) => glide(ctx, param, v, tc);

    a.clock += step;
    a.gustT -= step;
    if (a.gustT <= 0) { a.gustT = rand(1.5, 4.5); a.gust = Math.random(); }

    set(this.muffle.frequency, 18000 * Math.pow(0.04, Math.max(inside, car ? 0.45 : 0)), 0.25);
    const open = 1 - inside * 0.65;
    set(L.rainHiss.g.gain, Math.pow(rain, 1.3) * 0.11 * (car ? 0.55 : 1) * open);
    set(L.rainBody.g.gain, rain * 0.34 * open);
    set(L.rainDrops.g.gain, Math.min(1, rain * 2.2) * 0.2 * (car ? 0.3 : 1) * open);
    set(L.roof.g.gain, car ? Math.min(1, rain * 1.6) * 0.5 : inside * rain * 0.25, 0.25);

    const gust = wind * (0.55 + 0.9 * a.gust);
    set(L.wind.g.gain, gust * 0.3 * open, 1.3);
    set(L.wind.f.frequency, 240 + 420 * a.gust * wind, 1.6);
    set(L.whistleWind.g.gain, Math.pow(wind, 2) * a.gust * 0.035 * open, 1.5);
    set(L.whistleWind.f.frequency, 600 + 700 * a.gust, 2);

    const bustle = urban * (0.12 + 0.88 * day) * open;
    const swell = 0.8 + 0.2 * Math.sin(a.clock * 0.23) * Math.sin(a.clock * 0.097 + 1);
    set(L.hum.g.gain, bustle * 0.3 + 0.012, 1);
    set(L.wash.g.gain, bustle * 0.12 * swell, 1.2);

    // random wildlife and town life
    const dry = 1 - clamp(rain * 1.3);
    a.bird -= step;
    if (a.bird <= 0) {
      const liveliness = (day + dawn) * dry * (1 - urban * 0.75) * (1 - inside);
      if (liveliness > 0.05) this._birdsong(0.02 + 0.03 * Math.min(1, liveliness));
      a.bird = liveliness > 0.05 ? rand(0.8, 4) / (0.25 + liveliness) : 2;
    }
    const distant = (name, volume) => this._spawn(name, { volume: volume * (1 - inside * 0.7) }, this.bus.ambience, rand(-0.8, 0.8), 0.3);
    a.dog -= step;
    if (a.dog <= 0) { distant('dog_bark', 0.07); a.dog = rand(35, 100); }
    a.crow -= step;
    if (a.crow <= 0) {
      if (day > 0.5 && dry > 0.3) distant('crow', 0.08 * (1 - urban * 0.5));
      a.crow = rand(20, 60);
    }
    a.bell -= step;
    if (a.bell <= 0) {
      if (day > 0.3 && urban > 0.3) {
        const tolls = 2 + ((Math.random() * 4) | 0);
        for (let i = 0; i < tolls; i++) this._spawn('bell', { volume: 0.09 * urban, pitch: 1 }, this.bus.ambience, -0.3, 0.3, i * 1.9);
      }
      a.bell = rand(150, 320);
    }
  }

  _birdsong(level) {
    let dest = this.bus.ambience, pan = null;
    if (this.ctx.createStereoPanner) {
      pan = this.ctx.createStereoPanner();
      pan.pan.value = rand(-0.9, 0.9);
      pan.connect(dest);
      dest = pan;
    }
    const v = new Voice(this, dest, 1);
    if (pan) v.keep(pan);
    this._admit(v, level);
    const t = this.ctx.currentTime + 0.02;
    const species = (Math.random() * 3) | 0;
    const base = rand(2600, 4200);
    let at = t;
    const count = species === 2 ? 2 : 3 + ((Math.random() * 6) | 0);
    for (let i = 0; i < count; i++) {
      if (species === 0) { // quick descending chirps
        v.tone(at, { f: base * rand(1.05, 1.3), to: base * rand(0.75, 0.95), dur: 0.07, a: 0.012, gain: level });
        at += rand(0.08, 0.14);
      } else if (species === 1) { // warble
        v.tone(at, { f: base * rand(0.8, 1.35), to: base * rand(0.8, 1.35), dur: 0.1, a: 0.02, gain: level * 0.8 });
        at += rand(0.09, 0.19);
      } else { // two-note call
        v.tone(at, { f: base * (i ? 0.72 : 0.9), dur: 0.22, a: 0.04, hold: 0.08, gain: level });
        at += 0.3;
      }
    }
  }

  createEngine(profile) { return profile?.type === 'electric' ? new ElectricSound(this, profile) : new EngineSound(this, profile); }

  createSiren(position) { return new Siren(this, position); }

  // Recordings of real engines, a door, a horn and tyres (docs/ASSET_REGISTER.md). Until they arrive everything is synthesised.
  async _loadSamples() {
    const base = 'assets/audio/engines/', J = await (await fetch(base + 'engines.json')).json(), get = async (f) => this.ctx.decodeAudioData(await (await fetch(base + f)).arrayBuffer());
    const sets = {}, shots = {}; await Promise.all([...Object.entries(J.sets).map(async ([k, s]) => { sets[k] = await Promise.all(s.loops.map(async (l) => ({ hz: l.hz, load: l.load, buffer: await get(l.file) }))); }), ...Object.entries(J.oneshots).map(async ([k, f]) => { shots[k] = await get(f); })]);
    const top = sets.petrol4.find((l) => l.load === 'on' && l.hz > 200); if (top) sets.diesel.push({ ...top, trim: 0.45, load: 'off' });   /* nothing was recorded of the diesel at high revs, so a petrol loop fills in the top */
    for (const k in sets) sets[k].sort((a, b) => a.hz - b.hz);
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = shots.skid; src.loop = true; g.gain.value = 0; src.connect(g).connect(this.bus.sfx); src.start(); this.skidRec = { src, g };
    this.samples = { sets, shots };
  }

  setSkid(amount, wet = 0) {
    if (!this._ready) return;
    const ctx = this.ctx, L = this.loops;
    const s = clamp(amount), w = clamp(wet), dry = 1 - w;
    const on = Math.pow(s, 1.4);
    const rec = this.skidRec, q = rec ? 0.2 : 1; if (rec) { glide(ctx, rec.g.gain, on * dry * 0.5, 0.05); glide(ctx, rec.src.playbackRate, 0.88 + 0.18 * s, 0.1); }
    glide(ctx, L.squealA.g.gain, on * dry * 3 * q, 0.05);
    glide(ctx, L.squealB.g.gain, on * s * dry * 2.2 * q, 0.05);
    glide(ctx, this.squealTone.g.gain, on * dry * 0.045 * q, 0.05);
    glide(ctx, this.squealTone.osc.frequency, 820 + 200 * s, 0.12);
    glide(ctx, L.squealA.f.frequency, 840 + 200 * s, 0.12);
    glide(ctx, L.scrub.g.gain, s * (0.22 - 0.1 * w), 0.05);
    glide(ctx, L.slide.g.gain, s * w * 0.28, 0.06);
  }

  setRoadNoise(speed, wet = 0) {
    if (!this._ready) return;
    const ctx = this.ctx, L = this.loops;
    const v = clamp(Math.abs(num(speed, 0)) / 45), w = clamp(wet);
    const roll = clamp(v * 3);
    glide(ctx, L.rumble.g.gain, roll * (0.08 + 0.28 * v), 0.12);
    glide(ctx, L.tyre.g.gain, roll * (0.03 + 0.2 * v), 0.12);
    glide(ctx, L.tyre.f.frequency, 450 + 900 * v, 0.2);
    glide(ctx, L.rush.g.gain, v * v * 0.2, 0.2);
    glide(ctx, L.rush.f.frequency, 700 + 1400 * v, 0.2);
    glide(ctx, L.spray.g.gain, roll * w * (0.03 + 0.14 * v), 0.15);
  }

  _dropVoice(v) { this._voices.delete(v); }

  // Keep the voice count bounded: drop the quietest, oldest first.
  _admit(voice, priority) {
    voice.priority = priority;
    this._voices.add(voice);
    while (this._voices.size > MAX_VOICES) {
      let worst = null, score = Infinity;
      const now = this.ctx.currentTime;
      for (const v of this._voices) {
        if (v === voice) continue;
        const s = v.priority / (1 + Math.max(0, now - v.born) * 0.4);
        if (s < score) { score = s; worst = v; }
      }
      worst.kill();
    }
  }

  _spawn(name, opts, dest, pan = 0, wet = 0, delay = 0) {
    const recipe = SHOTS[name];
    const volume = clamp(num(opts.volume, 1), 0, 2);
    if (volume <= 0) return;
    const ctx = this.ctx;
    let target = dest, panner = null, stereo = null, priority = volume;
    if (opts.position) {
      const p = opts.position, l = this._listener;
      const dist = Math.hypot(num(p.x, 0) - l.x, num(p.y, 0) - l.y, num(p.z, 0) - l.z);
      if (dist > (FAR_SHOTS.has(name) ? MAX_DIST * 4 : MAX_DIST * 1.6)) return;
      priority = volume * REF_DIST / (REF_DIST + ROLLOFF * Math.max(0, Math.min(dist, MAX_DIST) - REF_DIST));
      panner = makePanner(ctx);
      placePanner(ctx, panner, p, false);
      panner.connect(dest);
      target = panner;
    } else if (pan && ctx.createStereoPanner) {
      stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      stereo.connect(dest);
      target = stereo;
    }
    const voice = new Voice(this, target, volume);
    if (panner) voice.keep(panner);
    if (stereo) voice.keep(stereo);
    this._admit(voice, priority);
    const jitter = recipe.noJitter ? rand(0.98, 1.02) : UI_SHOTS.has(name) ? 1 : rand(0.95, 1.055);
    let pitch = num(opts.pitch, 1);
    if ((name === 'npc_gasp' || name === 'npc_shout') && !Number.isFinite(opts.pitch)) pitch = pick([0.75, 0.85, 1.3, 1.45]);
    let variant = (Math.random() * 3) | 0;
    if (variant === this._lastShot.get(name)) variant = (variant + 1) % 3;
    this._lastShot.set(name, variant);
    recipe(voice, ctx.currentTime + 0.005 + delay, clamp(pitch, 0.25, 4) * jitter, variant, opts);
    if (wet) voice.send(wet);
    if (!voice.pending) voice.dispose();
  }

  playOneShot(name, opts = {}) {
    if (!this._ready || !Object.prototype.hasOwnProperty.call(SHOTS, name)) return;
    const o = opts || {};
    const bus = UI_SHOTS.has(name) && !o.position ? this.bus.ui : this.bus.sfx;
    this._spawn(name, o, bus);
  }

  startMusic(track) {
    if (track !== 'none' && !TRACKS[track]) return;
    if (!this._ready) { this._track = track; return; }
    if (track === this._track) return;
    this._track = track;
    const ctx = this.ctx, now = ctx.currentTime;
    for (const m of this._players) {
      if (m.stopAt) continue;
      m.stopAt = now + 2.2;
      m.out.gain.cancelScheduledValues(now);
      m.out.gain.setTargetAtTime(0, now, 0.5);
      m.wet.gain.cancelScheduledValues(now);
      m.wet.gain.setTargetAtTime(0, now, 0.5);
    }
    this.setPaused(this._paused);
    if (track === 'none') return;
    const def = TRACKS[track];
    const out = ctx.createGain(), wet = ctx.createGain();
    out.gain.value = wet.gain.value = 0;
    out.gain.setValueAtTime(0, now);
    wet.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(def.level, now + 2);
    wet.gain.linearRampToValueAtTime(def.level, now + 2);
    out.connect(this.bus.music);
    wet.connect(this.reverbMusic);
    this._players.add({
      def, out, wet,
      inst: new Instruments(this, out, wet),
      rng: seeded((Math.random() * 1e9) | 0),
      bar: 0, next: now + 0.08, stopAt: 0,
    });
    this._schedule();
  }

  // Lookahead scheduler: queues whole bars shortly before they are due.
  _schedule() {
    if (!this._ready || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const ahead = globalThis.document?.hidden ? 1.6 : 0.25;
    for (const m of this._players) {
      if (m.stopAt && now > m.stopAt) {
        if (now > m.stopAt + 3) { // let queued notes ring out first
          m.out.disconnect();
          m.wet.disconnect();
          this._players.delete(m);
        }
        continue;
      }
      if (m.next < now - 0.1) m.next = now + 0.05;
      while (m.next < now + ahead) {
        m.def.onBar(m, m.next, m.bar);
        m.bar++;
        m.next += m.def.step * m.def.bar;
      }
    }
  }

  suspend() {
    if (this._ready) this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this._ready) this.ctx.resume().catch(() => {});
  }
}
