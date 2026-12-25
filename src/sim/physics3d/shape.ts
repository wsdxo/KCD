import type { Aabb, Vec3 } from '../../core/vec3.ts';
import { aabbFromCenterHalfExtents, copyVec3, subVec3, addVec3, scaleVec3 } from '../../core/vec3.ts';
import type { Quat } from '../../core/quat.ts';
import { quatRotateVec3 } from '../../core/quat.ts';
import type { ShapeDesc } from './types.ts';

export interface MassProperties {
  mass: number;
  invMass: number;
  /** Local principal inertia diagonal. */
  inertia: Vec3;
  invInertia: Vec3;
}

export function capsuleEndpoints(
  shape: Extract<ShapeDesc, { kind: 'capsule' }>,
  position: Vec3,
  rotation: Quat,
): [Vec3, Vec3] {
  const axis = quatRotateVec3(rotation, { x: 0, y: 1, z: 0 });
  const offset = scaleVec3(axis, shape.halfHeight);
  return [subVec3(position, offset), addVec3(position, offset)];
}

export function boxAxes(rotation: Quat): [Vec3, Vec3, Vec3] {
  return [
    quatRotateVec3(rotation, { x: 1, y: 0, z: 0 }),
    quatRotateVec3(rotation, { x: 0, y: 1, z: 0 }),
    quatRotateVec3(rotation, { x: 0, y: 0, z: 1 }),
  ];
}

export function computeShapeAabb(shape: ShapeDesc, position: Vec3, rotation: Quat): Aabb | null {
  if (shape.kind === 'plane') return null;
  if (shape.kind === 'convexHull') {
    if (shape.points.length === 0) {
      return { min: { ...position }, max: { ...position } };
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const local of shape.points) {
      const p = addVec3(position, quatRotateVec3(rotation, local));
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      minZ = Math.min(minZ, p.z);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
      maxZ = Math.max(maxZ, p.z);
    }
    return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
  }
  if (shape.kind === 'sphere') {
    return aabbFromCenterHalfExtents(position, { x: shape.radius, y: shape.radius, z: shape.radius });
  }
  if (shape.kind === 'capsule') {
    const [a, b] = capsuleEndpoints(shape, position, rotation);
    return {
      min: {
        x: Math.min(a.x, b.x) - shape.radius,
        y: Math.min(a.y, b.y) - shape.radius,
        z: Math.min(a.z, b.z) - shape.radius,
      },
      max: {
        x: Math.max(a.x, b.x) + shape.radius,
        y: Math.max(a.y, b.y) + shape.radius,
        z: Math.max(a.z, b.z) + shape.radius,
      },
    };
  }
  const axes = boxAxes(rotation);
  const h = shape.halfExtents;
  const ex =
    Math.abs(axes[0].x) * h.x + Math.abs(axes[1].x) * h.y + Math.abs(axes[2].x) * h.z;
  const ey =
    Math.abs(axes[0].y) * h.x + Math.abs(axes[1].y) * h.y + Math.abs(axes[2].y) * h.z;
  const ez =
    Math.abs(axes[0].z) * h.x + Math.abs(axes[1].z) * h.y + Math.abs(axes[2].z) * h.z;
  return {
    min: { x: position.x - ex, y: position.y - ey, z: position.z - ez },
    max: { x: position.x + ex, y: position.y + ey, z: position.z + ez },
  };
}

/** Computes mass and principal local inertia; static/kinematic callers zero invMass/invInertia. */
export function computeMassProperties(
  shape: ShapeDesc,
  density = 1,
  massOverride?: number,
): MassProperties {
  if (shape.kind === 'plane') {
    return { mass: 0, invMass: 0, inertia: copyVec3({ x: 0, y: 0, z: 0 }), invInertia: { x: 0, y: 0, z: 0 } };
  }
  if (shape.kind === 'convexHull') {
    let hx = 0, hy = 0, hz = 0;
    for (const local of shape.points) {
      hx = Math.max(hx, Math.abs(local.x));
      hy = Math.max(hy, Math.abs(local.y));
      hz = Math.max(hz, Math.abs(local.z));
    }
    const pseudo: ShapeDesc = { kind: 'box', halfExtents: { x: Math.max(0.05, hx), y: Math.max(0.05, hy), z: Math.max(0.05, hz) } };
    return computeMassProperties(pseudo, density, massOverride);
  }
  let volume: number;
  let inertiaFactor: (m: number) => Vec3;
  if (shape.kind === 'sphere') {
    const r = Math.max(1e-4, shape.radius);
    volume = (4 / 3) * Math.PI * r * r * r;
    inertiaFactor = (m) => {
      const i = 0.4 * m * r * r;
      return { x: i, y: i, z: i };
    };
  } else if (shape.kind === 'box') {
    const hx = Math.max(1e-4, shape.halfExtents.x);
    const hy = Math.max(1e-4, shape.halfExtents.y);
    const hz = Math.max(1e-4, shape.halfExtents.z);
    volume = 8 * hx * hy * hz;
    inertiaFactor = (m) => ({
      x: (m / 3) * (hy * hy + hz * hz),
      y: (m / 3) * (hx * hx + hz * hz),
      z: (m / 3) * (hx * hx + hy * hy),
    });
  } else {
    const r = Math.max(1e-4, shape.radius);
    const h = Math.max(0, shape.halfHeight);
    volume = Math.PI * r * r * (2 * h) + (4 / 3) * Math.PI * r * r * r;
    const totalHeight = 2 * h + 2 * r;
    inertiaFactor = (m) => {
      const iy = 0.5 * m * r * r;
      const ixz = (m * (3 * r * r + totalHeight * totalHeight)) / 12;
      return { x: ixz, y: iy, z: ixz };
    };
  }
  const mass = Math.max(1e-4, massOverride ?? density * volume);
  const inertia = inertiaFactor(mass);
  return {
    mass,
    invMass: 1 / mass,
    inertia,
    invInertia: {
      x: inertia.x > 0 ? 1 / inertia.x : 0,
      y: inertia.y > 0 ? 1 / inertia.y : 0,
      z: inertia.z > 0 ? 1 / inertia.z : 0,
    },
  };
}
