import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWaveCarry,
  cloneProgressSnapshot,
  encounterTotals,
  restoreProgressSnapshot,
  settleEncounterVictory,
  type EncounterProgress,
} from '../src/sim/pveSettlement.ts';

function makeProgress(overrides: Partial<EncounterProgress> = {}): EncounterProgress {
  return {
    gold: 10,
    bandages: 1,
    flags: {
      campCleared: false,
      token: false,
      seal: false,
      clockOpened: false,
      beaconFixed: false,
      arenaUnlocked: false,
    },
    mastery: {},
    perks: [],
    armorDurability: {},
    stats: { kills: 0, trialsWon: 0 },
    ...overrides,
  };
}

const wave = (hp: number, stamina: number, damageDealt: number, damageTaken: number, kills: number) => ({
  hp,
  maxHp: 100,
  stamina,
  maxStamina: 80,
  damageDealt,
  damageTaken,
  kills,
});

test('encounter carry: restores 12% HP and 15% stamina, clamps, and accumulates totals', () => {
  const first = buildWaveCarry(null, wave(80, 40, 60, 30, 1), 'gambeson', 'longsword');
  assert.deepEqual(first, {
    hp: 92,
    stamina: 52,
    maxHp: 100,
    maxStamina: 80,
    damageDealt: 60,
    damageTaken: 30,
    kills: 1,
    armorId: 'gambeson',
    kitId: 'longsword',
  });

  const second = buildWaveCarry(first, wave(5, 1, 90, 40, 1), 'gambeson', 'longsword');
  assert.equal(second.hp, 17);
  assert.equal(second.stamina, 13);
  assert.equal(second.damageDealt, 150);
  assert.equal(second.damageTaken, 70);
  assert.equal(second.kills, 2);

  const clamped = buildWaveCarry(
    null,
    { ...wave(99, 79, 0, 0, 0), maxHp: 100, maxStamina: 80 },
    'unarmored',
    'spear',
  );
  assert.equal(clamped.hp, 100);
  assert.equal(clamped.stamina, 80);
  assert.deepEqual(encounterTotals(clamped, wave(0, 0, 10, 5, 1)), {
    damageDealt: 10,
    damageTaken: 5,
    kills: 1,
  });
});

test('camp victory settlement grants token, rewards, mastery, and armor wear', () => {
  const progress = makeProgress();
  const result = settleEncounterVictory(progress, {
    kind: 'camp',
    kitId: 'longsword',
    armorId: 'gambeson',
    resolvedKitId: 'longsword',
    resolvedArmorId: 'gambeson',
    totals: { damageDealt: 120, damageTaken: 30, kills: 2 },
  });
  assert.equal(result.power, 1);
  assert.equal(result.rewardGold, 45);
  assert.equal(result.rewardBandages, 2);
  assert.equal(progress.gold, 55);
  assert.equal(progress.bandages, 3);
  assert.equal(progress.flags.campCleared, true);
  assert.equal(progress.flags.token, true);
  assert.equal(progress.stats.kills, 2);
  assert.equal(progress.stats.trialsWon, 0);
  assert.equal(result.mastery.family, 'longsword');
  assert.equal(result.mastery.xp, 110);
  assert.equal(result.mastery.level, 2);
  assert.equal(result.mastery.leveled, true);
  assert.equal(result.armorMax, 90);
  assert.equal(result.armorNow, 84);
});

test('patrol victory settlement pays lighter rewards and keeps trial flags untouched', () => {
  const progress = makeProgress();
  const result = settleEncounterVictory(progress, {
    kind: 'patrol',
    kitId: 'crossbow',
    armorId: 'gambeson',
    resolvedKitId: 'longsword',
    resolvedArmorId: 'gambeson',
    totals: { damageDealt: 40, damageTaken: 10, kills: 1 },
  });
  assert.equal(result.power, 1);
  assert.equal(result.rewardGold, 25);
  assert.equal(result.rewardBandages, 1);
  assert.equal(progress.gold, 35);
  assert.equal(progress.bandages, 2);
  assert.equal(progress.stats.kills, 1);
  assert.equal(progress.stats.trialsWon, 0);
  assert.equal(progress.flags.campCleared, false);
  assert.equal(result.mastery.family, 'crossbow');
  assert.equal(result.mastery.xp, 45);
  assert.equal(result.armorNow, 88);
});

test('trial victory settlement counts a clear and derives power from resolved gear', () => {
  const progress = makeProgress();
  const result = settleEncounterVictory(progress, {
    kind: 'trial',
    kitId: 'spear',
    armorId: 'mail',
    resolvedKitId: 'spear',
    resolvedArmorId: 'mail',
    totals: { damageDealt: 180, damageTaken: 50, kills: 2 },
  });
  assert.equal(result.power, 1.5);
  assert.equal(result.rewardGold, 60);
  assert.equal(result.rewardBandages, 2);
  assert.equal(progress.gold, 70);
  assert.equal(progress.bandages, 3);
  assert.equal(progress.stats.kills, 2);
  assert.equal(progress.stats.trialsWon, 1);
  assert.equal(result.mastery.family, 'spear');
  assert.equal(result.mastery.xp, 140);
  assert.equal(result.armorMax, 130);
  assert.equal(result.armorNow, 120);
});

test('elite affix loot adds 10 bonus gold per affixed enemy', () => {
  const progress = makeProgress();
  const result = settleEncounterVictory(progress, {
    kind: 'trial',
    kitId: 'longsword',
    armorId: 'gambeson',
    resolvedKitId: 'longsword',
    resolvedArmorId: 'gambeson',
    eliteAffixes: 4,
    totals: { damageDealt: 100, damageTaken: 20, kills: 4 },
  });
  assert.equal(result.rewardGold, 60);
  assert.equal(result.eliteGold, 40);
  assert.equal(progress.gold, 110);
  assert.equal(progress.stats.kills, 4);
});

test('bounty victory pays repeatable gold/bandages plus elite loot', () => {
  const progress = makeProgress();
  const result = settleEncounterVictory(progress, {
    kind: 'bounty',
    kitId: 'axe',
    armorId: 'gambeson',
    resolvedKitId: 'axe',
    resolvedArmorId: 'gambeson',
    eliteAffixes: 2,
    totals: { damageDealt: 90, damageTaken: 25, kills: 2 },
  });
  assert.equal(result.rewardGold, 80);
  assert.equal(result.rewardBandages, 3);
  assert.equal(result.eliteGold, 20);
  assert.equal(progress.gold, 110);
  assert.equal(progress.bandages, 4);
  assert.equal(progress.stats.kills, 2);
  assert.equal(progress.stats.trialsWon, 0);
  assert.equal(result.armorNow, 85);
});

test('defeat restores a deep snapshot without sharing nested references', () => {
  const snapshot = makeProgress({
    gold: 42,
    flags: {
      campCleared: true,
      token: true,
      seal: false,
      clockOpened: false,
      beaconFixed: false,
      arenaUnlocked: false,
    },
    mastery: { longsword: 80 },
    armorDurability: { gambeson: 90 },
    stats: { kills: 3, trialsWon: 1 },
  });
  const progress = cloneProgressSnapshot(snapshot);
  progress.gold = 0;
  progress.bandages = 0;
  progress.flags.campCleared = false;
  progress.mastery.longsword = 0;
  progress.armorDurability.gambeson = 10;
  progress.stats.kills = 99;

  restoreProgressSnapshot(progress, snapshot);
  assert.deepEqual(progress, snapshot);
  progress.mastery.longsword = 999;
  assert.equal(snapshot.mastery.longsword, 80);
});
