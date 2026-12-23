export type ConceptId = string;
export type LoreDocId = string;
export type CodexEntryId = string;

export type LawDomain = 'org' | 'os' | 'net' | 'dsa' | 'ml' | 'rl' | 'llm';

export interface ConceptDef {
  id: ConceptId;
  domain: LawDomain;
  title: string;
  /** Short formal summary unlocked in the Codex. */
  summary: string;
  related?: readonly ConceptId[];
}

export interface LoreDoc {
  id: LoreDocId;
  title: string;
  /** In-world author/source line. */
  source: string;
  /** In-world prose; should read as a period document, not a textbook. */
  body: string;
  conceptIds: readonly ConceptId[];
  /** Codex entries unlocked when this document is read. */
  unlockCodex?: readonly CodexEntryId[];
  /** Optional puzzle this document gives clues for. */
  relatedPuzzleId?: string;
  /** Whether the document is required reading for the main path. */
  required?: boolean;
}

export interface CodexEntry {
  id: CodexEntryId;
  conceptId: ConceptId;
  title: string;
  /** Scholar's marginalia / modern explanation. */
  body: string;
  /** Optional ASCII or symbolic diagram key for the Codex UI. */
  diagramKey?: string;
}

export interface LoreState {
  readDocs: LoreDocId[];
  unlockedCodex: CodexEntryId[];
  solvedPuzzles: string[];
  hintLevels: Record<string, number>;
}
