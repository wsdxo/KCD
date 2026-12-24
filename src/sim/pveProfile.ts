import { aiConfigFromPreset, type DuelAIConfig } from './ai.ts';
import type { PveWindupExtra } from './telegraph.ts';

export interface PveEnemyTuning {
  /** Base HP for [p2 长刀手, p3 锤盾卫]. Future progression scales these numbers. */
  hp: readonly [number, number];
  stamina: number;
  armor: 'unarmored' | 'kit';
  hpMul: number;
  damageMul: number;
}

export interface PveProfile {
  player: { hp: number; stamina: number };
  enemy: PveEnemyTuning;
  bleed: boolean;
  /** Extra startup ticks by tempo; light = 快刀, heavy = 慢刀. */
  windup: PveWindupExtra;
  ai: Record<'p2' | 'p3', DuelAIConfig>;
  token: { firstSwitchTick: number; switchBase: number; switchSpread: number };
}

function banditAI(seed: number, overrides: Partial<DuelAIConfig>): DuelAIConfig {
  return { ...aiConfigFromPreset('adept', seed), ...overrides };
}

/**
 * Single fixed PVE tuning, kept inside the band between the old easy and
 * standard presets. There is no selectable PVE difficulty: reaction windows
 * stay generous, light attacks read as fast blades and heavy attacks as slow
 * blades. Later equipment progression should raise enemy numbers through
 * resolvePveNumbers() without touching windup.
 */
export const PVE_PROFILE: PveProfile = {
  player: { hp: 160, stamina: 140 },
  enemy: {
    hp: [70, 80],
    stamina: 64,
    armor: 'kit',
    hpMul: 1,
    damageMul: 1,
  },
  bleed: true,
  // 快刀约 0.55–0.60 秒，慢刀约 0.77–0.87 秒，破防约 0.62 秒。
  windup: { light: 24, heavy: 28, guardBreak: 26 },
  ai: {
    p2: banditAI(11, {
      aggression: 0.32,
      guardSkill: 0.34,
      parrySkill: 0.01,
      dodgeSkill: 0,
      guardBreakSkill: 0,
      feintSkill: 0,
      comboSkill: 0.06,
      reactionTicks: 17,
    }),
    p3: banditAI(23, {
      aggression: 0.36,
      guardSkill: 0.42,
      parrySkill: 0.01,
      dodgeSkill: 0,
      guardBreakSkill: 0.02,
      feintSkill: 0,
      comboSkill: 0.08,
      reactionTicks: 18,
    }),
  },
  token: { firstSwitchTick: 135, switchBase: 165, switchSpread: 65 },
};

export interface PveNumericScale {
  /** 后续章节 / 装备成长带来的敌人生命倍率；不改变出招时间轴。 */
  enemyHp?: number;
  enemyStamina?: number;
  enemyDamage?: number;
}

/** Trial enemies scale numeric stats with average equipped gear tier (1..4). Timing never scales. */
export function pveTrialScale(gearPower: number): Required<PveNumericScale> {
  const p = Math.max(1, Math.min(4, gearPower));
  return {
    enemyHp: 1 + (p - 1) * 0.6,
    enemyStamina: 1 + (p - 1) * 0.35,
    enemyDamage: 1 + (p - 1) * 0.18,
  };
}

/** Overworld road patrol: slightly lighter than the camp trial, still scales with gear. */
export function pvePatrolScale(gearPower: number): Required<PveNumericScale> {
  const p = Math.max(1, Math.min(4, gearPower));
  return {
    enemyHp: 0.85 + (p - 1) * 0.45,
    enemyStamina: 0.85 + (p - 1) * 0.3,
    enemyDamage: 0.95 + (p - 1) * 0.14,
  };
}

export function resolvePveNumbers(
  profile: PveProfile = PVE_PROFILE,
  scale: PveNumericScale = {},
): { enemyHp: [number, number]; enemyStamina: number; enemyDamageMul: number } {
  const hpScale = profile.enemy.hpMul * (scale.enemyHp ?? 1);
  const staminaScale = scale.enemyStamina ?? 1;
  return {
    enemyHp: [
      Math.max(1, Math.round(profile.enemy.hp[0] * hpScale)),
      Math.max(1, Math.round(profile.enemy.hp[1] * hpScale)),
    ],
    enemyStamina: Math.max(1, Math.round(profile.enemy.stamina * staminaScale)),
    enemyDamageMul: profile.enemy.damageMul * (scale.enemyDamage ?? 1),
  };
}
