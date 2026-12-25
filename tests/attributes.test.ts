import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_STRENGTH,
  REFERENCE_EFFECTIVE_MASS,
  deriveCombatAttributes,
  launchMassScale,
  normalizeStrength,
} from '../src/sim/attributes.ts';
import { GEAR_META, gearMeta } from '../src/data/gear.ts';
import { CombatSim } from '../src/sim/combatSim.ts';
import { ARMOR_PROFILES, DUEL_RULESET, WEAPON_KITS } from '../src/data/index.ts';
import type { InputCommand, RulesetDef, SimEvent } from '../src/data/combatTypes.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';

const CONTENT: CombatContent = { kits: WEAPON_KITS, armors: ARMOR_PROFILES };

const neutral = (stance: 'left' | 'top' | 'right' = 'top'): InputCommand => ({
  stance,
  move: { x: 0, z: 0 },
});

function makeSim(opts: {
  p1Kit?: string;
  p1Armor?: string;
  p2Armor?: string;
  p1Strength?: number;
  p2Strength?: number;
  ruleset?: RulesetDef;
} = {}): CombatSim {
  return new CombatSim({
    ruleset: opts.ruleset ?? DUEL_RULESET,
    content: CONTENT,
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: opts.p1Kit ?? 'longsword',
        armorId: opts.p1Armor ?? 'unarmored',
        strength: opts.p1Strength,
        pos: { x: -1.2, z: 0 },
      },
      {
        id: 'p2',
        team: 1,
        kitId: 'longsword',
        armorId: opts.p2Armor ?? 'unarmored',
        strength: opts.p2Strength,
        pos: { x: 1.2, z: 0 },
      },
    ],
  });
}

test('attributes: formula, strength normalization and mobility floor', () => {
  assert.equal(normalizeStrength(undefined), BASE_STRENGTH);
  assert.equal(normalizeStrength(-5), 1);
  assert.equal(normalizeStrength(999), 30);
  const base = deriveCombatAttributes(3.2, 4.0, 10, 1);
  assert.ok(Math.abs(base.loadoutWeight - 7.2) < 1e-9);
  assert.ok(Math.abs(base.carryCapacity - 12) < 1e-9);
  assert.equal(base.encumbrance, 0);
  assert.ok(Math.abs(base.mobility - 1) < 1e-9);
  assert.ok(Math.abs(base.effectiveMass - (70 + 4 * 2.2 + 8)) < 1e-9);
  assert.ok(Math.abs(base.attackWeightFactor - (1 + 3.2 * 0.08 + 0.2)) < 1e-9);

  const heavy = deriveCombatAttributes(6.4, 18.0, 5, 0.9);
  assert.ok(heavy.encumbrance > 0);
  assert.ok(Math.abs(heavy.mobility - 0.62 * 0.9) < 1e-9);
  const strong = deriveCombatAttributes(6.4, 18.0, 30, 0.9);
  assert.ok(strong.mobility > heavy.mobility);
  assert.ok(strong.effectiveMass > heavy.effectiveMass);
  assert.ok(launchMassScale(heavy) < launchMassScale(base));
});

test('gear metadata: every shipped weapon and armor has positive weight', () => {
  for (const [id, meta] of Object.entries(GEAR_META)) {
    assert.ok(meta.weight > 0, `${id} missing positive weight`);
  }
  assert.equal(gearMeta('longsword', 'weapon').weight, 3.2);
  assert.equal(gearMeta('plate', 'armor').weight, 15);
  assert.ok(gearMeta('custom_unknown_weapon', 'weapon').weight > 0);
  assert.ok(gearMeta('custom_unknown_armor', 'armor').weight > 0);
});

test('combat sim: loadout weight and strength reduce movement speed', () => {
  const move = (sim: CombatSim): number => {
    const startZ = sim.getCombatant('p1')!.pos.z;
    for (let i = 0; i < 60; i++) {
      sim.step({ p1: { stance: 'top', move: { x: 0, z: 1 } }, p2: neutral('right') });
    }
    return sim.getCombatant('p1')!.pos.z - startZ;
  };
  const light = makeSim({ p1Kit: 'longsword', p1Armor: 'unarmored' });
  const heavy = makeSim({ p1Kit: 'greatsword', p1Armor: 'plate' });
  const strongHeavy = makeSim({ p1Kit: 'greatsword', p1Armor: 'plate', p1Strength: 30 });
  const lightDist = move(light);
  const heavyDist = move(heavy);
  const strongDist = move(strongHeavy);
  assert.ok(lightDist > heavyDist + 0.5, `light ${lightDist} vs heavy ${heavyDist}`);
  assert.ok(strongDist > heavyDist, `strong ${strongDist} vs heavy ${heavyDist}`);
  assert.ok(heavy.getAttributes('p1')!.effectiveMass > light.getAttributes('p1')!.effectiveMass);
});

test('combat sim: pvp finisher launch uses defender effective mass and attacker power', () => {
  const run = (p2Armor: string, p1Kit = 'longsword'): { vx: number; vy: number; events: SimEvent[] } => {
    const sim = makeSim({ p2Armor, p1Kit });
    let launched: Extract<SimEvent, { type: 'body.launched' }> | null = null;
    for (let i = 0; i < 20; i++) {
      const tick = sim.state.tick;
      const ev = sim.step({
        p1: tick === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { guardBreak: true } } : neutral('top'),
        p2: neutral('top'),
      });
      for (const e of ev) if (e.type === 'body.launched') launched = e;
    }
    assert.ok(launched);
    return { vx: launched.vx, vy: launched.vy, events: [] };
  };
  const light = run('unarmored');
  const heavy = run('plate');
  assert.ok(Math.abs(light.vx) > Math.abs(heavy.vx), `light vx ${light.vx} vs heavy ${heavy.vx}`);
  assert.ok(light.vy >= heavy.vy);
  assert.ok(heavy.vy >= 2.5 && heavy.vy <= 3.3);
  assert.ok(
    makeSim({ p2Armor: 'plate' }).getAttributes('p2')!.effectiveMass > REFERENCE_EFFECTIVE_MASS * 1.2,
  );
});

test('combat sim: grounded hit knockback is impulse / effective mass with decay', () => {
  const knock = (p2Armor: string): { x: number; hp: number } => {
    const sim = makeSim({ p2Armor });
    for (let i = 0; i < 50; i++) {
      sim.step({
        p1: i === 0 ? { stance: 'top', move: { x: 0, z: 0 }, press: { heavy: true } } : neutral('top'),
        p2: neutral('right'),
      });
    }
    return { x: sim.getCombatant('p2')!.pos.x, hp: sim.getCombatant('p2')!.hp };
  };
  const light = knock('unarmored');
  const heavy = knock('plate');
  assert.ok(light.x > 1.2, `expected knockback from start x=1.2, got ${light.x}`);
  assert.ok(light.x > heavy.x + 0.08, `light x ${light.x} vs heavy x ${heavy.x}`);
});
