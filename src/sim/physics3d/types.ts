import type { Aabb, Vec3 } from '../../core/vec3.ts';
import type { Quat } from '../../core/quat.ts';

export type BodyId = number;
export type BodyType = 'static' | 'kinematic' | 'dynamic';

export type ShapeDesc =
  | { kind: 'sphere'; radius: number }
  | { kind: 'capsule'; radius: number; halfHeight: number }
  | { kind: 'box'; halfExtents: Vec3 }
  | { kind: 'plane'; normal: Vec3; offset: number }
  | { kind: 'convexHull'; points: readonly Vec3[] };

export interface BodyDesc {
  type: BodyType;
  shape: ShapeDesc;
  position: Vec3;
  rotation?: Quat;
  linearVelocity?: Vec3;
  angularVelocity?: Vec3;
  /** Mass in kg; takes precedence over density when provided. */
  mass?: number;
  density?: number;
  friction?: number;
  restitution?: number;
  linearDamping?: number;
  angularDamping?: number;
  lockRotation?: boolean;
  canSleep?: boolean;
  ccd?: boolean;
  userData?: string;
}

export interface PhysicsWorldConfig {
  gravity: Vec3;
  substepCount: number;
  solverIterations: number;
  warmStarting: boolean;
  contactFrequencyHz: number;
  contactDampingRatio: number;
  restitutionThreshold: number;
  penetrationSlop: number;
  speculativeMargin: number;
  baumgarteBeta: number;
  maxBodies: number;
  maxManifolds: number;
  maxContacts: number;
  enableSleep: boolean;
  sleepLinearThreshold: number;
  sleepAngularThreshold: number;
  sleepTicks: number;
  maxLinearSpeed: number;
  maxAngularSpeed: number;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsWorldConfig = {
  gravity: { x: 0, y: -9.81, z: 0 },
  substepCount: 4,
  solverIterations: 4,
  warmStarting: true,
  contactFrequencyHz: 30,
  contactDampingRatio: 10,
  restitutionThreshold: 0.8,
  penetrationSlop: 0.005,
  speculativeMargin: 0,
  baumgarteBeta: 0.2,
  maxBodies: 128,
  maxManifolds: 256,
  maxContacts: 1024,
  enableSleep: true,
  sleepLinearThreshold: 0.05,
  sleepAngularThreshold: 0.05,
  sleepTicks: 30,
  maxLinearSpeed: 40,
  maxAngularSpeed: 20,
};

export interface ContactPoint {
  position: Vec3;
  /** Signed distance along manifold normal; negative means penetration. */
  separation: number;
  featureId: number;
  normalImpulse: number;
  tangentImpulse1: number;
  tangentImpulse2: number;
  /** Target separating speed computed once at contact creation (m/s). */
  restitutionBias: number;
  /** Solver scratch precomputed once per tick (world-space rA, rB and inverse masses). */
  rAx: number;
  rAy: number;
  rAz: number;
  rBx: number;
  rBy: number;
  rBz: number;
  normalMass: number;
  tangentMass1: number;
  tangentMass2: number;
  softBias: number;
}

export interface ContactManifold {
  bodyA: BodyId;
  bodyB: BodyId;
  /** Unit normal from A to B. */
  normal: Vec3;
  points: ContactPoint[];
}

export interface RayHit {
  bodyId: BodyId;
  t: number;
  point: Vec3;
  normal: Vec3;
  userData?: string;
}

export interface PhysicsStats {
  awakeBodies: number;
  sleepingBodies: number;
  broadphasePairs: number;
  manifolds: number;
  contacts: number;
  solverSubsteps: number;
}

export type PhysicsEvent =
  | { type: 'contact.begin'; a: BodyId; b: BodyId; normal: Vec3; impulse: number }
  | { type: 'contact.end'; a: BodyId; b: BodyId }
  | { type: 'sleep'; bodyId: BodyId }
  | { type: 'wake'; bodyId: BodyId };

export interface PhysicsStepResult {
  tick: number;
  hash: number;
  events: PhysicsEvent[];
  stats: PhysicsStats;
}

/** Mutable body state used by the solver and exposed read-only through queries. */
export interface RigidBodyState {
  id: BodyId;
  type: BodyType;
  shape: ShapeDesc;
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  invMass: number;
  invInertiaLocal: Vec3;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  lockRotation: boolean;
  canSleep: boolean;
  ccd: boolean;
  awake: boolean;
  sleepTicks: number;
  alive: boolean;
  aabb: Aabb | null;
  userData?: string;
}
