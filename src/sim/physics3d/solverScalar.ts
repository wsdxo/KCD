import type { ContactManifold, ContactPoint, PhysicsWorldConfig, RigidBodyState } from './types.ts';

let rx = 0;
let ry = 0;
let rz = 0;

/** Quaternion rotate into module scratch (single-threaded hot path, no object allocation). */
function rotate(qx: number, qy: number, qz: number, qw: number, vx: number, vy: number, vz: number): void {
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  rx = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  ry = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  rz = iz * qw + iw * -qz + ix * -qy - iy * -qx;
}

function angularTerm(
  body: RigidBodyState,
  rxx: number,
  ryy: number,
  rzz: number,
  ax: number,
  ay: number,
  az: number,
): number {
  if (body.lockRotation || body.invMass === 0) return 0;
  const tx = ryy * az - rzz * ay;
  const ty = rzz * ax - rxx * az;
  const tz = rxx * ay - ryy * ax;
  const q = body.rotation;
  rotate(-q.x, -q.y, -q.z, q.w, tx, ty, tz);
  const lx = rx * body.invInertiaLocal.x;
  const ly = ry * body.invInertiaLocal.y;
  const lz = rz * body.invInertiaLocal.z;
  rotate(q.x, q.y, q.z, q.w, lx, ly, lz);
  return rx * tx + ry * ty + rz * tz;
}

function applyImpulseScalar(
  body: RigidBodyState,
  px: number,
  py: number,
  pz: number,
  rxx: number,
  ryy: number,
  rzz: number,
): void {
  if (body.invMass === 0) return;
  body.linearVelocity.x += px * body.invMass;
  body.linearVelocity.y += py * body.invMass;
  body.linearVelocity.z += pz * body.invMass;
  if (body.lockRotation) return;
  const tx = ryy * pz - rzz * py;
  const ty = rzz * px - rxx * pz;
  const tz = rxx * py - ryy * px;
  const q = body.rotation;
  rotate(-q.x, -q.y, -q.z, q.w, tx, ty, tz);
  const lx = rx * body.invInertiaLocal.x;
  const ly = ry * body.invInertiaLocal.y;
  const lz = rz * body.invInertiaLocal.z;
  rotate(q.x, q.y, q.z, q.w, lx, ly, lz);
  body.angularVelocity.x += rx;
  body.angularVelocity.y += ry;
  body.angularVelocity.z += rz;
}

let b1x = 0;
let b1y = 0;
let b1z = 0;
let b2x = 0;
let b2y = 0;
let b2z = 0;

function computeBasis(nx: number, ny: number, nz: number): void {
  let hx = 1;
  let hy = 0;
  let hz = 0;
  if (Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz)) {
    hx = 0;
    hy = 1;
    hz = 0;
  }
  let c1x = hy * nz - hz * ny;
  let c1y = hz * nx - hx * nz;
  let c1z = hx * ny - hy * nx;
  const len = Math.sqrt(c1x * c1x + c1y * c1y + c1z * c1z);
  if (len > 1e-9) {
    const inv = 1 / len;
    c1x *= inv;
    c1y *= inv;
    c1z *= inv;
  } else {
    c1x = 1;
    c1y = 0;
    c1z = 0;
  }
  b1x = c1x;
  b1y = c1y;
  b1z = c1z;
  b2x = ny * c1z - nz * c1y;
  b2y = nz * c1x - nx * c1z;
  b2z = nx * c1y - ny * c1x;
}

let clampX = 0;
let clampY = 0;
function clampDisk(x: number, y: number, radius: number): void {
  const lenSq = x * x + y * y;
  if (lenSq <= radius * radius || lenSq <= 1e-18) {
    clampX = x;
    clampY = y;
    return;
  }
  const s = radius / Math.sqrt(lenSq);
  clampX = x * s;
  clampY = y * s;
}

/** Precomputes rA/rB, effective inverse masses and soft bias once per tick. */
export function prepareManifold(
  manifold: ContactManifold,
  bodies: readonly RigidBodyState[],
  substepDt: number,
  config: PhysicsWorldConfig,
): void {
  const A = bodies[manifold.bodyA]!;
  const B = bodies[manifold.bodyB]!;
  const nx = manifold.normal.x;
  const ny = manifold.normal.y;
  const nz = manifold.normal.z;
  computeBasis(nx, ny, nz);
  const t1x = b1x, t1y = b1y, t1z = b1z;
  const t2x = b2x, t2y = b2y, t2z = b2z;
  for (const p of manifold.points) {
    p.rAx = p.position.x - A.position.x;
    p.rAy = p.position.y - A.position.y;
    p.rAz = p.position.z - A.position.z;
    p.rBx = p.position.x - B.position.x;
    p.rBy = p.position.y - B.position.y;
    p.rBz = p.position.z - B.position.z;
    const kn =
      A.invMass + B.invMass +
      angularTerm(A, p.rAx, p.rAy, p.rAz, nx, ny, nz) +
      angularTerm(B, p.rBx, p.rBy, p.rBz, nx, ny, nz);
    const k1 =
      A.invMass + B.invMass +
      angularTerm(A, p.rAx, p.rAy, p.rAz, t1x, t1y, t1z) +
      angularTerm(B, p.rBx, p.rBy, p.rBz, t1x, t1y, t1z);
    const k2 =
      A.invMass + B.invMass +
      angularTerm(A, p.rAx, p.rAy, p.rAz, t2x, t2y, t2z) +
      angularTerm(B, p.rBx, p.rBy, p.rBz, t2x, t2y, t2z);
    p.normalMass = kn > 1e-12 ? 1 / kn : 0;
    p.tangentMass1 = k1 > 1e-12 ? 1 / k1 : 0;
    p.tangentMass2 = k2 > 1e-12 ? 1 / k2 : 0;
    const penetration = Math.max(0, -p.separation - config.penetrationSlop);
    const soft = penetration > 0 ? (config.baumgarteBeta * penetration) / substepDt : 0;
    p.softBias = Math.max(p.restitutionBias, soft);
  }
}

