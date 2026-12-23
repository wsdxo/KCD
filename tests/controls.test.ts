import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInput } from '../src/client/controls.ts';
import type { RawInput } from '../src/client/input.ts';

function fakeRaw(opts: {
  keys?: string[];
  pressed?: string[];
  mouseDown?: number[];
  mousePressed?: number[];
  delta?: { dx: number; dy: number };
}): RawInput {
  return {
    keys: new Set(opts.keys ?? []),
    pressed: new Set(opts.pressed ?? []),
    mouseDown: new Set(opts.mouseDown ?? []),
    mousePressed: new Set(opts.mousePressed ?? []),
    consumeMouseDelta: () => opts.delta ?? { dx: 0, dy: 0 },
  } as unknown as RawInput;
}

const SELF = { x: 0, z: 0 };
const TARGET = { x: 0, z: -1 };

test('K maps to the heavy/parry press (keyboard-only alternative to RMB)', () => {
  const input = new CombatInput();
  const out = input.sample(fakeRaw({ pressed: ['KeyK'] }), SELF, TARGET, true);
  assert.equal(out.press.heavy, true);
});

test('holding RMB suppresses mouse-flick stance changes (avoids browser right-drag gestures)', () => {
  const input = new CombatInput();
  const out = input.sample(
    fakeRaw({ mouseDown: [2], mousePressed: [2], delta: { dx: 140, dy: 0 } }),
    SELF,
    TARGET,
    true,
  );
  assert.equal(input.stance, 'top');
  assert.equal(out.press.heavy, true);
});

test('mouse flick still switches stance without held buttons; digits work while RMB is held', () => {
  const input = new CombatInput();
  input.sample(fakeRaw({ delta: { dx: 80, dy: 0 } }), SELF, TARGET, false);
  assert.equal(input.stance, 'right');
  input.sample(
    fakeRaw({ mouseDown: [2], pressed: ['Digit1'], delta: { dx: 80, dy: 0 } }),
    SELF,
    TARGET,
    false,
  );
  assert.equal(input.stance, 'left');
});
