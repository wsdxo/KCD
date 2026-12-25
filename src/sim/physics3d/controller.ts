import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  copyVec3,
  dotVec3,
  lengthVec3,
  scaleVec3,
} from '../../core/vec3.ts';
import { quatIdentity } from '../../core/quat.ts';
import { collideShapes } from './narrowphase.ts';
import { beginContactPoolTick } from './pool.ts';
import { computeShapeAabb } from './shape.ts';
import type { PhysicsWorld } from './world.ts';
import type { RigidBodyState, ShapeDesc } from './types.ts';

export interface CapsuleMoveResult {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  contacts: number;
}

export interface CapsuleControllerOptions {
  /** Maximum penetration correction added per contact (m). */
  skin?: number;
  /** Position solver iterations per substep. */
  iterations?: number;
  /** Hard cap on movement substeps for very long moves. */
  maxSubsteps?: number;
}

/**
 * Kinematic capsule mover on top of PhysicsWorld.
 * Uses overlap + iterative push-out + velocity sliding; subdivides long moves
 * so fast warp/dodge steps cannot tunnel through thin static geometry.
 */
export class CapsuleController {
  readonly shape: Extract<ShapeDesc, { kind: 'capsule' }>;
  readonly radius: number;
  readonly halfHeight: number;
  private readonly world: PhysicsWorld;
  private readonly skin: number;
  private readonly iterations: number;
  private readonly maxSubsteps: number;
  private readonly identity = quatIdentity();

  constructor(
    world: PhysicsWorld,
    radius: number,
    halfHeight: number,
    opts: CapsuleControllerOptions = {},
  ) {
    this.world = world;
    this.radius = radius;
    this.halfHeight = halfHeight;
    this.shape = { kind: 'capsule', radius, halfHeight };
    this.skin = opts.skin ?? 0.001;
    this.iterations = opts.iterations ?? 4;
    this.maxSubsteps = opts.maxSubsteps ?? 32;
  }

  /**
   * Moves capsule center from `start` by `displacement`, optionally sliding
   * an input velocity. Only static/kinematic bodies block the controller.
   */
  move(start: Vec3, displacement: Vec3, inputVelocity?: Vec3): CapsuleMoveResult {
    const velocity = inputVelocity ? copyVec3(inputVelocity) : { x: 0, y: 0, z: 0 };
    const total = lengthVec3(displacement);
    const stepLen = Math.max(this.radius * 0.5, 0.05);
    const substeps = Math.max(1, Math.min(this.maxSubsteps, Math.ceil(total / stepLen)));
    const stepDelta = scaleVec3(displacement, 1 / substeps);
    let position = copyVec3(start);
    let grounded = false;
    let contacts = 0;

    for (let s = 0; s < substeps; s++) {
      position = addScaledVec3(position, stepDelta, 1);
      for (let iter = 0; iter < this.iterations; iter++) {
        let deepest = 0;
        let pushNormal: Vec3 | null = null;
        const candidates = this.candidatesAt(position);
        beginContactPoolTick();
        for (const body of candidates) {
          const result = collideShapes(
            this.shape,
            position,
            this.identity,
            body.shape,
            body.position,
            body.rotation,
            0,
          );
          if (!result || result.points.length === 0) continue;
          let minSep = Infinity;
          for (const point of result.points) {
            if (point.separation < minSep) minSep = point.separation;
          }
          const depth = -minSep;
          if (depth <= 0) continue;
          if (depth > deepest) {
            deepest = depth;
            // result.normal points capsule -> other; push capsule along its opposite.
            pushNormal = scaleVec3(result.normal, -1);
          }
        }
        if (!pushNormal || deepest <= 0) break;
        position = addScaledVec3(position, pushNormal, deepest + this.skin);
        contacts += 1;
        if (pushNormal.y > 0.5) grounded = true;
        const into = dotVec3(velocity, pushNormal);
        if (into < 0) velocity.x -= pushNormal.x * into;
        if (into < 0) velocity.y -= pushNormal.y * into;
        if (into < 0) velocity.z -= pushNormal.z * into;
      }
    }
    return { position, velocity, grounded, contacts };
  }

  private candidatesAt(position: Vec3): RigidBodyState[] {
    const aabb = computeShapeAabb(this.shape, position, this.identity)!;
    const bounds = {
      min: { x: aabb.min.x - 0.05, y: aabb.min.y - 0.05, z: aabb.min.z - 0.05 },
      max: { x: aabb.max.x + 0.05, y: aabb.max.y + 0.05, z: aabb.max.z + 0.05 },
    };
    const ids = this.world.queryAabb(bounds);
    const out: RigidBodyState[] = [];
    const seen = new Set<number>();
    for (const id of ids) {
      const body = this.world.getBody(id);
      if (!body || body.type === 'dynamic') continue;
      seen.add(id);
      out.push(body);
    }
    for (const body of this.world.getBodies()) {
      if (body.shape.kind !== 'plane' || seen.has(body.id)) continue;
      out.push(body);
    }
    return out;
  }
}
