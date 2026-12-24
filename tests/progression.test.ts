import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bandageHealAmount,
  grantMastery,
  isPerkUnlocked,
  masteryLevel,
  repairAllArmor,
} from '../src/sim/progression.ts';
import { PatrolAgent } from '../src/sim/patrol.ts';
import {
  CAPTAIN_HP_MUL,
  buildEncounterWaves,
  enemyAIConfig,
} from '../src/sim/pveEncounters.ts';
import { findPerk } from '../src/data/perks.ts';

test('patrol state machine transitions garrison -> alert -> chase -> engage -> return', () => {
  const patrol = new PatrolAgent({ x: 0, z: 0 }, (p) => p);

  let r = patrol.update(0.1, { x: 20, z: 0 }, 0);
  assert.equal(patrol.state, 'garrison');
  assert.deepEqual(r.events, []);

  r = patrol.update(0.1, { x: 5, z: 0 }, 1);
  assert.equal(patrol.state, 'alert');
  assert.deepEqual(r.events, ['alert']);

  r = patrol.update(1.0, { x: 5, z: 0 }, 2);
  assert.equal(patrol.state, 'chase');
  assert.deepEqual(r.events, ['chase']);

  r = patrol.update(0.1, { x: 0.5, z: 0 }, 3);
  assert.ok(r.events.includes('engage'));

  patrol.reset(4);
  patrol.update(0.1, { x: 5, z: 0 }, 4);
  patrol.update(0.1, { x: 100, z: 0 }, 5); // alert gives up when player leaves
  assert.equal(patrol.state, 'return');
  for (let i = 0; i < 100 && patrol.state !== 'garrison'; i++) {
    patrol.update(0.1, { x: 100, z: 0 }, 6 + i);
  }
  assert.equal(patrol.state, 'garrison');
});

test('encounter definitions and enemy AI configs are pure and complete', () => {
  const camp = buildEncounterWaves('camp', '林地土匪营地');
  assert.equal(camp.length, 1);
  assert.deepEqual(camp[0]!.enemies.map((e) => e.baseKit), ['longsword', 'maceshield']);

  const trial = buildEncounterWaves('trial', '林地土匪营地');
  assert.equal(trial.length, 2);
  assert.deepEqual(trial[1]!.enemies.map((e) => e.baseKit), ['crossbow', 'axe']);
  assert.ok(trial[1]!.enemies[1]!.name.includes('队长'));

  const patrol = buildEncounterWaves('patrol', '林地土匪营地');
  assert.equal(patrol.length, 1);
  assert.deepEqual(patrol[0]!.enemies.map((e) => e.baseKit), ['crossbow', 'maceshield_bulwark']);

  const crossbow = enemyAIConfig('p2', 'crossbow');
  assert.equal(crossbow.comboSkill, 0);
  assert.ok(crossbow.dodgeSkill > 0);
  const captain = enemyAIConfig('p3', 'axe', true, false);
  const enraged = enemyAIConfig('p3', 'axe', true, true);
  assert.ok(enraged.aggression > captain.aggression);
  assert.ok(enraged.comboSkill > captain.comboSkill);
  assert.equal(CAPTAIN_HP_MUL, 1.25);
});

test('progression helpers grant mastery, unlock perks and repair armor atomically', () => {
  const state = {
    gold: 20,
    bandages: 2,
    flags: {
      campCleared: true,
      seal: false,
      clockOpened: false,
      beaconFixed: false,
      arenaUnlocked: false,
    },
    mastery: {} as Record<string, number>,
    perks: [] as string[],
    armorDurability: { plate: 50 },
    stats: { trialsWon: 0 },
  };

  const gained = grantMastery(state, 'spear_pike', 180, 2);
  assert.equal(gained.family, 'spear');
  assert.equal(gained.xp, 140);
  assert.equal(masteryLevel(state.mastery.spear ?? 0), 2);
  assert.equal(isPerkUnlocked(findPerk('perk.iron_skin')!, state), true);
  assert.equal(isPerkUnlocked(findPerk('perk.spear_dance')!, state), true);
  assert.equal(isPerkUnlocked(findPerk('perk.bloodthirst')!, state), false);

  assert.equal(bandageHealAmount(160), 56);
  const repaired = repairAllArmor(state, ['unarmored', 'plate']);
  assert.equal(repaired.ok, true);
  assert.equal(repaired.cost, 12); // 170 - 50 = 120 durability => 12 gold
  assert.equal(state.armorDurability.plate, 170);
  assert.equal(state.gold, 8);
  const broke = repairAllArmor({ gold: 0, armorDurability: { plate: 100 } }, ['plate']);
  assert.equal(broke.ok, false);
  assert.equal(broke.cost, 7);
});
