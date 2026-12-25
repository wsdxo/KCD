import type { Vec2 } from '../core/vec2.ts';
import type { DestructibleState, FixedLootEntry, PropKind } from './destructibles.ts';

export type Lane = 'left' | 'top' | 'right';
export type DamageType = 'slash' | 'pierce' | 'blunt';
export type HitRegion = 'head' | 'torso' | 'arms' | 'legs';
export type ActionCategory = 'attack' | 'guardBreak' | 'dodge';
export type AbilityInput = 'light' | 'heavy' | 'guardBreak' | 'dodge';
export type PressKind = 'light' | 'heavy' | 'guardBreak' | 'feint' | 'dodge';
export type BufferedKind = AbilityInput;

export type ActionId = string;
export type AbilityId = string;
export type WeaponKitId = string;
export type ArmorProfileId = string;
export type RulesetId = string;

export interface InputCommand {
  move: Vec2;
  stance: Lane;
  press?: Partial<Record<PressKind, boolean>>;
  lockTarget?: string;
}

export const NEUTRAL_INPUT: InputCommand = {
  move: { x: 0, z: 0 },
  stance: 'top',
};

export interface DamageDef {
  amount: number;
  type: DamageType;
  region: HitRegion;
}

export interface GuardDef {
  parryable: boolean;
  blockable: boolean;
  blockStaminaCost: number;
  chipRatio: number;
}

export interface ActionWindows {
  /** Inclusive age range [from, to] for chaining into another ability. */
  chain?: readonly [number, number];
  /** Inclusive age range [from, to] for feinting a heavy attack. */
  feint?: readonly [number, number];
  /** First age at which dodge may cancel this action. */
  dodgeCancel?: number;
  /** First age at which this action may guard during recovery. */
  guardOpen?: number;
  /** Inclusive age range [from, to] of hyper armor. */
  armor?: readonly [number, number];
  /** Inclusive age range [from, to] of invulnerability frames (dodge). */
  iframes?: readonly [number, number];
}

export interface CueMarker {
  tick: number;
  key: string;
}

export interface WarpDef {
  maxCastDistance: number;
  maxMove: number;
  preferredGap: number;
  maxAngleDeg: number;
  /** Warp is active for ages [0, ticks - 1]. */
  ticks: number;
}

export interface DodgeDef {
  distance: number;
  moveTicks: number;
}

export interface GuardBreakDef {
  staminaDamage: number;
  guardBrokenTicks: number;
  staggerTicks: number;
  pushback: number;
}

export interface ActionDef {
  id: ActionId;
  category: ActionCategory;
  /** Ticks before the first active tick. */
  startup: number;
  active: number;
  recovery: number;
  /** Ages (relative to action start) at which hit requests are generated. */
  hitTicks: readonly number[];
  damage?: DamageDef;
  guard?: GuardDef;
  hitShape?: { range: number; arcDeg: number };
  hitStunTicks: number;
  blockStunTicks: number;
  knockback: number;
  blockPushback: number;
  guardBreak?: GuardBreakDef;
  dodge?: DodgeDef;
  warp?: WarpDef;
  windows: ActionWindows;
  tags: readonly string[];
  cues: readonly CueMarker[];
}

export interface AbilityDef {
  id: AbilityId;
  category: ActionCategory;
  action: ActionId;
  input: AbilityInput;
  allowedLanes: readonly Lane[] | 'any';
  cost: number;
  cooldownTicks: number;
  tags: readonly string[];
}

export interface ChainDef {
  from: AbilityId;
  input: 'light' | 'heavy';
  to: AbilityId;
  /** Skips this many startup ticks when the chained action starts. */
  startupBonus: number;
  damageMul: number;
}

export interface ParryDef {
  /** Accept RMB as parry when the incoming hit lands within this many ticks (inclusive). */
  detectPreTicks: number;
  /** How many ticks the parry state stays active. */
  stateTicks: number;
  /** Stun applied to the parrier when parry whiffs (no hit arrives). */
  recoveryTicks: number;
  whiffStaminaCost: number;
  successStaminaRefund: number;
  riposteTicks: number;
  attackerStunTicks: number;
}

