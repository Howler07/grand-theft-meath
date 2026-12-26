// Realistic people: loads the character models (Microsoft Rocketbox, MIT) and the motion clips (Rocketbox + Quaternius, CC0)
// baked by tools/blender/people_build.py. Geometry, materials, textures and clips are shared by every character on screen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { IS_TOUCH } from '../core/device.js';

const DIR = './assets/models/people/';
// What each model looks like, so a requested look (role, sex, age, colours) can be matched to the closest one.
// [file, sex, roles, age, hair, top, skin]
const CAST = [
  ['male_adult_07', 'm', 'player shopper', 0, '#1c1612', '#4a4d4a', 0], ['female_adult_07', 'f', 'player shopper', 0, '#4a3020', '#43302a', 0],
  ['male_adult_02', 'm', 'shopper commuter tourist', 0, '#1c1612', '#b8a88e', 0], ['male_adult_03', 'm', 'old shopper fixer', 1, '#c9c7c0', '#4a4744', 0], ['male_adult_05', 'm', 'old shopper tourist', 1, '#8a8a86', '#c9b888', 0],
  ['male_adult_06', 'm', 'shopper tourist', 0, '#4a3323', '#b02a26', 0], ['male_adult_08', 'm', 'commuter shopper', 0, '#4a3323', '#9cc0e4', 0], ['male_adult_10', 'm', 'thug shopper', 0, '#141210', '#7a2422', 0],
  ['male_adult_12', 'm', 'shopper commuter', 0, '#141210', '#33475f', 2], ['male_adult_13', 'm', 'shopper old', 1, '#6b4a2b', '#55585c', 0], ['male_adult_14', 'm', 'old shopper commuter', 1, '#8a7a66', '#7f8a84', 0],
  ['male_adult_17', 'm', 'thug shopper', 0, '#141210', '#1d4aa0', 1], ['male_adult_20', 'm', 'thug shopper', 0, '#2b2320', '#3a2a22', 0],
  ['female_adult_01', 'f', 'shopper tourist', 0, '#c9a25c', '#d8688c', 0], ['female_adult_02', 'f', 'commuter shopper', 0, '#3a2018', '#dcdcd8', 0], ['female_adult_05', 'f', 'shopper commuter', 0, '#1c1612', '#dfa8a6', 0],
  ['female_adult_08', 'f', 'shopper tourist', 0, '#2b2320', '#8a8a86', 0], ['female_adult_09', 'f', 'shopper old commuter', 1, '#4a3020', '#6a5c4c', 0], ['female_adult_13', 'f', 'old shopper', 1, '#d9c79a', '#4c4c50', 0],
  ['female_adult_14', 'f', 'shopper old', 1, '#3a2a1e', '#a59c8e', 0], ['female_adult_15', 'f', 'commuter shopper', 0, '#6e3a1e', '#4a4f88', 0], ['female_adult_17', 'f', 'shopper tourist', 0, '#c9a25c', '#5cae7c', 0],
  ['business_male_03', 'm', 'business', 0, '#2b2320', '#2a2a2e', 0], ['business_female_02', 'f', 'business', 0, '#b98a4a', '#5a2a26', 0], ['construction_male_08', 'm', 'delivery', 0, '#1c1612', '#e8e02a', 1],
  ['police_male_07', 'm', 'police', 0, '#1c1612', '#262a3c', 0], ['sports_male_04', 'm', 'jogger', 0, '#4a3323', '#20407a', 0], ['sports_female_02', 'f', 'jogger', 0, '#2b2320', '#9a9a9c', 0],
];

// A phone gets a smaller crowd: one or two faces for every kind of person, half the download and half the memory.
const PHONE_SKIP = new Set(['male_adult_05', 'male_adult_06', 'male_adult_08', 'male_adult_12', 'male_adult_13', 'male_adult_14', 'male_adult_17', 'male_adult_20',
  'female_adult_02', 'female_adult_05', 'female_adult_08', 'female_adult_13', 'female_adult_14', 'female_adult_15', 'female_adult_17', 'business_female_02', 'sports_female_02']);

