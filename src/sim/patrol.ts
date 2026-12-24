export type PatrolState = 'garrison' | 'alert' | 'chase' | 'return';
export type PatrolEvent = 'alert' | 'chase' | 'return' | 'engage';

export interface Vec2Like {
  x: number;
  z: number;
}

export type PatrolMoveFn = (pos: Vec2Like, clearance: number) => Vec2Like;

const ALERT_RANGE = 7.2;
const ALERT_LEAVE_RANGE = 10;
const ALERT_SECONDS = 0.8;
const LEASH_RANGE = 15;
const ENGAGE_RANGE = 2.25;
const CHASE_STOP_GAP = 1.95;
const GARRISON_RADIUS = 2.7;
const GARRISON_SPEED = 1.7;
const CHASE_SPEED = 4.5;
const RETURN_SPEED = 4.4;

/**
 * Pure overworld patrol state machine: garrison -> alert -> chase -> return.
 * Movement/collision is injected so the state machine stays deterministic and testable.
 */
export class PatrolAgent {
  readonly anchor: Vec2Like;
  pos: Vec2Like;
  facing = 0;
  phase = 0;
  state: PatrolState = 'garrison';
  alertTimer = 0;
  inactiveUntil = -1;
  private readonly move: PatrolMoveFn;

  constructor(anchor: Vec2Like, move: PatrolMoveFn) {
    this.anchor = { ...anchor };
    this.move = move;
    this.pos = this.move({ ...anchor }, 0.5);
  }

  isVisible(time: number): boolean {
    return time >= this.inactiveUntil;
  }

  reset(time = 0, cooldown = 0): void {
    this.state = 'garrison';
    this.alertTimer = 0;
    this.phase = 0;
    this.pos = this.move({ ...this.anchor }, 0.5);
    this.inactiveUntil = cooldown > 0 ? time + cooldown : -1;
  }

  update(
    dt: number,
    playerPos: Vec2Like,
    time: number,
  ): { events: PatrolEvent[]; moving: boolean } {
    const events: PatrolEvent[] = [];
    if (!this.isVisible(time)) return { events, moving: false };

    const dPlayer = dist(this.pos, playerPos);
    const dAnchor = dist(this.pos, this.anchor);
    let moving = false;

    if (this.state === 'garrison') {
      this.phase += dt * 0.45;
      const target = {
        x: this.anchor.x,
        z: this.anchor.z + Math.sin(this.phase) * GARRISON_RADIUS,
      };
      const moved = this.stepToward(target, GARRISON_SPEED * dt);
      moving = moved.moving;
      if (moved.facing != null) this.facing = moved.facing;
      if (dPlayer <= ALERT_RANGE) {
        this.state = 'alert';
        this.alertTimer = ALERT_SECONDS;
        events.push('alert');
      }
    } else if (this.state === 'alert') {
      this.facing = Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
      this.alertTimer -= dt;
      if (dPlayer > ALERT_LEAVE_RANGE) {
        this.state = 'return';
      } else if (this.alertTimer <= 0) {
        this.state = 'chase';
        events.push('chase');
      }
    } else if (this.state === 'chase') {
      if (dAnchor > LEASH_RANGE) {
        this.state = 'return';
        events.push('return');
      } else {
        if (dPlayer > CHASE_STOP_GAP) {
          const step = Math.min(dPlayer - CHASE_STOP_GAP, CHASE_SPEED * dt);
          const dirX = (playerPos.x - this.pos.x) / dPlayer;
          const dirZ = (playerPos.z - this.pos.z) / dPlayer;
          this.pos = this.move(
            { x: this.pos.x + dirX * step, z: this.pos.z + dirZ * step },
            0.45,
          );
          moving = true;
        }
        this.facing = Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
        if (dPlayer <= ENGAGE_RANGE) events.push('engage');
      }
    } else if (this.state === 'return') {
      const moved = this.stepToward(this.anchor, RETURN_SPEED * dt);
      moving = moved.moving;
      if (moved.facing != null) this.facing = moved.facing;
      if (dist(this.pos, this.anchor) < 0.25) {
        this.state = 'garrison';
        this.phase = 0;
      }
    }

    return { events, moving };
  }

  private stepToward(
    target: Vec2Like,
    maxStep: number,
  ): { moving: boolean; facing: number | null } {
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= 0.02) return { moving: false, facing: null };
    const step = Math.min(d, maxStep);
    this.pos = this.move(
      { x: this.pos.x + (dx / d) * step, z: this.pos.z + (dz / d) * step },
      0.45,
    );
    return { moving: true, facing: Math.atan2(dx, dz) };
  }
}

function dist(a: Vec2Like, b: Vec2Like): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
