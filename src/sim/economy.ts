import type { ProgressionState } from './progression.ts';

export const BANDAGE_PRICE = 12;
export const BANDAGE_MAX = 9;

export type BuyBandageResult =
  | { ok: true; cost: number }
  | { ok: false; reason: 'gold' | 'full' };

/** Buy one bandage from the armory supply shelf. Fails atomically when gold is short or full. */
export function buyBandage(state: Pick<ProgressionState, 'gold' | 'bandages'>): BuyBandageResult {
  if (state.bandages >= BANDAGE_MAX) return { ok: false, reason: 'full' };
  if (state.gold < BANDAGE_PRICE) return { ok: false, reason: 'gold' };
  state.gold -= BANDAGE_PRICE;
  state.bandages += 1;
  return { ok: true, cost: BANDAGE_PRICE };
}
