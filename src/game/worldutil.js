// Shared helpers for missions and side activities: roadside spots, glowing world markers, cast looks.
import * as THREE from 'three';
import { F } from '../world/roadgraph.js';
import { randomLook } from '../entities/character.js';
import { mulberry32 } from '../core/util.js';

const LP = { x: 0, z: 0, dx: 0, dz: 0 };
// A usable roadside location near (x, z): a kerbside parking pose and a footpath point on the same side.
// Returns { x, z (footpath), h (heading along the road), px, pz (parked car position), rx, rz (lane centre), dx, dz, edge }.
export function spot(game, x, z, side = 1, back = 0) {
  const G = game.world.graph; const n = G.nearest(x, z, 140, e => e.cls <= 8 && !(e.flags & (F.TUNNEL | F.ROUNDABOUT | F.LINK)) && e.len > 12) || G.nearest(x, z, 400, e => e.cls <= 8);
  if (!n) return { x, z, h: 0, px: x, pz: z, rx: x, rz: z, dx: 0, dz: 1, edge: null };
  const e = n.edge, dir = side < 0 && !e.oneway ? -1 : 1; const s = Math.min(e.len - 3, Math.max(3, n.s + back * dir)); G.lanePoint(e, dir, 0, s, LP); const lx = LP.dz, lz = -LP.dx; const lo = G.laneOffset(e, dir, 0);
  const kerb = e.width / 2 - Math.abs(lo); // distance from this lane's centre to the kerb on its left
  return { x: LP.x + lx * (kerb + 1.5), z: LP.z + lz * (kerb + 1.5), h: Math.atan2(LP.dx, LP.dz), px: LP.x + lx * Math.max(0, kerb - 1.05), pz: LP.z + lz * Math.max(0, kerb - 1.05), rx: LP.x, rz: LP.z, dx: LP.dx, dz: LP.dz, edge: e };
}
// a point offset from a spot: along the road (a) and away from the road (o)
export function off(s, a = 0, o = 0) { const lx = s.dz, lz = -s.dx; return { x: s.x + s.dx * a + lx * o, z: s.z + s.dz * a + lz * o, h: s.h }; }

