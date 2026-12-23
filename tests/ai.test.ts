import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSim } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import { ARMOR_PROFILES, DUEL_RULESET, WEAPON_KITS } from '../src/data/index.ts';
import type { InputCommand, SimEvent } from '../src/data/combatTypes.ts';
import { DuelAI, aiConfigFromPreset } from '../src/sim/ai.ts';
import type { DuelAIConfig } from '../src/sim/ai.ts';

const CONTENT: CombatContent = { kits: WEAPON_KITS, armors: ARMOR_PROFILES };

function makeSim(): CombatSim {
  return new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    fighters: [
      { id: 'p1', team: 0, kitId: 'longsword', armorId: 'unarmored', pos: { x: -1.2, z: 0 } },
      { id: 'p2', team: 1, kitId: 'longsword', armorId: 'unarmored', pos: { x: 1.2, z: 0 } },
    ],
  });
}

function inLane(stance: InputCommand['stance']): InputCommand {
  return { stance, move: { x: 0, z: 0 } };
}

test('AI defense mode: guardSkill blocks a telegraphed light', () => {
  const sim = makeSim();
  const cfg: DuelAIConfig = {
    ...aiConfigFromPreset('novice', 7),
    aggression: 0,
    guardSkill: 1,
    parrySkill: 0,
    dodgeSkill: 0,
    guardBreakSkill: 0,
    reactionTicks: 20,
  };
  const ai = new DuelAI('p2', 'p1', cfg);
  const events: SimEvent[] = [];
  for (let i = 0; i < 11; i++) {
    const tick = sim.state.tick;
    const p1: InputCommand =
      tick === 0
        ? { stance: 'left', move: { x: 0, z: 0 }, press: { light: true } }
        : inLane('right');
    const p2 = ai.nextInput(sim);
    events.push(...sim.step({ p1, p2 }));
  }
  const resolved = events.find((e) => e.type === 'action.resolved');
  assert.ok(resolved && resolved.type === 'action.resolved');
  assert.equal(resolved.outcome, 'blocked');
  assert.equal(sim.getCombatant('p2')!.hp, 100);
  assert.equal(sim.getCombatant('p2')!.stamina, 94);
});

test('AI defense mode: parrySkill parries a telegraphed light within the window', () => {
  const sim = makeSim();
  const cfg: DuelAIConfig = {
    ...aiConfigFromPreset('novice', 9),
    aggression: 0,
    guardSkill: 0,
    parrySkill: 1,
    dodgeSkill: 0,
    guardBreakSkill: 0,
    reactionTicks: 20,
  };
  const ai = new DuelAI('p2', 'p1', cfg);
  const events: SimEvent[] = [];
  for (let i = 0; i < 11; i++) {
    const tick = sim.state.tick;
    const p1: InputCommand =
      tick === 0
        ? { stance: 'left', move: { x: 0, z: 0 }, press: { light: true } }
        : inLane('right');
    const p2 = ai.nextInput(sim);
    events.push(...sim.step({ p1, p2 }));
  }
  const resolved = events.find((e) => e.type === 'action.resolved');
  assert.ok(resolved && resolved.type === 'action.resolved');
  assert.equal(resolved.outcome, 'parried');
  assert.equal(sim.getCombatant('p2')!.hp, 100);
  assert.equal(sim.getCombatant('p1')!.stun?.kind, 'parried');
});

test('AI opponent eventually lands hits on a passive target', () => {
  const sim = makeSim();
  const ai = new DuelAI('p1', 'p2', aiConfigFromPreset('adept', 123));
  let p2Input: InputCommand = inLane('top');
  for (let i = 0; i < 900 && !sim.state.roundOver; i++) {
    const p1 = ai.nextInput(sim);
    // Passive target: keep top stance; occasionally cycle to top only.
    p2Input = inLane('top');
    sim.step({ p1, p2: p2Input });
  }
  const p1 = sim.getCombatant('p1')!;
  const p2 = sim.getCombatant('p2')!;
  assert.ok(p1.stats.hits > 0, 'AI should land at least one hit');
  assert.ok(p2.hp < 100, 'passive target should take damage');
  assert.ok(p1.stats.damageDealt > 0);
});

test('AI is deterministic for a fixed seed', () => {
  const run = (): string => {
    const sim = makeSim();
    const a1 = new DuelAI('p1', 'p2', aiConfigFromPreset('adept', 4242));
    const a2 = new DuelAI('p2', 'p1', aiConfigFromPreset('master', 777));
    for (let i = 0; i < 240 && !sim.state.roundOver; i++) {
      sim.step({ p1: a1.nextInput(sim), p2: a2.nextInput(sim) });
    }
    return JSON.stringify(sim.snapshot());
  };
  assert.equal(run(), run());
});
