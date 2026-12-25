import type { Vec3 } from '../../core/vec3.ts';

export interface XpbdParticle {
  pos: Vec3;
  prev: Vec3;
  vel: Vec3;
  invMass: number;
}

export interface XpbdDistanceConstraint {
  a: number;
  b: number;
  rest: number;
  /** Physical compliance α = 1/k (m/N); 0 = rigid. */
  compliance: number;
  /** Accumulated Lagrange multiplier for the current step. */
  lambda: number;
}

export interface XpbdOptions {
  gravityY?: number;
  iterations?: number;
  damping?: number;
}

/**
 * Minimal XPBD distance-constraint step (Macklin et al. 2016).
 * Compliance is independent of iteration count and time step; used as the
 * P8 solver-backend experiment and for future soft appendages/cloth.
 */
export function stepXpbd(
  particles: XpbdParticle[],
  constraints: XpbdDistanceConstraint[],
  dt: number,
  opts: XpbdOptions = {},
): void {
  if (dt <= 0 || particles.length === 0) return;
  const gravityY = opts.gravityY ?? -9.81;
  const iterations = opts.iterations ?? 4;
  const damping = opts.damping ?? 1;
  for (const p of particles) {
    p.prev = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
    if (p.invMass === 0) {
      p.vel = { x: 0, y: 0, z: 0 };
      continue;
    }
    p.vel.y += gravityY * dt;
    p.vel.x *= damping;
    p.vel.y *= damping;
    p.vel.z *= damping;
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;
  }
  for (const c of constraints) c.lambda = 0;
  for (let iter = 0; iter < iterations; iter++) {
    for (const c of constraints) {
      const a = particles[c.a];
      const b = particles[c.b];
      if (!a || !b) continue;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const dz = b.pos.z - a.pos.z;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len <= 1e-9) continue;
      const nx = dx / len;
      const ny = dy / len;
      const nz = dz / len;
      const w = a.invMass + b.invMass;
      if (w <= 0) continue;
      const alphaTilde = c.compliance / (dt * dt);
      const C = len - c.rest;
      const deltaLambda = (-C - alphaTilde * c.lambda) / (w + alphaTilde);
      c.lambda += deltaLambda;
      a.pos.x -= nx * deltaLambda * a.invMass;
      a.pos.y -= ny * deltaLambda * a.invMass;
      a.pos.z -= nz * deltaLambda * a.invMass;
      b.pos.x += nx * deltaLambda * b.invMass;
      b.pos.y += ny * deltaLambda * b.invMass;
      b.pos.z += nz * deltaLambda * b.invMass;
    }
  }
  for (const p of particles) {
    if (p.invMass === 0) continue;
    p.vel.x = (p.pos.x - p.prev.x) / dt;
    p.vel.y = (p.pos.y - p.prev.y) / dt;
    p.vel.z = (p.pos.z - p.prev.z) / dt;
  }
}
