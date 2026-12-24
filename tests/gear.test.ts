import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSim } from '../src/sim/combatSim.ts';
import type { CombatContent } from '../src/sim/combatSim.ts';
import {
  ARMOR_PROFILES,
  CROSSBOW_KIT,
  DUEL_RULESET,
  MACE_SHIELD_BULWARK_KIT,
  OATH_BULWARK_KIT,
  WEAPON_KITS,
} from '../src/data/index.ts';
import { validateContent } from '../src/data/validate.ts';
import { GEAR_META } from '../src/data/gear.ts';
import { PERKS, findPerk } from '../src/data/perks.ts';
import {
  armorMaxDurability,
  effectiveArmorProfile,
  isGearUnlocked,
  isPerkUnlocked,
  masteryBonusMul,
  masteryLevel,
  resolvePerkMods,
} from '../src/sim/progression.ts';
import { DuelAI, aiConfigFromPreset } from '../src/sim/ai.ts';
import type { GearMods, InputCommand, Lane, PressKind, SimEvent } from '../src/data/combatTypes.ts';

const CONTENT: CombatContent = { kits: { ...WEAPON_KITS, crossbow: CROSSBOW_KIT }, armors: ARMOR_PROFILES };

interface SimCfg {
  p1Kit?: string;
  p2Kit?: string;
  p1Armor?: string;
  p2Armor?: string;
  p1Hp?: number;
  p1MaxHp?: number;
  p1Stamina?: number;
  p2Stamina?: number;
  p1ExtraMods?: GearMods;
  p1Pos?: { x: number; z: number };
  p2Pos?: { x: number; z: number };
}

function makeSim(cfg: SimCfg = {}): CombatSim {
  return new CombatSim({
    ruleset: DUEL_RULESET,
    content: CONTENT,
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: cfg.p1Kit ?? 'longsword',
        armorId: cfg.p1Armor ?? 'unarmored',
        extraMods: cfg.p1ExtraMods,
        pos: cfg.p1Pos ?? { x: -1.2, z: 0 },
        hp: cfg.p1Hp,
        maxHp: cfg.p1MaxHp,
        stamina: cfg.p1Stamina,
      },
      {
        id: 'p2',
        team: 1,
        kitId: cfg.p2Kit ?? 'longsword',
        armorId: cfg.p2Armor ?? 'unarmored',
        pos: cfg.p2Pos ?? { x: 1.2, z: 0 },
        stamina: cfg.p2Stamina,
      },
    ],
  });
}

function IN(
  stance: Lane,
  press?: Partial<Record<PressKind, boolean>>,
): InputCommand {
  return { stance, move: { x: 0, z: 0 }, press };
}

function N(stance: Lane = 'top'): InputCommand {
  return { stance, move: { x: 0, z: 0 } };
}

function advance(
  sim: CombatSim,
  ticks: number,
  p1: (tick: number) => InputCommand,
  p2: (tick: number) => InputCommand,
): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const tick = sim.state.tick;
    out.push(...sim.step({ p1: p1(tick), p2: p2(tick) }));
  }
  return out;
}

type ResolvedEvent = Extract<SimEvent, { type: 'action.resolved' }>;
function resolvedEvents(events: SimEvent[]): ResolvedEvent[] {
  return events.filter((e): e is ResolvedEvent => e.type === 'action.resolved');
}

test('gear registry covers all kits/armors and gates tiers by main milestones', () => {
  for (const id of Object.keys(WEAPON_KITS)) assert.ok(GEAR_META[id], `missing meta for kit ${id}`);
  for (const id of Object.keys(ARMOR_PROFILES)) assert.ok(GEAR_META[id], `missing meta for armor ${id}`);

  const locked = {
    campCleared: false,
    seal: false,
    clockOpened: false,
    beaconFixed: false,
    arenaUnlocked: false,
  };
  assert.equal(isGearUnlocked('start', locked), true);
  assert.equal(isGearUnlocked('camp', locked), false);
  assert.equal(isGearUnlocked('seal', locked), false);
  assert.equal(isGearUnlocked('arena', locked), false);

  const camp = { ...locked, campCleared: true };
  assert.equal(isGearUnlocked('camp', camp), true);
  assert.equal(isGearUnlocked('seal', camp), false);

  const seal = { ...camp, seal: true };
  assert.equal(isGearUnlocked('seal', seal), true);
  assert.equal(isGearUnlocked('arena', seal), false);

  const arena = { ...seal, arenaUnlocked: true };
  assert.equal(isGearUnlocked('arena', arena), true);

  assert.equal(GEAR_META.sword_riposte!.tier, 2);
  assert.equal(GEAR_META.greatsword!.tier, 3);
  assert.equal(GEAR_META.oath_greatsword!.tier, 4);
  assert.ok(
    OATH_BULWARK_KIT.mods!.blockCostTakenMul! < MACE_SHIELD_BULWARK_KIT.mods!.blockCostTakenMul!,
    'graduation bulwark should block more cheaply than T2 bulwark',
  );
});

