import type { Aabb, Vec3 } from '../../core/vec3.ts';
import {
  aabbOverlaps,
  addScaledVec3,
  copyVec3,
  dotVec3,
  lengthSqVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import { quatIdentity, quatIntegrate, quatNormalize } from '../../core/quat.ts';
import { clamp, combinePairKey, hashFloatArray } from '../../core/detMath.ts';
import { DynamicAabbTree } from './broadphase.ts';
import { collideShapes } from './narrowphase.ts';
import { computeMassProperties, computeShapeAabb } from './shape.ts';
import { applyImpulseAt, relativeVelocity } from './solver.ts';
import { applyWarmStart, prepareManifold, solveManifold } from './solverScalar.ts';
import { rayCastBodies } from './queries.ts';
import { beginContactPoolTick } from './pool.ts';
import {
  DEFAULT_PHYSICS_CONFIG,
  type BodyDesc,
  type ContactManifold,
  type ContactPoint,
  type PhysicsEvent,
  type PhysicsStats,
  type PhysicsStepResult,
  type PhysicsWorldConfig,
  type RayHit,
  type RigidBodyState,
  type ShapeDesc,
} from './types.ts';

interface ContactCache {
  normal: number;
  tangent1: number;
  tangent2: number;
}

function isDynamic(b: RigidBodyState): boolean {
  return b.type === 'dynamic';
}

/**
 * Deterministic 3D rigid body world: dynamic AABB tree broadphase, analytic
 * narrowphase, substepped sequential-impulse contacts, friction and sleeping.
 */
export class PhysicsWorld {
  readonly config: PhysicsWorldConfig;
  private readonly bodies: RigidBodyState[] = [];
  private readonly freeBodies: number[] = [];
  private readonly planeIds: number[] = [];
  private readonly broadphase: DynamicAabbTree;
  private readonly previousContacts = new Map<number, Map<number, ContactCache>>();
  private readonly activePairs = new Set<number>();
  private manifolds: ContactManifold[] = [];
  private stepIndex = 0;
  private lastStats: PhysicsStats = this.emptyStats();
  private readonly hashScratch: number[] = [];
  private readonly tickStartX: number[] = [];
  private readonly tickStartY: number[] = [];
  private readonly tickStartZ: number[] = [];
  private readonly tickDisp: Array<{ x: number; y: number; z: number }> = [];
  private readonly pairKeys: number[] = [];
  private readonly pairSeen = new Set<number>();
  private readonly manifoldPool: ContactManifold[] = [];
  private manifoldUsed = 0;

  constructor(config: Partial<PhysicsWorldConfig> = {}) {
    this.config = {
      ...DEFAULT_PHYSICS_CONFIG,
      ...config,
      gravity: config.gravity ? copyVec3(config.gravity) : copyVec3(DEFAULT_PHYSICS_CONFIG.gravity),
    };
    this.broadphase = new DynamicAabbTree(this.config.maxBodies);
  }

  get tick(): number {
    return this.stepIndex;
  }

  get stats(): PhysicsStats {
    return this.lastStats;
  }

  getManifolds(): readonly ContactManifold[] {
    return this.manifolds;
  }

  createBody(desc: BodyDesc): number {
    if (this.bodies.length >= this.config.maxBodies && this.freeBodies.length === 0) {
      throw new Error(`PhysicsWorld body capacity exceeded (${this.config.maxBodies})`);
    }
    const id = this.freeBodies.length > 0 ? this.freeBodies.pop()! : this.bodies.length;
    const rotation = quatNormalize(desc.rotation ?? quatIdentity());
    const props = computeMassProperties(desc.shape, desc.density ?? 1, desc.mass);
    const dynamic = desc.type === 'dynamic';
    const lockRotation = !!desc.lockRotation;
    const invMass = dynamic ? props.invMass : 0;
    const invInertiaLocal = dynamic && !lockRotation ? props.invInertia : { x: 0, y: 0, z: 0 };
    const aabb = computeShapeAabb(desc.shape, desc.position, rotation);
    const body: RigidBodyState = {
      id,
      type: desc.type,
      shape: desc.shape,
      position: copyVec3(desc.position),
      rotation,
      linearVelocity: copyVec3(desc.linearVelocity ?? { x: 0, y: 0, z: 0 }),
      angularVelocity: copyVec3(desc.angularVelocity ?? { x: 0, y: 0, z: 0 }),
      invMass,
      invInertiaLocal,
      friction: desc.friction ?? 0.5,
      restitution: desc.restitution ?? 0,
      linearDamping: desc.linearDamping ?? 0.05,
      angularDamping: desc.angularDamping ?? 0.2,
      lockRotation,
      canSleep: desc.canSleep ?? true,
      ccd: desc.ccd ?? false,
      awake: dynamic || desc.type === 'kinematic',
      sleepTicks: 0,
      alive: true,
      aabb,
      userData: desc.userData,
    };
    this.bodies[id] = body;
    if (desc.shape.kind === 'plane') {
      this.planeIds.push(id);
    } else if (aabb) {
      this.broadphase.createProxy(aabb, id);
    }
    return id;
  }

  destroyBody(id: number): void {
    const body = this.getBody(id);
    if (!body) return;
    if (body.shape.kind === 'plane') {
      const index = this.planeIds.indexOf(id);
      if (index >= 0) this.planeIds.splice(index, 1);
    } else {
      this.broadphase.destroyProxy(id);
    }
    body.alive = false;
    this.freeBodies.push(id);
  }

  getBody(id: number): RigidBodyState | undefined {
    const body = this.bodies[id];
    return body && body.alive ? body : undefined;
  }

  /** Read-only snapshot of alive bodies; intended for controllers/queries/debug. */
  getBodies(): readonly RigidBodyState[] {
    return this.bodies.filter((body) => body && body.alive);
  }

  wakeBody(id: number): void {
    const body = this.getBody(id);
    if (!body || body.type === 'static') return;
    body.awake = true;
    body.sleepTicks = 0;
  }

  applyImpulse(id: number, impulse: Vec3, point?: Vec3): void {
    const body = this.getBody(id);
    if (!body || body.type !== 'dynamic') return;
    this.wakeBody(id);
    const r = point ? subVec3(point, body.position) : { x: 0, y: 0, z: 0 };
    applyImpulseAt(body, impulse, r);
  }

  setLinearVelocity(id: number, velocity: Vec3): void {
    const body = this.getBody(id);
    if (!body) return;
    body.linearVelocity = copyVec3(velocity);
    if (body.type === 'dynamic') this.wakeBody(id);
  }

  setAngularVelocity(id: number, velocity: Vec3): void {
    const body = this.getBody(id);
    if (!body) return;
    body.angularVelocity = copyVec3(velocity);
    if (body.type === 'dynamic') this.wakeBody(id);
  }

  step(dt: number): PhysicsStepResult {
    const h = dt / Math.max(1, this.config.substepCount);
    const events: PhysicsEvent[] = [];
    for (const body of this.bodies) {
      if (!body || !body.alive) continue;
      this.tickStartX[body.id] = body.position.x;
      this.tickStartY[body.id] = body.position.y;
      this.tickStartZ[body.id] = body.position.z;
    }

    this.manifolds = this.collectManifolds(dt);
    for (const m of this.manifolds) prepareManifold(m, this.bodies, h, this.config);
    const currentPairs = new Set<number>();
    for (const m of this.manifolds) currentPairs.add(combinePairKey(m.bodyA, m.bodyB));
    for (const key of currentPairs) {
      if (!this.activePairs.has(key)) {
        const m = this.manifolds.find((x) => combinePairKey(x.bodyA, x.bodyB) === key)!;
        const impulse = m.points.reduce((sum, p) => sum + p.normalImpulse, 0);
        events.push({ type: 'contact.begin', a: m.bodyA, b: m.bodyB, normal: copyVec3(m.normal), impulse });
      }
    }
    for (const key of [...this.activePairs].sort((a, b) => a - b)) {
      if (!currentPairs.has(key)) {
        const a = Math.floor(key / 0x100000);
        const b = key % 0x100000;
        events.push({ type: 'contact.end', a, b });
      }
    }

    for (let s = 0; s < this.config.substepCount; s++) {
      this.integrateVelocities(h);
      if (s === 0 && this.config.warmStarting) {
        for (const m of this.manifolds) applyWarmStart(m, this.bodies);
      }
      for (let iter = 0; iter < this.config.solverIterations; iter++) {
        for (const m of this.manifolds) solveManifold(m, this.bodies, h, this.config, true);
      }
      this.integratePositions(h);
      for (let iter = 0; iter < this.config.solverIterations; iter++) {
        for (const m of this.manifolds) solveManifold(m, this.bodies, h, this.config, false);
      }
    }

    this.refreshBroadphase();
    this.updateSleep(events);
    this.saveContactCache();
    this.activePairs.clear();
    for (const key of currentPairs) this.activePairs.add(key);
    this.stepIndex += 1;
    this.lastStats = this.computeStats(currentPairs.size);
    return { tick: this.stepIndex, hash: this.stateHash(), events, stats: this.lastStats };
  }

  rayCast(
    origin: Vec3,
    direction: Vec3,
    maxDistance = Infinity,
    filter?: (body: RigidBodyState) => boolean,
  ): RayHit | null {
    const lenSq = lengthSqVec3(direction);
    if (lenSq <= 1e-24 || maxDistance <= 0) return null;
    const invLen = 1 / Math.sqrt(lenSq);
    const dir = scaleVec3(direction, invLen);
    const end = addScaledVec3(origin, dir, Math.min(maxDistance, 1e6));
    const sweep: Aabb = {
      min: {
        x: Math.min(origin.x, end.x) - 0.01,
        y: Math.min(origin.y, end.y) - 0.01,
        z: Math.min(origin.z, end.z) - 0.01,
      },
      max: {
        x: Math.max(origin.x, end.x) + 0.01,
        y: Math.max(origin.y, end.y) + 0.01,
        z: Math.max(origin.z, end.z) + 0.01,
      },
    };
    const candidateSet = new Set<number>();
    this.broadphase.query(sweep, (id) => candidateSet.add(id));
    for (const id of this.planeIds) candidateSet.add(id);
    const candidates = [...candidateSet].sort((a, b) => a - b);
    return rayCastBodies(origin, direction, maxDistance, candidates, (id) => this.getBody(id), filter);
  }

  queryAabb(bounds: Aabb): number[] {
    const out: number[] = [];
    this.broadphase.query(bounds, (id) => {
      const body = this.getBody(id);
      if (body && body.aabb && aabbOverlaps(body.aabb, bounds)) out.push(id);
    });
    return out.sort((a, b) => a - b);
  }

  manifoldPoolSize(): number {
    return this.manifoldPool.length;
  }

  shapeCastCapsule(
    start: Vec3,
    end: Vec3,
    radius: number,
    halfHeight: number,
    filter?: (body: RigidBodyState) => boolean,
  ): RayHit | null {
    return this.shapeCastShape({ kind: 'capsule', radius, halfHeight }, start, end, filter);
  }

  shapeCastSphere(
    start: Vec3,
    end: Vec3,
    radius: number,
    filter?: (body: RigidBodyState) => boolean,
  ): RayHit | null {
    return this.shapeCastShape({ kind: 'sphere', radius }, start, end, filter);
  }

  shapeCastBox(
    halfExtents: Vec3,
    start: Vec3,
    end: Vec3,
    filter?: (body: RigidBodyState) => boolean,
  ): RayHit | null {
    return this.shapeCastShape({ kind: 'box', halfExtents }, start, end, filter);
  }

  overlapShape(
    shape: ShapeDesc,
    position: Vec3,
    rotation = quatIdentity(),
    filter?: (body: RigidBodyState) => boolean,
  ): number[] {
    const aabb = computeShapeAabb(shape, position, rotation);
    const candidateSet = new Set<number>();
    if (aabb) this.broadphase.query(aabb, (id) => candidateSet.add(id));
    for (const id of this.planeIds) candidateSet.add(id);
    const out: number[] = [];
    beginContactPoolTick();
    for (const id of [...candidateSet].sort((a, b) => a - b)) {
      const body = this.getBody(id);
      if (!body || (filter && !filter(body))) continue;
      const result = collideShapes(shape, position, rotation, body.shape, body.position, body.rotation, 0);
      if (result?.points.some((p) => p.separation <= 0)) out.push(id);
    }
    return out;
  }

  private shapeCastShape(
    shape: ShapeDesc,
    start: Vec3,
    end: Vec3,
    filter?: (body: RigidBodyState) => boolean,
  ): RayHit | null {
    const a0 = computeShapeAabb(shape, start, quatIdentity())!;
    const a1 = computeShapeAabb(shape, end, quatIdentity())!;
    const sweep: Aabb = {
      min: { x: Math.min(a0.min.x, a1.min.x), y: Math.min(a0.min.y, a1.min.y), z: Math.min(a0.min.z, a1.min.z) },
      max: { x: Math.max(a0.max.x, a1.max.x), y: Math.max(a0.max.y, a1.max.y), z: Math.max(a0.max.z, a1.max.z) },
    };
    const candidateSet = new Set<number>();
    this.broadphase.query(sweep, (id) => candidateSet.add(id));
    for (const id of this.planeIds) candidateSet.add(id);
    const candidates = [...candidateSet]
      .map((id) => this.getBody(id))
      .filter((b): b is RigidBodyState => !!b && b.type !== 'dynamic' && (!filter || filter(b)))
      .sort((a, b) => a.id - b.id);
    if (candidates.length === 0) return null;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = end.z - start.z;
    const probe = (t: number): { body: RigidBodyState; normal: Vec3; point: Vec3 } | null => {
      const pos = { x: start.x + dx * t, y: start.y + dy * t, z: start.z + dz * t };
      beginContactPoolTick();
      for (const body of candidates) {
        const result = collideShapes(shape, pos, quatIdentity(), body.shape, body.position, body.rotation, 0);
        if (!result || result.points.length === 0) continue;
        let minSep = Infinity;
        let point = result.points[0]!.position;
        for (const p of result.points) {
          if (p.separation < minSep) {
            minSep = p.separation;
            point = p.position;
          }
        }
        if (minSep <= 0) {
          return {
            body,
            normal: { x: -result.normal.x, y: -result.normal.y, z: -result.normal.z },
            point: { x: point.x, y: point.y, z: point.z },
          };
        }
      }
      return null;
    };
    let hitT = -1;
    let hit: { body: RigidBodyState; normal: Vec3; point: Vec3 } | null = null;
    const steps = 16;
    let prevT = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const h = probe(t);
      if (h) {
        hitT = t;
        hit = h;
        break;
      }
      prevT = t;
    }
    if (hitT < 0 || !hit) return null;
    let lo = prevT;
    let hi = hitT;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) * 0.5;
      const h = probe(mid);
      if (h) {
        hi = mid;
        hit = h;
      } else {
        lo = mid;
      }
    }
    return {
      bodyId: hit.body.id,
      t: hi,
      point: hit.point,
      normal: hit.normal,
      userData: hit.body.userData,
    };
  }

  stateHash(): number {
    const values = this.hashScratch;
    values.length = 0;
    for (const body of this.bodies) {
      if (!body || !body.alive) continue;
      values.push(
        body.id,
        body.position.x,
        body.position.y,
        body.position.z,
        body.rotation.x,
        body.rotation.y,
        body.rotation.z,
        body.rotation.w,
        body.linearVelocity.x,
        body.linearVelocity.y,
        body.linearVelocity.z,
        body.angularVelocity.x,
        body.angularVelocity.y,
        body.angularVelocity.z,
        body.awake ? 1 : 0,
      );
    }
    return hashFloatArray(values);
  }

  private emptyStats(): PhysicsStats {
    return {
      awakeBodies: 0,
      sleepingBodies: 0,
      broadphasePairs: 0,
      manifolds: 0,
      contacts: 0,
      solverSubsteps: this.config?.substepCount ?? 0,
    };
  }

  private computeStats(pairCount: number): PhysicsStats {
    let awake = 0;
    let sleeping = 0;
    for (const body of this.bodies) {
      if (!body || !body.alive || body.type !== 'dynamic') continue;
      if (body.awake) awake += 1;
      else sleeping += 1;
    }
    let contacts = 0;
    for (const m of this.manifolds) contacts += m.points.length;
    return {
      awakeBodies: awake,
      sleepingBodies: sleeping,
      broadphasePairs: pairCount,
      manifolds: this.manifolds.length,
      contacts,
      solverSubsteps: this.config.substepCount,
    };
  }

  private collectManifolds(dt: number): ContactManifold[] {
    beginContactPoolTick();
    this.pairSeen.clear();
    this.pairKeys.length = 0;
    const addPair = (a0: number, b0: number): void => {
      const a = a0 < b0 ? a0 : b0;
      const b = a0 < b0 ? b0 : a0;
      const key = combinePairKey(a, b);
      if (!this.pairSeen.has(key)) {
        this.pairSeen.add(key);
        this.pairKeys.push(key);
      }
    };
    for (const body of this.bodies) {
      if (!body || !body.alive || body.type === 'static' || !body.aabb) continue;
      this.broadphase.query(body.aabb!, (otherId) => {
        if (otherId === body.id) return;
        const other = this.getBody(otherId);
        if (!other || !other.aabb || !aabbOverlaps(body.aabb!, other.aabb)) return;
        if (!isDynamic(body) && !isDynamic(other)) return;
        addPair(body.id, otherId);
      });
    }
    for (let pi = 0; pi < this.planeIds.length; pi++) {
      const planeId = this.planeIds[pi]!;
      const plane = this.getBody(planeId);
      if (!plane) continue;
      for (const body of this.bodies) {
        if (!body || !body.alive || !isDynamic(body)) continue;
        addPair(planeId, body.id);
      }
    }
    this.pairKeys.sort((x, y) => x - y);
    const out = this.manifolds;
    out.length = 0;
    this.manifoldUsed = 0;
    for (const key of this.pairKeys) {
      const aId = Math.floor(key / 0x100000);
      const bId = key % 0x100000;
      const bodyA = this.getBody(aId);
      const bodyB = this.getBody(bId);
      if (!bodyA || !bodyB) continue;
      if (!bodyA.awake && !bodyB.awake) continue;
      if (bodyA.type === 'dynamic' && !bodyA.awake) {
        if (lengthSqVec3(bodyB.linearVelocity) > 0.01) this.wakeBody(bodyA.id);
        else continue;
      }
      if (bodyB.type === 'dynamic' && !bodyB.awake) {
        if (lengthSqVec3(bodyA.linearVelocity) > 0.01) this.wakeBody(bodyB.id);
        else continue;
      }
      const result = collideShapes(
        bodyA.shape,
        bodyA.position,
        bodyA.rotation,
        bodyB.shape,
        bodyB.position,
        bodyB.rotation,
        this.config.speculativeMargin,
      );
      if (!result || result.points.length === 0) continue;
      const cached = this.config.warmStarting ? this.previousContacts.get(key) : undefined;
      const rest = Math.max(bodyA.restitution, bodyB.restitution);
      const points: ContactPoint[] = result.points;
      for (const cp of points) {
        const old = cached?.get(cp.featureId);
        if (old) {
          cp.normalImpulse = old.normal;
          cp.tangentImpulse1 = old.tangent1;
          cp.tangentImpulse2 = old.tangent2;
        }
        const rA = subVec3(cp.position, bodyA.position);
        const rB = subVec3(cp.position, bodyB.position);
        const vn = dotVec3(relativeVelocity(bodyA, bodyB, rA, rB), result.normal);
        if (cp.separation > 0) {
          cp.restitutionBias = -cp.separation / dt;
        } else if (vn < -this.config.restitutionThreshold && rest > 0) {
          cp.restitutionBias = -rest * vn;
        }
      }
      let manifold = this.manifoldPool[this.manifoldUsed];
      if (!manifold) {
        manifold = { bodyA: aId, bodyB: bId, normal: result.normal, points };
        this.manifoldPool.push(manifold);
      }
      this.manifoldUsed += 1;
      manifold.bodyA = aId;
      manifold.bodyB = bId;
      manifold.normal = result.normal;
      manifold.points = points;
      out.push(manifold);
    }
    return out;
  }

  private integrateVelocities(h: number): void {
    const g = this.config.gravity;
    const maxLin = this.config.maxLinearSpeed;
    const maxAng = this.config.maxAngularSpeed;
    for (const body of this.bodies) {
      if (!body || !body.alive) continue;
      if (body.type === 'dynamic') {
        if (!body.awake) continue;
        body.linearVelocity.x += g.x * h;
        body.linearVelocity.y += g.y * h;
        body.linearVelocity.z += g.z * h;
        const ld = 1 / (1 + body.linearDamping * h);
        const ad = 1 / (1 + body.angularDamping * h);
        body.linearVelocity = {
          x: clamp(body.linearVelocity.x * ld, -maxLin, maxLin),
          y: clamp(body.linearVelocity.y * ld, -maxLin, maxLin),
          z: clamp(body.linearVelocity.z * ld, -maxLin, maxLin),
        };
        body.angularVelocity = {
          x: clamp(body.angularVelocity.x * ad, -maxAng, maxAng),
          y: clamp(body.angularVelocity.y * ad, -maxAng, maxAng),
          z: clamp(body.angularVelocity.z * ad, -maxAng, maxAng),
        };
      }
    }
  }

  private integratePositions(h: number): void {
    for (const body of this.bodies) {
      if (!body || !body.alive) continue;
      if (body.type === 'static') continue;
      if (body.type === 'dynamic' && !body.awake) continue;
      body.position.x += body.linearVelocity.x * h;
      body.position.y += body.linearVelocity.y * h;
      body.position.z += body.linearVelocity.z * h;
      if (!body.lockRotation && lengthSqVec3(body.angularVelocity) > 1e-18) {
        body.rotation = quatIntegrate(body.rotation, body.angularVelocity, h);
      }
    }
  }

  private refreshBroadphase(): void {
    for (const body of this.bodies) {
      if (!body || !body.alive || body.shape.kind === 'plane') continue;
      const next = computeShapeAabb(body.shape, body.position, body.rotation)!;
      body.aabb = next;
      const sx = this.tickStartX[body.id] ?? body.position.x;
      const sy = this.tickStartY[body.id] ?? body.position.y;
      const sz = this.tickStartZ[body.id] ?? body.position.z;
      let displacement = this.tickDisp[body.id];
      if (!displacement) {
        displacement = { x: 0, y: 0, z: 0 };
        this.tickDisp[body.id] = displacement;
      }
      displacement.x = body.position.x - sx;
      displacement.y = body.position.y - sy;
      displacement.z = body.position.z - sz;
      this.broadphase.moveProxy(body.id, next, displacement);
    }
  }

  private updateSleep(events: PhysicsEvent[]): void {
    if (!this.config.enableSleep) return;
    const linSq = this.config.sleepLinearThreshold * this.config.sleepLinearThreshold;
    const angSq = this.config.sleepAngularThreshold * this.config.sleepAngularThreshold;
    const adjacency = new Map<number, number[]>();
    for (const m of this.manifolds) {
      const a = this.getBody(m.bodyA);
      const b = this.getBody(m.bodyB);
      if (!a || !b || a.type !== 'dynamic' || b.type !== 'dynamic') continue;
      if (!adjacency.has(a.id)) adjacency.set(a.id, []);
      if (!adjacency.has(b.id)) adjacency.set(b.id, []);
      adjacency.get(a.id)!.push(b.id);
      adjacency.get(b.id)!.push(a.id);
    }
    const visited = new Set<number>();
    for (const seed of this.bodies) {
      if (!seed || !seed.alive || seed.type !== 'dynamic' || !seed.awake || visited.has(seed.id)) continue;
      const component: RigidBodyState[] = [];
      const queue = [seed.id];
      visited.add(seed.id);
      while (queue.length > 0) {
        const id = queue.shift()!;
        const body = this.getBody(id);
        if (!body) continue;
        component.push(body);
        for (const next of adjacency.get(id) ?? []) {
          if (visited.has(next)) continue;
          const nb = this.getBody(next);
          if (nb && nb.alive && nb.type === 'dynamic' && nb.awake) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
      component.sort((a, b) => a.id - b.id);
      const allSleepable = component.every((b) => b.canSleep);
      const allSlow = component.every(
        (b) =>
          lengthSqVec3(b.linearVelocity) <= linSq &&
          lengthSqVec3(b.angularVelocity) <= angSq,
      );
      if (allSleepable && allSlow) {
        for (const body of component) body.sleepTicks += 1;
        if (component.every((b) => b.sleepTicks >= this.config.sleepTicks)) {
          for (const body of component) {
            body.awake = false;
            body.linearVelocity = { x: 0, y: 0, z: 0 };
            body.angularVelocity = { x: 0, y: 0, z: 0 };
            events.push({ type: 'sleep', bodyId: body.id });
          }
        }
      } else {
        for (const body of component) body.sleepTicks = 0;
      }
    }
  }

  private saveContactCache(): void {
    this.previousContacts.clear();
    for (const m of this.manifolds) {
      const key = combinePairKey(m.bodyA, m.bodyB);
      const map = new Map<number, ContactCache>();
      for (const p of m.points) {
        map.set(p.featureId, {
          normal: p.normalImpulse,
          tangent1: p.tangentImpulse1,
          tangent2: p.tangentImpulse2,
        });
      }
      this.previousContacts.set(key, map);
    }
  }

}
