import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONTENT } from '../src/data/index.ts';
import {
  CAPTAIN_HP_MUL,
  ENEMY_AFFIXES,
  buildEncounterWaves,
  enemyAIConfig,
  enemyDisplayName,
  type EncounterKind,
} from '../src/sim/pveEncounters.ts';
import {
  PVE_ARENA_RADIUS,
  buildEncounterSim,
  type EncounterContent,
} from '../src/sim/pveEncounterBuilder.ts';
import { PVE_PROFILE, pvePatrolScale, pveTrialScale } from '../src/sim/pveProfile.ts';

const content = DEFAULT_CONTENT as unknown as EncounterContent;
const baseProgress = { mastery: {}, perks: [], armorDurability: {} };

function build(
  kind: EncounterKind,
  waveIndex: number,
  opts: {
    kit?: string;
    armor?: string;
    carry?: Parameters<typeof buildEncounterSim>[0]['carry'];
    progress?: Parameters<typeof buildEncounterSim>[0]['progress'];
    wave?: Parameters<typeof buildEncounterSim>[0]['wave'];
  } = {},
) {
  const waves = buildEncounterWaves(kind, '林地土匪营地');
  return buildEncounterSim({
    kind,
    wave: opts.wave ?? waves[waveIndex]!,
    carry: opts.carry ?? null,
    progress: opts.progress ?? baseProgress,
    content,
    resolvedKit: opts.kit ?? 'longsword',
    resolvedArmor: opts.armor ?? 'gambeson',
    resolveEnemyKit: (preferred) => preferred,
    resolveArmorId: (preferred) => preferred,
  });
}

test('encounter builder: camp baseline keeps unmodified waves and fixed arena radius', () => {
  const built = build('camp', 0);
  assert.deepEqual(built.enemyNames, ['土匪 · 长刀手', '土匪 · 锤盾卫']);
  assert.deepEqual(built.enemyAffixes, [null, null]);
  assert.deepEqual(built.enemyBaseKits, ['longsword', 'maceshield']);
  assert.equal(built.captainActive, false);
  assert.deepEqual(built.scales, { enemyHp: 1, enemyStamina: 1, enemyDamage: 1 });
  const p1 = built.sim.getCombatant('p1')!;
  const p2 = built.sim.getCombatant('p2')!;
  const p3 = built.sim.getCombatant('p3')!;
  assert.equal(p1.maxHp, PVE_PROFILE.player.hp);
  assert.equal(p2.maxHp, PVE_PROFILE.enemy.hp[0]);
  assert.equal(p3.maxHp, PVE_PROFILE.enemy.hp[1]);
  assert.equal(built.sim.ruleset.arenaRadius, PVE_ARENA_RADIUS);
  assert.equal(built.sim.ruleset.name, '林地遭遇战');
});

test('encounter builder: trial wave 2 applies swift crossbow and bloodthirsty captain', () => {
  const built = build('trial', 1);
  assert.deepEqual(built.enemyAffixes, ['swift', 'bloodthirsty']);
  assert.deepEqual(built.enemyNames, ['流亡 · 林道弩手', '流亡 · 队长']);
  assert.equal(built.captainActive, true);

  const p2 = built.sim.getCombatant('p2')!;
  const p3 = built.sim.getCombatant('p3')!;
  const scale = pveTrialScale(1);
  const baseHp3 = Math.round(PVE_PROFILE.enemy.hp[1] * scale.enemyHp);
  assert.equal(p3.maxHp, Math.round(baseHp3 * CAPTAIN_HP_MUL));
  assert.ok((built.sim.kits[p2.kitId]!.mods?.moveSpeedMul ?? 1) > 1);
  assert.equal(built.sim.kits[p3.kitId]!.mods?.lifestealPct, ENEMY_AFFIXES.bloodthirsty.lifestealPct);
});

test('encounter builder: patrol scales with gear, adds bulwark HP and slower shield movement', () => {
  const built = build('patrol', 0, { kit: 'sword_riposte', armor: 'mail' });
  const scale = pvePatrolScale(2);
  assert.deepEqual(built.scales, scale);
  assert.deepEqual(built.enemyAffixes, ['swift', 'bulwark']);
  assert.equal(built.enemyNames[0], '巡逻 · 弩手');
  assert.equal(built.enemyNames[1], '巡逻 · 盾卫');
  const p2 = built.sim.getCombatant('p2')!;
  const p3 = built.sim.getCombatant('p3')!;
  assert.equal(p2.maxHp, Math.round(PVE_PROFILE.enemy.hp[0] * scale.enemyHp));
  assert.equal(
    p3.maxHp,
    Math.round(Math.round(PVE_PROFILE.enemy.hp[1] * scale.enemyHp) * ENEMY_AFFIXES.bulwark.hpMul),
  );
  const shieldBase = content.kits.maceshield_bulwark!.mods?.moveSpeedMul ?? 1;
  const shieldKit = built.sim.kits[p3.kitId]!;
  assert.ok((shieldKit.mods?.moveSpeedMul ?? 1) < shieldBase);
  assert.ok(
    Math.abs((shieldKit.mods?.moveSpeedMul ?? 1) - shieldBase * ENEMY_AFFIXES.bulwark.moveSpeedMul) <
      1e-9,
  );
});

