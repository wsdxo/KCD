import { aiConfigFromPreset, type DuelAIConfig } from './ai.ts';
import { PVE_PROFILE } from './pveProfile.ts';

export type EncounterKind = 'camp' | 'trial' | 'patrol';

export interface EnemySpec {
  name: string;
  baseKit: string;
  armor: string;
  hpIndex: 0 | 1;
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

/** Pure encounter definitions. Callers resolve unknown editor kits/armors at the boundary. */
export function buildEncounterWaves(kind: EncounterKind, campName: string): WaveSpec[] {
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
    return [
      {
        title: '林道巡逻队',
        sub: '巡逻队已进入战斗 · Tab 切换目标',
        enemies: [
          { name: '巡逻 · 弩手', baseKit: 'crossbow', armor: 'gambeson', hpIndex: 0 },
          { name: '巡逻 · 盾卫', baseKit: 'maceshield_bulwark', armor: 'mail', hpIndex: 1 },
        ],
      },
    ];
  }
  return [
    {
      title: '营地试炼 · 第一波',
      sub: '击败两名流亡守卫 · 数值随装备提升',
      enemies: [
        { name: '流亡 · 迅剑客', baseKit: 'sword_riposte', armor: 'gambeson', hpIndex: 0 },
        { name: '流亡 · 壁垒盾卫', baseKit: 'maceshield_bulwark', armor: 'mail', hpIndex: 1 },
      ],
    },
    {
      title: '营地试炼 · 第二波',
      sub: '队长半血进入二阶段 · 弩手远程狙击',
      enemies: [
        { name: '流亡 · 林道弩手', baseKit: 'crossbow', armor: 'gambeson', hpIndex: 0 },
        { name: '流亡 · 队长', baseKit: 'axe', armor: 'plate', hpIndex: 1 },
      ],
    },
  ];
}

export function enemyAIConfig(
  owner: 'p2' | 'p3',
  baseKit: string,
  isCaptain = false,
  enraged = false,
): DuelAIConfig {
  if (baseKit === 'crossbow') {
    return {
      ...aiConfigFromPreset('adept', owner === 'p2' ? 31 : 37),
      aggression: 0.38,
      guardSkill: 0.2,
      parrySkill: 0,
      dodgeSkill: 0.35,
      guardBreakSkill: 0,
      feintSkill: 0,
      comboSkill: 0,
      reactionTicks: 18,
    };
  }
  if (isCaptain) {
    return enraged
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
        };
  }
  return { ...PVE_PROFILE.ai[owner] };
}
