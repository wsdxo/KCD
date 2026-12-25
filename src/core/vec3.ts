/** Right-handed 3D vector; world Y is up, ground is y=0. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Aabb {
  min: Vec3;
  max: Vec3;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copyVec3 = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
export const zeroVec3 = (): Vec3 => ({ x: 0, y: 0, z: 0 });
export const addVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const subVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scaleVec3 = (v: Vec3, s: number): Vec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s });
export const negateVec3 = (v: Vec3): Vec3 => ({ x: -v.x, y: -v.y, z: -v.z });
export const addScaledVec3 = (a: Vec3, b: Vec3, s: number): Vec3 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
  z: a.z + b.z * s,
});
export const dotVec3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const crossVec3 = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const lengthSqVec3 = (v: Vec3): number => v.x * v.x + v.y * v.y + v.z * v.z;
export const lengthVec3 = (v: Vec3): number => Math.sqrt(lengthSqVec3(v));
export const distanceSqVec3 = (a: Vec3, b: Vec3): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
};
export const distanceVec3 = (a: Vec3, b: Vec3): number => Math.sqrt(distanceSqVec3(a, b));

/** Deterministic normalization using sqrt only (never Math.hypot). */
export function normalizeVec3(v: Vec3, fallback: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  const lenSq = lengthSqVec3(v);
  if (lenSq <= 1e-24) return copyVec3(fallback);
  const inv = 1 / Math.sqrt(lenSq);
  return { x: v.x * inv, y: v.y * inv, z: v.z * inv };
}

export function clampVec3(v: Vec3, lo: number, hi: number): Vec3 {
  return {
    x: v.x < lo ? lo : v.x > hi ? hi : v.x,
    y: v.y < lo ? lo : v.y > hi ? hi : v.y,
    z: v.z < lo ? lo : v.z > hi ? hi : v.z,
  };
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function aabb(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): Aabb {
  return {
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
  };
}

export function copyAabb(b: Aabb): Aabb {
  return { min: copyVec3(b.min), max: copyVec3(b.max) };
}

export function emptyAabb(): Aabb {
  return {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
}

export function aabbFromCenterHalfExtents(center: Vec3, half: Vec3): Aabb {
  return {
    min: { x: center.x - half.x, y: center.y - half.y, z: center.z - half.z },
    max: { x: center.x + half.x, y: center.y + half.y, z: center.z + half.z },
  };
}

export function expandAabbPoint(a: Aabb, p: Vec3): Aabb {
  return {
    min: {
      x: p.x < a.min.x ? p.x : a.min.x,
      y: p.y < a.min.y ? p.y : a.min.y,
      z: p.z < a.min.z ? p.z : a.min.z,
    },
    max: {
      x: p.x > a.max.x ? p.x : a.max.x,
      y: p.y > a.max.y ? p.y : a.max.y,
      z: p.z > a.max.z ? p.z : a.max.z,
    },
  };
}

export function mergeAabb(a: Aabb, b: Aabb): Aabb {
  return {
    min: {
      x: a.min.x < b.min.x ? a.min.x : b.min.x,
      y: a.min.y < b.min.y ? a.min.y : b.min.y,
      z: a.min.z < b.min.z ? a.min.z : b.min.z,
    },
    max: {
      x: a.max.x > b.max.x ? a.max.x : b.max.x,
      y: a.max.y > b.max.y ? a.max.y : b.max.y,
      z: a.max.z > b.max.z ? a.max.z : b.max.z,
    },
  };
}

export function aabbOverlaps(a: Aabb, b: Aabb): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.y <= b.max.y &&
    a.max.y >= b.min.y &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}

export function aabbContains(outer: Aabb, inner: Aabb): boolean {
  return (
    outer.min.x <= inner.min.x &&
    outer.min.y <= inner.min.y &&
    outer.min.z <= inner.min.z &&
    outer.max.x >= inner.max.x &&
    outer.max.y >= inner.max.y &&
    outer.max.z >= inner.max.z
  );
}

export function aabbPerimeter(b: Aabb): number {
  const dx = b.max.x - b.min.x;
  const dy = b.max.y - b.min.y;
  const dz = b.max.z - b.min.z;
  return 2 * (dx + dy + dz);
}

export function aabbCenter(b: Aabb): Vec3 {
  return {
    x: (b.min.x + b.max.x) * 0.5,
    y: (b.min.y + b.max.y) * 0.5,
    z: (b.min.z + b.max.z) * 0.5,
  };
}
