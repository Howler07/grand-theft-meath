// Grass tufts in a square of cells around the camera. One instanced draw call; cells are re-filled only when the camera crosses
// into new ones, and tufts shrink towards the rim so nothing pops.
import * as THREE from 'three';
import { photoLeafMaterial } from './foliage.js';
import { hash2 } from '../core/util.js';

const CELL = 0.2, RES = 0.5; // metres
const LAYERS = [['base', 0.1], ['park', 0.075], ['cem', 0.09], ['school', 0.065], ['scrub', 0.42], ['meadow', 0.4], ['farm', 0.2], ['bank', 0.34]]; // blade height; pitches stay mown

export class GrassField {
  constructor(game, map) {
    this.game = game; const p = [], n = [], uv = [], c = [], ix = [];
    for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5, b = p.length / 3; p.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz); uv.push(0, 0, 1, 0, 1, 1, 0, 1); for (let i = 0; i < 4; i++) { n.push(0, 1, 0); const v = i < 2 ? 0.8 : 1; c.push(v, v, v); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix);
    const m = this.mat = photoLeafMaterial(map, { sway: 0.16, alphaTest: 0.35, translucency: 0.7, up: true }); const base = m.onBeforeCompile; this.uCam = { value: new THREE.Vector3() }; // xy = camera xz, z = radius
    m.onBeforeCompile = sh => { base(sh); sh.uniforms.uCam = this.uCam; sh.vertexShader = sh.vertexShader.replace('uniform float uTime, uWind;', 'uniform float uTime, uWind; uniform vec3 uCam;').replace('#include <project_vertex>', '{ float gd = distance(instanceMatrix[3].xz, uCam.xy); transformed *= 1.0 - smoothstep(uCam.z * 0.6, uCam.z, gd); }\n#include <project_vertex>'); };
    m.customProgramCacheKey = () => 'gtm-grass'; this.size = 0;
  }
  resize(R) {
    if (this.mesh) { this.game.scene.remove(this.mesh); this.mesh.dispose(); this.mesh = null; } this.R = R; if (!R) return;
    const N = this.N = Math.ceil(R * 2 / CELL); this.mesh = new THREE.InstancedMesh(this.geo, this.mat, N * N); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.castShadow = false; this.mesh.matrixAutoUpdate = false; this.mesh.setColorAt(0, _c.set(1, 1, 1)); this.mesh.count = 0; this.game.scene.add(this.mesh); this.cx = 1e9;
  }
  // 1 m bitmap of blade heights (cm) for a tile, rasterised once from its ground triangles
  mask(t) {
    if (t.grassMask) return t.grassMask; const S = Math.ceil(this.game.world.TILE / RES), M = new Uint8Array(S * S), g = t.data.g || {};
    for (const [name, h] of LAYERS) { const L = g[name]; if (!L) continue; for (const l of Array.isArray(L) ? L : [L]) { if (name === 'farm' && l.k % 3 === 0) continue; const v = l.v, code = Math.round(h * 100);
      for (let i = 0; i < l.i.length; i += 3) { const a = l.i[i] * 2, b = l.i[i + 1] * 2, c = l.i[i + 2] * 2; if (l.y && (l.y[a / 2] || l.y[b / 2] || l.y[c / 2])) continue; const q = 10 * RES, x0 = v[a] / q, y0 = v[a + 1] / q, x1 = v[b] / q, y1 = v[b + 1] / q, x2 = v[c] / q, y2 = v[c + 1] / q; const D = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(D) < 1e-6) continue;
        const ax = Math.max(0, Math.floor(Math.min(x0, x1, x2))), bx = Math.min(S - 1, Math.floor(Math.max(x0, x1, x2))), az = Math.max(0, Math.floor(Math.min(y0, y1, y2))), bz = Math.min(S - 1, Math.floor(Math.max(y0, y1, y2)));
        for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) { const px = x + 0.5, pz = z + 0.5; const u = ((px - x0) * (y2 - y0) - (x2 - x0) * (pz - y0)) / D, w = ((x1 - x0) * (pz - y0) - (px - x0) * (y1 - y0)) / D; if (u >= 0 && w >= 0 && u + w <= 1) M[z * S + x] = code; } } } }
    return (t.grassMask = M);
  }
  fill(cx, cz) {
    const N = this.N, w = this.game.world, S = Math.ceil(w.TILE / RES), arr = this.mesh.instanceMatrix.array, col = this.mesh.instanceColor.array, half = N >> 1; let n = 0, tile = null, M = null;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const gx = cx + i - half, gz = cz + j - half; if ((i - half) ** 2 + (j - half) ** 2 > half * half) continue; const h1 = hash2(gx, gz, 5), h2 = hash2(gx, gz, 17), x = (gx + h1) * CELL, z = (gz + h2) * CELL;
      if (!tile || x < tile.ox || z < tile.oz || x >= tile.ox + w.TILE || z >= tile.oz + w.TILE) { tile = w.tileAt(x, z); if (!tile) continue; M = this.mask(tile); }
      if (this.game.dig?.bare(x, z)) continue; const mx = Math.floor((x - tile.ox) / RES), mz = Math.floor((z - tile.oz) / RES), code = M[mz * S + mx]; if (!code || (mx > 0 && !M[mz * S + mx - 1]) || (mx < S - 1 && !M[mz * S + mx + 1]) || (mz > 0 && !M[(mz - 1) * S + mx]) || (mz < S - 1 && !M[(mz + 1) * S + mx])) continue; /* keep off kerbs and paths */ const h3 = hash2(gx, gz, 29); const H = code / 100 * (code < 12 ? 0.55 + h3 * 0.6 : 0.35 + h3 * h3 * 1.2), W = Math.min(0.5, H * 1.3 + 0.1) * (0.8 + h1 * 0.4), a = h2 * 6.283, c = Math.cos(a) * W, s = Math.sin(a) * W, o = n * 16;
      arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -s; arr[o + 3] = 0; arr[o + 4] = 0; arr[o + 5] = H; arr[o + 6] = 0; arr[o + 7] = 0; arr[o + 8] = s; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0; arr[o + 12] = x; arr[o + 13] = -0.01; arr[o + 14] = z; arr[o + 15] = 1;
      const b = 1.75 + h3 * 0.5; const dry = code < 12 ? 0.62 : 0.85; col[n * 3] = b * (dry + h1 * 0.2); col[n * 3 + 1] = b * 1.05; col[n * 3 + 2] = b * 0.9; n++;
    }
    this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
  }
  update(cam) {
    const R = this.game.quality.grass || 0; if (R !== this.R) this.resize(R); if (!R) return; if (cam.y > 15) { this.mesh.visible = false; this.cx = 1e9; return; }
    this.uCam.value.set(cam.x, cam.z, R - 2.5); const cx = Math.round(cam.x / CELL), cz = Math.round(cam.z / CELL); if (Math.abs(cx - this.cx) * CELL > 2 || Math.abs(cz - this.cz) * CELL > 2) { this.cx = cx; this.cz = cz; this.fill(cx, cz); }
  }
}
const _c = new THREE.Color();
