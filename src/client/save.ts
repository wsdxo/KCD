import { DEFAULT_WORLD_LAYOUT } from '../data/world.ts';

export interface GameProgress {
  version: typeof SAVE_VERSION;
  questStage: 0 | 1 | 2 | 3 | 4;
  flags: {
    token: boolean;
    seal: boolean;
    campCleared: boolean;
    arenaUnlocked: boolean;
    beaconFixed: boolean;
    clockOpened: boolean;
  };
  player: {
    x: number;
    z: number;
    facing: number;
    kitId: string;
    armorId: string;
  };
  attributes: {
    strength: number;
  };
  gold: number;
  bandages: number;
  /** Weapon-family mastery XP keyed by longsword / maceshield / spear / axe. */
  mastery: Record<string, number>;
  /** Equipped perk ids (max 2). */
  perks: string[];
  /** Remaining durability per armor id. */
  armorDurability: Record<string, number>;
  lore: {
    readDocs: string[];
    unlockedCodex: string[];
    solvedPuzzles: string[];
    hintLevels: Record<string, number>;
  };
  stats: {
    kills: number;
    trialsWon: number;
    pvpWins: number;
    pvpLosses: number;
    playTime: number;
  };
}

export const SAVE_VERSION = 3 as const;
export const SAVE_STORAGE_KEY = 'kcd_webarpg_save_v3';
export const LEGACY_SAVE_STORAGE_KEY = 'kcd_webarpg_save_v1';
export const LEGACY_SAVE_STORAGE_KEY_V2 = 'kcd_webarpg_save_v2';

export interface SaveEnvelope {
  version: typeof SAVE_VERSION;
  data: GameProgress;
}

type SaveRecord = Record<string, unknown>;
type Migration = (data: SaveRecord) => SaveRecord;

function isRecord(value: unknown): value is SaveRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number, min = -Infinity): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, value) : fallback;
}

function nonNegativeInt(value: unknown, fallback: number): number {
  return Math.floor(finiteNumber(value, fallback, 0));
}

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function numberRecord(value: unknown, min = 0): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'number' && Number.isFinite(entry)) out[key] = Math.max(min, entry);
  }
  return out;
}

function migrateV1ToV2(data: SaveRecord): SaveRecord {
  return { ...data, version: 2 };
}

function migrateV2ToV3(data: SaveRecord): SaveRecord {
  return {
    ...data,
    version: 3,
    attributes: isRecord(data.attributes) ? data.attributes : {},
  };
}

/** Ordered migration chain. Each entry upgrades a record from key version to key + 1. */
const MIGRATIONS: Record<number, Migration> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
};

function extractVersioned(raw: unknown): { version: number; data: SaveRecord } | null {
  if (!isRecord(raw)) return null;
  const version = raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  if (version === SAVE_VERSION) {
    return isRecord(raw.data) ? { version, data: raw.data } : null;
  }
  if (version > SAVE_VERSION) return null;
  // Legacy saves stored the progress object directly at the top level. Also accept an
  // early envelope shape so future migrations do not need a special case.
  return { version, data: isRecord(raw.data) ? raw.data : raw };
}

