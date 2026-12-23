import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSim, inHitShape } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import {
  ARMOR_PROFILES,
  DUEL_RULESET,
  WEAPON_KITS,
} from '../src/data/index.ts';
import type {
  InputCommand,
  Lane,
  PressKind,
  SimEvent,
} from '../src/data/combatTypes.ts';
import type { Vec2 } from '../src/core/vec2.ts';
import { validateContent } from '../src/data/validate.ts';

const CONTENT: CombatContent = { kits: WEAPON_KITS, armors: ARMOR_PROFILES };

interface SimCfg {
  p1Kit?: string;
  p2Kit?: string;
  p1Armor?: string;
  p2Armor?: string;
  p1Pos?: Vec2;
  p2Pos?: Vec2;
  p1Hp?: number;
  p2Hp?: number;
  p1Stamina?: number;
  p2Stamina?: number;
}

function makeSim(cfg: SimCfg = {}): CombatSim {
  return new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: cfg.p1Kit ?? 'longsword',
        armorId: cfg.p1Armor ?? 'unarmored',
        pos: cfg.p1Pos ?? { x: -1.2, z: 0 },
        hp: cfg.p1Hp,
        stamina: cfg.p1Stamina,
      },
      {
        id: 'p2',
        team: 1,
        kitId: cfg.p2Kit ?? 'longsword',
        armorId: cfg.p2Armor ?? 'unarmored',
        pos: cfg.p2Pos ?? { x: 1.2, z: 0 },
        hp: cfg.p2Hp,
        stamina: cfg.p2Stamina,
      },
    ],
  });
}

function IN(
  stance: Lane,
  press?: Partial<Record<PressKind, boolean>>,
  move: Vec2 = { x: 0, z: 0 },
): InputCommand {
  return { stance, move, press };
}

function N(stance: Lane = 'top'): InputCommand {
  return { stance, move: { x: 0, z: 0 } };
}

function advance(
  sim: CombatSim,
  ticks: number,
  p1: (tick: number) => InputCommand,
  p2: (tick: number) => InputCommand,
): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const tick = sim.state.tick;
    out.push(...sim.step({ p1: p1(tick), p2: p2(tick) }));
  }
  return out;
}

const idle = (stance: Lane = 'top') => () => N(stance);

type ResolvedEvent = Extract<SimEvent, { type: 'action.resolved' }>;
const resolvedEvents = (events: SimEvent[]): ResolvedEvent[] =>
  events.filter((e): e is ResolvedEvent => e.type === 'action.resolved');

function lastResolved(events: SimEvent[]): ResolvedEvent {
  const list = resolvedEvents(events);
  assert.ok(list.length > 0, 'expected at least one action.resolved event');
  return list[list.length - 1]!;
}

test('content validates for both MVP weapon kits and armor profiles', () => {
  assert.deepEqual(validateContent(WEAPON_KITS, ARMOR_PROFILES), []);
});

test('hit shape helper: range, arc, and close-range tolerance', () => {
  const facingRight = Math.PI / 2; // forward = (+1, 0)
  const shape = { range: 2.35, arcDeg: 100 };
  assert.equal(inHitShape({ x: 0, z: 0 }, facingRight, { x: 2, z: 0 }, 0.42, shape), true);
  assert.equal(inHitShape({ x: 0, z: 0 }, facingRight, { x: 0, z: 2 }, 0.42, shape), false);
  assert.equal(inHitShape({ x: 0, z: 0 }, facingRight, { x: 3.5, z: 0 }, 0.42, shape), false);
  assert.equal(
    inHitShape({ x: 0, z: 0 }, 0, { x: 0.1, z: 0.2 }, 0.42, { range: 2.35, arcDeg: 20 }),
    true,
  );
});

