// Detailed vehicle models: loads assets/models/vehicles/<type>.glb (built by tools/blender/build_vehicles.py), and owns the
// materials they share. Each file holds near + far geometry for the slots paint, trim, glass, head, tail, wheel, plus lit
// indicator shapes and the real dimensions, seat, axle and plate positions. Any type that fails to load keeps its procedural model.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VEHICLES } from './vehiclemodels.js';

const DIR = 'assets/models/vehicles/';
// swatches: colour, roughness, metalness - same order as SW in build_vehicles.py
const PALETTE = [['#1a1b1d', 0.6, 0], ['#08080a', 0.12, 0], ['#d6d8db', 0.12, 1], ['#aaadb2', 0.32, 0.85], ['#3a3c40', 0.35, 0.8], ['#161618', 0.88, 0], ['#8a8c8f', 0.4, 0.9], ['#2a2b2e', 0.6, 0.3], ['#232427', 0.65, 0], ['#303034', 0.85, 0], ['#78756e', 0.95, 0], ['#1c1d20', 0.75, 0], ['#cfd6dc', 0.04, 1], ['#e1e6eb', 0.1, 0.2], ['#d76e14', 0.25, 0], ['#960a0a', 0.2, 0], ['#050505', 1, 0], ['#cdd0d4', 0.15, 0.9], ['#82858a', 0.4, 0.7], ['#5a5a5c', 0.5, 0.2], ['#d6d0be', 0.4, 0.1], ['#263454', 0.9, 0], ['#d6a81e', 0.4, 0]];
const SLOTS = ['paint', 'trim', 'glass', 'head', 'tail', 'wheel'];
const loaded = {}; let shared = null, paintMap = null;

export const vehicleAsset = key => loaded[key] || null;
export const vehiclePaintMap = () => paintMap;

