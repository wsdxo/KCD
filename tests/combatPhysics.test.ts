import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSim } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import {
  LAUNCH_GRAVITY,
  canLaunchOutcome,
  launchProfileFor,
  stepAirBody,
  type AirBody,
} from '../src/sim/combatPhysics.ts';
import { ARMOR_PROFILES, DUEL_RULESET, PVE_RULESET, WEAPON_KITS } from '../src/data/index.ts';
import type { InputCommand, RulesetDef, SimEvent } from '../src/data/combatTypes.ts';

const CONTENT: CombatContent = { kits: WEAPON_KITS, armors: ARMOR_PROFILES };
const HEAVY_TOP = WEAPON_KITS.longsword!.actions.find((a) => a.id === 'longsword.heavy_top')!;
const GUARD_BREAK = WEAPON_KITS.longsword!.actions.find((a) => a.category === 'guardBreak')!;

const neutral = (stance: 'left' | 'top' | 'right' = 'top'): InputCommand => ({
  stance,
  move: { x: 0, z: 0 },
});

function input(
  stance: 'left' | 'top' | 'right',
  press: InputCommand['press'],
): InputCommand {
  return { stance, move: { x: 0, z: 0 }, press };
}

function makeSim(ruleset: RulesetDef = DUEL_RULESET): CombatSim {
  return new CombatSim({
    ruleset,
    content: CONTENT,
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: 'longsword',
        armorId: 'unarmored',
        pos: { x: -1.2, z: 0 },
      },
      {
        id: 'p2',
        team: 1,
        kitId: 'longsword',
        armorId: 'unarmored',
        pos: { x: 1.2, z: 0 },
      },
    ],
  });
}

function stepUntil(
  sim: CombatSim,
  ticks: number,
  p1: (tick: number) => InputCommand,
  p2: (tick: number) => InputCommand = () => neutral('top'),
): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    out.push(...sim.step({ p1: p1(sim.state.tick), p2: p2(sim.state.tick) }));
  }
  return out;
}

test('launch policy: PvP finisher allows guard breaks and chained heavies only', () => {
  assert.equal(DUEL_RULESET.pvpLaunch, 'finisher');
  assert.equal(PVE_RULESET.pvpLaunch, 'full');
  assert.equal(canLaunchOutcome('off', GUARD_BREAK, 'guardBroken', false), false);
  assert.equal(canLaunchOutcome('finisher', GUARD_BREAK, 'guardBroken', false), true);
  assert.equal(canLaunchOutcome('finisher', HEAVY_TOP, 'hit', false), false);
  assert.equal(canLaunchOutcome('finisher', HEAVY_TOP, 'hit', true), true);
  assert.equal(canLaunchOutcome('full', HEAVY_TOP, 'hit', false), true);
  assert.equal(canLaunchOutcome('full', WEAPON_KITS.longsword!.actions.find((a) => a.id === 'longsword.light_top')!, 'hit', false), false);

  const profile = launchProfileFor('finisher', GUARD_BREAK, 'guardBroken', false, { x: 3, z: 4 });
  assert.ok(profile);
  assert.equal(profile.vy, 3);
  assert.ok(Math.abs(Math.sqrt(profile.vx * profile.vx + profile.vz * profile.vz) - 1.7) < 1e-9);
  assert.ok(profile.vx > 0 && profile.vz > 0);
  assert.equal(profile.recoveryTicks, 8);
  assert.equal(profile.immunityTicks, 24);

  const chained = launchProfileFor('finisher', HEAVY_TOP, 'hit', true, { x: 1, z: 0 });
  assert.ok(chained && chained.vy >= 2.5 && chained.vy <= 3.3);
  const full = launchProfileFor('full', HEAVY_TOP, 'hit', false, { x: 1, z: 0 });
  assert.ok(full && full.vy >= 4.2 && full.vy <= 6.0);
});

test('air ballistics: semi-implicit integration, landing, and arena wall bounce', () => {
  const body: AirBody = { pos: { x: 0, z: 0 }, y: 0, vy: 3, airVx: 1.7, airVz: 0 };
  const first = stepAirBody(body, 1 / 60, 9);
  assert.equal(first.landed, false);
  assert.ok(Math.abs(body.vy - (3 - LAUNCH_GRAVITY / 60)) < 1e-12);
  assert.ok(Math.abs(body.y - body.vy / 60) < 1e-12);

  let maxY = 0;
  let ticks = 1;
  let landed = false;
  let impactSpeed = 0;
  while (ticks < 120 && !landed) {
    const result = stepAirBody(body, 1 / 60, 9);
    maxY = Math.max(maxY, body.y);
    ticks += 1;
    landed = result.landed;
    impactSpeed = result.impactSpeed;
  }
  assert.equal(landed, true);
  assert.ok(ticks >= 34 && ticks <= 40, `unexpected air time ${ticks}`);
  assert.ok(maxY > 0.42 && maxY < 0.47, `unexpected apex ${maxY}`);
  assert.ok(body.pos.x > 0.6 && body.pos.x < 0.9, `unexpected travel ${body.pos.x}`);
  assert.equal(body.y, 0);
  assert.equal(body.vy, 0);
  assert.equal(body.airVx, 0);
  assert.ok(impactSpeed > 2.6 && impactSpeed < 3.2);

  const wall: AirBody = { pos: { x: 8.99, z: 0 }, y: 1, vy: 1, airVx: 2, airVz: 0 };
  const hit = stepAirBody(wall, 1 / 60, 9);
  assert.equal(hit.landed, false);
  assert.ok(hit.wallImpact > 0);
  assert.ok(wall.pos.x <= 9 + 1e-9);
  assert.ok(wall.airVx < 0);
});

