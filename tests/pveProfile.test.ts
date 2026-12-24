import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMOR_PROFILES, WEAPON_KITS } from '../src/data/index.ts';
import { validateContent } from '../src/data/validate.ts';
import { makeTelegraphedKit } from '../src/sim/telegraph.ts';
import { PVE_PROFILE, pvePatrolScale, pveTrialScale, resolvePveNumbers } from '../src/sim/pveProfile.ts';

function pveKit(baseId: 'longsword' | 'maceshield') {
  return makeTelegraphedKit(
    WEAPON_KITS[baseId],
    `pve_${baseId}`,
    PVE_PROFILE.windup,
    PVE_PROFILE.enemy.damageMul,
  );
}

test('single PVE profile stays in the readable easy-to-normal band with fast/slow blades', () => {
  // 单档怪物数值保持在旧轻松（60/70）与普通（84/94）之间。
  assert.ok(PVE_PROFILE.player.hp >= 135 && PVE_PROFILE.player.hp <= 180);
  assert.ok(PVE_PROFILE.enemy.hp[0] >= 60 && PVE_PROFILE.enemy.hp[0] <= 84);
  assert.ok(PVE_PROFILE.enemy.hp[1] >= 70 && PVE_PROFILE.enemy.hp[1] <= 94);

  const kits = {
    pve_longsword: pveKit('longsword'),
    pve_maceshield: pveKit('maceshield'),
  };
  assert.deepEqual(validateContent(kits, ARMOR_PROFILES), []);

  for (const kit of Object.values(kits)) {
    for (const action of kit.actions) {
      if (action.category === 'dodge') continue;
      const hit = action.hitTicks[0]!;
      if (action.category === 'guardBreak') {
        assert.ok(hit >= 37, `guardBreak ${hit}t should leave a readable window`);
      } else if (action.tags.includes('Action.Heavy')) {
        assert.ok(hit >= 46, `heavy ${action.id} hit ${hit}t is too fast`);
      } else {
        assert.ok(hit >= 33, `light ${action.id} hit ${hit}t is too fast`);
      }
    }

    const lightHits = kit.actions
      .filter((a) => a.category === 'attack' && a.tags.includes('Action.Light'))
      .map((a) => a.hitTicks[0]!);
    const heavyHits = kit.actions
      .filter((a) => a.category === 'attack' && a.tags.includes('Action.Heavy'))
      .map((a) => a.hitTicks[0]!);
    assert.ok(
      Math.min(...heavyHits) - Math.max(...lightHits) >= 10,
      `${kit.id}: slow blade should be at least 10 ticks slower than fast blade`,
    );
  }
});

test('PVE numeric scaling raises enemy HP/damage without changing reaction timing', () => {
  const base = resolvePveNumbers();
  const scaled = resolvePveNumbers(PVE_PROFILE, { enemyHp: 1.5, enemyStamina: 1.25, enemyDamage: 1.3 });
  assert.deepEqual(base.enemyHp, [70, 80]);
  assert.deepEqual(scaled.enemyHp, [105, 120]);
  assert.equal(base.enemyStamina, 64);
  assert.equal(scaled.enemyStamina, 80);
  assert.equal(scaled.enemyDamageMul, 1.3);

  const baseKit = makeTelegraphedKit(
    WEAPON_KITS.longsword,
    'pve_base',
    PVE_PROFILE.windup,
    base.enemyDamageMul,
  );
  const scaledKit = makeTelegraphedKit(
    WEAPON_KITS.longsword,
    'pve_scaled',
    PVE_PROFILE.windup,
    scaled.enemyDamageMul,
  );
  const baseAction = baseKit.actions.find((a) => a.id === 'longsword.light_side')!;
  const scaledAction = scaledKit.actions.find((a) => a.id === 'longsword.light_side')!;
  assert.equal(scaledAction.startup, baseAction.startup);
  assert.deepEqual(scaledAction.hitTicks, baseAction.hitTicks);
  assert.deepEqual(scaledAction.windows, baseAction.windows);
  assert.ok(scaledAction.damage!.amount > baseAction.damage!.amount);

  // 试炼敌人使用派生招式时，装备机制会随 clone 保留。
  const trialRiposte = makeTelegraphedKit(
    WEAPON_KITS.sword_riposte,
    'pve_sword_riposte',
    PVE_PROFILE.windup,
    scaled.enemyDamageMul,
  );
  assert.equal(trialRiposte.mods?.parryDetectBonus, 2);
  assert.equal(trialRiposte.mods?.riposteDamageMul, 1.55);
});

test('PVE camp trial scales enemy numbers with gear tier but never changes windup', () => {
  const t1 = pveTrialScale(1);
  const t4 = pveTrialScale(4);
  assert.deepEqual(t1, { enemyHp: 1, enemyStamina: 1, enemyDamage: 1 });
  assert.ok(Math.abs(t4.enemyHp - 2.8) < 1e-9);
  assert.ok(Math.abs(t4.enemyStamina - 2.05) < 1e-9);
  assert.ok(Math.abs(t4.enemyDamage - 1.54) < 1e-9);
  // Windup is part of PVE_PROFILE and is not accepted by pveTrialScale().
  assert.equal('windup' in t4, false);

  const patrol1 = pvePatrolScale(1);
  const patrol4 = pvePatrolScale(4);
  assert.ok(patrol1.enemyHp < 1);
  assert.ok(patrol4.enemyHp > 2 && patrol4.enemyHp < t4.enemyHp);
  assert.equal('windup' in patrol4, false);
});
