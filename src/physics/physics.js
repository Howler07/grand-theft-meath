// Thin wrapper around the Rapier 3D physics engine.
import RAPIER from 'rapier';
import { CG, groups } from '../core/config.js';

export { RAPIER };
export const GROUPS = {
  ground: groups(CG.GROUND, 0xffff),
  static: groups(CG.STATIC, 0xffff),
  vehicle: groups(CG.VEHICLE, CG.GROUND | CG.STATIC | CG.VEHICLE | CG.PROP),
  vehicleNoGround: groups(CG.VEHICLE, CG.STATIC | CG.VEHICLE | CG.PROP),
  none: groups(CG.VEHICLE, 0),
  player: groups(CG.CHAR, CG.GROUND | CG.STATIC | CG.PROP),
  qPlayer: groups(0xffff, CG.GROUND | CG.STATIC | CG.VEHICLE | CG.PROP),
  playerNoGround: groups(CG.CHAR, CG.STATIC | CG.VEHICLE | CG.PROP),
  npc: groups(CG.NPC, CG.VEHICLE | CG.CHAR | CG.PROP),
  prop: groups(CG.PROP, 0xffff),
  // query-only filters (membership = everything)
  qWheel: groups(0xffff, CG.GROUND),
  qCamera: groups(0xffff, CG.GROUND | CG.STATIC | CG.VEHICLE),
  qBullet: groups(0xffff, CG.GROUND | CG.STATIC | CG.VEHICLE | CG.NPC | CG.CHAR | CG.PROP),
  qSight: groups(0xffff, CG.STATIC),
  qSolid: groups(0xffff, CG.STATIC | CG.VEHICLE | CG.PROP),
};

export class Physics {
  constructor() { this.world = null; this.ray = null; this.entities = new Map(); /* collider handle -> game entity */ }
  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    // Infinite-feeling ground slab: top surface at y = 0.
    const gb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -5, 0));
    this.groundCollider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(20000, 5, 20000).setCollisionGroups(GROUPS.ground).setFriction(0.9), gb);
    this.ball = new RAPIER.Ball(0.22);
    this.identityRot = { x: 0, y: 0, z: 0, w: 1 };
  }
  step(dt) { this.world.timestep = dt; this.world.step(); }
  register(collider, entity) { this.entities.set(collider.handle, entity); }
  unregister(collider) { this.entities.delete(collider.handle); }
  entityOf(collider) { return collider ? this.entities.get(collider.handle) : undefined; }

  // Ray cast. Returns { toi, collider, normal?, entity } or null.
  castRay(ox, oy, oz, dx, dy, dz, maxToi, filterGroups, excludeBody, wantNormal) {
    const r = this.ray; r.origin.x = ox; r.origin.y = oy; r.origin.z = oz; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    if (wantNormal) {
      const h = this.world.castRayAndGetNormal(r, maxToi, true, undefined, filterGroups, undefined, excludeBody || undefined);
      return h ? { toi: h.timeOfImpact ?? h.toi, collider: h.collider, normal: h.normal, entity: this.entityOf(h.collider) } : null;
    }
    const h = this.world.castRay(r, maxToi, true, undefined, filterGroups, undefined, excludeBody || undefined);
    return h ? { toi: h.timeOfImpact ?? h.toi, collider: h.collider, entity: this.entityOf(h.collider) } : null;
  }
  // Sphere sweep used by the camera. Returns distance along the sweep that is free (<= maxDist).
  sweepSphere(ox, oy, oz, dx, dy, dz, maxDist, filterGroups, excludeBody) {
    const h = this.world.castShape({ x: ox, y: oy, z: oz }, this.identityRot, { x: dx, y: dy, z: dz }, this.ball, 0, maxDist, true, undefined, filterGroups, undefined, excludeBody || undefined);
    if (!h) return maxDist; const t = h.time_of_impact ?? h.timeOfImpact ?? h.toi; return Math.max(0, Math.min(maxDist, t));
  }
}