export function applyWarmStart(
  manifold: ContactManifold,
  bodies: readonly RigidBodyState[],
): void {
  const A = bodies[manifold.bodyA]!;
  const B = bodies[manifold.bodyB]!;
  const nx = manifold.normal.x;
  const ny = manifold.normal.y;
  const nz = manifold.normal.z;
  computeBasis(nx, ny, nz);
  for (const p of manifold.points) {
    if (
      Math.abs(p.normalImpulse) + Math.abs(p.tangentImpulse1) + Math.abs(p.tangentImpulse2) <
      1e-12
    ) {
      continue;
    }
    const px = nx * p.normalImpulse + b1x * p.tangentImpulse1 + b2x * p.tangentImpulse2;
    const py = ny * p.normalImpulse + b1y * p.tangentImpulse1 + b2y * p.tangentImpulse2;
    const pz = nz * p.normalImpulse + b1z * p.tangentImpulse1 + b2z * p.tangentImpulse2;
    applyImpulseScalar(A, -px, -py, -pz, p.rAx, p.rAy, p.rAz);
    applyImpulseScalar(B, px, py, pz, p.rBx, p.rBy, p.rBz);
  }
}

let relX = 0;
let relY = 0;
let relZ = 0;
function relativeVelocityScalar(
  A: RigidBodyState,
  B: RigidBodyState,
  p: ContactPoint,
): void {
  const vax = A.linearVelocity.x + A.angularVelocity.y * p.rAz - A.angularVelocity.z * p.rAy;
  const vay = A.linearVelocity.y + A.angularVelocity.z * p.rAx - A.angularVelocity.x * p.rAz;
  const vaz = A.linearVelocity.z + A.angularVelocity.x * p.rAy - A.angularVelocity.y * p.rAx;
  const vbx = B.linearVelocity.x + B.angularVelocity.y * p.rBz - B.angularVelocity.z * p.rBy;
  const vby = B.linearVelocity.y + B.angularVelocity.z * p.rBx - B.angularVelocity.x * p.rBz;
  const vbz = B.linearVelocity.z + B.angularVelocity.x * p.rBy - B.angularVelocity.y * p.rBx;
  relX = vbx - vax;
  relY = vby - vay;
  relZ = vbz - vaz;
}

export function solveManifold(
  manifold: ContactManifold,
  bodies: readonly RigidBodyState[],
  _dt: number,
  _config: PhysicsWorldConfig,
  withBias: boolean,
): void {
  void _dt;
  void _config;
  const A = bodies[manifold.bodyA]!;
  const B = bodies[manifold.bodyB]!;
  const nx = manifold.normal.x;
  const ny = manifold.normal.y;
  const nz = manifold.normal.z;
  computeBasis(nx, ny, nz);
  const t1x = b1x, t1y = b1y, t1z = b1z;
  const t2x = b2x, t2y = b2y, t2z = b2z;
  const mu = Math.max(0, Math.sqrt(A.friction * B.friction));
  for (const p of manifold.points) {
    if (p.normalMass <= 0) continue;
    relativeVelocityScalar(A, B, p);
    const vn = relX * nx + relY * ny + relZ * nz;
    const bias = withBias ? p.softBias : p.restitutionBias;
    let delta = (bias - vn) * p.normalMass;
    const oldNormal = p.normalImpulse;
    const newNormal = Math.max(0, oldNormal + delta);
    delta = newNormal - oldNormal;
    p.normalImpulse = newNormal;
    if (delta !== 0) {
      applyImpulseScalar(A, -nx * delta, -ny * delta, -nz * delta, p.rAx, p.rAy, p.rAz);
      applyImpulseScalar(B, nx * delta, ny * delta, nz * delta, p.rBx, p.rBy, p.rBz);
    }
    const maxFriction = mu * p.normalImpulse;
    if (maxFriction <= 0) {
      p.tangentImpulse1 = 0;
      p.tangentImpulse2 = 0;
      continue;
    }
    relativeVelocityScalar(A, B, p);
    const vt1 = relX * t1x + relY * t1y + relZ * t1z;
    const vt2 = relX * t2x + relY * t2y + relZ * t2z;
    clampDisk(
      p.tangentImpulse1 - vt1 * p.tangentMass1,
      p.tangentImpulse2 - vt2 * p.tangentMass2,
      maxFriction,
    );
    const new1 = clampX;
    const new2 = clampY;
    const d1 = new1 - p.tangentImpulse1;
    const d2 = new2 - p.tangentImpulse2;
    p.tangentImpulse1 = new1;
    p.tangentImpulse2 = new2;
    if (d1 !== 0 || d2 !== 0) {
      const fx = t1x * d1 + t2x * d2;
      const fy = t1y * d1 + t2y * d2;
      const fz = t1z * d1 + t2z * d2;
      applyImpulseScalar(A, -fx, -fy, -fz, p.rAx, p.rAy, p.rAz);
      applyImpulseScalar(B, fx, fy, fz, p.rBx, p.rBy, p.rBz);
    }
  }
}
