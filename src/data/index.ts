import { ARMOR_PROFILES } from './armor.ts';
import { DUEL_RULESET, PVE_RULESET } from './rulesets.ts';
import { LONGSWORD_KIT } from './weapons/longsword.ts';
import { MACE_SHIELD_KIT } from './weapons/maceShield.ts';

export * from './combatTypes.ts';
export { ARMOR_PROFILES } from './armor.ts';
export { DUEL_RULESET, PVE_RULESET } from './rulesets.ts';
export { LONGSWORD_KIT } from './weapons/longsword.ts';
export { MACE_SHIELD_KIT } from './weapons/maceShield.ts';

export const WEAPON_KITS = {
  longsword: LONGSWORD_KIT,
  maceshield: MACE_SHIELD_KIT,
} as const;

export const RULESETS = {
  duel: DUEL_RULESET,
  pve: PVE_RULESET,
} as const;

export const ARMORS = ARMOR_PROFILES;

export const DEFAULT_CONTENT = {
  kits: WEAPON_KITS,
  armors: ARMORS,
  rulesets: RULESETS,
};
