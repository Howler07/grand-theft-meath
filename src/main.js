// Grand Theft Meath - bootstrap, game state machine and main loop.
import { CarProbe } from './entities/carprobe.js';
import './core/retryload.js';
import { IS_TOUCH } from './core/device.js';
import { TouchControls } from './ui/touch.js';
import * as THREE from 'three';
import './fx/shaderpatches.js';
import { Pipeline } from './fx/pipeline.js';
import { QUALITY, REGIONS, VERSION, loadSettings, saveSettings, applyPreset } from './core/config.js';
import { Input } from './core/input.js';
import { Physics } from './physics/physics.js';
import { createTextures } from './world/textures.js';
import { applyPhotoTextures } from './world/phototextures.js';
import { GrassField } from './world/grassfield.js';
import { createProps } from './world/props.js';
import { Environment } from './world/environment.js';
import { World } from './world/world.js';
import { UI } from './ui/ui.js';
import { MapView } from './ui/mapview.js';
import { AudioEngine } from './audio/audio.js';
import { Particles } from './fx/particles.js';
import { LightGlow } from './fx/lightglow.js';
import { VehicleManager } from './entities/vehicle.js';
import { loadVehicles } from './entities/vehicleassets.js';
import { Player, CameraRig } from './entities/player.js';
import { Character, PLAYER_LOOKS, randomLook } from './entities/character.js';
import { VEHICLES, createVehicleVisual } from './entities/vehiclemodels.js';
import { loadPeople } from './entities/characterassets.js';
import { loadWeaponModels } from './game/weapons.js';
import { clamp, damp, fmtClock } from './core/util.js';
import { installSystems } from './game/systems.js';

