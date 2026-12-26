// Global configuration, quality presets and persisted settings.
export const VERSION = '1.0.0-phase1';
export const SAVE_KEY = 'gtm.save.v1';
export const SETTINGS_KEY = 'gtm.settings.v1';
// Show the real names of shops, pubs and landmarks from the map data on their fronts (plain lettering, no logos).
// Set to false to give every business an invented name instead. Mission and crime locations are always fictional.
export const REAL_NAMES = true;

// Regions: the world is region-based so later phases (Trim, Kells, Dunshaughlin, Ashbourne...) can be
// added as extra data packages produced by tools/build_world.mjs without engine changes.
export const REGIONS = {
  navan: { name: 'Navan', nameGa: 'An Uaimh', url: './data/navan.world.json', spawn: [8, 14] },
};

export const QUALITY = {
  low:    { textureQuality: 'low',  pixelRatio: 1,    resolutionScale: 0.8, shadows: 'off',  ambientOcclusion: false, bloom: false, antialias: false, renderDistance: 260, lights: 0,  rain: 2500, physicalPaint: false, envSize: 64,  treeLodDist: 70,  propDist: 110, msaa: 0, grass: 0 },
  // phones and tablets (core/device.js): no photo textures to download or hold in memory, no shadows, a short view
  mobile: { textureQuality: 'low',  pixelRatio: 1.5,  resolutionScale: 1,   shadows: 'off',  ambientOcclusion: false, bloom: false, antialias: false, renderDistance: 200, lights: 0,  rain: 1500, physicalPaint: false, envSize: 64,  treeLodDist: 55,  propDist: 90,  msaa: 0, grass: 0 },
  medium: { textureQuality: 'high', pixelRatio: 1.25, resolutionScale: 1,   shadows: 'low',  ambientOcclusion: false, bloom: true,  antialias: true,  renderDistance: 380, lights: 4,  rain: 5000, physicalPaint: true,  envSize: 128, treeLodDist: 90, propDist: 170, msaa: 4, grass: 7 },
  high:   { textureQuality: 'high', pixelRatio: 1.5,  resolutionScale: 1,   shadows: 'high', ambientOcclusion: true,  bloom: true,  antialias: true,  renderDistance: 520, lights: 8,  rain: 8000, physicalPaint: true,  envSize: 256, treeLodDist: 120, propDist: 230, msaa: 4, grass: 11 , carReflections: true },
  ultra:  { textureQuality: 'high', pixelRatio: 2,    resolutionScale: 1,   shadows: 'high', ambientOcclusion: true,  bloom: true,  antialias: true,  renderDistance: 700, lights: 12, rain: 12000, physicalPaint: true, envSize: 256, treeLodDist: 200, propDist: 300, msaa: 4, grass: 16, aoSamples: 14 , carReflections: true },
};

export const DEFAULT_SETTINGS = {
  quality: 'high', renderDistance: 520, shadows: 'high', ambientOcclusion: true, bloom: true, antialias: true, resolutionScale: 1,
  trafficDensity: 1, pedestrianDensity: 1, fov: 62, mouseSensitivity: 1, invertY: false,
  masterVolume: 0.8, musicVolume: 0.45, sfxVolume: 0.85, showFps: false, subtitles: true,
  kidA: false,               // KidA comes along (pause menu)
  kinB: false,              // KinB and baby BabyC come along (pause menu)
  dynamicResolution: true,   // lower the drawing resolution a step at a time when the frame rate cannot hold, and raise it again when it can
};

export function loadSettings() {
  try { const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); if (s) return { ...DEFAULT_SETTINGS, ...s }; } catch (e) { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
// Applying a preset copies its user-facing values into the settings object.
export function applyPreset(settings, name) {
  const q = QUALITY[name]; if (!q) return settings;
  return { ...settings, quality: name, renderDistance: q.renderDistance, shadows: q.shadows, ambientOcclusion: q.ambientOcclusion, bloom: q.bloom, antialias: q.antialias, resolutionScale: q.resolutionScale };
}

// One in-game day lasts this many real seconds.
export const DAY_LENGTH = 24 * 60;
// Physics collision groups (membership bits).
export const CG = { GROUND: 1, STATIC: 2, VEHICLE: 4, CHAR: 8, PROP: 16, NPC: 32 };
export const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
