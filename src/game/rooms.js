// Shops and other rooms you can walk into. Each is a ground-floor room built inside the real walls of its building: the
// facade builder leaves the doorway open and the shopfront glass clear (a block's "room" in data/buildings/*.json), and
// what is behind it is made here: floor, linings, counter, shelves, fridges, a shopkeeper, tills.
//
//   fuel      a filling-station shop: hot food and coffee at the counter, and tills that can be emptied at gunpoint
//   clothes   a clothes shop: a change of clothes, which also loses the Garda if they have not seen you go in
//
// Rooms are laid out in the block's own frame, like the flat (game/interiors.js): u along the front from its left end as
// seen from the street, d into the building from the face of the front wall, y up.
import * as THREE from 'three';
import { RAPIER, GROUPS } from '../physics/physics.js';
import { damp, fmtMoney } from '../core/util.js';
import { ROOMS_PENDING } from '../world/roomreg.js';
import { Geo, textures, canvas, rng, shade } from './interiors.js';
import { CHARACTERS } from './story.js';
import { OUTFITS, applyOutfit } from './outfits.js';

const SET = 0.14;   // how far the shopfront glazing sits behind the wall face (world/facade3d.js)
const any = a => a[Math.floor(Math.random() * a.length)];

// ---- what a shop sells: [name, price, health, line]
const FOOD = {
  fuel: [['Chicken fillet roll', 6, 60, 'Spicy or plain? Plain. Right you are.'], ['Breakfast roll', 5.5, 45, 'Two sausages, two rashers, the works.'], ['Sausage roll', 2.5, 20, 'Mind, it is hot.'], ['Coffee', 3.2, 12, 'Machine is behind you. I will ring it in.'], ['Crisps and a bar', 3, 15, 'Lunch of champions.']],
  pub: [['Pint of stout', 6, 15, 'Let it settle now. There is no rush on it.'], ['Toasted special', 7, 55, 'Ham, cheese, tomato and onion. Five minutes.'], ['Bowl of soup and brown bread', 6, 45, 'Vegetable today.'], ['Bag of peanuts', 2, 10, 'There you go.'], ['Pot of tea', 3, 12, 'Milk is on the counter.']],
};
const SAY = {
  hello: ['Well. What can I get you?', 'How are things? What will it be?', 'Grand day for it. What are you after?'],
  poor: ['You are a bit short there.', 'Come back when you have the price of it.'],
  bye: ['Good luck.', 'Mind yourself.', 'See you again.'],
  rob: ['Take it! Take it! Just do not shoot!', 'All right, all right! It is only money!', 'Easy! The till is open, take what is in it!'],
  after: ['We have nothing left after earlier. The Garda have been and gone.', 'Cleaned out this morning, so we were. Card only now.'],
  clothes: ['Looking for anything in particular?', 'Everything on the rails is this season. Mostly.'],
};

