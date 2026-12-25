import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  crossVec3,
  dotVec3,
  lengthVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import { quatConjugate, quatRotateVec3 } from '../../core/quat.ts';
import type { ContactManifold, PhysicsWorldConfig, RigidBodyState } from './types.ts';

export interface TangentBasis {
  t1: Vec3;
  t2: Vec3;
}

export function tangentBasis(normal: Vec3): TangentBasis {
  const helper =
    Math.abs(normal.x) >= Math.abs(normal.y) && Math.abs(normal.x) >= Math.abs(normal.z)
      ? { x: 0, y: 1, z: 0 }
      : { x: 1, y: 0, z: 0 };
  const c1 = crossVec3(helper, normal);
  const len = lengthVec3(c1);
  const t1 = len > 1e-9 ? scaleVec3(c1, 1 / len) : { x: 1, y: 0, z: 0 };
  return { t1, t2: crossVec3(normal, t1) };
}

export function invInertiaApply(body: RigidBodyState, v: Vec3): Vec3 {
  if (body.lockRotation || body.invMass === 0) return { x: 0, y: 0, z: 0 };
  const local = quatRotateVec3(quatConjugate(body.rotation), v);
  const scaled = {
    x: local.x * body.invInertiaLocal.x,
    y: local.y * body.invInertiaLocal.y,
    z: local.z * body.invInertiaLocal.z,
  };
  return quatRotateVec3(body.rotation, scaled);
}

export function applyImpulseAt(body: RigidBodyState, impulse: Vec3, r: Vec3): void {
  if (body.invMass === 0) return;
  body.linearVelocity.x += impulse.x * body.invMass;
  body.linearVelocity.y += impulse.y * body.invMass;
  body.linearVelocity.z += impulse.z * body.invMass;
  if (!body.lockRotation) {
    const torque = crossVec3(r, impulse);
    const dw = invInertiaApply(body, torque);
    body.angularVelocity.x += dw.x;
    body.angularVelocity.y += dw.y;
    body.angularVelocity.z += dw.z;
  }
}

export function relativeVelocity(
  bodyA: RigidBodyState,
  bodyB: RigidBodyState,
  rA: Vec3,
  rB: Vec3,
): Vec3 {
  const va = addScaledVec3(
    bodyA.linearVelocity,
    crossVec3(bodyA.angularVelocity, rA),
    1,
  );
  const vb = addScaledVec3(
    bodyB.linearVelocity,
    crossVec3(bodyB.angularVelocity, rB),
    1,
  );
  return subVec3(vb, va);
}

export function effectiveInverseMass(
  bodyA: RigidBodyState,
  bodyB: RigidBodyState,
  rA: Vec3,
  rB: Vec3,
  axis: Vec3,
): number {
  let k = bodyA.invMass + bodyB.invMass;
  const tA = crossVec3(rA, axis);
  const tB = crossVec3(rB, axis);
  k += dotVec3(tA, invInertiaApply(bodyA, tA));
  k += dotVec3(tB, invInertiaApply(bodyB, tB));
  return k;
}

function clampDisk(x: number, y: number, radius: number): [number, number] {
  const lenSq = x * x + y * y;
  if (lenSq <= radius * radius || lenSq <= 1e-18) return [x, y];
  const s = radius / Math.sqrt(lenSq);
  return [x * s, y * s];
}

export function applyWarmStart(
  manifold: ContactManifold,
  bodies: readonly RigidBodyState[],
): void {
  const bodyA = bodies[manifold.bodyA]!;
  const bodyB = bodies[manifold.bodyB]!;
  const basis = tangentBasis(manifold.normal);
  for (const point of manifold.points) {
    const rA = subVec3(point.position, bodyA.position);
    const rB = subVec3(point.position, bodyB.position);
    let impulse = scaleVec3(manifold.normal, point.normalImpulse);
    impulse = addScaledVec3(impulse, basis.t1, point.tangentImpulse1);
    impulse = addScaledVec3(impulse, basis.t2, point.tangentImpulse2);
    if (
      Math.abs(point.normalImpulse) +
        Math.abs(point.tangentImpulse1) +
        Math.abs(point.tangentImpulse2) <
      1e-12
    ) {
      continue;
    }
    applyImpulseAt(bodyA, scaleVec3(impulse, -1), rA);
    applyImpulseAt(bodyB, impulse, rB);
  }
}

export function solveManifold(
  manifold: ContactManifold,
  bodies: readonly RigidBodyState[],
  dt: number,
  config: PhysicsWorldConfig,
  withBias: boolean,
): void {
  const bodyA = bodies[manifold.bodyA]!;
  const bodyB = bodies[manifold.bodyB]!;
  const n = manifold.normal;
  const basis = tangentBasis(n);
  const mu = Math.max(0, Math.sqrt(bodyA.friction * bodyB.friction));

  for (const point of manifold.points) {
    const rA = subVec3(point.position, bodyA.position);
    const rB = subVec3(point.position, bodyB.position);
    const kn = effectiveInverseMass(bodyA, bodyB, rA, rB, n);
    if (kn <= 1e-12) continue;

    const vn = dotVec3(relativeVelocity(bodyA, bodyB, rA, rB), n);
    let bias = point.restitutionBias;
    if (withBias) {
      const penetration = Math.max(0, -point.separation - config.penetrationSlop);
      const softBias = penetration > 0 ? (config.baumgarteBeta * penetration) / dt : 0;
      bias = Math.max(point.restitutionBias, softBias);
    }
    let delta = (bias - vn) / kn;
    const oldNormal = point.normalImpulse;
    const newNormal = Math.max(0, oldNormal + delta);
    delta = newNormal - oldNormal;
    point.normalImpulse = newNormal;
    if (delta !== 0) {
      const impulse = scaleVec3(n, delta);
      applyImpulseAt(bodyA, scaleVec3(impulse, -1), rA);
      applyImpulseAt(bodyB, impulse, rB);
    }

    const maxFriction = mu * point.normalImpulse;
    if (maxFriction <= 0) {
      point.tangentImpulse1 = 0;
      point.tangentImpulse2 = 0;
      continue;
    }
    const k1 = effectiveInverseMass(bodyA, bodyB, rA, rB, basis.t1);
    const k2 = effectiveInverseMass(bodyA, bodyB, rA, rB, basis.t2);
    const vRel = relativeVelocity(bodyA, bodyB, rA, rB);
    const vt1 = dotVec3(vRel, basis.t1);
    const vt2 = dotVec3(vRel, basis.t2);
    const d1 = k1 > 1e-12 ? -vt1 / k1 : 0;
    const d2 = k2 > 1e-12 ? -vt2 / k2 : 0;
    const candidate1 = point.tangentImpulse1 + d1;
    const candidate2 = point.tangentImpulse2 + d2;
    const [new1, new2] = clampDisk(candidate1, candidate2, maxFriction);
    const delta1 = new1 - point.tangentImpulse1;
    const delta2 = new2 - point.tangentImpulse2;
    point.tangentImpulse1 = new1;
    point.tangentImpulse2 = new2;
    if (delta1 !== 0 || delta2 !== 0) {
      let frictionImpulse = scaleVec3(basis.t1, delta1);
      frictionImpulse = addScaledVec3(frictionImpulse, basis.t2, delta2);
      applyImpulseAt(bodyA, scaleVec3(frictionImpulse, -1), rA);
      applyImpulseAt(bodyB, frictionImpulse, rB);
    }
  }
}
