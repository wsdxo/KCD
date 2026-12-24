import type { ArmorProfile, ArmorProfileId } from './combatTypes.ts';

function profile(
  id: ArmorProfileId,
  name: string,
  head: ArmorProfile['regions']['head'],
  torso: ArmorProfile['regions']['torso'],
  arms: ArmorProfile['regions']['arms'],
  legs: ArmorProfile['regions']['legs'],
  mods?: ArmorProfile['mods'],
): ArmorProfile {
  return { id, name, regions: { head, torso, arms, legs }, ...(mods ? { mods } : {}) };
}

export const ARMOR_PROFILES: Record<ArmorProfileId, ArmorProfile> = {
  unarmored: profile(
    'unarmored',
    '无甲',
    { slash: 1.25, pierce: 1.2, blunt: 1.15 },
    { slash: 1, pierce: 1, blunt: 1 },
    { slash: 1, pierce: 1, blunt: 1 },
    { slash: 1, pierce: 1, blunt: 1 },
  ),
  gambeson: profile(
    'gambeson',
    '轻甲 / 棉甲',
    { slash: 1.05, pierce: 1, blunt: 1.05 },
    { slash: 0.85, pierce: 0.95, blunt: 1 },
    { slash: 0.85, pierce: 0.9, blunt: 1 },
    { slash: 0.85, pierce: 0.9, blunt: 1 },
  ),
  mail: profile(
    'mail',
    '锁甲',
    { slash: 0.8, pierce: 0.9, blunt: 0.95 },
    { slash: 0.65, pierce: 0.85, blunt: 0.95 },
    { slash: 0.7, pierce: 0.85, blunt: 0.95 },
    { slash: 0.7, pierce: 0.85, blunt: 0.95 },
    { moveSpeedMul: 0.98, staminaRegenMul: 0.96, hpRegenPerSec: 0.5 },
  ),
  plate: profile(
    'plate',
    '板甲',
    { slash: 0.45, pierce: 0.5, blunt: 0.95 },
    { slash: 0.5, pierce: 0.55, blunt: 1 },
    { slash: 0.55, pierce: 0.55, blunt: 1 },
    { slash: 0.5, pierce: 0.55, blunt: 1 },
    { moveSpeedMul: 0.93, staminaRegenMul: 0.9, hpRegenPerSec: 1.5 },
  ),
  duelist_garb: profile(
    'duelist_garb',
    '迅影轻装',
    { slash: 1.1, pierce: 1.05, blunt: 1.05 },
    { slash: 0.92, pierce: 0.9, blunt: 1 },
    { slash: 0.9, pierce: 0.88, blunt: 1 },
    { slash: 0.9, pierce: 0.88, blunt: 1 },
    {
      dodgeIframesBonus: 2,
      moveSpeedMul: 1.12,
      staminaRegenMul: 1.12,
      blockCostTakenMul: 1.1,
    },
  ),
  oath_plate: profile(
    'oath_plate',
    '七印·不动板甲',
    { slash: 0.42, pierce: 0.45, blunt: 0.9 },
    { slash: 0.45, pierce: 0.5, blunt: 0.92 },
    { slash: 0.5, pierce: 0.5, blunt: 0.92 },
    { slash: 0.45, pierce: 0.5, blunt: 0.92 },
    {
      flatDamageReduction: 3,
      blockCostTakenMul: 0.75,
      chipTakenMul: 0.5,
      moveSpeedMul: 0.9,
      staminaRegenMul: 0.88,
      maxHpBonus: 30,
      dodgeIframesBonus: -1,
      hpRegenPerSec: 4,
    },
  ),
};