// ---- the picture sheet for shop fittings: sixteen 256 px squares
let SHEET = null;
function sheet() {
  if (SHEET) return SHEET;
  SHEET = canvas(1024, 1024, (c) => {
    const r = rng(77), cell = (i, f) => { c.save(); c.translate((i % 4) * 256, Math.floor(i / 4) * 256); c.beginPath(); c.rect(0, 0, 256, 256); c.clip(); f(); c.restore(); };
    const COL = ['#d8392f', '#f2b01e', '#2e8b57', '#2a6fc9', '#f26a1b', '#7b3fa0', '#e8e2d0', '#c9242b', '#1f9fb5', '#f4d03f', '#8a5a2b', '#e85d9e', '#3a3f46', '#58b85c'];
    const shelves = (rows, item) => { c.fillStyle = '#2b2e33'; c.fillRect(0, 0, 256, 256); const h = 256 / rows; for (let j = 0; j < rows; j++) { const y0 = j * h; c.fillStyle = '#16181b'; c.fillRect(0, y0, 256, h); let x = 2; while (x < 252) x += item(x, y0, h); c.fillStyle = '#d9dbde'; c.fillRect(0, y0 + h - 7, 256, 7); c.fillStyle = '#f4e25a'; for (let k = 0; k < 9; k++) c.fillRect(6 + k * 28, y0 + h - 6, 16, 5); } };
    cell(0, () => shelves(4, (x, y0, h) => { const w = 14 + r() * 16, ph = h * (0.55 + r() * 0.3), k = COL[Math.floor(r() * COL.length)]; c.fillStyle = k; c.fillRect(x, y0 + h - 7 - ph, w, ph); c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(x + 2, y0 + h - 7 - ph * 0.72, w - 4, ph * 0.2); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + w - 2, y0 + h - 7 - ph, 2, ph); return w + 1; }));   // packets
    cell(1, () => shelves(5, (x, y0, h) => { const w = 12 + r() * 8, ph = h * (0.5 + r() * 0.25), k = COL[Math.floor(r() * COL.length)]; c.fillStyle = '#b9bcc0'; c.fillRect(x, y0 + h - 7 - ph, w, ph); c.fillStyle = k; c.fillRect(x, y0 + h - 7 - ph * 0.8, w, ph * 0.6); c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillRect(x + 1, y0 + h - 7 - ph, 2, ph); return w + 1.5; }));   // tins and jars
    cell(2, () => { c.fillStyle = '#0d1114'; c.fillRect(0, 0, 256, 256); for (let j = 0; j < 5; j++) { const y0 = j * 51.2; c.fillStyle = '#dfe8ee'; c.fillRect(0, y0, 256, 51.2); const k = COL[(j * 3 + 1) % COL.length]; for (let x = 4; x < 250; x += 13) { const kk = r() < 0.75 ? k : COL[Math.floor(r() * COL.length)]; c.fillStyle = '#20262b'; c.fillRect(x + 3, y0 + 6, 5, 8); c.fillStyle = kk; c.fillRect(x, y0 + 13, 11, 31); c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(x + 1, y0 + 22, 9, 9); } c.fillStyle = '#aab3ba'; c.fillRect(0, y0 + 45, 256, 6.2); } const g = c.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(0.3, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); });   // a fridge of drinks
    cell(3, () => { c.fillStyle = '#3a3d42'; c.fillRect(0, 0, 256, 256); for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const x = 6 + i * 62, y = 8 + j * 62; c.fillStyle = j < 2 ? '#f3f1ea' : COL[(i + j * 2) % COL.length]; c.fillRect(x, y, 56, 54); c.fillStyle = j < 2 ? '#111' : '#fff'; c.fillRect(x + 4, y + 5, 48, 9); c.fillStyle = j < 2 ? '#777' : 'rgba(255,255,255,0.6)'; for (let k = 0; k < 5; k++) c.fillRect(x + 4, y + 20 + k * 6, 22 + r() * 24, 2); if (j < 2) { c.fillStyle = '#9aa0a6'; c.fillRect(x + 30, y + 30, 22, 18); } } });   // papers and magazines
    cell(4, () => { c.fillStyle = '#17191c'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#f2b01e'; c.font = 'bold 30px sans-serif'; c.fillText('HOT DELI', 14, 38); c.fillStyle = '#f4f1e8'; c.font = '17px sans-serif'; [['Chicken fillet roll', '6.00'], ['Breakfast roll', '5.50'], ['Sausage roll', '2.50'], ['Wedges', '3.00'], ['Jambon', '2.80'], ['Coffee', '3.20'], ['Tea', '2.50']].forEach(([a, b], i) => { c.fillText(a, 14, 74 + i * 26); c.fillText(b, 200, 74 + i * 26); }); });   // the menu board
    cell(5, () => { c.fillStyle = '#c9ccd0'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 4; i++) { c.fillStyle = '#9fa4aa'; c.fillRect(4 + i * 63, 6, 58, 150); for (let y = 12; y < 150; y += 8) { c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(4 + i * 63, y, 58, 2); } } for (let j = 0; j < 2; j++) for (let i = 0; i < 8; i++) { c.fillStyle = COL[(i * 2 + j) % COL.length]; c.fillRect(6 + i * 31, 168 + j * 42, 27, 36); c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(10 + i * 31, 174 + j * 42, 19, 8); } });   // shutters over the tobacco, scratch cards under
    cell(6, () => { c.fillStyle = '#2a1c14'; c.fillRect(0, 0, 256, 256); const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,220,160,0.35)'); g.addColorStop(1, 'rgba(255,220,160,0.05)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); for (let j = 0; j < 3; j++) { const y0 = j * 85; let x = 5; while (x < 248) { const w = 9 + r() * 6, h = 46 + r() * 22, k = ['#3b2a16', '#0f3b22', '#6b3a12', '#d9d2c0', '#152238', '#8a1f1f', '#c98a2b'][Math.floor(r() * 7)]; c.fillStyle = k; c.fillRect(x, y0 + 78 - h, w, h); c.fillRect(x + w * 0.3, y0 + 78 - h - 10, w * 0.4, 10); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillRect(x + 1, y0 + 78 - h * 0.6, w - 2, h * 0.25); x += w + 2; } c.fillStyle = '#4a3020'; c.fillRect(0, y0 + 78, 256, 7); } });   // bottles on the back bar
    cell(7, () => { c.fillStyle = '#e9e4d8'; c.fillRect(0, 0, 256, 256); for (let j = 0; j < 4; j++) { const y0 = j * 64; c.fillStyle = '#cfc8b8'; c.fillRect(0, y0 + 58, 256, 6); for (let i = 0; i < 4; i++) { const k = ['#1d2f55', '#7b8087', '#74202c', '#2f4f3a', '#c99a22', '#1b1c20', '#d8d4c8', '#3f8fd0'][(i + j * 3) % 8], n = 3 + Math.floor(r() * 3); for (let q = 0; q < n; q++) { c.fillStyle = shade(k, 0.85 + q * 0.07); c.fillRect(6 + i * 63, y0 + 58 - (q + 1) * 10, 54, 9); c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(6 + i * 63, y0 + 58 - q * 10 - 1, 54, 1); } } } });   // folded jumpers
    cell(8, () => { c.fillStyle = '#c9242b'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#fff'; c.font = 'bold 86px sans-serif'; c.textAlign = 'center'; c.fillText('SALE', 128, 120); c.font = 'bold 34px sans-serif'; c.fillText('UP TO HALF OFF', 128, 180); c.lineWidth = 6; c.strokeStyle = '#fff'; c.strokeRect(12, 12, 232, 232); });
    cell(9, () => { c.fillStyle = '#23262a'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#0c0d0f'; c.fillRect(20, 20, 216, 70); c.fillStyle = '#f2b01e'; c.font = 'bold 30px sans-serif'; c.fillText('COFFEE', 62, 66); for (let i = 0; i < 3; i++) { c.fillStyle = '#3a3f46'; c.fillRect(24 + i * 74, 104, 62, 132); c.fillStyle = '#c9ccd0'; c.fillRect(44 + i * 74, 150, 22, 30); c.fillStyle = ['#58b85c', '#f2b01e', '#d8392f'][i]; c.beginPath(); c.arc(55 + i * 74, 126, 9, 0, 7); c.fill(); } });   // the coffee machine
    cell(10, () => { c.fillStyle = '#0f1a24'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#9fe3b0'; c.font = 'bold 44px monospace'; c.fillText('TOTAL', 20, 70); c.fillText('0.00', 110, 150); c.fillStyle = '#3f8fd0'; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) c.fillRect(20 + i * 56, 180 + j * 34, 48, 26); });   // a till's screen
    cell(11, () => { c.fillStyle = '#f4ead2'; c.fillRect(0, 0, 256, 256); for (let j = 0; j < 3; j++) { c.fillStyle = '#b9bcc0'; c.fillRect(0, j * 85 + 78, 256, 7); for (let i = 0; i < 6; i++) { const x = 8 + i * 41, y = j * 85 + 40; c.fillStyle = ['#c98a3a', '#a8642a', '#d9a75a', '#8f4f24'][Math.floor(r() * 4)]; c.beginPath(); c.ellipse(x + 17, y + 20, 17, j === 0 ? 11 : 14, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(255,240,200,0.5)'; c.beginPath(); c.ellipse(x + 13, y + 15, 8, 4, -0.4, 0, 7); c.fill(); } } });   // pastries and rolls under glass
    cell(12, () => { c.fillStyle = '#2f7d3a'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 8; i++) { c.fillStyle = i & 1 ? '#2f7d3a' : '#368a42'; c.fillRect(i * 32, 0, 32, 256); } c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(10, 40, 236, 176); c.beginPath(); c.moveTo(128, 40); c.lineTo(128, 216); c.stroke(); c.beginPath(); c.arc(128, 128, 30, 0, 7); c.stroke(); c.fillStyle = '#111'; c.fillRect(0, 0, 256, 26); c.fillStyle = '#fff'; c.font = 'bold 17px sans-serif'; c.fillText('MEATH 1-12   LOUTH 0-9', 14, 19); });   // the match on the telly
    cell(13, () => { c.fillStyle = '#1a1a1a'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 20; i++) { c.fillStyle = i & 1 ? '#e9e2c8' : '#15171a'; c.beginPath(); c.moveTo(128, 128); c.arc(128, 128, 112, i * Math.PI / 10, (i + 1) * Math.PI / 10); c.fill(); } for (const [rad, a, b] of [[112, '#c9242b', '#2e8b57'], [70, '#c9242b', '#2e8b57']]) for (let i = 0; i < 20; i++) { c.strokeStyle = i & 1 ? a : b; c.lineWidth = 9; c.beginPath(); c.arc(128, 128, rad - 5, i * Math.PI / 10, (i + 1) * Math.PI / 10); c.stroke(); } c.fillStyle = '#2e8b57'; c.beginPath(); c.arc(128, 128, 16, 0, 7); c.fill(); c.fillStyle = '#c9242b'; c.beginPath(); c.arc(128, 128, 7, 0, 7); c.fill(); });
    cell(14, () => { c.fillStyle = '#120a06'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 26; i++) { const x = 30 + r() * 196, h = 60 + r() * 150; const g = c.createLinearGradient(0, 256, 0, 256 - h); g.addColorStop(0, 'rgba(255,230,150,0.9)'); g.addColorStop(0.5, 'rgba(255,120,30,0.6)'); g.addColorStop(1, 'rgba(160,30,0,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(x, 256, 16 + r() * 16, h, 0, Math.PI, 0); c.fill(); } });   // a fire
    cell(15, () => { c.fillStyle = '#4a4338'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 6000; i++) { c.fillStyle = `rgba(${r() < 0.5 ? 20 : 120},${r() < 0.5 ? 18 : 105},80,0.25)`; c.fillRect(r() * 256, r() * 256, 2, 3); } c.strokeStyle = '#1e1b16'; c.lineWidth = 10; c.strokeRect(8, 8, 240, 240); c.fillStyle = '#1e1b16'; c.font = 'bold 44px sans-serif'; c.textAlign = 'center'; c.fillText('WELCOME', 128, 142); });
  });
  SHEET.wrapS = SHEET.wrapT = THREE.ClampToEdgeWrapping; return SHEET;
}

// the front of a block as the facade builder cuts it: door gaps, glazed spans and windows, in room u (metres from u0)
function frontOf(open, H, u0, u1) {
  const doors = [], lights = [], wins = [];
  for (const o of open || []) {
    if (o.k === 'shop' && o.enter) {
      const h = Math.min(o.h, H - 0.1), fh = o.fh ?? Math.min(0.62, h * 0.2), pil = o.pil ?? 0.24, stall = o.stall ?? (o.pub ? 0.95 : 0.5), gy1 = h - fh, a = o.x + pil, b = o.x + o.w - pil;
      const ds = (o.doors || []).map(d => [o.x + d.x, o.x + d.x + d.w]).sort((p, q) => p[0] - q[0]); let x = a;
      for (const d of ds) { if (d[0] - x > 0.25) lights.push({ u0: x, u1: d[0], y0: stall, y1: gy1 }); doors.push({ u0: d[0], u1: d[1], h: Math.min(gy1 - 0.07, 2.12), top: gy1, d: SET, glass: true }); x = d[1]; }
      if (b - x > 0.25) lights.push({ u0: x, u1: b, y0: stall, y1: gy1 });
    } else if (o.k === 'door' && o.enter) doors.push({ u0: o.x, u1: o.x + o.w, h: o.h, top: o.h, d: o.r ?? 0.15, c: o.c });
    else if (o.k === 'win' && o.clear) wins.push({ u0: o.x, u1: o.x + o.w, y0: o.y, y1: o.y + o.h });
  }
  const inside = q => q.u1 > u0 && q.u0 < u1, sh = q => ({ ...q, u0: q.u0 - u0, u1: q.u1 - u0 });
  return { doors: doors.filter(inside).map(sh), lights: lights.filter(inside).map(sh), wins: wins.filter(inside).map(sh) };
}

class Room {
  constructor(sys, rec) {
    const g = this.game = sys.game, o = rec.room; this.sys = sys; this.rec = rec; this.kind = o.kind; this.name = o.name || 'Shop'; this.rob = !!o.rob;
    const U0 = o.u0 ?? 0, U1 = o.u1 ?? rec.w; this.W = U1 - U0; this.DP = Math.min(rec.dp, o.depth ?? rec.dp);
    // the frame: origin at the room's front left corner on the wall face
    this.tx = rec.tx; this.tz = rec.tz; this.ix = rec.tz; this.iz = -rec.tx; this.ox = rec.x + rec.tx * U0; this.oz = rec.z + rec.tz * U0;
    const F = this.front = frontOf(rec.open, rec.H, U0, U1); let top = 0; for (const q of [...F.doors.map(d => d.top), ...F.lights.map(l => l.y1)]) top = Math.max(top, q);
    this.CH = Math.max(top + 0.12, Math.min((rec.gH || rec.H) - 0.25, 3.0), 2.5);
    const grp = this.group = new THREE.Group(); grp.position.set(this.ox, 0, this.oz); grp.rotation.y = Math.atan2(-this.tz, this.tx); grp.updateMatrixWorld(true); grp.visible = false;
    const M = sys.mats(), G = new Geo(); this.solids = []; this.spots = {}; this.lamps = []; this.tills = []; this.leaves = [];
    this.shell(G); (this[this.kind] || this.fuel).call(this, G);
    for (const m of G.meshes(M)) grp.add(m);
    this.hang(M); g.scene.add(grp);
    // collision: the walls and the things that stand on the floor. The block itself has none (collide: false in its description).
    const Wd = g.physics.world, body = this.body = Wd.createRigidBody(RAPIER.RigidBodyDesc.fixed()), q = grp.quaternion, v = new THREE.Vector3();
    if (U0 > 0.3) this.solids.push([-U0, 0, 0, rec.H, 0, rec.dp]); if (rec.w - U1 > 0.3) this.solids.push([this.W, rec.w - U0, 0, rec.H, 0, rec.dp]); if (rec.dp - this.DP > 0.3) this.solids.push([0, this.W, 0, rec.H, this.DP, rec.dp]);   // the rest of the block stays shut
    for (const s of this.solids) { v.set((s[0] + s[1]) / 2, (s[2] + s[3]) / 2, -(s[4] + s[5]) / 2).applyMatrix4(grp.matrixWorld); Wd.createCollider(RAPIER.ColliderDesc.cuboid((s[1] - s[0]) / 2, (s[3] - s[2]) / 2, (s[5] - s[4]) / 2).setTranslation(v.x, v.y, v.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(GROUPS.static).setFriction(0.8), body); }
    const c = this.world(this.W / 2, this.DP / 2, {}); this.cx = c.x; this.cz = c.z; this.rad = Math.hypot(this.W, this.DP) / 2;
    this.lights = this.lamps.map(([u, d, i, range]) => { const p = this.world(u, d, {}); return { x: p.x, y: this.CH - 0.25, z: p.z, i, range, c: this.kind === 'pub' ? 0xffd9a8 : 0xfff3e0 }; });
    this.keeper = null; this.near = false; this.in = false; this.stage = 0; this.cool = 0; this.alarmT = 0; this.handT = 0; this.float = 0; this.quiet = 0; this.heldT = 0; this.refill();
  }
  world(u, d, out) { out.x = this.ox + this.tx * u + this.ix * d; out.z = this.oz + this.tz * u + this.iz * d; return out; }
  uv(x, z) { const rx = x - this.ox, rz = z - this.oz; return [rx * this.tx + rz * this.tz, rx * this.ix + rz * this.iz]; }
  inside(x, y, z) { if (y > this.CH + 0.3) return false; const [u, d] = this.uv(x, z); return u > 0 && u < this.W && d > 0.05 && d < this.DP; }
  refill() { for (const t of this.tills) { t.cash = 90 + Math.floor(Math.random() * 180); t.prog = 0; t.taken = false; } this.float = 40 + Math.floor(Math.random() * 60); this.stage = 0; }
  dispose() { const g = this.game; g.scene.remove(this.group); this.group.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); g.physics.world.removeRigidBody(this.body); if (this.keeper) g.actors.remove(this.keeper); this.keeper = null; }

  // ---- floor, ceiling, linings and the front as the facade cuts it
  shell(G) {
    const S = this.solids, W = this.W, DP = this.DP, CH = this.CH, F = this.front, K = this.kind, solid = (...a) => S.push(a);
    const WALL = K === 'pub' ? '#e6dcc6' : K === 'clothes' ? '#efece6' : '#f1f1ee', CEIL = '#f4f3ef';
    // outer walls and the ceiling
    solid(-0.05, 0.2, 0, CH + 0.4, 0, DP); solid(W - 0.2, W + 0.05, 0, CH + 0.4, 0, DP); solid(0, W, 0, CH + 0.4, DP - 0.2, DP + 0.05); solid(0, W, CH, CH + 0.3, 0, DP);
    { let at = 0; for (const d of F.doors.slice().sort((a, b) => a.u0 - b.u0)) { if (d.u0 - at > 0.02) solid(at, d.u0, 0, CH, -0.02, 0.26); solid(d.u0, d.u1, d.h + 0.05, CH, -0.02, 0.26); at = d.u1; } if (W - at > 0.02) solid(at, W, 0, CH, -0.02, 0.26); }
    // linings
    const holes = [...F.doors.map(d => [d.u0, d.u1, 0, d.h]), ...F.lights.map(l => [l.u0, l.u1, l.y0, l.y1]), ...F.wins.filter(w => w.y0 < CH).map(w => [w.u0, w.u1, w.y0, Math.min(w.y1, CH - 0.05)])];
    G.wall('plaster', 'd', SET + 0.005, 0.25, 0.2, W - 0.2, 0, CH, WALL, holes, 2);
    G.wall('plaster', 'u', 0.1, 0.2, 0.25, DP - 0.2, 0, CH, WALL, [], 2); G.wall('plaster', 'u', W - 0.2, W - 0.1, 0.25, DP - 0.2, 0, CH, WALL, [], 1); G.wall('plaster', 'd', DP - 0.2, DP - 0.1, 0.2, W - 0.2, 0, CH, WALL, [], 1);
    G.box('plaster', 0.2, W - 0.2, CH, CH + 0.03, SET, DP - 0.2, CEIL, 'y+');
    if (K === 'pub') G.box('wood', 0.2, W - 0.2, 0, 0.03, SET, DP - 0.2, '#7a5a3c', 'y-'); else if (K === 'clothes') G.box('wood', 0.2, W - 0.2, 0, 0.03, SET, DP - 0.2, '#c9b08a', 'y-'); else G.box('tile', 0.2, W - 0.2, 0, 0.03, SET, DP - 0.2, '#d9d7d0', 'y-');
    // glass, and a board on the inside of each glazed span
    for (const l of F.lights) { G.quad('pane', [l.u0, l.y0, -(SET + 0.01)], [l.u1, l.y0, -(SET + 0.01)], [l.u1, l.y1, -(SET + 0.01)], [l.u0, l.y1, -(SET + 0.01)], [0, 0, 1], '#ffffff'); G.box('paint', l.u0, l.u1, l.y0 - 0.03, l.y0, SET, 0.36, '#e9e7e0'); }
    for (const w of F.wins) if (w.y0 < CH) G.quad('pane', [w.u0, w.y0, -0.1], [w.u1, w.y0, -0.1], [w.u1, w.y1, -0.1], [w.u0, w.y1, -0.1], [0, 0, 1], '#ffffff');
    for (const d of F.doors) G.pic(15, 'y', 0.034, d.u0 + 0.05, d.u1 - 0.05, 0.4, 1.2, 'shopart');
    // ceiling lights: flat panels in a grid
    const nx = Math.max(1, Math.round(W / 3.4)), nd = Math.max(1, Math.round(DP / 3.6));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nd; j++) { const u = (i + 0.5) * W / nx, d = (j + 0.5) * DP / nd; if (K === 'pub') { G.cyl('glow', u, d, CH - 0.42, CH - 0.24, 0.16, 0.08, '#ffe2b0', 12, false); G.beam('metal', [u, CH - 0.24, d], [u, CH, d], 0.012, '#2a2a2a'); } else G.box('glow', u - 0.6, u + 0.6, CH - 0.012, CH - 0.004, d - 0.15, d + 0.15, '#fffaf0'); }
    const pick = []; for (let i = 0; i < nx; i++) for (let j = 0; j < nd; j++) pick.push([(i + 0.5) * W / nx, (j + 0.5) * DP / nd]); const step = Math.max(1, Math.ceil(pick.length / 4));
    for (let i = 0; i < pick.length; i += step) this.lamps.push([pick[i][0], pick[i][1], K === 'pub' ? 9 : 7, Math.max(8, Math.min(W, DP) * 0.9)]);
  }
  // the doors: a hinged leaf, or a pair of sliding glass ones where the doorway is wide
  hang(M) {
    for (const d of this.front.doors) {
      const w = d.u1 - d.u0, D = new Geo(), L = { d, a: 0, open: false, parts: [] }, dd = d.d + 0.03;
      const add = (geo, u) => { const grp = new THREE.Group(); grp.position.set(u, 0, -dd); for (const m of geo.meshes(M)) grp.add(m); this.group.add(grp); return grp; };
      if (w > 1.4) { for (const s of [0, 1]) { const P = new Geo(), hw = w / 2 - 0.02; P.box('metal', 0, hw, 0.02, 0.1, -0.02, 0.02, '#8f959b'); P.box('metal', 0, hw, d.h - 0.08, d.h, -0.02, 0.02, '#8f959b'); for (const x of [0, hw - 0.05]) P.box('metal', x, x + 0.05, 0.1, d.h - 0.08, -0.02, 0.02, '#8f959b'); P.quad('pane', [0.05, 0.1, 0], [hw - 0.05, 0.1, 0], [hw - 0.05, d.h - 0.08, 0], [0.05, d.h - 0.08, 0], [0, 0, 1], '#ffffff'); P.box('paint', hw * 0.25, hw * 0.75, 1.05, 1.11, -0.004, 0.004, '#d8392f'); L.parts.push({ g: add(P, s ? d.u0 + w / 2 + 0.02 : d.u0), from: s ? d.u0 + w / 2 + 0.02 : d.u0, slide: (s ? 1 : -1) * (hw - 0.08) }); } }
      else { const c = d.c || '#2b3a44'; if (d.glass) { D.box('paint', 0, w, 0.02, 0.32, -0.02, 0.02, c); D.box('paint', 0, w, d.h - 0.1, d.h, -0.02, 0.02, c); for (const x of [0, w - 0.09]) D.box('paint', x, x + 0.09, 0.32, d.h - 0.1, -0.02, 0.02, c); D.quad('pane', [0.09, 0.32, 0], [w - 0.09, 0.32, 0], [w - 0.09, d.h - 0.1, 0], [0.09, d.h - 0.1, 0], [0, 0, 1], '#ffffff'); } else D.box('paint', 0, w, 0.01, d.h - 0.01, -0.022, 0.022, c);
        D.box('metal', w - 0.14, w - 0.1, 0.95, 1.2, -0.06, 0.06, '#c9a24a'); L.parts.push({ g: add(D, d.u0), swing: 1 }); }
      const p = this.world((d.u0 + d.u1) / 2, 0.1, {}); L.x = p.x; L.z = p.z; this.leaves.push(L);
    }
  }

  // ---- a filling-station shop
  fuel(G) {
    const S = this.solids, W = this.W, DP = this.DP, CH = this.CH, B = DP - 0.2, solid = (...a) => S.push(a), door = this.front.doors[0] || { u0: W / 2 - 0.8, u1: W / 2 + 0.8 }, dm = (door.u0 + door.u1) / 2;
    const left = dm > W / 2;   // the counter goes at the end of the shop further from the door... the left end when the door is right of centre
    const X = u => left ? u : W - u, bx = (name, a, b, y0, y1, d0, d1, col, skip) => G.box(name, Math.min(X(a), X(b)), Math.max(X(a), X(b)), y0, y1, d0, d1, col, skip), sd = (a, b, y0, y1, d0, d1) => solid(Math.min(X(a), X(b)), Math.max(X(a), X(b)), y0, y1, d0, d1);
    const face = left ? 'u+' : 'u-', back = left ? 'u-' : 'u+';
    // counter: 0.7 deep, along d, the keeper between it and the end wall
    const c0 = 1.9, c1 = 2.6, d0 = 1.6, d1 = Math.min(6.4, B - 2.2);
    bx('paint', c0, c1, 0, 0.92, d0, d1, '#2f4a6b'); bx('wood', c0 - 0.03, c1 + 0.05, 0.92, 0.96, d0 - 0.03, d1 + 0.03, '#d9d4c8'); sd(c0, c1, 0, 1.0, d0, d1); bx('paint', 0.2, c0, 0, 0.92, d0, d0 + 0.08, '#2f4a6b'); sd(0.2, c0, 0, 1.0, d0, d0 + 0.1);
    G.pic(0, face, X(c1 + 0.012), d0 + 0.1, d1 - 0.1, 0.08, 0.84, 'shopart');
    const tillAt = d => { bx('ceramic', c0 + 0.12, c0 + 0.5, 0.96, 1.08, d - 0.2, d + 0.2, '#22262b'); bx('ceramic', c0 + 0.16, c0 + 0.2, 1.08, 1.4, d - 0.16, d + 0.16, '#15171a'); G.pic(10, back, X(c0 + 0.155), d - 0.14, d + 0.14, 1.12, 1.38, 'glowart'); bx('metal', c0 + 0.22, c0 + 0.5, 0.96, 1.0, d - 0.19, d + 0.19, '#9aa0a6');
      const p = this.world(X(c1 + 0.55), d, {}); this.tills.push({ x: p.x, z: p.z, cash: 0, prog: 0, taken: false }); };
    tillAt(d0 + (d1 - d0) * 0.28); tillAt(d0 + (d1 - d0) * 0.72);
    bx('ceramic', c0 + 0.1, c0 + 0.55, 0.96, 1.18, (d0 + d1) / 2 - 0.22, (d0 + d1) / 2 + 0.22, '#e9e6de'); for (let i = 0; i < 4; i++) bx('paint', c0 + 0.14, c0 + 0.5, 0.98 + i * 0.05, 1.02 + i * 0.05, (d0 + d1) / 2 - 0.2, (d0 + d1) / 2 + 0.2, ['#d8392f', '#f2b01e', '#2e8b57', '#2a6fc9'][i]);   // a tray of bars by the tills
    G.pic(5, face, X(0.215), d0 + 0.1, d1 - 0.1, 1.0, 2.5, 'shopart'); bx('paint', 0.2, 0.52, 0, 0.95, d0 + 0.1, d1 - 0.1, '#c9ccd0'); sd(0.2, 0.52, 0, 0.95, d0 + 0.1, d1 - 0.1);
    this.spots.keeper = this.world(X(1.25), (d0 + d1) / 2, {}); this.spots.keeperFace = left ? 1 : -1; this.spots.buy = this.world(X(c1 + 0.7), (d0 + d1) / 2, {});
    // hot deli and the coffee machine along the back wall, behind the counter end
    const k1 = Math.min(5.2, W * 0.4); bx('metal', 0.3, k1, 0, 0.9, B - 0.8, B, '#b9bcc0'); bx('pane', 0.3, k1, 0.9, 1.35, B - 0.8, B - 0.78, '#ffffff'); bx('metal', 0.3, k1, 1.35, 1.4, B - 0.8, B, '#8f959b'); G.pic(11, 'd-', B - 0.4, Math.min(X(0.35), X(k1 - 0.05)), Math.max(X(0.35), X(k1 - 0.05)), 0.92, 1.33, 'glowart'); sd(0.3, k1, 0, 1.4, B - 0.8, B);
    G.pic(4, 'd-', B - 0.012, Math.min(X(0.5), X(2.3)), Math.max(X(0.5), X(2.3)), 1.75, CH - 0.2, 'glowart'); G.pic(9, 'd-', B - 0.012, Math.min(X(2.6), X(k1 - 0.2)), Math.max(X(2.6), X(k1 - 0.2)), 1.5, CH - 0.25, 'shopart');
    // fridges along the rest of the back wall
    for (let u = k1 + 0.5; u + 1.0 < W - 0.3; u += 1.05) { bx('ceramic', u, u + 1.0, 0, 2.1, B - 0.7, B, '#1b1e22'); const a = Math.min(X(u + 0.05), X(u + 0.95)), b = Math.max(X(u + 0.05), X(u + 0.95)); G.pic(2, 'd-', B - 0.705, a, b, 0.25, 1.95, 'glowart'); G.quad('pane', [a, 0.25, -(B - 0.72)], [b, 0.25, -(B - 0.72)], [b, 1.95, -(B - 0.72)], [a, 1.95, -(B - 0.72)], [0, 0, 1], '#ffffff'); bx('metal', u + 0.9, u + 0.93, 0.9, 1.4, B - 0.75, B - 0.72, '#c9ccd0'); bx('glow', u + 0.05, u + 0.95, 1.97, 2.07, B - 0.705, B - 0.7, '#dff3ff'); }
    sd(k1 + 0.5, W - 0.3, 0, 2.1, B - 0.7, B);
    // shelving down the far wall, and papers by the door
    const far = W - 0.2; for (let d = 1.4; d + 1.2 < B - 1.0; d += 1.25) { bx('paint', far - 0.45, far, 0, 1.95, d, d + 1.2, '#e4e2dc'); G.pic(((d * 4) | 0) % 2, back, X(far - 0.455), d + 0.03, d + 1.17, 0.12, 1.9, 'shopart'); } sd(far - 0.45, far, 0, 1.95, 1.4, B - 1.0);
    bx('paint', far - 0.5, far, 0, 1.3, 0.45, 1.25, '#3a3d42'); G.pic(3, back, X(far - 0.505), 0.48, 1.22, 0.15, 1.28, 'shopart'); sd(far - 0.5, far, 0, 1.3, 0.45, 1.25);
    // islands of shelves between the door and the fridges
    const i0 = c1 + 1.9, i1 = far - 1.7, n = Math.max(1, Math.floor((i1 - i0) / 2.3) + 1), gd0 = 2.6, gd1 = Math.max(gd0 + 1.5, B - 2.2);
    for (let i = 0; i < n; i++) { const u = n === 1 ? (i0 + i1) / 2 : i0 + (i1 - i0) * i / (n - 1); if (Math.abs(X(u) - dm) < 1.0) continue;   /* keep the way in from the door clear */
      bx('paint', u - 0.42, u + 0.42, 0, 0.12, gd0, gd1, '#3a3d42'); bx('paint', u - 0.05, u + 0.05, 0.12, 1.5, gd0, gd1, '#d9d7d0'); bx('paint', u - 0.42, u + 0.42, 1.5, 1.53, gd0, gd1, '#d9d7d0');
      G.pic(i % 2, face, X(u + 0.4), gd0 + 0.02, gd1 - 0.02, 0.12, 1.5, 'shopart'); G.pic((i + 1) % 2, back, X(u - 0.4), gd0 + 0.02, gd1 - 0.02, 0.12, 1.5, 'shopart');
      for (const dd of [gd0, gd1]) { const a = Math.min(X(u - 0.4), X(u + 0.4)), b = Math.max(X(u - 0.4), X(u + 0.4)); G.pic(1, dd === gd0 ? 'd-' : 'd+', dd === gd0 ? gd0 - 0.004 : gd1 + 0.004, a, b, 0.12, 1.5, 'shopart'); } sd(u - 0.42, u + 0.42, 0, 1.53, gd0, gd1); }
    // posters in the window
    const l = this.front.lights[0]; if (l) G.pic(8, 'd-', SET + 0.03, l.u0 + 0.3, Math.min(l.u1 - 0.3, l.u0 + 1.3), l.y0 + 0.5, l.y0 + 1.5, 'shopart');
  }

  // ---- a pub: a long bar across the back, tables and settles along the windows, a fire, a pool table, the match on the telly
  pub(G) {
    const S = this.solids, W = this.W, B = this.DP - 0.2, CH = this.CH, R = W - 0.2, solid = (...a) => S.push(a), OAK = '#5a3a22', DK = '#3a2516', LEA = '#6b1f24', door = this.front.doors[0], dm = (door.u0 + door.u1) / 2;
    // panelling round the walls to the height of a chair back
    for (const [a, b] of [[0.2, 0.225], [R - 0.025, R]]) { G.box('wood', a, b, 0.03, 1.15, 0.27, B, OAK, 'y-'); G.box('wood', a - 0.01, b + 0.01, 1.15, 1.19, 0.27, B, DK); } G.box('wood', 0.2, R, 0.03, 1.15, B - 0.025, B, OAK, 'y-'); for (let d = 0.8; d < B - 0.3; d += 0.62) for (const u of [0.225, R - 0.031]) G.box('wood', u, u + 0.006, 0.12, 1.08, d, d + 0.03, DK);
    // the bar
    const b0 = 3.2, b1 = 10.2, bd = B - 2.0; G.box('wood', b0, b1, 0.03, 1.06, bd, bd + 0.55, OAK, 'y-'); for (let u = b0 + 0.1; u < b1 - 0.5; u += 0.7) G.box('wood', u, u + 0.56, 0.16, 0.92, bd - 0.012, bd, DK); G.box('wood', b0 - 0.06, b1 + 0.06, 1.06, 1.11, bd - 0.1, bd + 0.6, '#7a4e2c'); G.beam('metal', [b0, 0.2, bd - 0.14], [b1, 0.2, bd - 0.14], 0.045, '#c9a24a'); solid(b0, b1, 0, 1.12, bd - 0.05, bd + 0.55); G.box('wood', b0, b0 + 0.5, 0.03, 1.06, bd + 0.55, B, OAK, 'y-'); solid(b0, b0 + 0.5, 0, 1.12, bd + 0.55, B);
    for (const u of [5.0, 5.3, 5.6, 8.0, 8.3]) { G.box('metal', u - 0.03, u + 0.03, 1.11, 1.34, bd + 0.22, bd + 0.28, '#c9a24a'); G.box('paint', u - 0.045, u + 0.045, 1.34, 1.5, bd + 0.18, bd + 0.24, ['#111111', '#8c1f1f', '#1f5a36', '#111111', '#c98a1a'][Math.round((u - 5) / 0.3) % 5]); G.beam('metal', [u, 1.3, bd + 0.22], [u, 1.24, bd + 0.12], 0.02, '#c5c8cc'); } G.box('fabric', 4.85, 5.75, 1.11, 1.118, bd - 0.02, bd + 0.16, '#1f5a36'); G.box('fabric', 7.85, 8.45, 1.11, 1.118, bd - 0.02, bd + 0.16, '#74202c');
    const pint = (u, d, y, f) => { G.cyl('ceramic', u, d, y, y + 0.115 * f, 0.03, 0.036, '#140b08', 12); G.cyl('ceramic', u, d, y + 0.115 * f, y + 0.115 * f + 0.02, 0.036, 0.037, '#efe3c4', 12); G.cyl('pane', u, d, y, y + 0.155, 0.032, 0.041, '#ffffff', 12, false); }; pint(4.2, bd + 0.15, 1.11, 1); pint(6.9, bd + 0.1, 1.11, 0.6); pint(7.05, bd + 0.2, 1.11, 1);
    G.box('ceramic', 6.35, 6.75, 1.11, 1.2, bd + 0.2, bd + 0.5, '#22262b'); G.box('ceramic', 6.4, 6.7, 1.2, 1.44, bd + 0.42, bd + 0.45, '#15171a'); G.pic(10, 'd+', bd + 0.455, 6.42, 6.68, 1.22, 1.42, 'glowart');
    // back bar: bottles and mirrors under a shelf, fridges below
    G.box('wood', b0 + 0.5, b1, 0.03, 0.95, B - 0.45, B, DK, 'y-'); G.box('wood', b0 + 0.5, b1, 0.95, 1.0, B - 0.5, B, '#7a4e2c'); solid(b0 + 0.5, b1, 0, 1.0, B - 0.45, B); for (let u = b0 + 0.7; u + 1.3 < b1; u += 1.6) { G.pic(6, 'd-', B - 0.05, u, u + 1.35, 1.05, 2.15, 'shopart'); G.box('wood', u - 0.13, u - 0.03, 1.0, 2.35, B - 0.2, B, OAK); G.pic(2, 'd-', B - 0.455, u + 0.1, u + 1.25, 0.12, 0.85, 'glowart'); } G.box('wood', b0 + 0.4, b1 + 0.1, 2.3, 2.44, B - 0.3, B, OAK);
    for (let u = b0 + 0.75; u < b1 - 0.1; u += 0.17) G.cyl('pane', u, B - 0.35, 1.0, 1.15, 0.03, 0.04, '#ffffff', 8, false); for (let u = b0 + 0.6; u < b1; u += 1.7) { G.cyl('glow', u, bd + 0.25, 2.06, 2.24, 0.12, 0.05, '#ffd9a0', 12, false); G.beam('metal', [u, 2.24, bd + 0.25], [u, CH, bd + 0.25], 0.012, '#2a2a2a'); }
    this.spots.keeper = this.world(6.1, bd + 1.0, {}); this.spots.keeperBack = true; this.spots.buy = this.world(6.1, bd - 0.5, {});
    const stool = (u, d, h = 0.74) => { G.cyl('wood', u, d, h - 0.05, h - 0.02, 0.17, 0.17, DK, 14); G.cyl('fabric', u, d, h - 0.02, h + 0.02, 0.17, 0.15, LEA, 14); for (const [a, b] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) G.beam('wood', [u + a * 1.25, 0.03, d + b * 1.25], [u + a * 0.8, h - 0.05, d + b * 0.8], 0.032, DK); for (const s of [-1, 1]) G.beam('wood', [u - 0.13, 0.25, d + s * 0.13], [u + 0.13, 0.25, d + s * 0.13], 0.022, DK); solid(u - 0.15, u + 0.15, 0, h, d - 0.15, d + 0.15); }; for (const u of [3.7, 4.5, 7.4, 8.7, 9.6]) stool(u, bd - 0.5);
    const table = (u, d, pints) => { G.cyl('wood', u, d, 0.7, 0.74, 0.36, 0.36, '#6b4428', 20); G.cyl('metal', u, d, 0.05, 0.7, 0.03, 0.03, '#1b1c1e', 8); G.cyl('metal', u, d, 0.03, 0.06, 0.22, 0.2, '#1b1c1e', 14); solid(u - 0.27, u + 0.27, 0, 0.74, d - 0.27, d + 0.27); for (const [a, b, f] of pints || []) { G.box('paint', u + a - 0.045, u + a + 0.045, 0.74, 0.743, d + b - 0.045, d + b + 0.045, '#d9c27a'); pint(u + a, d + b, 0.743, f); } };
    // buttoned settles under the windows and up the end wall, with tables
    const settle = (u0, u1, d0, d1, back) => { G.box('wood', u0, u1, 0.03, 0.38, d0, d1, OAK, 'y-'); G.box('fabric', u0, u1, 0.38, 0.48, d0, d1, LEA); if (back === 'd') { G.box('fabric', u0, u1, 0.48, 0.98, d0, d0 + 0.14, shade(LEA, 0.92)); G.box('wood', u0, u1, 0.98, 1.03, d0 - 0.01, d0 + 0.16, DK); } else { G.box('fabric', u0, u0 + 0.14, 0.48, 0.98, d0, d1, shade(LEA, 0.92)); G.box('wood', u0 - 0.01, u0 + 0.16, 0.98, 1.03, d0, d1, DK); } solid(u0, u1, 0, 0.98, d0, d1); };
    settle(0.24, dm - 1.35, 0.4, 0.98, 'd'); settle(0.24, 0.8, 1.1, 3.1, 'u'); settle(dm + 1.35, R - 0.05, 0.4, 0.98, 'd'); for (const [u, d, p] of [[1.9, 1.65, [[0.1, 0.08, 1], [-0.14, -0.05, 0.4]]], [4.0, 1.65, [[0, 0.1, 0.8]]], [9.0, 1.65, [[-0.1, 0.05, 1], [0.12, -0.08, 1]]], [11.2, 1.65, []]]) { table(u, d, p); stool(u - 0.35, d + 0.62, 0.5); stool(u + 0.4, d + 0.55, 0.5); }
    // a timber screen each side of the door
    for (const u of [dm - 1.2, dm + 1.14]) { G.box('wood', u, u + 0.06, 0.03, 1.15, 0.3, 1.5, OAK, 'y-'); G.box('wood', u - 0.01, u + 0.07, 1.15, 1.2, 0.29, 1.52, DK); G.box('wood', u, u + 0.06, 1.85, 1.9, 0.3, 1.5, DK); G.box('wood', u, u + 0.06, 1.2, 1.85, 1.44, 1.5, DK); G.box('frost', u + 0.02, u + 0.04, 1.2, 1.85, 0.3, 1.44, '#ffffff'); solid(u, u + 0.06, 0, 1.9, 0.3, 1.5); }
    // the fire on the end wall, with a chimney breast, mantel and a mirror
    const f = 5.2; G.box('plaster', 0.2, 0.62, 0, CH, f - 1.0, f + 1.0, '#8f3f33'); solid(0.2, 0.62, 0, CH, f - 1.0, f + 1.0); G.box('ceramic', 0.62, 0.63, 0, 0.95, f - 0.5, f + 0.5, '#0f0d0c'); for (const s of [-1, 1]) G.box('wood', 0.62, 0.74, 0, 1.2, f + s * 0.6 - 0.1, f + s * 0.6 + 0.1, DK); G.box('wood', 0.62, 0.84, 1.2, 1.27, f - 0.85, f + 0.85, DK); G.pic(14, 'u+', 0.634, f - 0.36, f + 0.36, 0.14, 0.8, 'glowart'); for (let i = -3; i < 4; i++) G.box('metal', 0.68, 0.7, 0.08, 0.36, f + i * 0.12 - 0.008, f + i * 0.12 + 0.008, '#15161a'); G.box('metal', 0.67, 0.71, 0.34, 0.37, f - 0.42, f + 0.42, '#15161a'); G.box('ceramic', 0.62, 1.05, 0.03, 0.06, f - 0.8, f + 0.8, '#2b2c30');
    G.box('wood', 0.62, 0.65, 1.42, 2.22, f - 0.55, f + 0.55, '#c9a24a'); G.quad('mirror', [0.655, 1.48, -(f - 0.49)], [0.655, 1.48, -(f + 0.49)], [0.655, 2.16, -(f + 0.49)], [0.655, 2.16, -(f - 0.49)], [1, 0, 0], '#e8eef2'); for (const [d, k] of [[-0.7, '#c9a24a'], [0.7, '#7fb5c9']]) G.cyl('ceramic', 0.72, f + d, 1.27, 1.45, 0.05, 0.03, k, 10); table(1.75, 5.2, [[0.05, 0.05, 1]]); stool(1.75, 4.6, 0.5); stool(1.8, 5.85, 0.5);
    // the pool table, cues, the dart board, the telly
    const pu = 11.4, p0 = 3.6, p1 = 5.9; G.box('wood', pu - 0.68, pu + 0.68, 0.62, 0.8, p0, p1, OAK); G.box('fabric', pu - 0.56, pu + 0.56, 0.8, 0.805, p0 + 0.12, p1 - 0.12, '#1f7a46'); for (const [a, b, c, d] of [[-0.68, -0.56, p0, p1], [0.56, 0.68, p0, p1], [-0.56, 0.56, p0, p0 + 0.12], [-0.56, 0.56, p1 - 0.12, p1]]) G.box('wood', pu + a, pu + b, 0.8, 0.85, c, d, '#7a4e2c'); for (const a of [-0.55, 0.55]) for (const d of [p0 + 0.13, (p0 + p1) / 2, p1 - 0.13]) G.cyl('ceramic', pu + a, d, 0.8, 0.852, 0.055, 0.055, '#0c0c0c', 12); for (const a of [-0.56, 0.44]) for (const d of [p0 + 0.08, p1 - 0.2]) G.box('wood', pu + a, pu + a + 0.12, 0.03, 0.62, d, d + 0.12, DK, 'y-'); solid(pu - 0.68, pu + 0.68, 0, 0.85, p0, p1);
    for (const [a, d, k] of [[0.1, 0.5, '#d8392f'], [-0.2, 0.7, '#f2b01e'], [0.25, 0.9, '#f2b01e'], [-0.05, 1.1, '#d8392f'], [0.3, 1.5, '#d8392f'], [-0.35, 1.45, '#111111'], [0.0, 1.8, '#f4f2ea'], [-0.3, 0.42, '#f2b01e']]) { G.cyl('ceramic', pu + a, p0 + d, 0.805, 0.83, 0.014, 0.026, k, 10, false); G.cyl('ceramic', pu + a, p0 + d, 0.83, 0.857, 0.026, 0.006, k, 10); } G.beam('wood', [pu - 0.3, 0.86, p1 - 0.5], [pu + 0.5, 0.9, p1 + 0.1], 0.02, '#c9a06a'); G.box('wood', pu - 0.3, pu + 0.3, 1.86, 1.92, p0 + 0.3, p1 - 0.3, '#1f5a36'); G.box('glow', pu - 0.26, pu + 0.26, 1.85, 1.86, p0 + 0.35, p1 - 0.35, '#fff0cc'); for (const d of [p0 + 0.5, p1 - 0.5]) G.beam('metal', [pu, 1.92, d], [pu, CH, d], 0.012, '#2a2a2a');
    G.box('wood', R - 0.05, R, 0.9, 1.9, 6.7, 7.4, DK); for (let i = 0; i < 5; i++) G.cyl('wood', R - 0.08, 6.8 + i * 0.12, 0.4, 1.85, 0.013, 0.007, '#c9a06a', 6); G.box('wood', R - 0.06, R, 1.35, 2.15, 2.5, 3.3, '#15120f'); G.pic(13, 'u-', R - 0.066, 2.56, 3.24, 1.41, 2.09, 'shopart');
    G.box('ceramic', R - 0.09, R - 0.03, 1.6, 2.4, 4.0, 5.4, '#0a0b0d'); G.pic(12, 'u-', R - 0.095, 4.04, 5.36, 1.64, 2.36, 'glowart'); for (const [d, k] of [[1.6, '#c9b48a'], [3.4, '#2a2420'], [7.2, '#c9b48a']]) { G.box('wood', 0.225, 0.25, 1.4, 1.95, d - 0.38, d + 0.38, k); G.pic(2, 'u+', 0.252, d - 0.33, d + 0.33, 1.45, 1.9, 'print'); }
    // the middle of the floor: two more tables and a high table by the bar
    table(3.9, 4.5, [[0.12, 0, 0.7]]); stool(3.35, 4.55, 0.5); stool(4.2, 5.0, 0.5); stool(4.15, 3.95, 0.5); table(7.9, 4.3, [[-0.1, 0.1, 1], [0.12, 0, 0.3]]); stool(7.4, 4.6, 0.5); stool(8.45, 4.35, 0.5); stool(7.9, 3.72, 0.5);
    this.spots.regulars = [[4.1, bd - 0.95, 0], [9.1, bd - 0.95, 0], [10.3, 5.2, 1], [12.45, 4.3, -1]].map(([u, d, s]) => { const p = this.world(u, d, {}), q = this.world(s ? pu : u, s ? 4.7 : B, {}); return { x: p.x, z: p.z, h: Math.atan2(q.x - p.x, q.z - p.z) }; });
  }

  // ---- a clothes shop
  clothes(G) {
    const S = this.solids, W = this.W, DP = this.DP, CH = this.CH, B = DP - 0.2, solid = (...a) => S.push(a), R = W - 0.2, GAR = ['#1d2f55', '#7b8087', '#74202c', '#2f4f3a', '#c99a22', '#1b1c20', '#d8d4c8', '#3f8fd0', '#b8433f', '#536878'];
    const door = this.front.doors[0] || { u0: W / 2, u1: W / 2 + 1 }, dl = (door.u0 + door.u1) / 2 < W / 2;   // door on the left: rails go on the right
    const X = u => dl ? W - u : u, bx = (name, a, b, y0, y1, d0, d1, col, skip) => G.box(name, Math.min(X(a), X(b)), Math.max(X(a), X(b)), y0, y1, d0, d1, col, skip), sd = (a, b, y0, y1, d0, d1) => solid(Math.min(X(a), X(b)), Math.max(X(a), X(b)), y0, y1, d0, d1);
    // a long rail of coats and jumpers down one wall
    const r0 = 1.1, r1 = B - 2.4; G.beam('metal', [X(0.5), 1.7, r0], [X(0.5), 1.7, r1], 0.03, '#b9bcc0'); for (const d of [r0, (r0 + r1) / 2, r1]) G.beam('metal', [X(0.5), 0, d], [X(0.5), 1.7, d], 0.03, '#b9bcc0');
    let k = 0; for (let d = r0 + 0.12; d < r1 - 0.1; d += 0.11) { const c = GAR[(k * 7 + 3) % GAR.length], len = 0.62 + ((k * 13) % 5) * 0.07; bx('fabric', 0.24, 0.76, 1.66 - len, 1.66, d - 0.03, d + 0.03, c); bx('metal', 0.47, 0.53, 1.66, 1.72, d - 0.008, d + 0.008, '#3a3a3a'); k++; } sd(0.2, 0.8, 0, 1.75, r0, r1);
    // shelves of folded things on the other wall
    for (let d = 1.0; d + 1.3 < B - 1.9; d += 1.35) { bx('wood', R - 0.4, R, 0, 2.0, d, d + 1.3, '#d9cdb4'); G.pic(7, dl ? 'u+' : 'u-', X(R - 0.405), d + 0.03, d + 1.27, 0.2, 1.95, 'shopart'); } sd(R - 0.4, R, 0, 2.0, 1.0, B - 1.9);
    // a table of jeans in the middle
    const tu = W / 2, td = Math.min(3.6, DP / 2); if (W > 3.9) { G.box('wood', tu - 0.55, tu + 0.55, 0.7, 0.75, td - 0.4, td + 0.4, '#c9b08a'); for (const [a, b] of [[-0.5, -0.35], [0.5, -0.35], [-0.5, 0.35], [0.5, 0.35]]) G.box('wood', tu + a - 0.03, tu + a + 0.03, 0, 0.7, td + b - 0.03, td + b + 0.03, '#b89a70', 'y-y+'); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) G.box('fabric', tu - 0.5 + i * 0.36, tu - 0.2 + i * 0.36, 0.75 + j * 0.035, 0.78 + j * 0.035, td - 0.3, td + 0.3, shade(['#2b3445', '#1e1f24', '#536878'][i], 0.9 + j * 0.06)); solid(tu - 0.55, tu + 0.55, 0, 0.9, td - 0.4, td + 0.4); }
    // the counter across the back, the keeper behind it, a mirror and the changing room
    const cu0 = 1.3, cu1 = Math.min(W - 0.3, 3.3); bx('wood', cu0, cu1, 0, 0.95, B - 1.35, B - 0.85, '#3a3028'); bx('wood', cu0 - 0.03, cu1 + 0.03, 0.95, 0.99, B - 1.38, B - 0.82, '#d9cdb4'); sd(cu0, cu1, 0, 1.0, B - 1.35, B - 0.85);
    bx('ceramic', (cu0 + cu1) / 2 - 0.2, (cu0 + cu1) / 2 + 0.2, 0.99, 1.1, B - 1.25, B - 0.95, '#22262b');
    this.spots.keeper = this.world(X((cu0 + cu1) / 2), B - 0.45, {}); this.spots.keeperBack = true; this.spots.buy = this.world(X((cu0 + cu1) / 2), B - 1.95, {});
    bx('paint', 0.2, 1.2, 0, 2.1, B - 1.1, B - 1.05, '#d9cdb4'); for (let i = 0; i < 5; i++) bx('fabric', 0.24 + i * 0.19, 0.42 + i * 0.19, 0.1, 2.05, B - 1.16, B - 1.1, i & 1 ? '#6b2a35' : '#74202c'); G.beam('metal', [X(0.2), 2.08, B - 1.13], [X(1.2), 2.08, B - 1.13], 0.025, '#b9bcc0'); sd(0.2, 1.2, 0, 2.1, B - 1.1, B - 1.05); sd(1.15, 1.2, 0, 2.1, B - 1.1, B);
    { const a = Math.min(X(cu1 + 0.15), X(cu1 + 0.85)), b = Math.max(X(cu1 + 0.15), X(cu1 + 0.85)); if (cu1 + 0.9 < W) { G.box('wood', a - 0.04, b + 0.04, 0.26, 2.0, B - 0.03, B, '#3a3028'); G.quad('mirror', [a, 0.3, -(B - 0.035)], [b, 0.3, -(B - 0.035)], [b, 1.96, -(B - 0.035)], [a, 1.96, -(B - 0.035)], [0, 0, 1], '#e8eef2'); } }
    // two dressed forms in the window
    const l = this.front.lights[0]; if (l) for (const [i, u] of [l.u0 + 0.55, l.u1 - 0.55].entries()) { if (l.u1 - l.u0 < 1.4 && i) break; G.cyl('wood', u, 0.75, l.y0, l.y0 + 0.06, 0.2, 0.2, '#2a2a2a', 12); G.cyl('metal', u, 0.75, l.y0 + 0.06, l.y0 + 0.75, 0.02, 0.02, '#8f959b', 6); G.cyl('fabric', u, 0.75, l.y0 + 0.75, l.y0 + 1.35, 0.15, 0.2, GAR[i ? 2 : 0], 12); G.cyl('fabric', u, 0.75, l.y0 + 1.35, l.y0 + 1.42, 0.2, 0.07, GAR[i ? 2 : 0], 12); G.cyl('ceramic', u, 0.75, l.y0 + 1.42, l.y0 + 1.5, 0.05, 0.05, '#e9e4d8', 8); }
    G.pic(8, 'd-', SET + 0.03, (l ? l.u0 : 0.4) + 1.0, (l ? l.u0 : 0.4) + 1.8, 1.3, 2.1, 'shopart');
  }
}

export class Rooms {
  constructor(game) { this.game = game; this.list = []; this.keys = new Set(); this.M = null; this.self = { value: 0.25 }; this.cur = null; this.scanT = 0; this.lit = null; CHARACTERS.keeper = { name: 'Shopkeeper', short: 'Shopkeeper', role: '' }; }
  mats() {
    if (this.M) return this.M; const Tx = textures(), self = this.self, S = sheet();
    const lit = m => { m.onBeforeCompile = sh => { sh.uniforms.uSelf = self; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelf;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uSelf;'); }; return m; };
    const std = (map, rough, metal = 0, rep = 1, o = {}) => { let t = map; if (map && rep !== 1) { t = map.clone(); t.repeat.set(rep, rep); t.needsUpdate = true; } return lit(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: rough, metalness: metal, ...o })); };
    return this.M = { plaster: std(Tx.plaster, 0.93, 0, 0.6), paint: std(null, 0.5), wood: std(Tx.wood, 0.62), tile: std(Tx.tile, 0.25, 0, 1 / 0.6), fabric: std(Tx.fabric, 0.97, 0, 3), ceramic: std(null, 0.2), metal: std(null, 0.3, 0.85), mirror: std(null, 0.03, 1), print: std(Tx.art, 0.8), shopart: std(S, 0.7), frost: new THREE.MeshStandardMaterial({ color: 0xf2f6f7, transparent: true, opacity: 0.55, roughness: 0.5, depthWrite: false, side: THREE.DoubleSide }),
      glowart: new THREE.MeshBasicMaterial({ map: S, vertexColors: true, toneMapped: false }), glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
      pane: new THREE.MeshStandardMaterial({ color: 0xcfe0e6, transparent: true, opacity: 0.12, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }) };
  }
  // a new session: shops are restocked and nobody remembers you
  start() { for (const R of this.list) { R.keeper = null; R.refill(); R.cool = 0; R.near = false; R.in = false; for (const L of R.leaves) { L.a = 0; L.open = false; } } this.cur = null; this.lit = null; }
  inside(x, y, z) { for (const R of this.list) if (R.inside(x, y, z)) return R; return null; }
  // shops show on the map
  addBlips(b) { for (const R of this.list) b.push({ x: R.cx, z: R.cz, type: 'shop', color: R.kind === 'clothes' ? '#d58cff' : '#4caf7d' }); }

  update(dt) {
    const g = this.game, p = g.player, env = g.env, cam = g.camera.position; if (!p) return;
    while (ROOMS_PENDING.length) { const rec = ROOMS_PENDING.pop(); if (rec.room.kind === 'house') { g.homes?.take(rec); continue; } if (this.keys.has(rec.key)) continue; try { this.list.push(new Room(this, rec)); this.keys.add(rec.key); } catch (e) { console.warn('Room could not be built', rec.room, e); this.keys.add(rec.key); } }
    this.self.value = damp(this.self.value, 0.22 + 0.12 * (env.night || 0) + (g.quality?.lights ? 0 : 0.25), 2, dt);
    let cur = null, litRoom = null, ld = 1e9;
    for (const R of this.list) {
      const d = Math.hypot(p.pos.x - R.cx, p.pos.z - R.cz), near = d < R.rad + 38; R.group.visible = near || Math.hypot(cam.x - R.cx, cam.z - R.cz) < R.rad + 90;
      if (near !== R.near) { R.near = near; if (near) this.staff(R); else { if (R.keeper) { g.actors.remove(R.keeper); R.keeper = null; } for (const q of R.regulars || []) if (!q.removed) g.actors.remove(q); R.regulars = null; } }
      if (R.stage === 1 && !(near && (p.state === 'foot' || p.state === 'ko') && R.inside(p.pos.x, p.pos.y, p.pos.z))) this.done(R);   // walked out of a hold-up
      if (!near) { if (R.cool > 0) { R.cool -= dt; if (R.cool <= 0) R.refill(); } continue; }
      if (R.keeper && (R.keeper.removed || !R.keeper.alive && R.keeper.t > 30)) R.keeper = null;
      const was = R.in; R.in = (p.state === 'foot' || p.state === 'ko') && R.inside(p.pos.x, p.pos.y, p.pos.z); if (R.in) cur = R; if (d < ld && d < R.rad + 14) { ld = d; litRoom = R; }
      if (R.in !== was && R.in) g.ui.toast?.(R.name, 'info');
      if (R.inside(cam.x, cam.y, cam.z)) env.indoors = true;
      // doors open for whoever walks up to them
      for (const L of R.leaves) { const want = p.state === 'foot' && Math.hypot(p.pos.x - L.x, p.pos.z - L.z) < 2.3; if (want !== L.open) { L.open = want; g.audio.playOneShot(want ? 'door_open' : 'door_close', { position: { x: L.x, y: 1, z: L.z }, volume: 0.45, pitch: L.parts.length > 1 ? 1.5 : 0.9 }); }
        L.a = damp(L.a, L.open ? 1 : 0, L.open ? 7 : 4, dt); for (const q of L.parts) { if (q.swing) q.g.rotation.y = L.a * 1.45; else q.g.position.x = q.from + q.slide * L.a; } }
      if (R.cool > 0 && !R.in) { R.cool -= dt; if (R.cool <= 0) R.refill(); }
    }
    // the lamps of the room you are in or beside take the first places in the pool; the flat keeps them otherwise
    if (litRoom !== this.lit) { this.lit = litRoom; env.roomLights = litRoom ? litRoom.lights : g.interiors?.near ? g.interiors.lights : null; env.lampTimer = 0; } else if (litRoom && env.roomLights !== litRoom.lights) { env.roomLights = litRoom.lights; env.lampTimer = 0; }
    this.cur = cur; if (cur) this.serve(cur, dt);
  }
  // someone behind the counter
  staff(R) {
    const g = this.game, s = R.spots.keeper; if (!s || (R.keeper && !R.keeper.removed)) return;
    const h = Math.atan2(R.tx, R.tz) + (R.spots.keeperBack ? Math.PI / 2 : R.spots.keeperFace > 0 ? 0 : Math.PI), hd = R.spots.keeperBack ? Math.atan2(-R.ix, -R.iz) : h;
    const a = R.keeper = g.actors.spawn({ role: R.kind === 'clothes' ? 'business' : 'shopper', team: 'neutral', x: s.x, z: s.z, heading: hd, keep: true, name: 'keeper' }); a.home = s; a.idle(g.player);
    if (R.spots.regulars && !R.regulars?.some(q => !q.removed)) R.regulars = R.spots.regulars.map((q, i) => { const m = g.actors.spawn({ role: i & 1 ? 'shopper' : 'business', team: 'neutral', x: q.x, z: q.z, heading: q.h, keep: true, name: 'regular' }); m.home = q; m.idle(); return m; });
    a.onHit = () => { if (R.rob && R.stage === 0) this.holdUp(R); };
  }
  holdUp(R) {
    const g = this.game, k = R.keeper; R.stage = 1; R.alarmT = 9; R.handT = 2.4; R.heldT = 0; if (k?.alive) { k.hands = 1; k.say(3); } g.dialogue.bark(any(SAY.rob), 'keeper'); g.audio.playOneShot('npc_gasp', { volume: 0.7 }); g.peds?.alarm?.(R.cx, R.cz, 25, 'gunshot');
    g.profile.stats.holdups = (g.profile.stats.holdups || 0) + 1;
  }
  menu(line, prompt, options, who = 'keeper') { this.game.dialogue.talk([[who, line]], { choice: { prompt, options: options.map(o => ({ label: o[0], lines: o[2] ? [[who, o[2]]] : [] })) }, onDone: i => options[i]?.[1]?.() }); }
  shop(R, line) {
    const g = this.game, P = g.profile, p = g.player, list = FOOD[R.kind] || FOOD.fuel;
    const opt = list.map(([name, price, hp, say]) => [`${name}, ${fmtMoney(price)}`, () => { if (P.money < price) { this.shop(R, any(SAY.poor)); return; } P.money = Math.round((P.money - price) * 100) / 100; p.health = Math.min(100, p.health + hp); if (p.stamina != null) p.stamina = 100; g.audio.playOneShot('cash', { volume: 0.5 }); g.ui.toast(`${name}: ${fmtMoney(price)}`, 'success'); this.shop(R, say); }]);
    opt.push(['Nothing, thanks', null, any(SAY.bye)]); this.menu(line, `You have ${fmtMoney(P.money)}.`, opt);
  }
  wardrobe(R, line) {
    const g = this.game, P = g.profile, cur = P.outfit || 'own';
    const list = OUTFITS.filter(o => o.id !== cur), n = 4, at = (this.page || 0) % Math.ceil(list.length / n), opt = list.slice(at * n, at * n + n).map(o => [R && o.c ? `${o.name}, €45` : o.name, () => this.change(o.id, R && o.c ? 45 : 0, R)]);
    if (list.length > n) opt.push(['Something else', () => { this.page = at + 1; this.wardrobe(R, R ? 'There is more over here.' : 'The other shelf.'); }]); opt.push(['Leave it', null, R ? any(SAY.bye) : '']);
    if (R) this.menu(line, `You have ${fmtMoney(P.money)}.`, opt); else this.menu(line, 'What will you wear?', opt.map(o => [o[0], o[1]]), 'narrator');
  }
  // put the clothes on; out of sight of the Garda, that is the end of them looking for you
  change(id, price, R) {
    const g = this.game, P = g.profile, pol = g.police; if (P.money < price) { if (R) this.wardrobe(R, any(SAY.poor)); else g.ui.toast('You have not the price of it', 'warn'); return; }
    if (pol?.level > 0 && pol.seen) { g.ui.toast('Not with the Garda looking in the window', 'warn'); return; }
    P.money -= price; P.outfit = id; applyOutfit(g, id); g.audio.playOneShot(price ? 'cash' : 'ui_select', { volume: 0.5 }); g.player.char.play?.('interact', 0.6);
    if (pol?.level > 0) { pol.clear(false); g.ui.toast('New clothes. Nobody is looking for someone dressed like that', 'success'); } else g.ui.toast(OUTFITS.find(o => o.id === id)?.name || 'Changed', 'success');
  }

  // what there is to do in the room the player is standing in
  serve(R, dt) {
    const g = this.game, p = g.player, k = R.keeper, W = g.combat?.weapon; R.quiet = Math.max(0, R.quiet - dt);
    // a hold-up: a firearm pointed at whoever is behind the counter
    if (R.rob && k?.alive && R.stage < 2) {
      let threat = false; if (W && !W.melee && !W.thrown && p.aiming && p.state === 'foot') { g.camera.getWorldDirection(_d); const dx = k.x - g.camera.position.x, dz = k.z - g.camera.position.z, l = Math.hypot(dx, dz) || 1; threat = l < 14 && (dx * _d.x + dz * _d.z) / l > 0.93; }
      if (g.police?.fired > 29.6) threat = true;
      if (R.stage === 0) { R.heldT = threat ? R.heldT + dt : 0; if (R.heldT > 0.35) { if (R.cool > 0) { R.heldT = -4; g.dialogue.bark(any(SAY.after), 'keeper'); } else this.holdUp(R); } }
    }
    if (R.stage === 1) {
      if (k?.alive) k.hands = 1; R.handT -= dt; if (R.handT <= 0 && R.float > 0 && k?.alive) { g.pay(R.float, 'From the cashier'); R.float = 0; }
      R.alarmT -= dt; if (R.alarmT <= 0 && R.alarmT > -100) { R.alarmT = -1000; g.police?.set(2); g.audio.playOneShot('wanted_up', { volume: 0.7 }); g.ui.toast('The alarm has gone off. The Garda are on the way.', 'warn'); }
    }
    if (g.inputBlocked || g.dialogue?.blocking || p.state !== 'foot' || g.hud.prompt || R.quiet > 0) return;
    const E = text => { g.hud.prompt = text; if (!g.input.pressed('KeyE')) return false; g.input.justPressed.delete('KeyE'); R.quiet = 0.4; return true; };
    if (R.stage === 1) {
      for (const t of R.tills) { if (t.taken || Math.hypot(p.pos.x - t.x, p.pos.z - t.z) > 1.25) continue; const held = g.input.keys?.has('KeyE');
        g.hud.prompt = `E Hold to empty the till · ${Math.round(t.prog * 100)}%`; if (held) { t.prog += dt / 2.4; if (((t.prog * 12) | 0) !== (((t.prog - dt / 2.4) * 12) | 0)) g.audio.playOneShot('ui_move', { volume: 0.3, pitch: 0.8 + t.prog * 0.6 }); } else t.prog = Math.max(0, t.prog - dt * 0.5);
        if (t.prog >= 1) { t.taken = true; g.pay(t.cash, 'From the till'); t.cash = 0; if (R.tills.every(q => q.taken)) g.ui.toast('That is all of it. Go.', 'info'); } return; }
      return;
    }
    const b = R.spots.buy; if (!b || !k?.alive || Math.hypot(p.pos.x - b.x, p.pos.z - b.z) > 1.5) return;
    if (R.kind === 'clothes') { if (E('E Look through the rails')) this.wardrobe(R, any(SAY.clothes)); }
    else if (E(R.stage === 2 ? 'E Talk' : R.kind === 'pub' ? 'E Order at the bar' : 'E Buy something to eat')) { if (R.stage === 2) g.dialogue.bark(any(SAY.after), 'keeper'); else this.shop(R, any(SAY.hello)); }
  }
  // the player has left a shop that was being held up
  done(R) { R.stage = 2; R.cool = 420; if (R.keeper?.alive) R.keeper.hands = 0; if (R.alarmT > -100) { R.alarmT = -1000; this.game.police?.set(2); this.game.ui.toast('Someone has rung the Garda.', 'warn'); } }
}
const _d = new THREE.Vector3();