test('light side attacks: hit, matching-lane block, and wrong-lane hit', () => {
  // Wrong lane (top vs left attack) -> hit.
  const sim = makeSim();
  const ev = advance(sim, 11, (t) => (t === 0 ? IN('left', { light: true }) : N('left')), idle('top'));
  const r = lastResolved(ev);
  assert.equal(r.outcome, 'hit');
  assert.equal(r.damage, 14);
  assert.equal(r.rawDamage, 14);
  assert.equal(r.region, 'torso');
  assert.equal(r.damageType, 'slash');
  assert.equal(sim.getCombatant('p2')!.hp, 86);
  assert.equal(sim.getCombatant('p1')!.stamina, 90);

  // Matching lane -> passive block, no chip on light, 6 stamina.
  const simB = makeSim();
  const evB = advance(simB, 11, (t) => (t === 0 ? IN('left', { light: true }) : N('left')), idle('left'));
  const rb = lastResolved(evB);
  assert.equal(rb.outcome, 'blocked');
  assert.equal(rb.damage, 0);
  assert.equal(simB.getCombatant('p2')!.hp, 100);
  assert.equal(simB.getCombatant('p2')!.stamina, 94);
  assert.equal(simB.getCombatant('p2')!.stun?.kind, 'block');
});

test('attack warp closes a small gap, but cannot reach a target outside maxCastDistance', () => {
  // Initial gap 3.2m > hit range 2.77m; warp closes it.
  const simWarp = makeSim({ p1Pos: { x: -1.6, z: 0 }, p2Pos: { x: 1.6, z: 0 } });
  const evWarp = advance(
    simWarp,
    11,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    idle('right'),
  );
  assert.equal(lastResolved(evWarp).outcome, 'hit');
  assert.equal(simWarp.getCombatant('p2')!.hp, 86);

  // Initial gap 4.2m > maxCastDistance 3.4m; no warp, whiff.
  const simFar = makeSim({ p1Pos: { x: -2.1, z: 0 }, p2Pos: { x: 2.1, z: 0 } });
  const evFar = advance(
    simFar,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    idle('right'),
  );
  assert.equal(resolvedEvents(evFar).length, 0);
  assert.equal(simFar.getCombatant('p2')!.hp, 100);
});

test('parry: RMB within 8 ticks and matching lane parries, grants stamina, stuns attacker', () => {
  const sim = makeSim({ p2Stamina: 50 });
  const ev = advance(
    sim,
    13,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 2 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.ok(
    ev.some((e) => e.type === 'action.started' && e.actor === 'p2' && e.abilityId === 'parry'),
  );
  const r = lastResolved(ev);
  assert.equal(r.outcome, 'parried');
  assert.equal(r.damage, 0);
  assert.equal(sim.getCombatant('p2')!.hp, 100);
  assert.equal(sim.getCombatant('p2')!.stamina, 65);
  assert.equal(sim.getCombatant('p1')!.hp, 100);
  assert.equal(sim.getCombatant('p1')!.stamina, 90);
  assert.equal(sim.getCombatant('p1')!.stun?.kind, 'parried');
  assert.equal(sim.getCombatant('p1')!.currentAction, null);
  assert.equal(sim.getCombatant('p2')!.currentAction, null);
});

test('parry boundary: pressed one tick early becomes Heavy, same-tick press still parries', () => {
  // Too early: remaining = 9 ticks -> RMB starts HeavySide instead of parry.
  const simEarly = makeSim();
  const evEarly = advance(
    simEarly,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 1 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.ok(
    evEarly.some(
      (e) =>
        e.type === 'action.started' &&
        e.actor === 'p2' &&
        e.abilityId === 'longsword.heavy_side',
    ),
  );
  assert.equal(
    evEarly.some((e) => e.type === 'action.started' && e.abilityId === 'parry'),
    false,
  );
  const rEarly = lastResolved(evEarly);
  assert.equal(rEarly.outcome, 'hit');
  assert.equal(rEarly.defender, 'p2');
  assert.equal(simEarly.getCombatant('p2')!.hp, 86);

  // Same tick as hit: remaining = 0 -> parry still works.
  const simSame = makeSim();
  const evSame = advance(
    simSame,
    11,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 10 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.equal(lastResolved(evSame).outcome, 'parried');
  assert.equal(simSame.getCombatant('p2')!.hp, 100);
});

test('parry: pressing after the hit is already resolved cannot parry', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    14,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 11 ? IN('left', { heavy: true }) : N('top')),
  );
  assert.equal(
    ev.some((e) => e.type === 'action.started' && e.abilityId === 'parry'),
    false,
  );
  const r = resolvedEvents(ev);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.outcome, 'hit');
  assert.equal(sim.getCombatant('p2')!.hp, 86);
});

