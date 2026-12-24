import type { GearMods } from '../data/combatTypes.ts';

export interface ResolvedGearMods {
  damageMul: number;
  lightDamageMul: number;
  heavyDamageMul: number;
  armorPen: number;
  guardBreakMul: number;
  lightStaminaMul: number;
  heavyStaminaMul: number;
  blockCostTakenMul: number;
  chipTakenMul: number;
  parryDetectBonus: number;
  parryWhiffStaminaMul: number;
  parryRefundBonus: number;
  riposteDamageMul: number;
  lifestealPct: number;
  hpRegenPerSec: number;
  flatDamageReduction: number;
  dodgeIframesBonus: number;
  moveSpeedMul: number;
  staminaRegenMul: number;
  maxHpBonus: number;
  maxStaminaBonus: number;
}

/**
 * Merge weapon + armor modifiers. Multiplicative fields multiply together;
 * bonuses and flat values add. Defaults are neutral (1 for multipliers, 0 for bonuses).
 */
export function combineGearMods(
  weapon: { mods?: GearMods } | undefined,
  armor: { mods?: GearMods } | undefined,
): ResolvedGearMods {
  const w = weapon?.mods ?? {};
  const a = armor?.mods ?? {};
  const mul = (wk: number | undefined, ak: number | undefined): number => (wk ?? 1) * (ak ?? 1);
  return {
    damageMul: mul(w.damageMul, a.damageMul),
    lightDamageMul: mul(w.lightDamageMul, a.lightDamageMul),
    heavyDamageMul: mul(w.heavyDamageMul, a.heavyDamageMul),
    armorPen: Math.max(0, Math.min(0.9, (w.armorPen ?? 0) + (a.armorPen ?? 0))),
    guardBreakMul: mul(w.guardBreakMul, a.guardBreakMul),
    lightStaminaMul: mul(w.lightStaminaMul, a.lightStaminaMul),
    heavyStaminaMul: mul(w.heavyStaminaMul, a.heavyStaminaMul),
    blockCostTakenMul: mul(w.blockCostTakenMul, a.blockCostTakenMul),
    chipTakenMul: mul(w.chipTakenMul, a.chipTakenMul),
    parryDetectBonus: (w.parryDetectBonus ?? 0) + (a.parryDetectBonus ?? 0),
    parryWhiffStaminaMul: mul(w.parryWhiffStaminaMul, a.parryWhiffStaminaMul),
    parryRefundBonus: (w.parryRefundBonus ?? 0) + (a.parryRefundBonus ?? 0),
    riposteDamageMul: mul(w.riposteDamageMul, a.riposteDamageMul),
    lifestealPct: Math.max(0, (w.lifestealPct ?? 0) + (a.lifestealPct ?? 0)),
    hpRegenPerSec: Math.max(0, (w.hpRegenPerSec ?? 0) + (a.hpRegenPerSec ?? 0)),
    flatDamageReduction: (w.flatDamageReduction ?? 0) + (a.flatDamageReduction ?? 0),
    dodgeIframesBonus: (w.dodgeIframesBonus ?? 0) + (a.dodgeIframesBonus ?? 0),
    moveSpeedMul: mul(w.moveSpeedMul, a.moveSpeedMul),
    staminaRegenMul: mul(w.staminaRegenMul, a.staminaRegenMul),
    maxHpBonus: (w.maxHpBonus ?? 0) + (a.maxHpBonus ?? 0),
    maxStaminaBonus: (w.maxStaminaBonus ?? 0) + (a.maxStaminaBonus ?? 0),
  };
}
