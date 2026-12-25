import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  addVec3,
  crossVec3,
  dotVec3,
  lengthSqVec3,
  negateVec3,
  normalizeVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import type { Quat } from '../../core/quat.ts';
import { quatConjugate, quatRotateVec3 } from '../../core/quat.ts';
import type { ContactPoint, ShapeDesc } from './types.ts';
import { boxAxes, capsuleEndpoints } from './shape.ts';
import { collideCapsuleBox, type BoxWorld } from './capsuleBox.ts';
import { acquireContactPoint } from './pool.ts';
import { collideConvex } from './gjk.ts';

export interface CollisionResult {
  normal: Vec3;
  points: ContactPoint[];
}

interface PlaneWorld {
  normal: Vec3;
  offset: number;
}

function makePoint(position: Vec3, separation: number, featureId: number): ContactPoint {
  return acquireContactPoint(position, separation, featureId);
}

function flip(result: CollisionResult): CollisionResult {
  return { normal: negateVec3(result.normal), points: result.points };
}

function planeWorld(shape: Extract<ShapeDesc, { kind: 'plane' }>, pos: Vec3, rot: Quat): PlaneWorld {
  const normal = normalizeVec3(quatRotateVec3(rot, shape.normal), { x: 0, y: 1, z: 0 });
  return { normal, offset: dotVec3(normal, pos) + shape.offset };
}

function boxWorld(shape: Extract<ShapeDesc, { kind: 'box' }>, pos: Vec3, rot: Quat): BoxWorld {
  return {
    position: pos,
    axes: boxAxes(rot),
    h: [shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z],
  };
}

function sphereSphere(
  posA: Vec3,
  rA: number,
  posB: Vec3,
  rB: number,
): CollisionResult | null {
  const delta = subVec3(posB, posA);
  const distSq = lengthSqVec3(delta);
  const r = rA + rB;
  if (distSq > r * r) return null;
  const dist = Math.sqrt(distSq);
  const n = dist > 1e-9 ? scaleVec3(delta, 1 / dist) : { x: 0, y: 1, z: 0 };
  const separation = dist - r;
  return {
    normal: n,
    points: [makePoint(addScaledVec3(posA, n, rA + separation * 0.5), separation, 1)],
  };
}

/** Sphere is A, plane is B: manifold normal points from sphere towards the plane. */
function spherePlane(
  center: Vec3,
  radius: number,
  plane: PlaneWorld,
  margin: number,
): CollisionResult | null {
  const separation = dotVec3(plane.normal, center) - plane.offset - radius;
  if (separation > margin) return null;
  return {
    normal: negateVec3(plane.normal),
    points: [
      makePoint(
        addScaledVec3(center, plane.normal, -(radius + separation * 0.5)),
        separation,
        1,
      ),
    ],
  };
}

/** Capsule is A, plane is B. */
function capsulePlane(
  shape: Extract<ShapeDesc, { kind: 'capsule' }>,
  pos: Vec3,
  rot: Quat,
  plane: PlaneWorld,
  margin: number,
): CollisionResult | null {
  const [a, b] = capsuleEndpoints(shape, pos, rot);
  const da = dotVec3(plane.normal, a) - plane.offset;
  const db = dotVec3(plane.normal, b) - plane.offset;
  const end = da <= db ? a : b;
  const d = da <= db ? da : db;
  const separation = d - shape.radius;
  if (separation > margin) return null;
  return {
    normal: negateVec3(plane.normal),
    points: [
      makePoint(
        addScaledVec3(end, plane.normal, -(shape.radius + separation * 0.5)),
        separation,
        1,
      ),
    ],
  };
}

function boxCorners(box: BoxWorld): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const sx = i & 1 ? 1 : -1;
    const sy = i & 2 ? 1 : -1;
    const sz = i & 4 ? 1 : -1;
    let p = box.position;
    p = addScaledVec3(p, box.axes[0], sx * box.h[0]);
    p = addScaledVec3(p, box.axes[1], sy * box.h[1]);
    p = addScaledVec3(p, box.axes[2], sz * box.h[2]);
    out.push(p);
  }
  return out;
}

/** Box is A, plane is B. */
function boxPlane(box: BoxWorld, plane: PlaneWorld, margin: number): CollisionResult | null {
  const corners = boxCorners(box);
  const found: Array<{ position: Vec3; separation: number; featureId: number }> = [];
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i]!;
    const d = dotVec3(plane.normal, c) - plane.offset;
    if (d <= margin) {
      found.push({
        position: addScaledVec3(c, plane.normal, -d * 0.5),
        separation: d,
        featureId: i + 1,
      });
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.separation - b.separation || a.featureId - b.featureId);
  return {
    normal: negateVec3(plane.normal),
    points: found
      .slice(0, 4)
      .map((p) => makePoint(p.position, p.separation, p.featureId)),
  };
}

