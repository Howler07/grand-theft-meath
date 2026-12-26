// Registration plates that fit the car. An Irish plate starts with the year the car was first registered: two digits up
// to 2012 (12-MH-10234), then the year and the half of it from 2013 (241 is January to June 2024, 242 July to
// December). Every model here was on sale for about four or five years, and each car's plate falls inside that run.
// Most are Meath cars, then Dublin and the counties around. The numbers are meant to sit above what each county gives out in a
// year, so that a plate in the game should not be somebody's real one.
import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';

// [first year on sale, last year, how many different plates are drawn]
const SALE = {
  hatch: [2010, 2013, 20], saloon: [1998, 2001, 18], estate: [2004, 2007, 12], van: [2014, 2018, 14], suv: [2016, 2020, 18], fourx4: [2013, 2017, 10],
  luxury: [2021, 2024, 6], sports: [2018, 2021, 6], police: [2016, 2019, 5], citycar: [2004, 2008, 13], tractor: [2014, 2018, 3], bus: [2008, 2012, 2], eqb: [2023, 2023, 1],
};
const COUNTIES = [['MH', 'AN MHÍ', 55, 11000, 19900], ['D', 'BAILE ÁTHA CLIATH', 21, 81000, 99900], ['LH', 'LÚ', 6, 7100, 9990], ['CN', 'AN CABHÁN', 6, 5100, 7990], ['WH', 'AN IARMHÍ', 6, 5100, 7990], ['KE', 'CILL DARA', 6, 13100, 18900]];
const COLS = 4, ROWS = 32, CW = 256, CH = 64;
let atlas = null; const geos = new Map();

export function yearCode(year, half) { return year < 2013 ? String(year % 100).padStart(2, '0') : `${year % 100}${half}`; }

function build(scale) {
  const cv = document.createElement('canvas'); cv.width = COLS * CW * scale; cv.height = ROWS * CH * scale; const g = cv.getContext('2d'); g.scale(scale, scale);
  const r = mulberry32(2024), list = [], by = {}; const total = COUNTIES.reduce((s, c) => s + c[2], 0);
  for (const [key, [y0, y1, n]] of Object.entries(SALE)) {
    by[key] = { slots: [], next: 0 };
    for (let k = 0; k < n; k++) {
      const i = list.length; if (i >= COLS * ROWS) break; let w = key === 'eqb' || key === 'bus' ? 0 : r() * total, c = COUNTIES[0]; for (const q of COUNTIES) { if (w < q[2]) { c = q; break; } w -= q[2]; }
      if (key === 'police') c = COUNTIES[1];   // bought centrally, so Dublin plates
      const text = `${yearCode(y0 + Math.floor((k + r()) / n * (y1 - y0 + 1)), r() < 0.6 ? 1 : 2)}-${c[0]}-${c[3] + Math.floor(r() * (c[4] - c[3]))}`, x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH; list.push(text); by[key].slots.push(i);
      g.fillStyle = '#f4f4f0'; g.fillRect(x, y, CW, CH); g.fillStyle = '#1d3f9c'; g.fillRect(x, y, 30, CH); g.beginPath(); g.arc(x + 15, y + 20, 7, 0, 7); g.lineWidth = 2; g.strokeStyle = '#f5d21a'; g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('IRL', x + 15, y + 52);
      g.fillStyle = '#111'; g.font = '9px Arial'; g.fillText(c[1], x + 142, y + 12); g.font = 'bold 40px "Arial Narrow", Arial'; g.fillText(text, x + 142, y + 54, 208); g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, CW - 2, CH - 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { list, by, mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.1 }) };
}
export function plateAtlas() { return atlas || (atlas = build(Math.min(screen.width, screen.height) < 820 ? 1 : 2)); }

function cut(base, i) { const g = base.clone(), u0 = (i % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(i / COLS) / ROWS, v0 = v1 - 1 / ROWS, uv = g.attributes.uv; uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0); return g; }
// front and back plate geometry of model m carrying plate number i
export function plateGeos(m, key, i) { const k = key + i; let p = geos.get(k); if (!p) geos.set(k, p = [cut(m.plateF, i), cut(m.plateR, i)]); return p; }

// The plate for a new car: the one asked for (a saved car keeps its own), otherwise the model's next one that no car in
// `cars` is wearing.
export function plateFor(key, want, cars) {
  const A = plateAtlas(), M = A.by[key] || A.by.hatch; if (want) { const i = M.slots.find(j => A.list[j] === want); if (i !== undefined) return i; }
  const used = new Set(); if (cars) for (const v of cars) if (v.key === key && v.vis) used.add(v.vis.plate);
  for (let k = 0; k < M.slots.length; k++) { const i = M.slots[(M.next + k) % M.slots.length]; if (!used.has(A.list[i])) { M.next = (M.next + k + 1) % M.slots.length; return i; } }
  const i = M.slots[M.next]; M.next = (M.next + 1) % M.slots.length; return i;
}
export function setPlate(vis, key, i) { const p = plateGeos(vis.model, key, i); vis.plates[0].geometry = p[0]; vis.plates[1].geometry = p[1]; vis.plate = plateAtlas().list[i]; }
