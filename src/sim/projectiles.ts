import type { Vec2 } from '../core/vec2.ts';

export type ProjectileKind = 'bolt' | 'thrown';
export type ProjectileTargetKind = 'combatant' | 'prop' | 'arena';
export type ProjectileLane = 'left' | 'top' | 'right';

export interface ProjectileSpawn {
  ownerId: string;
  kind: ProjectileKind;
  actionId: string;
  abilityId: string;
  pos: Vec2;
  dir: Vec2;
  speed: number;
  radius?: number;
  impulse: number;
  damageMul?: number;
  lane?: ProjectileLane;
}

export interface ProjectileState {
  id: number;
  ownerId: string;
  kind: ProjectileKind;
  actionId: string;
  abilityId: string;
  pos: Vec2;
  prevPos: Vec2;
  vx: number;
  vz: number;
  radius: number;
  impulse: number;
  damageMul: number;
  lane: ProjectileLane;
  ageTicks: number;
  alive: boolean;
}

export interface ProjectileTarget {
  id: string;
  kind: 'combatant' | 'prop';
  pos: Vec2;
  radius: number;
  alive: boolean;
}

export interface ProjectileHit {
  projectile: ProjectileState;
  targetKind: ProjectileTargetKind;
  targetId: string;
  t: number;
  point: Vec2;
}

const DEFAULT_MAX_PROJECTILES = 32;

interface SegmentHit {
  t: number;
  targetKind: ProjectileTargetKind;
  targetId: string;
}

/** Earliest segment-circle intersection in [0,1]; target is a filled circle. */
function segmentCircleHit(
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
): number {
  const ox = x0 - cx;
  const oz = z0 - cz;
  const a = dx * dx + dz * dz;
  if (a <= 1e-18) return ox * ox + oz * oz <= radius * radius ? 0 : -1;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  const t = (-b - sq) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Time at which a segment leaving the arena crosses the circle r = limit. */
function segmentExitArena(
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  limit: number,
): number {
  const x1 = x0 + dx;
  const z1 = z0 + dz;
  const r1 = Math.sqrt(x1 * x1 + z1 * z1);
  if (r1 <= limit) return -1;
  const r0 = Math.sqrt(x0 * x0 + z0 * z0);
  if (r0 >= limit) return 0;
  const a = dx * dx + dz * dz;
  if (a <= 1e-18) return -1;
  const b = 2 * (x0 * dx + z0 * dz);
  const c = x0 * x0 + z0 * z0 - limit * limit;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b + Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/**
 * Fixed-capacity deterministic projectile pool for the current combat plane.
 * Swept segment tests prevent fast bolts from tunnelling through targets.
 */
export class ProjectileSystem {
  private readonly items: ProjectileState[] = [];
  private nextId = 1;
  readonly maxCount: number;

  constructor(maxCount = DEFAULT_MAX_PROJECTILES) {
    this.maxCount = maxCount;
  }

  get activeCount(): number {
    let count = 0;
    for (const p of this.items) if (p.alive) count += 1;
    return count;
  }

  getActive(): readonly ProjectileState[] {
    return this.items.filter((p) => p.alive);
  }

  clear(): void {
    this.items.length = 0;
    this.nextId = 1;
  }

  spawn(spec: ProjectileSpawn): ProjectileState | null {
    const reuse = this.items.find((p) => !p.alive);
    if (!reuse && this.items.length >= this.maxCount) return null;
    const len = Math.sqrt(spec.dir.x * spec.dir.x + spec.dir.z * spec.dir.z);
    const nx = len > 1e-9 ? spec.dir.x / len : 0;
    const nz = len > 1e-9 ? spec.dir.z / len : 1;
    const state: ProjectileState = {
      id: reuse ? reuse.id : this.nextId++,
      ownerId: spec.ownerId,
      kind: spec.kind,
      actionId: spec.actionId,
      abilityId: spec.abilityId,
      pos: { x: spec.pos.x, z: spec.pos.z },
      prevPos: { x: spec.pos.x, z: spec.pos.z },
      vx: nx * spec.speed,
      vz: nz * spec.speed,
      radius: spec.radius ?? 0.12,
      impulse: spec.impulse,
      damageMul: spec.damageMul ?? 1,
      lane: spec.lane ?? 'top',
      ageTicks: 0,
      alive: true,
    };
    if (reuse) Object.assign(reuse, state);
    else this.items.push(state);
    return reuse ?? state;
  }

  step(
    dt: number,
    targets: readonly ProjectileTarget[],
    arenaLimit: number,
    filter?: (projectile: ProjectileState, target: ProjectileTarget) => boolean,
  ): ProjectileHit[] {
    const hits: ProjectileHit[] = [];
    for (const p of this.items) {
      if (!p.alive) continue;
      p.prevPos = { x: p.pos.x, z: p.pos.z };
      const dx = p.vx * dt;
      const dz = p.vz * dt;
      let best: SegmentHit | null = null;
      for (const target of targets) {
        if (!target.alive || (filter && !filter(p, target))) continue;
        const t = segmentCircleHit(
          p.pos.x,
          p.pos.z,
          dx,
          dz,
          target.pos.x,
          target.pos.z,
          target.radius + p.radius,
        );
        if (t < 0) continue;
        if (
          !best ||
          t < best.t - 1e-9 ||
          (Math.abs(t - best.t) <= 1e-9 &&
            (target.kind < best.targetKind ||
              (target.kind === best.targetKind && target.id < best.targetId)))
        ) {
          best = { t, targetKind: target.kind, targetId: target.id };
        }
      }
      const wallT = segmentExitArena(p.pos.x, p.pos.z, dx, dz, arenaLimit);
      if (wallT >= 0 && (!best || wallT < best.t - 1e-9)) {
        best = { t: wallT, targetKind: 'arena', targetId: 'arena' };
      }
      p.ageTicks += 1;
      if (best) {
        p.pos = { x: p.prevPos.x + dx * best.t, z: p.prevPos.z + dz * best.t };
        p.alive = false;
        hits.push({
          projectile: p,
          targetKind: best.targetKind,
          targetId: best.targetId,
          t: best.t,
          point: { x: p.pos.x, z: p.pos.z },
        });
      } else {
        p.pos = { x: p.prevPos.x + dx, z: p.prevPos.z + dz };
      }
    }
    return hits;
  }
}
