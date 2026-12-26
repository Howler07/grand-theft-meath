// House plots: where the front boundary, gateway and driveway of an ordinary house go. Shared by the tile builder (which
// draws the walls, hedges and driveway slab) and the world (which lists a parking spot on every driveway long enough for a car).
import { hash2 } from '../core/util.js';

const drivable = e => e.cls <= 7;

// Walls described by hand (data/buildings.json extras). A generated front garden never runs through one of them.
let BLOCK = [];
export function setPlotBlockers(extras) { BLOCK = (extras || []).filter(e => e.k === 'wall' && e.pts && (e.h || 1) >= 0.8).map(e => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of e.pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } return { pts: e.pts, x0: x0 - 12, x1: x1 + 12, z0: z0 - 12, z1: z1 + 12 }; }); }
function blocked(ax, az, bx, bz) {   // does the line from the house wall to its front boundary cross, or end within 1.2 m of, a described wall
  for (const w of BLOCK) { if (Math.max(ax, bx) < w.x0 || Math.min(ax, bx) > w.x1 || Math.max(az, bz) < w.z0 || Math.min(az, bz) > w.z1) continue; const q = w.pts;
    for (let i = 1; i < q.length; i++) { const cx = q[i - 1][0], cz = q[i - 1][1], dx = q[i][0] - cx, dz = q[i][1] - cz, ex = bx - ax, ez = bz - az, den = ex * dz - ez * dx;
      if (Math.abs(den) > 1e-9) { const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * ez - (cz - az) * ex) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true; }
      const l2 = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((bx - cx) * dx + (bz - cz) * dz) / l2)); if (Math.hypot(cx + dx * k - bx, cz + dz * k - bz) < 1.2) return true; } }
  return false;
}

// b: building record, ox/oz: tile origin, G: road graph. Returns null when the building is not a house with a front garden.
export function housePlot(b, ox, oz, G) {
  if (b.t !== 0 || b.f < 0 || b.s) return null; const p = b.p, n = p.length / 2, i = b.f, j = (i + 1) % n;
  const ax = ox + p[i * 2] / 10, az = oz + p[i * 2 + 1] / 10, bx = ox + p[j * 2] / 10, bz = oz + p[j * 2 + 1] / 10; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 4.5 || L > 16) return null;
  const ux = dx / L, uz = dz / L, nx = uz, nz = -ux, mx = (ax + bx) / 2, mz = (az + bz) / 2; if (Math.hypot(mx, mz) < 620 && b.l >= 2) return null;
  const nr = G.nearest(mx + nx * 2, mz + nz * 2, 34, drivable); if (!nr) return null; const d = (nr.x - mx) * nx + (nr.z - mz) * nz; if (d < 5.5) return null;
  let g = Math.min(11, d - (nr.edge.width / 2 + 2.4));
  for (const [ex, ez] of [[ax, az], [bx, bz]]) { const q = G.nearest(ex + nx * g, ez + nz * g, 30, drivable); if (q) g = Math.min(g, g + q.d - (q.edge.width / 2 + 2.3)); }   // road not parallel to the house: stay off the footpath
  if (g < 1.8) return null;
  if (BLOCK.length && (blocked(mx, mz, mx + nx * g, mz + nz * g) || blocked(ax, az, ax + nx * g, az + nz * g) || blocked(bx, bz, bx + nx * g, bz + nz * g))) return null;
  const hs = hash2(Math.floor(mx / 200), Math.floor(mz / 200), 23);                                                                   // one boundary style per estate
  const style = hs < 0.45 ? 'renderWall' : hs < 0.75 ? 'hedge' : 'stone';
  const wide = L >= 6.5, side = hash2(b.id, 5, 1) < 0.5 ? 0 : 1; const gw = wide ? 2.8 : 1.1; const t0 = wide ? (side ? L - 3.05 : 0.25) : (L - gw) / 2, t1 = t0 + gw;
  const P = (t, o) => [ax + ux * t + nx * o, az + uz * t + nz * o];
  // a car fits on the driveway when it is wide and at least 5.2 m deep; it stands nose to the house or nose to the road
  const car = wide && g >= 5.2 ? { x: ax + ux * (t0 + t1) / 2 + nx * (g - 2.5), z: az + uz * (t0 + t1) / 2 + nz * (g - 2.5), heading: Math.atan2(nx, nz) } : null;
  // Something growing in the lawn beside the path or driveway (inferred: no source says what each garden holds). Not on the streets the owner knows house by house.
  let shrub = null; const lawn = t0 > L - t1 ? [0.5, t0 - 0.4] : [t1 + 0.4, L - 0.5], hq = hash2(b.id, 9, 4);
  if (g >= 3.2 && lawn[1] - lawn[0] >= 1.8 && hq < 0.5 && !/abbeylands crescent|flower hill|sunnybank/i.test(nr.edge.name || '')) { const q = P(lawn[0] + (lawn[1] - lawn[0]) * (0.3 + 0.4 * hash2(b.id, 2, 8)), g * (0.4 + 0.25 * hash2(b.id, 7, 6))); shrub = { x: q[0], z: q[1], s: hq < 0.09 ? 0.5 + hq * 2 : 0.2 + hq * 0.32 }; }
  return { L, g, style, wide, side, t0, t1, P, nx, nz, ux, uz, car, shrub };
}