// Glowing ground rings used for mission and activity targets.
const ringGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
export class Markers {
  constructor(game) { this.game = game; this.list = []; this.t = 0; }
  add(x, z, o = {}) {
    const col = new THREE.Color(o.color || '#ffd447');
    // a column of light that is brightest in a ring at the ground and fades out upwards, with slow bands rising through it
    const mat = new THREE.ShaderMaterial({ uniforms: { uC: { value: col }, uK: { value: 0.3 }, uT: { value: 0 } }, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform vec3 uC; uniform float uK, uT; varying vec2 vUv; void main() { float f = pow( clamp( 1.0 - vUv.y, 0.0, 1.0 ), 2.4 ), base = 1.0 - smoothstep( 0.0, 0.05, vUv.y ), band = 0.7 + 0.3 * sin( ( vUv.y * 5.0 - uT * 0.5 ) * 6.2832 ); gl_FragColor = vec4( uC * ( f * band * 1.5 + base * 3.0 ), uK * 2.4 ); }' });
    const mesh = new THREE.Mesh(ringGeo, mat); const r = o.r || 2.2; const hh = (o.h || 1.5) * 1.9; mesh.scale.set(r, hh, r); mesh.position.set(x, hh / 2 + 0.05, z); mesh.renderOrder = 4; this.game.scene.add(mesh);
    const m = { x, z, r, mesh, type: o.type || 'objective', blip: o.blip !== false, label: o.label || null, follow: o.follow || null }; this.list.push(m); return m;
  }
  remove(m) { if (!m) return; const i = this.list.indexOf(m); if (i >= 0) this.list.splice(i, 1); this.game.scene.remove(m.mesh); m.mesh.material.dispose(); m.gone = true; }
  clear() { for (const m of this.list.slice()) this.remove(m); }
  update(dt) { this.t += dt; const k = 0.26 + Math.sin(this.t * 3.2) * 0.09; for (const m of this.list) { if (m.follow) { m.x = m.follow.x; m.z = m.follow.z; m.mesh.position.x = m.x; m.mesh.position.z = m.z; } m.mesh.material.uniforms.uK.value = k; m.mesh.material.uniforms.uT.value = this.t; } }
  addBlips(b) { for (const m of this.list) if (m.blip) b.push({ x: m.x, z: m.z, type: m.type, label: m.label }); }
}

// Looks for the named cast (all invented people).
const rl = (seed, role, o) => ({ ...randomLook(mulberry32(seed), role), age: null, bag: null, backpack: null, hat: null, ...o });
export const CAST_LOOKS = {
  friend: () => rl(11, 'shopper', { sex: 'm', height: 1.74, build: 1.18, skin: '#eac9b0', hair: '#6b4a2b', hairStyle: 'short', top: '#7a3b2a', topStyle: 'jumper', bottom: '#39424e', shoes: '#5a4a3a' }),
  fixer: () => rl(12, 'business', { sex: 'm', height: 1.79, build: 1.06, skin: '#f1d3bd', hair: '#c9c7c0', hairStyle: 'short', top: '#3d4a3c', topStyle: 'coat', bottom: '#2d2a26', under: '#f0eee8', tie: null }),
  rival: () => rl(13, 'business', { sex: 'm', height: 1.84, build: 0.98, skin: '#e8c4a8', hair: '#1c1612', hairStyle: 'short', top: '#1f2733', bottom: '#1f2733', tie: '#8d2f3a' }),
  enforcer: () => rl(14, 'thug', { sex: 'm', height: 1.92, build: 1.3, skin: '#f0cdb6', hair: '#3a2a1e', hairStyle: 'crop', top: '#4b2a55', topStyle: 'tracksuit', bottom: '#1e1f24', shoes: '#e8e4dc' }),
  mechanic: () => rl(15, 'shopper', { sex: 'f', height: 1.67, build: 1.02, skin: '#eac9b0', hair: '#3a2a1e', hairStyle: 'ponytail', top: '#2b3a52', topStyle: 'jumper', bottom: '#2b3a52', shoes: '#2a221c' }),
  sergeant: () => rl(16, 'police', { sex: 'f', height: 1.72, build: 1.0, skin: '#f1d3bd', hair: '#8a8a86', hairStyle: 'bob' }),
  duo1: () => rl(17, 'shopper', { sex: 'm', height: 1.7, build: 0.95, skin: '#f4dccb', hair: '#c96a2c', hairStyle: 'short', top: '#f2a81d', topStyle: 'hoodie', bottom: '#2b3445' }),
  duo2: () => rl(18, 'commuter', { sex: 'm', height: 1.86, build: 0.9, skin: '#e8c4a8', hair: '#1c1612', hairStyle: 'crop', top: '#536878', topStyle: 'coat', bottom: '#252b33', backpack: '#2a2a2e' }),
  shopkeeper: () => rl(19, 'shopper', { sex: 'f', height: 1.6, build: 1.1, skin: '#f1d3bd', hair: '#c9c7c0', hairStyle: 'bob', top: '#8a4a6a', topStyle: 'jumper', bottom: '#3a3a3a', age: 'old' }),
  yardhand: () => rl(20, 'delivery', { sex: 'm' }), customer: () => rl(21, 'shopper', { sex: 'f', age: 'old' }), landlord: () => rl(22, 'shopper', { sex: 'm', build: 1.25, top: '#2f3d52', topStyle: 'jumper' }),
  nervous: () => rl(23, 'commuter', { sex: 'm', build: 0.88 }), contact: () => rl(24, 'shopper', { sex: 'm', topStyle: 'hoodie', top: '#3b4a3a' }), guard: () => rl(25, 'delivery', { sex: 'm', build: 1.2 }),
  thug: i => rl(30 + i, 'thug', {}),
};
