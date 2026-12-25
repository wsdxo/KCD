import type { ArmorProfile, WeaponKitDef } from '../data/combatTypes.ts';
import { CROSSBOW_KIT, RULESETS } from '../data/index.ts';
import { CombatSim } from './combatSim.ts';
import { makeTelegraphedKit } from './telegraph.ts';
import { PVE_PROFILE, pvePatrolScale, pveTrialScale, resolvePveNumbers } from './pveProfile.ts';
import {
  CAPTAIN_HP_MUL,
  enemyAffixDef,
  type EncounterCarry,
  type EncounterKind,
  type EnemyAffixDef,
  type EnemyAffixId,
  type WaveSpec,
} from './pveEncounters.ts';
import {
  armorDurabilityOf,
  effectiveArmorProfile,
  gearPower,
  playerExtraMods,
  type ProgressionState,
} from './progression.ts';

export const PVE_ARENA_RADIUS = 6.4;
const CAMP_ENEMY_POSITIONS = [
  { x: -1.7, z: -0.5 },
  { x: 1.7, z: -0.2 },
] as const;

export interface EncounterContent {
  kits: Record<string, WeaponKitDef>;
  armors: Record<string, ArmorProfile>;
}

export interface EncounterSimInput {
  kind: EncounterKind;
  wave: WaveSpec;
  carry: EncounterCarry | null;
  progress: Pick<ProgressionState, 'mastery' | 'perks' | 'armorDurability'>;
  strength?: number;
  content: EncounterContent;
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
  enemyAffixes: [EnemyAffixId | null, EnemyAffixId | null];
  armorId: string;
  kitId: string;
  captainActive: boolean;
  scales: { enemyHp: number; enemyStamina: number; enemyDamage: number };
}

/** Applies elite affix kit mods without touching action timing or telegraph windows. */
export function applyEnemyAffixToKit(
  kit: WeaponKitDef,
  affix: EnemyAffixDef | null,
): WeaponKitDef {
  if (!affix || (affix.moveSpeedMul === 1 && affix.lifestealPct === 0)) return kit;
  const mods = { ...(kit.mods ?? {}) };
  if (affix.lifestealPct !== 0) {
    mods.lifestealPct = (mods.lifestealPct ?? 0) + affix.lifestealPct;
  }
  if (affix.moveSpeedMul !== 1) {
    mods.moveSpeedMul = (mods.moveSpeedMul ?? 1) * affix.moveSpeedMul;
  }
  return { ...kit, mods };
}

export function buildEncounterSim(input: EncounterSimInput): EncounterSimBuild {
  const { kind, wave, carry, progress, content } = input;
  const profile = PVE_PROFILE;
  const power = kind === 'camp' ? 1 : gearPower(input.resolvedKit, input.resolvedArmor);
  const scales =
    kind === 'trial' || kind === 'bounty'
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
  const p2Affix = enemyAffixDef(wave.enemies[0].affix);
  const p3Affix = enemyAffixDef(wave.enemies[1].affix);
  const pveKits: Record<string, WeaponKitDef> = { ...content.kits, crossbow: CROSSBOW_KIT };
  pveKits[p2Kit] = applyEnemyAffixToKit(
    makeTelegraphedKit(
      pveKits[p2BaseKit]!,
      p2Kit,
      profile.windup,
      numbers.enemyDamageMul * (p2Affix?.damageMul ?? 1),
    ),
    p2Affix,
  );
  pveKits[p3Kit] = applyEnemyAffixToKit(
    makeTelegraphedKit(
      pveKits[p3BaseKit]!,
      p3Kit,
      profile.windup,
      numbers.enemyDamageMul * (p3Affix?.damageMul ?? 1),
    ),
    p3Affix,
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
  const p2Hp = Math.max(
    1,
    Math.round(numbers.enemyHp[wave.enemies[0].hpIndex] * (p2Affix?.hpMul ?? 1)),
  );
  const p3BaseHp = Math.max(
    1,
    Math.round(numbers.enemyHp[wave.enemies[1].hpIndex] * (p3Affix?.hpMul ?? 1)),
  );
  const captainActive = wave.enemies[1].name.includes('队长');
  const p3Hp = captainActive ? Math.round(p3BaseHp * CAPTAIN_HP_MUL) : p3BaseHp;
  const enemyStamina = numbers.enemyStamina;
  const ruleset = {
    ...RULESETS.pve,
    name:
      kind === 'trial'
        ? '营地试炼'
        : kind === 'patrol'
          ? '林道巡逻战'
          : kind === 'bounty'
            ? '悬赏追猎'
            : '林地遭遇战',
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
        strength: input.strength,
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
        pos: { ...CAMP_ENEMY_POSITIONS[0] },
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
        pos: { ...CAMP_ENEMY_POSITIONS[1] },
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
    enemyAffixes: [wave.enemies[0].affix ?? null, wave.enemies[1].affix ?? null],
    armorId: p1Armor,
    kitId: p1Kit,
    captainActive,
    scales,
  };
}