class Game {
  constructor() {
    this.canvas = document.getElementById('game'); this.settings = loadSettings(); this.quality = QUALITY[this.settings.quality] || QUALITY.high;
    if (IS_TOUCH) { this.settings = { ...applyPreset(this.settings, 'mobile'), trafficDensity: 0.5, pedestrianDensity: 0.6, dynamicResolution: true }; this.quality = QUALITY.mobile; }   // a phone gets the light settings whatever was saved
    this.params = new URLSearchParams(location.search);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; this.renderer.info.autoReset = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.15, 6000); this.camera.position.set(0, 40, 80);
    this.clock = new THREE.Clock(); this.state = 'loading'; this.time = 0; this.frame = 0; this.fps = 60; this.inputBlocked = false; this.cheats = {};
    this.input = new Input(this.canvas); this.physics = new Physics(); this.audio = new AudioEngine();
    this.ui = new UI(document.getElementById('ui'), this.uiCallbacks()); this.ui.setSettings?.(this.settings);
    if (IS_TOUCH) this.touch = new TouchControls(this);
    this.hud = { prompt: null }; this.blips = []; this.route = null; this.waypoint = null; this.area = ''; this.street = '';
    window.addEventListener('resize', () => this.resize()); window.game = this;
    this.input.onLockChange = locked => this.onLockChange(locked);
    this.canvas.addEventListener('click', () => { this.audio.init?.(); this.audio.resume?.(); if (this.state === 'playing' && !this.ui.isMenuOpen()) this.input.lock(); });
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('pointerdown', () => { if (!this.audioStarted) { this.audioStarted = true; Promise.resolve(this.audio.init?.()).then(() => { this.applyVolumes(); if (this.state === 'menu') this.audio.startMusic('menu'); }); } }, { capture: true });
  }
  uiCallbacks() {
    return {
      getSettings: () => this.settings, onSettingsChanged: s => this.onSettings(s), onUiSound: n => this.audio.playOneShot('ui_' + n, { volume: 0.5 }),
      onNewGame: id => this.newGame(id), onContinue: () => this.continueGame(), onResume: () => this.resume(), onQuitToMenu: () => this.quitToMenu(), onSaveGame: () => this.saveGame(true),
      onToggleFamily: () => {},
      onOpenMap: () => this.openMap(true), onMapClick: (nx, ny, button) => this.onMapClick(nx, ny, button),
      onRetryMission: () => this.missions?.retry(), onAbandonMission: () => { this.missions?.abandon(); this.resume(); }, onMissionContinue: () => { this.missions?.continueAfterResult(); this.resume(); },
      onDialogueAdvance: () => this.dialogue?.advance(), onDialogueChoice: i => this.dialogue?.choose(i), onSelectWeapon: id => this.combat?.select(id),
    };
  }
  applyVolumes() { const s = this.settings; this.audio.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume }); }

  async boot() {
    const ui = this.ui; ui.showLoading(0.02, 'Waking up the Royal County…');
    await this.physics.init(); ui.showLoading(0.08, 'Mixing pebble-dash…'); await tick();
    this.textures = createTextures(this.renderer, { quality: this.quality.textureQuality }); if (this.quality.textureQuality === 'high') { ui.showLoading(0.13, 'Laying real tarmac…'); await applyPhotoTextures(this.textures, this.renderer); } ui.showLoading(0.16, 'Planting hedgerows…'); await tick();
    this.props = createProps({ textures: this.textures });
    this.env = new Environment(this); this.world = new World(this);
    await this.world.load(REGIONS.navan, this.textures, this.props, this.env, (p, t) => ui.showLoading(0.16 + p * 0.3, t));
    this.env.init(this.textures.noise.map, this.quality); this.setupComposer(); this.resize(); this.grass = this.textures.grassTuft ? new GrassField(this, this.textures.grassTuft.map) : null;
    this.fx = { smoke: new Particles(this.scene, 900, false), sparks: new Particles(this.scene, 400, true) }; this.glow = new LightGlow(this);
    ui.showLoading(0.47, 'Washing the cars…'); await loadVehicles(this.renderer, p => ui.showLoading(0.47 + p * 0.01, 'Washing the cars…')); // before any vehicle is created
    this.vehicles = new VehicleManager(this); this.cam = new CameraRig(this);
    this.mapView = new MapView(this.world); ui.showLoading(0.48, 'Drawing the map…'); await this.mapView.prerender(p => ui.showLoading(0.48 + p * 0.06, 'Drawing the map…'));
    this.ui.mapCanvas.addEventListener('mapwheel', e => { this.mapView.zoomAt(this.ui.mapCanvas, e.detail.deltaY, e.detail.nx, e.detail.ny); this.mapDirty = true; });
    { let drag = null; const mc = this.ui.mapCanvas; mc.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY }; }); window.addEventListener('mouseup', () => { drag = null; }); window.addEventListener('mousemove', e => { if (!drag || !this.ui.isMapOpen()) return; const r = mc.getBoundingClientRect(), k = mc.width / r.width; this.mapView.pan(mc, (e.clientX - drag.x) * k, (e.clientY - drag.y) * k); drag.x = e.clientX; drag.y = e.clientY; this.mapDirty = true; }); }
    if (!IS_TOUCH) await loadWeaponModels(this.renderer);   // a phone has no fighting controls and keeps the light stand-ins
    ui.showLoading(0.54, 'Waking the townspeople…'); await loadPeople(this.renderer, p => ui.showLoading(0.54 + p * 0.01, 'Waking the townspeople…')); // character models + motion clips, before anyone is created
    installSystems(this);
    const [sx, sz] = REGIONS.navan.spawn;
    await this.world.prebuild(sx, sz, Math.min(this.settings.renderDistance, 420), p => ui.showLoading(0.55 + p * 0.4, 'Building Navan, one house at a time…'));
    await this.warmUp();
    this.renderPortraits();
    window.__gtmBooted = true; ui.hideLoading(); this.toMenu();
    this.renderer.setAnimationLoop(() => this.loop());
    if (this.params.get('play')) this.newGame(this.params.get('play') === 'female' ? 'female' : 'male');
  }

  // One of every vehicle and a handful of townspeople are drawn once behind the loading screen. The first time a new kind of thing is drawn the
  // graphics card has to build its shader and take in its mesh and textures, which froze the game for a tenth of a second or more whenever a new
  // kind of car first came round a corner. Done here, that cost is paid before play starts.
  async warmUp() {
    try {
      const cam = this.camera, grp = new THREE.Group(), made = []; cam.position.set(0, 30, 60); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
      let i = 0; for (const key of Object.keys(VEHICLES)) { const v = createVehicleVisual(key, { taxi: key === 'saloon' }); v.group.position.set((i % 6 - 2.5) * 5, 0, Math.floor(i / 6) * 12 - 6); grp.add(v.group); i++; }
      let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (const role of ['shopper', 'business', 'thug', 'police', 'commuter', 'delivery', 'shopper', 'shopper']) { const ch = new Character(randomLook(rng, role)); ch.group.position.set((made.length - 3.5) * 1.5, 0, 14); ch.update(0.016, true); grp.add(ch.group); made.push(ch); }
      // one loose copy of every street prop (what a smashed one turns into), one of each pickup, a puff of smoke and a spark
      const loose = new THREE.Group(); let pi = 0; const one = K => { if (!K || !K.geometry) return; const m = new THREE.Mesh(K.geometry, K.material); m.castShadow = true; m.position.set((pi % 12 - 6) * 2, 0, -14 - Math.floor(pi / 12) * 2); pi++; loose.add(m); };
      for (const K of Object.values(this.props || {})) { if (Array.isArray(K)) K.forEach(one); else one(K); } grp.add(loose);
      try { for (const t of ['coin', 'cash', 'health', 'ammo', 'sliotar']) this.pickups?.spawn(t, pi++ % 5, 20, 1, 0, 0, true); } catch (err) { /* a pickup kind that does not exist */ }
      try { this.fx.smoke.emit(0, 1, 18, 0, 0, 0, 0.2, 1, 0, 0.5, 0.5, 0.5); this.fx.sparks.emit(1, 1, 18, 0, 0, 0, 0.2, 1, 0, 1, 0.8, 0.4); this.fx.smoke.update(0.001, 720); this.fx.sparks.update(0.001, 720); } catch (err) { /* effects are optional */ }
      grp.traverse(o => { o.frustumCulled = false; }); this.scene.add(grp);
      this.env.update(0, cam, cam.position);
      if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, cam);
      // Draw everything that has been built once, seen or not, behind the loading screen. On Windows the graphics layer finishes a shader
      // the first time it meets each new shape of mesh, and that stopped the game for a fifth of a second a few metres into a drive.
      const shown = [], culled = [];
      try { this.scene.traverse(o => { if (!o.visible) { o.visible = true; shown.push(o); } if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
        this.composer.render(0.016); this.renderer.getContext().finish(); }
      finally { for (const o of shown) o.visible = false; for (const o of culled) o.frustumCulled = true; }
      this.composer.render(0.016);
      this.scene.remove(grp); for (const ch of made) ch.dispose(); try { this.pickups?.clear(); } catch (err) { /* nothing to clear */ }
    } catch (err) { console.warn('warm-up skipped', err); }
  }

  // Character portraits for the selection screen, drawn once with the main renderer.
  renderPortraits() {
    const r = this.renderer, cv = r.domElement; const sc = new THREE.Scene(); sc.background = new THREE.Color(0x121821);
    sc.add(new THREE.HemisphereLight(0xcfe0ff, 0x30281e, 1.5)); const key = new THREE.DirectionalLight(0xfff0dc, 3.2); key.position.set(2, 3, 3); sc.add(key); const rim = new THREE.DirectionalLight(0x88aaff, 1.6); rim.position.set(-3, 2, -2); sc.add(rim);
    const cam = new THREE.PerspectiveCamera(30, 480 / 600, 0.1, 20); const pr = r.getPixelRatio(); const prevTM = r.toneMappingExposure;
    for (const id of ['male', 'female']) {
      const target = this.ui.characterCanvases?.[id]; if (!target) continue; const ch = new Character(PLAYER_LOOKS[id]); ch.group.rotation.y = id === 'male' ? 0.35 : -0.35; sc.add(ch.group); ch.update(0.016, true);
      const h = PLAYER_LOOKS[id].height; cam.position.set(0, h * 0.62, 4.2); cam.lookAt(0, h * 0.53, 0);
      r.setRenderTarget(null); r.setViewport(0, 0, 480 / pr, 600 / pr); r.setScissor(0, 0, 480 / pr, 600 / pr); r.setScissorTest(true); r.render(sc, cam);
      const c2 = target.getContext('2d'); c2.drawImage(cv, 0, cv.height - 600, 480, 600, 0, 0, target.width, target.height); sc.remove(ch.group); ch.dispose();
    }
    r.setScissorTest(false); r.setViewport(0, 0, cv.width / pr, cv.height / pr); r.toneMappingExposure = prevTM;
  }

  setupComposer() {
    const s = this.settings, q = this.quality; this.composer?.dispose();
    this.carProbe?.dispose(); this.carProbe = new CarProbe(this);
    this.composer = new Pipeline(this.renderer, this.scene, this.camera, { samples: s.antialias ? q.msaa ?? 4 : 0, bloom: s.bloom, ao: s.ambientOcclusion, aoSamples: q.aoSamples ?? 9 });
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight; const pr = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio) * this.settings.resolutionScale * (this.settings.dynamicResolution ? this.dynScale ?? 1 : 1);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = this.settings.fov; this.camera.updateProjectionMatrix(); if (this.cam) this.cam.fov = this.settings.fov;
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  }
  // Dynamic resolution. On a graphics card that cannot hold the frame rate at full resolution the picture is drawn a step smaller (never below 60%)
  // and stretched to the window; when there has been headroom for a while it is tried a step larger again. If that try fails, the next one waits
  // twice as long. Frames that say nothing about the graphics card are left out: paused, in a hidden tab, or a one-off stall.
  governor(rdt, force) {
    const s = this.settings; if (!s.dynamicResolution || (!force && this.params.has('slot'))) { if ((this.dynScale ?? 1) !== 1) { this.dynScale = 1; this.resize(); } return; }   // test runs (?slot=) keep full resolution so their pictures and timings compare
    const G = this._gov || (this._gov = { t: 0, n: 0, wait: 12, good: 0, raised: false });
    if (!force && (this.state !== 'playing' || document.hidden)) { G.t = 0; G.n = 0; return; }
    G.warm = (G.warm || 0) + rdt; if (!force && G.warm < 10) return;   // the first seconds are spent building the town and compiling shaders, which says nothing about steady play
    const avg = G.avg ?? 1 / 60; if (rdt > 0.05 && rdt > avg * 2.5) { G.avg = avg + (rdt - avg) * 0.05; return; } G.avg = avg + (rdt - avg) * 0.1;
    G.t += rdt; G.n++; if (G.t < 2) return;
    const fps = G.n / G.t, cur = this.dynScale ?? 1; G.t = 0; G.n = 0;
    if (fps < 50 && cur > 0.6) { this.dynScale = Math.max(0.6, Math.round((cur - (fps < 38 ? 0.2 : 0.1)) * 10) / 10); if (G.raised) G.wait = Math.min(120, G.wait * 2); G.raised = false; G.good = 0; this.resize(); }
    else if (fps > 57 && cur < 1) { G.good += 2; if (G.good >= G.wait) { this.dynScale = Math.min(1, Math.round((cur + 0.1) * 10) / 10); G.raised = true; G.good = 0; this.resize(); } }
    else G.good = 0;
  }
  onSettings(s) {
    const prev = this.settings; s = { ...s, kidA: prev.kidA, kinB: prev.kinB };   /* KidA is switched from the pause menu, not the settings sheet */ if (s.quality !== prev.quality) s = applyPreset(s, s.quality);
    this.settings = s; this.quality = QUALITY[s.quality] || QUALITY.high; saveSettings(s);
    const rebuild = s.antialias !== prev.antialias || s.ambientOcclusion !== prev.ambientOcclusion || s.bloom !== prev.bloom || s.quality !== prev.quality;
    this.env?.applyQuality({ ...this.quality, shadows: s.shadows }); if (rebuild && this.composer) this.setupComposer(); this.resize(); this.applyVolumes();
    if (s.quality !== prev.quality) this.ui.showSettings?.(s);
  }

  // ---------------- state changes ----------------
  toMenu() { this.state = 'menu'; this.ui.setHudVisible(false); this.input.unlock(); const save = this.saves?.summary(); this.ui.showMainMenu({ hasSave: !!save, saveSummary: save ? save.text : "" }); if (this.saves?.lostNote) { this.saves.lostNote = false; this.ui.toast('Your save could not be read, so it was set aside. Start a new game.', 'warn'); } this.audio.startMusic('menu'); this.focus = new THREE.Vector3(REGIONS.navan.spawn[0], 0, REGIONS.navan.spawn[1]); this.menuT = 0; }
  clearSession() { this.sessionEnd?.(); if (this.player) { this.player.leaveVehicleInstant(); this.player.dispose(); this.player = null; } this.vehicles.clear(); this.waypoint = null; this.route = null; }
  newGame(sex) { this.ui.hideMainMenu?.(); this.startSession({ sex, fresh: true }); }
  continueGame() { const data = this.saves?.load(); if (!data) { this.ui.toast('No save found', 'warn'); this.toMenu(); return; } this.startSession({ sex: data.sex, data }); }
  startSession({ sex, data, fresh }) {
    this.clearSession(); const [sx, sz] = REGIONS.navan.spawn; const p = this.player = new Player(this, sex);
    // ?at=x,z[,heading] in the address starts the session standing at that spot (used to show a street that has just been rebuilt)
    const at = (this.params.get('at') || '').split(',').map(Number), go = at.length >= 2 && at.every(Number.isFinite), face = go && at.length > 2 ? at[2] : data?.facing ?? 2.4;
    const px = go ? at[0] : data?.pos ? data.pos[0] : sx, pz = go ? at[1] : data?.pos ? data.pos[1] : sz; p.teleport(px, pz, face); this.cam.snap(face); this.focus = p.pos;
    this.profile = data?.profile || { sex, money: 250, stats: { distance: 0, missions: 0, playTime: 0 }, flags: {}, done: [], collected: [] };
    if (data) { p.health = data.health ?? 100; this.env.restore(data.env); } else { this.env.restore({ time: 9.5, weather: 'cloudy' }); }
    this.sessionStart?.(data, fresh);
    this.state = 'playing'; this.ui.setHudVisible(true); this.audio.startMusic('explore'); this.ui.fade?.(false, 0.8); this.input.lock(); this.area = ''; this.areaT = 0;
    if (Math.hypot(px - sx, pz - sz) > 300) this.world.prebuild(px, pz, 300, () => {});
  }
  quitToMenu() { this.saveGame(false); this.clearSession(); this.toMenu(); }
  pause() { if (this.state !== 'playing') return; this.state = 'paused'; this.input.unlock(); this.audio.setPaused?.(true); this.ui.showPause({ missionActive: !!this.missions?.active }); }
  resume() { if (this.state !== 'paused' && this.state !== 'playing') return; this.state = 'playing'; this.audio.setPaused?.(false); if (!this.ui.isMenuOpen()) this.input.lock(); }
  openMap(fromPause) { if (!this.player) return; const mc = this.ui.mapCanvas; if (!this.ui.isMapOpen() && !fromPause) { this.state = 'paused'; this.input.unlock(); this.ui.showMap({ legend: MAP_LEGEND }); } this.mapView.resetView(mc, this.player.x, this.player.z); this.mapDirty = true; }
  onMapClick(nx, ny, button) {
    if (button === 2) { this.waypoint = null; this.route = null; this.routeFor = null; } else { const w = this.mapView.mapToWorld(this.ui.mapCanvas, nx, ny); this.waypoint = { x: w.x, z: w.z }; this.routeT = 0; this.audio.playOneShot('ui_select', { volume: 0.5 }); }
    this.mapDirty = true;
  }
  onLockChange(locked) { if (!locked && this.state === 'playing' && !this.ui.isMenuOpen() && !this.suppressPause) this.pause(); }
  onKey(e) {
    if (e.repeat) return; if (this.state === 'playing' && !this.ui.isMenuOpen()) {
      if (e.code === 'KeyM') { this.openMap(false); e.preventDefault(); }
      else if (e.code === 'Escape' || e.code === 'KeyP') { this.pause(); e.preventDefault(); }
      else if (e.code === 'F5') { this.saveGame(true); e.preventDefault(); }
    }
  }
  saveGame(announce) { if (!this.player || !this.saves) return; const ok = this.saves.save(!announce); if (announce) this.ui.toast(ok ? 'Game saved' : 'Could not save here', ok ? 'success' : 'warn'); }

  // Destination for the minimap route: mission objective wins over the player's waypoint.
  navTarget() { return this.missions?.navTarget?.() || this.activities?.navTarget?.() || this.waypoint; }
  updateRoute(dt) {
    this.routeT = (this.routeT || 0) - dt; if (this.routeT > 0) return; this.routeT = 1.2; const t = this.navTarget(), p = this.player;
    if (!t) { this.route = null; return; } const d = Math.hypot(t.x - p.x, t.z - p.z);
    if (t === this.waypoint && d < 18) { this.waypoint = null; this.route = null; this.ui.toast('You have arrived', 'info'); return; }
    if (d < 25) { this.route = [p.x, p.z, t.x, t.z]; return; } const r = this.world.graph.routePoints(p.x, p.z, t.x, t.z); this.route = r ? this.world.graph.routePolyline(r, p.x, p.z, t.x, t.z) : [p.x, p.z, t.x, t.z]; this.routeColor = t === this.waypoint ? '#ff5fa2' : '#f6c945';
  }
  updateArea(dt) {
    this.areaT -= dt; if (this.areaT > 0) return; this.areaT = 0.7; const p = this.player; const n = this.world.graph.nearest(p.x, p.z, 45); this.street = n && n.edge.name ? n.edge.name : '';
    let best = null, bd = 1e9; for (const l of this.world.labels || []) { if (!/^place:(suburb|town|locality|neighbourhood|village|hamlet|quarter)/.test(l.k || '')) continue; const d = Math.hypot(l.x - p.x, l.z - p.z) * (l.k === 'place:town' ? 2.2 : 1); if (d < bd) { bd = d; best = l; } }
    const area = Math.hypot(p.x, p.z) < 420 ? 'Town Centre' : best && bd < 1400 ? best.n : 'County Meath';
    if (area !== this.area) { const first = !this.area; this.area = area; if (!first || true) this.ui.showAreaTitle(area, area === 'Town Centre' ? 'Navan · An Uaimh' : 'Navan'); }
  }

  // ---------------- main loop ----------------
  loop() {
    const tFrame = performance.now(); const rdt = clamp(this.clock.getDelta(), 0.001, 0.1), dt = rdt * (this.state === 'playing' ? this.timeScale ?? 1 : 1); this.frame++; this.fps += (1 / rdt - this.fps) * 0.05; this.renderer.info.reset(); this.governor(rdt);   // timeScale: slow motion while the weapon wheel is open
    if (this.state === 'menu') { this.menuT += dt; const a = this.menuT * 0.04 + 0.6; this.camera.position.set(Math.sin(a) * 85, 34 + Math.sin(this.menuT * 0.1) * 6, Math.cos(a) * 85 + 20); this.camera.lookAt(0, 6, 10); this.time += dt; this.world.graph.update(dt); this.ambient?.(dt); }
    else if (this.state === 'playing') this.updatePlaying(dt);
    else if (this.state === 'paused') { if (this.ui.isMapOpen() && (this.mapDirty || this.frame % 20 === 0)) { this.drawMap(); this.mapDirty = false; } }
    const f = this.focus || this.camera.position; const sim = this.state !== 'paused';
    this.env.update(sim ? dt : 0, this.camera, f); const tWorld = performance.now(); this.world.update(f.x, f.z, dt, this.quality); const worldMs = performance.now() - tWorld; this.grass?.update(this.camera.position, sim ? dt : 0); this.fx.smoke.update(sim ? dt : 0, this.renderer.domElement.height); this.fx.sparks.update(sim ? dt : 0, this.renderer.domElement.height); this.glow?.update(dt);
    if (this.state === 'playing') this.carProbe?.update(dt);   // real reflections on the car you are in
    this.touch?.update(); this.composer.render(dt); this.input.endFrame();
    // what a frame costs without the tile streaming, smoothed: the streamer fits its work into what is left of a 60th of a second
    this.busyMs = (this.busyMs ?? 8) + (Math.min(40, performance.now() - tFrame - worldMs) - (this.busyMs ?? 8)) * 0.2;
  }
  updatePlaying(dt) {
    const p = this.player; this.time += dt; this.profile.stats.playTime += dt; this.world.graph.update(dt);
    this.inputBlocked = this.ui.isMenuOpen() || !!this.dialogue?.blocking;
    this.preUpdate?.(dt); p.update(dt); this.midUpdate?.(dt);
    const steps = dt > 1 / 45 ? (dt > 1 / 22 ? 3 : 2) : 1, h = dt / steps; for (let i = 0; i < steps; i++) { this.vehicles.step(h); this.physics.step(h); this.vehicles.postStep(h); }
    this.vehicles.update(dt, p.x, p.z); this.postUpdate?.(dt); this.cam.update(dt);
    this.updateRoute(dt); this.updateArea(dt); this.profile.stats.distance += p.speed * dt;
    // audio listener + ambience
    const c = this.camera; this.audio.setListener?.(c.position, { x: this.cam.lookX, y: this.cam.lookY, z: this.cam.lookZ }, { x: 0, y: 1, z: 0 });
    this.audio.update?.(dt, { rain: this.env.cur.rain, wind: this.env.cur.wind ?? 0.3, timeOfDay: this.env.hour, urban: clamp(1 - Math.hypot(p.x, p.z) / 1800, 0.1, 1), inVehicle: p.inVehicle, indoorsMuffle: this.env.indoors ? 0.72 : 0 });
    this.updateHud(dt);
  }
  updateHud(dt) {
    const p = this.player, v = p.inVehicle ? p.vehicle : null, cb = this.combat, pol = this.police, ms = this.missions;
    let prompt = this.hud.prompt; if (!prompt && !v && p.nearVehicle && p.state === 'foot') prompt = 'F Enter ' + p.nearVehicle.name; if (!prompt && v && Math.abs(v.speed) < 2 && v.health <= 0) prompt = 'F Get out, this one is finished';
    const obj = ms?.hudObjective?.() || this.activities?.hudObjective?.() || null;
    this.ui.updateHud({ health: p.health, stamina: p.stamina, lowStamina: p.staminaLock > 0, money: this.profile.money, heat: pol?.level || 0, heatSearching: !!pol?.searching, weapon: cb?.hudWeapon?.() || null,
      clock: fmtClock(this.env.hour), weather: this.env.weather, fps: this.settings.showFps ? this.fps : null, street: this.street, area: this.area,
      objective: obj?.text || null, objectiveSub: obj?.sub || null, timer: obj?.timer ?? null,
      inVehicle: !!v, speedKmh: v ? v.kmh : 0, gear: v ? v.gearName : '', rpm: v ? v.rpm : 0, vehicleName: v ? v.name : '', vehicleHealth: v ? v.health : 1, fuel: v ? v.fuel : 1, electric: v ? !!v.spec.electric : false,
      prompt, aiming: p.aiming, hitMarker: cb?.hitMarker > 0, damageFlash: p.damageFlash });
    this.hud.prompt = null;
    if (this.frame % 2 === 0) { this.collectBlips(); this.mapView.drawMinimap(this.ui.minimapCanvas, { x: p.x, z: p.z, heading: v ? v.heading : this.cam.yaw, zoom: v ? 120 + Math.min(110, Math.abs(v.speed) * 4) : 85, route: this.route, routeColor: this.routeColor, blips: this.blips }); }
  }
  collectBlips() {
    const b = this.blips; b.length = 0; if (this.waypoint) b.push({ x: this.waypoint.x, z: this.waypoint.z, type: 'waypoint' });
    const lv = this.player.lastVehicle; if (lv && !lv.disposed && !this.player.inVehicle) b.push({ x: lv.x, z: lv.z, type: 'vehicle' });
    this.addBlips?.(b);
  }
  drawMap() { this.collectBlips(); const p = this.player; this.mapView.drawMap(this.ui.mapCanvas, { player: { x: p.x, z: p.z, heading: p.heading }, route: this.route, routeColor: this.routeColor, blips: this.blips, waypoint: this.waypoint }); }
}
const MAP_LEGEND = [{ color: '#f0b840', label: 'Story mission' }, { color: '#ffe14d', label: 'Objective' }, { color: '#ff5fa2', label: 'Your waypoint' }, { color: '#58c7ff', label: 'Side job' }, { color: '#9fe870', label: 'Garage / repair' }, { color: '#f2c21b', label: 'Filling station' }, { color: '#ffffff', label: 'Your last vehicle' }, { color: '#5aa0ff', label: 'Garda' }];
const tick = () => new Promise(r => setTimeout(r, 0));
const game = new Game();
game.boot().catch(e => { console.error(e); game.ui.showFatalError?.(String(e && e.stack || e)); });
