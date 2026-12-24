import type { LoreDoc } from '../lore/index.ts';
import type { RuntimeLore } from './runtime.ts';
import type { GameProgress } from './save.ts';

export function pushUnique(arr: string[], id: string): boolean {
  if (arr.includes(id)) return false;
  arr.push(id);
  return true;
}

export function markSolved(progress: GameProgress, id: string): boolean {
  return pushUnique(progress.lore.solvedPuzzles, id);
}

export function markDocRead(lore: RuntimeLore, progress: GameProgress, doc: LoreDoc): void {
  pushUnique(progress.lore.readDocs, doc.id);
  for (const id of doc.unlockCodex ?? []) {
    if (lore.codex.some((c) => c.id === id)) pushUnique(progress.lore.unlockedCodex, id);
  }
}
