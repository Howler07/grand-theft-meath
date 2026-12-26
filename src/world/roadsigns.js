// Street name plates and direction signs. Their positions come from the world file (tools/build_world.mjs, "signposts"):
//   td.sn = [x, z, angle, name index, ...]             a low two-post plate with the Irish name over the English one
//   td.fp = [[x, z, [[heading, place, national, ref], ...]], ...]   a pole with a pointing flag for each numbered route
// Plates share one small canvas per tile; all the direction flags in the world share one canvas.
import * as THREE from 'three';
import { GeoBuf } from './geobuf.js';

const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const GALV = [0.56, 0.58, 0.6], BACK = [0.5, 0.52, 0.54];

// box with half sizes (hu along U, hy up, hn along N) centred at (x, y, z); U and N are horizontal unit vectors
function box(buf, x, y, z, ux, uz, nx, nz, hu, hy, hn, c) {
  const P = (su, sy, sn) => [x + ux * hu * su + nx * hn * sn, y + hy * sy, z + uz * hu * su + nz * hn * sn];
  buf.flatQuad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), null, c); buf.flatQuad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), null, c);
  buf.flatQuad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), null, c); buf.flatQuad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), null, c);
  buf.flatQuad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), null, c);
}
// a textured upright quad facing N, text reading left to right for someone looking at that face
function face(buf, x, y, z, nx, nz, hw, hh, u0, v0, u1, v1) {
  const rx = nz, rz = -nx, i = buf.n;
  buf.v(x - rx * hw, y - hh, z - rz * hw, nx, 0, nz, u0, v0); buf.v(x + rx * hw, y - hh, z + rz * hw, nx, 0, nz, u1, v0); buf.v(x + rx * hw, y + hh, z + rz * hw, nx, 0, nz, u1, v1); buf.v(x - rx * hw, y + hh, z - rz * hw, nx, 0, nz, u0, v1); buf.quad(i, i + 1, i + 2, i + 3);
}
function fit(g, text, x, y, maxW) { const w = g.measureText(text).width; if (w > maxW) { g.save(); g.translate(x, y); g.scale(maxW / w, 1); g.fillText(text, 0, 0); g.restore(); } else g.fillText(text, x, y); }

