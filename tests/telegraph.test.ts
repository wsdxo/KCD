import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMOR_PROFILES, WEAPON_KITS } from '../src/data/index.ts';
import { validateContent } from '../src/data/validate.ts';
import { makeTelegraphedKit, PVE_ENEMY_WINDUP_EXTRA } from '../src/sim/telegraph.ts';

test('telegraphed PVE enemy kit extends attack windup while keeping data valid', () => {
  const base = WEAPON_KITS.longsword;
  const slow = makeTelegraphedKit(base, 'pve_longsword');
  const baseAction = base.actions.find((a) => a.id === 'longsword.light_side')!;
  const slowAction = slow.actions.find((a) => a.id === 'longsword.light_side')!;
  assert.equal(slowAction.startup, baseAction.startup + PVE_ENEMY_WINDUP_EXTRA);
  assert.equal(slowAction.hitTicks[0], baseAction.hitTicks[0]! + PVE_ENEMY_WINDUP_EXTRA);
  const dodgeBase = base.actions.find((a) => a.category === 'dodge');
  if (dodgeBase) {
    const dodgeSlow = slow.actions.find((a) => a.id === dodgeBase.id)!;
    assert.equal(dodgeSlow.startup, dodgeBase.startup);
  }
  assert.deepEqual(validateContent({ pve_longsword: slow }, ARMOR_PROFILES), []);
});
