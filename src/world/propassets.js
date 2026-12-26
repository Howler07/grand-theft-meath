// Shared materials for street furniture: one lit material that picks a surface (cast iron paint, galvanised steel,
// timber, granite...) per vertex from a texture array, plus a canvas atlas for lettering.
// Everything here is synchronous; photographic images are copied into the arrays when they arrive.
import * as THREE from 'three';

const SIZE = 512;
export const SURFACE = { paint: 0, galv: 1, wood: 2, granite: 3, concrete: 4, steel: 5, bark: 6, plain: 7 };
// metres covered by one repeat of each surface
export const SURFACE_SIZE = [0.45, 0.5, 0.9, 0.55, 1.6, 0.4, 0.9, 1];
const LAYERS = 8;

const colorData = new Uint8Array(SIZE * SIZE * 4 * LAYERS);
const normalData = new Uint8Array(SIZE * SIZE * 4 * LAYERS); // rgb = normal, a = roughness factor (128 = 1)

function arrayTexture(data, srgb) {
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, LAYERS);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// periodic value noise
function noise(seed) {
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  return (u, v, f) => {
    const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const a = hash(xi % f, yi % f), b = hash((xi + 1) % f, yi % f), c = hash(xi % f, (yi + 1) % f), d = hash((xi + 1) % f, (yi + 1) % f);
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// fill one layer from height (for the normal), tone (0..1 sRGB grey multiplier) and roughness factor functions
function synth(layer, tone, height, rough, bump) {
  const H = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) H[y * SIZE + x] = height(x / SIZE, y / SIZE);
  const base = layer * SIZE * SIZE * 4;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, o = base + i * 4;
    const dx = (H[y * SIZE + ((x + 1) % SIZE)] - H[y * SIZE + ((x + SIZE - 1) % SIZE)]) * bump;
    const dy = (H[((y + 1) % SIZE) * SIZE + x] - H[((y + SIZE - 1) % SIZE) * SIZE + x]) * bump;
    const l = Math.hypot(dx, dy, 1);
    normalData[o] = 128 - (dx / l) * 127; normalData[o + 1] = 128 - (dy / l) * 127; normalData[o + 2] = 128 + (1 / l) * 127;
    normalData[o + 3] = Math.max(0, Math.min(255, rough(x / SIZE, y / SIZE) * 128));
    const t = tone(x / SIZE, y / SIZE);
    const c = Array.isArray(t) ? t : [t, t, t];
    for (let k = 0; k < 3; k++) colorData[o + k] = Math.max(0, Math.min(255, c[k] * 255));
    colorData[o + 3] = 255;
  }
}

function buildProcedural() {
  const n = noise(11), m = noise(29), k = noise(53);
  // painted cast iron: orange-peel relief, faint streaks of weathering
  synth(SURFACE.paint,
    (u, v) => 0.9 + 0.08 * m(u, v, 5) + 0.05 * (k(u, v, 24) - 0.5),
    (u, v) => n(u, v, 96) * 0.6 + n(u, v, 32) * 0.4,
    (u, v) => 0.8 + 0.45 * m(u, v, 9) * k(u, v, 40) + 0.15, 1.4);
  // galvanised steel: angular spangle
  const pts = [];
  const rnd = noise(91);
  for (let gy = 0; gy < 14; gy++) for (let gx = 0; gx < 14; gx++) pts.push([(gx + rnd(gx / 14, gy / 14, 14)) / 14, (gy + rnd((gx + 7) / 14, (gy + 3) / 14, 14)) / 14, rnd((gx + 3) / 14, (gy + 9) / 14, 14)]);
  const cell = (u, v) => {
    let best = 9, val = 0.5;
    const gx = Math.floor(u * 14), gy = Math.floor(v * 14);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = (gx + i + 14) % 14, cy = (gy + j + 14) % 14, p = pts[cy * 14 + cx];
      let du = u - p[0], dv = v - p[1]; du -= Math.round(du); dv -= Math.round(dv);
      const d = du * du + dv * dv;
      if (d < best) { best = d; val = p[2]; }
    }
    return val;
  };
  synth(SURFACE.galv,
    (u, v) => 0.82 + 0.14 * cell(u, v) + 0.1 * (m(u, v, 6) - 0.5),
    (u, v) => n(u, v, 64) * 0.3,
    (u, v) => 0.75 + 0.5 * cell(v, u) + 0.2 * k(u, v, 11), 0.8);
  // brushed steel / brass
  synth(SURFACE.steel,
    (u, v) => 0.9 + 0.1 * n(u * 0.05, v, 256) + 0.03 * (m(u, v, 8) - 0.5),
    (u, v) => n(u * 0.02, v, 200),
    (u, v) => 0.8 + 0.4 * n(u * 0.05, v, 128), 0.9);
  // plain (plastic, glass, canvas, card)
  synth(SURFACE.plain, (u, v) => 0.95 + 0.05 * k(u, v, 64), (u, v) => n(u, v, 128) * 0.3, () => 1, 0.5);
  // placeholders until the photographs arrive
  const flat = (layer, r, g, b) => synth(layer, () => [r, g, b], () => 0, () => 1, 0);
  flat(SURFACE.wood, 0.52, 0.39, 0.27); flat(SURFACE.granite, 0.7, 0.69, 0.67); flat(SURFACE.concrete, 0.66, 0.65, 0.62); flat(SURFACE.bark, 0.4, 0.33, 0.26);
}

