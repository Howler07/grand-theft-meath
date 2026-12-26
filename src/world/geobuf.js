// Growable geometry buffer used by the procedural world builders.
import * as THREE from 'three';

export class GeoBuf {
  constructor({ color = 0, lit = false, uv = true } = {}) { this.pos = []; this.nor = []; this.uv = uv ? [] : null; this.col = color ? [] : null; this.colSize = color; this.lit = lit ? [] : null; this.idx = []; this.n = 0; }
  get empty() { return this.idx.length === 0; }
  v(x, y, z, nx, ny, nz, u = 0, w = 0) { this.pos.push(x, y, z); this.nor.push(nx, ny, nz); if (this.uv) this.uv.push(u, w); return this.n++; }
  c(r, g, b, a) { if (this.colSize === 4) this.col.push(r, g, b, a); else this.col.push(r, g, b); }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  // Axis-free box strip helper: quad from 4 points with flat normal computed from winding (a,b,c,d counter-clockwise seen from outside)
  flatQuad(a, b, c, d, uvs, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    const i = this.n; const P = [a, b, c, d];
    for (let k = 0; k < 4; k++) { this.v(P[k][0], P[k][1], P[k][2], nx, ny, nz, uvs ? uvs[k * 2] : 0, uvs ? uvs[k * 2 + 1] : 0); if (this.col) { if (this.colSize === 4) this.col.push(col[0], col[1], col[2], col[3] ?? 1); else this.col.push(col[0], col[1], col[2]); } if (this.lit) this.lit.push(0); }
    this.quad(i, i + 1, i + 2, i + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, this.colSize));
    if (this.lit) g.setAttribute('aLit', new THREE.Float32BufferAttribute(this.lit, 1));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
