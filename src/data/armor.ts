import type { ArmorProfile, ArmorProfileId } from './combatTypes.ts';

function profile(
  id: ArmorProfileId,
  name: string,
  head: ArmorProfile['regions']['head'],
  torso: ArmorProfile['regions']['torso'],
  arms: ArmorProfile['regions']['arms'],
  legs: ArmorProfile['regions']['legs'],
): ArmorProfile {
  return { id, name, regions: { head, torso, arms, legs } };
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
  ),
  plate: profile(
    'plate',
    '板甲',
    { slash: 0.45, pierce: 0.5, blunt: 0.95 },
    { slash: 0.5, pierce: 0.55, blunt: 1 },
    { slash: 0.55, pierce: 0.55, blunt: 1 },
    { slash: 0.5, pierce: 0.55, blunt: 1 },
  ),
};
