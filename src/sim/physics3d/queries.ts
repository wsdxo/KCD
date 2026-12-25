import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  dotVec3,
  lengthSqVec3,
  lengthVec3,
  normalizeVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import { quatRotateVec3 } from '../../core/quat.ts';
import type { RayHit, RigidBodyState } from './types.ts';

/** Deterministic ray cast over pre-collected candidate body ids (sorted ascending). */
export function rayCastBodies(
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
  candidates: readonly number[],
  getBody: (id: number) => RigidBodyState | undefined,
  filter?: (body: RigidBodyState) => boolean,
): RayHit | null {
  const len = lengthVec3(direction);
  if (len <= 1e-12 || maxDistance <= 0) return null;
  const dir = scaleVec3(direction, 1 / len);
  let best: RayHit | null = null;
  let bestT = maxDistance;
  for (const id of candidates) {
    const body = getBody(id);
    if (!body || (filter && !filter(body))) continue;
    const hit = rayCastBody(body, origin, dir);
    if (!hit || hit.t > bestT + 1e-9) continue;
    if (hit.t < bestT - 1e-9 || (Math.abs(hit.t - bestT) <= 1e-9 && (!best || id < best.bodyId))) {
      bestT = hit.t;
      best = hit;
    }
  }
  return best;
}

function rayCastBody(body: RigidBodyState, origin: Vec3, dir: Vec3): RayHit | null {
  const shape = body.shape;
  if (shape.kind === 'plane') {
    const normal = planeNormal(body);
    const offset = dotVec3(normal, body.position) + shape.offset;
    const denom = dotVec3(normal, dir);
    if (denom >= -1e-9) return null;
    const t = (offset - dotVec3(normal, origin)) / denom;
    if (t < 0) return null;
    return {
      bodyId: body.id,
      t,
      point: addScaledVec3(origin, dir, t),
      normal,
      userData: body.userData,
    };
  }
  if (shape.kind === 'sphere') {
    const oc = subVec3(origin, body.position);
    const b = dotVec3(oc, dir);
    const c = lengthSqVec3(oc) - shape.radius * shape.radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    const point = addScaledVec3(origin, dir, t);
    return {
      bodyId: body.id,
      t,
      point,
      normal: normalizeVec3(subVec3(point, body.position)),
      userData: body.userData,
    };
  }
  if (shape.kind === 'box') {
    return rayCastBox(body, origin, dir);
  }
  if (shape.kind === 'capsule') {
    return rayCastCapsule(body, origin, dir, shape.radius, shape.halfHeight);
  }
  return null;
}

/** Ray vs capsule (axis along local Y): infinite cylinder body plus two sphere caps. */
function rayCastCapsule(
  body: RigidBodyState,
  origin: Vec3,
  dir: Vec3,
  radius: number,
  halfHeight: number,
): RayHit | null {
  const q = body.rotation;
  const invQ = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const o = quatRotateVec3(invQ, subVec3(origin, body.position));
  const d = quatRotateVec3(invQ, dir);
  const r2 = radius * radius;
  const a = d.x * d.x + d.z * d.z;
  const b = o.x * d.x + o.z * d.z;
  const c = o.x * o.x + o.z * o.z - r2;
  let bestT = Infinity;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  if (a > 1e-12) {
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const y = o.y + d.y * t;
      if (t >= 0 && y >= -halfHeight && y <= halfHeight) {
        bestT = t;
        const px = o.x + d.x * t;
        const pz = o.z + d.z * t;
        nx = px / radius;
        ny = 0;
        nz = pz / radius;
      }
    }
  }
  for (const capY of [-halfHeight, halfHeight]) {
    const ox = o.x;
    const oy = o.y - capY;
    const oz = o.z;
    const bb = ox * d.x + oy * d.y + oz * d.z;
    const cc = ox * ox + oy * oy + oz * oz - r2;
    const disc = bb * bb - cc;
    if (disc < 0) continue;
    const t = -bb - Math.sqrt(disc);
    if (t < 0 || t >= bestT) continue;
    if (capY === -halfHeight || capY === halfHeight) {
      const yAt = o.y + d.y * t;
      if (yAt >= -halfHeight && yAt <= halfHeight) continue;
      bestT = t;
      nx = (ox + d.x * t) / radius;
      ny = (oy + d.y * t) / radius;
      nz = (oz + d.z * t) / radius;
    }
  }
  if (!Number.isFinite(bestT)) return null;
  const point = addScaledVec3(origin, dir, bestT);
  const normal = normalizeVec3(quatRotateVec3(q, { x: nx, y: ny, z: nz }), {
    x: 0,
    y: 1,
    z: 0,
  });
  return { bodyId: body.id, t: bestT, point, normal, userData: body.userData };
}

function planeNormal(body: RigidBodyState): Vec3 {
  const shape = body.shape;
  if (shape.kind !== 'plane') return { x: 0, y: 1, z: 0 };
  return normalizeVec3(quatRotateVec3(body.rotation, shape.normal), { x: 0, y: 1, z: 0 });
}

function rayCastBox(body: RigidBodyState, origin: Vec3, dir: Vec3): RayHit | null {
  const shape = body.shape;
  if (shape.kind !== 'box') return null;
  const q = body.rotation;
  const invQ = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const oLocal = quatRotateVec3(invQ, subVec3(origin, body.position));
  const dLocal = quatRotateVec3(invQ, dir);
  const h = shape.halfExtents;
  let tMin = -Infinity;
  let tMax = Infinity;
  let axis = 0;
  const os = [oLocal.x, oLocal.y, oLocal.z];
  const ds = [dLocal.x, dLocal.y, dLocal.z];
  const hs = [h.x, h.y, h.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]!) < 1e-12) {
      if (Math.abs(os[i]!) > hs[i]!) return null;
      continue;
    }
    let t1 = (-hs[i]! - os[i]!) / ds[i]!;
    let t2 = (hs[i]! - os[i]!) / ds[i]!;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
      axis = i;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  if (tMax < 0 || tMin < 0) return null;
  const point = addScaledVec3(origin, dir, tMin);
  const pLocal = quatRotateVec3(invQ, subVec3(point, body.position));
  const ps = [pLocal.x, pLocal.y, pLocal.z];
  const sign = ps[axis]! >= 0 ? 1 : -1;
  const nLocal = { x: 0, y: 0, z: 0 };
  if (axis === 0) nLocal.x = sign;
  else if (axis === 1) nLocal.y = sign;
  else nLocal.z = sign;
  return {
    bodyId: body.id,
    t: tMin,
    point,
    normal: quatRotateVec3(q, nLocal),
    userData: body.userData,
  };
}
