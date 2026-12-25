import type { ActionDef, LaunchMode } from '../data/combatTypes.ts';
import type { Vec2 } from '../core/vec2.ts';

/** Fixed 60Hz combat tick used by the authoritative simulation. */
export const COMBAT_DT = 1 / 60;
/** Vertical acceleration magnitude used by launch ballistics (m/s²). */
export const LAUNCH_GRAVITY = 9.81;
const AIR_DRAG_PER_SEC = 1.2;
const WALL_RESTITUTION = 0.15;
const WALL_TANGENT_MUL = 0.85;

export interface AirBody {
  pos: Vec2;
  y: number;
  vy: number;
  airVx: number;
  airVz: number;
}

export interface AirStepResult {
  landed: boolean;
  /** Downward speed at touchdown (m/s); 0 when still airborne. */
  impactSpeed: number;
  /** Outward speed absorbed/reflected by the arena wall (m/s); 0 when no wall hit. */
  wallImpact: number;
}

export interface LaunchProfile {
  vx: number;
  vy: number;
  vz: number;
  recoveryTicks: number;
  immunityTicks: number;
}

export interface LaunchScales {
  /** Target effective mass relative to the reference duelist. */
  massScale?: number;
  /** Attacker weapon weight/strength relative to the reference duelist. */
  powerScale?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function launchMode(mode: LaunchMode): boolean {
  return mode === 'finisher' || mode === 'full';
}

/**
 * Vertical launch policy:
 * - `finisher`: PvP default. Guard breaks and chained heavy finishers launch.
 * - `full`: PvE default. Guard breaks and any heavy hit launch.
 * - `off`: no vertical launch.
 */
export function canLaunchOutcome(
  mode: LaunchMode,
  action: ActionDef,
  outcome: string,
  chained: boolean,
): boolean {
  if (!launchMode(mode)) return false;
  if (outcome === 'guardBroken' || outcome === 'guardBrokenHit') return true;
  if (outcome !== 'hit') return false;
  const isHeavy = action.tags.includes('Action.Heavy');
  if (!isHeavy) return false;
  if (mode === 'full') return true;
  return chained || action.tags.includes('Action.Finisher');
}

/**
 * Computes the deterministic launch velocity for a hit. Returns null when the
 * mode/outcome combination must not launch. Horizontal direction is normalised
 * here so callers cannot accidentally scale launch distance by vector length.
 */
export function launchProfileFor(
  mode: LaunchMode,
  action: ActionDef,
  outcome: string,
  chained: boolean,
  dir: Vec2,
  scales: LaunchScales = {},
): LaunchProfile | null {
  if (!canLaunchOutcome(mode, action, outcome, chained)) return null;
  const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
  const nx = len > 1e-9 ? dir.x / len : 0;
  const nz = len > 1e-9 ? dir.z / len : 1;
  const isGuardBreak = outcome === 'guardBroken' || outcome === 'guardBrokenHit';
  const kb = action.knockback ?? 0;

  let vy: number;
  let horizontalSpeed: number;
  if (mode === 'finisher') {
    vy = isGuardBreak ? 3.0 : clamp(2.4 + kb * 1.2, 2.5, 3.3);
    horizontalSpeed = isGuardBreak ? 1.7 : clamp(0.9 + kb * 2.0, 1.2, 2.2);
  } else {
    vy = isGuardBreak ? 5.0 : clamp(4.0 + kb * 2.5, 4.2, 6.0);
    horizontalSpeed = isGuardBreak ? 2.6 : clamp(1.8 + kb * 3.5, 2.2, 4.5);
  }
  const scale = clamp((scales.powerScale ?? 1) * (scales.massScale ?? 1), 0.55, 1.5);
  vy *= scale;
  horizontalSpeed *= scale;

  return {
    vx: nx * horizontalSpeed,
    vy: clamp(vy, 2.5, 6.5),
    vz: nz * horizontalSpeed,
    recoveryTicks: mode === 'finisher' ? 8 : 10,
    immunityTicks: mode === 'finisher' ? 24 : 30,
  };
}

/**
 * Semi-implicit Euler ballistic step with simple arena-wall reflection.
 * Mutates the body; callers own lifecycle/events (launched/landed).
 */
export function stepAirBody(
  body: AirBody,
  dt: number,
  arenaLimit: number,
  gravity: number = LAUNCH_GRAVITY,
): AirStepResult {
  body.vy -= gravity * dt;
  body.y += body.vy * dt;

  const drag = Math.max(0, 1 - AIR_DRAG_PER_SEC * dt);
  body.airVx *= drag;
  body.airVz *= drag;
  body.pos.x += body.airVx * dt;
  body.pos.z += body.airVz * dt;

  let wallImpact = 0;
  const limit = Math.max(0, arenaLimit);
  const r = Math.sqrt(body.pos.x * body.pos.x + body.pos.z * body.pos.z);
  if (r > limit && r > 1e-9) {
    const nx = body.pos.x / r;
    const nz = body.pos.z / r;
    body.pos.x = nx * limit;
    body.pos.z = nz * limit;
    const vn = body.airVx * nx + body.airVz * nz;
    if (vn > 0) {
      const tx = body.airVx - vn * nx;
      const tz = body.airVz - vn * nz;
      body.airVx = tx * WALL_TANGENT_MUL - nx * vn * WALL_RESTITUTION;
      body.airVz = tz * WALL_TANGENT_MUL - nz * vn * WALL_RESTITUTION;
      wallImpact = vn;
    }
  }

  if (body.y <= 0 && body.vy <= 0) {
    const impactSpeed = -body.vy;
    body.y = 0;
    body.vy = 0;
    body.airVx = 0;
    body.airVz = 0;
    return { landed: true, impactSpeed, wallImpact };
  }
  return { landed: false, impactSpeed: 0, wallImpact };
}
