// Touch controls for phones and tablets: enough to walk round the town, get in and out of cars and drive them.
//   left side of the screen   a thumb stick that appears where the thumb lands: walk on foot, steer (and push up to drive) in a car
//   right side                drag to look round
//   buttons                   on foot: Get in, Jump, Run and, when the game offers something, Use; in a car: Go, Brake, Handbrake, Horn, Get out
//   top left                  pause, and full screen where the browser allows it
// Everything here ends up as the same key presses and look movement the keyboard and mouse produce (core/input.js), so the game
// itself does not know the difference. Combat, the weapon wheel and the map have no touch controls.
const CSS = `
.t-root { position: fixed; inset: 0; z-index: 40; pointer-events: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; font: 600 13px/1 Barlow, system-ui, sans-serif; color: #f3efe4; }
.t-root.off { display: none; }
.t-zone { position: absolute; top: 0; bottom: 0; pointer-events: auto; touch-action: none; }
.t-left { left: 0; width: 42%; } .t-right { left: 42%; right: 0; }
.t-stick { position: absolute; width: 124px; height: 124px; margin: -62px 0 0 -62px; border-radius: 50%; border: 2px solid rgba(243,239,228,.34); background: rgba(14,17,16,.22); display: none; }
.t-stick i { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; background: rgba(242,194,48,.78); box-shadow: 0 2px 10px rgba(0,0,0,.4); }
.t-hint { position: absolute; left: calc(max(18px, env(safe-area-inset-left)) + 150px); bottom: 34px; width: 124px; height: 124px; border-radius: 50%; border: 2px dashed rgba(243,239,228,.22); display: flex; align-items: center; justify-content: center; text-align: center; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: rgba(243,239,228,.5); }
.t-btn { position: absolute; pointer-events: auto; touch-action: none; display: flex; align-items: center; justify-content: center; text-align: center; border-radius: 50%; border: 2px solid rgba(243,239,228,.4); background: rgba(14,17,16,.42); letter-spacing: .06em; text-transform: uppercase; -webkit-tap-highlight-color: transparent; }
.t-btn.on { background: rgba(242,194,48,.85); color: #0e1110; border-color: #f2c230; }
.t-btn.big { width: 92px; height: 92px; font-size: 15px; } .t-btn.mid { width: 70px; height: 70px; } .t-btn.sm { width: 56px; height: 56px; font-size: 11px; } .t-btn.top { width: 44px; height: 44px; font-size: 16px; border-radius: 12px; }
.t-btn.use { background: rgba(242,194,48,.9); color: #0e1110; border-color: #f2c230; }
.t-turn { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); padding: 8px 14px; border-radius: 10px; background: rgba(14,17,16,.8); font-size: 12px; letter-spacing: .04em; display: none; }
@media (orientation: portrait) { .t-turn { display: block; } }
.t-root.talk .t-btn:not(.top), .t-root.talk .t-hint { display: none !important; }
html, body { overscroll-behavior: none; -webkit-text-size-adjust: 100%; }
`;
const R = 'max(16px, env(safe-area-inset-right))';