test('bulwark shield makes blocking substantially cheaper (wheelchair mechanic)', () => {
  const simBulwark = makeSim({ p2Kit: 'maceshield_bulwark' });
  advance(
    simBulwark,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    () => N('left'),
  );
  assert.equal(simBulwark.getCombatant('p2')!.stamina, 96); // 6 * 0.65 = 3.9 -> 4

  const simLongsword = makeSim({ p2Kit: 'longsword' });
  advance(
    simLongsword,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    () => N('left'),
  );
  assert.equal(simLongsword.getCombatant('p2')!.stamina, 94);
});

test('greatsword armor penetration increases damage against mail', () => {
  const sim = makeSim({ p1Kit: 'greatsword', p2Armor: 'mail' });
  const ev = advance(
    sim,
    40,
    (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
    () => N('left'),
  );
  const hit = resolvedEvents(ev).find((e) => e.attacker === 'p1')!;
  // 30 * 1.75 * (0.8 + 0.2 * 0.45) = 46.725 -> 47
  assert.equal(hit.damage, 47);
});

test('riposte sword has wider parry window, refunds extra stamina, and boosts riposte damage', () => {
  const parrySim = makeSim({ p2Kit: 'sword_riposte', p2Stamina: 50 });
  const parryEv = advance(
    parrySim,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 1 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.ok(
    parryEv.some(
      (e) => e.type === 'action.started' && e.actor === 'p2' && e.abilityId === 'parry',
    ),
  );
  assert.equal(parrySim.getCombatant('p2')!.stamina, 73); // 50 + 15 + 8

  // 七印·瞬光刺剑：探测 +4 且架势同步延长，10 tick 外的攻击也能直接弹反。
  const oathSim = makeSim({ p2Kit: 'oath_riposte' });
  const oathEv = advance(
    oathSim,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => (t === 0 ? IN('left', { heavy: true }) : N('left')),
  );
  assert.ok(
    oathEv.some(
      (e) => e.type === 'action.started' && e.actor === 'p2' && e.abilityId === 'parry',
    ),
  );
  assert.equal(resolvedEvents(oathEv).at(-1)!.outcome, 'parried');

  const riposteSim = makeSim({ p2Kit: 'sword_riposte' });
  const riposteEv = advance(
    riposteSim,
    36,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) => {
      if (t === 1) return IN('left', { heavy: true });
      if (t === 12) return IN('top', { heavy: true });
      return N(t > 1 && t < 12 ? 'left' : 'top');
    },
  );
  const counter = resolvedEvents(riposteEv).find((e) => e.attacker === 'p2')!;
  assert.equal(counter.outcome, 'hit');
  // 30 * 0.8 * 1.55 * 1.25 = 46.5 -> 47
  assert.equal(counter.damage, 47);
});

test('duelist garb extends dodge i-frames and oath plate grants flat damage reduction + HP', () => {
  const dodgeSim = makeSim({ p2Armor: 'duelist_garb' });
  const dodgeEv = advance(
    dodgeSim,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    (t) =>
      t === 3
        ? { stance: 'top', move: { x: -1, z: 0 }, press: { dodge: true } }
        : N('top'),
  );
  const evaded = resolvedEvents(dodgeEv).find((e) => e.defender === 'p2')!;
  assert.equal(evaded.outcome, 'evaded'); // age 7 would hit without +2 i-frames

  const plateSim = makeSim({ p2Armor: 'oath_plate' });
  const plateEv = advance(
    plateSim,
    12,
    (t) => (t === 0 ? IN('left', { light: true }) : N('left')),
    () => N('top'),
  );
  const hit = resolvedEvents(plateEv).find((e) => e.defender === 'p2')!;
  assert.equal(hit.damage, 3); // round(14 * 0.45) = 6, flat DR 3 -> 3
  assert.equal(plateSim.getCombatant('p2')!.maxHp, 130); // 100 + 30
});

test('wheelchair bulwark lifesteal and oath plate regen sustain face-tanking', () => {
  const t2Sim = makeSim({ p1Kit: 'maceshield_bulwark', p1Hp: 50 });
  advance(
    t2Sim,
    30,
    (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
    () => N('left'),
  );
  assert.equal(t2Sim.getCombatant('p1')!.hp, 55); // 45 damage * 12% -> +5

  const t4Sim = makeSim({ p1Kit: 'oath_bulwark', p1Hp: 50 });
  advance(
    t4Sim,
    30,
    (t) => (t === 0 ? IN('top', { heavy: true }) : N('top')),
    () => N('left'),
  );
  assert.equal(t4Sim.getCombatant('p1')!.hp, 66); // 65 damage * 25% -> +16

  const regenSim = makeSim({ p1Armor: 'oath_plate', p1Hp: 50 });
  advance(regenSim, 60, () => N('top'), () => N('left'));
  assert.ok(Math.abs(regenSim.getCombatant('p1')!.hp - 84) < 0.05); // 80 + 4 HP/s
});

test('new weapon families and enemy crossbow kit validate; crossbow hits at range and AI kites', () => {
  assert.deepEqual(validateContent({ ...WEAPON_KITS, crossbow: CROSSBOW_KIT }, ARMOR_PROFILES), []);

  const sim = makeSim({
    p1Kit: 'crossbow',
    p1Pos: { x: -3, z: 0 },
    p2Pos: { x: 3, z: 0 },
  });
  const ev = advance(
    sim,
    30,
    (t) => (t === 0 ? IN('top', { light: true }) : N('top')),
    () => N('left'),
  );
  const hit = resolvedEvents(ev).find((e) => e.attacker === 'p1')!;
  assert.equal(hit.outcome, 'hit');
  assert.ok(hit.damage > 0);

  const aiSim = makeSim({
    p1Kit: 'longsword',
    p2Kit: 'crossbow',
    p1Pos: { x: -3, z: 0 },
    p2Pos: { x: 3, z: 0 },
  });
  const ai = new DuelAI('p2', 'p1', {
    ...aiConfigFromPreset('adept', 31),
    aggression: 0.8,
    comboSkill: 0,
    parrySkill: 0,
  });
  let sawShot = false;
  for (let t = 0; t < 80; t++) {
    const evs = aiSim.step({ p1: N('left'), p2: ai.nextInput(aiSim) });
    if (
      evs.some(
        (e) =>
          e.type === 'action.started' &&
          e.actor === 'p2' &&
          (e.abilityId.includes('light') || e.abilityId.includes('heavy')),
      )
    ) {
      sawShot = true;
      break;
    }
  }
  assert.equal(sawShot, true);
});

test('mastery levels, perks, and extraMods apply to PVE fighters', () => {
  assert.equal(masteryLevel(0), 1);
  assert.equal(masteryLevel(80), 2);
  assert.equal(masteryLevel(220), 3);
  assert.equal(masteryLevel(700), 5);
  assert.equal(masteryBonusMul(5), 1.1);

  const progress = {
    flags: {
      campCleared: true,
      seal: false,
      clockOpened: false,
      beaconFixed: false,
      arenaUnlocked: false,
    },
    stats: { trialsWon: 0 },
    mastery: { longsword: 80 },
  };
  assert.equal(isPerkUnlocked(findPerk('perk.iron_skin')!, progress), true);
  assert.equal(isPerkUnlocked(findPerk('perk.duelist')!, progress), true);
  assert.equal(isPerkUnlocked(findPerk('perk.bloodthirst')!, progress), false);
  assert.equal(PERKS.length >= 6, true);

  const mods = resolvePerkMods(['perk.iron_skin', 'perk.bloodthirst']);
  assert.equal(mods.maxHpBonus, 20);
  assert.equal(mods.flatDamageReduction, 1);
  assert.equal(mods.lifestealPct, 0.08);

  const sim = makeSim({ p1ExtraMods: mods });
  assert.equal(sim.getCombatant('p1')!.maxHp, 120);
});

test('armor durability degrades protection and breaks at zero', () => {
  const plate = ARMOR_PROFILES.plate!;
  assert.equal(armorMaxDurability('plate'), 170);
  assert.equal(effectiveArmorProfile(plate, 170).regions.torso.slash, 0.5);
  const worn = effectiveArmorProfile(plate, 30);
  assert.ok(worn.regions.torso.slash > 0.5 && worn.regions.torso.slash < 1);
  const broken = effectiveArmorProfile(plate, 0);
  assert.equal(broken.regions.torso.slash, 1);
  assert.equal(broken.mods, undefined);
});
