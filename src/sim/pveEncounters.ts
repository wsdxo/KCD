import { aiConfigFromPreset, type DuelAIConfig } from './ai.ts';
import { PVE_PROFILE } from './pveProfile.ts';

export type EncounterKind = 'camp' | 'trial' | 'patrol' | 'bounty';

export type EnemyAffixId = 'bulwark' | 'bloodthirsty' | 'swift';

export interface EnemyAffixDef {
  id: EnemyAffixId;
  name: string;
  description: string;
  hpMul: number;
  damageMul: number;
  moveSpeedMul: number;
  lifestealPct: number;
  ai: Partial<DuelAIConfig>;
}

/** Elite affixes only change numbers/tendencies; attack windups stay untouched. */
export const ENEMY_AFFIXES: Record<EnemyAffixId, EnemyAffixDef> = {
  bulwark: {
    id: 'bulwark',
    name: '铁壁',
    description: '举盾更稳、移动更慢、生命更高；出招前摇不变。',
    hpMul: 1.2,
    damageMul: 1,
    moveSpeedMul: 0.84,
    lifestealPct: 0,
    ai: { aggression: 0.26, guardSkill: 0.62 },
  },
  bloodthirsty: {
    id: 'bloodthirsty',
    name: '嗜血',
    description: '命中回复生命，进攻更积极；出招前摇不变。',
    hpMul: 1,
    damageMul: 1.05,
    moveSpeedMul: 1,
    lifestealPct: 0.12,
    ai: { aggression: 0.52 },
  },
  swift: {
    id: 'swift',
    name: '迅捷',
    description: '移动更快、反应更短，更频繁换位；出招前摇不变。',
    hpMul: 1,
    damageMul: 1,
    moveSpeedMul: 1.14,
    lifestealPct: 0,
    ai: { aggression: 0.44, reactionTicks: 13 },
  },
};

export interface EnemySpec {
  name: string;
  baseKit: string;
  armor: string;
  hpIndex: 0 | 1;
  affix?: EnemyAffixId;
}

export interface WaveSpec {
  title: string;
  sub: string;
  enemies: [EnemySpec, EnemySpec];
}

export interface EncounterCarry {
  hp: number;
  stamina: number;
  maxHp: number;
  maxStamina: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  armorId: string;
  kitId: string;
}

export const CAPTAIN_HP_MUL = 1.25;

export function enemyAffixDef(affix?: EnemyAffixId): EnemyAffixDef | null {
  return affix ? ENEMY_AFFIXES[affix] : null;
}

export function enemyDisplayName(spec: EnemySpec): string {
  const affix = enemyAffixDef(spec.affix);
  return affix ? `${spec.name} · ${affix.name}` : spec.name;
}

const PATROL_ROTATION: readonly WaveSpec[] = [
  {
    title: '林道巡逻队 · 弩盾队',
    sub: '迅捷弩手更快换位 · 铁壁盾卫举盾更稳 · Tab 切换目标',
    enemies: [
      { name: '巡逻 · 弩手', baseKit: 'crossbow', armor: 'gambeson', hpIndex: 0, affix: 'swift' },
      { name: '巡逻 · 盾卫', baseKit: 'maceshield_bulwark', armor: 'mail', hpIndex: 1, affix: 'bulwark' },
    ],
  },
  {
    title: '林道巡逻队 · 剑斧队',
    sub: '迅捷剑客贴身快攻 · 嗜血斧手命中回血 · Tab 切换目标',
    enemies: [
      { name: '巡逻 · 剑客', baseKit: 'sword_riposte', armor: 'gambeson', hpIndex: 0, affix: 'swift' },
      { name: '巡逻 · 斧手', baseKit: 'axe', armor: 'mail', hpIndex: 1, affix: 'bloodthirsty' },
    ],
  },
  {
    title: '林道巡逻队 · 弩斧队',
    sub: '迅捷弩手远程压制 · 嗜血斧手重斩回血 · Tab 切换目标',
    enemies: [
      { name: '巡逻 · 弩手', baseKit: 'crossbow', armor: 'gambeson', hpIndex: 0, affix: 'swift' },
      { name: '巡逻 · 斧手', baseKit: 'axe', armor: 'mail', hpIndex: 1, affix: 'bloodthirsty' },
    ],
  },
];