export class TouchControls {
  constructor(game) {
    this.g = game; const I = this.I = game.input; I.touch = true; I.sx = I.sy = 0;
    document.getElementById('ui')?.classList.add('touch');
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const root = this.root = document.createElement('div'); root.className = 't-root off'; document.body.appendChild(root);
    const el = (cls, html = '', css = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; if (css) e.style.cssText = css; root.appendChild(e); return e; };
    this.left = el('t-zone t-left'); this.right = el('t-zone t-right'); this.hint = el('t-hint', 'move'); this.stick = el('t-stick', '<i></i>'); this.knob = this.stick.firstChild; el('t-turn', 'Turn your phone sideways for a wider view');
    // ---- the thumb stick
    let sid = null, ox = 0, oy = 0; const RAD = 56;
    const stickTo = (x, y) => { let dx = x - ox, dy = y - oy; const l = Math.hypot(dx, dy); if (l > RAD) { dx *= RAD / l; dy *= RAD / l; } this.knob.style.transform = `translate(${dx}px, ${dy}px)`; const dead = v => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86; I.sx = dead(dx / RAD); const up = -dy / RAD; I.sy = this.mode === 'car' ? (Math.abs(up) < 0.5 ? 0 : Math.sign(up)) : dead(up); };
    const stickEnd = () => { sid = null; I.sx = I.sy = 0; this.stick.style.display = 'none'; this.hint.style.display = ''; };
    this.left.addEventListener('pointerdown', e => { if (this.talk) { game.ui._advance?.(); return; } if (sid !== null) return; sid = e.pointerId; ox = e.clientX; oy = e.clientY; this.stick.style.left = ox + 'px'; this.stick.style.top = oy + 'px'; this.stick.style.display = 'block'; this.hint.style.display = 'none'; stickTo(ox, oy); this.wake(); e.preventDefault(); });
    this.left.addEventListener('pointermove', e => { if (e.pointerId === sid) stickTo(e.clientX, e.clientY); });
    for (const t of ['pointerup', 'pointercancel']) this.left.addEventListener(t, e => { if (e.pointerId === sid) stickEnd(); });
    // ---- drag to look
    let lid = null, lx = 0, ly = 0; const LOOK = 2.6;
    this.right.addEventListener('pointerdown', e => { if (this.talk) { game.ui._advance?.(); return; } if (lid !== null) return; lid = e.pointerId; lx = e.clientX; ly = e.clientY; this.wake(); e.preventDefault(); });
    this.right.addEventListener('pointermove', e => { if (e.pointerId !== lid) return; I.dx += (e.clientX - lx) * LOOK; I.dy += (e.clientY - ly) * LOOK; lx = e.clientX; ly = e.clientY; });
    for (const t of ['pointerup', 'pointercancel']) this.right.addEventListener(t, e => { if (e.pointerId === lid) lid = null; });
    for (const z of [this.left, this.right]) { z.addEventListener('pointerdown', e => { try { z.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ } }); z.addEventListener('contextmenu', e => e.preventDefault()); }
    // ---- buttons. hold: the key is down while the finger is; tap: one press; toggle: stays down until pressed again
    const press = code => { I.keys.add(code); I.justPressed.add(code); }, release = code => { if (I.keys.delete(code)) I.justReleased.add(code); };
    const btn = (label, size, css, code, mode = 'hold', fn) => { const b = el('t-btn ' + size, label, css); b.dataset.code = code || '';
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.wake(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        if (fn) { fn(); return; } if (mode === 'toggle') { if (b.classList.toggle('on')) press(code); else release(code); return; } b.classList.add('on'); press(code); });
      for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, e => { e.stopPropagation(); if (fn || mode === 'toggle') return; b.classList.remove('on'); release(code); });
      b.addEventListener('contextmenu', e => e.preventDefault()); return b; };
    const B = this.b = {};
    // on foot
    B.enter = btn('Get in', 'big', `right: ${R}; bottom: 96px;`, 'KeyF');
    B.jump = btn('Jump', 'mid', `right: calc(${R} + 104px); bottom: 70px;`, 'Space');
    B.run = btn('Run', 'mid', `right: calc(${R} + 12px); bottom: 200px;`, 'ShiftLeft', 'toggle');
    // in a car
    B.gas = btn('Go', 'big', `right: ${R}; bottom: 96px;`, 'KeyW');
    B.brake = btn('Brake', 'mid', `right: calc(${R} + 104px); bottom: 70px;`, 'KeyS');
    B.hand = btn('Hand<br>brake', 'sm', `right: calc(${R} + 110px); bottom: 152px;`, 'Space');
    B.exit = btn('Get out', 'mid', `right: calc(${R} + 12px); bottom: 200px;`, 'KeyF');
    B.horn = btn('Horn', 'sm', `right: calc(${R} + 92px); bottom: 216px;`, 'KeyQ');
    // either
    B.use = btn('Use', 'mid use', `right: calc(${R} + 190px); bottom: 100px;`, 'KeyE');
    B.pause = btn('II', 'top', `left: max(14px, env(safe-area-inset-left)); top: max(10px, env(safe-area-inset-top));`, '', 'tap', () => game.pause());
    if (document.documentElement.requestFullscreen) B.full = btn('⛶', 'top', `left: calc(max(14px, env(safe-area-inset-left)) + 54px); top: max(10px, env(safe-area-inset-top));`, '', 'tap', () => { if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); });
    this.mode = ''; this.shown = false;
    // a page that scrolls, zooms or selects text under the thumbs is unplayable
    document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
    window.addEventListener('blur', () => { stickEnd(); lid = null; for (const k in B) B[k].classList.remove('on'); });
  }
  // the first touch is also what lets the browser start sound
  wake() { const a = this.g.audio; try { a.init?.(); a.resume?.(); } catch (e) { /* sound stays off */ } }
  update() {
    const g = this.g, playing = g.state === 'playing' && !g.ui.isMenuOpen();
    if (playing !== this.shown) { this.shown = playing; this.root.classList.toggle('off', !playing); if (!playing) { this.I.sx = this.I.sy = 0; for (const k in this.b) { const b = this.b[k]; if (b.classList.contains('on')) { b.classList.remove('on'); if (b.dataset.code) this.I.keys.delete(b.dataset.code); } } } }
    if (!playing) return;
    const p = g.player, mode = p && (p.state === 'driving' || p.state === 'entering') ? 'car' : 'foot';
    if (mode !== this.mode) { this.mode = mode; const B = this.b, car = mode === 'car';
      for (const k of ['enter', 'jump', 'run']) B[k].style.display = car ? 'none' : '';
      for (const k of ['gas', 'brake', 'hand', 'exit', 'horn']) B[k].style.display = car ? '' : 'none';
      if (car && B.run.classList.contains('on')) { B.run.classList.remove('on'); this.I.keys.delete('ShiftLeft'); }
      this.hint.textContent = car ? 'steer' : 'move'; }
    const use = /^\s*E\s/.test(g.hud.prompt || ''); if (use !== this.useOn) { this.useOn = use; this.b.use.style.display = use ? '' : 'none'; }
    const talk = !!g.dialogue?.blocking; if (talk !== this.talk) { this.talk = talk; this.root.classList.toggle('talk', talk); }   // someone is speaking: a tap anywhere moves it on
    if (mode === 'foot') { const near = p.nearVehicle ? '1' : '0.4'; if (near !== this.nearOn) { this.nearOn = near; this.b.enter.style.opacity = near; } }
  }
}
