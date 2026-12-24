import type { ArmorProfile, GearMods, WeaponKitDef } from '../data/combatTypes.ts';
import {
  gearMeta,
  type GearSlot,
  type GearUnlock,
  type WeaponFamily,
} from '../data/gear.ts';
import { PERKS, type PerkDef } from '../data/perks.ts';
import { combineGearMods, type ResolvedGearMods } from './gearMods.ts';

export interface ProgressionFlags {
  campCleared: boolean;
  seal: boolean;
  clockOpened: boolean;
  beaconFixed: boolean;
  arenaUnlocked: boolean;
}

/** Domain view of persistent progression. The client GameProgress satisfies it structurally. */
export interface ProgressionState {
  gold: number;
  bandages: number;
  flags: ProgressionFlags;
  mastery: Record<string, number>;
  perks: string[];
  armorDurability: Record<string, number>;
  stats: { trialsWon: number };
}

export const BANDAGE_HEAL_RATIO = 0.35;

export function gearTier(id: string, slot: GearSlot): number {
  return gearMeta(id, slot).tier;
}

export function isGearUnlocked(unlock: GearUnlock, flags: ProgressionFlags): boolean {
  if (unlock === 'start') return true;
  if (unlock === 'camp') return flags.campCleared;
  if (unlock === 'seal') return flags.seal;
  return flags.arenaUnlocked;
}

export function gearPower(kitId: string, armorId: string): number {
  return (gearTier(kitId, 'weapon') + gearTier(armorId, 'armor')) / 2;
}

/* ---------------- weapon mastery ---------------- */

export function weaponFamily(kitId: string): WeaponFamily {
  if (kitId.includes('maceshield')) return 'maceshield';
  if (kitId.includes('spear')) return 'spear';
  if (kitId.includes('axe')) return 'axe';
  if (kitId.includes('crossbow')) return 'crossbow';
  return 'longsword';
}

const MASTERY_THRESHOLDS = [0, 80, 220, 420, 700] as const;

export function masteryLevel(xp: number): number {
  let level = 1;
  for (let i = 1; i < MASTERY_THRESHOLDS.length; i++) {
    if (xp >= MASTERY_THRESHOLDS[i]!) level = i + 1;
  }
  return level;
}

export function masteryNextThreshold(level: number): number | null {
  if (level >= MASTERY_THRESHOLDS.length) return null;
  return MASTERY_THRESHOLDS[level]!;
}

/** Each mastery level above 1 grants +2.5% PVE damage for that weapon family (max +10%). */
export function masteryBonusMul(level: number): number {
  return 1 + Math.max(0, Math.min(5, level) - 1) * 0.025;
}

export function grantMastery(
  state: Pick<ProgressionState, 'mastery'>,
  kitId: string,
  damageDealt: number,
  kills: number,
): { family: WeaponFamily; xp: number; level: number; leveled: boolean } {
  const family = weaponFamily(kitId);
  const before = masteryLevel(state.mastery[family] ?? 0);
  const xp = Math.max(10, Math.round(damageDealt * 0.5 + kills * 25));
  state.mastery[family] = (state.mastery[family] ?? 0) + xp;
  const after = masteryLevel(state.mastery[family]!);
  return { family, xp, level: after, leveled: after > before };
}

/* ---------------- armor durability ---------------- */

const ARMOR_MAX_DURABILITY: Record<string, number> = {
  unarmored: 0,
  gambeson: 90,
  mail: 130,
  duelist_garb: 80,
  plate: 170,
  oath_plate: 240,
};

export function armorMaxDurability(id: string): number {
  return ARMOR_MAX_DURABILITY[id] ?? 0;
}

export function armorDurabilityOf(
  state: Pick<ProgressionState, 'armorDurability'>,
  id: string,
): number {
  const max = armorMaxDurability(id);
  if (max <= 0) return 0;
  const cur = state.armorDurability[id];
  return Math.max(0, Math.min(max, cur ?? max));
}

/**
 * Below 40% durability the armor's damage multipliers blend toward 1.0;
 * at 0 durability it is fully broken and its special mods are disabled.
 */