// one canvas for every direction flag in the world: two cells per place and route (pointing left, pointing right)
function flagAtlas(world) {
  if (world._flagAtlas) return world._flagAtlas; const D = world.data.signDest || [], keys = [];
  for (const td of world.data.tiles) for (const f of td.fp || []) for (const fl of f[2]) { const k = fl[1] + '|' + fl[3]; if (!keys.includes(k)) keys.push(k); }
  const CW = 512, CH = 112, rows = Math.max(1, keys.length), cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * rows; const g = cv.getContext('2d');
  keys.forEach((k, r) => { const [di, ref] = k.split('|'), d = D[+di] || ['', '', null], nat = /^[NM]/.test(ref), bg = nat ? '#00643c' : '#f4f4ee', fg = nat ? '#ffffff' : '#111315';
    for (const right of [0, 1]) { const x0 = right * CW, y0 = r * CH; g.save(); g.beginPath(); g.rect(x0, y0, CW, CH); g.clip(); g.fillStyle = bg; g.fillRect(x0, y0, CW, CH); g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(x0 + 6, y0 + 6, CW - 12, CH - 12);
      // arrow at the tip
      const ax = right ? x0 + CW - 44 : x0 + 44, s = right ? 1 : -1; g.lineWidth = 13; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(ax - 16 * s, y0 + 26); g.lineTo(ax + 16 * s, y0 + CH / 2); g.lineTo(ax - 16 * s, y0 + CH - 26); g.stroke();
      // route number beside the pole
      const pw = 96, px = right ? x0 + 18 : x0 + CW - 18 - pw; g.lineWidth = 3; g.strokeStyle = nat ? '#ffc800' : fg; g.strokeRect(px, y0 + 30, pw, 52); g.fillStyle = nat ? '#ffc800' : fg; g.font = `bold 38px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ref, px + pw / 2, y0 + 58);
      // place, Irish over English, and the distance
      const tx0 = right ? x0 + 18 + pw + 14 : x0 + 84, tx1 = right ? x0 + CW - 84 : x0 + CW - 18 - pw - 14; g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      const km = d[2] == null ? '' : String(d[2]); let w = tx1 - tx0; if (km) { g.font = `bold 46px ${FONT}`; g.textAlign = 'right'; g.fillText(km, tx1, y0 + 88); w -= g.measureText(km).width + 14; g.textAlign = 'left'; }
      g.font = `italic 30px ${FONT}`; fit(g, d[1], tx0, y0 + 42, tx1 - tx0); g.font = `bold 46px ${FONT}`; fit(g, d[0].toUpperCase(), tx0, y0 + 88, w); g.restore(); } });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.05 }); mat.name = 'directionSigns';
  return world._flagAtlas = { keys, rows, mat };
}

// Returns the meshes for one tile: [{ geo, mat, own }], and adds post colliders to colSpec.poles.
export function buildRoadSigns(td, world, trimMat, ground, colSpec) {
  const out = [], sn = td.sn || [], fp = td.fp || []; if (!sn.length && !fp.length) return out;
  const metal = new GeoBuf({ color: 3, uv: false });
  if (sn.length) {
    const names = world.data.names || [], ga = world.data.namesGa || [], uniq = []; for (let i = 0; i < sn.length; i += 4) if (!uniq.includes(sn[i + 3])) uniq.push(sn[i + 3]);
    const CW = 256, CH = 80, rows = Math.ceil(uniq.length / 2), cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * rows; const g = cv.getContext('2d');
    uniq.forEach((ni, k) => { const x0 = (k % 2) * CW, y0 = Math.floor(k / 2) * CH; g.fillStyle = '#f4f4ef'; g.fillRect(x0, y0, CW, CH); g.strokeStyle = '#1b1f24'; g.lineWidth = 3; g.strokeRect(x0 + 4, y0 + 4, CW - 8, CH - 8); g.fillStyle = '#15181c'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const en = (names[ni] || '').toUpperCase(), ir = ga[ni] || '';
      if (ir && ir.toUpperCase() !== en) { g.font = `italic 22px ${FONT}`; const w1 = g.measureText(ir).width; g.save(); g.translate(x0 + CW / 2, y0 + 25); if (w1 > CW - 24) g.scale((CW - 24) / w1, 1); g.fillText(ir, 0, 0); g.restore(); g.font = `bold 30px ${FONT}`; const w2 = g.measureText(en).width; g.save(); g.translate(x0 + CW / 2, y0 + 55); if (w2 > CW - 24) g.scale((CW - 24) / w2, 1); g.fillText(en, 0, 0); g.restore(); }
      else { g.font = `bold 34px ${FONT}`; const w2 = g.measureText(en).width; g.save(); g.translate(x0 + CW / 2, y0 + CH / 2 + 1); if (w2 > CW - 24) g.scale((CW - 24) / w2, 1); g.fillText(en, 0, 0); g.restore(); } });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0 }); const buf = new GeoBuf({});
    const HW = 0.6, HH = 0.19, Y = 0.95;
    for (let i = 0; i < sn.length; i += 4) { const x = sn[i], z = sn[i + 1], a = sn[i + 2], k = uniq.indexOf(sn[i + 3]), y = ground(x, z) + Y; const nx = Math.sin(a), nz = Math.cos(a), rx = nz, rz = -nx;
      const u0 = (k % 2) / 2, u1 = u0 + 0.5, v1 = 1 - Math.floor(k / 2) / rows, v0 = v1 - 1 / rows;
      face(buf, x + nx * 0.022, y, z + nz * 0.022, nx, nz, HW, HH, u0, v0, u1, v1); face(buf, x - nx * 0.022, y, z - nz * 0.022, -nx, -nz, HW, HH, u0, v0, u1, v1);
      box(metal, x, y, z, rx, rz, nx, nz, HW + 0.015, HH + 0.015, 0.018, BACK);
      for (const s of [-1, 1]) { const px = x + rx * (HW - 0.14) * s - nx * 0.05, pz = z + rz * (HW - 0.14) * s - nz * 0.05; box(metal, px, (y + HH) / 2, pz, rx, rz, nx, nz, 0.028, (y + HH) / 2, 0.028, GALV); colSpec.poles.push(px, pz, 0.05, y + HH); } }
    out.push({ geo: buf.build(), mat, own: [tex, mat] });
  }
  if (fp.length) {
    const A = flagAtlas(world), buf = new GeoBuf({}); const LEN = 1.55, HH = 0.17;
    for (const [x, z, flags] of fp) { const y0 = ground(x, z), top = 2.55 + flags.length * 0.42; box(metal, x, y0 + top / 2, z, 1, 0, 0, 1, 0.045, top / 2, 0.045, GALV); colSpec.poles.push(x, z, 0.09, top);
      flags.forEach((fl, i) => { const a = fl[0], dx = Math.sin(a), dz = Math.cos(a), r = A.keys.indexOf(fl[1] + '|' + fl[3]); if (r < 0) return; const y = y0 + top - 0.22 - i * 0.42, cx = x + dx * (0.07 + LEN / 2), cz = z + dz * (0.07 + LEN / 2);
        const nx = dz, nz = -dx, v1 = 1 - r / A.rows, v0 = v1 - 1 / A.rows;
        // seen from the side whose normal is N the flag runs to the viewer's left; from the other side, to the right
        face(buf, cx + nx * 0.02, y, cz + nz * 0.02, nx, nz, LEN / 2, HH, 0, v0, 0.5, v1); face(buf, cx - nx * 0.02, y, cz - nz * 0.02, -nx, -nz, LEN / 2, HH, 0.5, v0, 1, v1);
        box(metal, cx, y, cz, dx, dz, nx, nz, LEN / 2 + 0.01, HH + 0.01, 0.016, BACK); }); }
    out.push({ geo: buf.build(), mat: A.mat, own: [] });
  }
  if (!metal.empty) out.push({ geo: metal.build(), mat: trimMat, own: [] });
  return out;
}
