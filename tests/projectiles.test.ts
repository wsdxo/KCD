import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ProjectileSystem,
  type ProjectileTarget,
} from '../src/sim/projectiles.ts';
import { CombatSim } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import { ARMOR_PROFILES, CROSSBOW_KIT, DUEL_RULESET, WEAPON_KITS } from '../src/data/index.ts';
import type { InputCommand, SimEvent } from '../src/data/combatTypes.ts';

const CONTENT: CombatContent = {
  kits: { ...WEAPON_KITS, crossbow: CROSSBOW_KIT },
  armors: ARMOR_PROFILES,
};
const neutral = (stance: 'left' | 'top' | 'right' = 'top'): InputCommand => ({
  stance,
  move: { x: 0, z: 0 },
});

const target = (
  id: string,
  kind: 'combatant' | 'prop',
  x: number,
  z: number,
  radius = 0.4,
): ProjectileTarget => ({ id, kind, pos: { x, z }, radius, alive: true });

test('projectiles: swept bolt hits nearest target and marks projectile dead', () => {
  const sys = new ProjectileSystem();
  const bolt = sys.spawn({
    ownerId: 'p1',
    kind: 'bolt',
    actionId: 'crossbow.light_top',
    abilityId: 'crossbow.light_top',
    pos: { x: 0, z: 0 },
    dir: { x: 1, z: 0 },
    speed: 60,
    impulse: 100,
  });
  assert.ok(bolt);
  const enemy = target('p2', 'combatant', 3, 0, 0.5);
  const crate = target('crate', 'prop', 4, 0, 0.6);
  const hits = [];
  for (let i = 0; i < 4; i++) {
    hits.push(...sys.step(1 / 60, [crate, enemy], 9));
  }
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.targetKind, 'combatant');
  assert.equal(hits[0]!.targetId, 'p2');
  assert.ok(Math.abs(hits[0]!.point.x - (3 - 0.5 - 0.12)) < 1e-9);
  assert.equal(bolt.alive, false);
  assert.equal(sys.activeCount, 0);
});

test('projectiles: high-speed sweep does not tunnel through a thin target', () => {
  const sys = new ProjectileSystem();
  sys.spawn({
    ownerId: 'p1',
    kind: 'bolt',
    actionId: 'a',
    abilityId: 'a',
    pos: { x: 0, z: 0 },
    dir: { x: 1, z: 0 },
    speed: 600,
    impulse: 50,
  });
  const hits = sys.step(1 / 60, [target('p2', 'combatant', 5, 0, 0.2)], 9);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.targetId, 'p2');
  assert.ok(hits[0]!.t < 1);
});

test('projectiles: arena wall and deterministic target tie-break', () => {
  const sys = new ProjectileSystem();
  sys.spawn({
    ownerId: 'p1',
    kind: 'thrown',
    actionId: 'a',
    abilityId: 'a',
    pos: { x: 8, z: 0 },
    dir: { x: 1, z: 0 },
    speed: 120,
    impulse: 10,
  });
  const wallHits = sys.step(1 / 60, [], 9);
  assert.equal(wallHits.length, 1);
  assert.equal(wallHits[0]!.targetKind, 'arena');
  assert.ok(Math.abs(wallHits[0]!.point.x - 9) < 1e-9);

  sys.clear();
  sys.spawn({
    ownerId: 'p1',
    kind: 'bolt',
    actionId: 'a',
    abilityId: 'a',
    pos: { x: 0, z: 0 },
    dir: { x: 1, z: 0 },
    speed: 60,
    impulse: 10,
  });
  const tieHits = sys.step(
    1 / 60,
    [target('z_target', 'prop', 1, 0, 0.5), target('a_target', 'combatant', 1, 0, 0.5)],
    9,
  );
  assert.equal(tieHits.length, 1);
  assert.equal(tieHits[0]!.targetId, 'a_target');
});