export const people = { ready: false, avatars: new Map(), clips: { m: {}, f: {} }, bones: [], parent: [], index: {}, bind: { m: null, f: null } };
const _c = new THREE.Color(); const rgb = h => { _c.set(h); return [Math.sqrt(_c.r), Math.sqrt(_c.g), Math.sqrt(_c.b)]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Skin, cloth and hair out of one picture per person. Skin is told from cloth by its colour: it keeps a soft sheen, and light that
// only half reaches it (the edge of a shadow, a cheek turning away) goes warm, as it does through real skin. Cloth gets a fine
// weave close up and a little down on its edges. Hair is thinned out at the tips instead of being cut off along a line.
function dress(m) {
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 pA = diffuseColor.rgb; float pg = 1.0 - pA.g / max( pA.r, 1e-3 ), pb = 1.0 - pA.b / max( pA.g, 1e-3 );
      float pSkin = smoothstep( 0.14, 0.26, pg ) * ( 1.0 - smoothstep( 0.66, 0.8, pg ) ) * smoothstep( 0.12, 0.26, pb ) * smoothstep( 0.02, 0.07, pA.r );
      { vec2 w = vMapUv * 620.0; float f = 1.0 - smoothstep( 0.25, 0.8, max( fwidth( w.x ), fwidth( w.y ) ) ); float t = sin( w.x * 6.2832 ) * sin( w.y * 6.2832 ); diffuseColor.rgb *= ( 1.0 + t * 0.09 * f * ( 1.0 - pSkin ) ) * mix( 1.0, 0.9, pSkin ); }`)
      .replace('#include <alphatest_fragment>', `{ float n = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5; diffuseColor.a = smoothstep( 0.16, 0.82, diffuseColor.a + n * 0.22 * step( diffuseColor.a, 0.94 ) ); if ( diffuseColor.a < 0.06 ) discard; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( max( roughnessFactor, 0.62 ), clamp( roughnessFactor * 0.82, 0.36, 0.58 ), pSkin );')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 vw = normalize( vViewPosition ); float nv = dot( normal, vw ); if ( nv < 0.12 ) normal = normalize( normal + vw * ( 0.12 - nv ) * 1.6 ); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      { float full = dot( directionalLights[ 0 ].color, vec3( 0.333 ) ) * dot( diffuseColor.rgb, vec3( 0.333 ) ) * RECIPROCAL_PI, l = clamp( dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) / max( full, 1e-4 ), 0.0, 1.0 ), k = 4.0 * l * ( 1.0 - l ) * pSkin;
        reflectedLight.directDiffuse *= mix( vec3( 1.0 ), vec3( 1.32, 0.96, 0.84 ), k ); reflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), vec3( 1.07, 0.99, 0.95 ), pSkin ); }
      #endif
      { float rim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 ); reflectedLight.indirectDiffuse *= 1.0 + rim * 0.45 * ( 1.0 - pSkin ); }`);
  };
  m.customProgramCacheKey = () => 'gtm-person';
}

let pending = null;
// Resolves true when everything is in memory, false when the procedural characters should be used instead. Never rejects.
export function loadPeople(renderer, onProgress) {
  return pending || (pending = load(renderer, onProgress).catch(e => { console.warn('Character models could not be loaded, using the simple ones.', e); return false; }));
}
async function load(renderer, onProgress) {
  const loader = new GLTFLoader(); let done = 0; const total = CAST.length + 1; const get = async f => { const g = await loader.loadAsync(DIR + f + '.glb'); onProgress?.(++done / total); return g; };
  const [clipFile, ...files] = await Promise.all([get('clips'), ...CAST.map(async c => { if (IS_TOUCH && PHONE_SKIP.has(c[0])) { done++; return null; } try { return await get(c[0]); } catch (e) { if (c[2].startsWith('player')) throw e; console.warn('Missing character model', c[0], e); return null; } })]);
  const X = clipFile.scene.userData, names = people.bones = X.bones; names.forEach((n, i) => { people.index[n] = i; }); people.bind.m = X.bindM; people.bind.f = X.bindF;
  people.parent = names.map(n => { const o = clipFile.scene.getObjectByName(n); return people.index[o.parent?.name] ?? -1; });
  for (const a of clipFile.animations) {
    const u = X.clips[a.name], sex = a.name[0], clip = a.name.slice(2), n = a.tracks[0].times.length, nb = names.length, q = new Float32Array(n * nb * 4); let hip = null;
    for (const t of a.tracks) { const [bone, prop] = t.name.split('.'); if (prop === 'position') { hip = new Float32Array(t.values); continue; } const b = people.index[bone]; for (let f = 0; f < n; f++) for (let k = 0; k < 4; k++) q[(f * nb + b) * 4 + k] = t.values[f * 4 + k]; }
    people.clips[sex][clip] = { name: clip, n, fps: u.fps, dur: (n - 1) / u.fps, loop: u.loop, speed: u.speed || 0, q, hip };
  }
  files.forEach((g, i) => {
    if (!g) return; const [name, sex, roles, age, hair, top, skin] = CAST[i], lods = []; let material = null, height = 1.75;
    g.scene.traverse(o => { if (!o.isMesh) return; lods[o.name.startsWith('lod1') ? 1 : 0] = o.geometry; material = o.material; });
    lods[0].computeBoundingBox(); height = lods[0].boundingBox.max.y; for (const L of lods) L.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.0);
    material.side = THREE.DoubleSide; material.alphaToCoverage = true; material.normalScale.set(0.9, 0.9); if (!IS_TOUCH) dress(material); const an = Math.min(4, renderer?.capabilities.getMaxAnisotropy() || 1);
    for (const t of [material.map, material.normalMap, material.roughnessMap]) if (t) { t.anisotropy = an; renderer?.initTexture(t); }
    const av = { name, sex, roles: roles.split(' '), age, hair: rgb(hair), top: rgb(top), skin, height, lods, material, users: 0 }; people.avatars.set(name, av);
    // A child has her own, smaller skeleton: her bind pose is read from her file, and she gets her own copy of the women's clips
    // with the hip travel and the walking speeds brought down to her leg length.
    if (roles === 'family') av.child = true;   /* (kept out of the crowd the same way) */
    if (roles === 'child') {
      g.scene.updateMatrixWorld(true); const v = new THREE.Vector3(); av.child = true; av.bind = names.map(n => { const o = g.scene.getObjectByName(n); return o ? o.getWorldPosition(v).toArray() : [0, 0, 0]; });
      const r = av.bind[0][1] / people.bind[sex][0][1]; av.clips = {}; for (const k in people.clips[sex]) { const c = people.clips[sex][k]; av.clips[k] = { ...c, speed: c.speed * r, hip: c.hip ? c.hip.map(x => x * r) : c.hip }; }
    }
  });
  people.ready = true; return true;
}

const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 10007) / 10007; };
const DARK = { '#8d5a3b': 2, '#c08a62': 1 };
// Closest model for a look. The same look always gives the same person, except in the crowd where rarely used ones are preferred.
export function chooseAvatar(look) {
  if (look.model && people.avatars.has(look.model)) return people.avatars.get(look.model);
  const role = look.age === 'old' ? 'old' : look.role || 'shopper', hair = rgb(look.hair || '#4a3323'), top = rgb(look.top || '#555555'), skin = DARK[look.skin] || 0, seed = `${look.top}${look.hair}${look.skin}${(look.height || 1.7).toFixed(3)}`; let best = null, bs = 1e9;
  for (const a of people.avatars.values()) {
    if (a.roles[0] === 'player' || a.child) continue; let s = a.roles.includes(role) ? 0 : role === 'old' && a.age ? 0.5 : 8; if (a.sex !== look.sex) s += 4; if (role !== 'old' && a.age) s += 0.35;
    if (!look.crowd) s += Math.abs(a.skin - skin) * 0.8 + dist(a.hair, hair) * 0.9 + dist(a.top, top) * 0.7; else s += a.users * 0.6; s += hash(a.name + seed) * (look.crowd ? 1 : 0.15); if (s < bs) { bs = s; best = a; }
  }
  return best;
}
