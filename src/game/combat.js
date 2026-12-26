// The player's fighting: fists, hurley and three fictional firearms. Non-graphic: people are knocked down or out.
import * as THREE from 'three';
import { clamp, damp, angleDiff } from '../core/util.js';
import { GROUPS } from '../physics/physics.js';
import { WEAPONS, WEAPON_ORDER, weaponMesh, Tracers, Balls } from './weapons.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Combat {
  constructor(game) { this.game = game; this.tracers = new Tracers(game.scene); this.balls = new Balls(game); this.meshes = {}; this._ballHit = (b, dx, dy, dz, d, sp) => this.ballHit(b, dx, dy, dz, d, sp); this._ballRest = b => { if (!b.w || b.w.thrown) this.game.pickups?.spawn('sliotar', b.x, b.z, 1, 0, 0, true); }; this.reset(null); }
  reset(data) {
    this.owned = { fists: true }; this.ammo = {}; for (const id of WEAPON_ORDER) { const W = WEAPONS[id]; if (!W.melee) this.ammo[id] = { clip: 0, reserve: 0 }; } this.balls?.clear();
    if (data) { for (const id of data.owned || []) if (WEAPONS[id]) this.owned[id] = true; for (const id in data.ammo || {}) if (this.ammo[id]) { this.ammo[id].clip = data.ammo[id][0] | 0; this.ammo[id].reserve = data.ammo[id][1] | 0; } }
    this.current = data && this.owned[data.current] ? data.current : 'fists'; this.cool = 0; this.facingLock = 0; this.hitMarker = 0; this.reloadT = 0; this.hitT = -1; this.punch = 0; this.shown = null; this.wheel = false; this.crimeT = 0; this.alarmT = 0; this.aimT = 0; this.kick = 0; this.wheelUsed = false; this.game.timeScale = 1; this.sync();
  }
  serialize() { const ammo = {}; for (const id in this.ammo) ammo[id] = [this.ammo[id].clip, this.ammo[id].reserve]; return { owned: Object.keys(this.owned), ammo, current: this.current }; }
  get weapon() { return WEAPONS[this.current]; }
  has(id) { return !!this.owned[id]; }
  canAim() { return !this.weapon.melee; }
  give(id, rounds = 0, quiet = false) { const W = WEAPONS[id]; if (!W) return; const fresh = !this.owned[id]; this.owned[id] = true; if (W.thrown) { const a = this.ammo[id]; a.clip = Math.min(W.clip, a.clip + (rounds || W.clip)); a.reserve = 0; } else if (!W.melee) { const a = this.ammo[id]; if (fresh) { a.clip = W.clip; rounds = Math.max(0, rounds - W.clip); } a.reserve = Math.min(999, a.reserve + rounds); } if (fresh && !quiet) this.select(id); }
  take(id) { if (id === 'fists') return; delete this.owned[id]; if (this.current === id) this.select('fists'); }
  confiscate() { for (const id of WEAPON_ORDER) if (!WEAPONS[id].melee && !WEAPONS[id].thrown && !WEAPONS[id].endless) { delete this.owned[id]; this.ammo[id].clip = 0; this.ammo[id].reserve = 0; } if (!this.owned[this.current]) this.select('fists'); }
  select(id) { if (!this.owned[id] || id === this.current) return; this.current = id; this.reloadT = 0; this.cool = 0.25; this.sync(); this.game.audio.playOneShot('pickup', { volume: 0.35 }); }
  cycle(dir) { const have = WEAPON_ORDER.filter(id => this.owned[id]); const i = have.indexOf(this.current); this.select(have[(i + dir + have.length) % have.length]); }
  list() { return WEAPON_ORDER.map(id => ({ id, name: WEAPONS[id].name, owned: !!this.owned[id], melee: !!WEAPONS[id].melee, thrown: !!WEAPONS[id].thrown, endless: !!WEAPONS[id].endless, clip: this.ammo[id]?.clip || 0, reserve: this.ammo[id]?.reserve || 0 })); }
  hudWeapon() { const W = this.weapon, a = this.ammo[W.id]; return { id: W.id, name: W.name, melee: !!W.melee, thrown: !!W.thrown, endless: !!W.endless, clip: a ? a.clip : 0, reserve: a ? a.reserve : 0 }; }
  // put the current weapon's model in the player's hand
  sync() {
    const p = this.game.player; if (!p) return; const want = p.state === 'driving' || p.state === 'entering' || p.state === 'dead' || this.game.kidA?.carrying ? null : this.current;   /* hands are full while KidA is carried */ if (this.shown === want && this.shownChar === p.char) return;
    if (this.mesh) { this.mesh.parent?.remove(this.mesh); this.mesh = null; } this.shown = want; this.shownChar = p.char;
    if (want && want !== 'fists') { this.mesh = this.meshes[want] || (this.meshes[want] = weaponMesh(want)); p.char.handR.add(this.mesh); }
  }

  update(dt) {
    const g = this.game, p = g.player, I = g.input, c = p.char, W = this.weapon; this.tracers.update(dt); this.balls.update(dt, this._ballHit, this._ballRest); this.cool -= dt; this.facingLock -= dt; this.hitMarker -= dt; this.crimeT -= dt; this.alarmT -= dt; this.sync();
    // weapon wheel (hold Tab), number keys and scroll
    const foot = p.state === 'foot' && p.control && !g.kidA?.carrying;
    if (I.keys.has('Tab') && foot && !g.dialogue?.blocking && !g.ui.isMenuOpen()) { if (!this.wheel) { this.wheel = true; this.wheelUsed = true; g.timeScale = 0.12; g.ui.hideHint?.(); g.ui.showWeaponWheel(this.list(), this.current); } }
    if (this.wheel && (!I.keys.has('Tab') || !foot)) { this.wheel = false; g.timeScale = 1; g.ui.hideWeaponWheel(); }
    if (g.inputBlocked || !foot) { c.aim = damp(c.aim, 0, 12, dt); if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.land(); } return; }
    for (let i = 0; i < WEAPON_ORDER.length; i++) if (I.pressed('Digit' + (i + 1))) this.select(WEAPON_ORDER[i]); if (I.wheel) this.cycle(Math.sign(I.wheel));
    const aiming = p.aiming && !W.melee && !W.thrown; c.aim = damp(c.aim, aiming || (!W.melee && this.facingLock > 0) ? 1 : 0, 14, dt); c.aimPitch = g.cam.pitch; c.twoHand = W.twoHand ? 1 : 0;
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.land(); }
    if (W.melee) { if (I.mousePressed(0) && this.cool <= 0) this.swing(); return; }
    const a = this.ammo[W.id];
    if (W.thrown) { if (I.mousePressed(0) && this.cool <= 0) { if (a.clip > 0) this.swing(); else { g.audio.playOneShot('empty_click', { volume: 0.5 }); this.cool = 0.3; g.ui.hint?.('', 'Out of sliotars. Pick them up where they land.', 3); } } return; }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { const n = W.endless ? W.clip - a.clip : Math.min(W.clip - a.clip, a.reserve); a.clip += n; if (!W.endless) a.reserve -= n; } return; }
    if (I.pressed('KeyR') && a.clip < W.clip && (a.reserve > 0 || W.endless)) { this.reload(); return; }
    const trig = W.auto ? I.mouseDown(0) : I.mousePressed(0);
    if (trig && this.cool <= 0) { if (a.clip > 0) { if (W.launch) this.lob(aiming); else this.fire(aiming); } else if (a.reserve > 0 || W.endless) this.reload(); else if (I.mousePressed(0)) { g.audio.playOneShot('empty_click', { volume: 0.6 }); this.cool = 0.25; } }
    // pointing a gun at someone frightens them
    if (aiming) { this.aimT -= dt; if (this.aimT <= 0) { this.aimT = 0.4; const cam = g.camera; cam.getWorldDirection(_d); const h = g.peds?.raycast(cam.position.x, cam.position.y, cam.position.z, _d.x, _d.y, _d.z, 30); if (h) { g.peds.alarm(h.ped.x, h.ped.z, 5, 'aim'); if (this.crimeT <= 0 && !W.launch) { this.crimeT = 3; g.onCrime?.('brandish', h.ped, 0.4); } } } }
  }
  reload() { const W = this.weapon; this.reloadT = W.reload; this.game.player.char.play('reload', W.reload); this.game.audio.playOneShot('reload', { volume: 0.6 }); }
  swing() {
    const g = this.game, p = g.player, W = this.weapon; if (p.stamina < 4) return; if (W.thrown) p.facing = g.cam.yaw; p.stamina -= W.id === 'hurley' ? 7 : 4; const anim = W.anims[this.punch++ % W.anims.length]; p.char.play(anim, W.animT); this.hitT = W.animT * 0.42; this.cool = W.rate; this.facingLock = 0.5; g.audio.playOneShot('punch_swing', { volume: 0.5 });
  }
  land() {
    const g = this.game, p = g.player, W = this.weapon; if (W.thrown) { this.puck(); return; } if (!W.melee) return; const fx = Math.sin(p.facing), fz = Math.cos(p.facing); let best = null, bs = 1e9, kind = null;
    const test = (o, k, r = 0) => { const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) - r; if (d > W.reach) return; const a = Math.abs(angleDiff(p.facing, Math.atan2(dx, dz))); if (a > 1.0 && d > 0.5) return; const s = d + a * 0.8; if (s < bs) { bs = s; best = o; kind = k; } };
    for (const a of g.actors?.list || []) if (!a.vehicle && !a.down) test(a, 'actor'); for (const q of g.peds?.near(p.x, p.z, 3.5, this._buf || (this._buf = [])) || []) if (!q.down) test(q, 'ped');
    if (!best) for (const v of g.vehicles.list) if ((v.x - p.x) ** 2 + (v.z - p.z) ** 2 < 30 && v.hitsPoint(p.x + fx * 0.9, p.z + fz * 0.9, 0.35)) { best = v; kind = 'vehicle'; break; }
    if (!best) { if (g.destruct?.strike(p.x, p.z, fx, fz, W.reach + 0.25, W.dmg * (W.id === 'hurley' ? 1.6 : 0.5))) { this.hitMarker = 0.15; g.cam.addShake(0.15); } return; } this.hitMarker = 0.15; g.cam.addShake(W.id === 'hurley' ? 0.25 : 0.12);
    if (kind === 'vehicle') { g.audio.playOneShot('crash_small', { position: best.pos, volume: 0.5 }); best.damage(W.dmg * 0.0007); g.vdamage?.poke(best, p.x + fx * 0.9, 1.0, p.z + fz * 0.9, W.id === 'hurley' ? 0.5 : 0.15); if (best.ai) { g.traffic?.alarm(best.x, best.z, 4, 'fight'); g.onCrime?.('vandal', best.pos, 0.3); } return; }
    g.audio.playOneShot('punch_hit', { volume: 0.9 }); g.peds?.alarm(p.x, p.z, 14, 'fight');
    if (kind === 'ped') g.peds.damage(best, W.dmg, fx, fz, p); else { best.damage(W.dmg, fx, fz, p); if (best.team === 'police') g.onCrime?.('hitOfficer', best, 1); else if (best.team !== 'enemy') g.onCrime?.('assault', best, 0.6); }
  }
  fire(aiming) {
    const g = this.game, p = g.player, W = this.weapon, a = this.ammo[W.id], cam = g.camera; a.clip--; this.cool = W.rate; this.facingLock = 0.6; p.facing = g.cam.yaw;
    p.char.bonePos('handR', _v); const mx = _v.x, my = _v.y + 0.05, mz = _v.z; g.audio.playOneShot(W.sound, { volume: 0.9 }); g.cam.pitch = clamp(g.cam.pitch + W.recoil * (aiming ? 1 : 1.6), -1.25, 1.2); g.cam.yaw += (Math.random() - 0.5) * W.recoil * 0.6; g.cam.addShake(W.recoil * 4);
    g.fx.sparks.emit(mx + Math.sin(p.facing) * 0.25, my, mz + Math.cos(p.facing) * 0.25, 0, 0.3, 0, 0.05, 0.5, 0, 1, 0.85, 0.5, 1, 0, 0);
    cam.getWorldDirection(_d); const bx = _d.x, by = _d.y, bz = _d.z; const start = g.cam.dist + 0.35; const spread = W.spread * (aiming ? 1 : 2.2) * (p.moveSpeed > 2 ? 1.5 : 1); let any = false;
    for (let k = 0; k < W.pellets; k++) {
      let dx = bx + (Math.random() - 0.5) * 2 * spread, dy = by + (Math.random() - 0.5) * 2 * spread, dz = bz + (Math.random() - 0.5) * 2 * spread; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      const ox = cam.position.x + dx * start, oy = cam.position.y + dy * start, oz = cam.position.z + dz * start; let t = W.range, what = null, kind = null;
      const hh = g.physics.castRay(ox, oy, oz, dx, dy, dz, W.range, GROUPS.qBullet, p.body); if (hh) { t = hh.toi; what = hh.entity; kind = what?.kind === 'vehicle' ? 'vehicle' : 'world'; }
      const hp = g.peds?.raycast(ox, oy, oz, dx, dy, dz, t); if (hp && hp.t < t) { t = hp.t; what = hp; kind = 'ped'; } const ha = g.actors?.raycast(ox, oy, oz, dx, dy, dz, t); if (ha && ha.t < t) { t = ha.t; what = ha; kind = 'actor'; }
      const ex = ox + dx * t, ey = oy + dy * t, ez = oz + dz * t; if (k < 3) this.tracers.fire(mx, my, mz, ex, ey, ez); if (!kind) continue;
      if (kind === 'ped') { g.peds.damage(what.ped, W.dmg * (what.part === 'head' ? 1.6 : 1), dx, dz, p); any = true; }
      else if (kind === 'actor') { const A = what.actor; A.damage(W.dmg * (what.part === 'head' ? 1.6 : 1), dx, dz, p); any = true; if (A.team === 'police') g.onCrime?.('hitOfficer', A, 1); else if (A.team !== 'enemy') g.onCrime?.('assault', A, 1); }
      else { for (let i = 0; i < 4; i++) g.fx.sparks.emit(ex, ey, ez, (Math.random() - 0.5) * 3 - dx, Math.random() * 2.5, (Math.random() - 0.5) * 3 - dz, 0.22 + Math.random() * 0.2, 0.07, 0, 1, 0.8, 0.45, 1, 7, 1); g.fx.smoke.emit(ex, ey, ez, 0, 0.5, 0, 0.5, 0.25, 0.8, 0.6, 0.6, 0.58, 0.35, 0, 1); if (k === 0) g.audio.playOneShot('bullet_impact', { position: _v.set(ex, ey, ez), volume: 0.6 });
        if (what?.kind === 'prop') { if (g.destruct?.shoot(what, W.dmg, dx, dy, dz)) any = true; } else if (kind === 'world' && k === 0) g.destruct?.wallShot(ex, ey, ez, dx, dy, dz);
        if (kind === 'vehicle') { what.damage(W.dmg * 0.0026); what.shotByPlayer = true;   /* a clip of the pistol now sets a car alight, and a burning car blows up */ g.vdamage?.poke(what, ex, ey, ez, 0.3); any = true; if (what.ai) g.traffic?.alarm(what.x, what.z, 6, 'gunshot'); if (what.unit) g.onCrime?.('hitOfficer', what, 0.6); } }
    }
    if (any) this.hitMarker = 0.12;
    if (this.alarmT <= 0) { this.alarmT = 0.45; g.peds?.alarm(p.x, p.z, 55, 'gunshot'); g.traffic?.alarm(p.x, p.z, 45, 'gunshot'); } if (this.crimeT <= 0) { this.crimeT = 1.2; g.onCrime?.('gunfire', p, 1); }
  }
  // strike a sliotar off the hurley towards the crosshair
  puck() {
    const g = this.game, p = g.player, W = this.weapon, a = this.ammo[W.id], cam = g.camera; if (a.clip <= 0) return; a.clip--; cam.getWorldDirection(_d);
    const ox = p.x + Math.sin(p.facing) * 0.5, oy = 1.25, oz = p.z + Math.cos(p.facing) * 0.5; this.loft(ox, oy, oz, W.speed);
    this.balls.launch(ox, oy, oz, _d.x, _d.y, _d.z, W); g.audio.playOneShot('sliotar_hit', { volume: 0.8 }); g.cam.addShake(0.12);
    if (a.clip === 0) g.ui.hint?.('', 'Last sliotar gone. Walk over them to pick them up.', 3.5);
  }
  // the velocity (left in _d) that carries something from (ox, oy, oz) to whatever the crosshair is on, lofted for the drop on the way
  loft(ox, oy, oz, speed) {
    const g = this.game, p = g.player, cam = g.camera; cam.getWorldDirection(_d); const start = g.cam.dist + 0.35; let far = 45;
    const cx = cam.position.x + _d.x * start, cy = cam.position.y + _d.y * start, cz = cam.position.z + _d.z * start; const hh = g.physics.castRay(cx, cy, cz, _d.x, _d.y, _d.z, 60, GROUPS.qBullet, p.body); if (hh) far = Math.max(4, hh.toi); const hp = g.peds?.raycast(cx, cy, cz, _d.x, _d.y, _d.z, far); if (hp) far = hp.t;
    let tx = cx + _d.x * far - ox, ty = Math.max(0.2, cy + _d.y * far) - oy, tz = cz + _d.z * far - oz; const dist = Math.hypot(tx, ty, tz) || 1, t = dist / speed; ty += 0.5 * 7.5 * t * t; const l = Math.hypot(tx, ty, tz) || 1;
    _d.set(tx / l * speed, ty / l * speed, tz / l * speed);
  }
  // fire a potato out of the spud gun
  lob(aiming) {
    const g = this.game, p = g.player, W = this.weapon, a = this.ammo[W.id]; a.clip--; this.cool = W.rate; this.facingLock = 0.7; p.facing = g.cam.yaw; const s = Math.sin(p.facing), c = Math.cos(p.facing);
    p.char.bonePos('handR', _v); const mx = _v.x + s * 0.4, my = Math.max(1.0, _v.y + 0.08), mz = _v.z + c * 0.4; g.audio.playOneShot(W.sound, { volume: 0.85 }); g.cam.pitch = clamp(g.cam.pitch + W.recoil * (aiming ? 1 : 1.5), -1.25, 1.2); g.cam.addShake(0.2);
    for (let i = 0; i < 5; i++) g.fx.smoke.emit(mx, my, mz, s * 2 + (Math.random() - 0.5) * 1.5, 0.4 + Math.random(), c * 2 + (Math.random() - 0.5) * 1.5, 0.5, 0.16, 1.1, 0.95, 0.95, 0.95, 0.4, 0, 1.5);
    this.loft(mx, my, mz, W.speed); this.balls.launch(mx, my, mz, _d.x, _d.y, _d.z, W);
    if (this.alarmT <= 0) { this.alarmT = 0.8; g.peds?.alarm(p.x, p.z, 12, 'fight'); }
    if (a.clip === 0) this.reload();
  }
  // one step of a ball's flight: what is in the way?
  ballHit(b, dx, dy, dz, d, sp) {
    const g = this.game, p = g.player; if (b.t < 0.02) return null; let t = d + 0.06, what = null, kind = null, nrm = null;
    const hh = g.physics.castRay(b.x, b.y, b.z, dx, dy, dz, t, GROUPS.qBullet, p.body, true); if (hh) { t = hh.toi; what = hh.entity; nrm = hh.normal; kind = what?.kind === 'vehicle' ? 'vehicle' : what?.kind === 'prop' ? 'prop' : 'world'; }
    if (sp > 6) { const hp = g.peds?.raycast(b.x, b.y, b.z, dx, dy, dz, t); if (hp && hp.t < t) { t = hp.t; what = hp; kind = 'ped'; } const ha = g.actors?.raycast(b.x, b.y, b.z, dx, dy, dz, t); if (ha && ha.t < t) { t = ha.t; what = ha; kind = 'actor'; } }
    if (!kind) return null; const W = b.w || WEAPONS.sliotar, spud = !!W.launch, hard = clamp(sp / W.speed, 0, 1), ex = b.x + dx * t, ey = b.y + dy * t, ez = b.z + dz * t;
    if (kind === 'ped') { if (!what.ped.down) { g.peds.damage(what.ped, W.dmg * hard + 4, dx, dz, p); g.peds.alarm(ex, ez, 12, 'fight'); this.hitMarker = 0.15; g.chaos?.add(15, spud ? 'Mashed' : 'Bullseye'); } nrm = { x: -dx, y: 0.3, z: -dz }; }
    else if (kind === 'actor') { const A = what.actor; A.damage(W.dmg * hard, dx, dz, p); this.hitMarker = 0.15; if (A.team === 'police') g.onCrime?.('hitOfficer', A, 0.7); else if (A.team !== 'enemy') g.onCrime?.('assault', A, 0.6); nrm = { x: -dx, y: 0.3, z: -dz }; }
    else if (kind === 'prop') { if (g.destruct?.shoot(what, (spud ? 95 : 70) * hard, dx, dy, dz)) this.hitMarker = 0.15; }
    else if (kind === 'vehicle') { what.damage((spud ? 0.016 : 0.01) * hard); g.vdamage?.poke(what, ex, ey, ez, (spud ? 1 : 0.9) * hard); g.audio.playOneShot('crash_small', { position: _v.set(ex, ey, ez), volume: 0.4 * hard + 0.1 }); if (hard > 0.3) { this.hitMarker = 0.12; if (what.ai) g.traffic?.alarm(what.x, what.z, 5, 'fight'); if (what.unit) g.onCrime?.('hitOfficer', what, 0.4); else if (what.ai || what.parked) g.onCrime?.('vandal', what.pos, 0.4); } }
    else { if (hard > 0.25) { g.destruct?.wallShot(ex, ey, ez, dx, dy, dz, true); g.audio.playOneShot('ball_bounce', { position: _v.set(ex, ey, ez), volume: 0.5 * hard }); } }
    // a potato does not bounce: it bursts
    if (spud && hard > 0.2) { const fx = g.fx; if (fx) for (let i = 0; i < 12; i++) fx.sparks.emit(ex, ey, ez, -dx * 2 + (Math.random() - 0.5) * 6, Math.random() * 4, -dz * 2 + (Math.random() - 0.5) * 6, 0.35 + Math.random() * 0.4, 0.09, 0, 0.93, 0.86, 0.6, 1, 11, 0.8); g.audio.playOneShot('spud_splat', { position: _v.set(ex, ey, ez), volume: 0.4 + hard * 0.4 }); return false; }
    // bounce: reflect about the surface and lose some speed
    let nx = nrm?.x ?? -dx, ny = nrm?.y ?? 0, nz = nrm?.z ?? -dz; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl; const dot = b.vx * nx + b.vy * ny + b.vz * nz; if (dot < 0) { const e = kind === 'ped' || kind === 'actor' ? 0.25 : 0.5; b.vx = (b.vx - 2 * dot * nx) * e; b.vy = (b.vy - 2 * dot * ny) * e; b.vz = (b.vz - 2 * dot * nz) * e; }
    return { t: Math.max(0, t - 0.06) };
  }
}
