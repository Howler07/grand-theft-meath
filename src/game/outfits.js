// A change of clothes. The lead's jumper (or jacket) is repainted on a copy of the model's own texture, so the face, the
// hands and everything else stay exactly as they were. Bought in a clothes shop or picked from the wardrobe in the flat;
// a change made out of sight of the Garda also loses them (game/rooms.js, game/interiors.js).
import * as THREE from 'three';

export const OUTFITS = [
  { id: 'own', name: 'Your own clothes', c: null },
  { id: 'navy', name: 'Navy jumper', c: '#1d2f55' },
  { id: 'grey', name: 'Grey hoodie', c: '#7b8087' },
  { id: 'black', name: 'Black jacket', c: '#1b1c20' },
  { id: 'wine', name: 'Wine fleece', c: '#74202c' },
  { id: 'mustard', name: 'Mustard rain jacket', c: '#c99a22' },
  { id: 'sky', name: 'County blue jersey', c: '#3f8fd0' },
  { id: 'hiviz', name: 'Hi-vis jacket', c: '#cfe01c' },
];
const cache = new Map();
const hsv = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d > 1e-6) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; };
const rgbOf = (h, s, v, out, i) => { const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c; let r = 0, g = 0, b = 0; if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; } out[i] = (r + m) * 255; out[i + 1] = (g + m) * 255; out[i + 2] = (b + m) * 255; };

// The lead's texture with everything of the top's colour turned into the new one. null when it cannot be done (no picture to
// work on, or a top too grey to tell from the rest of the picture).
function repaint(map, from, to) {
  const img = map?.image; if (!img || !img.width) return null; const A = new THREE.Color(from), B = new THREE.Color(to);
  const [h0, s0, v0] = hsv(A.r, A.g, A.b), [h1, s1, v1] = hsv(B.r, B.g, B.b); if (s0 < 0.2) return null;
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0);
  let px; try { px = c.getImageData(0, 0, cv.width, cv.height); } catch (e) { return null; } const d = px.data; let hit = 0, sumV = 0;
  // first pass: how bright the cloth is in the picture (the painted colour and the picture never agree exactly)
  for (let i = 0; i < d.length; i += 16) { const q = hsv(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); let dh = Math.abs(q[0] - h0); if (dh > 180) dh = 360 - dh; if (q[1] > 0.16 && dh < 30 && q[2] > 0.03) { hit++; sumV += q[2]; } }
  if (hit < 200) return null; const ref = sumV / hit, kv = Math.min(3.2, v1 / Math.max(0.05, ref)), ks = s1 / Math.max(0.2, s0);
  for (let i = 0; i < d.length; i += 4) {
    const q = hsv(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); let dh = Math.abs(q[0] - h0); if (dh > 180) dh = 360 - dh; if (q[1] <= 0.16 || dh >= 30 || q[2] <= 0.03) continue;
    const w = Math.min(1, (30 - dh) / 8) * Math.min(1, (q[1] - 0.16) / 0.08), o0 = d[i], o1 = d[i + 1], o2 = d[i + 2];
    rgbOf(s1 < 0.08 ? q[0] : h1, Math.min(1, q[1] * ks), Math.min(1, q[2] * kv), d, i); d[i] = o0 + (d[i] - o0) * w; d[i + 1] = o1 + (d[i + 1] - o1) * w; d[i + 2] = o2 + (d[i + 2] - o2) * w;
  }
  c.putImageData(px, 0, 0); const t = new THREE.CanvasTexture(cv); t.flipY = map.flipY; t.colorSpace = map.colorSpace; t.wrapS = map.wrapS; t.wrapT = map.wrapT; t.anisotropy = map.anisotropy; t.generateMipmaps = map.generateMipmaps; t.minFilter = map.minFilter; t.magFilter = map.magFilter; return t;
}

// Put the outfit on the player. Returns false when this lead's clothes cannot be repainted (the change still counts as a change).
export function applyOutfit(game, id) {
  const p = game.player, ch = p?.char, av = ch?.avatar, O = OUTFITS.find(o => o.id === id) || OUTFITS[0]; if (!ch || !av || !ch.lods) return false;
  let mat = av.material, ok = true;
  if (O.c) { const key = av.name + ':' + O.id; mat = cache.get(key); if (mat === undefined) { const tex = repaint(av.material.map, p.look.top, O.c); mat = tex ? av.material.clone() : null; if (mat) { mat.map = tex; mat.needsUpdate = true; } cache.set(key, mat); } if (!mat) { mat = av.material; ok = false; } }
  for (const m of ch.lods) m.material = mat; return ok;
}