function photo(url, layer, target, apply) {
  new THREE.ImageLoader().load(url, (img) => {
    const c = document.createElement('canvas'); c.width = c.height = SIZE;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, SIZE, SIZE);
    const src = g.getImageData(0, 0, SIZE, SIZE).data, base = layer * SIZE * SIZE * 4;
    apply(target.image.data, src, base);
    target.needsUpdate = true;
  });
}
const copyRGB = (dst, src, base) => { for (let i = 0; i < src.length; i += 4) { dst[base + i] = src[i]; dst[base + i + 1] = src[i + 1]; dst[base + i + 2] = src[i + 2]; } };

function labelAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const g = c.getContext('2d');
  const regions = {};
  const region = (name, x, y, w, h, draw) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore();
    regions[name] = { u0: x / 1024, v0: 1 - (y + h) / 1024, u1: (x + w) / 1024, v1: 1 - y / 1024 };
  };
  const write = (s, x, y, size, color, font = 'Georgia, "Times New Roman", serif', max) => {
    g.fillStyle = color; g.font = `bold ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y, max);
  };
  const SANS = 'Arial, Helvetica, sans-serif';
  const GOLD = '#d8ae4a';
  // lettering for the dual recycling bins (transparent ground)
  for (const [name, x, top, bottom] of [['binGeneral', 0, 'BRUSCAR', 'LITTER'], ['binRecycle', 256, 'ATHCHÚRSÁIL', 'RECYCLING']]) {
    region(name, x, 0, 256, 192, (w) => {
      write(top, w / 2, 48, 34, GOLD, undefined, w - 14); write(bottom, w / 2, 100, 42, GOLD, undefined, w - 12);
      g.fillStyle = GOLD; g.fillRect(30, 134, w - 60, 6); g.fillRect(60, 150, w - 120, 3);
    });
  }
  region('postPlate', 512, 0, 256, 192, (w, h) => {
    g.fillStyle = '#e9e6da'; g.fillRect(0, 0, w, h); g.fillStyle = '#14673a'; g.fillRect(8, 8, w - 16, 40);
    write('POST · LITREACHA', w / 2, 29, 23, '#ffffff', SANS, w - 24);
    g.fillStyle = '#333'; for (let i = 0; i < 6; i++) g.fillRect(24, 68 + i * 19, i % 2 ? 150 : 208, 5);
  });
  region('postLetter', 768, 0, 256, 96, (w, h) => { write('P O S T', w / 2, h / 2, 46, '#e2c56a'); });
  region('busFlag', 0, 192, 384, 448, (w, h) => {
    g.fillStyle = '#f4c400'; g.fillRect(0, 0, w, h); g.strokeStyle = '#141414'; g.lineWidth = 12; g.strokeRect(10, 10, w - 20, h - 20);
    write('STAD BHUS', w / 2, 66, 50, '#141414', SANS, w - 50); write('BUS STOP', w / 2, 122, 56, '#141414', SANS, w - 50);
    g.fillStyle = '#141414'; g.beginPath(); g.roundRect(76, 176, 232, 190, 30); g.fill();
    g.fillStyle = '#f4c400'; g.fillRect(100, 205, 184, 78); g.fillStyle = '#141414'; g.fillRect(188, 205, 8, 78);
    for (const x of [122, 262]) { g.fillStyle = '#f4c400'; g.beginPath(); g.arc(x, 322, 18, 0, 7); g.fill(); }
    g.fillStyle = '#141414'; g.fillRect(100, 366, 38, 34); g.fillRect(246, 366, 38, 34);
  });
  region('timetable', 384, 192, 320, 448, (w, h) => {
    g.fillStyle = '#f2f2ec'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b3a63'; g.fillRect(0, 0, w, 62);
    write('AMCHLÁR · TIMETABLE', w / 2, 32, 25, '#ffffff', SANS, w - 16);
    g.strokeStyle = '#9aa0a6'; g.lineWidth = 2;
    for (let r = 0; r < 14; r++) {
      const y = 92 + r * 24; g.beginPath(); g.moveTo(14, y + 11); g.lineTo(w - 14, y + 11); g.stroke();
      write(`${String(6 + r).padStart(2, '0')}:${r % 2 ? '45' : '15'}`, 52, y, 17, '#1a1a1a', SANS);
      g.fillStyle = '#555'; for (const x of [112, 180, 248]) g.fillRect(x, y - 3, 38 + ((r * x) % 17), 5);
    }
  });
  const finger = (name, y, ga, en) => region(name, 0, y, 768, 128, (w, h) => {
    g.fillStyle = '#141516'; g.fillRect(0, 0, w, h); g.strokeStyle = GOLD; g.lineWidth = 6; g.strokeRect(9, 9, w - 18, h - 18);
    write(ga, w / 2, 40, 38, '#e8e2cc', undefined, w - 40); write(en, w / 2, 88, 54, '#f6f1dd', undefined, w - 40);
  });
  finger('finger0', 640, 'Lár an Bhaile', 'TOWN CENTRE');
  finger('finger1', 768, 'Páirc na hAbhann', 'RIVERSIDE PARK');
  finger('finger2', 896, 'Leabharlann', 'LIBRARY');
  region('infoMap', 704, 192, 320, 224, (w, h) => {
    g.fillStyle = '#e9e3cc'; g.fillRect(0, 0, w, h); g.fillStyle = '#5b3a1e'; g.fillRect(0, 0, w, 38); write('AN UAIMH · NAVAN', w / 2, 20, 22, '#f5eeda', undefined, w - 14);
    g.fillStyle = '#b9cf9d'; g.fillRect(12, 48, 190, 164);
    g.strokeStyle = '#6f9fc4'; g.lineWidth = 12; g.beginPath(); g.moveTo(12, 190); g.bezierCurveTo(70, 160, 110, 120, 202, 62); g.stroke();
    g.strokeStyle = '#fbf8ee'; g.lineWidth = 6; for (const [a, b, c2, d] of [[30, 60, 190, 200], [110, 48, 90, 212], [12, 116, 202, 140]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c2, d); g.stroke(); }
    g.fillStyle = '#c22a22'; g.beginPath(); g.arc(104, 126, 7, 0, 7); g.fill();
    g.fillStyle = '#3c342a'; for (let i = 0; i < 9; i++) g.fillRect(214, 56 + i * 17, 90 - (i % 3) * 18, 5);
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { texture: tex, regions };
}

let cache = null;

export function propAssets() {
  if (cache) return cache;
  buildProcedural();
  const col = arrayTexture(colorData, true), nrm = arrayTexture(normalData, false);
  const base = 'assets/textures/';
  const root = new URL('../../', import.meta.url).href;
  for (const [name, layer] of [['wood', SURFACE.wood], ['granite', SURFACE.granite]]) {
    photo(`${root}${base}props/${name}_color.jpg`, layer, col, copyRGB);
    photo(`${root}${base}props/${name}_normal.jpg`, layer, nrm, copyRGB);
  }
  photo(`${root}${base}concrete/color.jpg`, SURFACE.concrete, col, copyRGB);
  photo(`${root}${base}concrete/normal.jpg`, SURFACE.concrete, nrm, copyRGB);
  photo(`${root}${base}bark/color.jpg`, SURFACE.bark, col, copyRGB);
  photo(`${root}${base}bark/normal.jpg`, SURFACE.bark, nrm, copyRGB);

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uSurfColor = { value: col }; sh.uniforms.uSurfNormal = { value: nrm };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 matl; attribute vec2 puv; varying vec3 vMatl; varying vec2 vPUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMatl = matl; vPUv = puv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray uSurfColor, uSurfNormal; varying vec3 vMatl; varying vec2 vPUv;')
      .replace('#include <map_fragment>', 'float surfLayer = floor(vMatl.x + 0.5); diffuseColor.rgb *= texture(uSurfColor, vec3(vPUv, surfLayer)).rgb; vec4 surfN = texture(uSurfNormal, vec3(vPUv, surfLayer));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMatl.y * surfN.a * 1.99, 0.06, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMatl.z;')
      .replace('#include <normal_fragment_maps>', `{
        vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vPUv), st1 = dFdy(vPUv);
        vec3 q1perp = cross(q1, normal), q0perp = cross(normal, q0);
        vec3 T = q1perp * st0.x + q0perp * st1.x, B = q1perp * st0.y + q0perp * st1.y;
        float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
        vec3 mapN = surfN.xyz * 2.0 - 1.0;
        normal = normalize(T * (mapN.x * sc) + B * (mapN.y * sc) + normal * mapN.z);
      }`);
  };
  material.customProgramCacheKey = () => 'gtm-prop-surface';
  material.name = 'propMaterial';

  const labels = labelAtlas();
  const decal = new THREE.MeshStandardMaterial({ map: labels.texture, alphaTest: 0.45, roughness: 0.45, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  decal.name = 'propLabels';

  cache = { material, decal, regions: labels.regions };
  return cache;
}
