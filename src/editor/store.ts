import { create } from 'zustand';
import { produce } from 'immer';
import { ARMOR_PROFILES, WEAPON_KITS } from '../data/index.ts';
import type { ArmorProfile, WeaponKitDef } from '../data/combatTypes.ts';
import { validateContent } from '../data/validate.ts';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutDef } from '../data/world.ts';
import { CODEX_ENTRIES, CONCEPTS, LORE_DOCS, validateLore } from '../lore/mvpLore.ts';
import type { CodexEntry, ConceptDef, LoreDoc } from '../lore/types.ts';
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
  solveLogicCircuit,
  findMinimumReleaseSets,
  validateBeaconPuzzle,
  validateLockGraphPuzzle,
  validateLogicCircuitPuzzle,
} from '../puzzles/index.ts';

export type EditorMode = 'world' | 'combat' | 'lore' | 'assets';
export type PuzzleKey = 'logicGate' | 'deadlockCloister' | 'beaconProtocol';

export interface EditorLore {
  concepts: ConceptDef[];
  docs: LoreDoc[];
  codex: CodexEntry[];
}

export interface EditorPuzzles {
  logicGate: LogicCircuitPuzzleDef;
  deadlockCloister: LockGraphPuzzleDef;
  beaconProtocol: BeaconProtocolPuzzleDef;
}

export interface EditorDoc {
  kits: Record<string, WeaponKitDef>;
  armors: Record<string, ArmorProfile>;
  layout: WorldLayoutDef;
  lore: EditorLore;
  puzzles: EditorPuzzles;
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  mode: EditorMode;
  message: string;
}

export const STORAGE_KEYS = {
  combat: 'kcd.editor.combat',
  world: 'kcd.editor.world',
  lore: 'kcd.editor.lore',
  puzzles: 'kcd.editor.puzzles',
  settings: 'kcd.editor.settings',
} as const;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function defaultDoc(): EditorDoc {
  return {
    kits: clone(WEAPON_KITS) as Record<string, WeaponKitDef>,
    armors: clone(ARMOR_PROFILES) as Record<string, ArmorProfile>,
    layout: clone(DEFAULT_WORLD_LAYOUT),
    lore: {
      concepts: clone(CONCEPTS) as ConceptDef[],
      docs: clone(LORE_DOCS) as LoreDoc[],
      codex: clone(CODEX_ENTRIES) as CodexEntry[],
    },
    puzzles: {
      logicGate: clone(LOGIC_GATE_PUZZLE),
      deadlockCloister: clone(DEADLOCK_CLOISTER_PUZZLE),
      beaconProtocol: clone(BEACON_PROTOCOL_PUZZLE),
    },
  };
}

export function validateWorldLayout(layout: WorldLayoutDef): string[] {
  const errors: string[] = [];
  if (layout.version !== 1) errors.push(`world: version must be 1 (got ${layout.version})`);
  if (!Number.isFinite(layout.radius) || layout.radius < 15) errors.push('world: radius must be a number >= 15');
  if (!layout.playerStart || !Number.isFinite(layout.playerStart.x) || !Number.isFinite(layout.playerStart.z)) {
    errors.push('world: playerStart must have finite x/z');
  } else if (Math.hypot(layout.playerStart.x, layout.playerStart.z) > layout.radius) {
    errors.push('world: playerStart lies outside world radius');
  }
  if (!Array.isArray(layout.pois) || layout.pois.length === 0) errors.push('world: at least one POI is required');
  const poiIds = new Set<string>();
  for (const p of layout.pois ?? []) {
    if (!p.id) errors.push('world: POI has empty id');
    if (poiIds.has(p.id)) errors.push(`world: duplicate POI id '${p.id}'`);
    poiIds.add(p.id);
    if (!p.name) errors.push(`world/${p.id}: empty name`);
    if (!Number.isFinite(p.pos?.x) || !Number.isFinite(p.pos?.z)) errors.push(`world/${p.id}: invalid position`);
    if (!Number.isFinite(p.radius) || p.radius <= 0) errors.push(`world/${p.id}: radius must be > 0`);
    if (Math.hypot(p.pos?.x ?? 0, p.pos?.z ?? 0) > (layout.radius ?? 0) + 20) {
      errors.push(`world/${p.id}: POI lies far outside world radius`);
    }
  }
  const itIds = new Set<string>();
  for (const it of layout.interactables ?? []) {
    if (!it.id) errors.push('world: interactable has empty id');
    if (itIds.has(it.id)) errors.push(`world: duplicate interactable id '${it.id}'`);
    itIds.add(it.id);
    if (!poiIds.has(it.poiId)) errors.push(`world/${it.id}: unknown POI '${it.poiId}'`);
    if (!Number.isFinite(it.offset?.x) || !Number.isFinite(it.offset?.z)) errors.push(`world/${it.id}: invalid offset`);
    if (!Number.isFinite(it.radius) || it.radius <= 0) errors.push(`world/${it.id}: radius must be > 0`);
    if (!it.label || !it.prompt) errors.push(`world/${it.id}: label and prompt are required`);
  }
  return errors;
}

