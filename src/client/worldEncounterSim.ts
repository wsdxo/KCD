import type { WeaponKitDef } from '../data/combatTypes.ts';
import { CROSSBOW_KIT, RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import { makeTelegraphedKit } from '../sim/telegraph.ts';
import { PVE_PROFILE, pvePatrolScale, pveTrialScale, resolvePveNumbers } from '../sim/pveProfile.ts';
import {
  CAPTAIN_HP_MUL,
  type EncounterCarry,
  type EncounterKind,
  type WaveSpec,
} from '../sim/pveEncounters.ts';
import {
  armorDurabilityOf,
  effectiveArmorProfile,
  gearPower,
  playerExtraMods,
} from '../sim/progression.ts';
import type { RuntimeContent } from './runtime.ts';
import type { GameProgress } from './save.ts';

export const PVE_ARENA_RADIUS = 6.4;
const CAMP_ENEMIES = [
  { id: 'p2', name: '土匪 · 长刀手', offset: { x: -1.9, z: 0.3 }, simPos: { x: -1.7, z: -0.5 } },
  { id: 'p3', name: '土匪 · 锤盾卫', offset: { x: 1.9, z: 0.1 }, simPos: { x: 1.7, z: -0.2 } },
] as const;

export interface EncounterSimInput {
  kind: EncounterKind;
  wave: WaveSpec;
  carry: EncounterCarry | null;
  progress: GameProgress;
  content: RuntimeContent;
  resolvedKit: string;
  resolvedArmor: string;
  resolveEnemyKit: (preferred: string, idx: number) => string;
  resolveArmorId: (preferred: string) => string;
}

export interface EncounterSimBuild {
  sim: CombatSim;
  p2BaseKit: string;
  p3BaseKit: string;
  enemyNames: [string, string];
  enemyBaseKits: [string, string];
  enemyArmorIds: [string, string];
  armorId: string;
  kitId: string;
  captainActive: boolean;
  scales: { enemyHp: number; enemyStamina: number; enemyDamage: number };
}

export function buildEncounterSim(input: EncounterSimInput): EncounterSimBuild {
  const { kind, wave, carry, progress, content } = input;
  const profile = PVE_PROFILE;
  const power = kind === 'camp' ? 1 : gearPower(input.resolvedKit, input.resolvedArmor);
  const scales =
    kind === 'trial'
      ? pveTrialScale(power)
      : kind === 'patrol'
        ? pvePatrolScale(power)
        : { enemyHp: 1, enemyStamina: 1, enemyDamage: 1 };
  const numbers = resolvePveNumbers(profile, kind === 'camp' ? {} : scales);
  const p1Kit = input.resolvedKit;
  const p1Armor = input.resolvedArmor;
  const combatArmors = { ...content.armors };
  const baseArmor = content.armors[p1Armor];
  if (baseArmor) {
    combatArmors[p1Armor] = effectiveArmorProfile(
      baseArmor,
      armorDurabilityOf(progress, p1Armor),
    );
  }

  const resolveBase = (preferred: string, idx: number): string =>
    preferred === 'crossbow' ? 'crossbow' : input.resolveEnemyKit(preferred, idx);
  const p2BaseKit = resolveBase(wave.enemies[0].baseKit, 0);
  const p3BaseKit = resolveBase(wave.enemies[1].baseKit, 1);
  const p2Kit = `pve_${p2BaseKit}`;
  const p3Kit = `pve_${p3BaseKit}`;
  const pveKits: Record<string, WeaponKitDef> = { ...content.kits, crossbow: CROSSBOW_KIT };
  pveKits[p2Kit] = makeTelegraphedKit(
    pveKits[p2BaseKit]!,
    p2Kit,
    profile.windup,
    numbers.enemyDamageMul,
  );
  pveKits[p3Kit] = makeTelegraphedKit(
    pveKits[p3BaseKit]!,
    p3Kit,
    profile.windup,
    numbers.enemyDamageMul,
  );
  const enemyArmorP2 = input.resolveArmorId(wave.enemies[0].armor);
  const enemyArmorP3 = input.resolveArmorId(wave.enemies[1].armor);
  const p1Extra = playerExtraMods(p1Kit, progress.mastery, progress.perks);
  let p1Hp: number;
  let p1MaxHp: number;
  let p1Stamina: number;
  let p1MaxStamina: number;
  let exactP1 = false;
  if (carry) {
    p1Hp = carry.hp;
    p1MaxHp = carry.maxHp;
    p1Stamina = carry.stamina;
    p1MaxStamina = carry.maxStamina;
    exactP1 = true;
  } else {
    p1Hp = profile.player.hp;
    p1MaxHp = p1Hp;
    p1Stamina = profile.player.stamina;
    p1MaxStamina = p1Stamina;
  }
  const p2Hp = numbers.enemyHp[wave.enemies[0].hpIndex];
  const p3BaseHp = numbers.enemyHp[wave.enemies[1].hpIndex];
  const captainActive = wave.enemies[1].name.includes('队长');
  const p3Hp = captainActive ? Math.round(p3BaseHp * CAPTAIN_HP_MUL) : p3BaseHp;
  const enemyStamina = numbers.enemyStamina;
  const ruleset = {
    ...RULESETS.pve,
    name: kind === 'trial' ? '营地试炼' : kind === 'patrol' ? '林道巡逻战' : '林地遭遇战',
    arenaRadius: PVE_ARENA_RADIUS,
    bleed: profile.bleed
      ? { ...RULESETS.pve.bleed }
      : { ...RULESETS.pve.bleed, enabled: false },
  };
  const sim = new CombatSim({
    ruleset,
    content: { kits: pveKits, armors: combatArmors },
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: p1Kit,
        armorId: p1Armor,
        extraMods: p1Extra,
        exactResources: exactP1,
        pos: { x: 0, z: 4.0 },
        facing: Math.PI,
        hp: p1Hp,
        maxHp: p1MaxHp,
        stamina: p1Stamina,
        maxStamina: p1MaxStamina,
      },
      {
        id: 'p2',
        team: 1,
        kitId: p2Kit,
        armorId: enemyArmorP2,
        pos: { ...CAMP_ENEMIES[0].simPos },
        facing: 0,
        hp: p2Hp,
        maxHp: p2Hp,
        stamina: enemyStamina,
        maxStamina: enemyStamina,
      },
      {
        id: 'p3',
        team: 1,
        kitId: p3Kit,
        armorId: enemyArmorP3,
        pos: { ...CAMP_ENEMIES[1].simPos },
        facing: 0,
        hp: p3Hp,
        maxHp: p3Hp,
        stamina: enemyStamina,
        maxStamina: enemyStamina,
      },
    ],
  });
  return {
    sim,
    p2BaseKit,
    p3BaseKit,
    enemyNames: [wave.enemies[0].name, wave.enemies[1].name],
    enemyBaseKits: [p2BaseKit, p3BaseKit],
    enemyArmorIds: [enemyArmorP2, enemyArmorP3],
    armorId: p1Armor,
    kitId: p1Kit,
    captainActive,
    scales,
  };
}
