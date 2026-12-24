import type { ActionDef, ActionWindows, GearMods, WeaponKitDef } from '../combatTypes.ts';
import { LONGSWORD_KIT } from './longsword.ts';
import { MACE_SHIELD_KIT } from './maceShield.ts';
import { SPEAR_KIT } from './spear.ts';
import { AXE_KIT } from './axe.ts';

export interface WeaponVariantSpec {
  id: string;
  name: string;
  mods: GearMods;
  /** Extra/negative startup ticks for light attacks (windows shift with startup). */
  lightStartupDelta?: number;
  heavyStartupDelta?: number;
  /** Ability stamina cost multipliers. */
  lightCostMul?: number;
  heavyCostMul?: number;
}

function shiftNum(v: number, delta: number, min = 0, max = Infinity): number {
  return Math.max(min, Math.min(max, v + delta));
}

function shiftRange(
  range: readonly [number, number] | undefined,
  delta: number,
  total: number,
): [number, number] | undefined {
  if (!range) return undefined;
  const a = shiftNum(range[0], delta, 0, total - 1);
  const b = shiftNum(range[1], delta, a, total - 1);
  return [a, b];
}

function retuneAction(action: ActionDef, delta: number): ActionDef {
  if (delta === 0 || action.category !== 'attack') return action;
  const total = action.startup + delta + action.active + action.recovery;
  const newStartup = action.startup + delta;
  const w = action.windows;
  const windows: ActionWindows = {
    ...(w.chain ? { chain: shiftRange(w.chain, delta, total) } : {}),
    ...(w.feint ? { feint: shiftRange(w.feint, delta, total) } : {}),
    ...(w.dodgeCancel != null ? { dodgeCancel: shiftNum(w.dodgeCancel, delta, 0, total - 1) } : {}),
    ...(w.guardOpen != null ? { guardOpen: shiftNum(w.guardOpen, delta, 0, total - 1) } : {}),
    ...(w.armor ? { armor: shiftRange(w.armor, delta, total) } : {}),
    ...(w.iframes ? { iframes: w.iframes } : {}),
  };
  return {
    ...action,
    startup: newStartup,
    hitTicks: action.hitTicks.map((t) => t + delta),
    ...(action.warp ? { warp: { ...action.warp, ticks: Math.max(1, action.warp.ticks + delta) } } : {}),
    windows,
    cues: action.cues.map((c) => ({ ...c, tick: Math.max(0, c.tick + delta) })),
  };
}

/**
 * Build a new weapon kit by tuning startup and stamina cost of a base moveset.
 * Damage/defense mechanics are expressed with `mods` so CombatSim applies them
 * without duplicating action tables.
 */
export function createWeaponVariant(base: WeaponKitDef, spec: WeaponVariantSpec): WeaponKitDef {
  const lightDelta = spec.lightStartupDelta ?? 0;
  const heavyDelta = spec.heavyStartupDelta ?? 0;
  const lightCost = spec.lightCostMul ?? 1;
  const heavyCost = spec.heavyCostMul ?? 1;

  const kit = JSON.parse(JSON.stringify(base)) as WeaponKitDef;
  kit.id = spec.id;
  kit.name = spec.name;
  kit.mods = { ...spec.mods };
  kit.actions = kit.actions.map((action) => {
    if (action.tags.includes('Action.Heavy')) return retuneAction(action, heavyDelta);
    if (action.tags.includes('Action.Light')) return retuneAction(action, lightDelta);
    return action;
  });
  kit.abilities = kit.abilities.map((ability) => {
    if (ability.category !== 'attack') return ability;
    const mul = ability.input === 'light' ? lightCost : ability.input === 'heavy' ? heavyCost : 1;
    if (mul === 1) return ability;
    return { ...ability, cost: Math.max(1, Math.round(ability.cost * mul * 10) / 10) };
  });
  return kit;
}

export const SWORD_RIPOSTE_KIT = createWeaponVariant(LONGSWORD_KIT, {
  id: 'sword_riposte',
  name: '决斗刺剑',
  lightStartupDelta: -2,
  heavyStartupDelta: -1,
  lightCostMul: 0.8,
  heavyCostMul: 0.9,
  mods: {
    lightDamageMul: 0.75,
    heavyDamageMul: 0.8,
    armorPen: 0.2,
    parryDetectBonus: 2,
    parryRefundBonus: 8,
    riposteDamageMul: 1.55,
    parryWhiffStaminaMul: 1.2,
    blockCostTakenMul: 1.15,
  },
});

export const MACE_SHIELD_BULWARK_KIT = createWeaponVariant(MACE_SHIELD_KIT, {
  id: 'maceshield_bulwark',
  name: '壁垒锤盾',
  mods: {
    lightDamageMul: 1.05,
    heavyDamageMul: 1.15,
    guardBreakMul: 1.3,
    blockCostTakenMul: 0.65,
    chipTakenMul: 0.5,
    parryDetectBonus: 1,
    staminaRegenMul: 1.05,
    moveSpeedMul: 0.97,
    lifestealPct: 0.12,
  },
});