function knownPuzzleIds(doc: EditorDoc): Set<string> {
  return new Set([
    doc.puzzles.logicGate.id,
    doc.puzzles.deadlockCloister.id,
    doc.puzzles.beaconProtocol.id,
  ]);
}

export function computeValidation(doc: EditorDoc): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const m of validateContent(doc.kits, doc.armors)) issues.push({ level: 'error', mode: 'combat', message: m });
  for (const m of validateWorldLayout(doc.layout)) issues.push({ level: 'error', mode: 'world', message: m });
  for (const m of validateLore(doc.lore.concepts, doc.lore.docs, doc.lore.codex, knownPuzzleIds(doc))) {
    issues.push({ level: 'error', mode: 'lore', message: m });
  }
  const lg = doc.puzzles.logicGate;
  for (const m of validateLogicCircuitPuzzle(lg)) issues.push({ level: 'error', mode: 'lore', message: `logicGate: ${m}` });
  if (validateLogicCircuitPuzzle(lg).length === 0 && solveLogicCircuit(lg).length === 0) {
    issues.push({ level: 'warning', mode: 'lore', message: 'logicGate: 当前逻辑门谜题无解（玩家无法通关）' });
  }
  const dl = doc.puzzles.deadlockCloister;
  for (const m of validateLockGraphPuzzle(dl)) {
    issues.push({ level: 'error', mode: 'lore', message: `deadlockCloister: ${m}` });
  }
  if (validateLockGraphPuzzle(dl).length === 0) {
    try {
      if (findMinimumReleaseSets(dl).length === 0) {
        issues.push({ level: 'warning', mode: 'lore', message: 'deadlockCloister: 没有可解除死锁的松手集合' });
      }
    } catch {
      issues.push({ level: 'error', mode: 'lore', message: 'deadlockCloister: 执事数量过多，无法穷举最小解' });
    }
  }
  const bc = doc.puzzles.beaconProtocol;
  for (const m of validateBeaconPuzzle(bc)) issues.push({ level: 'error', mode: 'lore', message: `beaconProtocol: ${m}` });
  return issues;
}

function isValidLayout(v: any): v is WorldLayoutDef {
  return !!v && validateWorldLayout(v as WorldLayoutDef).length === 0;
}

