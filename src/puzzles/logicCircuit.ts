import type { CircuitNodeDef, LogicCircuitPuzzleDef } from './types.ts';

function inputCount(node: CircuitNodeDef): number {
  switch (node.kind) {
    case 'INPUT':
    case 'CONST':
      return 0;
    case 'NOT':
      return 1;
    default:
      return 2;
  }
}

function applyGate(node: CircuitNodeDef, values: number[]): boolean {
  switch (node.kind) {
    case 'INPUT':
      return false;
    case 'CONST':
      return !!node.value;
    case 'NOT':
      return !values[0];
    case 'AND':
      return values.every((v) => v === 1);
    case 'OR':
      return values.some((v) => v === 1);
    case 'XOR':
      return values.reduce((acc, v) => acc ^ v, 0) === 1;
    case 'NAND':
      return !values.every((v) => v === 1);
    case 'NOR':
      return !values.some((v) => v === 1);
  }
}

export function evaluateLogicCircuit(
  def: LogicCircuitPuzzleDef,
  inputs: Readonly<Record<string, boolean>>,
): Record<string, boolean> {
  const byId = new Map(def.nodes.map((n) => [n.id, n]));
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();

  const evalNode = (id: string): boolean => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    const node = byId.get(id);
    if (!node) throw new Error(`Unknown circuit node '${id}'`);
    if (visiting.has(id)) throw new Error(`Circuit cycle detected at '${id}'`);
    visiting.add(id);

    let value: boolean;
    if (node.kind === 'INPUT') {
      if (!node.inputKey) throw new Error(`INPUT node '${id}' missing inputKey`);
      value = !!inputs[node.inputKey];
    } else if (node.kind === 'CONST') {
      value = !!node.value;
    } else {
      const ins = node.inputs ?? [];
      if (ins.length !== inputCount(node)) {
        throw new Error(`Gate '${id}' (${node.kind}) expects ${inputCount(node)} inputs, got ${ins.length}`);
      }
      const vals = ins.map((src) => (evalNode(src) ? 1 : 0));
      value = applyGate(node, vals);
    }

    visiting.delete(id);
    memo.set(id, value);
    return value;
  };

  for (const node of def.nodes) evalNode(node.id);
  return Object.fromEntries(memo);
}

export function isLogicCircuitSolution(
  def: LogicCircuitPuzzleDef,
  inputs: Readonly<Record<string, boolean>>,
): boolean {
  try {
    const values = evaluateLogicCircuit(def, inputs);
    return def.expectedOutputs.every((o) => values[o.node] === o.value);
  } catch {
    return false;
  }
}

/** Enumerate every input assignment that satisfies all expected outputs. */
export function solveLogicCircuit(def: LogicCircuitPuzzleDef): Record<string, boolean>[] {
  const keys = def.inputKeys;
  const total = 1 << keys.length;
  const out: Record<string, boolean>[] = [];
  for (let mask = 0; mask < total; mask++) {
    const inputs: Record<string, boolean> = {};
    keys.forEach((k, i) => {
      inputs[k] = ((mask >> i) & 1) === 1;
    });
    if (isLogicCircuitSolution(def, inputs)) out.push(inputs);
  }
  return out;
}

export function validateLogicCircuitPuzzle(def: LogicCircuitPuzzleDef): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const node of def.nodes) {
    if (ids.has(node.id)) errors.push(`logic '${def.id}': duplicate node '${node.id}'`);
    ids.add(node.id);
    if (node.kind === 'INPUT') {
      if (!node.inputKey || !def.inputKeys.includes(node.inputKey)) {
        errors.push(`logic '${def.id}': INPUT '${node.id}' has unknown inputKey`);
      }
    }
    if (node.kind !== 'INPUT' && node.kind !== 'CONST') {
      const need = inputCount(node);
      const have = node.inputs?.length ?? 0;
      if (have !== need) errors.push(`logic '${def.id}': gate '${node.id}' needs ${need} inputs, got ${have}`);
    }
  }
  for (const node of def.nodes) {
    for (const src of node.inputs ?? []) {
      if (!ids.has(src)) errors.push(`logic '${def.id}': node '${node.id}' references unknown '${src}'`);
    }
  }
  for (const out of def.expectedOutputs) {
    if (!ids.has(out.node)) errors.push(`logic '${def.id}': expected output references unknown '${out.node}'`);
  }
  try {
    evaluateLogicCircuit(def, Object.fromEntries(def.inputKeys.map((k) => [k, false])));
  } catch (e) {
    errors.push(`logic '${def.id}': ${(e as Error).message}`);
    return errors;
  }
  if (solveLogicCircuit(def).length === 0) {
    errors.push(`logic '${def.id}': puzzle has no satisfying input assignment`);
  }
  return errors;
}
