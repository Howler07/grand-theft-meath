// Keyboard + mouse input with pointer lock.
export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.keys = new Set(); this.justPressed = new Set(); this.justReleased = new Set(); this.buttons = [false, false, false]; this.btnPressed = [false, false, false]; this.btnReleased = [false, false, false];
    this.dx = 0; this.dy = 0; this.wheel = 0; this.locked = false; this.enabled = true; this.onLockChange = null;
    window.addEventListener('keydown', e => { if (e.repeat) { if (this.locked) e.preventDefault(); return; } if (this.locked || ['Tab', 'F5', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) { if (e.code !== 'F11' && e.code !== 'F12') e.preventDefault(); } this.keys.add(e.code); this.justPressed.add(e.code); });
    window.addEventListener('keyup', e => { this.keys.delete(e.code); this.justReleased.add(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons = [false, false, false]; });
    canvas.addEventListener('mousedown', e => { if (!this.locked) return; this.buttons[e.button] = true; this.btnPressed[e.button] = true; e.preventDefault(); });
    window.addEventListener('mouseup', e => { if (this.buttons[e.button]) this.btnReleased[e.button] = true; this.buttons[e.button] = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('mousemove', e => { if (this.locked) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } });
    window.addEventListener('wheel', e => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) { this.keys.clear(); this.buttons = [false, false, false]; } this.onLockChange?.(this.locked); });
    document.addEventListener('pointerlockerror', () => { this.locked = false; });
  }
  lock() { if (this.touch) return;   /* a phone has no pointer to lock: ui/touch.js feeds the look movement */ if (!this.locked) { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(code) { return this.enabled && this.keys.has(code); }
  pressed(code) { return this.enabled && this.justPressed.has(code); }
  released(code) { return this.justReleased.has(code); }
  mouseDown(b) { return this.enabled && this.buttons[b]; }
  mousePressed(b) { return this.enabled && this.btnPressed[b]; }
  mouseReleased(b) { return this.btnReleased[b]; }
  // sx, sy: the touch thumb stick (ui/touch.js), right and up positive. It adds to the keys the game already asks for.
  axis(neg, pos) { let v = (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0); if (this.touch && this.enabled) { if (pos === 'KeyD' && neg === 'KeyA') v += this.sx; else if (pos === 'KeyA' && neg === 'KeyD') v -= this.sx; else if (pos === 'KeyW' && neg === 'KeyS') v += this.sy; } return v > 1 ? 1 : v < -1 ? -1 : v; }
  endFrame() { this.justPressed.clear(); this.justReleased.clear(); this.btnPressed[0] = this.btnPressed[1] = this.btnPressed[2] = false; this.btnReleased[0] = this.btnReleased[1] = this.btnReleased[2] = false; this.dx = 0; this.dy = 0; this.wheel = 0; }
}
