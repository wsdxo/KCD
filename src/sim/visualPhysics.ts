import type { Vec3 } from '../core/vec3.ts';

export interface FragmentState {
  id: number;
  pos: Vec3;
  vel: Vec3;
  half: Vec3;
  angle: Vec3;
  spin: Vec3;
  age: number;
  life: number;
  alive: boolean;
}

export interface FragmentBurstOptions {
  count?: number;
  speed?: number;
  up?: number;
  spread?: number;
  halfSize?: number;
  life?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Event-seeded fragment pool; purely visual and never feeds back into combat. */
export class FragmentSystem {
  readonly capacity: number;
  private readonly items: FragmentState[] = [];
  private nextId = 1;

  constructor(capacity = 192) {
    this.capacity = Math.max(1, capacity);
  }

  get activeCount(): number {
    let count = 0;
    for (const f of this.items) if (f.alive) count += 1;
    return count;
  }

  getActive(): readonly FragmentState[] {
    return this.items.filter((f) => f.alive);
  }

  clear(): void {
    this.items.length = 0;
    this.nextId = 1;
  }

  spawnBurst(origin: Vec3, seed: number, opts: FragmentBurstOptions = {}): FragmentState[] {
    const rng = mulberry32(seed);
    const count = opts.count ?? 12;
    const speed = opts.speed ?? 3.2;
    const up = opts.up ?? 2.4;
    const spread = opts.spread ?? 0.35;
    const halfSize = opts.halfSize ?? 0.14;
    const life = opts.life ?? 2.2;
    const created: FragmentState[] = [];
    for (let i = 0; i < count; i++) {
      let slot = this.items.find((f) => !f.alive);
      if (!slot && this.items.length < this.capacity) {
        slot = {
          id: this.nextId++,
          pos: { x: 0, y: 0, z: 0 },
          vel: { x: 0, y: 0, z: 0 },
          half: { x: 0, y: 0, z: 0 },
          angle: { x: 0, y: 0, z: 0 },
          spin: { x: 0, y: 0, z: 0 },
          age: 0,
          life: 0,
          alive: false,
        };
        this.items.push(slot);
      } else if (!slot) {
        slot = this.items.reduce((a, b) => (a.age >= b.age ? a : b));
        slot.id = this.nextId++;
      }
      const angle = rng() * Math.PI * 2;
      const radial = speed * (0.35 + rng() * 0.8);
      const size = halfSize * (0.55 + rng() * 0.9);
      slot.pos = {
        x: origin.x + (rng() - 0.5) * spread,
        y: Math.max(size, origin.y + rng() * 0.25),
        z: origin.z + (rng() - 0.5) * spread,
      };
      slot.vel = {
        x: Math.cos(angle) * radial,
        y: clamp(up * (0.45 + rng() * 0.8) + (rng() - 0.5), 0.2, up * 1.6),
        z: Math.sin(angle) * radial,
      };
      slot.half = { x: size, y: size * (0.4 + rng() * 0.25), z: size * (0.7 + rng() * 0.5) };
      slot.angle = { x: rng() * 0.4, y: rng() * Math.PI, z: rng() * 0.4 };
      slot.spin = { x: (rng() - 0.5) * 9, y: (rng() - 0.5) * 7, z: (rng() - 0.5) * 9 };
      slot.age = 0;
      slot.life = life * (0.7 + rng() * 0.5);
      slot.alive = true;
      created.push(slot);
    }
    return created;
  }

  step(dt: number): void {
    for (const f of this.items) {
      if (!f.alive) continue;
      f.vel.y -= 9.81 * dt;
      f.pos.x += f.vel.x * dt;
      f.pos.y += f.vel.y * dt;
      f.pos.z += f.vel.z * dt;
      f.angle.x += f.spin.x * dt;
      f.angle.y += f.spin.y * dt;
      f.angle.z += f.spin.z * dt;
      if (f.pos.y <= f.half.y && f.vel.y < 0) {
        f.pos.y = f.half.y;
        f.vel.y = -f.vel.y * 0.35;
        f.vel.x *= 0.72;
        f.vel.z *= 0.72;
        f.spin.x *= 0.55;
        f.spin.y *= 0.55;
        f.spin.z *= 0.55;
      }
      f.age += dt;
      if (f.age >= f.life) f.alive = false;
    }
  }
}

export interface VerletNode {
  pos: Vec3;
  prev: Vec3;
  fixed?: boolean;
  radius?: number;
}

export interface VerletLink {
  a: number;
  b: number;
  rest: number;
}

export interface VerletOptions {
  gravity?: number;
  damping?: number;
  iterations?: number;
  groundY?: number;
}

/** Position-based Verlet cloth/chain/ragdoll solver for client-side visuals only. */
export function stepVerlet(nodes: VerletNode[], links: readonly VerletLink[], dt: number, opts: VerletOptions = {}): void {
  if (nodes.length === 0) return;
  const gravity = opts.gravity ?? -9.81;
  const damping = opts.damping ?? 0.98;
  const iterations = opts.iterations ?? 3;
  const groundY = opts.groundY ?? 0;
  for (const node of nodes) {
    if (node.fixed) {
      node.prev = { ...node.pos };
      continue;
    }
    const vx = (node.pos.x - node.prev.x) * damping;
    const vy = (node.pos.y - node.prev.y) * damping;
    const vz = (node.pos.z - node.prev.z) * damping;
    node.prev = { x: node.pos.x, y: node.pos.y, z: node.pos.z };
    node.pos.x += vx;
    node.pos.y += vy + gravity * dt * dt;
    node.pos.z += vz;
  }
  for (let iter = 0; iter < iterations; iter++) {
    for (const link of links) {
      const a = nodes[link.a];
      const b = nodes[link.b];
      if (!a || !b) continue;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const dz = b.pos.z - a.pos.z;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len <= 1e-9) continue;
      const wa = a.fixed ? 0 : 1;
      const wb = b.fixed ? 0 : 1;
      const w = wa + wb;
      if (w === 0) continue;
      const diff = ((len - link.rest) / len) * (1 / w);
      a.pos.x += dx * diff * wa;
      a.pos.y += dy * diff * wa;
      a.pos.z += dz * diff * wa;
      b.pos.x -= dx * diff * wb;
      b.pos.y -= dy * diff * wb;
      b.pos.z -= dz * diff * wb;
    }
    for (const node of nodes) {
      if (node.fixed) continue;
      const r = node.radius ?? 0;
      if (node.pos.y < groundY + r) node.pos.y = groundY + r;
    }
  }
}
