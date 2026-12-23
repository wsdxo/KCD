import type { Lane, PressKind } from '../data/combatTypes.ts';
import type { Vec2 } from '../core/vec2.ts';
import { normalizeVec2 } from '../core/vec2.ts';
import type { RawInput } from './input.ts';

export interface CombatFrameInput {
  stance: Lane;
  move: Vec2;
  press: Partial<Record<PressKind, boolean>>;
}

/**
 * Maps keyboard + mouse (or 1/2/3 stance fallback) into combat InputCommands.
 * Mouse flick changes stance; LMB light, RMB heavy/parry, F guard break,
 * Q feint, Space dodge. WASD moves relative to the locked opponent.
 * K is a full keyboard alternative for heavy/parry so players can avoid
 * browser right-drag mouse gestures entirely.
 */
export class CombatInput {
  stance: Lane = 'top';
  private flickX = 0;
  private flickY = 0;

  /** Must be called at most once per rendered frame. */
  private updateStance(raw: RawInput): void {
    const { dx, dy } = raw.consumeMouseDelta();
    this.flickX += dx;
    this.flickY += dy;

    if (raw.pressed.has('Digit1') || raw.pressed.has('Numpad1') || raw.pressed.has('ArrowLeft')) {
      this.stance = 'left';
      this.flickX = 0;
      this.flickY = 0;
    } else if (raw.pressed.has('Digit2') || raw.pressed.has('Numpad2') || raw.pressed.has('ArrowUp')) {
      this.stance = 'top';
      this.flickX = 0;
      this.flickY = 0;
    } else if (raw.pressed.has('Digit3') || raw.pressed.has('Numpad3') || raw.pressed.has('ArrowRight')) {
      this.stance = 'right';
      this.flickX = 0;
      this.flickY = 0;
    }

    // 按住任意鼠标键（包括右键拖拽）时，不用鼠标划动改架势，避免浏览器手势/误触。
    if (raw.mouseDown.size > 0) {
      this.flickX = 0;
      this.flickY = 0;
      return;
    }

    const TH = 14;
    if (Math.abs(this.flickX) > TH || Math.abs(this.flickY) > TH) {
      if (Math.abs(this.flickX) >= Math.abs(this.flickY)) {
        this.stance = this.flickX < 0 ? 'left' : 'right';
      } else if (this.flickY < 0) {
        this.stance = 'top';
      }
      this.flickX = 0;
      this.flickY = 0;
    }
  }

  /**
   * @param consumeEdges true on the first sim tick of a rendered frame, or when
   * sampling for an online input packet.
   */
  sample(
    raw: RawInput,
    selfPos: Vec2,
    targetPos: Vec2 | null,
    consumeEdges: boolean,
  ): CombatFrameInput {
    this.updateStance(raw);
    let mx = 0;
    let mz = 0;
    let fwd: Vec2;
    if (targetPos) {
      fwd = normalizeVec2({ x: targetPos.x - selfPos.x, z: targetPos.z - selfPos.z });
    } else {
      fwd = { x: 0, z: -1 };
    }
    if (Math.hypot(fwd.x, fwd.z) < 1e-4) fwd = { x: 0, z: -1 };
    const right = { x: -fwd.z, z: fwd.x };
    if (raw.keys.has('KeyW')) {
      mx += fwd.x;
      mz += fwd.z;
    }
    if (raw.keys.has('KeyS')) {
      mx -= fwd.x;
      mz -= fwd.z;
    }
    if (raw.keys.has('KeyD')) {
      mx += right.x;
      mz += right.z;
    }
    if (raw.keys.has('KeyA')) {
      mx -= right.x;
      mz -= right.z;
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }

    const press: Partial<Record<PressKind, boolean>> = {};
    if (consumeEdges) {
      if (raw.mousePressed.has(0) || raw.pressed.has('KeyJ')) press.light = true;
      if (raw.mousePressed.has(2) || raw.pressed.has('KeyK')) press.heavy = true;
      if (raw.pressed.has('KeyF')) press.guardBreak = true;
      if (raw.pressed.has('KeyQ')) press.feint = true;
      if (raw.pressed.has('Space')) press.dodge = true;
    }
    return { stance: this.stance, move: { x: mx, z: mz }, press };
  }
}
