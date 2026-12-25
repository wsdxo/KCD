import type { Vec2 } from '../core/vec2.ts';

export type PropKind = 'crate' | 'barrel' | 'barricade' | 'trainingDummy';
export type PropMaterial = 'wood' | 'iron' | 'straw';

export interface PropMaterialDef {
  /** HP damage per N·s of impact impulse. */
  damagePerImpulse: number;
  /** Fraction of impact passed to nearby props in a chain reaction. */
  chainTransfer: number;
}

export const PROP_MATERIALS: Record<PropMaterial, PropMaterialDef> = {
  wood: { damagePerImpulse: 0.12, chainTransfer: 0.35 },
  iron: { damagePerImpulse: 0.08, chainTransfer: 0.2 },
  straw: { damagePerImpulse: 0.18, chainTransfer: 0.25 },
};

export interface FixedLootEntry {
  itemId: string;
  count: number;
}

export interface DestructibleSpec {
  id: string;
  kind: PropKind;
  pos: Vec2;
  radius: number;
  height?: number;
  hp: number;
  mass: number;
  material: PropMaterial;
  fixedLoot: readonly FixedLootEntry[];
  canChain: boolean;
  /** Client-only visual variation seed; never affects authoritative results. */
  visualSeed: number;
}

export interface DestructibleState {
  id: string;
  kind: PropKind;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  mass: number;
  material: PropMaterial;
  fixedLoot: FixedLootEntry[];
  canChain: boolean;
  visualSeed: number;
  alive: boolean;
}

/** Training yard props: deterministic placement, no random loot. */
export const TRAINING_PROPS: readonly DestructibleSpec[] = [
  {
    id: 'training_crate',
    kind: 'crate',
    pos: { x: 0.2, z: 3.9 },
    radius: 0.65,
    height: 1.1,
    hp: 90,
    mass: 32,
    material: 'wood',
    fixedLoot: [],
    canChain: true,
    visualSeed: 11,
  },
  {
    id: 'training_barrel',
    kind: 'barrel',
    pos: { x: -3.6, z: 2.4 },
    radius: 0.55,
    height: 1.2,
    hp: 70,
    mass: 28,
    material: 'wood',
    fixedLoot: [],
    canChain: true,
    visualSeed: 23,
  },
];

export function propMaterialDef(material: PropMaterial): PropMaterialDef {
  return PROP_MATERIALS[material];
}