function normalizeProgress(source: SaveRecord): GameProgress {
  const base = defaultProgress();
  const flags = isRecord(source.flags) ? source.flags : {};
  const player = isRecord(source.player) ? source.player : {};
  const attributes = isRecord(source.attributes) ? source.attributes : {};
  const lore = isRecord(source.lore) ? source.lore : {};
  const stats = isRecord(source.stats) ? source.stats : {};
  const questStage = Math.min(4, nonNegativeInt(source.questStage, base.questStage));

  return {
    version: SAVE_VERSION,
    questStage: questStage as GameProgress['questStage'],
    flags: {
      token: booleanValue(flags.token, base.flags.token),
      seal: booleanValue(flags.seal, base.flags.seal),
      campCleared: booleanValue(flags.campCleared, base.flags.campCleared),
      arenaUnlocked: booleanValue(flags.arenaUnlocked, base.flags.arenaUnlocked),
      beaconFixed: booleanValue(flags.beaconFixed, base.flags.beaconFixed),
      clockOpened: booleanValue(flags.clockOpened, base.flags.clockOpened),
    },
    player: {
      x: finiteNumber(player.x, base.player.x),
      z: finiteNumber(player.z, base.player.z),
      facing: finiteNumber(player.facing, base.player.facing),
      kitId: nonEmptyString(player.kitId, base.player.kitId),
      armorId: nonEmptyString(player.armorId, base.player.armorId),
    },
    attributes: {
      strength: Math.min(30, finiteNumber(attributes.strength, base.attributes.strength, 1)),
    },
    gold: nonNegativeInt(source.gold, base.gold),
    bandages: nonNegativeInt(source.bandages, base.bandages),
    mastery: numberRecord(source.mastery),
    perks: stringArray(source.perks).slice(0, 2),
    armorDurability: numberRecord(source.armorDurability),
    lore: {
      readDocs: stringArray(lore.readDocs),
      unlockedCodex: stringArray(lore.unlockedCodex),
      solvedPuzzles: stringArray(lore.solvedPuzzles),
      hintLevels: numberRecord(lore.hintLevels),
    },
    stats: {
      kills: nonNegativeInt(stats.kills, base.stats.kills),
      trialsWon: nonNegativeInt(stats.trialsWon, base.stats.trialsWon),
      pvpWins: nonNegativeInt(stats.pvpWins, base.stats.pvpWins),
      pvpLosses: nonNegativeInt(stats.pvpLosses, base.stats.pvpLosses),
      playTime: finiteNumber(stats.playTime, base.stats.playTime, 0),
    },
  };
}

/** Parses, migrates, validates and normalizes a serialized save. Returns null for invalid data. */
export function parseSave(raw: string | null): GameProgress | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const versioned = extractVersioned(parsed);
    if (!versioned) return null;
    let { version } = versioned;
    let data = versioned.data;
    while (version < SAVE_VERSION) {
      const migration = MIGRATIONS[version];
      if (!migration) return null;
      data = migration(data);
      version += 1;
    }
    return normalizeProgress(data);
  } catch {
    return null;
  }
}

export function serializeSave(progress: GameProgress): string {
  const envelope: SaveEnvelope = {
    version: SAVE_VERSION,
    data: { ...progress, version: SAVE_VERSION },
  };
  return JSON.stringify(envelope);
}

export function defaultProgress(): GameProgress {
  return {
    version: SAVE_VERSION,
    questStage: 0,
    flags: {
      token: false,
      seal: false,
      campCleared: false,
      arenaUnlocked: false,
      beaconFixed: false,
      clockOpened: false,
    },
    player: {
      x: DEFAULT_WORLD_LAYOUT.playerStart.x,
      z: DEFAULT_WORLD_LAYOUT.playerStart.z,
      facing: 0.4,
      kitId: 'longsword',
      armorId: 'gambeson',
    },
    attributes: {
      strength: 10,
    },
    gold: 0,
    bandages: 2,
    mastery: {},
    perks: [],
    armorDurability: {},
    lore: {
      readDocs: [],
      unlockedCodex: [],
      solvedPuzzles: [],
      hintLevels: {},
    },
    stats: {
      kills: 0,
      trialsWon: 0,
      pvpWins: 0,
      pvpLosses: 0,
      playTime: 0,
    },
  };
}

export class SaveStore {
  load(): GameProgress | null {
    try {
      const current = localStorage.getItem(SAVE_STORAGE_KEY);
      if (current) return parseSave(current);
      const legacy =
        localStorage.getItem(LEGACY_SAVE_STORAGE_KEY_V2) ??
        localStorage.getItem(LEGACY_SAVE_STORAGE_KEY);
      const migrated = parseSave(legacy);
      if (!migrated) return null;
      try {
        localStorage.setItem(SAVE_STORAGE_KEY, serializeSave(migrated));
      } catch {
        /* keep playing from memory if storage is unavailable */
      }
      return migrated;
    } catch {
      return null;
    }
  }

  save(progress: GameProgress): void {
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, serializeSave(progress));
    } catch {
      /* private mode / storage full */
    }
  }

  reset(): void {
    try {
      localStorage.removeItem(SAVE_STORAGE_KEY);
      localStorage.removeItem(LEGACY_SAVE_STORAGE_KEY);
      localStorage.removeItem(LEGACY_SAVE_STORAGE_KEY_V2);
    } catch {
      /* ignore */
    }
  }
}
