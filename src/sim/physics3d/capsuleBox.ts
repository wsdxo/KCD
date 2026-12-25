import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  addVec3,
  lengthSqVec3,
  negateVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import type { Quat } from '../../core/quat.ts';
import { quatConjugate, quatRotateVec3 } from '../../core/quat.ts';
import type { ContactPoint, ShapeDesc } from './types.ts';
import { capsuleEndpoints } from './shape.ts';

export interface BoxWorld {
  position: Vec3;
  axes: [Vec3, Vec3, Vec3];
  h: [number, number, number];
}

export interface CapsuleBoxResult {
  normal: Vec3;
  points: ContactPoint[];
}

function makePoint(position: Vec3, separation: number, featureId: number): ContactPoint {
  return {
    position,
    separation,
    featureId,
    normalImpulse: 0,
    tangentImpulse1: 0,
    tangentImpulse2: 0,
    restitutionBias: 0,
    rAx: 0, rAy: 0, rAz: 0,
    rBx: 0, rBy: 0, rBz: 0,
    normalMass: 0, tangentMass1: 0, tangentMass2: 0,
    softBias: 0,
  };
}

/**
 * Capsule is A, box is B. Finds the closest point between the capsule segment
 * and the OBB in box-local space, then produces a single contact point.
 */
export function collideCapsuleBox(
  cap: Extract<ShapeDesc, { kind: 'capsule' }>,
  posA: Vec3,
  rotA: Quat,
  box: BoxWorld,
  rotB: Quat,
): CapsuleBoxResult | null {
  const [a, b] = capsuleEndpoints(cap, posA, rotA);
  const inv = quatConjugate(rotB);
  const la = quatRotateVec3(inv, subVec3(a, box.position));
  const lb = quatRotateVec3(inv, subVec3(b, box.position));
  const h = box.h;
  const closestLocal = (t: number): { p: Vec3; q: Vec3 } => {
    const p = {
      x: la.x + (lb.x - la.x) * t,
      y: la.y + (lb.y - la.y) * t,
      z: la.z + (lb.z - la.z) * t,
    };
    const q = {
      x: Math.max(-h[0], Math.min(h[0], p.x)),
      y: Math.max(-h[1], Math.min(h[1], p.y)),
      z: Math.max(-h[2], Math.min(h[2], p.z)),
    };
    return { p, q };
  };
  const distSq = (t: number): number => {
    const c = closestLocal(t);
    const dx = c.p.x - c.q.x;
    const dy = c.p.y - c.q.y;
    const dz = c.p.z - c.q.z;
    return dx * dx + dy * dy + dz * dz;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const m1 = (2 * lo + hi) / 3;
    const m2 = (lo + 2 * hi) / 3;
    if (distSq(m1) <= distSq(m2)) hi = m2;
    else lo = m1;
  }
  let bestT = (lo + hi) * 0.5;
  let bestD = distSq(bestT);
  for (const candidate of [0, 1]) {
    const d = distSq(candidate);
    if (d < bestD) {
      bestD = d;
      bestT = candidate;
    }
  }
  const { p, q } = closestLocal(bestT);
  const diff = subVec3(p, q);
  const dSq = lengthSqVec3(diff);
  if (dSq > cap.radius * cap.radius + 1e-6) return null;
  let outwardLocal: Vec3;
  let separation: number;
  let contactLocal: Vec3;
  if (dSq > 1e-12) {
    const d = Math.sqrt(dSq);
    outwardLocal = scaleVec3(diff, 1 / d);
    separation = d - cap.radius;
    contactLocal = addScaledVec3(q, outwardLocal, cap.radius + separation * 0.5);
  } else {
    const dx = h[0] - Math.abs(p.x);
    const dy = h[1] - Math.abs(p.y);
    const dz = h[2] - Math.abs(p.z);
    let axis = 0;
    let faceDist = dx;
    if (dy < faceDist) {
      axis = 1;
      faceDist = dy;
    }
    if (dz < faceDist) {
      axis = 2;
      faceDist = dz;
    }
    const coord = axis === 0 ? p.x : axis === 1 ? p.y : p.z;
    const sign = coord >= 0 ? 1 : -1;
    outwardLocal = { x: 0, y: 0, z: 0 };
    if (axis === 0) outwardLocal.x = sign;
    else if (axis === 1) outwardLocal.y = sign;
    else outwardLocal.z = sign;
    separation = faceDist - cap.radius;
    contactLocal = {
      x: axis === 0 ? sign * h[0] : p.x,
      y: axis === 1 ? sign * h[1] : p.y,
      z: axis === 2 ? sign * h[2] : p.z,
    };
    contactLocal = addScaledVec3(contactLocal, outwardLocal, separation * 0.5);
  }
  const outward = quatRotateVec3(rotB, outwardLocal);
  const contact = addVec3(box.position, quatRotateVec3(rotB, contactLocal));
  return { normal: negateVec3(outward), points: [makePoint(contact, separation, 1)] };
}
