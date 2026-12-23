import {
  ARMOR_PROFILES,
  WEAPON_KITS,
  type ArmorProfile,
  type WeaponKitDef,
} from '../data/index.ts';
import { validateContent } from '../data/validate.ts';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutDef } from '../data/world.ts';
import { CODEX_ENTRIES, CONCEPTS, LORE_DOCS } from '../lore/mvpLore.ts';
import type { CodexEntry, ConceptDef, LoreDoc } from '../lore/types.ts';
import { validateLore } from '../lore/mvpLore.ts';
import {
  BEACON_PROTOCOL_PUZZLE,
  DEADLOCK_CLOISTER_PUZZLE,
  LOGIC_GATE_PUZZLE,
} from '../puzzles/mvpPuzzles.ts';
import type {
  BeaconProtocolPuzzleDef,
  LockGraphPuzzleDef,
  LogicCircuitPuzzleDef,
} from '../puzzles/types.ts';
import {
  validateBeaconPuzzle,
  validateLockGraphPuzzle,
  validateLogicCircuitPuzzle,
} from '../puzzles/index.ts';

export interface RuntimeContent {
  kits: Record<string, WeaponKitDef>;
  armors: Record<string, ArmorProfile>;
}

export interface RuntimeLore {
  concepts: ConceptDef[];
  docs: LoreDoc[];
  codex: CodexEntry[];
}

export interface RuntimePuzzles {
  logicGate: LogicCircuitPuzzleDef;
  deadlockCloister: LockGraphPuzzleDef;
  beaconProtocol: BeaconProtocolPuzzleDef;
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function isFromEditor(): boolean {
  try {
    return new URLSearchParams(location.search).has('fromEditor');
  } catch {
    return false;
  }
}

function readOverride<T>(key: string): T | null {
  if (!isFromEditor()) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function getRuntimeContent(): RuntimeContent {
  const kits = clone(WEAPON_KITS) as Record<string, WeaponKitDef>;
  const armors = clone(ARMOR_PROFILES) as Record<string, ArmorProfile>;
  const ov = readOverride<Partial<RuntimeContent>>('kcd.editor.combat');
  if (ov?.kits && typeof ov.kits === 'object') {
    const candidateArmors = (ov.armors ?? armors) as Record<string, ArmorProfile>;
    if (validateContent(ov.kits as Record<string, WeaponKitDef>, candidateArmors).length === 0) {
      return { kits: ov.kits as Record<string, WeaponKitDef>, armors: candidateArmors };
    }
  }
  return { kits, armors };
}

export function getRuntimeWorldLayout(): WorldLayoutDef {
  const base = clone(DEFAULT_WORLD_LAYOUT);
  const ov = readOverride<WorldLayoutDef>('kcd.editor.world');
  if (
    ov &&
    ov.version === 1 &&
    Array.isArray(ov.pois) &&
    Array.isArray(ov.interactables) &&
    typeof ov.radius === 'number' &&
    ov.playerStart &&
    ov.pois.length > 0
  ) {
    return ov;
  }
  return base;
}

export function getRuntimeLore(): RuntimeLore {
  const base: RuntimeLore = {
    concepts: clone(CONCEPTS) as ConceptDef[],
    docs: clone(LORE_DOCS) as LoreDoc[],
    codex: clone(CODEX_ENTRIES) as CodexEntry[],
  };
  const ov = readOverride<RuntimeLore>('kcd.editor.lore');
  if (ov?.concepts && ov?.docs && ov?.codex) {
    const ids = new Set<string>();
    for (const p of [LOGIC_GATE_PUZZLE, DEADLOCK_CLOISTER_PUZZLE, BEACON_PROTOCOL_PUZZLE]) ids.add(p.id);
    if (validateLore(ov.concepts, ov.docs, ov.codex, ids).length === 0) return ov;
  }
  return base;
}

export function getRuntimePuzzles(): RuntimePuzzles {
  const base: RuntimePuzzles = {
    logicGate: clone(LOGIC_GATE_PUZZLE),
    deadlockCloister: clone(DEADLOCK_CLOISTER_PUZZLE),
    beaconProtocol: clone(BEACON_PROTOCOL_PUZZLE),
  };
  const ov = readOverride<Partial<RuntimePuzzles>>('kcd.editor.puzzles');
  if (ov) {
    const out = { ...base };
    if (ov.logicGate && validateLogicCircuitPuzzle(ov.logicGate).length === 0) out.logicGate = ov.logicGate;
    if (ov.deadlockCloister && validateLockGraphPuzzle(ov.deadlockCloister).length === 0) {
      out.deadlockCloister = ov.deadlockCloister;
    }
    if (ov.beaconProtocol && validateBeaconPuzzle(ov.beaconProtocol).length === 0) {
      out.beaconProtocol = ov.beaconProtocol;
    }
    return out;
  }
  return base;
}
