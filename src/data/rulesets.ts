import type { RulesetDef } from './combatTypes.ts';

const DUEL_BLEED = {
  enabled: true,
  thresholdSlashMultiplier: 0.85,
  intervalTicks: 30,
  pulses: 6,
  damagePerStackPerPulse: 2,
  maxStacks: 3,
} as const;

export const DUEL_RULESET: RulesetDef = {
  id: 'duel',
  name: '决斗规则',
  maxHp: 100,
  maxStamina: 100,
  moveSpeed: 4.2,
  exhaustedMoveFactor: 0.6,
  staminaRegenPerTick: 22 / 60,
  staminaRegenDelayTicks: 45,
  exhaustedTicks: 75,
  guardBrokenTicks: 42,
  feintExtraStaminaCost: 8,
  feintRecoveryTicks: 12,
  inputBufferTicks: 12,
  bodyRadius: 0.42,
  arenaRadius: 9,
  pvpLaunch: 'finisher',
  bleed: { ...DUEL_BLEED },
};

export const PVE_RULESET: RulesetDef = {
  ...DUEL_RULESET,
  id: 'pve',
  name: 'PVE 规则',
  // 营地首战比决斗更宽容：更高的生命/体力、更快的体力恢复、更慢且更少的流血。
  maxHp: 135,
  maxStamina: 125,
  staminaRegenPerTick: 0.5,
  staminaRegenDelayTicks: 32,
  pvpLaunch: 'full',
  bleed: { ...DUEL_BLEED, intervalTicks: 40, pulses: 3, maxStacks: 2 },
};
