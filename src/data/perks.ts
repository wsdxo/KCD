import type { GearMods } from './combatTypes.ts';
import type { WeaponFamily } from './gear.ts';

export type PerkFlag =
  | 'campCleared'
  | 'seal'
  | 'clockOpened'
  | 'beaconFixed'
  | 'arenaUnlocked';

export type PerkUnlock =
  | { kind: 'flag'; flag: PerkFlag }
  | { kind: 'anyFlag'; flags: readonly PerkFlag[] }
  | { kind: 'mastery'; family: WeaponFamily; level: number }
  | { kind: 'trials'; count: number };

export interface PerkDef {
  id: string;
  name: string;
  unlock: PerkUnlock;
  unlockText: string;
  summary: string;
  mods: GearMods;
}

export const MAX_EQUIPPED_PERKS = 2;

export const PERKS: readonly PerkDef[] = [
  {
    id: 'perk.iron_skin',
    name: '铁壁之躯',
    unlock: { kind: 'flag', flag: 'campCleared' },
    unlockText: '清剿林地土匪营地后解锁',
    summary: '最大生命 +20，每次受击固定减伤 +1。',
    mods: { maxHpBonus: 20, flatDamageReduction: 1 },
  },
  {
    id: 'perk.duelist',
    name: '决斗直觉',
    unlock: { kind: 'mastery', family: 'longsword', level: 2 },
    unlockText: '长剑系熟练度达到 Lv2 后解锁',
    summary: '弹反判定 +1 tick，弹反后反击伤害 ×1.15。',
    mods: { parryDetectBonus: 1, riposteDamageMul: 1.15 },
  },
  {
    id: 'perk.bulwark',
    name: '盾墙本能',
    unlock: { kind: 'mastery', family: 'maceshield', level: 2 },
    unlockText: '锤盾系熟练度达到 Lv2 后解锁',
    summary: '格挡耗体与削血 ×0.85，最大生命 +10。',
    mods: { blockCostTakenMul: 0.85, chipTakenMul: 0.85, maxHpBonus: 10 },
  },
  {
    id: 'perk.spear_dance',
    name: '枪术步伐',
    unlock: { kind: 'mastery', family: 'spear', level: 2 },
    unlockText: '长枪系熟练度达到 Lv2 后解锁',
    summary: '轻击伤害 ×1.08，移速 ×1.05，闪避无敌帧 +1。',
    mods: { lightDamageMul: 1.08, moveSpeedMul: 1.05, dodgeIframesBonus: 1 },
  },
  {
    id: 'perk.axe_cleave',
    name: '斧劈专精',
    unlock: { kind: 'mastery', family: 'axe', level: 2 },
    unlockText: '战斧系熟练度达到 Lv2 后解锁',
    summary: '重击伤害 ×1.12，破防体力伤害 ×1.15。',
    mods: { heavyDamageMul: 1.12, guardBreakMul: 1.15 },
  },
  {
    id: 'perk.bloodthirst',
    name: '嗜血',
    unlock: { kind: 'trials', count: 1 },
    unlockText: '通关任意一次营地试炼后解锁',
    summary: '命中造成生命伤害时额外吸血 8%。',
    mods: { lifestealPct: 0.08 },
  },
  {
    id: 'perk.field_medic',
    name: '战地救护',
    unlock: { kind: 'anyFlag', flags: ['clockOpened', 'beaconFixed'] },
    unlockText: '修复钟楼地窖或山脊烽火台后解锁',
    summary: '生命回复 +1/秒，最大生命 +10。',
    mods: { hpRegenPerSec: 1, maxHpBonus: 10 },
  },
];

export function findPerk(id: string): PerkDef | undefined {
  return PERKS.find((p) => p.id === id);
}
