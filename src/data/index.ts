import { ARMOR_PROFILES } from './armor.ts';
import { DUEL_RULESET, PVE_RULESET } from './rulesets.ts';
import { LONGSWORD_KIT } from './weapons/longsword.ts';
import { MACE_SHIELD_KIT } from './weapons/maceShield.ts';
import { SPEAR_KIT } from './weapons/spear.ts';
import { AXE_KIT } from './weapons/axe.ts';
import { CROSSBOW_KIT } from './weapons/crossbow.ts';
import {
  GREATSWORD_KIT,
  MACE_SHIELD_BULWARK_KIT,
  OATH_AXE_KIT,
  OATH_BULWARK_KIT,
  OATH_GREATSWORD_KIT,
  OATH_RIPOSTE_KIT,
  OATH_SPEAR_KIT,
  OATH_SWORD_KIT,
  SPEAR_PIKE_KIT,
  SWORD_RIPOSTE_KIT,
} from './weapons/variants.ts';

export * from './combatTypes.ts';
export { ARMOR_PROFILES } from './armor.ts';
export { DUEL_RULESET, PVE_RULESET } from './rulesets.ts';
export { LONGSWORD_KIT } from './weapons/longsword.ts';
export { MACE_SHIELD_KIT } from './weapons/maceShield.ts';
export { SPEAR_KIT } from './weapons/spear.ts';
export { AXE_KIT } from './weapons/axe.ts';
export { CROSSBOW_KIT } from './weapons/crossbow.ts';
export {
  GREATSWORD_KIT,
  MACE_SHIELD_BULWARK_KIT,
  OATH_AXE_KIT,
  OATH_BULWARK_KIT,
  OATH_GREATSWORD_KIT,
  OATH_RIPOSTE_KIT,
  OATH_SPEAR_KIT,
  OATH_SWORD_KIT,
  SPEAR_PIKE_KIT,
  SWORD_RIPOSTE_KIT,
} from './weapons/variants.ts';

export const WEAPON_KITS = {
  longsword: LONGSWORD_KIT,
  maceshield: MACE_SHIELD_KIT,
  spear: SPEAR_KIT,
  sword_riposte: SWORD_RIPOSTE_KIT,
  maceshield_bulwark: MACE_SHIELD_BULWARK_KIT,
  axe: AXE_KIT,
  greatsword: GREATSWORD_KIT,
  spear_pike: SPEAR_PIKE_KIT,
  oath_sword: OATH_SWORD_KIT,
  oath_riposte: OATH_RIPOSTE_KIT,
  oath_bulwark: OATH_BULWARK_KIT,
  oath_greatsword: OATH_GREATSWORD_KIT,
  oath_spear: OATH_SPEAR_KIT,
  oath_axe: OATH_AXE_KIT,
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
