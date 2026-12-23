import type { AbilityDef, ActionDef, ParryDef } from './combatTypes.ts';

export const COMMON_GUARD_BREAK_ACTION: ActionDef = {
  id: 'common.guard_break',
  category: 'guardBreak',
  startup: 11,
  active: 2,
  recovery: 22,
  hitTicks: [11],
  guard: {
    parryable: false,
    blockable: false,
    blockStaminaCost: 0,
    chipRatio: 0,
  },
  hitShape: { range: 2.0, arcDeg: 60 },
  hitStunTicks: 0,
  blockStunTicks: 0,
  knockback: 0,
  blockPushback: 0,
  guardBreak: {
    staminaDamage: 18,
    guardBrokenTicks: 42,
    staggerTicks: 20,
    pushback: 0.35,
  },
  windows: {},
  tags: ['Action.GuardBreak', 'Ability.Unblockable', 'Ability.NotParryable'],
  cues: [
    { tick: 2, key: 'swing.guardBreak' },
    { tick: 11, key: 'impact.guardBreak' },
  ],
};

export const COMMON_DODGE_ACTION: ActionDef = {
  id: 'common.dodge',
  category: 'dodge',
  startup: 0,
  active: 14,
  recovery: 8,
  hitTicks: [],
  hitStunTicks: 0,
  blockStunTicks: 0,
  knockback: 0,
  blockPushback: 0,
  dodge: { distance: 3.0, moveTicks: 14 },
  windows: { iframes: [0, 6] },
  tags: ['Action.Dodge', 'State.Invulnerable.Dodge'],
  cues: [
    { tick: 0, key: 'dodge.whoosh' },
    { tick: 14, key: 'dodge.recover' },
  ],
};

export const COMMON_ACTIONS: readonly ActionDef[] = [
  COMMON_GUARD_BREAK_ACTION,
  COMMON_DODGE_ACTION,
];

export const DEFAULT_PARRY: ParryDef = {
  detectPreTicks: 8,
  stateTicks: 10,
  recoveryTicks: 18,
  whiffStaminaCost: 10,
  successStaminaRefund: 15,
  riposteTicks: 24,
  attackerStunTicks: 32,
};

export function commonAbilities(prefix: string): AbilityDef[] {
  return [
    {
      id: `${prefix}.guard_break`,
      category: 'guardBreak',
      action: COMMON_GUARD_BREAK_ACTION.id,
      input: 'guardBreak',
      allowedLanes: 'any',
      cost: 16,
      cooldownTicks: 0,
      tags: ['Ability.GuardBreak', 'Ability.Unblockable'],
    },
    {
      id: `${prefix}.dodge`,
      category: 'dodge',
      action: COMMON_DODGE_ACTION.id,
      input: 'dodge',
      allowedLanes: 'any',
      cost: 16,
      cooldownTicks: 0,
      tags: ['Ability.Dodge'],
    },
  ];
}
