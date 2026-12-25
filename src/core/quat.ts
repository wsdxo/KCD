import type { Vec3 } from './vec3.ts';

/** Unit quaternion representing a right-handed rotation. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const quatIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });
export const copyQuat = (q: Quat): Quat => ({ x: q.x, y: q.y, z: q.z, w: q.w });

export function quatNormalize(q: Quat): Quat {
  const lenSq = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
  if (lenSq <= 1e-24) return quatIdentity();
  const inv = 1 / Math.sqrt(lenSq);
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
}

export function quatConjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Rotation around +Y; yaw 0 points towards +Z. */
export function quatFromYaw(yaw: number): Quat {
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const lenSq = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
  if (lenSq <= 1e-24) return quatIdentity();
  const inv = 1 / Math.sqrt(lenSq);
  const half = angle * 0.5;
  const s = Math.sin(half) * inv;
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(half) };
}

/** Rotates v by unit quaternion q: v' = q * v * q^-1. */
export function quatRotateVec3(q: Quat, v: Vec3): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/** q <- normalize(q + 0.5 * dt * quat(omega, 0) * q). */
export function quatIntegrate(q: Quat, omega: Vec3, dt: number): Quat {
  const wx = omega.x * dt * 0.5;
  const wy = omega.y * dt * 0.5;
  const wz = omega.z * dt * 0.5;
  return quatNormalize({
    x: q.x + wx * q.w + wy * q.z - wz * q.y,
    y: q.y + wy * q.w + wz * q.x - wx * q.z,
    z: q.z + wz * q.w + wx * q.y - wy * q.x,
    w: q.w - wx * q.x - wy * q.y - wz * q.z,
  });
}

/** Converts to a row-major 3x3 rotation matrix array. */
export function quatToMat3(q: Quat): readonly number[] {
  const xx = q.x * q.x;
  const yy = q.y * q.y;
  const zz = q.z * q.z;
  const xy = q.x * q.y;
  const xz = q.x * q.z;
  const yz = q.y * q.z;
  const wx = q.w * q.x;
  const wy = q.w * q.y;
  const wz = q.w * q.z;
  return [
    1 - 2 * (yy + zz),
    2 * (xy - wz),
    2 * (xz + wy),
    2 * (xy + wz),
    1 - 2 * (xx + zz),
    2 * (yz - wx),
    2 * (xz - wy),
    2 * (yz + wx),
    1 - 2 * (xx + yy),
  ];
}

export function quatApproxEquals(a: Quat, b: Quat, eps = 1e-6): boolean {
  return (
    Math.abs(a.x - b.x) <= eps &&
    Math.abs(a.y - b.y) <= eps &&
    Math.abs(a.z - b.z) <= eps &&
    Math.abs(a.w - b.w) <= eps
  );
}
