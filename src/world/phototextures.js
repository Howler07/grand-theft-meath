// Photographic (CC0) ground / roof / foliage textures. They replace the procedural sets of the same name when the
// preset's textureQuality is 'high'; if a file is missing the procedural texture simply stays. See docs/ASSET_REGISTER.md.
import * as THREE from 'three';

const DIR = './assets/textures/';
// set name -> [folder, metres covered by one repeat]
const SETS = {
  asphalt: ['asphalt', 3], asphaltOld: ['asphalt', 4.3], pavement: ['footpath', 2.4], paving: ['paving', 3.5], kerb: ['kerb', 1.1],
  concrete: ['concrete', 3], grass: ['grass', 2.1], meadow: ['grass', 2.9], field: ['soil', 2.6], forestFloor: ['woodland', 3], bank: ['woodland', 3],
  gravel: ['gravel', 2], slate: ['slate', 2.9], bark: ['bark', 1],
  brickWall: ['brick', 2.5], renderWall: ['render', 2.0], stone: ['stonewall', 2.1],
  dash: ['dash', 1.6], rooftile: ['rooftile', 3.0],
};

export async function applyPhotoTextures(T, renderer) {
  const loader = new THREE.TextureLoader(); const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()); const cache = {};
  const load = (file, srgb, repeat = true) => (cache[file] ||= loader.loadAsync(DIR + file).then(t => {
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; return t;
  }));
  const jobs = Object.entries(SETS).map(async ([name, [dir, metres]]) => {
    const [map, normalMap, roughnessMap] = await Promise.all([load(dir + '/color.jpg', true), load(dir + '/normal.jpg'), load(dir + '/roughness.jpg')]);
    const old = T[name]; T[name] = { ...old, map, normalMap, roughnessMap, metres, photo: true }; if (old) for (const k of ['map', 'normalMap', 'roughnessMap']) old[k]?.dispose();
  });
  jobs.push((async () => {
    const [leaf, conifer, tuft, hedge] = await Promise.all([load('foliage/leafcard.png', true, false), load('foliage/conifer.png', true, false), load('foliage/tuft.png', true, false), load('foliage/hedge.jpg', true)]);
    T.leafCard?.map?.dispose(); T.leafCard = { map: leaf, photo: true }; T.coniferCard = { map: conifer }; T.grassTuft = { map: tuft }; T.hedge = { ...T.hedge, map: hedge, metres: 1.6, photo: true };
  })());
  for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.warn('photo texture missing, keeping the procedural one', r.reason);
  return T;
}
