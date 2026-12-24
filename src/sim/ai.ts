import type { InputCommand, Lane, PressKind } from '../data/combatTypes.ts';
import type { WeaponKitDef } from '../data/combatTypes.ts';
import type { CombatSim } from './combatSim.ts';
import type { CombatantState } from '../data/combatTypes.ts';

export interface DuelAIConfig {
  aggression: number;
  guardSkill: number;
  parrySkill: number;
  dodgeSkill: number;
  guardBreakSkill: number;
  feintSkill: number;
  comboSkill: number;
  reactionTicks: number;
  seed: number;
}

export const AI_PRESETS = {
  novice: {
    aggression: 0.45,
    guardSkill: 0.45,
    parrySkill: 0.06,
    dodgeSkill: 0.1,
    guardBreakSkill: 0.08,
    feintSkill: 0.05,
    comboSkill: 0.15,
    reactionTicks: 20,
  },
  adept: {
    aggression: 0.65,
    guardSkill: 0.76,
    parrySkill: 0.26,
    dodgeSkill: 0.18,
    guardBreakSkill: 0.24,
    feintSkill: 0.24,
    comboSkill: 0.5,
    reactionTicks: 14,
  },
  master: {
    aggression: 0.82,
    guardSkill: 0.93,
    parrySkill: 0.55,
    dodgeSkill: 0.32,
    guardBreakSkill: 0.4,
    feintSkill: 0.45,
    comboSkill: 0.82,
    reactionTicks: 9,
  },
} as const;

export type AIPresetName = keyof typeof AI_PRESETS;