export const GREATSWORD_KIT = createWeaponVariant(LONGSWORD_KIT, {
  id: 'greatsword',
  name: '断律双手巨剑',
  lightStartupDelta: 2,
  heavyStartupDelta: 4,
  heavyCostMul: 1.1,
  mods: {
    lightDamageMul: 1.35,
    heavyDamageMul: 1.75,
    armorPen: 0.45,
    guardBreakMul: 1.25,
    blockCostTakenMul: 1.8,
    chipTakenMul: 1.5,
    parryDetectBonus: -2,
    parryWhiffStaminaMul: 1.5,
    moveSpeedMul: 0.93,
  },
});

export const OATH_SWORD_KIT = createWeaponVariant(LONGSWORD_KIT, {
  id: 'oath_sword',
  name: '七印·誓约长剑',
  lightStartupDelta: -1,
  heavyStartupDelta: -1,
  mods: {
    lightDamageMul: 1.4,
    heavyDamageMul: 1.5,
    armorPen: 0.2,
    guardBreakMul: 1.25,
    blockCostTakenMul: 0.8,
    chipTakenMul: 0.7,
    parryDetectBonus: 1,
    parryRefundBonus: 6,
    riposteDamageMul: 1.35,
    staminaRegenMul: 1.1,
  },
});

export const OATH_RIPOSTE_KIT = createWeaponVariant(SWORD_RIPOSTE_KIT, {
  id: 'oath_riposte',
  name: '七印·瞬光刺剑',
  lightStartupDelta: -1,
  heavyStartupDelta: -1,
  lightCostMul: 0.875,
  heavyCostMul: 0.89,
  mods: {
    lightDamageMul: 1.25,
    heavyDamageMul: 1.3,
    armorPen: 0.35,
    parryDetectBonus: 4,
    parryRefundBonus: 14,
    riposteDamageMul: 2,
    parryWhiffStaminaMul: 0.9,
    blockCostTakenMul: 1.25,
    moveSpeedMul: 1.08,
  },
});

export const OATH_BULWARK_KIT = createWeaponVariant(MACE_SHIELD_BULWARK_KIT, {
  id: 'oath_bulwark',
  name: '七印·不动壁垒',
  mods: {
    lightDamageMul: 1.35,
    heavyDamageMul: 1.65,
    armorPen: 0.3,
    guardBreakMul: 1.8,
    blockCostTakenMul: 0.45,
    chipTakenMul: 0.25,
    parryDetectBonus: 2,
    staminaRegenMul: 1.15,
    moveSpeedMul: 0.95,
    lifestealPct: 0.25,
  },
});

export const OATH_GREATSWORD_KIT = createWeaponVariant(GREATSWORD_KIT, {
  id: 'oath_greatsword',
  name: '七印·断律巨剑',
  lightStartupDelta: -1,
  heavyStartupDelta: -1,
  mods: {
    lightDamageMul: 1.7,
    heavyDamageMul: 2.25,
    armorPen: 0.65,
    guardBreakMul: 1.5,
    blockCostTakenMul: 2,
    chipTakenMul: 1.5,
    parryDetectBonus: -2,
    parryWhiffStaminaMul: 1.4,
    riposteDamageMul: 1.5,
    moveSpeedMul: 0.9,
  },
});

export const SPEAR_PIKE_KIT = createWeaponVariant(SPEAR_KIT, {
  id: 'spear_pike',
  name: '拒马长枪',
  lightStartupDelta: -1,
  heavyStartupDelta: -1,
  mods: {
    lightDamageMul: 1.35,
    heavyDamageMul: 1.5,
    armorPen: 0.35,
    guardBreakMul: 1.3,
    blockCostTakenMul: 0.9,
    chipTakenMul: 0.8,
    parryDetectBonus: 1,
    parryRefundBonus: 4,
    moveSpeedMul: 1.04,
  },
});

export const OATH_SPEAR_KIT = createWeaponVariant(SPEAR_PIKE_KIT, {
  id: 'oath_spear',
  name: '七印·裁决长枪',
  lightStartupDelta: -1,
  heavyStartupDelta: -1,
  mods: {
    lightDamageMul: 1.65,
    heavyDamageMul: 1.9,
    armorPen: 0.5,
    guardBreakMul: 1.5,
    blockCostTakenMul: 0.85,
    chipTakenMul: 0.7,
    parryDetectBonus: 2,
    parryRefundBonus: 6,
    riposteDamageMul: 1.35,
    moveSpeedMul: 1.06,
  },
});

export const OATH_AXE_KIT = createWeaponVariant(AXE_KIT, {
  id: 'oath_axe',
  name: '七印·裂律战斧',
  heavyStartupDelta: -1,
  mods: {
    lightDamageMul: 1.45,
    heavyDamageMul: 1.85,
    armorPen: 0.6,
    guardBreakMul: 1.8,
    blockCostTakenMul: 1.5,
    chipTakenMul: 1.35,
    parryDetectBonus: -2,
    moveSpeedMul: 0.92,
  },
});
