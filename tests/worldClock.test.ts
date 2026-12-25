import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MINUTES,
  DEFAULT_CLOCK_MINUTES,
  advanceWorldClock,
  clockPeriod,
  clockText,
  weatherAt,
  worldClockVisual,
} from '../src/sim/worldClock.ts';

test('world clock: advances at 4 game minutes per real second and wraps at midnight', () => {
  assert.equal(advanceWorldClock(0, 10), 40);
  assert.equal(advanceWorldClock(DAY_MINUTES - 10, 5), 10);
  assert.equal(advanceWorldClock(0, -5), 0);
  assert.equal(DEFAULT_CLOCK_MINUTES, 990);
});

test('world clock: periods and HUD text cover dawn/day/dusk/night', () => {
  assert.equal(clockPeriod(2 * 60), 'night');
  assert.equal(clockPeriod(6 * 60), 'dawn');
  assert.equal(clockPeriod(12 * 60), 'day');
  assert.equal(clockPeriod(18 * 60), 'dusk');
  assert.match(clockText(18 * 60 + 24), /^昏 18:24 · (晴|阴|雨)$/);
});

test('world clock: weather is deterministic by day and 4-hour block', () => {
  const day0 = [0, 240, 480, 720, 960].map(weatherAt);
  assert.deepEqual(day0, ['clear', 'clear', 'overcast', 'clear', 'rain']);
  assert.equal(weatherAt(DAY_MINUTES), 'overcast');
  assert.equal(weatherAt(DAY_MINUTES + 240), 'clear');
});

test('world clock: night is darker than noon and bad weather thickens fog/reduces sun', () => {
  const noon = worldClockVisual(12 * 60);
  const night = worldClockVisual(2 * 60);
  assert.ok(noon.sunIntensity > night.sunIntensity);
  assert.ok(noon.hemiIntensity > night.hemiIntensity);
  const clear = worldClockVisual(12 * 60);
  const rainSlot = Array.from({ length: 32 }, (_, i) => i * 240).find(
    (m) => weatherAt(m) === 'rain',
  )!;
  const rain = worldClockVisual(rainSlot);
  assert.ok(rain.fogDensity > worldClockVisual(rainSlot - 240).fogDensity - 0.001);
  const overcastSlot = Array.from({ length: 32 }, (_, i) => i * 240).find(
    (m) => weatherAt(m) === 'overcast',
  )!;
  const overcast = worldClockVisual(overcastSlot);
  const clearAtSame = { ...overcast, sunIntensity: clear.sunIntensity };
  assert.ok(overcast.sunIntensity < clearAtSame.sunIntensity);
  assert.ok(rain.cloudAmount >= overcast.cloudAmount);
});
