// Engines for the cars around the player. The handful nearest the camera each get a voice: engine by the kind of car, tyres on
// the road, pitch bent by how fast the car is closing or leaving (the doppler shift a passing car has), placed in space.
// Everything further away is left to the town's hum.
const MAX = 5, NEAR = 75, FAR = 95, C = 343;

export class TrafficSound {
  constructor(game) { this.game = game; this.voices = new Map(); this.t = 0; this.cam = null; this.cv = { x: 0, y: 0, z: 0 }; }
  clear() { for (const s of this.voices.values()) s.es.dispose(); this.voices.clear(); this.cam = null; }
  update(dt) {
    const g = this.game, a = g.audio, cam = g.camera.position; if (!a?.ready || dt <= 0) return;
    if (this.cam) { const k = 1 / dt; this.cv.x = (cam.x - this.cam.x) * k; this.cv.y = (cam.y - this.cam.y) * k; this.cv.z = (cam.z - this.cam.z) * k; if (Math.hypot(this.cv.x, this.cv.z) > 80) this.cv.x = this.cv.z = this.cv.y = 0; } else this.cam = { x: 0, y: 0, z: 0 };
    this.cam.x = cam.x; this.cam.y = cam.y; this.cam.z = cam.z;
    // who gets a voice: now and then, the nearest cars with someone driving them
    this.t -= dt;
    if (this.t <= 0) { this.t = 0.3; const near = [];
      for (const v of g.vehicles.list) { if (v.playerDriven || v.disposed || v.dead || v.health <= 0 || !(v.ai || v.driver) || v.parked) continue; const d = Math.hypot(v.x - cam.x, v.z - cam.z); if (d < (this.voices.has(v) ? FAR : NEAR)) near.push([d - (this.voices.has(v) ? 8 : 0), v]); }
      near.sort((p, q) => p[0] - q[0]); const keep = new Set(near.slice(0, MAX).map(p => p[1]));
      for (const [v, s] of this.voices) if (!keep.has(v)) { s.es.dispose(); this.voices.delete(v); }
      for (const v of keep) if (!this.voices.has(v)) this.voices.set(v, { es: a.createEngine({ type: v.spec.engine, pitch: 0.93 + ((v.id * 0.6180339887) % 1) * 0.14 }), rpm: 0.15, th: 0.2, sp: Math.abs(v.speed || 0), lvl: 0 });
    }
    const indoors = g.env.indoors ? 0.45 : 1;
    for (const [v, s] of this.voices) {
      if (v.disposed) { s.es.dispose(); this.voices.delete(v); continue; }
      const sp = Math.abs(v.speed || 0), acc = (sp - s.sp) / dt; s.sp = sp;
      // a plausible rev counter for a car on rails: climbing through each gear, dropping at the change
      const gear = Math.min(4, Math.floor(sp / 8.5)), inG = (sp - gear * 8.5) / 8.5, rpm = sp < 0.6 ? 0.06 : 0.2 + 0.5 * inG + 0.12 * Math.min(1, gear / 3);
      const th = sp < 0.6 ? 0 : acc > 0.6 ? 0.75 : acc < -1 ? 0 : 0.3; s.rpm += (rpm - s.rpm) * Math.min(1, dt * 6); s.th += (th - s.th) * Math.min(1, dt * 4); s.lvl = Math.min(1, s.lvl + dt * 2);
      // doppler: speed of the car towards the listener, and of the listener towards the car
      const dx = cam.x - v.x, dy = cam.y - (v.y + 0.6), dz = cam.z - v.z, d = Math.hypot(dx, dy, dz) || 1, hx = Math.sin(v.heading), hz = Math.cos(v.heading), vs = (v.speed || 0) * (hx * dx + hz * dz) / d, vl = -(this.cv.x * dx + this.cv.y * dy + this.cv.z * dz) / d;
      s.es.update({ rpm: v.mode === 'sim' && v.rpm > 0 ? v.rpm : s.rpm, throttle: v.mode === 'sim' ? (v.throttle ?? s.th) : s.th, position: { x: v.x, y: v.y + 0.6, z: v.z }, speed: sp, doppler: (C + vl) / (C - vs), level: s.lvl * indoors });
    }
  }
}
