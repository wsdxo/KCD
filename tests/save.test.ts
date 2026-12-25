import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_SAVE_STORAGE_KEY,
  LEGACY_SAVE_STORAGE_KEY_V2,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  SaveStore,
  defaultProgress,
  parseSave,
  serializeSave,
} from '../src/client/save.ts';

test('save: legacy v1 progress migrates to current envelope data', () => {
  const legacy = {
    version: 1,
    questStage: 3,
    flags: { token: true, seal: false, campCleared: true },
    player: { x: 12, z: -4, facing: 0.75, kitId: 'spear', armorId: 'mail' },
    gold: 120,
    bandages: 5,
    mastery: { spear: 42 },
    perks: ['duelist', 'ironhide', 'overflow'],
    armorDurability: { mail: 12 },
    lore: {
      readDocs: ['lore.a'],
      unlockedCodex: ['lore.b'],
      solvedPuzzles: ['puzzle.a'],
      hintLevels: { 'puzzle.a': 2 },
    },
    stats: { kills: 7, trialsWon: 2, pvpWins: 1, pvpLosses: 3, playTime: 123.4 },
  };

  const migrated = parseSave(JSON.stringify(legacy));
  assert.ok(migrated);
  assert.equal(migrated.version, SAVE_VERSION);
  assert.equal(migrated.questStage, 3);
  assert.equal(migrated.flags.token, true);
  assert.equal(migrated.flags.arenaUnlocked, false);
  assert.deepEqual(migrated.player, legacy.player);
  assert.equal(migrated.gold, 120);
  assert.equal(migrated.bandages, 5);
  assert.deepEqual(migrated.perks, ['duelist', 'ironhide']);
  assert.deepEqual(migrated.mastery, { spear: 42 });
  assert.deepEqual(migrated.lore.hintLevels, { 'puzzle.a': 2 });
  assert.equal(migrated.stats.playTime, 123.4);
});

test('save: current envelope round-trips through serializeSave and parseSave', () => {
  const progress = defaultProgress();
  progress.gold = 88;
  progress.flags.campCleared = true;
  progress.perks = ['duelist'];

  const raw = serializeSave(progress);
  const envelope = JSON.parse(raw) as { version: number; data: { version: number } };
  assert.equal(envelope.version, SAVE_VERSION);
  assert.equal(envelope.data.version, SAVE_VERSION);

  const parsed = parseSave(raw);
  assert.deepEqual(parsed, progress);
});

test('save: v2 envelope migrates to attributes.strength default 10', () => {
  const v2 = {
    version: 2,
    data: {
      version: 2,
      questStage: 1,
      flags: { campCleared: true },
      player: { x: 3, z: 4, facing: 0.5, kitId: 'axe', armorId: 'mail' },
      gold: 42,
      bandages: 3,
    },
  };
  const migrated = parseSave(JSON.stringify(v2));
  assert.ok(migrated);
  assert.equal(migrated.version, SAVE_VERSION);
  assert.equal(migrated.attributes.strength, 10);
  assert.equal(migrated.gold, 42);
  assert.equal(migrated.player.kitId, 'axe');
});

test('save: invalid or unsupported payloads are rejected', () => {
  assert.equal(parseSave(null), null);
  assert.equal(parseSave(''), null);
  assert.equal(parseSave('not-json'), null);
  assert.equal(parseSave('[]'), null);
  assert.equal(parseSave('{}'), null);
  assert.equal(parseSave(JSON.stringify({ version: 0, data: {} })), null);
  assert.equal(parseSave(JSON.stringify({ version: SAVE_VERSION + 1, data: {} })), null);
  assert.equal(parseSave(JSON.stringify({ version: SAVE_VERSION })), null);
});

test('save: malformed fields are clamped and defaulted', () => {
  const parsed = parseSave(
    JSON.stringify({
      version: SAVE_VERSION,
      data: {
        questStage: 99,
        flags: { token: 'yes' },
        player: { x: 'bad', facing: Number.NaN, kitId: '' },
        gold: -50,
        bandages: 'many',
        mastery: { spear: 10, broken: 'x' },
        perks: [1, 'duelist', 'ironhide', 'extra'],
        lore: { readDocs: 'bad', hintLevels: { gate: -2, bad: 'x' } },
        stats: { kills: -4, pvpWins: 2.9, playTime: -10 },
      },
    }),
  );
  const base = defaultProgress();
  assert.ok(parsed);
  assert.equal(parsed.questStage, 4);
  assert.equal(parsed.flags.token, false);
  assert.equal(parsed.player.x, base.player.x);
  assert.equal(parsed.player.facing, base.player.facing);
  assert.equal(parsed.player.kitId, base.player.kitId);
  assert.equal(parsed.gold, 0);
  assert.equal(parsed.bandages, base.bandages);
  assert.deepEqual(parsed.mastery, { spear: 10 });
  assert.deepEqual(parsed.perks, ['duelist', 'ironhide']);
  assert.deepEqual(parsed.lore.readDocs, []);
  assert.deepEqual(parsed.lore.hintLevels, { gate: 0 });
  assert.equal(parsed.stats.kills, 0);
  assert.equal(parsed.stats.pvpWins, 2);
  assert.equal(parsed.stats.playTime, 0);
});

test('save: SaveStore reads legacy key, writes current key, and reset clears all', () => {
  const storage = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  };
  const previous = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = fakeStorage;
  try {
    storage.set(
      LEGACY_SAVE_STORAGE_KEY,
      JSON.stringify({ version: 1, gold: 33, flags: { campCleared: true } }),
    );
    const store = new SaveStore();
    const loaded = store.load();
    assert.ok(loaded);
    assert.equal(loaded.version, SAVE_VERSION);
    assert.equal(loaded.gold, 33);
    assert.equal(loaded.flags.campCleared, true);
    const written = storage.get(SAVE_STORAGE_KEY);
    assert.ok(written);
    assert.equal(JSON.parse(written).version, SAVE_VERSION);

    store.reset();
    assert.equal(storage.has(SAVE_STORAGE_KEY), false);
    assert.equal(storage.has(LEGACY_SAVE_STORAGE_KEY), false);
    assert.equal(storage.has(LEGACY_SAVE_STORAGE_KEY_V2), false);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = previous;
  }
});