export function aiConfigFromPreset(name: AIPresetName, seed = 1): DuelAIConfig {
  return { ...AI_PRESETS[name], seed };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LANES: readonly Lane[] = ['left', 'top', 'right'];

interface Threat {
  key: string;
  remaining: number;
  lane: Lane;
  parryable: boolean;
  blockable: boolean;
  canParryNow: boolean;
}

type DefenseMode = 'none' | 'block' | 'parry' | 'dodge';

interface DefensePlan {
  key: string;
  mode: DefenseMode;
  pressed: boolean;
}

function getKit(sim: CombatSim, c: CombatantState): WeaponKitDef {
  return sim.kits[c.kitId]!;
}

function getActionOf(sim: CombatSim, c: CombatantState, abilityId: string) {
  const kit = getKit(sim, c);
  const ability = kit.abilities.find((a) => a.id === abilityId);
  if (!ability) return null;
  return kit.actions.find((a) => a.id === ability.action) ?? null;
}

function canParryNow(sim: CombatSim, self: CombatantState, tick: number): boolean {
  if (self.stun || tick < self.exhaustedUntilTick) return false;
  const rt = self.currentAction;
  if (!rt) return true;
  if (rt.category !== 'attack') return false;
  const action = getActionOf(sim, self, rt.abilityId);
  const go = action?.windows.guardOpen;
  return go != null && tick - rt.startTick >= go;
}

function getThreat(sim: CombatSim, self: CombatantState, opp: CombatantState | undefined, tick: number): Threat | null {
  if (!opp || !opp.alive) return null;
  const rt = opp.currentAction;
  if (!rt || rt.category !== 'attack') return null;
  const kit = getKit(sim, opp);
  const ability = kit.abilities.find((a) => a.id === rt.abilityId);
  if (!ability) return null;
  const action = kit.actions.find((a) => a.id === ability.action);
  if (!action) return null;
  const effectiveAge = tick - rt.startTick + rt.skipTicks;
  for (let i = rt.hitTicksResolved; i < action.hitTicks.length; i++) {
    const remaining = action.hitTicks[i]! - effectiveAge;
    if (remaining < 0) continue;
    return {
      key: `${opp.id}:${rt.startTick}:${rt.abilityId}:${i}`,
      remaining,
      lane: rt.lane,
      parryable: !!action.guard?.parryable,
      blockable: !!action.guard?.blockable,
      canParryNow: canParryNow(sim, self, tick),
    };
  }
  return null;
}

export interface DuelAIOptions {
  /** Optional gate used by the PVE director to limit simultaneous attackers. */
  allowAttack?: () => boolean;
}

/**
 * A deterministic sparring/duel opponent. It only observes the same CombatSim
 * state as a human player and outputs ordinary InputCommands; it never mutates
 * combat state directly.
 */
export class DuelAI {
  readonly ownId: string;
  targetId: string;
  cfg: DuelAIConfig;
  private rng: () => number;
  private stance: Lane = 'top';
  private nextAttackTick = 30;
  private defense: DefensePlan | null = null;
  private feintAtTick: number | null = null;
  private feintAbilityId: string | null = null;
  private comboAtTick: number | null = null;
  private comboPress: PressKind | null = null;
  private comboStance: Lane = 'top';
  private strafeDir = 1;
  private allowAttack?: () => boolean;

  constructor(ownId: string, targetId: string, cfg: DuelAIConfig, opts: DuelAIOptions = {}) {
    this.ownId = ownId;
    this.targetId = targetId;
    this.cfg = { ...cfg };
    this.rng = mulberry32(cfg.seed);
    this.allowAttack = opts.allowAttack;
  }

  reset(seed?: number): void {
    if (seed != null) this.cfg.seed = seed;
    this.rng = mulberry32(this.cfg.seed);
    this.stance = 'top';
    this.nextAttackTick = 30;
    this.defense = null;
    this.feintAtTick = null;
    this.feintAbilityId = null;
    this.comboAtTick = null;
    this.comboPress = null;
    this.strafeDir = this.rng() < 0.5 ? 1 : -1;
  }

  private pickLaneAvoidingOpponent(sim: CombatSim, opp: CombatantState): Lane {
    const lanes = [...LANES];
    const weights = lanes.map((l) => (l === opp.stance && this.rng() < 0.65 ? 0.25 : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rng() * total;
    for (let i = 0; i < lanes.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return lanes[i]!;
    }
    return 'top';
  }

  nextInput(sim: CombatSim): InputCommand {
    const tick = sim.state.tick;
    const self = sim.getCombatant(this.ownId);
    const opp = sim.getCombatant(this.targetId) ?? this.nearestOpponent(sim, self);
    const press: Partial<Record<PressKind, boolean>> = {};
    const move = { x: 0, z: 0 };

    if (!self || !self.alive) {
      return { move, stance: this.stance, lockTarget: this.targetId };
    }
    if (opp) this.targetId = opp.id;
    const tickAfterStun = tick >= self.exhaustedUntilTick && !self.stun;

    // 1) Defense reaction (rolled once per incoming attack).
    const threat = getThreat(sim, self, opp, tick);
    if (threat && threat.remaining <= Math.max(2, this.cfg.reactionTicks)) {
      if (!this.defense || this.defense.key !== threat.key) {
        let mode: DefenseMode = 'none';
        const parryRoll = this.rng();
        const dodgeRoll = this.rng();
        const blockRoll = this.rng();
        if (threat.parryable && parryRoll < this.cfg.parrySkill) mode = 'parry';
        else if (dodgeRoll < this.cfg.dodgeSkill) mode = 'dodge';
        else if (threat.blockable && blockRoll < this.cfg.guardSkill) mode = 'block';
        this.defense = { key: threat.key, mode, pressed: false };
      }
      if (this.defense.mode !== 'none' && tickAfterStun) {
        this.stance = threat.lane;
        if (this.defense.mode === 'parry') {
          if (!this.defense.pressed && threat.remaining <= 8 && threat.canParryNow) {
            press.heavy = true;
            this.defense.pressed = true;
          }
          return { move, stance: this.stance, press, lockTarget: this.targetId };
        }
        if (this.defense.mode === 'dodge') {
          if (!this.defense.pressed && threat.remaining <= 3) {
            press.dodge = true;
            this.defense.pressed = true;
            if (opp) {
              const dx = self.pos.x - opp.pos.x;
              const dz = self.pos.z - opp.pos.z;
              const len = Math.hypot(dx, dz) || 1;
              const side = this.strafeDir;
              // Back-and-side step reads as an evasive shuffle.
              move.x = (dx / len) * 0.55 + (-dz / len) * 0.8 * side;
              move.z = (dz / len) * 0.55 + (dx / len) * 0.8 * side;
            }
          }
          return { move, stance: this.stance, press, lockTarget: this.targetId };
        }
        if (this.defense.mode === 'block') {
          return { move, stance: this.stance, press, lockTarget: this.targetId };
        }
      }
    } else if (threat == null) {
      this.defense = null;
    }

    // 2) Feint scheduled inside the heavy windup.
    if (this.feintAtTick != null && tick >= this.feintAtTick && self.currentAction?.abilityId === this.feintAbilityId) {
      this.feintAtTick = null;
      this.feintAbilityId = null;
      press.feint = true;
      return { move, stance: this.stance, press, lockTarget: this.targetId };
    }

    // 3) Continue a buffered combo.
    if (this.comboAtTick != null && tick >= this.comboAtTick && self.currentAction?.category === 'attack') {
      const rt = self.currentAction;
      const action = getActionOf(sim, self, rt.abilityId);
      const age = tick - rt.startTick;
      const w = action?.windows.chain;
      if (w && age >= w[0] && age <= w[1] && this.comboPress) {
        this.stance = this.comboStance;
        press[this.comboPress] = true;
        this.comboAtTick = null;
        this.comboPress = null;
        this.nextAttackTick = tick + 50 + Math.floor(this.rng() * 50);
        return { move, stance: this.stance, press, lockTarget: this.targetId };
      }
      if (w && age > w[1]) {
        this.comboAtTick = null;
        this.comboPress = null;
      }
    }

    // 4) If already in an action, don't start another one.
    if (self.currentAction) {
      return { move, stance: this.stance, press, lockTarget: this.targetId };
    }

    if (!opp) return { move, stance: this.stance, lockTarget: this.targetId };
    const dx = opp.pos.x - self.pos.x;
    const dz = opp.pos.z - self.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const selfKit = getKit(sim, self);
    const maxRange = selfKit.actions.reduce(
      (m, a) => (a.category === 'attack' ? Math.max(m, a.hitShape?.range ?? 0) : m),
      0,
    );
    const ranged = maxRange >= 6;
    const attackRange = ranged ? maxRange + 0.25 : 3.45;
    const idealMin = ranged ? 4.2 : 1.05;
    const idealMax = ranged ? Math.max(5.2, maxRange - 1.2) : 2.35;

    // 5) Approach / spacing.
    if (!self.stun && tick >= self.exhaustedUntilTick) {
      if (dist > idealMax) {
        move.x = dx / dist;
        move.z = dz / dist;
      } else if (dist < idealMin) {
        const back = ranged ? 0.95 : 0.5;
        move.x = (-dx / dist) * back;
        move.z = (-dz / dist) * back;
      } else {
        const strafe = 0.28;
        move.x = (-dz / dist) * strafe * this.strafeDir;
        move.z = (dx / dist) * strafe * this.strafeDir;
      }
      if (this.rng() < 0.012) this.strafeDir *= -1;
    }

    // 6) Offense decision.
    const allowed = !this.allowAttack || this.allowAttack();
    if (
      allowed &&
      tickAfterStun &&
      tick >= this.nextAttackTick &&
      dist <= attackRange
    ) {
      const oppFree = !opp.currentAction;
      const useGuardBreak =
        dist <= 2.25 && oppFree && this.rng() < this.cfg.guardBreakSkill;
      if (useGuardBreak) {
        press.guardBreak = true;
        this.nextAttackTick = tick + 50 + Math.floor((1 - this.cfg.aggression) * 80 + this.rng() * 35);
        return { move, stance: this.stance, press, lockTarget: this.targetId };
      }

      const lane = this.pickLaneAvoidingOpponent(sim, opp);
      this.stance = lane;
      const useHeavy = this.rng() < 0.42;
      if (useHeavy) {
        press.heavy = true;
        if (this.rng() < this.cfg.feintSkill) {
          this.feintAtTick = tick + 5 + Math.floor(this.rng() * 8);
          const kit = getKit(sim, self);
          const heavyAbility = kit.abilities.find(
            (a) =>
              a.input === 'heavy' &&
              (a.allowedLanes === 'any' || a.allowedLanes.includes(lane)),
          );
          this.feintAbilityId = heavyAbility?.id ?? null;
        }
        this.nextAttackTick = tick + 62 + Math.floor((1 - this.cfg.aggression) * 70 + this.rng() * 30);
      } else {
        press.light = true;
        this.nextAttackTick = tick + 40 + Math.floor((1 - this.cfg.aggression) * 70 + this.rng() * 25);
        if (this.rng() < this.cfg.comboSkill) {
          this.comboAtTick = tick + 14 + Math.floor(this.rng() * 5);
          this.comboPress = this.rng() < 0.72 ? 'light' : 'heavy';
          this.comboStance = LANES[Math.floor(this.rng() * LANES.length)]!;
        }
      }
      return { move, stance: this.stance, press, lockTarget: this.targetId };
    }

    // Idle stance drift to look alive; occasionally pre-set a guard lane.
    if (this.rng() < 0.015) this.stance = LANES[Math.floor(this.rng() * LANES.length)]!;
    return { move, stance: this.stance, press, lockTarget: this.targetId };
  }

  private nearestOpponent(sim: CombatSim, self: CombatantState | undefined): CombatantState | undefined {
    if (!self) return undefined;
    let best: CombatantState | undefined;
    let bd = Infinity;
    for (const o of sim.state.combatants) {
      if (!o.alive || o.team === self.team) continue;
      const d = Math.hypot(o.pos.x - self.pos.x, o.pos.z - self.pos.z);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }
}
