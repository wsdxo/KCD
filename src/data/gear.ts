export type GearSlot = 'weapon' | 'armor';
export type GearTier = 1 | 2 | 3 | 4;
export type GearUnlock = 'start' | 'camp' | 'seal' | 'arena';

export interface GearMeta {
  slot: GearSlot;
  /** Equipment weight in kg, used by loadout/mobility/effective-mass rules. */
  weight: number;
  tier: GearTier;
  role: string;
  summary: string;
  mechanics: string[];
  unlock: GearUnlock;
}

export const TIER_LABEL: Record<GearTier, string> = {
  1: 'T1 初装',
  2: 'T2 精良',
  3: 'T3 重装',
  4: 'T4 七印毕业',
};

export const UNLOCK_LABEL: Record<GearUnlock, string> = {
  start: '初始可用',
  camp: '清剿林地土匪营地后解锁',
  seal: '取得修会盖印后解锁',
  arena: '进入旧竞技场（鉴律场）后解锁',
};

export function isGearUnlocked(
  unlock: GearUnlock,
  flags: { campCleared: boolean; seal: boolean; arenaUnlocked: boolean },
): boolean {
  if (unlock === 'start') return true;
  if (unlock === 'camp') return flags.campCleared;
  if (unlock === 'seal') return flags.seal;
  return flags.arenaUnlocked;
}