test('encounter builder: affixes never change attack windup, hit ticks, or windows', () => {
  const waves = buildEncounterWaves('trial', '林地土匪营地');
  const original = waves[1]!;
  const stripped = {
    ...original,
    enemies: original.enemies.map((enemy) => {
      const { affix: _affix, ...rest } = enemy;
      return rest as typeof enemy;
    }) as typeof original.enemies,
  };
  const withAffix = build('trial', 1, { wave: original });
  const withoutAffix = build('trial', 1, { wave: stripped });
  for (const id of ['pve_crossbow', 'pve_axe']) {
    const a = withAffix.sim.kits[id]!;
    const b = withoutAffix.sim.kits[id]!;
    assert.deepEqual(
      a.actions.map((x) => [x.startup, x.hitTicks, x.windows]),
      b.actions.map((x) => [x.startup, x.hitTicks, x.windows]),
      `${id} timing changed by affix`,
    );
  }
  assert.notEqual(
    withAffix.sim.kits.pve_axe!.mods?.lifestealPct,
    withoutAffix.sim.kits.pve_axe!.mods?.lifestealPct,
  );
});

test('encounter builder: carry resources persist and broken armor loses protection', () => {
  const carry = {
    hp: 50,
    stamina: 20,
    maxHp: 100,
    maxStamina: 80,
    damageDealt: 40,
    damageTaken: 10,
    kills: 1,
    armorId: 'gambeson',
    kitId: 'longsword',
  };
  const built = build('trial', 0, { carry });
  const p1 = built.sim.getCombatant('p1')!;
  assert.equal(p1.hp, 50);
  assert.equal(p1.maxHp, 100);
  assert.equal(p1.stamina, 20);
  assert.equal(p1.maxStamina, 80);

  const broken = build('camp', 0, {
    armor: 'mail',
    progress: { ...baseProgress, armorDurability: { mail: 0 } },
  });
  const intact = build('camp', 0, {
    armor: 'mail',
    progress: { ...baseProgress, armorDurability: { mail: 130 } },
  });
  assert.equal(broken.sim.armors.mail!.regions.torso.slash, 1);
  assert.ok(intact.sim.armors.mail!.regions.torso.slash < 1);
});

test('elite affixes adjust AI tendencies and display names', () => {
  const base = enemyAIConfig('p2', 'longsword');
  const bulwark = enemyAIConfig('p2', 'longsword', false, false, 'bulwark');
  assert.ok(bulwark.guardSkill > base.guardSkill);
  assert.ok(bulwark.aggression < base.aggression);

  const crossbow = enemyAIConfig('p2', 'crossbow');
  const swift = enemyAIConfig('p2', 'crossbow', false, false, 'swift');
  assert.ok(swift.reactionTicks < crossbow.reactionTicks);
  assert.ok(swift.aggression > crossbow.aggression);

  const captain = enemyAIConfig('p3', 'axe', true, false);
  const blood = enemyAIConfig('p3', 'axe', true, false, 'bloodthirsty');
  assert.ok(blood.aggression > captain.aggression);
  assert.equal(enemyDisplayName({ name: '流亡 · 队长', baseKit: 'axe', armor: 'plate', hpIndex: 1, affix: 'bloodthirsty' }), '流亡 · 队长 · 嗜血');
});

test('patrol rotation offers three deterministic compositions and cycles', () => {
  const v0 = buildEncounterWaves('patrol', '林地土匪营地', 0);
  const v1 = buildEncounterWaves('patrol', '林地土匪营地', 1);
  const v2 = buildEncounterWaves('patrol', '林地土匪营地', 2);
  assert.deepEqual(v0[0]!.enemies.map((e) => e.baseKit), ['crossbow', 'maceshield_bulwark']);
  assert.deepEqual(v1[0]!.enemies.map((e) => e.baseKit), ['sword_riposte', 'axe']);
  assert.deepEqual(v2[0]!.enemies.map((e) => e.baseKit), ['crossbow', 'axe']);
  assert.deepEqual(v1[0]!.enemies.map((e) => e.affix), ['swift', 'bloodthirsty']);
  assert.deepEqual(v2[0]!.enemies.map((e) => e.affix), ['swift', 'bloodthirsty']);
  assert.deepEqual(buildEncounterWaves('patrol', '林地土匪营地', 3), v0);
  assert.equal(v1[0]!.title.includes('剑斧'), true);
});

test('bounty encounter builds a captain elite pair with two affixes', () => {
  const built = build('bounty', 0);
  assert.deepEqual(built.enemyNames, ['悬赏 · 铁壁盾卫', '悬赏 · 流亡队长']);
  assert.deepEqual(built.enemyBaseKits, ['maceshield_bulwark', 'axe']);
  assert.deepEqual(built.enemyAffixes, ['bulwark', 'bloodthirsty']);
  assert.equal(built.captainActive, true);
  assert.equal(built.sim.ruleset.name, '悬赏追猎');
  assert.deepEqual(built.scales, pveTrialScale(1));
  const p3 = built.sim.getCombatant('p3')!;
  assert.equal(p3.maxHp, Math.round(PVE_PROFILE.enemy.hp[1] * CAPTAIN_HP_MUL));
  assert.equal(built.sim.kits.pve_axe!.mods?.lifestealPct, ENEMY_AFFIXES.bloodthirsty.lifestealPct);
});
