import {
  PROP_MATERIALS,
  type DestructibleSpec,
  type DestructibleState,
  type FixedLootEntry,
} from '../data/destructibles.ts';

export interface PropDamageResult {
  damage: number;
  hpAfter: number;
  destroyed: boolean;
}

export function createDestructibleState(spec: DestructibleSpec): DestructibleState {
  if (!(spec.hp > 0)) throw new Error(`Destructible '${spec.id}' must have positive hp`);
  if (!(spec.radius > 0)) throw new Error(`Destructible '${spec.id}' must have positive radius`);
  return {
    id: spec.id,
    kind: spec.kind,
    pos: { x: spec.pos.x, z: spec.pos.z },
    radius: spec.radius,
    hp: spec.hp,
    maxHp: spec.hp,
    mass: spec.mass,
    material: spec.material,
    fixedLoot: spec.fixedLoot.map((entry) => ({ ...entry })),
    canChain: spec.canChain,
    visualSeed: spec.visualSeed,
    alive: true,
  };
}

export function createDestructibleStates(specs: readonly DestructibleSpec[]): DestructibleState[] {
  const ids = new Set<string>();
  return specs.map((spec) => {
    if (ids.has(spec.id)) throw new Error(`Duplicate destructible id: ${spec.id}`);
    ids.add(spec.id);
    return createDestructibleState(spec);
  });
}

/** Converts a hit impulse into deterministic material damage. */
export function applyPropImpulse(
  state: DestructibleState,
  impulse: number,
  materialTable = PROP_MATERIALS,
): PropDamageResult {
  if (!state.alive || impulse <= 0) {
    return { damage: 0, hpAfter: state.hp, destroyed: false };
  }
  const def = materialTable[state.material];
  const damage = Math.max(1, Math.round(impulse * def.damagePerImpulse));
  state.hp = Math.max(0, state.hp - damage);
  const destroyed = state.hp <= 0;
  if (destroyed) state.alive = false;
  return { damage, hpAfter: state.hp, destroyed };
}

export interface ChainTarget {
  propId: string;
  impulse: number;
}

/**
 * Deterministic chain reaction: nearby live props receive a distance-weighted
 * fraction of the impact. Caller enforces the maximum chain depth (2).
 */
export function chainImpulseTargets(
  source: DestructibleState,
  all: readonly DestructibleState[],
  sourceImpulse: number,
  radius = 2.0,
): ChainTarget[] {
  if (!source.canChain || sourceImpulse <= 0) return [];
  const def = PROP_MATERIALS[source.material];
  const transfer = sourceImpulse * def.chainTransfer;
  const out: ChainTarget[] = [];
  for (const other of all) {
    if (!other.alive || other.id === source.id) continue;
    const dx = other.pos.x - source.pos.x;
    const dz = other.pos.z - source.pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > radius + other.radius) continue;
    const falloff = Math.max(0.25, 1 - dist / (radius + other.radius));
    out.push({ propId: other.id, impulse: transfer * falloff });
  }
  out.sort((a, b) => a.propId.localeCompare(b.propId));
  return out;
}

export function copyLoot(loot: readonly FixedLootEntry[]): FixedLootEntry[] {
  return loot.map((entry) => ({ itemId: entry.itemId, count: entry.count }));
}