/** Optional weapon / armor mechanics merged by CombatSim. */
export interface GearMods {
  /** Final damage multipliers. */
  damageMul?: number;
  lightDamageMul?: number;
  heavyDamageMul?: number;
  /** 0..1 fraction of armor mitigation ignored (armor multipliers below 1 move toward 1). */
  armorPen?: number;
  /** Multiplier for stamina damage dealt by guard breaks. */
  guardBreakMul?: number;
  /** Multipliers for ability stamina costs. */
  lightStaminaMul?: number;
  heavyStaminaMul?: number;
  /** Multipliers applied when this fighter blocks an attack. */
  blockCostTakenMul?: number;
  chipTakenMul?: number;
  /** Extra ticks added to parry detection window (can be negative). */
  parryDetectBonus?: number;
  parryWhiffStaminaMul?: number;
  parryRefundBonus?: number;
  /** Damage multiplier while the fighter's riposte window is active. */
  riposteDamageMul?: number;
  /** Fraction of HP damage dealt by hits that heals the attacker (0.12 = 12%). */
  lifestealPct?: number;
  /** Continuous HP restored per second while alive. */
  hpRegenPerSec?: number;
  /** Flat reduction applied to each positive damage instance (minimum 1 on direct hits). */
  flatDamageReduction?: number;
  dodgeIframesBonus?: number;
  moveSpeedMul?: number;
  staminaRegenMul?: number;
  maxHpBonus?: number;
  maxStaminaBonus?: number;
}

export interface WeaponKitDef {
  id: WeaponKitId;
  name: string;
  abilities: readonly AbilityDef[];
  actions: readonly ActionDef[];
  chains: readonly ChainDef[];
  parry: ParryDef;
  mods?: GearMods;
}

export interface ArmorProfile {
  id: ArmorProfileId;
  name: string;
  regions: Record<HitRegion, Record<DamageType, number>>;
  mods?: GearMods;
}

export interface BleedDef {
  enabled: boolean;
  /** Bleed triggers when the armor's slash multiplier for the hit region is >= this value. */
  thresholdSlashMultiplier: number;
  intervalTicks: number;
  pulses: number;
  damagePerStackPerPulse: number;
  maxStacks: number;
}

/** Vertical launch policy for a ruleset. `finisher` is the PvP default. */
export type LaunchMode = 'off' | 'finisher' | 'full';

export interface RulesetDef {
  id: RulesetId;
  name: string;
  maxHp: number;
  maxStamina: number;
  moveSpeed: number;
  exhaustedMoveFactor: number;
  staminaRegenPerTick: number;
  staminaRegenDelayTicks: number;
  exhaustedTicks: number;
  guardBrokenTicks: number;
  feintExtraStaminaCost: number;
  feintRecoveryTicks: number;
  inputBufferTicks: number;
  bodyRadius: number;
  arenaRadius: number;
  /** Vertical launch mode; omitted/legacy values behave as `off`. */
  pvpLaunch?: LaunchMode;
  bleed: BleedDef;
}

export interface FighterConfig {
  id: string;
  team: number;
  kitId: WeaponKitId;
  armorId: ArmorProfileId;
  /** Physical strength used for loadout mobility and effective mass (default 10). */
  strength?: number;
  /** PVE perks / mastery bonuses merged on top of kit + armor mods. */
  extraMods?: GearMods;
  /** True when hp/stamina/maxHp/maxStamina are already final values (multi-wave carry-over). */
  exactResources?: boolean;
  pos?: Vec2;
  facing?: number;
  hp?: number;
  maxHp?: number;
  stamina?: number;
  maxStamina?: number;
}

export interface ActiveEffectState {
  id: 'bleed';
  stacks: number;
  pulsesLeft: number;
  nextTickAt: number;
  sourceId?: string;
}

export interface ActionRuntimeState {
  abilityId: AbilityId;
  actionId: ActionId | null;
  category: ActionCategory | 'parry';
  lane: Lane;
  startTick: number;
  /** Chain bonus: action timeline starts at this age. */
  skipTicks: number;
  damageMul: number;
  targetId?: string;
  hitTicksResolved: number;
  warpMoved: number;
  dodgeOrigin?: Vec2;
  dodgeDir?: Vec2;
  parrySucceeded?: boolean;
}

