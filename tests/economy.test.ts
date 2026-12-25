import test from 'node:test';
import assert from 'node:assert/strict';
import { BANDAGE_MAX, BANDAGE_PRICE, buyBandage } from '../src/sim/economy.ts';

test('economy: buying a bandage deducts gold and adds one bandage', () => {
  const state = { gold: 30, bandages: 2 };
  const result = buyBandage(state);
  assert.deepEqual(result, { ok: true, cost: BANDAGE_PRICE });
  assert.equal(state.gold, 30 - BANDAGE_PRICE);
  assert.equal(state.bandages, 3);
});

test('economy: bandage purchase fails atomically when gold is short or stock is full', () => {
  const poor = { gold: BANDAGE_PRICE - 1, bandages: 2 };
  assert.deepEqual(buyBandage(poor), { ok: false, reason: 'gold' });
  assert.deepEqual(poor, { gold: BANDAGE_PRICE - 1, bandages: 2 });

  const full = { gold: 100, bandages: BANDAGE_MAX };
  assert.deepEqual(buyBandage(full), { ok: false, reason: 'full' });
  assert.deepEqual(full, { gold: 100, bandages: BANDAGE_MAX });
});
