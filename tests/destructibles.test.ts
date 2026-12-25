import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAINING_PROPS } from '../src/data/destructibles.ts';
import type { DestructibleSpec } from '../src/data/destructibles.ts';
import {
  applyPropImpulse,
  chainImpulseTargets,
  createDestructibleState,
  createDestructibleStates,
} from '../src/sim/destructibles.ts';
import { CombatSim } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import { ARMOR_PROFILES, DUEL_RULESET, WEAPON_KITS } from '../src/data/index.ts';
import type { InputCommand, SimEvent } from '../src/data/combatTypes.ts';

const CONTENT: CombatContent = { kits: WEAPON_KITS, armors: ARMOR_PROFILES };

const neutral = (stance: 'left' | 'top' | 'right' = 'top'): InputCommand => ({
  stance,
  move: { x: 0, z: 0 },
});

function crate(id: string, x: number, z: number, hp = 100, canChain = true): DestructibleSpec {
  return {
    id,
    kind: 'crate',
    pos: { x, z },
    radius: 0.6,
    hp,
    mass: 30,
    material: 'wood',
    fixedLoot: [{ itemId: 'bandage', count: 2 }],
    canChain,
    visualSeed: 7,
  };
}

test('destructibles: impulse damage, fixed loot and chain target selection', () => {
  const state = createDestructibleState(crate('a', 0, 0, 30));
  const first = applyPropImpulse(state, 100);
  assert.equal(first.damage, 12);
  assert.equal(first.hpAfter, 18);
  assert.equal(first.destroyed, false);
  assert.equal(state.alive, true);
  const second = applyPropImpulse(state, 200);
  assert.equal(second.damage, 24);
  assert.equal(second.destroyed, true);
  assert.equal(state.hp, 0);
  assert.equal(state.alive, false);
  assert.deepEqual(state.fixedLoot, [{ itemId: 'bandage', count: 2 }]);
  assert.deepEqual(applyPropImpulse(state, 100), { damage: 0, hpAfter: 0, destroyed: false });

  const states = createDestructibleStates([
    crate('source', 0, 0),
    crate('near', 1.4, 0),
    crate('far', 5, 0),
  ]);
  const targets = chainImpulseTargets(states[0]!, states, 300);
  assert.deepEqual(
    targets.map((t) => t.propId),
    ['near'],
  );
  assert.ok(targets[0]!.impulse > 0);
  assert.throws(() => createDestructibleStates([crate('dup', 0, 0), crate('dup', 1, 1)]));
});

test('combat sim: hits damage/destroy props, emit deterministic loot, and chain to nearby props', () => {
  const sim = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    props: [crate('target', 0.6, 0, 15), crate('neighbor', 0.6, 1.5, 100)],
    fighters: [
      { id: 'p1', team: 0, kitId: 'longsword', armorId: 'unarmored', pos: { x: -1.2, z: 0 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 5, z: 0 } },
    ],
  });
  const events: SimEvent[] = [];
  for (let i = 0; i < 14; i++) {
    events.push(
      ...sim.step({
        p1: i === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { light: true } } : neutral('top'),
        p2: neutral('right'),
      }),
    );
  }
  const damaged = events.filter((e) => e.type === 'prop.damaged');
  assert.ok(damaged.length >= 2, 'expected direct hit and chain reaction damage');
  const direct = damaged.find((e) => e.propId === 'target');
  assert.ok(direct && direct.type === 'prop.damaged');
  assert.ok(direct.damage > 0 && direct.hpAfter === 0);
  const destroyed = events.find((e) => e.type === 'prop.destroyed');
  assert.ok(destroyed && destroyed.type === 'prop.destroyed');
  assert.equal(destroyed.propId, 'target');
  assert.deepEqual(destroyed.loot, [{ itemId: 'bandage', count: 2 }]);
  const chained = damaged.find((e) => e.propId === 'neighbor');
  assert.ok(chained && chained.type === 'prop.damaged' && chained.damage > 0);
  const snap = sim.snapshot();
  assert.equal(snap.props.find((p) => p.id === 'target')!.alive, false);
  assert.equal(snap.props.find((p) => p.id === 'neighbor')!.alive, true);
});

test('training props: deterministic layout is injected into the training simulation', () => {
  assert.equal(TRAINING_PROPS.length, 2);
  assert.equal(new Set(TRAINING_PROPS.map((p) => p.id)).size, TRAINING_PROPS.length);
  const sim = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    props: TRAINING_PROPS,
    fighters: [
      { id: 'p1', team: 0, kitId: 'longsword', armorId: 'gambeson', pos: { x: -1.35, z: 0.12 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'gambeson', pos: { x: 1.35, z: -0.12 } },
    ],
  });
  assert.deepEqual(
    sim.state.props.map((p) => [p.id, p.pos.x, p.pos.z, p.hp]),
    TRAINING_PROPS.map((p) => [p.id, p.pos.x, p.pos.z, p.hp]),
  );
});

test('combat sim: destructible props block movement until destroyed, then are passable', () => {
  const sim = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    props: [{ ...crate('blocker', 0, 0, 10, false), fixedLoot: [] }],
    fighters: [
      { id: 'p1', team: 0, kitId: 'longsword', armorId: 'unarmored', pos: { x: -1.2, z: 0 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 5, z: 0 } },
    ],
  });
  for (let i = 0; i < 40; i++) {
    sim.step({ p1: { stance: 'top', move: { x: 1, z: 0 } }, p2: neutral('right') });
  }
  const blockedX = sim.getCombatant('p1')!.pos.x;
  assert.ok(blockedX < -0.9 && blockedX > -1.05, `blocked x=${blockedX}`);

  const events: SimEvent[] = [];
  for (let i = 0; i < 14; i++) {
    events.push(
      ...sim.step({
        p1:
          i === 0
            ? { stance: 'top', move: { x: 0, z: 0 }, press: { light: true } }
            : neutral('top'),
        p2: neutral('right'),
      }),
    );
  }
  assert.ok(events.some((e) => e.type === 'prop.destroyed' && e.propId === 'blocker'));

  for (let i = 0; i < 45; i++) {
    sim.step({ p1: { stance: 'top', move: { x: 1, z: 0 } }, p2: neutral('right') });
  }
  assert.ok(sim.getCombatant('p1')!.pos.x > 0.2, `after break x=${sim.getCombatant('p1')!.pos.x}`);
});