export function vehicleMaterials() {
  if (shared) return shared;
  const base = new Uint8Array(32 * 4), orm = new Uint8Array(32 * 4);
  for (let i = 0; i < 32; i++) { const [hex, r, m] = PALETTE[i] || PALETTE[0]; const c = parseInt(hex.slice(1), 16); base.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4); orm.set([255, r * 255, m * 255, 255], i * 4); }
  const tex = (d, cs) => { const t = new THREE.DataTexture(d, 32, 1); t.colorSpace = cs; t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
  const rm = tex(orm, THREE.NoColorSpace);
  const trim = new THREE.MeshStandardMaterial({ map: tex(base, THREE.SRGBColorSpace), roughnessMap: rm, metalnessMap: rm, roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 1.1 });
  // glass: vertex colour carries tint + opacity; reflections stay at full strength however clear the pane is
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.03, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.6 });
  glass.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
    vec3 gSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular; float gA = diffuseColor.a; float gN = clamp( gA + max( gSpec.r, max( gSpec.g, gSpec.b ) ), gA, 1.0 );
    gl_FragColor = vec4( ( max( outgoingLight - gSpec, vec3( 0.0 ) ) * gA + gSpec ) / max( gN, 0.001 ), gN );`); };
  const ind = new THREE.MeshStandardMaterial({ color: 0xff8a10, emissive: 0xff7a08, emissiveIntensity: 5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  return shared = { trim, glass, ind };
}

// Paint seen from behind (through the windows) is the dark inside of the shell, not body colour.
export function tunePaint(m) {
  m.map = paintMap; m.vertexColors = true; m.side = THREE.DoubleSide;
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.018 );'); };
  m.customProgramCacheKey = () => 'vehicle-paint'; return m;
}

// Wrap a flat livery onto the bodywork: reuse the paint triangles that face sideways (or backwards), with planar UVs.
function wrapDecal(geo, axis, sign, a0, a1, y0, y1) {
  const p = geo.attributes.position, n = geo.attributes.normal, idx = geo.index; const P = [], N = [], T = [];
  for (let i = 0; i < idx.count; i += 3) {
    let nn = 0, mn = 1e9, mx = -1e9, yn = 1e9, yx = -1e9, side = 0;
    for (let k = 0; k < 3; k++) { const j = idx.getX(i + k); nn += axis === 'x' ? n.getX(j) : n.getZ(j); const a = axis === 'x' ? p.getZ(j) : p.getX(j), y = p.getY(j); side += axis === 'x' ? p.getX(j) : p.getZ(j); mn = Math.min(mn, a); mx = Math.max(mx, a); yn = Math.min(yn, y); yx = Math.max(yx, y); }
    if (nn * sign < 1.6 || side * sign < 1.8 || mx < a0 || mn > a1 || yx < y0 || yn > y1) continue;
    for (let k = 0; k < 3; k++) { const j = idx.getX(i + k), x = p.getX(j), y = p.getY(j), z = p.getZ(j), nx = n.getX(j), ny = n.getY(j), nz = n.getZ(j); P.push(x + nx * 0.003, y + ny * 0.003, z + nz * 0.003); N.push(nx, ny, nz); const u = ((axis === 'x' ? z : x) - a0) / (a1 - a0); T.push((axis === 'x' ? sign > 0 : sign > 0) ? (axis === 'x' ? 1 - u : u) : (axis === 'x' ? u : 1 - u), (y - y0) / (y1 - y0)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); return g;
}
export const liveryGeometry = (geo, z0, z1, y0, y1) => [wrapDecal(geo, 'x', 1, z0, z1, y0, y1), wrapDecal(geo, 'x', -1, z0, z1, y0, y1)];

// Changes to the handling spec where the body is a different size or shape from the procedural one.
const TWEAK = { van: { belt: 1.28, hoodH: 1.15 }, suv: { belt: 1.08 }, fourx4: { belt: 1.12, hoodH: 1.02, clr: 0.25 }, police: { rear: 'suv', clr: 0.2, belt: 1.08, hoodH: 1.0, mass: 2050, roll: 0.55 }, sports: { belt: 0.8 } };

export async function loadVehicles(renderer, onProgress) {
  const keys = Object.keys(VEHICLES), loader = new GLTFLoader(); let done = 0;
  try { paintMap = await new THREE.TextureLoader().loadAsync(DIR + 'hatch_paint.png'); paintMap.flipY = false; paintMap.anisotropy = 8; paintMap.colorSpace = THREE.NoColorSpace; paintMap.needsUpdate = true; } catch (e) { console.warn('vehicle paint map missing, using built-in vehicles', e); return; }
  await Promise.all(keys.map(async key => {
    try {
      const g = await loader.loadAsync(DIR + key + '.glb'), meta = g.scene.userData, near = {}, far = {};
      g.scene.traverse(o => { if (!o.isMesh) return; const f = o.name.endsWith('_far'); (f ? far : near)[f ? o.name.slice(0, -4) : o.name] = o.geometry; });
      for (const s of SLOTS) if (!near[s] || !far[s]) throw new Error('missing part ' + s);
      const nums = [meta.len, meta.wid, meta.hgt, meta.wheelR, meta.fa, meta.ra, meta.track, meta.trackR, meta.roofZ, meta.roofY, ...(meta.seat || [NaN]), ...[meta.plateF, meta.plateR].flatMap(p => p ? [p.y, p.z, p.tilt] : [NaN])];
      if (!nums.every(Number.isFinite)) throw new Error('incomplete metadata'); // physics needs every one of these
      Object.assign(VEHICLES[key], { len: meta.len, wid: meta.wid, hgt: meta.hgt, wb: meta.fa - meta.ra, wheelR: meta.wheelR }, TWEAK[key]);
      loaded[key] = { near, far, meta };
    } catch (e) { console.warn('vehicle model ' + key + ' unavailable, using built-in shape', e); }
    onProgress?.(++done / keys.length);
  }));
}