export const GEAR_META: Record<string, GearMeta> = {
  /* ---------------- weapons ---------------- */
  longsword: {
    slot: 'weapon',
    weight: 3.2,
    tier: 1,
    role: '均衡 · 入门',
    summary: '制式长剑：斩刺均衡，轻重击节奏标准，适合熟悉架势、格挡与弹反。',
    mechanics: [
      '无额外增减益，所有动作按标准时间轴运行',
      '轻击 0.15–0.17 秒，重击 0.30–0.37 秒',
      '可弹反、可连招；重击可佯攻',
    ],
    unlock: 'start',
  },
  maceshield: {
    slot: 'weapon',
    weight: 5.4,
    tier: 1,
    role: '轮椅 · 入门',
    summary: '旧锤盾：钝击克甲，重击带霸体，慢一点但容错高，是最简单的稳健流派起点。',
    mechanics: [
      '重击带霸体，不容易被轻击打断',
      '钝击对锁甲/板甲更有效，破防压力高',
      '动作偏慢，但没有复杂触发条件',
    ],
    unlock: 'start',
  },
  spear: {
    slot: 'weapon',
    weight: 3.6,
    tier: 1,
    role: '距离 · 技巧',
    summary: '长枪：攻击距离最远，穿刺伤害稳定，擅长用距离与节奏压制；近身缠斗较弱。',
    mechanics: [
      '攻击距离约 3.15–3.35m，比剑盾更远',
      '护甲穿透 15%，移速 ×1.03',
      '重击可佯攻并接续刺击连段',
    ],
    unlock: 'start',
  },
  sword_riposte: {
    slot: 'weapon',
    weight: 2.6,
    tier: 2,
    role: '技巧 · 弹反',
    summary: '决斗刺剑：单发偏低，但出手快、耗体低；弹反判定更宽，成功弹反后反击伤害大幅提高。',
    mechanics: [
      '轻击前摇 -2 tick、重击 -1 tick；耗体 -20% / -10%',
      '弹反判定 +2 tick，成功弹反返体力 +8',
      '弹反后 24 tick 内伤害 ×1.55',
      '轻击 ×0.75、重击 ×0.80，护甲穿透 20%',
      '格挡耗体 ×1.15，弹反落空耗体 ×1.2',
    ],
    unlock: 'camp',
  },
  maceshield_bulwark: {
    slot: 'weapon',
    weight: 7.2,
    tier: 2,
    role: '轮椅 · 稳健',
    summary: '壁垒锤盾：格挡极稳、削血很少，破防更强，命中还能吸血，适合不想背帧数的玩家。',
    mechanics: [
      '格挡体力消耗 ×0.65，格挡削血 ×0.50',
      '破防体力伤害 ×1.30，弹反判定 +1 tick',
      '轻击 ×1.05、重击 ×1.15，保留重击霸体',
      '命中回复 12% 所造成的生命伤害（吸血）',
      '移速 ×0.97，体力回复 ×1.05',
    ],
    unlock: 'camp',
  },
  axe: {
    slot: 'weapon',
    weight: 3.8,
    tier: 2,
    role: '重击 · 破防',
    summary: '裂甲战斧：挥砍伤害与破防很高，重击带霸体；较慢且格挡消耗偏高。',
    mechanics: [
      '轻击 ×1.05、重击 ×1.15，破防体力伤害 ×1.25',
      '重击带霸体，适合正面压破防',
      '格挡耗体 ×1.15、削血 ×1.10，移速 ×0.96',
    ],
    unlock: 'camp',
  },
  greatsword: {
    slot: 'weapon',
    weight: 6.4,
    tier: 3,
    role: '高风险 · 高收益',
    summary: '断律双手巨剑：单发伤害与破甲极高，慢刀命中就能重创敌人；但动作更慢、防守代价大，需要靠读招闪避或抢先打断。',
    mechanics: [
      '轻击 ×1.35、重击 ×1.75，护甲穿透 45%',
      '轻击前摇 +2 tick、重击 +4 tick，重击耗体 ×1.1',
      '格挡耗体 ×1.80、格挡削血 ×1.50',
      '弹反判定 -2 tick，弹反落空耗体 ×1.5，移速 ×0.93',
    ],
    unlock: 'seal',
  },
  spear_pike: {
    slot: 'weapon',
    weight: 4.8,
    tier: 3,
    role: '距离 · 压制',
    summary: '拒马长枪：攻击距离与穿刺进一步提升，前摇更短并可获得额外弹反返体。',
    mechanics: [
      '轻击 ×1.35、重击 ×1.50，护甲穿透 35%',
      '轻/重击前摇 -1 tick，格挡耗体 ×0.90',
      '弹反判定 +1 tick，弹反返体 +4，移速 ×1.04',
    ],
    unlock: 'seal',
  },
  oath_sword: {
    slot: 'weapon',
    weight: 3.0,
    tier: 4,
    role: '均衡 · 毕业',
    summary: '七印·誓约长剑：全属性高于制式长剑，格挡稳定、体力循环好，是最通用的毕业武器。',
    mechanics: [
      '轻击 ×1.40、重击 ×1.50，护甲穿透 20%',
      '格挡耗体 ×0.80、格挡削血 ×0.70',
      '弹反判定 +1 tick，返体力 +6，反击伤害 ×1.35',
      '前摇 -1 tick，体力回复 ×1.10',
    ],
    unlock: 'arena',
  },
  oath_riposte: {
    slot: 'weapon',
    weight: 2.4,
    tier: 4,
    role: '极限操作 · 弹反',
    summary: '七印·瞬光刺剑：极快的轻击与夸张的弹反反击，但格挡容错低，需要稳定弹反或闪避。',
    mechanics: [
      '轻击前摇 -3 tick、耗体 ×0.70；重击前摇 -2 tick、耗体 ×0.80',
      '弹反判定 +4 tick，成功弹反返体力 +14',
      '弹反后 24 tick 内伤害 ×2.00',
      '轻击 ×1.25、重击 ×1.30，护甲穿透 35%',
      '格挡耗体 ×1.25，移速 ×1.08',
    ],
    unlock: 'arena',
  },
  oath_bulwark: {
    slot: 'weapon',
    weight: 6.8,
    tier: 4,
    role: '轮椅 · 毕业',
    summary: '七印·不动壁垒：减伤、格挡、霸体和破防全部拉满，命中还大幅吸血，按 J/K 都能站撸通关。',
    mechanics: [
      '轻击 ×1.35、重击 ×1.65，护甲穿透 30%',
      '格挡耗体 ×0.45、格挡削血 ×0.25',
      '破防体力伤害 ×1.80，弹反判定 +2 tick',
      '命中回复 25% 所造成的生命伤害（吸血）',
      '体力回复 ×1.15，移速 ×0.95',
    ],
    unlock: 'arena',
  },
  oath_greatsword: {
    slot: 'weapon',
    weight: 6.0,
    tier: 4,
    role: '极限爆发 · 高风险',
    summary: '七印·断律巨剑：全游戏最高单发伤害与破甲，慢刀命中即可融化敌人；但防守脆弱，适合熟练后追求速杀。',
    mechanics: [
      '轻击 ×1.70、重击 ×2.25，护甲穿透 65%',
      '轻击前摇 +1 tick、重击 +3 tick，重击耗体 ×1.1',
      '格挡耗体 ×2.00，弹反判定 -2 tick',
      '弹反后伤害 ×1.50，移速 ×0.90，容错最低',
    ],
    unlock: 'arena',
  },
  oath_spear: {
    slot: 'weapon',
    weight: 4.6,
    tier: 4,
    role: '距离 · 毕业',
    summary: '七印·裁决长枪：远距离高穿刺与宽阔弹反窗口，用走位和枪距控制战场。',
    mechanics: [
      '轻击 ×1.65、重击 ×1.90，护甲穿透 50%',
      '轻/重击前摇再 -1 tick，格挡耗体 ×0.85',
      '弹反判定 +2 tick，弹反返体 +6，反击伤害 ×1.35',
      '移速 ×1.06',
    ],
    unlock: 'arena',
  },
  oath_axe: {
    slot: 'weapon',
    weight: 3.6,
    tier: 4,
    role: '重击 · 毕业',
    summary: '七印·裂律战斧：超重斩击、破防与霸体压制，慢刀命中即可撕开重甲；防守代价很高。',
    mechanics: [
      '轻击 ×1.45、重击 ×1.85，护甲穿透 60%',
      '破防体力伤害 ×1.80，重击前摇 -1 tick，保留重击霸体',
      '格挡耗体 ×1.50、削血 ×1.35，弹反判定 -2 tick',
      '移速 ×0.92，高风险重击流派',
    ],
    unlock: 'arena',
  },

  /* ---------------- armors ---------------- */
  unarmored: {
    slot: 'armor',
    weight: 1.0,
    tier: 1,
    role: '高风险 · 裸甲',
    summary: '无甲：没有任何防护，头颈与胸腹很容易吃满伤害和流血，适合完全靠闪避/弹反的极限玩家。',
    mechanics: [
      '头颈斩 ×1.25、刺 ×1.20、钝 ×1.15',
      '躯干/四肢无减伤，斩击命中即易触发流血',
      '无任何机动或体力惩罚',
    ],
    unlock: 'start',
  },
  gambeson: {
    slot: 'armor',
    weight: 4.0,
    tier: 1,
    role: '均衡 · 入门',
    summary: '棉甲：均衡的入门护甲，躯干和四肢开始有斩/刺减伤，但仍会被斩击撕开。',
    mechanics: [
      '躯干斩 ×0.85、刺 ×0.95、钝 ×1.00',
      '四肢斩 ×0.85、刺 ×0.90',
      '头颈防护较弱，仍会积累流血',
    ],
    unlock: 'start',
  },
  mail: {
    slot: 'armor',
    weight: 9.0,
    tier: 2,
    role: '稳健 · 中甲',
    summary: '锁甲：优秀的斩/刺防护，重甲之前的可靠选择；钝器仍能穿透。',
    mechanics: [
      '躯干斩 ×0.65、刺 ×0.85、钝 ×0.95',
      '四肢斩 ×0.70、刺 ×0.85',
      '移速 ×0.98，体力回复 ×0.96，生命回复 +0.5/秒',
    ],
    unlock: 'camp',
  },
  duelist_garb: {
    slot: 'armor',
    weight: 2.6,
    tier: 2,
    role: '操作 · 闪避',
    summary: '迅影轻装：牺牲头颈防护换取机动与闪避无敌帧，适合疾风连击、闪避反击流派。',
    mechanics: [
      '闪避无敌帧 +2 tick（0–8 tick）',
      '移速 ×1.12，体力回复 ×1.12',
      '格挡耗体 ×1.10（轻装不适合硬挡）',
      '躯干斩 ×0.92、刺 ×0.90；头颈防护仍然薄弱',
    ],
    unlock: 'camp',
  },
  plate: {
    slot: 'armor',
    weight: 15.0,
    tier: 3,
    role: '轮椅 · 重装',
    summary: '板甲：全身大幅减免斩/刺并持续恢复生命，配合锤盾可以硬吃快慢刀；代价是更慢的移动与体力恢复。',
    mechanics: [
      '躯干斩 ×0.50、刺 ×0.55、钝 ×1.00',
      '四肢斩 ×0.55、刺 ×0.55',
      '生命回复 +1.5/秒',
      '移速 ×0.93，体力回复 ×0.90',
    ],
    unlock: 'seal',
  },
  oath_plate: {
    slot: 'armor',
    weight: 18.0,
    tier: 4,
    role: '轮椅 · 毕业',
    summary: '七印·不动板甲：把硬抗做到极致的毕业重甲，固定减伤、额外生命、高额生命恢复与更低格挡消耗，几乎不需要操作。',
    mechanics: [
      '每次受击固定减伤 3（最低 1）',
      '最大生命 +30；格挡耗体 ×0.75、格挡削血 ×0.50',
      '生命回复 +4.0/秒（站撸核心续航）',
      '躯干斩 ×0.45、刺 ×0.50、钝 ×0.92',
      '闪避无敌帧 -1 tick，移速 ×0.90，体力回复 ×0.88',
    ],
    unlock: 'arena',
  },
};

export function gearMeta(id: string, slot: GearSlot): GearMeta {
  return (
    GEAR_META[id] ?? {
      slot,
      weight: slot === 'weapon' ? 3 : 4,
      tier: 1,
      role: '自定义装备',
      summary: '编辑器自定义装备。',
      mechanics: [],
      unlock: 'start',
    }
  );
}

export type WeaponFamily = 'longsword' | 'maceshield' | 'spear' | 'axe' | 'crossbow';

export const WEAPON_FAMILY_LABEL: Record<WeaponFamily, string> = {
  longsword: '长剑系',
  maceshield: '锤盾系',
  spear: '长枪系',
  axe: '战斧系',
  crossbow: '弩系',
};
