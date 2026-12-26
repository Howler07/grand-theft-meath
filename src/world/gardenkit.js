// What stands in a back garden. The world builder (tools/build_world.mjs) gives every house a garden plot and records it as
//   [x, z, ang, width, depth, sgn, boundary kind, number]
// where (x, z) is the corner of the back wall, ang the direction along that wall, and sgn which way the garden runs from it.
// Here each plot is furnished the way a garden in an Irish town usually is: a patio behind the house, bins by the back door, an
// oil tank or a coal bunker against the boundary, a shed in a back corner, a rotary dryer or a washing line (sometimes with the
// washing out), now and then a table and chairs, a trampoline or a raised bed. A long footprint is a terrace: it is divided into
// houses, each with its own garden and a fence or wall between neighbours. INFERRED: typical, not surveyed.
import { buildExtras } from './facade3d.js';
import { hash2 } from '../core/util.js';

const BINS = ['#2f5d3a', '#4a4d52', '#5a4030', '#1e4f8a', '#2c2e31'];
const WASH = ['#e9e7df', '#c0392b', '#2e5fa8', '#e8c547', '#d7dbe0', '#3c7a52', '#e6a3b8', '#31343a', '#f2f2ee', '#8fb3d9'];
const SHED = ['#c9b596', '#d6bd94', '#b4c2a4', '#aab6bf', '#e0c79c'], FENCE = ['#cdb79a', '#c4ab8a', '#d8c3a0', '#b9a68c'], FURN = ['#5b4a3c', '#3c4046', '#e9e7df', '#3f6b3a'];
const r2 = v => Math.round(v * 100) / 100;