test('heavy block: stamina cost, chip damage; insufficient stamina causes GuardBrokenHit', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    19,
    (t) => (t === 0 ? IN('left', { heavy: true }) : N('left')),
    idle('left'),
  );
  const r = lastResolved(ev);
  assert.equal(r.outcome, 'blocked');
  assert.equal(r.damage, 3);
  assert.equal(sim.getCombatant('p2')!.hp, 97);
  assert.equal(sim.getCombatant('p2')!.stamina, 85);

  const simLow = makeSim({ p2Stamina: 10 });
  const evLow = advance(
    simLow,
    19,
    (t) => (t === 0 ? IN('left', { heavy: true }) : N('left')),
    idle('left'),
  );
  const rl = lastResolved(evLow);
  assert.equal(rl.outcome, 'guardBrokenHit');
  assert.equal(rl.damage, 26);
  assert.equal(simLow.getCombatant('p2')!.hp, 74);
  assert.equal(simLow.getCombatant('p2')!.stamina, 0);
  assert.equal(simLow.getCombatant('p2')!.stun?.kind, 'guardBroken');
  assert.equal(simLow.getCombatant('p2')!.currentAction, null);
});

test('guard break: beats neutral guard; beats parry; loses to an active attack', () => {
  // Neutral target is guard-capable -> GuardBroken.
  const sim = makeSim();
  const ev = advance(
    sim,
    12,
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
    idle('top'),
  );
  const r = lastResolved(ev);
  assert.equal(r.outcome, 'guardBroken');
  assert.equal(r.damage, 0);
  assert.equal(sim.getCombatant('p2')!.hp, 100);
  assert.equal(sim.getCombatant('p2')!.stamina, 82);
  assert.equal(sim.getCombatant('p2')!.stun?.kind, 'guardBroken');

  // Target starts an attack that lands before the GB active tick -> GB is interrupted.
  const simAttack = makeSim();
  const evAttack = advance(
    simAttack,
    12,
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
    (t) => (t === 0 ? IN('top', { light: true }) : N('top')),
  );
  const hits = resolvedEvents(evAttack);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.outcome, 'hit');
  assert.equal(hits[0]!.attacker, 'p2');
  assert.equal(hits[0]!.defender, 'p1');
  assert.equal(simAttack.getCombatant('p1')!.hp, 84);
  assert.equal(simAttack.getCombatant('p2')!.hp, 100);
  assert.equal(
    hits.some((h) => h.outcome === 'guardBroken' || h.outcome === 'stagger'),
    false,
  );
});

test('guard break vs dodge: i-frames evade, one tick later gets staggered', () => {
  const simEvade = makeSim();
  const evEvade = advance(
    simEvade,
    12,
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
    (t) => (t === 5 ? IN('top', { dodge: true }, { x: -1, z: 0 }) : N('top')),
  );
  assert.equal(lastResolved(evEvade).outcome, 'evaded');
  assert.equal(simEvade.getCombatant('p2')!.hp, 100);

  const simHit = makeSim();
  const evHit = advance(
    simHit,
    12,
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
    (t) => (t === 4 ? IN('top', { dodge: true }, { x: -1, z: 0 }) : N('top')),
  );
  const r = lastResolved(evHit);
  assert.equal(r.outcome, 'stagger');
  assert.equal(simHit.getCombatant('p2')!.hp, 100);
  assert.equal(simHit.getCombatant('p2')!.stamina, 66);
  assert.equal(simHit.getCombatant('p2')!.stun?.kind, 'stagger');
  assert.equal(simHit.getCombatant('p2')!.currentAction, null);
});

test('mutual guard breaks on the same tick clash into stagger without stamina damage', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    12,
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
    (t) => (t === 0 ? IN('top', { guardBreak: true }) : N('top')),
  );
  const list = resolvedEvents(ev);
  assert.equal(list.length, 2);
  assert.ok(list.every((e) => e.outcome === 'gbClash'));
  assert.equal(sim.getCombatant('p1')!.stamina, 84);
  assert.equal(sim.getCombatant('p2')!.stamina, 84);
  assert.equal(sim.getCombatant('p1')!.stun?.kind, 'stagger');
  assert.equal(sim.getCombatant('p2')!.stun?.kind, 'stagger');
});

