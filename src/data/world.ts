export type PoiKind = 'village' | 'camp' | 'abbey' | 'beacon' | 'arena';

export interface PoiDef {
  id: string;
  name: string;
  subtitle: string;
  kind: PoiKind;
  /** World XZ position (Y is always 0 for gameplay). */
  pos: { x: number; z: number };
  radius: number;
  color: number;
  description: string;
}

export type InteractableKind =
  | 'notice'
  | 'clock'
  | 'armory'
  | 'fire'
  | 'camp'
  | 'locks'
  | 'library'
  | 'beacon'
  | 'arena'
  | 'index'
  | 'eagle'
  | 'puppet'
  | 'oracle';

export interface InteractableDef {
  id: string;
  poiId: string;
  kind: InteractableKind;
  label: string;
  prompt: string;
  /** Offset from the owning POI's position. */
  offset: { x: number; z: number };
  radius: number;
}

export interface WorldLayoutDef {
  version: number;
  radius: number;
  playerStart: { x: number; z: number };
  pois: PoiDef[];
  interactables: InteractableDef[];
}

export const DEFAULT_WORLD_LAYOUT: WorldLayoutDef = {
  version: 1,
  radius: 74,
  playerStart: { x: -28.5, z: -14.5 },
  pois: [
    {
      id: 'village',
      name: '边陲村庄 · 灰栎村',
      subtitle: 'Greyoak Hamlet',
      kind: 'village',
      pos: { x: -34, z: -24 },
      radius: 12,
      color: 0xd8a84a,
      description: '七印修会与司钟卫共同照看的边陲村庄。告示板、钟楼地窖、军械架与篝火都在这里。',
    },
    {
      id: 'camp',
      name: '森林土匪营地',
      subtitle: 'Bandit Camp',
      kind: 'camp',
      pos: { x: 18, z: -30 },
      radius: 10,
      color: 0xb84a3a,
      description: '断线者占据的旧伐木营地，营帐之间藏有被夺走的「鉴律令」与一柄好盾。',
    },
    {
      id: 'abbey',
      name: '废弃修道院 · 七印回廊',
      subtitle: 'Abbey of Seven Seals',
      kind: 'abbey',
      pos: { x: 34, z: 14 },
      radius: 12,
      color: 0xa08de0,
      description: '钟声早已停歇的修道院。回廊里的七位执事仍守着各自的锁与等待；侧室留存旧书与手稿。',
    },
    {
      id: 'beacon',
      name: '山脊烽火台',
      subtitle: 'Ridge Beacon',
      kind: 'beacon',
      pos: { x: -28, z: 30 },
      radius: 8,
      color: 0xe08a4a,
      description: '连接三座烽燧的旧台。军情会被丢信、迟信与重信，必须按《烽火十二律》配置回执与去重。',
    },
    {
      id: 'arena',
      name: '旧竞技场 · 鉴律场',
      subtitle: 'The Proving Grounds',
      kind: 'arena',
      pos: { x: 2, z: 46 },
      radius: 10,
      color: 0x7ac0d8,
      description: '司钟卫维护的校准沙盒。出示鉴律令与修会盖印后，可进入训练场或参与镜厅决斗。',
    },
  ],
  interactables: [
    {
      id: 'village.notice',
      poiId: 'village',
      kind: 'notice',
      label: '告示板',
      prompt: '查看告示板',
      offset: { x: 5.5, z: 9.5 },
      radius: 2.4,
    },
    {
      id: 'village.clock',
      poiId: 'village',
      kind: 'clock',
      label: '钟楼地窖',
      prompt: '检查符文闸',
      offset: { x: -7, z: -2 },
      radius: 2.6,
    },
    {
      id: 'village.armory',
      poiId: 'village',
      kind: 'armory',
      label: '军械架',
      prompt: '更换武器与护甲',
      offset: { x: 2.5, z: 4 },
      radius: 2.3,
    },
    {
      id: 'village.fire',
      poiId: 'village',
      kind: 'fire',
      label: '村口篝火',
      prompt: '在锚点火旁休息 / 存档',
      offset: { x: 7, z: 2 },
      radius: 2.2,
    },
    {
      id: 'camp.challenge',
      poiId: 'camp',
      kind: 'camp',
      label: '营地火堆',
      prompt: '挑战土匪营地',
      offset: { x: 0, z: 4.5 },
      radius: 3.2,
    },
    {
      id: 'abbey.locks',
      poiId: 'abbey',
      kind: 'locks',
      label: '七锁回廊',
      prompt: '查看七位执事的等待',
      offset: { x: -4, z: -2 },
      radius: 2.8,
    },
    {
      id: 'abbey.library',
      poiId: 'abbey',
      kind: 'library',
      label: '旧书侧室',
      prompt: '翻阅旧书与手稿',
      offset: { x: 4, z: 4 },
      radius: 2.5,
    },
    {
      id: 'beacon.altar',
      poiId: 'beacon',
      kind: 'beacon',
      label: '烽火台',
      prompt: '检查烽火协议',
      offset: { x: 0, z: 0 },
      radius: 3.0,
    },
    {
      id: 'arena.gate',
      poiId: 'arena',
      kind: 'arena',
      label: '鉴律场大门',
      prompt: '进入鉴律场',
      offset: { x: 0, z: -4 },
      radius: 3.6,
    },
    {
      id: 'abbey.index',
      poiId: 'abbey',
      kind: 'index',
      label: '大索引书库',
      prompt: '进入大索引书库 · 索引之律',
      offset: { x: 8, z: 0 },
      radius: 2.4,
    },
    {
      id: 'abbey.oracle',
      poiId: 'abbey',
      kind: 'oracle',
      label: '多舌圣堂侧堂',
      prompt: '进入多舌圣堂 · 回声神谕',
      offset: { x: 0, z: 7 },
      radius: 2.4,
    },
    {
      id: 'beacon.eagle',
      poiId: 'beacon',
      kind: 'eagle',
      label: '观星台',
      prompt: '观星台 · 训鹰辨药',
      offset: { x: 4, z: 3 },
      radius: 2.4,
    },
    {
      id: 'arena.puppet',
      poiId: 'arena',
      kind: 'puppet',
      label: '习律傀儡试炼',
      prompt: '习律傀儡 · 奖励塑形',
      offset: { x: 5, z: 1 },
      radius: 2.4,
    },
  ],
};

export function interactableWorldPos(layout: WorldLayoutDef, it: InteractableDef): { x: number; z: number } {
  const poi = layout.pois.find((p) => p.id === it.poiId);
  if (!poi) return { x: it.offset.x, z: it.offset.z };
  return { x: poi.pos.x + it.offset.x, z: poi.pos.z + it.offset.z };
}