function loadInitialDoc(): { doc: EditorDoc; loaded: boolean } {
  const doc = defaultDoc();
  let loaded = false;
  try {
    const rawCombat = localStorage.getItem(STORAGE_KEYS.combat);
    if (rawCombat) {
      const c = JSON.parse(rawCombat);
      if (c?.kits && c?.armors && validateContent(c.kits, c.armors).length === 0) {
        doc.kits = c.kits;
        doc.armors = c.armors;
        loaded = true;
      }
    }
    const rawWorld = localStorage.getItem(STORAGE_KEYS.world);
    if (rawWorld) {
      const w = JSON.parse(rawWorld);
      if (isValidLayout(w)) {
        doc.layout = w;
        loaded = true;
      }
    }
    const rawLore = localStorage.getItem(STORAGE_KEYS.lore);
    if (rawLore) {
      const l = JSON.parse(rawLore);
      if (
        l?.concepts &&
        l?.docs &&
        l?.codex &&
        validateLore(l.concepts, l.docs, l.codex, knownPuzzleIds(doc)).length === 0
      ) {
        doc.lore = { concepts: l.concepts, docs: l.docs, codex: l.codex };
        loaded = true;
      }
    }
    const rawPuzzles = localStorage.getItem(STORAGE_KEYS.puzzles);
    if (rawPuzzles) {
      const p = JSON.parse(rawPuzzles);
      if (p?.logicGate && p?.deadlockCloister && p?.beaconProtocol) {
        let any = false;
        if (validateLogicCircuitPuzzle(p.logicGate).length === 0) {
          doc.puzzles.logicGate = p.logicGate;
          any = true;
        }
        if (validateLockGraphPuzzle(p.deadlockCloister).length === 0) {
          doc.puzzles.deadlockCloister = p.deadlockCloister;
          any = true;
        }
        if (validateBeaconPuzzle(p.beaconProtocol).length === 0) {
          doc.puzzles.beaconProtocol = p.beaconProtocol;
          any = true;
        }
        if (any) loaded = true;
      }
    }
  } catch {
    /* ignore broken localStorage */
  }
  return { doc, loaded };
}

interface EditorState {
  doc: EditorDoc;
  mode: EditorMode;
  pieTarget: string;
  dirty: boolean;
  lastSavedAt: number | null;
  undoStack: EditorDoc[];
  redoStack: EditorDoc[];
  lastAction: string;
  statusNote: string;
  loadedFromSave: boolean;
  setMode: (mode: EditorMode) => void;
  setPieTarget: (target: string) => void;
  update: (label: string, mutator: (draft: any) => void) => void;
  undo: () => void;
  redo: () => void;
  save: () => { ok: boolean; errors: ValidationIssue[] };
  resetDefaults: () => void;
  loadSaved: () => void;
  importJSON: (text: string) => { ok: boolean; errors: ValidationIssue[] };
  exportJSON: () => string;
  setStatusNote: (note: string) => void;
  validateNow: () => ValidationIssue[];
}

const initial = loadInitialDoc();