export function gardenKit(D, list) {
  const X = [];
  for (const g of list) {
    const [ox, oz, ang, W, depth, sgn, kind, id] = g, tx = Math.cos(ang), tz = Math.sin(ang), bx = -tz * sgn, bz = tx * sgn;
    const pt = (u, d) => [r2(ox + tx * u + bx * d), r2(oz + tz * u + bz * d)];
    // boxes are laid along the wall; a turn a is measured from that direction toward the garden
    const box = (u, d, hw, hd, y0, y1, c, a = 0, collide = false, mat) => { const p = pt(u, d), e = { k: 'box', x: p[0], z: p[1], ang: ang + a * sgn, hw, hd, y0, y1, c, collide }; if (mat) e.mat = mat; else e.fine = 2; X.push(e); };   // only sheds, bunkers and fences are drawn far off and cast shadows: the rest is near detail
    const post = (u, d, r, y0, y1, c, n = 6, collide = false) => { const p = pt(u, d); X.push({ k: 'post', x: p[0], z: p[1], r, y0, y1, c, n, collide, fine: 2 }); };
    const units = W > 10.5 ? Math.max(1, Math.round(W / 6.6)) : 1, U = W / units, est = hash2(Math.floor(ox / 200), Math.floor(oz / 200), 31);
    for (let q = 0; q < units; q++) {
      const ua = q * U, ub = ua + U; let hk = 0; const h = () => hash2(id + q * 131, ++hk, 91), pick = a => a[Math.floor(h() * a.length) % a.length];
      if (depth < 2.6 || U < 3) continue;
      // the patio
      const pd = Math.min(depth - 0.5, 2.1 + h() * 1.7), pm = pick(['paving', 'concrete', 'paving', 'gravel']);
      X.push({ k: 'pad', mat: pm, y: 0.055, pts: [pt(ua + 0.15, 0.03), pt(ub - 0.15, 0.03), pt(ub - 0.15, pd), pt(ua + 0.15, pd)] });
      // a boundary between neighbours in a terrace: the estate's own kind of wall or fence
      if (q > 0 && depth > 3) { const a = pt(ua, 0.06), b = pt(ua, depth - 0.1);
        if (kind === 6 || est < 0.35) X.push({ k: 'wall', mat: 'fence', c: FENCE[Math.floor(est * 97) % 4], h: 1.75, t: 0.07, cope: false, pts: [a, b] });
        else if (kind === 1) X.push({ k: 'wall', mat: 'hedge', c: '#dff0da', h: 1.5, t: 0.7, cope: false, pts: [a, b] });
        else X.push({ k: 'wall', mat: est < 0.7 ? 'blockWall' : 'renderWall', c: '#a9a69e', h: 1.6, t: 0.22, cope: '#8f8d86', pts: [a, b] }); }
      // bins against the house
      { const n = 2 + (h() < 0.35 ? 1 : 0), u0 = ua + U * 0.36; for (let k = 0; k < n; k++) { const c = BINS[(k + Math.floor(h() * 5)) % 5], u = u0 + k * 0.62, a = (h() - 0.5) * 0.24; box(u, 0.4, 0.24, 0.28, 0.02, 0.95, c, a); box(u, 0.4, 0.26, 0.31, 0.95, 1.02, c, a); box(u, 0.7, 0.2, 0.02, 0.9, 0.98, '#1c1c1c', a); } }
      if (U < 4.2) continue;
      const left = h() < 0.5, near = left ? ua + 0.65 : ub - 0.65, far = left ? ub - 1.5 : ua + 1.5;
      // heating oil tank on a block base, or a coal bunker
      { const r = h(), d = Math.min(depth - 1.2, 1.7);
        if (r < 0.46 && depth > 3.6) { box(near, d, 0.5, 1.03, 0, 0.3, '#9a988f', 0, true, 'blockWall'); box(near, d, 0.42, 0.95, 0.3, 1.38, '#2f5a3a'); box(near, d, 0.36, 0.89, 1.38, 1.46, '#2a5034'); post(near, d - 0.45, 0.07, 1.46, 1.56, '#1c1c1c', 8); for (const k of [-0.5, 0, 0.5]) box(near, d + 0.95 * k, 0.432, 0.02, 0.32, 1.38, '#27492f'); }
        else if (r < 0.62 && depth > 3.2) { box(near, d, 0.45, 0.6, 0, 0.95, '#9a988f', 0, true, 'blockWall'); box(near, d, 0.5, 0.65, 0.95, 1.01, '#7d7b74'); } }
      // shed in a back corner, its door to the house
      if (depth > 5.6 && h() < 0.6) { const big = h() < 0.3, hw = big ? 1.4 : 1.1, hd = big ? 1.05 : 0.85, hh = big ? 2.1 : 1.95, u = h() < 0.7 ? far : (left ? ua + 1.6 : ub - 1.6), d = depth - hd - 0.45, c = pick(SHED), f = d - hd;
        box(u, d, hw, hd, 0, hh, c, 0, true, 'fence'); box(u, d, hw + 0.14, hd + 0.14, hh, hh + 0.07, '#2e2f31'); box(u, d, hw + 0.15, hd + 0.15, hh - 0.1, hh, '#4a3a2b');
        const du = u - hw * 0.35; box(du, f - 0.012, 0.4, 0.012, 0.05, 1.78, '#4d3d2e'); for (const y of [0.35, 1.45]) box(du, f - 0.03, 0.38, 0.01, y, y + 0.09, '#3a2e23'); box(du + 0.33, f - 0.04, 0.02, 0.012, 0.92, 1.02, '#b9bcbd');
        const wu = u + hw * 0.5; box(wu, f - 0.012, 0.3, 0.012, 1.05, 1.55, '#1f262b'); box(wu, f - 0.02, 0.33, 0.012, 1.0, 1.05, '#e9e7df'); }
      // the washing
      { const r = h();
        if (r < 0.4 && depth - pd > 2.6) { const u = ua + U * (0.4 + h() * 0.2), d = pd + Math.min(depth - pd - 1.2, 1.3 + h() * 1.2), a0 = h() * 0.7, c = '#c4c7cb'; post(u, d, 0.022, 0, 1.88, c);
          for (let k = 0; k < 2; k++) box(u, d, 1.02, 0.012, 1.84, 1.87, c, a0 + k * Math.PI / 2);
          for (const rr of [0.5, 0.78, 1.0]) for (let k = 0; k < 4; k++) { const am = a0 + Math.PI / 4 + k * Math.PI / 2, m = rr * 0.7071; box(u + m * Math.cos(am), d + m * Math.sin(am), m, 0.004, 1.846, 1.854, '#e8e8e4', am + Math.PI / 2); } }
        else if (r < 0.74 && depth - pd > 4.5) { const u = left ? ub - 1.0 : ua + 1.0, d0 = pd + 0.3, d1 = depth - 2.4; if (d1 - d0 > 2.5) {
          for (const d of [d0, d1]) { post(u, d, 0.035, 0, 2.05, '#8d9093', 6, true); box(u, d, 0.3, 0.02, 1.98, 2.02, '#8d9093'); } box(u, (d0 + d1) / 2, 0.004, (d1 - d0) / 2, 1.985, 1.995, '#e8e8e4');
          if (h() < 0.6) for (let d = d0 + 0.5; d < d1 - 0.6;) { const wd = 0.2 + h() * 0.35, hh = 0.35 + h() * 0.6; if (h() < 0.8) box(u, d + wd / 2, 0.012, wd / 2, 1.98 - hh, 1.985, pick(WASH)); d += wd + 0.08 + h() * 0.42; } } } }
      // table and chairs on the patio
      if (pd > 2.7 && h() < 0.3) { const u = ua + U * (left ? 0.62 : 0.38), d = pd * 0.58, c = pick(FURN); box(u, d, 0.62, 0.4, 0.68, 0.72, c);
        for (const [su, sd] of [[-0.52, -0.3], [0.52, -0.3], [-0.52, 0.3], [0.52, 0.3]]) box(u + su, d + sd, 0.025, 0.025, 0, 0.68, c);
        const nc = 2 + Math.floor(h() * 3); [[0, 0.72], [0, -0.72], [0.95, 0], [-0.95, 0]].slice(0, nc).forEach(([su, sd]) => { box(u + su, d + sd, 0.22, 0.22, 0.4, 0.44, c); box(u + su * 1.24, d + sd * 1.3, sd ? 0.22 : 0.02, sd ? 0.02 : 0.22, 0.44, 0.86, c); for (const [lu, ld] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) box(u + su + lu, d + sd + ld, 0.016, 0.016, 0, 0.4, c); }); }
      // a trampoline, a raised bed, or nothing
      { const r = h();
        if (r < 0.16 && depth - pd > 6.5 && U > 5.4) { const u = ua + U / 2, d = pd + (depth - pd) * 0.48; post(u, d, 1.55, 0.6, 0.7, '#2a5db0', 18, true); post(u, d, 1.32, 0.7, 0.705, '#17181a', 18); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; post(u + 1.5 * Math.cos(a), d + 1.5 * Math.sin(a), 0.022, 0, 2.3, '#b9bcbd', 5); post(u + 1.5 * Math.cos(a), d + 1.5 * Math.sin(a), 0.045, 0.7, 2.3, '#2a5db0', 6); } }
        else if (r < 0.36 && depth > 5) { const al = Math.min(1.5, U / 2 - 1.5), u = ua + U / 2, d = depth - 0.85; if (al > 0.6) { box(u, d, al, 0.45, 0, 0.36, '#c4ab8a', 0, false, 'fence'); box(u, d, al - 0.06, 0.39, 0.36, 0.38, '#3b2f25'); for (let k = 0; k < Math.floor(al * 3); k++) box(u - al + 0.35 + k * 0.62, d + (h() - 0.5) * 0.3, 0.12 + h() * 0.12, 0.12 + h() * 0.1, 0.38, 0.5 + h() * 0.35, pick(['#3f7a3a', '#4f8a3e', '#2f6a34', '#6a9a42'])); } } }
    }
  }
  if (X.length) buildExtras(D, X);
}
