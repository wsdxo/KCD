import type { ActionWindows, WeaponKitDef } from '../data/combatTypes.ts';

/** Extra startup ticks given to PVE camp enemies so players can read and answer attacks comfortably. */
export const PVE_ENEMY_WINDUP_EXTRA = 12;

function shiftWindow(
  w: readonly [number, number] | undefined,
  delta: number,
): [number, number] | undefined {
  return w ? [w[0] + delta, w[1] + delta] : undefined;
}

/**
 * Clone a kit and add startup ticks to every non-dodge action, shifting its
 * hitTicks/cues/windows accordingly. Used only for PVE enemies; PVP and
 * training keep the standardized timing so online duels remain fair.
 */
export function makeTelegraphedKit(
  base: WeaponKitDef,
  newId: string,
  extraTicks = PVE_ENEMY_WINDUP_EXTRA,
): WeaponKitDef {
  const kit = JSON.parse(JSON.stringify(base)) as WeaponKitDef;
  kit.id = newId;
  kit.actions = kit.actions.map((action) => {
    if (action.category === 'dodge') return action;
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
      windows,
      cues: action.cues.map((c) => ({ ...c, tick: c.tick + extraTicks })),
    };
  });
  return kit;
}