export type StunKind =
  | 'block'
  | 'feint'
  | 'parryWhiff'
  | 'hit'
  | 'stagger'
  | 'guardBroken'
  | 'parried'
  | 'landed';

export interface StunState {
  kind: StunKind;
  untilTick: number;
}

export interface BufferedInputState {
  kind: BufferedKind;
  tick: number;
}

export interface CombatStats {
  hits: number;
  blocks: number;
  parries: number;
  guardBreaks: number;
  dodges: number;
  damageDealt: number;
  damageTaken: number;
  bleedsApplied: number;
}

export interface CombatantState {
  id: string;
  team: number;
  kitId: WeaponKitId;
  armorId: ArmorProfileId;
  pos: Vec2;
  /** Feet height above ground in metres. */
  y: number;
  /** Vertical speed while airborne (m/s). */
  vy: number;
  /** Horizontal launch velocity carried while airborne (m/s). */
  airVx: number;
  airVz: number;
  /** True between a finisher launch and touchdown. */
  airborne: boolean;
  /** Next tick at which this fighter may be launched again. */
  launchImmunityUntilTick: number;
  facing: number;
  stance: Lane;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  alive: boolean;
  currentAction: ActionRuntimeState | null;
  stun: StunState | null;
  exhaustedUntilTick: number;
  lastStaminaSpendTick: number;
  riposteUntilTick: number;
  effects: ActiveEffectState[];
  buffer: BufferedInputState[];
  targetId?: string;
  stats: CombatStats;
}

export interface ProjectileSnapshot {
  id: number;
  ownerId: string;
  kind: 'bolt' | 'thrown';
  actionId: string;
  abilityId: string;
  pos: Vec2;
  prevPos: Vec2;
  vx: number;
  vz: number;
  radius: number;
  lane: Lane;
}

export interface CombatSnapshot {
  tick: number;
  combatants: CombatantState[];
  props: DestructibleState[];
  projectiles: ProjectileSnapshot[];
  roundOver: boolean;
  winnerTeam: number | null;
  draw: boolean;
}

export type Outcome =
  | 'hit'
  | 'guardBrokenHit'
  | 'blocked'
  | 'parried'
  | 'guardBroken'
  | 'stagger'
  | 'evaded'
  | 'gbClash';

export type SimEvent =
  | {
      type: 'action.started';
      tick: number;
      actor: string;
      abilityId: AbilityId;
      lane: Lane;
      chained: boolean;
    }
  | {
      type: 'feint';
      tick: number;
      actor: string;
      abilityId: AbilityId;
    }
  | {
      type: 'parry.whiff';
      tick: number;
      actor: string;
    }
  | {
      type: 'action.resolved';
      tick: number;
      attacker: string;
      defender: string;
      abilityId: AbilityId;
      outcome: Outcome;
      damage: number;
      rawDamage: number;
      region?: HitRegion;
      damageType?: DamageType;
      hpAfter: number;
      staminaAfter: number;
      bleedApplied: boolean;
    }
  | {
      type: 'bleed.tick';
      tick: number;
      actor: string;
      damage: number;
      stacks: number;
      hpAfter: number;
    }
  | {
      type: 'death';
      tick: number;
      actor: string;
    }
  | {
      type: 'round.over';
      tick: number;
      winnerTeam: number | null;
      draw: boolean;
    }
  | {
      type: 'body.launched';
      tick: number;
      actor: string;
      source: string;
      vx: number;
      vy: number;
      vz: number;
    }
  | {
      type: 'body.landed';
      tick: number;
      actor: string;
      impactSpeed: number;
      x: number;
      z: number;
    }
  | {
      type: 'prop.damaged';
      tick: number;
      propId: string;
      source: string;
      damage: number;
      impulse: number;
      hpAfter: number;
      x: number;
      z: number;
    }
  | {
      type: 'prop.destroyed';
      tick: number;
      propId: string;
      source: string;
      x: number;
      z: number;
      kind: PropKind;
      visualSeed: number;
      loot: FixedLootEntry[];
    };