test('projectiles: fixed capacity, recycling and deterministic repeat runs', () => {
  const sys = new ProjectileSystem(3);
  const spawn = (i: number) =>
    sys.spawn({
      ownerId: 'p1',
      kind: 'bolt',
      actionId: 'a',
      abilityId: 'a',
      pos: { x: -5, z: i },
      dir: { x: 1, z: 0 },
      speed: 30,
      impulse: 10,
    });
  assert.ok(spawn(0) && spawn(1) && spawn(2));
  assert.equal(spawn(3), null);
  sys.step(1, [], 9);
  assert.equal(sys.activeCount, 0);
  const recycled = spawn(4);
  assert.ok(recycled);
  assert.equal(sys.activeCount, 1);

  const run = () => {
    const s = new ProjectileSystem();
    s.spawn({
      ownerId: 'p1',
      kind: 'bolt',
      actionId: 'a',
      abilityId: 'a',
      pos: { x: -4, z: 0.2 },
      dir: { x: 1, z: 0.1 },
      speed: 45,
      impulse: 10,
    });
    const all = [];
    for (let i = 0; i < 10; i++) all.push(...s.step(1 / 60, [target('p2', 'combatant', 1, 0.5)], 9));
    return all.map((h) => [h.targetId, h.t, h.point.x, h.point.z]);
  };
  assert.deepEqual(run(), run());
});

test('crossbow wiring: shot resolves at impact using target state, so late guard blocks it', () => {
  const sim = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    fighters: [
      { id: 'p1', team: 0, kitId: 'crossbow', armorId: 'unarmored', pos: { x: -3, z: 0 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 3, z: 0 } },
    ],
  });
  const events: SimEvent[] = [];
  for (let t = 0; t < 32; t++) {
    events.push(
      ...sim.step({
        p1: t === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { light: true } } : neutral('top'),
        p2: neutral(t >= 24 ? 'top' : 'left'),
      }),
    );
  }
  const resolved = events.find((e) => e.type === 'action.resolved' && e.attacker === 'p1');
  assert.ok(resolved && resolved.type === 'action.resolved');
  assert.equal(resolved.outcome, 'blocked');
  assert.equal(sim.getCombatant('p2')!.hp, 98); // chip damage only
});

test('crossbow wiring: shot misses a target that moves off the line and can destroy a prop', () => {
  const sidestep = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    fighters: [
      { id: 'p1', team: 0, kitId: 'crossbow', armorId: 'unarmored', pos: { x: -3, z: 0 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 3, z: 0 } },
    ],
  });
  const sidestepEvents: SimEvent[] = [];
  for (let t = 0; t < 36; t++) {
    sidestepEvents.push(
      ...sidestep.step({
        p1: t === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { light: true } } : neutral('top'),
        p2: { stance: 'left', move: { x: 0, z: 1 } },
      }),
    );
  }
  assert.equal(
    sidestepEvents.some((e) => e.type === 'action.resolved' && e.attacker === 'p1'),
    false,
  );

  const propSim = new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    props: [
      {
        id: 'crate',
        kind: 'crate',
        pos: { x: 0, z: 0 },
        radius: 0.6,
        hp: 10,
        mass: 30,
        material: 'wood',
        fixedLoot: [{ itemId: 'bandage', count: 1 }],
        canChain: false,
        visualSeed: 1,
      },
    ],
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: 'crossbow',
        armorId: 'unarmored',
        pos: { x: -3, z: 0 },
        facing: Math.PI / 2,
      },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 8, z: 0 } },
    ],
  });
  const propEvents: SimEvent[] = [];
  for (let t = 0; t < 28; t++) {
    propEvents.push(
      ...propSim.step({
        p1: t === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { light: true } } : neutral('top'),
        p2: neutral('left'),
      }),
    );
  }
  assert.ok(propEvents.some((e) => e.type === 'prop.destroyed' && e.propId === 'crate'));
  assert.equal(propSim.getCombatant('p2')!.hp, 100);
});
