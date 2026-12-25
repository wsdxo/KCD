import type { CombatSim } from './combatSim.ts';
import type { EncounterCarry, EncounterKind } from './pveEncounters.ts';
import {
  applyArmorWear,
  armorDurabilityOf,
  armorMaxDurability,
  gearPower,
  grantMastery,
  type ProgressionFlags,
} from './progression.ts';

export interface EncounterProgress {
  gold: number;
  bandages: number;
  flags: ProgressionFlags & { token?: boolean };
  mastery: Record<string, number>;
  perks: string[];
  armorDurability: Record<string, number>;
  stats: { kills?: number; trialsWon: number };
}

export interface EncounterWaveStats {
  hp: number;
  maxHp: number;
  maxStamina: number;
  stamina: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
}

export interface EncounterTotals {
  damageDealt: number;
  damageTaken: number;
  kills: number;
}

export interface EncounterVictoryContext {
  kind: EncounterKind;
  kitId: string;
  armorId: string;
  resolvedKitId: string;
  resolvedArmorId: string;
  /** Number of elite-affixed enemies defeated across all waves of this encounter. */
  eliteAffixes?: number;
  totals: EncounterTotals;
}

export interface EncounterVictorySettlement {
  power: number;
  rewardGold: number;
  rewardBandages: number;
  eliteGold: number;
  mastery: ReturnType<typeof grantMastery>;
  armorMax: number;
  armorNow: number;
}

export const ELITE_GOLD_PER_AFFIX = 10;

export function readEncounterWaveStats(sim: CombatSim | null): EncounterWaveStats {
  const p1 = sim?.getCombatant('p1');
  return {
    hp: p1?.hp ?? 0,
    maxHp: p1?.maxHp ?? 1,
    stamina: p1?.stamina ?? 0,
    maxStamina: p1?.maxStamina ?? 1,
    damageDealt: p1?.stats.damageDealt ?? 0,
    damageTaken: p1?.stats.damageTaken ?? 0,
    kills: sim ? sim.state.combatants.filter((c) => c.team === 1 && !c.alive).length : 0,
  };
}

export function encounterTotals(
  carry: EncounterCarry | null,
  wave: EncounterWaveStats,
): EncounterTotals {
  return {
    damageDealt: (carry?.damageDealt ?? 0) + wave.damageDealt,
    damageTaken: (carry?.damageTaken ?? 0) + wave.damageTaken,
    kills: (carry?.kills ?? 0) + wave.kills,
  };
}

/** Player keeps 12% max HP and 15% max stamina as rest between waves, clamped to max. */
export function buildWaveCarry(
  carry: EncounterCarry | null,
  wave: EncounterWaveStats,
  armorId: string,
  kitId: string,
): EncounterCarry {
  const totals = encounterTotals(carry, wave);
  return {
    hp: Math.min(wave.maxHp, Math.round(wave.hp + wave.maxHp * 0.12)),
    stamina: Math.min(wave.maxStamina, Math.round(wave.stamina + wave.maxStamina * 0.15)),
    maxHp: wave.maxHp,
    maxStamina: wave.maxStamina,
    damageDealt: totals.damageDealt,
    damageTaken: totals.damageTaken,
    kills: totals.kills,
    armorId,
    kitId,
  };
}

/** Applies mode rewards, progression and armor wear, returning display-ready values. */
export function settleEncounterVictory(
  progress: EncounterProgress,
  ctx: EncounterVictoryContext,
): EncounterVictorySettlement {
  let rewardGold = 0;
  let rewardBandages = 0;
  if (ctx.kind === 'trial') {
    rewardGold = 60;
    rewardBandages = 2;
    progress.stats.trialsWon += 1;
  } else if (ctx.kind === 'patrol') {
    rewardGold = 25;
    rewardBandages = 1;
  } else if (ctx.kind === 'bounty') {
    rewardGold = 80;
    rewardBandages = 3;
  } else {
    progress.flags.campCleared = true;
    progress.flags.token = true;
    rewardGold = 45;
    rewardBandages = 2;
  }
  const eliteGold = Math.max(0, ctx.eliteAffixes ?? 0) * ELITE_GOLD_PER_AFFIX;
  progress.gold += rewardGold + eliteGold;
  progress.bandages += rewardBandages;
  progress.stats.kills = (progress.stats.kills ?? 0) + ctx.totals.kills;
  const mastery = grantMastery(
    progress,
    ctx.kitId,
    ctx.totals.damageDealt,
    ctx.totals.kills,
  );
  applyArmorWear(progress, ctx.armorId, ctx.totals.damageTaken);
  return {
    power: ctx.kind === 'camp' ? 1 : gearPower(ctx.resolvedKitId, ctx.resolvedArmorId),
    rewardGold,
    rewardBandages,
    eliteGold,
    mastery,
    armorMax: armorMaxDurability(ctx.armorId),
    armorNow: armorDurabilityOf(progress, ctx.armorId),
  };
}

export function cloneProgressSnapshot<T>(snapshot: T): T {
  return JSON.parse(JSON.stringify(snapshot)) as T;
}

/** Defeat rolls the persistent progress back to the snapshot captured at wave 0. */
export function restoreProgressSnapshot<T extends object>(target: T, snapshot: T): void {
  Object.assign(target, cloneProgressSnapshot(snapshot));
}
