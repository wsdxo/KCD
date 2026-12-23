import type { LockGraphPuzzleDef } from './types.ts';

export interface WaitEdge {
  waiter: string;
  holder: string;
  resource: string;
}

export interface DeadlockResolution {
  solved: boolean;
  remaining: string[];
  completionOrder: string[];
}

/** Build wait-for edges waiter -> current holder of the wanted resource. */
export function buildWaitForEdges(def: LockGraphPuzzleDef): WaitEdge[] {
  const holderByResource = new Map<string, string>();
  for (const a of def.agents) {
    if (a.holds) holderByResource.set(a.holds, a.id);
  }
  const edges: WaitEdge[] = [];
  for (const a of def.agents) {
    if (!a.wants) continue;
    const holder = holderByResource.get(a.wants);
    if (holder) edges.push({ waiter: a.id, holder, resource: a.wants });
  }
  return edges;
}

/** Find elementary cycles in the wait-for graph, canonicalized by smallest agent id. */
export function findDeadlockCycles(def: LockGraphPuzzleDef): string[][] {
  const edges = buildWaitForEdges(def);
  const adj = new Map<string, string[]>();
  for (const a of def.agents) adj.set(a.id, []);
  for (const e of edges) adj.get(e.waiter)!.push(e.holder);

  const seen = new Set<string>();
  const cycles: string[][] = [];
  const ids = def.agents.map((a) => a.id).sort();

  for (const start of ids) {
    const stack: string[] = [];
    const inStack = new Set<string>();
    const dfs = (node: string): void => {
      stack.push(node);
      inStack.add(node);
      for (const next of adj.get(node) ?? []) {
        if (next === start) {
          const cycle = [...stack];
          const min = [...cycle].sort()[0]!;
          const minIdx = cycle.indexOf(min);
          const rotated = [...cycle.slice(minIdx), ...cycle.slice(0, minIdx)];
          const key = rotated.join('>');
          if (!seen.has(key)) {
            seen.add(key);
            cycles.push(rotated);
          }
        } else if (!inStack.has(next) && next > start) {
          dfs(next);
        }
      }
      stack.pop();
      inStack.delete(node);
    };
    dfs(start);
  }
  return cycles;
}

export function isDeadlocked(def: LockGraphPuzzleDef): boolean {
  return findDeadlockCycles(def).length > 0;
}

/**
 * Simulate releasing (aborting) a set of agents. When a release frees a resource,
 * any agent whose wanted resource is free can finish and release its own resource;
 * repeat until no more progress is possible.
 */
export function resolveDeadlock(
  def: LockGraphPuzzleDef,
  releaseIds: readonly string[],
): DeadlockResolution {
  const agents = new Map(def.agents.map((a) => [a.id, a]));
  for (const id of releaseIds) {
    if (!agents.has(id)) throw new Error(`Unknown agent '${id}'`);
    agents.delete(id);
  }

  const completionOrder: string[] = [];
  let progress = true;
  while (progress) {
    progress = false;
    const held = new Set<string>();
    for (const a of agents.values()) held.add(a.holds);

    for (const a of [...agents.values()]) {
      if (!agents.has(a.id)) continue;
      const wantedIsFree = a.wants == null || !held.has(a.wants);
      if (!wantedIsFree) continue;
      agents.delete(a.id);
      completionOrder.push(a.id);
      progress = true;
    }
  }

  return {
    solved: agents.size === 0,
    remaining: [...agents.keys()].sort(),
    completionOrder,
  };
}

/** All minimum-size release sets that resolve the deadlock. */
export function findMinimumReleaseSets(def: LockGraphPuzzleDef): string[][] {
  const ids = def.agents.map((a) => a.id).sort();
  if (ids.length > 20) throw new Error('Too many agents for exhaustive minimum release search');
  const n = ids.length;
  let bestSize = Number.POSITIVE_INFINITY;
  let results: string[][] = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    const size = popcount(mask);
    if (size > bestSize) continue;
    const release = ids.filter((_, i) => ((mask >> i) & 1) === 1);
    if (!resolveDeadlock(def, release).solved) continue;
    if (size < bestSize) {
      bestSize = size;
      results = [release];
    } else {
      results.push(release);
    }
  }
  return results;
}

function popcount(v: number): number {
  let c = 0;
  while (v) {
    v &= v - 1;
    c += 1;
  }
  return c;
}

export function validateLockGraphPuzzle(def: LockGraphPuzzleDef): string[] {
  const errors: string[] = [];
  const agentIds = new Set<string>();
  const held = new Set<string>();
  for (const a of def.agents) {
    if (agentIds.has(a.id)) errors.push(`lock '${def.id}': duplicate agent '${a.id}'`);
    agentIds.add(a.id);
    if (!a.holds) errors.push(`lock '${def.id}': agent '${a.id}' must hold a resource`);
    if (held.has(a.holds)) errors.push(`lock '${def.id}': resource '${a.holds}' held by multiple agents`);
    held.add(a.holds);
  }
  for (const a of def.agents) {
    if (a.wants && a.wants === a.holds) {
      errors.push(`lock '${def.id}': agent '${a.id}' wants its own resource`);
    }
  }
  return errors;
}