export const useEditor = create<EditorState>((set, get) => ({
  doc: initial.doc,
  mode: 'world',
  pieTarget: 'explore',
  dirty: false,
  lastSavedAt: null,
  undoStack: [],
  redoStack: [],
  lastAction: initial.loaded ? '已载入上次编辑的本地覆盖' : '已载入默认内容',
  statusNote: initial.loaded ? '已载入上次保存的覆盖内容（尚未重新保存）' : '默认内容',
  loadedFromSave: initial.loaded,

  setMode: (mode) => {
    const pieTarget =
      mode === 'combat' ? 'training' : mode === 'world' || mode === 'assets' ? 'explore' : get().pieTarget;
    set({ mode, pieTarget });
  },

  setPieTarget: (pieTarget) => set({ pieTarget }),

  update: (label, mutator) => {
    const state = get();
    const prev = state.doc;
    let next: EditorDoc;
    try {
      next = produce(prev, (draft) => {
        mutator(draft as any);
      }) as EditorDoc;
    } catch (err) {
      set({ statusNote: `编辑失败：${err instanceof Error ? err.message : String(err)}` });
      return;
    }
    set({
      doc: next,
      undoStack: [...state.undoStack.slice(-49), prev],
      redoStack: [],
      dirty: true,
      lastAction: label,
      statusNote: '',
    });
  },

  undo: () => {
    const { undoStack, redoStack, doc } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1]!;
    set({
      doc: prev,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, doc],
      dirty: true,
      lastAction: '撤销',
      statusNote: '',
    });
  },

  redo: () => {
    const { undoStack, redoStack, doc } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    set({
      doc: next,
      undoStack: [...undoStack, doc],
      redoStack: redoStack.slice(0, -1),
      dirty: true,
      lastAction: '重做',
      statusNote: '',
    });
  },

  validateNow: () => computeValidation(get().doc),

  save: () => {
    const doc = get().doc;
    const issues = computeValidation(doc);
    const errors = issues.filter((i) => i.level === 'error');
    if (errors.length > 0) {
      set({
        statusNote: `无法保存：存在 ${errors.length} 个校验错误，请先修复。`,
      });
      return { ok: false, errors };
    }
    try {
      localStorage.setItem(STORAGE_KEYS.combat, JSON.stringify({ kits: doc.kits, armors: doc.armors }));
      localStorage.setItem(STORAGE_KEYS.world, JSON.stringify(doc.layout));
      localStorage.setItem(STORAGE_KEYS.lore, JSON.stringify(doc.lore));
      localStorage.setItem(STORAGE_KEYS.puzzles, JSON.stringify(doc.puzzles));
    } catch {
      set({ statusNote: '保存失败：浏览器本地存储不可用或已满。' });
      return { ok: false, errors };
    }
    const now = Date.now();
    set({
      dirty: false,
      lastSavedAt: now,
      loadedFromSave: false,
      statusNote: `已写入浏览器本地覆盖（${new Date(now).toLocaleTimeString()}）。点击「试玩」将在新窗口加载。`,
    });
    return { ok: true, errors: issues };
  },

  resetDefaults: () => {
    const prev = get().doc;
    set({
      doc: defaultDoc(),
      undoStack: [...get().undoStack.slice(-49), prev],
      redoStack: [],
      dirty: true,
      lastAction: '恢复默认内容',
      statusNote: '已恢复默认内容（尚未覆盖本地存档；保存后生效）。',
    });
  },

  loadSaved: () => {
    const loaded = loadInitialDoc();
    const prev = get().doc;
    set({
      doc: loaded.doc,
      undoStack: [...get().undoStack.slice(-49), prev],
      redoStack: [],
      dirty: false,
      loadedFromSave: loaded.loaded,
      lastAction: '载入上次保存',
      statusNote: loaded.loaded ? '已载入浏览器中上次保存的覆盖内容。' : '浏览器中尚无覆盖内容，保留默认。',
    });
  },

  importJSON: (text) => {
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      const msg = `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`;
      return { ok: false, errors: [{ level: 'error', mode: get().mode, message: msg }] };
    }
    const candidate: EditorDoc = {
      kits: parsed?.kits ?? {},
      armors: parsed?.armors ?? {},
      layout: parsed?.layout,
      lore: parsed?.lore,
      puzzles: parsed?.puzzles,
    };
    const issues: ValidationIssue[] = [];
    if (!parsed?.layout || !parsed?.lore || !parsed?.puzzles) {
      issues.push({ level: 'error', mode: get().mode, message: '导入失败：JSON 缺少 layout / lore / puzzles 字段' });
      return { ok: false, errors: issues };
    }
    try {
      issues.push(...computeValidation(candidate));
    } catch (err) {
      issues.push({
        level: 'error',
        mode: get().mode,
        message: `导入内容结构不完整：${err instanceof Error ? err.message : String(err)}`,
      });
    }
    const errors = issues.filter((i) => i.level === 'error');
    if (errors.length > 0) return { ok: false, errors: issues };
    const prev = get().doc;
    set({
      doc: clone(candidate),
      undoStack: [...get().undoStack.slice(-49), prev],
      redoStack: [],
      dirty: true,
      lastAction: '导入 JSON',
      statusNote: '导入成功（尚未保存；点击保存写入本地覆盖）。',
    });
    return { ok: true, errors: issues };
  },

  exportJSON: () => {
    const doc = get().doc;
    return JSON.stringify({ format: 'kcd-webarpg-editor', version: 1, ...doc }, null, 2);
  },

  setStatusNote: (statusNote) => set({ statusNote }),
}));