function hullPlane(
  hull: Extract<ShapeDesc, { kind: 'convexHull' }>,
  pos: Vec3,
  rot: Quat,
  plane: PlaneWorld,
  margin: number,
): CollisionResult | null {
  const found: Array<{ position: Vec3; separation: number; featureId: number }> = [];
  for (let i = 0; i < hull.points.length; i++) {
    const p = addVec3(pos, quatRotateVec3(rot, hull.points[i]!));
    const d = dotVec3(plane.normal, p) - plane.offset;
    if (d <= margin) {
      found.push({
        position: addScaledVec3(p, plane.normal, -d * 0.5),
        separation: d,
        featureId: i + 1,
      });
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.separation - b.separation || a.featureId - b.featureId);
  return {
    normal: negateVec3(plane.normal),
    points: found.slice(0, 4).map((p) => makePoint(p.position, p.separation, p.featureId)),
  };
}

/** Sphere is A, box is B. */
function sphereBox(
  center: Vec3,
  radius: number,
  box: BoxWorld,
  rotB: Quat,
): CollisionResult | null {
  const local = quatRotateVec3(quatConjugate(rotB), subVec3(center, box.position));
  const q = {
    x: Math.max(-box.h[0], Math.min(box.h[0], local.x)),
    y: Math.max(-box.h[1], Math.min(box.h[1], local.y)),
    z: Math.max(-box.h[2], Math.min(box.h[2], local.z)),
  };
  const diff = subVec3(local, q);
  const dSq = lengthSqVec3(diff);
  if (dSq > radius * radius) return null;
  let outwardLocal: Vec3;
  let separation: number;
  let contactLocal: Vec3;
  if (dSq > 1e-12) {
    const d = Math.sqrt(dSq);
    outwardLocal = scaleVec3(diff, 1 / d);
    separation = d - radius;
    contactLocal = addScaledVec3(q, outwardLocal, separation * 0.5);
  } else {
    const dx = box.h[0] - Math.abs(local.x);
    const dy = box.h[1] - Math.abs(local.y);
    const dz = box.h[2] - Math.abs(local.z);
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
    const sign = local.x === 0 && axis === 0 ? 1 : local[axis === 0 ? 'x' : axis === 1 ? 'y' : 'z'] >= 0 ? 1 : -1;
    outwardLocal = { x: 0, y: 0, z: 0 };
    if (axis === 0) outwardLocal.x = sign;
    else if (axis === 1) outwardLocal.y = sign;
    else outwardLocal.z = sign;
    separation = faceDist - radius;
    contactLocal = {
      x: axis === 0 ? sign * box.h[0] : local.x,
      y: axis === 1 ? sign * box.h[1] : local.y,
      z: axis === 2 ? sign * box.h[2] : local.z,
    };
    contactLocal = addScaledVec3(contactLocal, outwardLocal, separation * 0.5);
  }
  const outward = quatRotateVec3(rotB, outwardLocal);
  const contact = addVec3(box.position, quatRotateVec3(rotB, contactLocal));
  return {
    normal: negateVec3(outward),
    points: [makePoint(contact, separation, 1)],
  };
}

/** Sphere is A, capsule is B. */
function sphereCapsule(
  center: Vec3,
  radius: number,
  cap: Extract<ShapeDesc, { kind: 'capsule' }>,
  posB: Vec3,
  rotB: Quat,
): CollisionResult | null {
  const [a, b] = capsuleEndpoints(cap, posB, rotB);
  const ab = subVec3(b, a);
  const abLenSq = lengthSqVec3(ab);
  const t = abLenSq > 1e-12 ? Math.max(0, Math.min(1, dotVec3(subVec3(center, a), ab) / abLenSq)) : 0;
  const q = addScaledVec3(a, ab, t);
  const delta = subVec3(center, q);
  const distSq = lengthSqVec3(delta);
  const r = radius + cap.radius;
  if (distSq > r * r) return null;
  const dist = Math.sqrt(distSq);
  const outward = dist > 1e-9 ? scaleVec3(delta, 1 / dist) : { x: 0, y: 1, z: 0 };
  const separation = dist - r;
  const contact = addScaledVec3(q, outward, cap.radius + separation * 0.5);
  return { normal: negateVec3(outward), points: [makePoint(contact, separation, 1)] };
}

function closestSegmentPoints(a0: Vec3, a1: Vec3, b0: Vec3, b1: Vec3): [Vec3, Vec3] {
  const d1 = subVec3(a1, a0);
  const d2 = subVec3(b1, b0);
  const r = subVec3(a0, b0);
  const a = dotVec3(d1, d1);
  const e = dotVec3(d2, d2);
  const f = dotVec3(d2, r);
  let s: number;
  let t: number;
  if (a <= 1e-12 && e <= 1e-12) {
    s = 0;
    t = 0;
  } else if (a <= 1e-12) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = dotVec3(d1, r);
    if (e <= 1e-12) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = dotVec3(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  return [addScaledVec3(a0, d1, s), addScaledVec3(b0, d2, t)];
}

function capsuleCapsule(
  capA: Extract<ShapeDesc, { kind: 'capsule' }>,
  posA: Vec3,
  rotA: Quat,
  capB: Extract<ShapeDesc, { kind: 'capsule' }>,
  posB: Vec3,
  rotB: Quat,
): CollisionResult | null {
  const [a0, a1] = capsuleEndpoints(capA, posA, rotA);
  const [b0, b1] = capsuleEndpoints(capB, posB, rotB);
  const [p, q] = closestSegmentPoints(a0, a1, b0, b1);
  const delta = subVec3(q, p);
  const distSq = lengthSqVec3(delta);
  const r = capA.radius + capB.radius;
  if (distSq > r * r) return null;
  const dist = Math.sqrt(distSq);
  const n = dist > 1e-9 ? scaleVec3(delta, 1 / dist) : { x: 0, y: 1, z: 0 };
  const separation = dist - r;
  const contact = addScaledVec3(p, n, capA.radius + separation * 0.5);
  return { normal: n, points: [makePoint(contact, separation, 1)] };
}

/** Capsule is A, box is B. Convex distance from a segment to an OBB via deterministic search. */
function orientTowardDelta(axis: Vec3, delta: Vec3): Vec3 {
  return dotVec3(delta, axis) < 0 ? negateVec3(axis) : axis;
}

function supportPoint(box: BoxWorld, dir: Vec3): Vec3 {
  let p = box.position;
  for (let i = 0; i < 3; i++) {
    const s = dotVec3(box.axes[i], dir) >= 0 ? 1 : -1;
    p = addScaledVec3(p, box.axes[i], s * box.h[i]);
  }
  return p;
}

interface ClipPoint {
  x: number;
  y: number;
  z: number;
}

function clipAxis(points: ClipPoint[], coord: 'x' | 'y', bound: number, keepLess: boolean): ClipPoint[] {
  if (points.length === 0) return points;
  const out: ClipPoint[] = [];
  const inside = (p: ClipPoint) => (keepLess ? p[coord] <= bound : p[coord] >= bound);
  for (let i = 0; i < points.length; i++) {
    const cur = points[i]!;
    const prev = points[(i + points.length - 1) % points.length]!;
    const curIn = inside(cur);
    const prevIn = inside(prev);
    if (curIn !== prevIn) {
      const denom = cur[coord] - prev[coord];
      const t = denom !== 0 ? (bound - prev[coord]) / denom : 0;
      out.push({
        x: prev.x + (cur.x - prev.x) * t,
        y: prev.y + (cur.y - prev.y) * t,
        z: prev.z + (cur.z - prev.z) * t,
      });
    }
    if (curIn) out.push(cur);
  }
  return out;
}

function boxBox(A: BoxWorld, B: BoxWorld): CollisionResult | null {
  const delta = subVec3(B.position, A.position);
  const best: {
    overlap: number;
    axis: Vec3;
    type: 'faceA' | 'faceB' | 'edge';
    ia: number;
    ib: number;
  } = { overlap: Infinity, axis: { x: 0, y: 1, z: 0 }, type: 'faceA', ia: 0, ib: 0 };

  const testAxis = (
    rawAxis: Vec3,
    type: 'faceA' | 'faceB' | 'edge',
    ia: number,
    ib: number,
  ): boolean => {
    const lenSq = lengthSqVec3(rawAxis);
    if (lenSq < 1e-10) return true;
    let axis = scaleVec3(rawAxis, 1 / Math.sqrt(lenSq));
    if (dotVec3(delta, axis) < 0) axis = negateVec3(axis);
    let ra = 0;
    let rb = 0;
    for (let i = 0; i < 3; i++) {
      ra += A.h[i] * Math.abs(dotVec3(A.axes[i], axis));
      rb += B.h[i] * Math.abs(dotVec3(B.axes[i], axis));
    }
    const overlap = ra + rb - Math.abs(dotVec3(delta, axis));
    if (overlap < -1e-6) return false;
    const threshold =
      type === 'edge' && best.type !== 'edge' ? best.overlap - 0.002 : best.overlap;
    if (overlap < threshold) {
      best.overlap = Math.max(0, overlap);
      best.axis = axis;
      best.type = type;
      best.ia = ia;
      best.ib = ib;
    }
    return true;
  };

  for (let i = 0; i < 3; i++) {
    if (!testAxis(A.axes[i], 'faceA', i, 0)) return null;
  }
  for (let j = 0; j < 3; j++) {
    if (!testAxis(B.axes[j], 'faceB', 0, j)) return null;
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (!testAxis(crossVec3(A.axes[i], B.axes[j]), 'edge', i, j)) return null;
    }
  }

  if (best.type === 'edge') {
    const pA = supportPoint(A, best.axis);
    const pB = supportPoint(B, negateVec3(best.axis));
    const separation = dotVec3(subVec3(pB, pA), best.axis);
    const contact = scaleVec3(addVec3(pA, pB), 0.5);
    return { normal: best.axis, points: [makePoint(contact, separation, 100 + best.ia * 3 + best.ib)] };
  }

  const ref = best.type === 'faceA' ? A : B;
  const inc = best.type === 'faceA' ? B : A;
  const refIndex = best.type === 'faceA' ? best.ia : best.ib;
  const refRaw = ref.axes[refIndex]!;
  const refNormal = best.type === 'faceA'
    ? orientTowardDelta(refRaw, delta)
    : dotVec3(refRaw, delta) > 0
      ? negateVec3(refRaw)
      : refRaw;
  const refCenter = addScaledVec3(ref.position, refNormal, ref.h[refIndex]!);
  const uRef = ref.axes[(refIndex + 1) % 3]!;
  const vRef = ref.axes[(refIndex + 2) % 3]!;
  const huRef = ref.h[(refIndex + 1) % 3]!;
  const hvRef = ref.h[(refIndex + 2) % 3]!;

  let incIndex = 0;
  let incBestDot = -Infinity;
  for (let k = 0; k < 3; k++) {
    const d = Math.abs(dotVec3(inc.axes[k]!, refNormal));
    if (d > incBestDot) {
      incBestDot = d;
      incIndex = k;
    }
  }
  const incAxis = inc.axes[incIndex]!;
  const incSign = dotVec3(incAxis, refNormal) > 0 ? -1 : 1;
  const incNormal = scaleVec3(incAxis, incSign);
  const incCenter = addScaledVec3(inc.position, incNormal, inc.h[incIndex]!);
  const uInc = inc.axes[(incIndex + 1) % 3]!;
  const vInc = inc.axes[(incIndex + 2) % 3]!;
  const huInc = inc.h[(incIndex + 1) % 3]!;
  const hvInc = inc.h[(incIndex + 2) % 3]!;
  const incCorners: Vec3[] = [];
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      let p = incCenter;
      p = addScaledVec3(p, uInc, su * huInc);
      p = addScaledVec3(p, vInc, sv * hvInc);
      incCorners.push(p);
    }
  }
  let poly: ClipPoint[] = incCorners.map((p) => ({
    x: dotVec3(subVec3(p, refCenter), uRef),
    y: dotVec3(subVec3(p, refCenter), vRef),
    z: dotVec3(subVec3(p, refCenter), refNormal),
  }));
  poly = clipAxis(poly, 'x', huRef, true);
  poly = clipAxis(poly, 'x', -huRef, false);
  poly = clipAxis(poly, 'y', hvRef, true);
  poly = clipAxis(poly, 'y', -hvRef, false);

  const normal = best.type === 'faceA' ? refNormal : negateVec3(refNormal);
  const points: ContactPoint[] = [];
  for (let i = 0; i < poly.length && points.length < 4; i++) {
    const cp = poly[i]!;
    let p = addScaledVec3(refCenter, uRef, cp.x);
    p = addScaledVec3(p, vRef, cp.y);
    p = addScaledVec3(p, refNormal, cp.z);
    const separation = cp.z;
    if (separation > 0) continue;
    const contact = addScaledVec3(p, refNormal, -separation * 0.5);
    const duplicate = points.some(
      (existing) =>
        Math.abs(existing.position.x - contact.x) < 1e-5 &&
        Math.abs(existing.position.y - contact.y) < 1e-5 &&
        Math.abs(existing.position.z - contact.z) < 1e-5,
    );
    if (!duplicate) {
      const base = best.type === 'faceA' ? 0 : 10;
      const featureId = base + (cp.x >= 0 ? 1 : 0) + (cp.y >= 0 ? 2 : 0) + 1;
      points.push(makePoint(contact, separation, featureId));
    }
  }
  points.sort((a, b) => a.featureId - b.featureId);
  if (points.length === 0) {
    return {
      normal,
      points: [makePoint(scaleVec3(addVec3(A.position, B.position), 0.5), -best.overlap, 999)],
    };
  }
  return { normal, points };
}