/** Pure encounter definitions. Callers resolve unknown editor kits/armors at the boundary. */
export function buildEncounterWaves(kind: EncounterKind, campName: string, variant = 0): WaveSpec[] {
  if (kind === 'camp') {
    return [
      {
        title: campName,
        sub: '击败所有敌人 · Tab 切换目标',
        enemies: [
          { name: '土匪 · 长刀手', baseKit: 'longsword', armor: 'gambeson', hpIndex: 0 },
          { name: '土匪 · 锤盾卫', baseKit: 'maceshield', armor: 'gambeson', hpIndex: 1 },
        ],
      },
    ];
  }
  if (kind === 'patrol') {
    const idx = Math.abs(Math.trunc(variant)) % PATROL_ROTATION.length;
    return [PATROL_ROTATION[idx]!];
  }
  if (kind === 'bounty') {
    return [
      {
        title: '悬赏 · 流亡队长',
        sub: '铁壁盾卫护阵 · 嗜血队长半血狂暴 · Tab 切换目标',
        enemies: [
          { name: '悬赏 · 铁壁盾卫', baseKit: 'maceshield_bulwark', armor: 'plate', hpIndex: 1, affix: 'bulwark' },
          { name: '悬赏 · 流亡队长', baseKit: 'axe', armor: 'plate', hpIndex: 1, affix: 'bloodthirsty' },
        ],
      },
    ];
  }
  return [
    {
      title: '营地试炼 · 第一波',
      sub: '迅捷剑客与铁壁盾卫 · 数值随装备提升 · 出招前摇不变',
      enemies: [
        { name: '流亡 · 迅剑客', baseKit: 'sword_riposte', armor: 'gambeson', hpIndex: 0, affix: 'swift' },
        { name: '流亡 · 壁垒盾卫', baseKit: 'maceshield_bulwark', armor: 'mail', hpIndex: 1, affix: 'bulwark' },
      ],
    },
    {
      title: '营地试炼 · 第二波',
      sub: '队长半血狂暴 · 迅捷弩手远程狙击 · 嗜血队长命中回血',
      enemies: [
        { name: '流亡 · 林道弩手', baseKit: 'crossbow', armor: 'gambeson', hpIndex: 0, affix: 'swift' },
        { name: '流亡 · 队长', baseKit: 'axe', armor: 'plate', hpIndex: 1, affix: 'bloodthirsty' },
      ],
    },
  ];
}

export function enemyAIConfig(
  owner: 'p2' | 'p3',
  baseKit: string,
  isCaptain = false,
  enraged = false,
  affix?: EnemyAffixId,
): DuelAIConfig {
  const withAffix = (cfg: DuelAIConfig): DuelAIConfig => {
    const def = enemyAffixDef(affix);
    return def ? { ...cfg, ...def.ai } : cfg;
  };
  if (baseKit === 'crossbow') {
    return withAffix({
      ...aiConfigFromPreset('adept', owner === 'p2' ? 31 : 37),
      aggression: 0.38,
      guardSkill: 0.2,
      parrySkill: 0,
      dodgeSkill: 0.35,
      guardBreakSkill: 0,
      feintSkill: 0,
      comboSkill: 0,
      reactionTicks: 18,
    });
  }
  if (isCaptain) {
    return withAffix(enraged
      ? {
          ...aiConfigFromPreset('master', 43),
          aggression: 0.72,
          guardSkill: 0.7,
          parrySkill: 0.1,
          dodgeSkill: 0.08,
          guardBreakSkill: 0.18,
          feintSkill: 0,
          comboSkill: 0.32,
          reactionTicks: 16,
        }
      : {
          ...aiConfigFromPreset('adept', 41),
          aggression: 0.46,
          guardSkill: 0.68,
          parrySkill: 0.08,
          dodgeSkill: 0.06,
          guardBreakSkill: 0.1,
          feintSkill: 0,
          comboSkill: 0.18,
          reactionTicks: 17,
        });
  }
  return withAffix({ ...PVE_PROFILE.ai[owner] });
}
