// Downloads that fail once are tried again. A host on the open web now and then refuses one of the many requests a page makes
// at once (a 503 on a single texture was seen on the first public load), and one missing texture or model would otherwise stay
// missing for the whole session. Three more attempts, spaced out, before the loader's own error handling takes over.
import * as THREE from 'three';
for (const L of [THREE.ImageLoader, THREE.FileLoader]) {
  const load = L.prototype.load;
  L.prototype.load = function (url, onLoad, onProgress, onError) { let n = 0; const go = () => load.call(this, url, onLoad, onProgress, e => { if (++n > 3) { if (onError) onError(e); else console.error('could not load', url, e); return; } setTimeout(go, 500 * n * n); }); return go(); };
}
export async function fetchRetry(url, tries = 4) {
  for (let n = 0; ; n++) {
    try { const r = await fetch(url); if (r.ok || r.status === 404 || n >= tries - 1) return r; } catch (e) { if (n >= tries - 1) throw e; }
    await new Promise(r => setTimeout(r, 500 * (n + 1) * (n + 1)));
  }
}