export function effectiveArmorProfile(base: ArmorProfile, durability: number): ArmorProfile {
  const max = armorMaxDurability(base.id);
  if (max <= 0) return base;
  const ratio = Math.max(0, Math.min(1, durability / max));
  if (ratio >= 0.4) return base;
  const t = Math.min(1, (0.4 - ratio) / 0.4);
  const blend = (m: number) => 1 + (m - 1) * (1 - t);
  const regions = {} as ArmorProfile['regions'];
  for (const region of ['head', 'torso', 'arms', 'legs'] as const) {
    const src = base.regions[region];
    regions[region] = {
      slash: blend(src.slash),
      pierce: blend(src.pierce),
      blunt: blend(src.blunt),
    };
  }
  return {
    ...base,
    regions,
    ...(ratio <= 0 ? { mods: undefined } : base.mods ? { mods: base.mods } : {}),
  };
}

export function armorWearLoss(damageTaken: number): number {
  return damageTaken > 0 ? Math.max(1, Math.round(damageTaken * 0.2)) : 0;
}

export function applyArmorWear(
  state: Pick<ProgressionState, 'armorDurability'>,
  armorId: string,
  damageTaken: number,
): void {
  const max = armorMaxDurability(armorId);
  if (max <= 0 || damageTaken <= 0) return;
  const cur = state.armorDurability[armorId] ?? max;
  state.armorDurability[armorId] = Math.max(0, cur - armorWearLoss(damageTaken));
}

export function armorRepairCost(
  state: Pick<ProgressionState, 'armorDurability'>,
  armorIds: readonly string[],
): number {
  let missing = 0;
  for (const id of armorIds) {
    const max = armorMaxDurability(id);
    if (!max) continue;
    missing += max - armorDurabilityOf(state, id);
  }
  return Math.ceil(missing / 10);
}

export function repairAllArmor(
  state: Pick<ProgressionState, 'gold' | 'armorDurability'>,
  armorIds: readonly string[],
): { ok: boolean; cost: number } {
  const cost = armorRepairCost(state, armorIds);
  if (cost <= 0) return { ok: true, cost: 0 };
  if (state.gold < cost) return { ok: false, cost };
  state.gold -= cost;
  for (const id of armorIds) {
    const max = armorMaxDurability(id);
    if (max > 0) state.armorDurability[id] = max;
  }
  return { ok: true, cost };
}

/* ---------------- perks & loadout ---------------- */

export function isPerkUnlocked(
  perk: PerkDef,
  state: Pick<ProgressionState, 'flags' | 'mastery' | 'stats'>,
): boolean {
  const u = perk.unlock;
  if (u.kind === 'flag') return state.flags[u.flag];
  if (u.kind === 'anyFlag') return u.flags.some((f) => state.flags[f]);
  if (u.kind === 'mastery') return masteryLevel(state.mastery[u.family] ?? 0) >= u.level;
  return state.stats.trialsWon >= u.count;
}

export function resolvePerkMods(perkIds: readonly string[]): GearMods {
  let acc: GearMods = {};
  for (const id of perkIds) {
    const perk = PERKS.find((p) => p.id === id);
    if (!perk) continue;
    acc = combineGearMods({ mods: acc }, { mods: perk.mods });
  }
  return acc;
}

export function playerExtraMods(
  kitId: string,
  mastery: Record<string, number>,
  perkIds: readonly string[],
): GearMods {
  const perkMods = resolvePerkMods(perkIds);
  const family = weaponFamily(kitId);
  const level = masteryLevel(mastery[family] ?? 0);
  return {
    ...perkMods,
    damageMul: (perkMods.damageMul ?? 1) * masteryBonusMul(level),
  };
}

export function playerEffectiveMods(
  kitId: string,
  armorId: string,
  kit: WeaponKitDef | undefined,
  armor: ArmorProfile | undefined,
  durability: number,
  perkIds: readonly string[],
  mastery: Record<string, number>,
): ResolvedGearMods {
  const effArmor = armor ? effectiveArmorProfile(armor, durability) : undefined;
  const base = combineGearMods(kit, effArmor);
  return combineGearMods(
    { mods: base },
    { mods: playerExtraMods(kitId, mastery, perkIds) },
  );
}

export function bandageHealAmount(maxHp: number): number {
  return Math.max(1, Math.round(maxHp * BANDAGE_HEAL_RATIO));
}