test('duel finisher: guard break launches, airborne fighter cannot act, then lands', () => {
  const sim = makeSim(DUEL_RULESET);
  const events = stepUntil(
    sim,
    80,
    (tick) => (tick === 0 ? input('top', { guardBreak: true }) : neutral('top')),
    (tick) => (tick === 20 ? input('top', { light: true }) : neutral('top')),
  );
  const launched = events.find((e) => e.type === 'body.launched');
  assert.ok(launched && launched.type === 'body.launched');
  assert.equal(launched.actor, 'p2');
  assert.equal(launched.source, 'p1');
  assert.ok(launched.vy >= 2.9 && launched.vy <= 3.2, `unexpected guard-break vy ${launched.vy}`);

  const landed = events.find((e) => e.type === 'body.landed');
  assert.ok(landed && landed.type === 'body.landed');
  assert.equal(landed.actor, 'p2');
  assert.ok(landed.impactSpeed > 2.5);
  assert.ok(landed.tick > launched.tick + 30);
  assert.equal(
    events.some((e) => e.type === 'action.started' && e.actor === 'p2'),
    false,
    'airborne fighter must not start actions from buffered input',
  );

  const p2 = sim.getCombatant('p2')!;
  assert.equal(p2.y, 0);
  assert.equal(p2.airborne, false);
  assert.equal(p2.vy, 0);
  assert.ok(p2.pos.x > 1.6);
  assert.ok(p2.launchImmunityUntilTick >= landed.tick + 24);
  assert.equal(p2.hp, 100);
});

test('duel finisher: direct heavy does not launch, chained heavy finisher does', () => {
  const direct = makeSim(DUEL_RULESET);
  const directEvents = stepUntil(
    direct,
    30,
    (tick) => (tick === 0 ? input('top', { heavy: true }) : neutral('top')),
    () => neutral('right'),
  );
  assert.ok(
    directEvents.some(
      (e) => e.type === 'action.resolved' && e.outcome === 'hit' && e.abilityId === 'longsword.heavy_top',
    ),
  );
  assert.equal(
    directEvents.some((e) => e.type === 'body.launched'),
    false,
  );
  assert.equal(direct.getCombatant('p2')!.airborne, false);

  const chained = makeSim(DUEL_RULESET);
  let landedTick = -1;
  let sawChained = false;
  let sawLaunch = false;
  const events: SimEvent[] = [];
  for (let i = 0; i < 90; i++) {
    const tick = chained.state.tick;
    const p1 =
      tick === 0
        ? input('top', { light: true })
        : tick === 7
          ? input('top', { heavy: true })
          : neutral('top');
    const stepEvents = chained.step({ p1, p2: neutral('right') });
    events.push(...stepEvents);
    for (const ev of stepEvents) {
      if (ev.type === 'action.started' && ev.abilityId === 'longsword.heavy_top' && ev.chained) {
        sawChained = true;
      }
      if (ev.type === 'body.launched') {
        sawLaunch = true;
        assert.ok(ev.vy >= 2.5 && ev.vy <= 3.3);
      }
      if (ev.type === 'body.landed') {
        landedTick = ev.tick;
        const p2 = chained.getCombatant('p2')!;
        assert.equal(p2.y, 0);
        assert.equal(p2.airborne, false);
        assert.equal(p2.stun?.kind, 'landed');
        assert.ok(p2.launchImmunityUntilTick >= ev.tick + 24);
      }
    }
  }
  assert.equal(sawChained, true);
  assert.equal(sawLaunch, true);
  assert.ok(landedTick > 0);
});

test('PVE full mode launches direct heavy hits; legacy/off ruleset disables vertical launch', () => {
  const pve = makeSim(PVE_RULESET);
  const pveEvents = stepUntil(
    pve,
    25,
    (tick) => (tick === 0 ? input('top', { heavy: true }) : neutral('top')),
    () => neutral('right'),
  );
  const launch = pveEvents.find((e) => e.type === 'body.launched');
  assert.ok(launch && launch.type === 'body.launched');
  assert.ok(launch.vy >= 4.2 && launch.vy <= 6.0);
  assert.equal(pve.getCombatant('p2')!.airborne, true);
  assert.ok(pve.getCombatant('p2')!.y > 0);

  const off = makeSim({ ...DUEL_RULESET, pvpLaunch: 'off' });
  const offEvents = stepUntil(off, 60, (tick) =>
    tick === 0 ? input('top', { guardBreak: true }) : neutral('top'),
  );
  assert.equal(
    offEvents.some((e) => e.type === 'body.launched'),
    false,
  );
  assert.equal(off.getCombatant('p2')!.airborne, false);
  assert.equal(off.getCombatant('p2')!.y, 0);
});
