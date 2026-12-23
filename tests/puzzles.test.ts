import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEACON_PROTOCOL_PUZZLE,
  DEADLOCK_CLOISTER_PUZZLE,
  LOGIC_GATE_PUZZLE,
  MVP_PUZZLES,
  buildWaitForEdges,
  evaluateLogicCircuit,
  findDeadlockCycles,
  findMinimumReleaseSets,
  isDeadlocked,
  isLogicCircuitSolution,
  resolveDeadlock,
  simulateBeacon,
  solveLogicCircuit,
  validateBeaconPuzzle,
  validateLockGraphPuzzle,
  validateLogicCircuitPuzzle,
} from '../src/puzzles/index.ts';
import type { LogicCircuitPuzzleDef } from '../src/puzzles/index.ts';
import {
  CODEX_ENTRIES,
  CONCEPTS,
  LORE_DOCS,
  validateLore,
} from '../src/lore/index.ts';

test('all MVP puzzle definitions validate', () => {
  assert.deepEqual(validateLogicCircuitPuzzle(LOGIC_GATE_PUZZLE), []);
  assert.deepEqual(validateLockGraphPuzzle(DEADLOCK_CLOISTER_PUZZLE), []);
  assert.deepEqual(validateBeaconPuzzle(BEACON_PROTOCOL_PUZZLE), []);
});

test('logic circuit: evaluates gates, finds the unique lever solution, rejects cycles', () => {
  const solution = solveLogicCircuit(LOGIC_GATE_PUZZLE);
  assert.equal(solution.length, 1);
  assert.deepEqual(solution[0], { A: true, B: false, C: true });

  const values = evaluateLogicCircuit(LOGIC_GATE_PUZZLE, { A: true, B: false, C: true });
  assert.equal(values.lock, true);
  assert.equal(values.notB, true);
  assert.equal(values.xorAB, true);
  assert.equal(isLogicCircuitSolution(LOGIC_GATE_PUZZLE, { A: true, B: false, C: false }), false);

  const cyclic: LogicCircuitPuzzleDef = {
    ...LOGIC_GATE_PUZZLE,
    id: 'puzzle.org.cycle',
    inputKeys: [],
    nodes: [{ id: 'x', kind: 'NOT', inputs: ['x'] }],
    expectedOutputs: [{ node: 'x', value: true }],
  };
  const errors = validateLogicCircuitPuzzle(cyclic);
  assert.ok(errors.some((e) => e.includes('cycle')));
});

test('deadlock cloister: finds the two wait-for cycles and the 8 minimum release pairs', () => {
  const edges = buildWaitForEdges(DEADLOCK_CLOISTER_PUZZLE);
  assert.equal(edges.length, 7);
  assert.equal(isDeadlocked(DEADLOCK_CLOISTER_PUZZLE), true);

  const cycles = findDeadlockCycles(DEADLOCK_CLOISTER_PUZZLE);
  assert.equal(cycles.length, 2);
  const keys = cycles.map((c) => c.join('>')).sort();
  assert.deepEqual(keys, ['A>B>C>D', 'E>F']);

  const minSets = findMinimumReleaseSets(DEADLOCK_CLOISTER_PUZZLE);
  assert.equal(minSets.length, 8);
  assert.ok(minSets.every((s) => s.length === 2));
  assert.ok(minSets.every((s) => !s.includes('G')));
  for (const s of minSets) {
    const hasCycle1 = s.some((id) => ['A', 'B', 'C', 'D'].includes(id));
    const hasCycle2 = s.some((id) => ['E', 'F'].includes(id));
    assert.equal(hasCycle1 && hasCycle2, true, `invalid pair: ${s.join(',')}`);
  }
});

test('deadlock resolution cascades freed resources; one release per cycle is required', () => {
  const full = resolveDeadlock(DEADLOCK_CLOISTER_PUZZLE, ['A', 'E']);
  assert.equal(full.solved, true);
  assert.deepEqual(full.remaining, []);
  assert.deepEqual([...full.completionOrder].sort(), ['B', 'C', 'D', 'F', 'G']);

  const half = resolveDeadlock(DEADLOCK_CLOISTER_PUZZLE, ['A']);
  assert.equal(half.solved, false);
  assert.deepEqual(half.remaining, ['E', 'F', 'G']);

  const wrong = resolveDeadlock(DEADLOCK_CLOISTER_PUZZLE, ['G']);
  assert.equal(wrong.solved, false);
  assert.deepEqual(wrong.remaining, ['A', 'B', 'C', 'D', 'E', 'F']);

  assert.throws(() => resolveDeadlock(DEADLOCK_CLOISTER_PUZZLE, ['Z']), /Unknown agent/);
});

test('beacon protocol: ACK + timeout + dedupe completes within budget', () => {
  const result = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 8,
    dedupeBySeq: true,
  });
  assert.equal(result.success, true, result.reason);
  assert.equal(result.finishTick, 21);
  assert.equal(result.transmissions, 4);
  assert.equal(result.duplicateAccepted, false);
  assert.deepEqual(result.received, ['m1', 'm2', 'm3']);
});

test('beacon protocol: failures for no ACK, no dedupe, too-short timeout, too-long timeout', () => {
  const noAck = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: false,
    timeoutTicks: 8,
    dedupeBySeq: true,
  });
  assert.equal(noAck.success, false);
  assert.deepEqual(noAck.received, ['m1', 'm2']);

  const noDedupe = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 8,
    dedupeBySeq: false,
  });
  assert.equal(noDedupe.success, false);
  assert.equal(noDedupe.duplicateAccepted, true);
  assert.match(noDedupe.reason ?? '', /duplicate/);

  const tooShort = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 4,
    dedupeBySeq: true,
  });
  assert.equal(tooShort.success, false);
  assert.ok(tooShort.transmissions > BEACON_PROTOCOL_PUZZLE.maxTransmissions);
  assert.match(tooShort.reason ?? '', /transmissions/);

  const tooLong = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 18,
    dedupeBySeq: true,
  });
  assert.equal(tooLong.success, false);
  assert.equal(tooLong.finishTick, null);
  assert.match(tooLong.reason ?? '', /deadline/);
});

test('beacon protocol boundary: timeout 17 barely succeeds at tick 30, timeout 5 is also valid', () => {
  const edge = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 17,
    dedupeBySeq: true,
  });
  assert.equal(edge.success, true, edge.reason);
  assert.equal(edge.finishTick, 30);
  assert.equal(edge.transmissions, 4);

  const tightRtt = simulateBeacon(BEACON_PROTOCOL_PUZZLE, {
    ack: true,
    timeoutTicks: 5,
    dedupeBySeq: true,
  });
  assert.equal(tightRtt.success, true, tightRtt.reason);
  assert.equal(tightRtt.transmissions, 4);
});

test('MVP lore schema validates concept, codex and puzzle references', () => {
  const puzzleIds = new Set(Object.values(MVP_PUZZLES).map((p) => p.id));
  assert.deepEqual(validateLore(CONCEPTS, LORE_DOCS, CODEX_ENTRIES, puzzleIds), []);
  assert.ok(CONCEPTS.length >= 7);
  assert.ok(LORE_DOCS.some((d) => d.id === 'lore.seven_locks'));
  assert.ok(LORE_DOCS.some((d) => d.id === 'lore.beacon_laws'));
});