export function collideShapes(
  shapeA: ShapeDesc,
  posA: Vec3,
  rotA: Quat,
  shapeB: ShapeDesc,
  posB: Vec3,
  rotB: Quat,
  speculativeMargin = 0.2,
): CollisionResult | null {
  if (shapeA.kind === 'convexHull' || shapeB.kind === 'convexHull') {
    if (shapeA.kind === 'convexHull' && shapeB.kind === 'plane') {
      return hullPlane(shapeA, posA, rotA, planeWorld(shapeB, posB, rotB), speculativeMargin);
    }
    if (shapeA.kind === 'plane' && shapeB.kind === 'convexHull') {
      const r = hullPlane(shapeB, posB, rotB, planeWorld(shapeA, posA, rotA), speculativeMargin);
      return r ? flip(r) : null;
    }
    if (shapeA.kind !== 'plane' && shapeB.kind !== 'plane') {
      const res = collideConvex(
        { shape: shapeA, position: posA, rotation: rotA },
        { shape: shapeB, position: posB, rotation: rotB },
      );
      if (!res) return null;
      return { normal: res.normal, points: [makePoint(res.point, -res.depth, 1)] };
    }
    return null;
  }
  if (shapeA.kind === 'sphere' && shapeB.kind === 'sphere') {
    return sphereSphere(posA, shapeA.radius, posB, shapeB.radius);
  }
  if (shapeA.kind === 'sphere' && shapeB.kind === 'plane') {
    return spherePlane(posA, shapeA.radius, planeWorld(shapeB, posB, rotB), speculativeMargin);
  }
  if (shapeA.kind === 'plane' && shapeB.kind === 'sphere') {
    const r = spherePlane(
      posB,
      shapeB.radius,
      planeWorld(shapeA, posA, rotA),
      speculativeMargin,
    );
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'capsule' && shapeB.kind === 'plane') {
    return capsulePlane(
      shapeA,
      posA,
      rotA,
      planeWorld(shapeB, posB, rotB),
      speculativeMargin,
    );
  }
  if (shapeA.kind === 'plane' && shapeB.kind === 'capsule') {
    const r = capsulePlane(
      shapeB,
      posB,
      rotB,
      planeWorld(shapeA, posA, rotA),
      speculativeMargin,
    );
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'box' && shapeB.kind === 'plane') {
    return boxPlane(
      boxWorld(shapeA, posA, rotA),
      planeWorld(shapeB, posB, rotB),
      speculativeMargin,
    );
  }
  if (shapeA.kind === 'plane' && shapeB.kind === 'box') {
    const r = boxPlane(
      boxWorld(shapeB, posB, rotB),
      planeWorld(shapeA, posA, rotA),
      speculativeMargin,
    );
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'sphere' && shapeB.kind === 'capsule') {
    return sphereCapsule(posA, shapeA.radius, shapeB, posB, rotB);
  }
  if (shapeA.kind === 'capsule' && shapeB.kind === 'sphere') {
    const r = sphereCapsule(posB, shapeB.radius, shapeA, posA, rotA);
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'sphere' && shapeB.kind === 'box') {
    return sphereBox(posA, shapeA.radius, boxWorld(shapeB, posB, rotB), rotB);
  }
  if (shapeA.kind === 'box' && shapeB.kind === 'sphere') {
    const r = sphereBox(posB, shapeB.radius, boxWorld(shapeA, posA, rotA), rotA);
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'capsule' && shapeB.kind === 'capsule') {
    return capsuleCapsule(shapeA, posA, rotA, shapeB, posB, rotB);
  }
  if (shapeA.kind === 'capsule' && shapeB.kind === 'box') {
    return collideCapsuleBox(shapeA, posA, rotA, boxWorld(shapeB, posB, rotB), rotB);
  }
  if (shapeA.kind === 'box' && shapeB.kind === 'capsule') {
    const r = collideCapsuleBox(shapeB, posB, rotB, boxWorld(shapeA, posA, rotA), rotA);
    return r ? flip(r) : null;
  }
  if (shapeA.kind === 'box' && shapeB.kind === 'box') {
    return boxBox(boxWorld(shapeA, posA, rotA), boxWorld(shapeB, posB, rotB));
  }
  return null;
}