test('dodge i-frame boundary: age 6 evades, age 7 gets hit', () => {
  const simEvade = makeSim();
  const evEvade = advance(
    simEvade,
    11,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 4 ? IN('top', { dodge: true }, { x: -1, z: 0 }) : N('top')),
  );
  assert.equal(lastResolved(evEvade).outcome, 'evaded');
  assert.equal(simEvade.getCombatant('p2')!.hp, 100);

  const simHit = makeSim();
  const evHit = advance(
    simHit,
    11,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 3 ? IN('top', { dodge: true }, { x: -1, z: 0 }) : N('top')),
  );
  assert.equal(lastResolved(evHit).outcome, 'hit');
  assert.equal(simHit.getCombatant('p2')!.hp, 86);
  assert.equal(simHit.getCombatant('p2')!.currentAction, null);
});

test('feint baits a parry: parrier whiffs, pays stamina, and is vulnerable', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    22,
    (t) => {
      if (t === 0) return IN('left', { heavy: true });
      if (t === 12) return IN('left', { feint: true });
      return N('left');
    },
    (t) => (t === 10 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.ok(ev.some((e) => e.type === 'feint' && e.actor === 'p1'));
  assert.ok(ev.some((e) => e.type === 'parry.whiff' && e.actor === 'p2' && e.tick === 20));
  assert.equal(resolvedEvents(ev).length, 0);
  assert.equal(sim.getCombatant('p1')!.hp, 100);
  assert.equal(sim.getCombatant('p2')!.hp, 100);
  assert.equal(sim.getCombatant('p1')!.stamina, 70);
  assert.equal(sim.getCombatant('p2')!.stamina, 90);
  assert.equal(sim.getCombatant('p2')!.stun?.kind, 'parryWhiff');
  assert.equal(sim.getCombatant('p2')!.currentAction, null);
});

test('buffered chain: LightSide -> LightTop starts in window with startup bonus', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    22,
    (t) => {
      if (t === 0) return IN('left', { light: true });
      if (t === 5) return IN('top', { light: true });
      return N('top');
    },
    idle('right'),
  );
  const chained = ev.find(
    (e) => e.type === 'action.started' && e.actor === 'p1' && e.abilityId === 'longsword.light_top',
  );
  assert.ok(chained && chained.type === 'action.started');
  assert.equal(chained.tick, 14);
  assert.equal(chained.chained, true);
  assert.equal(chained.lane, 'top');

  const topHit = resolvedEvents(ev).find((e) => e.abilityId === 'longsword.light_top');
  assert.ok(topHit);
  assert.equal(topHit.tick, 21); // 9 hitTick - 2 startupBonus + 14 start
  assert.equal(topHit.damage, 16);
  assert.equal(sim.getCombatant('p2')!.hp, 70);
  assert.equal(sim.getCombatant('p1')!.stamina, 80);
});

test('input buffer expires if pressed too early for the chain window', () => {
  const sim = makeSim();
  const ev = advance(
    sim,
    52,
    (t) => {
      if (t === 0) return IN('left', { heavy: true });
      if (t === 20) return IN('top', { light: true });
      return N('top');
    },
    idle('right'),
  );
  assert.equal(
    ev.some((e) => e.type === 'action.started' && e.chained),
    false,
  );
  const started = ev.filter(
    (e): e is Extract<SimEvent, { type: 'action.started' }> =>
      e.type === 'action.started' && e.actor === 'p1',
  );
  assert.equal(started.length, 1);
  assert.equal(started[0]!.abilityId, 'longsword.heavy_side');
  assert.equal(sim.getCombatant('p1')!.currentAction, null);
});

