import { DEFAULT_WORLD_LAYOUT } from '../data/world.ts';

export interface GameProgress {
  version: 1;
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
    kitId: 'longsword' | 'maceshield';
    armorId: 'unarmored' | 'gambeson' | 'mail';
  };
  gold: number;
  lore: {
    readDocs: string[];
    unlockedCodex: string[];
    solvedPuzzles: string[];
    hintLevels: Record<string, number>;
  };
  stats: {
    kills: number;
    pvpWins: number;
    pvpLosses: number;
    playTime: number;
  };
}

const KEY = 'kcd_webarpg_save_v1';

export function defaultProgress(): GameProgress {
  return {
    version: 1,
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
    gold: 0,
    lore: {
      readDocs: [],
      unlockedCodex: [],
      solvedPuzzles: [],
      hintLevels: {},
    },
    stats: {
      kills: 0,
      pvpWins: 0,
      pvpLosses: 0,
      playTime: 0,
    },
  };
}

export class SaveStore {
  load(): GameProgress | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as Partial<GameProgress>;
      if (!data || data.version !== 1) return null;
      const base = defaultProgress();
      return {
        ...base,
        ...data,
        flags: { ...base.flags, ...(data.flags ?? {}) },
        player: { ...base.player, ...(data.player ?? {}) },
        lore: {
          readDocs: data.lore?.readDocs ?? [],
          unlockedCodex: data.lore?.unlockedCodex ?? [],
          solvedPuzzles: data.lore?.solvedPuzzles ?? [],
          hintLevels: data.lore?.hintLevels ?? {},
        },
        stats: { ...base.stats, ...(data.stats ?? {}) },
      };
    } catch {
      return null;
    }
  }

  save(progress: GameProgress): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(progress));
    } catch {
      /* private mode / storage full */
    }
  }

  reset(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}
