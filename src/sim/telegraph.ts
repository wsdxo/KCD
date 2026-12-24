import type { ActionDef, ActionWindows, WeaponKitDef } from '../data/combatTypes.ts';

/** Extra startup ticks given to PVE camp enemies so players can read and answer attacks comfortably. */
export const PVE_ENEMY_WINDUP_EXTRA = 12;

/** PVE attack tempos: light = fast blade, heavy = slow blade, guardBreak = unblockable tell. */
export type PveAttackTempo = 'light' | 'heavy' | 'guardBreak';
export type PveWindupExtra = Readonly<Record<PveAttackTempo, number>>;

function shiftWindow(
  w: readonly [number, number] | undefined,
  delta: number,
): [number, number] | undefined {
  return w ? [w[0] + delta, w[1] + delta] : undefined;
}

function extraForAction(action: ActionDef, windup: number | PveWindupExtra): number {
  if (action.category === 'dodge') return 0;
  if (typeof windup === 'number') return windup;
  if (action.category === 'guardBreak') return windup.guardBreak;
  if (action.tags.includes('Action.Heavy')) return windup.heavy;
  return windup.light;
}

function scaleDamage(amount: number, damageMul: number): number {
  return Math.round(amount * damageMul * 100) / 100;
}

/**
 * Clone a kit and add startup ticks to every non-dodge action, shifting its
 * hitTicks/cues/windows accordingly. `windup` may be a single number or a
 * per-tempo profile so light attacks read as fast blades and heavy attacks as
 * slow blades. `damageMul` scales enemy damage without changing any timing.
 * Used only for PVE enemies; PVP and training keep standardized timing.
 */
export function makeTelegraphedKit(
  base: WeaponKitDef,
  newId: string,
  windup: number | PveWindupExtra = PVE_ENEMY_WINDUP_EXTRA,
  damageMul = 1,
): WeaponKitDef {
  const kit = JSON.parse(JSON.stringify(base)) as WeaponKitDef;
  kit.id = newId;
  kit.actions = kit.actions.map((action) => {
    if (action.category === 'dodge') return action;
    const extraTicks = extraForAction(action, windup);
    const w = action.windows;
    const windows: ActionWindows = {
      ...(w.chain ? { chain: shiftWindow(w.chain, extraTicks) } : {}),
      ...(w.feint ? { feint: shiftWindow(w.feint, extraTicks) } : {}),
      ...(w.dodgeCancel != null ? { dodgeCancel: w.dodgeCancel + extraTicks } : {}),
      ...(w.guardOpen != null ? { guardOpen: w.guardOpen + extraTicks } : {}),
      ...(w.armor ? { armor: shiftWindow(w.armor, extraTicks) } : {}),
      ...(w.iframes ? { iframes: shiftWindow(w.iframes, extraTicks) } : {}),
    };
    return {
      ...action,
      startup: action.startup + extraTicks,
      hitTicks: action.hitTicks.map((t) => t + extraTicks),
      ...(action.damage && damageMul !== 1
        ? { damage: { ...action.damage, amount: scaleDamage(action.damage.amount, damageMul) } }
        : {}),
      ...(action.guardBreak && damageMul !== 1
        ? {
            guardBreak: {
              ...action.guardBreak,
              staminaDamage: scaleDamage(action.guardBreak.staminaDamage, damageMul),
            },
          }
        : {}),
      windows,
      cues: action.cues.map((c) => ({ ...c, tick: c.tick + extraTicks })),
    };
  });
  return kit;
}