test('armor and hit regions: head slash mitigation and bleed thresholds', () => {
  const cases = [
    { armor: 'unarmored', damage: 38, bleed: true },
    { armor: 'gambeson', damage: 32, bleed: true },
    { armor: 'mail', damage: 24, bleed: false },
    { armor: 'plate', damage: 14, bleed: false },
  ] as const;

  for (const c of cases) {
    const sim = makeSim({ p2Armor: c.armor });
    const ev = advance(
      sim,
      23,
      (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
      idle('right'),
    );
    const r = lastResolved(ev);
    assert.equal(r.outcome, 'hit', c.armor);
    assert.equal(r.damage, c.damage, c.armor);
    assert.equal(r.region, 'head', c.armor);
    assert.equal(r.bleedApplied, c.bleed, c.armor);
    assert.equal(sim.getCombatant('p2')!.hp, 100 - c.damage, c.armor);
    assert.equal(sim.getCombatant('p2')!.effects.some((e) => e.id === 'bleed'), c.bleed, c.armor);
  }
});

test('bleed pulses 6 times for 12 total damage and then expires', () => {
  const sim = makeSim({ p2Armor: 'unarmored' });
  const ev = advance(
    sim,
    206,
    (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
    idle('right'),
  );
  const bleedTicks = ev.filter((e) => e.type === 'bleed.tick' && e.actor === 'p2');
  assert.equal(bleedTicks.length, 6);
  assert.deepEqual(
    bleedTicks.map((e) => e.tick),
    [52, 82, 112, 142, 172, 202],
  );
  assert.equal(sim.getCombatant('p2')!.hp, 50); // 100 - 38 slash - 12 bleed
  assert.equal(sim.getCombatant('p2')!.effects.length, 0);
});

test('simultaneous lethal hits resolve simultaneously and produce a draw', () => {
  const sim = makeSim({ p1Hp: 1, p2Hp: 1 });
  const ev = advance(
    sim,
    10,
    (t) => (t === 0 ? IN('top', { light: true }) : N('top')),
    (t) => (t === 0 ? IN('top', { light: true }) : N('top')),
  );
  const hits = resolvedEvents(ev);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.outcome === 'hit' && h.tick === 9));
  assert.equal(sim.getCombatant('p1')!.hp, 0);
  assert.equal(sim.getCombatant('p2')!.hp, 0);
  assert.equal(sim.state.roundOver, true);
  assert.equal(sim.state.draw, true);
  assert.equal(sim.state.winnerTeam, null);
  assert.ok(ev.some((e) => e.type === 'round.over' && e.draw === true));
});

test('exhaustion blocks actions and stamina begins regenerating after exhaust ends', () => {
  const sim = makeSim({ p1Stamina: 10 });
  advance(
    sim,
    31,
    (t) => (t === 0 ? IN('top', { light: true }) : N('top')),
    idle('right'),
  );
  const p1 = sim.getCombatant('p1')!;
  assert.equal(p1.stamina, 0);
  assert.equal(p1.exhaustedUntilTick, 75);
  assert.equal(p1.currentAction, null);

  // Pressing an attack while exhausted should not start an action.
  const ev = advance(
    sim,
    1,
    (t) => (t === 31 ? IN('top', { light: true }) : N('top')),
    idle('right'),
  );
  assert.equal(ev.some((e) => e.type === 'action.started' && e.actor === 'p1'), false);
  assert.equal(sim.getCombatant('p1')!.stamina, 0);

  // Advance past exhaust end (tick 75): regen starts.
  advance(sim, 46, idle('top'), idle('right'));
  assert.ok(sim.getCombatant('p1')!.stamina > 0.5);
  assert.equal(sim.getCombatant('p1')!.currentAction, null);
});

test('mace-shield hyper armor keeps the attack going through a light hit', () => {
  const sim = makeSim({ p2Kit: 'maceshield' });
  const ev = advance(
    sim,
    25,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
  );
  const hits = resolvedEvents(ev);
  const lightHit = hits.find((h) => h.attacker === 'p1');
  const heavyHit = hits.find((h) => h.attacker === 'p2');
  assert.ok(lightHit && lightHit.tick === 10);
  assert.equal(lightHit.damage, 14);
  assert.ok(heavyHit && heavyHit.tick === 24);
  assert.equal(heavyHit.damage, 39); // 34 blunt * 1.15 unarmored head
  assert.equal(sim.getCombatant('p2')!.hp, 86);
  assert.equal(sim.getCombatant('p1')!.hp, 61);
  assert.equal(sim.getCombatant('p2')!.stun, null);
});
