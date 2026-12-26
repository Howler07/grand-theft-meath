// Grand Theft Meath — user interface layer.
// Self-contained: builds all of its DOM inside the supplied root. Styling lives in ui.css.

const svg = (body, vb = '0 0 24 24', cls = '') =>
  `<svg class="${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

// Two interwoven strands: an abstract knotwork divider.
const DIVIDER = `<div class="g-divider"><i></i>${svg(
  '<path class="s1" d="M2 10C10 10 10 3 18 3S26 17 34 17S42 3 50 3S58 17 66 17S74 10 82 10"/>' +
  '<path class="s2" d="M2 10C10 10 10 17 18 17S26 3 34 3S42 17 50 17S58 3 66 3S74 10 82 10"/>' +
  '<path class="s1" d="M22 4.5C26 8 27 13 31 16M54 4.5C58 8 59 13 63 16"/>', '0 0 84 20')}<i></i></div>`;

const LOGO = `<div class="g-logo">
  <div class="g-logo-top">GRAND THEFT</div>
  <div class="g-logo-main">MEATH</div>
  ${DIVIDER}
  <div class="g-logo-sub">PHASE ONE · NAVAN</div>
</div>`;

const WEATHER = {
  clear: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  cloudy: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z"/>',
  overcast: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z"/>',
  rain: '<path d="M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 7a3.5 3.5 0 0 0 1 7zM8 17l-1.5 4M13 17l-1.5 4M18 17l-1.5 4"/>',
  storm: '<path d="M7 13h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6a3.5 3.5 0 0 0 1 7zM13 14l-3 5h4l-3 4"/>',
  fog: '<path d="M4 7h16M2 11h15M7 15h15M3 19h14"/>',
};

const WEAPON_ICONS = {
  fists: '<path d="M12 14h6v-3h6V9h6v2h6v2h5v13l-5 8H18l-8-9v-7h6l4 5h10v-4H17a5 5 0 0 1-5-2z"/>',
  hurley: '<path d="M6 7l5-4 19 23 6 1c6 2 10 6 9 9s-6 4-11 2-8-5-9-9z"/><circle cx="38" cy="13" r="4.5"/>',
  pistol: '<path d="M6 12h35v10H27l-2 4h-7l-2 13H7l4-17-5-3z"/>',
  smg: '<path d="M2 17h7v-4h27v4h10v4H36v4h-5l1 14h-7l-1-14h-4l-4 10h-7l3-10H9v-4H2z"/>',
  shotgun: '<path d="M2 26l13-8h9v-3h23v4H31v2h14v3H30v3H20l-4-2-12 9z"/>',
  spudgun: '<path d="M4 19h27v9H4zM31 15h13v17H31zM13 28h7l-2 12h-6z"/><ellipse cx="8" cy="10" rx="5" ry="3.6" transform="rotate(-20 8 10)"/>',
  sliotar: '<path fill-rule="evenodd" d="M24 6a16 16 0 1 0 0 32 16 16 0 0 0 0-32zM13.5 11.5c6 6 6 15 0 21L12 31c5-5 5-13 0-18zM34.5 11.5L36 13c-5 5-5 13 0 18l-1.5 1.5c-6-6-6-15 0-21z"/>',
};
// a picture of the modelled weapon where there is one (assets/ui/weapons, rendered by tools/blender/build_weapons.py), else the drawn sign
const WEAPON_PICS = new Set(['hurley', 'pistol', 'smg', 'shotgun', 'spudgun', 'sliotar']);
const weaponIcon = (id) => (WEAPON_PICS.has(id) ? `<img class="g-wicon pic" alt="" draggable="false" src="./assets/ui/weapons/${id}.png">` : svg(WEAPON_ICONS[id] || WEAPON_ICONS.fists, '0 0 48 44', 'g-wicon'));
// what the HUD and the wheel show for a weapon's ammunition
const ammoText = (w) => (w.melee ? '' : w.thrown ? `× ${w.clip}` : w.endless ? `${w.clip} / ∞` : `${w.clip} / ${w.reserve}`);

const BADGE = svg('<path class="shell" d="M5 2h14l3 4-2 10-8 6-8-6L2 6z"/><path class="core" d="M7 8h10M8 12h8M10.5 16h3"/>');

const TIPS = [
  'Hold Shift to sprint. Watch your stamina: a winded player is an easy target.',
  'Press F beside a vehicle to get in. Space is your handbrake once you are rolling.',
  'Hold Tab to open the weapon wheel, or tap 1 to 7 to switch quickly.',
  'Press M for the town map and left click to set a waypoint.',
  'Navan in Irish is An Uaimh, meaning "the cave".',
  'The Boyne and the Blackwater meet in Navan. Bridges are the quickest way over, and the easiest place to get boxed in.',
  'Press Q in a vehicle to sound the horn, or on the street to whistle for a taxi fare.',
  'Break line of sight and lie low to shake the law. F5 quick saves your progress.',
];

const BIOS = {
  male: { name: 'CIAN BRADY', bio: "Cian Brady, 29. Left Navan for a building site in Sydney seven years ago. Back with one suitcase, a bad knee and a reputation he'd rather forget." },
  female: { name: 'AOIFE FARRELLY', bio: "Aoife Farrelly, 27. Rally mechanic's daughter from the Kells Road. Came home from Manchester owing money to the wrong sort of people." },
};

const CONTROLS = [
  ['On foot', [[['W', 'A', 'S', 'D'], 'Move / drive'], [['Mouse'], 'Camera / aim'], [['Shift'], 'Sprint'], [['Space'], 'Jump / handbrake'], [['C'], 'Crouch'], [['F'], 'Enter / exit vehicle'], [['E'], 'Interact'], [['M'], 'Town map'], [['Esc'], 'Pause']]],
  ['Action', [[['LMB'], 'Attack / fire'], [['RMB'], 'Aim'], [['R'], 'Reload'], [['Tab'], 'Weapon wheel (hold)'], [['1', '–', '6'], 'Quick weapon select'], [['Q'], 'Horn / whistle for taxi fares'], [['H'], 'Headlights'], [['F5'], 'Quick save']]],
];

const pct = (v) => `${Math.round(v * 100)}%`;
const SETTINGS_SCHEMA = [
  ['Graphics', 0, [
    ['quality', 'Quality preset', 'select', ['low', 'medium', 'high', 'ultra']],
    ['renderDistance', 'Render distance', 'range', [200, 900, 50], (v) => `${v} m`],
    ['resolutionScale', 'Resolution scale', 'range', [0.5, 1, 0.05], pct],
    ['dynamicResolution', 'Dynamic resolution', 'toggle'],
    ['shadows', 'Shadows', 'select', ['off', 'low', 'high']],
    ['ambientOcclusion', 'Ambient occlusion', 'toggle'],
    ['bloom', 'Bloom', 'toggle'],
    ['antialias', 'Anti-aliasing', 'toggle'],
    ['fov', 'Field of view', 'range', [50, 90, 1], (v) => `${v}°`],
    ['showFps', 'Show frame rate', 'toggle'],
  ]],
  ['Gameplay', 1, [
    ['trafficDensity', 'Traffic density', 'range', [0, 1.5, 0.1], pct],
    ['pedestrianDensity', 'Pedestrian density', 'range', [0, 1.5, 0.1], pct],
    ['subtitles', 'Subtitles', 'toggle'],
  ]],
  ['Controls', 1, [
    ['mouseSensitivity', 'Mouse sensitivity', 'range', [0.2, 3, 0.1], (v) => v.toFixed(1)],
    ['invertY', 'Invert vertical look', 'toggle'],
  ]],
  ['Audio', 1, [
    ['masterVolume', 'Master volume', 'range', [0, 1, 0.05], pct],
    ['musicVolume', 'Music volume', 'range', [0, 1, 0.05], pct],
    ['sfxVolume', 'Effects volume', 'range', [0, 1, 0.05], pct],
  ]],
];

// Shown until the game supplies its own values.
const DEFAULTS = {
  quality: 'high', renderDistance: 500, shadows: 'high', ambientOcclusion: true, bloom: true, antialias: true,
  resolutionScale: 1, trafficDensity: 1, pedestrianDensity: 1, fov: 70, mouseSensitivity: 1, invertY: false,
  masterVolume: 0.8, musicVolume: 0.6, sfxVolume: 0.8, showFps: false, subtitles: true,
};

const BANNERS = { knockedout: 'KNOCKED OUT', arrested: 'ARRESTED', escaped: 'YOU LOST THEM', saved: 'GAME SAVED' };
const SPEED_MAX = 220;
const ARC_LEN = 2 * Math.PI * 84 * 0.75;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const euro = (n) => (n < 0 ? '-€' : '€') + Math.abs(Math.round(n)).toLocaleString('en-IE');
const clamp01 = (v) => Math.max(0, Math.min(1, v || 0));

export class UI {
  constructor(root, callbacks = {}) {
    this.root = root;
    this.cb = callbacks;
    root.classList.add('gtm');
    this.stack = [];       // open cursor menus, bottom to top
    this.screens = {};
    this.timers = {};
    this.settings = { ...DEFAULTS };
    this.legend = [];
    this._hud = {};
    this._onKey = this._onKey.bind(this);
    this._onDialogueKey = this._onDialogueKey.bind(this);
    this._onDialogueClick = this._onDialogueClick.bind(this);
    this._onWheelMove = this._onWheelMove.bind(this);

    this._buildHud();
    this._buildCaptions();
    this._buildDialogue();
    this._buildWheel();
    this._buildLoading();
    this._buildMainMenu();
    this._buildCharacterSelect();
    this._buildPause();
    this._buildSettings();
    this._buildControls();
    this._buildCredits();
    this._buildMap();
    this._buildResults();

    this.fader = this._add('div', 'g-fader');
    this.fatal = this._add('div', 'g-fatal');
  }

  _add(tag, cls, html) {
    const e = el(tag, cls, html);
    this.root.appendChild(e);
    return e;
  }

  _call(name, ...args) {
    const fn = this.cb[name];
    if (fn) fn(...args);
  }

  _sound(name) { this._call('onUiSound', name); }

  // ---------------------------------------------------------------- menu stack

  _screen(name, cls, html, opts = {}) {
    const node = this._add('section', `g-screen ${cls}`, html);
    this.screens[name] = { name, node, ...opts };
    return node;
  }

  _open(name) {
    if (!this.stack.includes(name)) {
      if (!this.stack.length) window.addEventListener('keydown', this._onKey, true);
      this.stack.push(name);
      this.screens[name].node.classList.add('open');
      this._layout();
      this._focus(0);
    }
  }

  // Closes a screen and anything opened on top of it.
  _close(name) {
    const i = this.stack.indexOf(name);
    if (i < 0) return;
    for (const n of this.stack.splice(i)) {
      this.screens[n].node.classList.remove('open', 'covered');
    }
    if (!this.stack.length) window.removeEventListener('keydown', this._onKey, true);
    this._layout();
    if (document.activeElement && this.root.contains(document.activeElement)) document.activeElement.blur();
    if (this.stack.length) this._focus(this.screens[this._top()].sel || 0);
  }

  _layout() {
    this.stack.forEach((n, i) => {
      const s = this.screens[n].node;
      s.style.zIndex = 10 + i;
      s.classList.toggle('covered', i < this.stack.length - 1);
    });
    this.root.classList.toggle('g-inmenu', this.stack.length > 0);
  }

  _top() { return this.stack[this.stack.length - 1]; }

  _items(name = this._top()) {
    if (!name) return [];
    return [...this.screens[name].node.querySelectorAll('[data-nav]')]
      .filter((e) => !e.disabled && e.offsetParent !== null);
  }

  _focus(index) {
    const name = this._top();
    const items = this._items(name);
    if (!items.length) return;
    const i = ((index % items.length) + items.length) % items.length;
    this._select(name, items[i], i);
  }

  _select(name, item, i) {
    const s = this.screens[name];
    s.node.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'));
    item.classList.add('sel');
    s.sel = i;
    item.focus({ preventScroll: true });
    item.scrollIntoView({ block: 'nearest' });
  }

  _hoverable(name, node) {
    node.setAttribute('data-nav', '');
    node.addEventListener('mouseenter', () => {
      if (this._top() !== name || node.disabled || node.classList.contains('sel')) return;
      this._select(name, node, this._items(name).indexOf(node));
      this._sound('move');
    });
  }

  _button(name, label, cls, onClick) {
    const b = el('button', `g-btn ${cls || ''}`, label);
    b.type = 'button';
    this._hoverable(name, b);
    b.addEventListener('click', () => { this._sound('select'); onClick(); });
    return b;
  }

  _onKey(e) {
    const name = this._top();
    if (!name) return;
    const s = this.screens[name];
    const k = e.code;
    const items = this._items(name);
    const cur = Math.max(0, items.findIndex((x) => x.classList.contains('sel')));
    const item = items[cur];
    let used = true;

    if (k === 'Escape' || (k === 'Backspace')) {
      if (!e.repeat) this.handleBack();
    } else if (name === 'map' && k === 'KeyM') {
      if (!e.repeat) this.handleBack();
    } else if (k === 'ArrowUp' || k === 'KeyW' || (k === 'Tab' && e.shiftKey)) {
      this._focus(cur - 1); this._sound('move');
    } else if (k === 'ArrowDown' || k === 'KeyS' || k === 'Tab') {
      this._focus(cur + 1); this._sound('move');
    } else if (k === 'ArrowLeft' || k === 'KeyA' || k === 'ArrowRight' || k === 'KeyD') {
      const d = (k === 'ArrowLeft' || k === 'KeyA') ? -1 : 1;
      if (item && item.adjust) item.adjust(d);
      else if (s.horizontal) { this._focus(cur + d); this._sound('move'); }
    } else if (k === 'Enter' || k === 'NumpadEnter' || k === 'Space') {
      if (!e.repeat && item) {
        if (item.adjust) item.adjust(1, true);
        else item.click();
      }
    } else used = false;

    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  handleBack() {
    const name = this._top();
    if (!name) {
      if (this.wheel.classList.contains('open')) { this._closeWheel(false); return true; }
      return false;
    }
    switch (name) {
      case 'pause':
        this._sound('back');
        if (this.screens.pause.node.classList.contains('confirming')) this._confirmQuit(false);
        else { this.hidePause(); this._call('onResume'); }
        break;
      case 'map':
        this._sound('back');
        this.hideMap();
        if (!this.stack.length) this._call('onResume');
        break;
      case 'settings': case 'controls': case 'credits': case 'chars':
        this._sound('back');
        this._close(name);
        break;
      default: break; // main menu and result panels swallow Escape
    }
    return true;
  }

  isMenuOpen() {
    return this.stack.length > 0 ||
      this.wheel.classList.contains('open') ||
      this.fatal.classList.contains('open') ||
      (this.dialogue.classList.contains('open') && !!this.dlg?.choices?.length);
  }

  isMapOpen() { return this.stack.includes('map'); }

  // ---------------------------------------------------------------- loading

  _buildLoading() {
    this.loading = this._add('div', 'g-loading', `${LOGO}
      <div class="g-load-foot">
        <div class="g-tip"><b>TIP</b><span></span></div>
        <div class="g-load-row"><span class="g-load-text"></span><span class="g-load-pct"></span></div>
        <div class="g-load-bar"><i></i></div>
      </div>`);
    this.tipIndex = 0;
  }

  showLoading(progress = 0, text = '') {
    const tip = this.loading.querySelector('.g-tip span');
    if (!this.loading.classList.contains('open')) {
      this.loading.classList.add('open');
      const next = () => { tip.textContent = TIPS[this.tipIndex++ % TIPS.length]; };
      next();
      clearInterval(this.timers.tips);
      this.timers.tips = setInterval(next, 5000);
    }
    const p = clamp01(progress);
    this.loading.querySelector('.g-load-bar i').style.transform = `scaleX(${p})`;
    this.loading.querySelector('.g-load-pct').textContent = pct(p);
    this.loading.querySelector('.g-load-text').textContent = text || '';
  }

  hideLoading() {
    clearInterval(this.timers.tips);
    this.loading.classList.remove('open');
  }

  // ---------------------------------------------------------------- main menu

  _buildMainMenu() {
    const node = this._screen('main', 'g-main', `<div class="g-main-col">${LOGO}<nav class="g-menu"></nav></div>
      <div class="g-hint">↑ ↓ / W S  navigate · Enter  select</div>`);
    const nav = node.querySelector('.g-menu');
    this.btnNew = this._button('main', 'New Game', '', () => this._open('chars'));
    this.btnContinue = this._button('main', 'Continue<small></small>', '', () => {
      this.hideMainMenu();
      this._call('onContinue');
    });
    nav.append(this.btnNew, this.btnContinue,
      this._button('main', 'Settings', '', () => this.showSettings(this.cb.getSettings?.())),
      this._button('main', 'Controls', '', () => this.showControls()),
      this._button('main', 'Credits', '', () => this.showCredits()));
  }

  showMainMenu({ hasSave = false, saveSummary = null } = {}) {
    this.btnContinue.disabled = !hasSave;
    this.btnContinue.querySelector('small').textContent = hasSave ? (saveSummary || '') : 'No saved game';
    if (!this.stack.includes('main')) {
      this.screens.main.sel = 0;
      this._open('main');
      if (hasSave) this._focus(1);
    }
  }

  hideMainMenu() { this._close('main'); }

  _buildCharacterSelect() {
    const node = this._screen('chars', 'g-chars', `<h2 class="g-title">Who's coming home?</h2>${DIVIDER}
      <div class="g-cards"></div><div class="g-hint">← →  choose · Enter  confirm · Esc  back</div>`, { horizontal: true });
    this.characterCanvases = {};
    for (const id of ['male', 'female']) {
      const card = el('article', 'g-card');
      const stage = el('div', 'g-stage');
      const canvas = el('canvas');
      canvas.width = 480;
      canvas.height = 600;
      this.characterCanvases[id] = canvas;
      stage.appendChild(canvas);
      const info = el('div', 'g-card-info', `<h3>${BIOS[id].name}</h3><p>${esc(BIOS[id].bio)}</p>`);
      const btn = this._button('chars', `Play as ${BIOS[id].name.split(' ')[0].toLowerCase()}`, 'primary', () => {
        this.hideMainMenu();
        this._call('onNewGame', id);
      });
      info.appendChild(btn);
      card.append(stage, info);
      node.querySelector('.g-cards').appendChild(card);
    }
  }

  // ---------------------------------------------------------------- pause

  _buildPause() {
    const node = this._screen('pause', 'g-pause', `<div class="g-side">
        <h2 class="g-title">Paused</h2>${DIVIDER}
        <nav class="g-menu g-pause-list"></nav>
        <div class="g-confirm"><p><b>Quit to the main menu?</b>Progress since your last save will be lost.</p><nav class="g-menu"></nav></div>
      </div>`);
    const list = node.querySelector('.g-pause-list');
    this.btnAbandon = this._button('pause', 'Abandon Mission', 'danger', () => {
      this.hidePause();
      this._call('onAbandonMission');
    });
    list.append(
      this._button('pause', 'Resume', '', () => { this.hidePause(); this._call('onResume'); }),
      this._button('pause', 'Map', '', () => { this.showMap({ legend: this.legend }); this._call('onOpenMap'); }),
      this._button('pause', 'Save Game', '', () => this._call('onSaveGame')),
      this._button('pause', 'Settings', '', () => this.showSettings(this.cb.getSettings?.())),
      this._button('pause', 'Controls', '', () => this.showControls()),
      this.btnAbandon,
      this._button('pause', 'Quit to Main Menu', '', () => this._confirmQuit(true)));
    node.querySelector('.g-confirm .g-menu').append(
      this._button('pause', 'Stay', '', () => this._confirmQuit(false)),
      this._button('pause', 'Quit', 'danger', () => { this.hidePause(); this._call('onQuitToMenu'); }));
  }

  _confirmQuit(on) {
    this.screens.pause.node.classList.toggle('confirming', on);
    // back on the list, return to the "Quit" entry (the last item)
    this._focus(on ? 0 : -1);
  }

  showPause({ missionActive = false } = {}) {
    this.btnAbandon.hidden = !missionActive;
    if (!this.stack.includes('pause')) {
      this.screens.pause.node.classList.remove('confirming');
      this._open('pause');
    }
  }

  hidePause() { this._close('pause'); }
  // the pause menu entry that brings the player's daughter along or sends her home
  setFamily() {}

  // ---------------------------------------------------------------- settings

  _buildSettings() {
    const node = this._screen('settings', 'g-sheet', `<div class="g-panel">
      <h2 class="g-title">Settings</h2>${DIVIDER}
      <div class="g-scroll"><div class="g-cols"><div></div><div></div></div></div>
      <div class="g-foot"><span class="g-hint">↑ ↓  choose · ← →  adjust · Esc  back</span></div></div>`);
    const cols = node.querySelectorAll('.g-cols > div');
    this.rows = {};
    for (const [group, col, fields] of SETTINGS_SCHEMA) {
      cols[col].appendChild(el('h4', '', group));
      for (const [key, label, type, spec, fmt] of fields) {
        const row = el('div', 'g-row', `<span class="g-label">${label}</span>`);
        row.tabIndex = -1;
        this._hoverable('settings', row);
        const ctl = el('div', `g-ctl ${type}`);
        row.appendChild(ctl);
        cols[col].appendChild(row);

        if (type === 'range') {
          const [min, max, step] = spec;
          const input = el('input');
          Object.assign(input, { type: 'range', min, max, step, tabIndex: -1 });
          input.setAttribute('aria-label', label);
          const out = el('output');
          ctl.append(input, out);
          const paint = () => {
            const v = Number(input.value);
            out.textContent = fmt(v);
            input.style.setProperty('--p', `${((v - min) / (max - min)) * 100}%`);
          };
          input.addEventListener('input', () => { paint(); this._set(key, Number(input.value)); });
          row.adjust = (d, wrap) => {
            if (wrap) return; // Enter does nothing on a slider
            const v = +Math.max(min, Math.min(max, Number(input.value) + d * step)).toFixed(3);
            if (v === Number(input.value)) return;
            input.value = v; paint(); this._set(key, v); this._sound('move');
          };
          this.rows[key] = (v) => { if (v !== undefined) input.value = v; paint(); };
        } else {
          const options = type === 'toggle' ? [false, true] : spec;
          const buttons = options.map((opt) => {
            const b = el('button', '', type === 'toggle' ? (opt ? 'On' : 'Off') : opt);
            b.type = 'button';
            b.tabIndex = -1;
            b.addEventListener('click', () => { this._sound('select'); this.rows[key](opt); this._set(key, opt); });
            ctl.appendChild(b);
            return b;
          });
          let value;
          this.rows[key] = (v) => {
            value = v;
            buttons.forEach((b, i) => b.classList.toggle('on', options[i] === v));
          };
          row.adjust = (d, wrap) => {
            const i = options.indexOf(value);
            let n = i + d;
            n = wrap ? n % options.length : Math.max(0, Math.min(options.length - 1, n));
            if (n === i) return;
            this.rows[key](options[n]); this._set(key, options[n]); this._sound('move');
          };
        }
      }
    }
    node.querySelector('.g-foot').appendChild(this._button('settings', 'Back', 'primary small', () => this.hideSettings()));
  }

  _set(key, value) {
    this.settings[key] = value;
    this._call('onSettingsChanged', { ...this.settings });
  }

  showSettings(settings) {
    this.settings = { ...(settings || this.settings) };
    for (const key in this.rows) this.rows[key](this.settings[key]);
    this._open('settings');
  }

  // Lets the game hand over current settings before the menu is first opened.
  setSettings(settings) {
    this.settings = { ...settings };
    for (const key in this.rows) this.rows[key](this.settings[key]);
  }

  hideSettings() { this._close('settings'); }

  // ---------------------------------------------------------------- controls & credits

  _buildControls() {
    const cols = CONTROLS.map(([title, rows]) => `<div><h4>${title}</h4>${rows.map(([keys, label]) =>
      `<div class="g-bind"><span class="g-keys">${keys.map((k) => (k === '–' ? '<i>–</i>' : `<kbd>${k}</kbd>`)).join('')}</span><span>${label}</span></div>`).join('')}</div>`).join('');
    const node = this._screen('controls', 'g-sheet', `<div class="g-panel">
      <h2 class="g-title">Controls</h2>${DIVIDER}<div class="g-scroll"><div class="g-cols">${cols}</div></div>
      <div class="g-foot"><span class="g-hint">Esc  back</span></div></div>`);
    node.querySelector('.g-foot').appendChild(this._button('controls', 'Back', 'primary small', () => this.hideControls()));
  }

  showControls() { this._open('controls'); }
  hideControls() { this._close('controls'); }

  _buildCredits() {
    const node = this._screen('credits', 'g-sheet g-credits', `<div class="g-panel narrow">
      <h2 class="g-title">Credits</h2>${DIVIDER}
      <div class="g-scroll g-credit-body">
        <h4>Grand Theft Meath</h4><p>An original open-world adventure set in Navan, County Meath.</p>
        <h4>Made by</h4><p>Design, engineering, art, writing and testing by the Grand Theft Meath studio.</p>
        <h4>Built with</h4><p>Three.js · Rapier physics · Barlow typeface by Jeremy Tribby (SIL OFL)</p>
        <h4>Geography</h4><p>Map data © OpenStreetMap contributors (ODbL)</p>
        <h4>Building fronts</h4><p>Cut from street photographs by Mapillary contributors yannakis and bobt, KartaView contributors, and 瑞丽江的河水 on Wikimedia Commons (all CC BY-SA 4.0), straightened, cropped and blended. Full list in docs/asset-register-facades.md.</p>
        <h4>Vehicles</h4><p>The hatchback, estate, small car, electric SUV, tractor and bus were modelled for this game. The others are adapted from CC BY 4.0 models on Sketchfab: "Suzuki Esteem 1998" by temp0.crazy · "2014 Fiat Ducato", "2015 Hyundai Tucson", "2011 Dacia Duster" and "2015 Audi Q7" by razor24 · "Gourami - Luxury Saloon" by Fishboe / ministephen · "Fictional supercar - V12 Goblin" by ollitei. Badges and names removed, converted to right-hand drive, repainted and simplified. Paint texture from "Yukon Compact T2" by oakar258 (CC BY 4.0). In-game vehicle names are fictional. Details in docs/asset-register-vehicles.md.</p>
        <h4>People and animation</h4><p>Microsoft Rocketbox Avatar Library, Copyright (c) Microsoft Corporation, MIT License · Universal Animation Library by Quaternius (CC0)</p>
        <h4>Textures</h4><p>ambientCG and Poly Haven (CC0)</p>
        <h4>Engine recordings</h4><p>"Sports Car Idling - Exhaust" and "Sports Car Accelerating/Speeding Up Fast - Exhaust" by EvanBoyerman on freesound.org (CC BY 4.0), trimmed, looped and pitched · Chippy569, Mihacappy, TRP and audible-edge on freesound.org (CC0)</p>
        <p class="g-fine">All characters, businesses and organisations in the story are fictional.</p>
      </div>
      <div class="g-foot"><span class="g-hint">Esc  back</span></div></div>`);
    node.querySelector('.g-foot').appendChild(this._button('credits', 'Back', 'primary small', () => this.hideCredits()));
  }

  showCredits() { this._open('credits'); }
  hideCredits() { this._close('credits'); }

  // ---------------------------------------------------------------- map

  _buildMap() {
    const node = this._screen('map', 'g-map', `<header><h2 class="g-title">NAVAN <em>·</em> AN UAIMH</h2></header>
      <div class="g-map-body"><div class="g-map-frame"></div><aside class="g-legend"><h4>Legend</h4><ul></ul></aside></div>
      <footer><span class="g-hint">Left click: set waypoint · Right click: clear · Scroll: zoom · M / Esc: close</span></footer>`);
    const canvas = el('canvas');
    canvas.width = 1600;
    canvas.height = 1200;
    this.mapCanvas = canvas;
    node.querySelector('.g-map-frame').appendChild(canvas);
    node.querySelector('footer').appendChild(this._button('map', 'Close', 'small', () => this.handleBack()));

    const norm = (e) => {
      const r = canvas.getBoundingClientRect();
      return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
    };
    let down = null;
    canvas.addEventListener('mousedown', (e) => { down = { x: e.clientX, y: e.clientY, b: e.button }; });
    canvas.addEventListener('mouseup', (e) => {
      // A drag is a pan, not a waypoint click.
      if (down && down.b === e.button && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        this._call('onMapClick', ...norm(e), e.button);
      }
      down = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [nx, ny] = norm(e);
      canvas.dispatchEvent(new CustomEvent('mapwheel', { detail: { deltaY: e.deltaY, nx, ny } }));
    }, { passive: false });
  }

  showMap({ legend } = {}) {
    if (legend) this.legend = legend;
    this.screens.map.node.querySelector('.g-legend ul').innerHTML = this.legend
      .map((l) => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('');
    this._open('map');
  }

  hideMap() { this._close('map'); }

  // ---------------------------------------------------------------- mission results

  _buildResults() {
    const done = this._screen('complete', 'g-result g-complete', `<div class="g-panel narrow">
      <div class="g-kicker">Mission complete</div><h2 class="g-title"></h2>${DIVIDER}
      <div class="g-reward"></div><dl></dl><div class="g-unlock"></div><div class="g-foot"></div></div>`);
    done.querySelector('.g-foot').appendChild(this._button('complete', 'Continue', 'primary', () => {
      this.hideMissionComplete();
      this._call('onMissionContinue');
    }));

    const failed = this._screen('failed', 'g-result g-failed', `<div class="g-panel narrow">
      <div class="g-kicker">Mission failed</div><h2 class="g-title"></h2>${DIVIDER}<p class="g-reason"></p><div class="g-foot"></div></div>`, { horizontal: true });
    failed.querySelector('.g-foot').append(
      this._button('failed', 'Retry', 'primary', () => { this.hideMissionFailed(); this._call('onRetryMission'); }),
      this._button('failed', 'Abandon', '', () => { this.hideMissionFailed(); this._call('onAbandonMission'); }));
  }

  showMissionComplete({ title = '', reward = 0, bonus = 0, stats = [], unlocked = null } = {}) {
    const n = this.screens.complete.node;
    const money = (v) => (typeof v === 'number' ? euro(v) : esc(v));
    n.querySelector('.g-title').textContent = title;
    n.querySelector('.g-reward').innerHTML =
      (reward ? `<span>${money(reward)}<small>Reward</small></span>` : '') +
      (bonus ? `<span class="bonus">+${money(bonus)}<small>Bonus</small></span>` : '');
    n.querySelector('dl').innerHTML = stats.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('');
    const u = n.querySelector('.g-unlock');
    u.hidden = !unlocked;
    u.innerHTML = unlocked ? `<b>Unlocked</b> ${esc(unlocked)}` : '';
    this._open('complete');
  }

  hideMissionComplete() { this._close('complete'); }

  showMissionFailed({ title = '', reason = '' } = {}) {
    const n = this.screens.failed.node;
    n.querySelector('.g-title').textContent = title;
    n.querySelector('.g-reason').textContent = reason;
    this._open('failed');
  }

  hideMissionFailed() { this._close('failed'); }

  // ---------------------------------------------------------------- HUD

  _buildHud() {
    const hud = this.hud = this._add('div', 'g-hud hidden', `
      <div class="h-damage"></div>
      <div class="h-objective"><div class="h-tag">Objective</div><div class="h-obj"></div><div class="h-sub"></div><div class="h-timer"></div></div>
      <div class="h-status">
        <div class="h-money"></div>
        <div class="h-heat">${BADGE.repeat(5)}</div>
        <div class="h-weapon"><span class="h-wicon"></span><span class="h-wtext"><b></b><span class="h-ammo"></span></span></div>
        <div class="h-env"><span class="h-clock"></span><span class="h-weather"></span></div>
        <div class="h-fps"></div>
      </div>
      <div class="h-mapblock">
        <div class="h-bars">
          <div class="h-bar health"><i></i></div>
          <div class="h-bar stamina"><i></i></div>
        </div>
        <div class="h-mapcol">
          <div class="h-map"><div class="h-mapinner"></div><span class="h-north">N</span></div>
          <div class="h-place"><b class="h-street"></b><span class="h-area"></span></div>
        </div>
      </div>
      <div class="h-speedo">
        <div class="h-dial">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <circle class="track" cx="100" cy="100" r="84" transform="rotate(135 100 100)" stroke-dasharray="${ARC_LEN} 999"/>
            <circle class="value" cx="100" cy="100" r="84" transform="rotate(135 100 100)" stroke-dasharray="0 999"/>
            <circle class="ticks" cx="100" cy="100" r="72" transform="rotate(135 100 100)" pathLength="360" stroke-dasharray="1.2 25.8" />
            <g class="needle"><path d="M97.5 46L100 14l2.5 32z"/></g>
          </svg>
          <div class="h-speed">0</div><div class="h-unit">km/h</div><div class="h-gear">N</div>
        </div>
        <div class="h-rev"><i></i></div>
        <div class="h-veh"><span class="h-vname"></span><div class="h-vhealth"><i></i></div></div>
        <div class="h-fuel"><span>E</span><div class="h-fuelbar"><i></i><b></b><b></b><b></b></div><span>F</span></div>
      </div>
      <div class="h-cross"><i></i><i></i><i></i><b></b></div>
      <div class="h-hit"><i></i><i></i><i></i><i></i></div>
      <div class="h-prompt"></div>
      <div class="h-hint"></div>
      <div class="h-chaos"><b></b><span></span><em></em><i></i></div>`);
    // ticks only along the 270 degree sweep
    hud.querySelector('.ticks').setAttribute('stroke-dasharray', `${'1 26 '.repeat(10)}1 999`);

    this.minimapCanvas = el('canvas');
    this.minimapCanvas.width = this.minimapCanvas.height = 256;
    hud.querySelector('.h-mapinner').appendChild(this.minimapCanvas);

    const q = (s) => hud.querySelector(s);
    this.h = {
      damage: q('.h-damage'), objective: q('.h-objective'), obj: q('.h-obj'), sub: q('.h-sub'), timer: q('.h-timer'),
      money: q('.h-money'), heat: q('.h-heat'), pips: [...hud.querySelectorAll('.h-heat svg')],
      weapon: q('.h-weapon'), wicon: q('.h-wicon'), wname: q('.h-wtext b'), ammo: q('.h-ammo'),
      clock: q('.h-clock'), weather: q('.h-weather'), fps: q('.h-fps'),
      health: q('.health i'), healthBar: q('.health'), stamina: q('.stamina i'), staminaBar: q('.stamina'),
      street: q('.h-street'), area: q('.h-area'),
      speedo: q('.h-speedo'), arc: q('.value'), needle: q('.needle'), speed: q('.h-speed'), gear: q('.h-gear'),
      rev: q('.h-rev i'), revBar: q('.h-rev'), vname: q('.h-vname'), vhealth: q('.h-vhealth i'), vbar: q('.h-vhealth'), fuel: q('.h-fuelbar i'), fuelBar: q('.h-fuel'),
      cross: q('.h-cross'), hit: q('.h-hit'), prompt: q('.h-prompt'), hint: q('.h-hint'), status: q('.h-status'),
      chaos: q('.h-chaos'), chaosN: q('.h-chaos b'), chaosLabel: q('.h-chaos span'), chaosScore: q('.h-chaos em'), chaosBar: q('.h-chaos i'),
    };
  }

  setHudVisible(visible) { this.hud.classList.toggle('hidden', !visible); }

  updateHud(s) {
    const c = this._hud;
    const h = this.h;
    // Runs fn only when the (already rounded) value differs from last frame.
    const on = (key, value, fn) => { if (c[key] !== value) { c[key] = value; fn(value); } };
    const text = (node) => (v) => { node.textContent = v ?? ''; };

    on('health', Math.round(clamp01(s.health / 100) * 200), (v) => {
      h.health.style.transform = `scaleY(${v / 200})`;
      h.healthBar.classList.toggle('low', v <= 50);
    });
    on('stamina', Math.round(clamp01(s.stamina / 100) * 200), (v) => { h.stamina.style.transform = `scaleY(${v / 200})`; });
    on('lowStamina', !!s.lowStamina, (v) => h.staminaBar.classList.toggle('low', v));

    // money count-up
    const money = Math.round(s.money || 0);
    const now = performance.now();
    if (c.moneyTo === undefined) { c.moneyTo = c.moneyShown = money; h.money.textContent = euro(money); }
    else if (c.moneyTo !== money) {
      h.money.classList.toggle('down', money < c.moneyTo);
      h.money.classList.add('changing');
      c.moneyFrom = c.moneyShown; c.moneyTo = money; c.moneyStart = now;
    }
    if (c.moneyShown !== c.moneyTo) {
      const t = Math.min(1, (now - c.moneyStart) / 700);
      c.moneyShown = Math.round(c.moneyFrom + (c.moneyTo - c.moneyFrom) * (1 - (1 - t) ** 3));
      h.money.textContent = euro(c.moneyShown);
      if (t >= 1) h.money.classList.remove('changing', 'down');
    }

    on('heat', Math.max(0, Math.min(5, Math.round(s.heat || 0))), (v) => {
      h.pips.forEach((p, i) => p.classList.toggle('on', i < v));
      h.heat.classList.toggle('active', v > 0);
    });
    on('searching', !!s.heatSearching, (v) => h.heat.classList.toggle('searching', v));

    const w = s.weapon;
    on('wid', w ? w.id : null, (v) => {
      h.weapon.classList.toggle('show', !!v);
      if (v) h.wicon.innerHTML = weaponIcon(v);
    });
    if (w) {
      on('wname', w.name, text(h.wname));
      on('ammo', ammoText(w), text(h.ammo));
      on('dry', !w.melee && !w.clip, (v) => h.ammo.classList.toggle('dry', v));
    }

    on('clock', s.clock, text(h.clock));
    on('weather', s.weather, (v) => { h.weather.innerHTML = WEATHER[v] ? svg(WEATHER[v]) : ''; h.weather.title = v || ''; });
    on('fps', s.fps == null ? null : Math.round(s.fps), (v) => { h.fps.textContent = v == null ? '' : `${v} FPS`; });
    on('street', s.street, text(h.street));
    on('area', s.area, text(h.area));

    on('objective', s.objective || null, (v) => {
      h.objective.classList.toggle('has-obj', !!v);
      h.obj.textContent = v || '';
      if (v) { h.objective.classList.remove('flash'); void h.objective.offsetWidth; h.objective.classList.add('flash'); }
    });
    on('objectiveSub', s.objectiveSub || null, text(h.sub));
    on('timer', s.timer == null ? null : Math.max(0, Math.ceil(s.timer)), (v) => {
      h.objective.classList.toggle('has-timer', v != null);
      h.timer.textContent = v == null ? '' : `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
      h.timer.classList.toggle('urgent', v != null && v < 10);
    });

    on('inVehicle', !!s.inVehicle, (v) => h.speedo.classList.toggle('show', v));
    if (s.inVehicle) {
      const kmh = Math.round(Math.abs(s.speedKmh || 0));
      on('speed', kmh, (v) => {
        const f = clamp01(v / SPEED_MAX);
        h.speed.textContent = v;
        h.arc.setAttribute('stroke-dasharray', `${(f * ARC_LEN).toFixed(1)} 999`);
        h.needle.setAttribute('transform', `rotate(${(-135 + f * 270).toFixed(1)} 100 100)`);
      });
      on('gear', s.gear, text(h.gear));
      on('rpm', Math.round(clamp01(s.rpm) * 60), (v) => {
        h.rev.style.clipPath = `inset(0 ${100 - (v / 60) * 100}% 0 0)`;
        h.revBar.classList.toggle('redline', v > 52);
      });
      on('vname', s.vehicleName, text(h.vname));
      on('ev', !!s.electric, (v) => { h.fuelBar.classList.toggle('ev', v); h.fuelBar.firstElementChild.textContent = v ? '0' : 'E'; h.fuelBar.lastElementChild.textContent = v ? '100%' : 'F'; });   // a battery, not a tank
      on('fuel', Math.round(clamp01(s.fuel ?? 1) * 100), (v) => { h.fuel.style.transform = `scaleX(${v / 100})`; h.fuelBar.classList.toggle('low', v < 15); h.fuelBar.classList.toggle('empty', v <= 0); });
      on('vhealth', Math.round(clamp01(s.vehicleHealth ?? 1) * 100), (v) => {
        h.vhealth.style.transform = `scaleX(${v / 100})`;
        h.vbar.classList.toggle('low', v < 35);
      });
    }

    on('prompt', s.prompt || null, (v) => {
      h.prompt.classList.toggle('show', !!v);
      if (!v) return;
      // "F  Enter Corrib GT": a short leading token is the key.
      const m = /^\s*(LMB|RMB|Space|Shift|Tab|Esc|Enter|F\d|[A-Z0-9])\s+(.+)$/.exec(v);
      h.prompt.innerHTML = m ? `<kbd>${esc(m[1])}</kbd><span>${esc(m[2])}</span>` : `<span>${esc(v)}</span>`;
    });
    on('aiming', !!s.aiming, (v) => h.cross.classList.toggle('show', v));
    on('hit', !!s.hitMarker, (v) => h.hit.classList.toggle('show', v));
    on('damage', Math.round(clamp01(s.damageFlash) * 50), (v) => { h.damage.style.opacity = v / 50; });
  }

  // A key hint low on the screen ("Tab  Hold for the weapon wheel"). An empty key shows the text alone.
  hint(key, message, seconds = 6) {
    const n = this.h.hint;
    n.innerHTML = (key ? `<kbd>${esc(key)}</kbd>` : '') + `<span>${esc(message)}</span>`;
    n.classList.add('show');
    clearTimeout(this.timers.hint);
    this.timers.hint = setTimeout(() => n.classList.remove('show'), seconds * 1000);
  }

  hideHint() { clearTimeout(this.timers.hint); this.h.hint.classList.remove('show'); }

  // "+€5" drifting up beside the money counter when a pickup is collected.
  cashPop(label, kind = '') {
    const host = this.h.status;
    while (host.querySelectorAll('.h-pop').length > 5) host.querySelector('.h-pop').remove();
    const t = el('span', `h-pop ${kind}`, esc(label));
    t.style.top = (0.15 + (host.querySelectorAll('.h-pop').length % 4) * 1.35) + 'em';   // several at once stack instead of overprinting
    host.appendChild(t);
    setTimeout(() => t.remove(), 1100);
  }

  // Combo counter for smashing things in quick succession. Pass null to hide it.
  setChaos(s) {
    const h = this.h, c = this._hud;
    if (!s) { if (c.chaosOn) { c.chaosOn = false; h.chaos.classList.remove('show'); } return; }
    if (!c.chaosOn) { c.chaosOn = true; h.chaos.classList.add('show'); }
    if (c.chaosN !== s.n) { c.chaosN = s.n; h.chaosN.textContent = `×${s.n}`; h.chaos.classList.remove('bump'); void h.chaos.offsetWidth; h.chaos.classList.add('bump'); h.chaos.classList.toggle('hot', s.n >= 8); }
    if (c.chaosLabel !== s.label) { c.chaosLabel = s.label; h.chaosLabel.textContent = s.label; }
    if (c.chaosScore !== s.score) { c.chaosScore = s.score; h.chaosScore.textContent = s.score ? `+€${s.score}` : ''; }
    const w = Math.round(clamp01(s.left) * 40);
    if (c.chaosBar !== w) { c.chaosBar = w; h.chaosBar.style.transform = `scaleX(${w / 40})`; }
  }

  // ---------------------------------------------------------------- captions

  _buildCaptions() {
    this.areaTitle = this._add('div', 'g-area', `<h2></h2>${DIVIDER}<p></p>`);
    this.subtitle = this._add('div', 'g-subtitle', '<b></b><span></span>');
    this.intro = this._add('div', 'g-intro', `<div class="g-intro-band"><div class="g-kicker"></div><h2></h2>${DIVIDER}<p></p></div>`);
    this.banner = this._add('div', 'g-banner', '<div><h2></h2><p></p></div>');
    this.toasts = this._add('div', 'g-toasts');
  }

  // Shows a transient element, restarting its entry animation and hide timer.
  _flash(node, key, ms) {
    clearTimeout(this.timers[key]);
    node.classList.remove('open');
    void node.offsetWidth;
    node.classList.add('open');
    this.timers[key] = setTimeout(() => node.classList.remove('open'), ms);
  }

  toast(message, kind = 'info') {
    const icons = {
      info: '<path d="M12 11v7M12 6v2"/>',
      money: '<path d="M17 6.5A7 7 0 1 0 17 17.5M4 10h9M4 14h8"/>',
      warn: '<path d="M12 3l10 18H2zM12 10v5M12 17v2"/>',
      success: '<path d="M4 13l5 5L20 6"/>',
    };
    const t = el('div', `g-toast ${icons[kind] ? kind : 'info'}`, `${svg(icons[kind] || icons.info)}<span>${esc(message)}</span>`);
    this.toasts.appendChild(t);
    while (this.toasts.children.length > 5) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 4000);
  }

  showAreaTitle(title, subtitle = '') {
    this.areaTitle.querySelector('h2').textContent = title;
    this.areaTitle.querySelector('p').textContent = subtitle;
    this._flash(this.areaTitle, 'area', 4200);
  }

  showSubtitle(speaker, line, seconds = 3) {
    this.subtitle.querySelector('b').textContent = speaker ? `${speaker}: ` : '';
    this.subtitle.querySelector('span').textContent = line;
    this._flash(this.subtitle, 'subtitle', seconds * 1000);
  }

  showMissionIntro(number, title, subtitle = '') {
    this.intro.querySelector('.g-kicker').textContent = `Mission ${number}`;
    this.intro.querySelector('h2').textContent = title;
    this.intro.querySelector('p').textContent = subtitle;
    this._flash(this.intro, 'intro', 3500);
  }

  showBanner(kind, line = '') {
    const head = BANNERS[kind] || String(kind).toUpperCase();
    this.banner.dataset.kind = kind;
    this.banner.querySelector('h2').textContent = head;
    this.banner.querySelector('p').textContent = line && line.toUpperCase() !== head ? line : '';
    this._flash(this.banner, 'banner', 3000);
  }

  // ---------------------------------------------------------------- dialogue

  _buildDialogue() {
    this.dialogue = this._add('div', 'g-dialogue', `<div class="g-letter top"></div><div class="g-letter bottom"></div>
      <div class="g-talk">
        <div class="g-plate"><b></b><span></span></div>
        <div class="g-speech"><p><span></span><span class="rest"></span></p><ol></ol><div class="g-advance"><kbd>E</kbd> Continue</div></div>
      </div>`);
  }

  showDialogue({ speaker = '', role = '', text: line = '', choices = null, canAdvance = true } = {}) {
    const d = this.dialogue;
    if (!d.classList.contains('open')) {
      window.addEventListener('keydown', this._onDialogueKey, true);
      window.addEventListener('mousedown', this._onDialogueClick, true);
      d.classList.add('open');
      this.root.classList.add('g-talking');
    }
    clearInterval(this.timers.type);
    this.dlg = { text: String(line), choices: choices || [], canAdvance, shown: 0, done: false, sel: 0 };
    d.classList.remove('done', 'advance');
    d.querySelector('.g-plate b').textContent = speaker;
    d.querySelector('.g-plate span').textContent = role;
    const list = d.querySelector('ol');
    list.innerHTML = '';
    this.dlg.choices.forEach((choice, i) => {
      const li = el('li');
      const b = el('button', '', `<kbd>${i + 1}</kbd><span>${esc(choice)}</span>`);
      b.type = 'button';
      b.addEventListener('mouseenter', () => this._pickChoice(i, false));
      b.addEventListener('click', () => this._pickChoice(i, true));
      li.appendChild(b);
      list.appendChild(li);
    });
    this._type(0);
    this.timers.type = setInterval(() => this._type(this.dlg.shown + 1), 22);
  }

  _type(n) {
    const g = this.dlg;
    g.shown = Math.min(n, g.text.length);
    const [a, b] = this.dialogue.querySelectorAll('p span');
    a.textContent = g.text.slice(0, g.shown);
    b.textContent = g.text.slice(g.shown);
    if (g.shown >= g.text.length && n > 0) this._finishTyping();
  }

  _finishTyping() {
    const g = this.dlg;
    clearInterval(this.timers.type);
    if (g.done) return;
    g.done = true;
    this._type(g.text.length);
    this.dialogue.classList.add('done');
    this.dialogue.classList.toggle('advance', g.canAdvance && !g.choices.length);
    if (g.choices.length) this._pickChoice(0, false);
  }

  _pickChoice(i, confirm) {
    const g = this.dlg;
    if (!g.done) return;
    const buttons = this.dialogue.querySelectorAll('ol button');
    if (i < 0 || i >= buttons.length) return;
    if (!confirm && g.sel !== i) this._sound('move');
    g.sel = i;
    buttons.forEach((b, j) => b.classList.toggle('sel', i === j));
    if (confirm && !g.chosen) {
      g.chosen = true;
      this._sound('select');
      this._call('onDialogueChoice', i);
    }
  }

  _advance() {
    const g = this.dlg;
    if (!g.done) this._finishTyping();
    else if (g.choices.length) this._pickChoice(g.sel, true);
    else if (g.canAdvance) { this._sound('select'); this._call('onDialogueAdvance'); }
  }

  _onDialogueKey(e) {
    if (this.stack.length) return;
    const g = this.dlg;
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
    if (['KeyE', 'Enter', 'NumpadEnter', 'Space'].includes(e.code)) {
      if (!e.repeat) this._advance();
    } else if (digit && g.choices.length) {
      if (!e.repeat) this._pickChoice(+digit[1] - 1, true);
    } else if (g.choices.length && (e.code === 'ArrowUp' || e.code === 'KeyW')) {
      this._pickChoice((g.sel + g.choices.length - 1) % g.choices.length, false);
    } else if (g.choices.length && (e.code === 'ArrowDown' || e.code === 'KeyS')) {
      this._pickChoice((g.sel + 1) % g.choices.length, false);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  _onDialogueClick(e) {
    if (this.stack.length || e.button !== 0 || e.target.closest?.('.g-dialogue button')) return;
    const g = this.dlg;
    if (!g.done) this._finishTyping();
    else if (!g.choices.length) this._advance();
  }

  hideDialogue() {
    clearInterval(this.timers.type);
    window.removeEventListener('keydown', this._onDialogueKey, true);
    window.removeEventListener('mousedown', this._onDialogueClick, true);
    this.dialogue.classList.remove('open', 'done', 'advance');
    this.root.classList.remove('g-talking');
  }

  // ---------------------------------------------------------------- weapon wheel

  _buildWheel() {
    this.wheel = this._add('div', 'g-wheel', '<div class="g-ring"><svg viewBox="-100 -100 200 200"></svg><div class="g-needle"></div><div class="g-hub"><b></b><span></span><small>Release Tab to select</small></div></div>');
  }

  showWeaponWheel(weapons = [], currentId = null) {
    const open = this.wheel.classList.contains('open');
    this.weapons = weapons;
    this.currentId = currentId;
    const ring = this.wheel.querySelector('.g-ring');
    ring.querySelectorAll('.g-slot').forEach((e) => e.remove());
    const n = weapons.length || 1;
    const pt = (a, r) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
    ring.querySelector('svg').innerHTML = weapons.map((w, i) => {
      const step = (Math.PI * 2) / n;
      const a = (i - 0.5) * step + 0.012, b = (i + 0.5) * step - 0.012;
      const big = b - a > Math.PI ? 1 : 0;
      return `<path class="seg${w.owned ? '' : ' locked'}${w.id === currentId ? ' current' : ''}" d="M${pt(a, 98)}A98 98 0 ${big} 1 ${pt(b, 98)}L${pt(b, 46)}A46 46 0 ${big} 0 ${pt(a, 46)}Z"/>`;
    }).join('');
    weapons.forEach((w, i) => {
      const a = (i / n) * Math.PI * 2;
      const slot = el('div', `g-slot${w.owned ? '' : ' locked'}`,
        `<kbd>${i + 1}</kbd>${weaponIcon(w.id)}<b>${esc(w.name)}</b><span>${w.owned ? ammoText(w) : 'Not owned'}</span>`);
      slot.style.left = `${50 + Math.sin(a) * 36}%`;
      slot.style.top = `${50 - Math.cos(a) * 36}%`;
      ring.appendChild(slot);
    });
    if (!open) {
      this.wheelVec = [0, 0];
      this.hovered = null;
      this.wheel.querySelector('.g-needle').classList.remove('on');
      this.wheel.classList.add('open');
      window.addEventListener('mousemove', this._onWheelMove);
    }
    this._hover(this.hovered);
  }

  _onWheelMove(e) {
    const r = this.wheel.querySelector('.g-ring').getBoundingClientRect();
    let x, y;
    if (document.pointerLockElement) {
      // Pointer is locked: build a virtual stick from relative movement.
      x = this.wheelVec[0] + e.movementX;
      y = this.wheelVec[1] + e.movementY;
      const len = Math.hypot(x, y), max = r.width * 0.3;
      if (len > max) { x *= max / len; y *= max / len; }
      this.wheelVec = [x, y];
    } else {
      x = e.clientX - (r.left + r.width / 2);
      y = e.clientY - (r.top + r.height / 2);
    }
    const needle = this.wheel.querySelector('.g-needle');
    if (Math.hypot(x, y) < r.width * 0.09 || !this.weapons.length) { needle.classList.remove('on'); return; }
    needle.classList.add('on');
    needle.style.transform = `rotate(${Math.atan2(x, -y).toFixed(3)}rad)`;
    const n = this.weapons.length;
    const i = Math.round((Math.atan2(x, -y) / (Math.PI * 2)) * n + n) % n;
    if (i !== this.hovered) { this._hover(i); this._sound('move'); }
  }

  _hover(i) {
    this.hovered = i;
    this.wheel.querySelectorAll('.seg').forEach((p, j) => p.classList.toggle('hover', i === j));
    this.wheel.querySelectorAll('.g-slot').forEach((p, j) => p.classList.toggle('hover', i === j));
    const w = i == null ? this.weapons.find((x) => x.id === this.currentId) : this.weapons[i];
    this.wheel.querySelector('.g-hub b').textContent = w ? w.name : '';
    this.wheel.querySelector('.g-hub span').textContent =
      !w ? '' : !w.owned ? 'Not owned' : w.melee ? 'Melee' : ammoText(w);
  }

  _closeWheel(report) {
    if (!this.wheel.classList.contains('open')) return;
    this.wheel.classList.remove('open');
    window.removeEventListener('mousemove', this._onWheelMove);
    const w = this.hovered == null ? null : this.weapons[this.hovered];
    if (report && w && w.owned) { this._sound('select'); this._call('onSelectWeapon', w.id); }
  }

  hideWeaponWheel() { this._closeWheel(true); }

  // ---------------------------------------------------------------- fade & errors

  fade(toBlack, seconds = 0.5) {
    const f = this.fader;
    f.style.transition = `opacity ${Math.max(0, seconds)}s linear`;
    void f.offsetWidth;
    f.style.opacity = toBlack ? '1' : '0';
    f.classList.toggle('blocking', !!toBlack);
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, seconds) * 1000));
  }

  showFatalError(message) {
    this.fatal.innerHTML = `<div class="g-panel narrow"><div class="g-kicker">Something went wrong</div>
      <h2 class="g-title">The game has stopped</h2>${DIVIDER}<p>${esc(message)}</p>
      <button type="button" class="g-btn primary">Reload</button></div>`;
    this.fatal.querySelector('button').addEventListener('click', () => location.reload());
    this.fatal.classList.add('open');
  }
}
