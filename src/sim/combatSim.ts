import {
  clamp,
  clampToArena,
  copyVec2,
  degToRad,
  distanceVec2,
  dotVec2,
  easeOutQuad,
  forwardFromYaw,
  normalizeVec2,
  vec2,
  yawFromTo,
} from '../core/vec2.ts';
import type { Vec2 } from '../core/vec2.ts';
import { NEUTRAL_INPUT } from '../data/combatTypes.ts';
import type {
  AbilityDef,
  AbilityInput,
  ActionDef,
  ActionRuntimeState,
  ActiveEffectState,
  ArmorProfile,
  ArmorProfileId,
  BufferedInputState,
  BufferedKind,
  CombatantState,
  CombatSnapshot,
  CombatStats,
  DamageType,
  FighterConfig,
  HitRegion,
  InputCommand,
  Lane,
  RulesetDef,
  SimEvent,
  StunKind,
  WeaponKitDef,
} from '../data/combatTypes.ts';
import { combineGearMods, type ResolvedGearMods } from './gearMods.ts';

export interface CombatContent {
  kits: Record<string, WeaponKitDef>;
  armors: Record<string, ArmorProfile>;
}

export interface CombatSimOptions {
  ruleset: RulesetDef;
  content: CombatContent;
  fighters: FighterConfig[];
}

export function actionTotalTicks(action: ActionDef): number {
  return action.startup + action.active + action.recovery;
}

export function inHitShape(
  attackerPos: Vec2,
  facing: number,
  targetPos: Vec2,
  targetRadius: number,
  shape: { range: number; arcDeg: number },
): boolean {
  const dx = targetPos.x - attackerPos.x;
  const dz = targetPos.z - attackerPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > shape.range + targetRadius) return false;
  if (dist <= 0.35) return true;
  if (shape.arcDeg >= 360) return true;
  const fwd = forwardFromYaw(facing);
  const dot = (fwd.x * dx + fwd.z * dz) / dist;
  const angle = Math.acos(clamp(dot, -1, 1));
  return angle <= degToRad(shape.arcDeg / 2) + 1e-9;
}

const STUN_PRIORITY: Record<StunKind, number> = {
  block: 1,
  feint: 1,
  parryWhiff: 2,
  hit: 2,
  stagger: 2,
  guardBroken: 3,
  parried: 3,
};

const EPS = 1e-9;

interface HitRequest {
  attacker: CombatantState;
  defender: CombatantState;
  abilityId: string;
  actionId: string;
  category: 'attack' | 'guardBreak';
  action: ActionDef;
  lane: Lane;
  rawDamage: number;
  damageMul: number;
  damageType?: DamageType;
  region?: HitRegion;
  dir: Vec2;
  clash: boolean;
}

type ResolvedOutcome =
  | 'hit'
  | 'guardBrokenHit'
  | 'blocked'
  | 'parried'
  | 'guardBroken'
  | 'stagger'
  | 'evaded'
  | 'gbClash';

interface ResolvedRequest {
  req: HitRequest;
  outcome: ResolvedOutcome;
  damage: number;
  rawDamage: number;
  staminaCost: number;
  stunKind?: StunKind;
  stunTicks?: number;
  armored: boolean;
  bleedApplied: boolean;
  pushback: number;
}

interface ActivationMods {
  skipTicks: number;
  damageMul: number;
}

interface BufferedWithSource extends BufferedInputState {
  fromBuffer: boolean;
  index: number;
}

function emptyStats(): CombatStats {
  return {
    hits: 0,
    blocks: 0,
    parries: 0,
    guardBreaks: 0,
    dodges: 0,
    damageDealt: 0,
    damageTaken: 0,
    bleedsApplied: 0,
  };
}

export class CombatSim {
  readonly ruleset: RulesetDef;
  readonly kits: Record<string, WeaponKitDef>;
  readonly armors: Record<string, ArmorProfile>;
  state: CombatSnapshot;
  lastEvents: SimEvent[] = [];
  private readonly modsCache = new Map<string, ResolvedGearMods>();
  private readonly combatantMods = new Map<string, ResolvedGearMods>();

  constructor(options: CombatSimOptions) {
    this.ruleset = options.ruleset;
    this.kits = options.content.kits;
    this.armors = options.content.armors;
    if (options.fighters.length < 2) {
      throw new Error('CombatSim requires at least two fighters');
    }

    const n = options.fighters.length;
    const combatants: CombatantState[] = options.fighters.map((f, i) => {
      if (!this.kits[f.kitId]) throw new Error(`Unknown kit: ${f.kitId}`);
      if (!this.armors[f.armorId]) throw new Error(`Unknown armor: ${f.armorId}`);
      const pos = f.pos ? copyVec2(f.pos) : vec2((i - (n - 1) / 2) * 2.4, 0);
      const baseMods = this.getModsFor(f.kitId, f.armorId);
      const mods = f.extraMods
        ? combineGearMods({ mods: baseMods }, { mods: f.extraMods })
        : baseMods;
      this.combatantMods.set(f.id, mods);
      const hpBonus = f.exactResources ? 0 : mods.maxHpBonus;
      const staminaBonus = f.exactResources ? 0 : mods.maxStaminaBonus;
      const maxHp = (f.maxHp ?? this.ruleset.maxHp) + hpBonus;
      const maxStamina = (f.maxStamina ?? this.ruleset.maxStamina) + staminaBonus;
      const hp =
        f.hp != null
          ? f.hp <= 0
            ? 0
            : Math.min(maxHp, f.hp + hpBonus)
          : maxHp;
      const stamina =
        f.stamina != null ? Math.max(0, Math.min(maxStamina, f.stamina + staminaBonus)) : maxStamina;
      return {
        id: f.id,
        team: f.team,
        kitId: f.kitId,
        armorId: f.armorId,
        pos,
        facing: f.facing ?? 0,
        stance: 'top',
        hp,
        maxHp,
        stamina,
        maxStamina,
        alive: true,
        currentAction: null,
        stun: null,
        exhaustedUntilTick: 0,
        lastStaminaSpendTick: 0,
        riposteUntilTick: -1,
        effects: [],
        buffer: [],
        stats: emptyStats(),
      };
    });

    this.state = {
      tick: 0,
      combatants,
      roundOver: false,
      winnerTeam: null,
      draw: false,
    };

    // Default facing: face nearest opponent unless explicitly provided.
    options.fighters.forEach((f, i) => {
      if (f.facing != null) return;
      const c = combatants[i]!;
      const target = this.nearestOpponent(c);
      if (target) c.facing = yawFromTo(c.pos, target.pos);
    });
  }

  getCombatant(id: string): CombatantState | undefined {
    return this.state.combatants.find((c) => c.id === id);
  }

  /** Detection window (ticks) at which this combatant's RMB/K becomes a parry. */
  parryDetectFor(c: CombatantState): number {
    return this.parryTiming(c).detect;
  }

  clone(): CombatSim {
    throw new Error('clone() is not implemented yet; use snapshot() for read-only copies');
  }

  snapshot(): CombatSnapshot {
    return JSON.parse(JSON.stringify(this.state)) as CombatSnapshot;
  }

  step(inputs: Record<string, InputCommand>): SimEvent[] {
    if (this.state.roundOver) return [];

    const tick = this.state.tick;
    const events: SimEvent[] = [];

    // 1) Expire actions / stuns, tick periodic effects, regenerate stamina.
    for (const c of this.state.combatants) {
      this.expireAction(c, tick, events);
      if (c.stun && tick >= c.stun.untilTick) c.stun = null;
      if (!c.alive) continue;
      this.tickEffects(c, tick, events);
      if (c.hp > 0) this.tickRegen(c);
    }
    this.processDeaths(tick, events);
    this.checkRoundOver(tick, events);
    if (this.state.roundOver) {
      this.state.tick = tick + 1;
      this.lastEvents = events;
      return events;
    }

    for (const c of this.state.combatants) {
      if (!c.alive) continue;
      if (
        tick >= c.exhaustedUntilTick &&
        tick - c.lastStaminaSpendTick >= this.ruleset.staminaRegenDelayTicks &&
        c.stamina < c.maxStamina
      ) {
        const regen = this.ruleset.staminaRegenPerTick * this.getMods(c).staminaRegenMul;
        c.stamina = Math.min(c.maxStamina, c.stamina + regen);
      }
    }

    // 2) Inputs & ability activation.
    for (const c of this.state.combatants) {
      if (!c.alive) continue;
      c.buffer = c.buffer.filter((e) => tick - e.tick <= this.ruleset.inputBufferTicks);
      this.processInput(c, inputs[c.id] ?? NEUTRAL_INPUT, tick, events);
    }

    // 3) Movement (snapshot positions keep warp/dodge order-independent).
    const positionsBefore = new Map<string, Vec2>();
    for (const c of this.state.combatants) positionsBefore.set(c.id, copyVec2(c.pos));
    for (const c of this.state.combatants) {
      if (!c.alive) continue;
      this.advanceMovement(c, inputs[c.id] ?? NEUTRAL_INPUT, tick, positionsBefore);
    }
    this.resolveBodyAndArena();

    // Neutral and parry states face their target.
    for (const c of this.state.combatants) {
      if (!c.alive) continue;
      if (!c.currentAction || c.currentAction.category === 'parry') {
        const target = this.resolveTarget(c, inputs[c.id] ?? NEUTRAL_INPUT);
        if (target) {
          c.facing = yawFromTo(c.pos, target.pos);
          c.targetId = target.id;
        }
      }
    }

    // 4) Evaluate all hits from this tick's snapshot, then apply simultaneously.
    const requests = this.buildHitRequests(tick);
    if (requests.length > 0) {
      for (let i = 0; i < requests.length; i++) {
        for (let j = i + 1; j < requests.length; j++) {
          const a = requests[i]!;
          const b = requests[j]!;
          if (
            a.category === 'guardBreak' &&
            b.category === 'guardBreak' &&
            a.attacker.id === b.defender.id &&
            a.defender.id === b.attacker.id
          ) {
            a.clash = true;
            b.clash = true;
          }
        }
      }
      const resolved = requests.map((req) => this.evaluateRequest(req, tick));
      for (const result of resolved) {
        this.applyResolved(result, tick, events);
      }
      this.resolveBodyAndArena();
    }

    this.processDeaths(tick, events);
    this.checkRoundOver(tick, events);
    this.state.tick = tick + 1;
    this.lastEvents = events;
    return events;
  }

  // ---------------------------------------------------------------------------
  // Start-of-tick
  // ---------------------------------------------------------------------------

  private expireAction(c: CombatantState, tick: number, events: SimEvent[]): void {
    const rt = c.currentAction;
    if (!rt) return;
    if (rt.category === 'parry') {
      const parry = this.getKit(c).parry;
      if (tick - rt.startTick >= this.parryTiming(c).state) {
        c.currentAction = null;
        if (!rt.parrySucceeded) {
          this.spendStamina(c, parry.whiffStaminaCost * this.getMods(c).parryWhiffStaminaMul, tick);
          this.setStun(c, 'parryWhiff', parry.recoveryTicks, tick);
          events.push({ type: 'parry.whiff', tick, actor: c.id });
        }
      }
      return;
    }
    const action = this.getAction(c, rt.abilityId);
    if (tick - rt.startTick >= actionTotalTicks(action)) {
      c.currentAction = null;
    }
  }

  private tickEffects(c: CombatantState, tick: number, events: SimEvent[]): void {
    if (c.effects.length === 0) return;
    const bleed = this.ruleset.bleed;
    for (const eff of c.effects) {
      if (eff.id !== 'bleed') continue;
      while (eff.pulsesLeft > 0 && tick >= eff.nextTickAt) {
        const dmg = bleed.damagePerStackPerPulse * eff.stacks;
        c.hp = Math.max(0, c.hp - dmg);
        c.stats.damageTaken += dmg;
        eff.pulsesLeft -= 1;
        eff.nextTickAt += bleed.intervalTicks;
        events.push({
          type: 'bleed.tick',
          tick,
          actor: c.id,
          damage: dmg,
          stacks: eff.stacks,
          hpAfter: c.hp,
        });
        if (c.hp <= 0) break;
      }
    }
    c.effects = c.effects.filter((e) => e.pulsesLeft > 0);
  }

  private tickRegen(c: CombatantState): void {
    if (c.hp <= 0 || c.hp >= c.maxHp) return;
    const regen = this.getMods(c).hpRegenPerSec / 60;
    if (regen > 0) c.hp = Math.min(c.maxHp, c.hp + regen);
  }

  // ---------------------------------------------------------------------------
  // Input & ability activation
  // ---------------------------------------------------------------------------

  private processInput(c: CombatantState, input: InputCommand, tick: number, events: SimEvent[]): void {
    c.stance = input.stance;

    const fresh: BufferedInputState[] = [];
    const pushFresh = (kind: BufferedKind) => {
      if (input.press?.[kind]) fresh.push({ kind, tick });
    };
    pushFresh('guardBreak');
    pushFresh('light');
    pushFresh('heavy');
    pushFresh('dodge');

    const feintPressed = !!input.press?.feint;
    const canAct = !c.stun && tick >= c.exhaustedUntilTick;

    // Feint: only cancels an attack inside its feint window and costs extra stamina.
    if (feintPressed && c.currentAction?.category === 'attack' && canAct) {
      const rt = c.currentAction;
      const action = this.getAction(c, rt.abilityId);
      const age = tick - rt.startTick;
      const w = action.windows.feint;
      if (
        w &&
        age >= w[0] &&
        age <= w[1] &&
        c.stamina + EPS >= this.ruleset.feintExtraStaminaCost
      ) {
        this.spendStamina(c, this.ruleset.feintExtraStaminaCost, tick);
        const abilityId = rt.abilityId;
        c.currentAction = null;
        this.setStun(c, 'feint', this.ruleset.feintRecoveryTicks, tick);
        events.push({ type: 'feint', tick, actor: c.id, abilityId });
        this.pushFreshToBuffer(c, fresh);
        return;
      }
    }

    if (!canAct) {
      this.pushFreshToBuffer(c, fresh);
      return;
    }

    // Dodge has priority and can only start from neutral or after dodgeCancel.
    const dodgeAbility = this.findAbilityByInput(c, 'dodge', c.stance);
    if (dodgeAbility && this.canDodgeNow(c, tick)) {
      const freshIdx = fresh.findIndex((f) => f.kind === 'dodge');
      const bufferedIdx =
        freshIdx < 0 ? c.buffer.findIndex((b) => b.kind === 'dodge') : -1;
      if (freshIdx >= 0 || bufferedIdx >= 0) {
        const ok = this.activateAbility(
          c,
          dodgeAbility,
          c.stance,
          input,
          tick,
          events,
          { skipTicks: 0, damageMul: 1 },
        );
        if (freshIdx >= 0) fresh.splice(freshIdx, 1);
        else if (bufferedIdx >= 0) c.buffer.splice(bufferedIdx, 1);
        // If activation failed (e.g. not enough stamina), the input is consumed.
        void ok;
        this.pushFreshToBuffer(c, fresh);
        return;
      }
    }

    // Parry intercept: a fresh RMB becomes Parry when an incoming parryable hit
    // lands within detectPreTicks and its lane matches the current stance.
    const freshHeavyIdx = fresh.findIndex((f) => f.kind === 'heavy');
    if (
      freshHeavyIdx >= 0 &&
      this.canParryNow(c, tick) &&
      this.hasIncomingParryWindow(c, tick, input.stance)
    ) {
      fresh.splice(freshHeavyIdx, 1);
      this.startParry(c, input, tick, events);
      this.pushFreshToBuffer(c, fresh);
      return;
    }

    // Buffered inputs in arrival order.
    for (let i = 0; i < c.buffer.length; i++) {
      const kind = c.buffer[i]!.kind;
      if (kind === 'dodge') continue; // handled above
      if (this.tryActivateInput(c, kind, input, tick, events)) {
        c.buffer.splice(i, 1);
        this.pushFreshToBuffer(c, fresh);
        return;
      }
    }

    // Fresh inputs for this tick.
    for (const kind of ['guardBreak', 'light', 'heavy'] as const) {
      const idx = fresh.findIndex((f) => f.kind === kind);
      if (idx < 0) continue;
      if (this.tryActivateInput(c, kind, input, tick, events)) {
        fresh.splice(idx, 1);
        this.pushFreshToBuffer(c, fresh);
        return;
      }
    }
    this.pushFreshToBuffer(c, fresh);
  }

  private pushFreshToBuffer(c: CombatantState, fresh: BufferedInputState[]): void {
    for (const f of fresh) c.buffer.push(f);
    const maxEntries = 8;
    if (c.buffer.length > maxEntries) c.buffer.splice(0, c.buffer.length - maxEntries);
  }

  private tryActivateInput(
    c: CombatantState,
    kind: BufferedKind,
    input: InputCommand,
    tick: number,
    events: SimEvent[],
  ): boolean {
    if (kind === 'dodge') return false;

    if (!c.currentAction) {
      const ability = this.findAbilityByInput(c, kind, c.stance);
      if (!ability) return false;
      return this.activateAbility(c, ability, c.stance, input, tick, events, {
        skipTicks: 0,
        damageMul: 1,
      });
    }

    const rt = c.currentAction;
    if (rt.category !== 'attack' || (kind !== 'light' && kind !== 'heavy')) return false;

    const action = this.getAction(c, rt.abilityId);
    const age = tick - rt.startTick;
    const w = action.windows.chain;
    if (!w || age < w[0] || age > w[1]) return false;

    const kit = this.getKit(c);
    for (const chain of kit.chains) {
      if (chain.from !== rt.abilityId || chain.input !== kind) continue;
      const to = kit.abilities.find((a) => a.id === chain.to);
      if (!to || !this.laneAllowed(to.allowedLanes, c.stance)) continue;
      return this.activateAbility(c, to, c.stance, input, tick, events, {
        skipTicks: chain.startupBonus,
        damageMul: chain.damageMul,
      });
    }
    return false;
  }

  private activateAbility(
    c: CombatantState,
    ability: AbilityDef,
    lane: Lane,
    input: InputCommand,
    tick: number,
    events: SimEvent[],
    mods: ActivationMods,
  ): boolean {
    if (!this.laneAllowed(ability.allowedLanes, lane)) return false;
    const cost = this.abilityStaminaCost(c, ability);
    if (c.stamina + EPS < cost) return false;

    this.spendStamina(c, cost, tick);
    const action = this.getActionById(c, ability.action);
    const target = this.resolveTarget(c, input);
    if (target) {
      c.targetId = target.id;
      c.facing = yawFromTo(c.pos, target.pos);
    }

    const rt: ActionRuntimeState = {
      abilityId: ability.id,
      actionId: action.id,
      category: ability.category,
      lane,
      startTick: tick,
      skipTicks: mods.skipTicks,
      damageMul: mods.damageMul,
      targetId: target?.id,
      hitTicksResolved: 0,
      warpMoved: 0,
    };

    if (ability.category === 'dodge') {
      let dir: Vec2;
      if (Math.hypot(input.move.x, input.move.z) > 0.05) {
        dir = normalizeVec2(input.move);
      } else {
        const fwd = forwardFromYaw(c.facing);
        dir = { x: -fwd.x, z: -fwd.z };
      }
      rt.dodgeOrigin = copyVec2(c.pos);
      rt.dodgeDir = dir;
      c.stats.dodges += 1;
    }

    c.currentAction = rt;
    events.push({
      type: 'action.started',
      tick,
      actor: c.id,
      abilityId: ability.id,
      lane,
      chained: mods.skipTicks > 0,
    });
    return true;
  }

  private startParry(c: CombatantState, input: InputCommand, tick: number, events: SimEvent[]): void {
    const target = this.resolveTarget(c, input);
    if (target) {
      c.facing = yawFromTo(c.pos, target.pos);
      c.targetId = target.id;
    }
    c.currentAction = {
      abilityId: 'parry',
      actionId: null,
      category: 'parry',
      lane: c.stance,
      startTick: tick,
      skipTicks: 0,
      damageMul: 1,
      targetId: target?.id,
      hitTicksResolved: 0,
      warpMoved: 0,
    };
    events.push({
      type: 'action.started',
      tick,
      actor: c.id,
      abilityId: 'parry',
      lane: c.stance,
      chained: false,
    });
  }

  private canDodgeNow(c: CombatantState, tick: number): boolean {
    if (c.stun || tick < c.exhaustedUntilTick) return false;
    const rt = c.currentAction;
    if (!rt) return true;
    if (rt.category !== 'attack') return false;
    const action = this.getAction(c, rt.abilityId);
    const dc = action.windows.dodgeCancel;
    return dc != null && tick - rt.startTick >= dc;
  }

  private canParryNow(c: CombatantState, tick: number): boolean {
    if (c.stun || tick < c.exhaustedUntilTick) return false;
    if (!c.currentAction) return true;
    return this.canGuard(c, tick);
  }

  private canGuard(c: CombatantState, tick: number): boolean {
    if (!c.alive || c.stun || tick < c.exhaustedUntilTick || c.stamina <= 0) return false;
    const rt = c.currentAction;
    if (!rt) return true;
    if (rt.category !== 'attack') return false;
    const action = this.getAction(c, rt.abilityId);
    const go = action.windows.guardOpen;
    return go != null && tick - rt.startTick >= go;
  }

  private hasIncomingParryWindow(c: CombatantState, tick: number, stance: Lane): boolean {
    const detect = this.parryTiming(c).detect;
    for (const other of this.state.combatants) {
      if (!other.alive || other.team === c.team) continue;
      const rt = other.currentAction;
      if (!rt || rt.category !== 'attack') continue;
      if (rt.lane !== stance) continue;
      const action = this.getAction(other, rt.abilityId);
      if (!action.guard?.parryable) continue;
      const remaining = this.nextPendingHitRemaining(other, tick);
      if (remaining != null && remaining >= 0 && remaining <= detect) return true;
    }
    return false;
  }

  private nextPendingHitRemaining(c: CombatantState, tick: number): number | null {
    const rt = c.currentAction;
    if (!rt || (rt.category !== 'attack' && rt.category !== 'guardBreak')) return null;
    const action = this.getAction(c, rt.abilityId);
    const effectiveAge = tick - rt.startTick + rt.skipTicks;
    for (let i = rt.hitTicksResolved; i < action.hitTicks.length; i++) {
      const remaining = action.hitTicks[i]! - effectiveAge;
      if (remaining >= 0) return remaining;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Movement & geometry
  // ---------------------------------------------------------------------------

  private advanceMovement(
    c: CombatantState,
    input: InputCommand,
    tick: number,
    positionsBefore: Map<string, Vec2>,
  ): void {
    const rt = c.currentAction;

    if (rt) {
      if (rt.category === 'dodge') {
        const action = this.getAction(c, rt.abilityId);
        const dodge = action.dodge;
        if (dodge && rt.dodgeOrigin && rt.dodgeDir) {
          const age = tick - rt.startTick;
          const progress = clamp((age + 1) / dodge.moveTicks, 0, 1);
          const dist = dodge.distance * easeOutQuad(progress);
          c.pos.x = rt.dodgeOrigin.x + rt.dodgeDir.x * dist;
          c.pos.z = rt.dodgeOrigin.z + rt.dodgeDir.z * dist;
        }
        return;
      }

      if ((rt.category === 'attack' || rt.category === 'guardBreak') && rt.targetId) {
        const action = this.getAction(c, rt.abilityId);
        const warp = action.warp;
        const age = tick - rt.startTick;
        if (warp && age < warp.ticks) {
          const target = this.getCombatant(rt.targetId);
          const targetPos = positionsBefore.get(rt.targetId);
          if (target && target.alive && targetPos) {
            const dx = targetPos.x - c.pos.x;
            const dz = targetPos.z - c.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > EPS) {
              c.facing = Math.atan2(dx, dz);
              const progress = clamp((age + 1) / warp.ticks, 0, 1);
              const allowedTotal = warp.maxMove * easeOutQuad(progress);
              const allowance = Math.max(0, allowedTotal - rt.warpMoved);
              const minGap = Math.max(this.ruleset.bodyRadius * 2, warp.preferredGap);
              const maxStep = Math.max(0, dist - minGap);
              const step = Math.min(allowance, maxStep);
              if (step > 0) {
                c.pos.x += (dx / dist) * step;
                c.pos.z += (dz / dist) * step;
                rt.warpMoved += step;
              }
            }
          }
        }
      }
      return;
    }

    if (c.stun) return;
    const speedFactor = tick < c.exhaustedUntilTick ? this.ruleset.exhaustedMoveFactor : 1;
    let mv = input.move;
    const len = Math.hypot(mv.x, mv.z);
    if (len > 1) mv = { x: mv.x / len, z: mv.z / len };
    const step = (this.ruleset.moveSpeed * speedFactor * this.getMods(c).moveSpeedMul) / 60;
    c.pos.x += mv.x * step;
    c.pos.z += mv.z * step;
  }

  private resolveBodyAndArena(): void {
    const cs = this.state.combatants;
    const rr = this.ruleset.bodyRadius * 2;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < cs.length; i++) {
        const a = cs[i]!;
        if (!a.alive) continue;
        for (let j = i + 1; j < cs.length; j++) {
          const b = cs[j]!;
          if (!b.alive) continue;
          let dx = b.pos.x - a.pos.x;
          let dz = b.pos.z - a.pos.z;
          let dist = Math.hypot(dx, dz);
          if (dist >= rr) continue;
          if (dist < EPS) {
            dx = 1;
            dz = 0;
            dist = 1;
          }
          const push = (rr - dist) / 2;
          a.pos.x -= (dx / dist) * push;
          a.pos.z -= (dz / dist) * push;
          b.pos.x += (dx / dist) * push;
          b.pos.z += (dz / dist) * push;
        }
      }
      const limit = this.ruleset.arenaRadius - this.ruleset.bodyRadius;
      for (const c of cs) {
        if (c.alive) clampToArena(c.pos, limit);
      }
    }
  }

  private inHitShape(attacker: CombatantState, defender: CombatantState, action: ActionDef): boolean {
    if (!action.hitShape) return false;
    return inHitShape(
      attacker.pos,
      attacker.facing,
      defender.pos,
      this.ruleset.bodyRadius,
      action.hitShape,
    );
  }

  private buildHitRequests(tick: number): HitRequest[] {
    const requests: HitRequest[] = [];
    for (const attacker of this.state.combatants) {
      if (!attacker.alive) continue;
      const rt = attacker.currentAction;
      if (!rt || (rt.category !== 'attack' && rt.category !== 'guardBreak')) continue;
      const action = this.getAction(attacker, rt.abilityId);
      const effectiveAge = tick - rt.startTick + rt.skipTicks;
      const mods = this.getMods(attacker);
      const typeMul = action.tags.includes('Action.Heavy')
        ? mods.heavyDamageMul
        : action.tags.includes('Action.Light')
          ? mods.lightDamageMul
          : 1;
      const riposteMul = attacker.riposteUntilTick >= tick ? mods.riposteDamageMul : 1;
      const damageMul = rt.damageMul * mods.damageMul * typeMul * riposteMul;

      while (
        rt.hitTicksResolved < action.hitTicks.length &&
        action.hitTicks[rt.hitTicksResolved]! <= effectiveAge
      ) {
        rt.hitTicksResolved += 1;
        for (const defender of this.state.combatants) {
          if (!defender.alive || defender.team === attacker.team) continue;
          if (!this.inHitShape(attacker, defender, action)) continue;
          const dir = normalizeVec2({
            x: defender.pos.x - attacker.pos.x,
            z: defender.pos.z - attacker.pos.z,
          });
          const fallback = forwardFromYaw(attacker.facing);
          requests.push({
            attacker,
            defender,
            abilityId: rt.abilityId,
            actionId: action.id,
            category: rt.category,
            action,
            lane: rt.lane,
            rawDamage: action.damage?.amount ?? 0,
            damageMul,
            damageType: action.damage?.type,
            region: action.damage?.region,
            dir: Math.hypot(dir.x, dir.z) > EPS ? dir : fallback,
            clash: false,
          });
        }
      }
    }
    return requests;
  }

  // ---------------------------------------------------------------------------
  // Hit resolution
  // ---------------------------------------------------------------------------

  private evaluateRequest(req: HitRequest, tick: number): ResolvedRequest {
    const { attacker: a, defender: d, action } = req;
    const dca = d.currentAction;
    const armor = this.armors[d.armorId]!;
    const attackerMods = this.getMods(a);
    const defenderMods = this.getMods(d);
    const reduceByFlat = (base: number, min = 1): number =>
      Math.max(min, base - defenderMods.flatDamageReduction);

    // Dodge i-frames take priority over everything.
    if (dca?.category === 'dodge') {
      const dodgeAction = this.getAction(d, dca.abilityId);
      const w = dodgeAction.windows.iframes;
      const age = tick - dca.startTick;
      if (w && age >= w[0] && age <= w[1] + defenderMods.dodgeIframesBonus) {
        return {
          req,
          outcome: 'evaded',
          damage: 0,
          rawDamage: 0,
          staminaCost: 0,
          armored: false,
          bleedApplied: false,
          pushback: 0,
        };
      }
    }

    // Snapshot hyper armor on the defender.
    let armored = false;
    if (dca && (dca.category === 'attack' || dca.category === 'guardBreak')) {
      const dAction = this.getAction(d, dca.abilityId);
      const w = dAction.windows.armor;
      const age = tick - dca.startTick;
      if (w && age >= w[0] && age <= w[1]) armored = true;
    }

    // Guard Break: no HP damage; beats guard/parry, trades with active attacks.
    if (req.category === 'guardBreak') {
      const gb = action.guardBreak!;
      const staminaDamage = Math.max(1, Math.round(gb.staminaDamage * attackerMods.guardBreakMul));
      if (req.clash) {
        return {
          req,
          outcome: 'gbClash',
          damage: 0,
          rawDamage: 0,
          staminaCost: 0,
          stunKind: 'stagger',
          stunTicks: gb.staggerTicks,
          armored: false,
          bleedApplied: false,
          pushback: gb.pushback,
        };
      }
      const defensive = this.canGuard(d, tick) || dca?.category === 'parry';
      return {
        req,
        outcome: defensive ? 'guardBroken' : 'stagger',
        damage: 0,
        rawDamage: 0,
        staminaCost: staminaDamage,
        stunKind: defensive ? 'guardBroken' : 'stagger',
        stunTicks: defensive ? gb.guardBrokenTicks : gb.staggerTicks,
        armored: false,
        bleedApplied: false,
        pushback: gb.pushback,
      };
    }

    const guard = action.guard!;
    const region = req.region!;
    const damageType = req.damageType!;
    const armorRaw = armor.regions[region][damageType];
    const armorMult =
      armorRaw < 1 ? armorRaw + (1 - armorRaw) * attackerMods.armorPen : armorRaw;
    const raw = req.rawDamage * req.damageMul;

    // Parry: requires active parry state, matching lane, and parryable attack.
    if (guard.parryable && dca?.category === 'parry' && dca.lane === req.lane) {
      const age = tick - dca.startTick;
      if (age < this.parryTiming(d).state) {
        return {
          req,
          outcome: 'parried',
          damage: 0,
          rawDamage: raw,
          staminaCost: 0,
          armored: false,
          bleedApplied: false,
          pushback: 0,
        };
      }
    }

    // Passive guard: lane must match, and defender must be allowed to guard.
    if (guard.blockable && this.canGuard(d, tick) && d.stance === req.lane) {
      const blockCost = Math.max(
        1,
        Math.round(guard.blockStaminaCost * defenderMods.blockCostTakenMul),
      );
      if (d.stamina + EPS >= blockCost) {
        const chipBase =
          guard.chipRatio > 0 && raw > 0
            ? Math.max(1, Math.round(raw * guard.chipRatio * armorMult * defenderMods.chipTakenMul))
            : 0;
        const chip = chipBase > 0 ? reduceByFlat(chipBase, 0) : 0;
        return {
          req,
          outcome: 'blocked',
          damage: chip,
          rawDamage: raw,
          staminaCost: blockCost,
          stunKind: 'block',
          stunTicks: action.blockStunTicks,
          armored: false,
          bleedApplied: false,
          pushback: action.blockPushback,
        };
      }
      // Not enough stamina to block: full hit + guard broken.
      const full = reduceByFlat(Math.max(1, Math.round(raw * armorMult)), 1);
      return {
        req,
        outcome: 'guardBrokenHit',
        damage: full,
        rawDamage: raw,
        staminaCost: 0,
        stunKind: 'guardBroken',
        stunTicks: this.ruleset.guardBrokenTicks,
        armored: false,
        bleedApplied: false,
        pushback: action.knockback,
      };
    }

    const damage = reduceByFlat(Math.max(1, Math.round(raw * armorMult)), 1);
    const bleed =
      this.ruleset.bleed.enabled &&
      damageType === 'slash' &&
      armorMult >= this.ruleset.bleed.thresholdSlashMultiplier;

    return {
      req,
      outcome: 'hit',
      damage,
      rawDamage: raw,
      staminaCost: 0,
      stunKind: armored ? undefined : 'hit',
      stunTicks: armored ? undefined : action.hitStunTicks,
      armored,
      bleedApplied: bleed,
      pushback: action.knockback,
    };
  }

  private applyResolved(r: ResolvedRequest, tick: number, events: SimEvent[]): void {
    const { req, outcome } = r;
    const a = req.attacker;
    const d = req.defender;
    const action = req.action;
    const push = (c: CombatantState, dist: number) => {
      c.pos.x += req.dir.x * dist;
      c.pos.z += req.dir.z * dist;
    };

    const pushResolvedEvent = (bleedApplied: boolean) => {
      events.push({
        type: 'action.resolved',
        tick,
        attacker: a.id,
        defender: d.id,
        abilityId: req.abilityId,
        outcome,
        damage: r.damage,
        rawDamage: r.rawDamage,
        region: req.region,
        damageType: req.damageType,
        hpAfter: d.hp,
        staminaAfter: d.stamina,
        bleedApplied,
      });
    };

    if (outcome === 'evaded') {
      pushResolvedEvent(false);
      return;
    }

    if (outcome === 'hit' || outcome === 'guardBrokenHit') {
      d.hp = Math.max(0, d.hp - r.damage);
      a.stats.hits += 1;
      a.stats.damageDealt += r.damage;
      d.stats.damageTaken += r.damage;
      const lifesteal = this.getMods(a).lifestealPct;
      if (lifesteal > 0 && r.damage > 0 && a.hp > 0 && a.hp < a.maxHp) {
        a.hp = Math.min(a.maxHp, a.hp + Math.max(1, Math.round(r.damage * lifesteal)));
      }
      push(d, r.pushback);

      if (outcome === 'guardBrokenHit') {
        d.stamina = 0;
        d.lastStaminaSpendTick = tick;
        d.exhaustedUntilTick = Math.max(d.exhaustedUntilTick, tick + this.ruleset.exhaustedTicks);
        d.currentAction = null;
        this.setStun(d, 'guardBroken', r.stunTicks ?? this.ruleset.guardBrokenTicks, tick);
      } else if (!r.armored) {
        d.currentAction = null;
        this.setStun(d, 'hit', r.stunTicks ?? action.hitStunTicks, tick);
      }

      let bled = false;
      if (r.bleedApplied && d.hp > 0) {
        this.applyBleed(d, tick, a.id);
        a.stats.bleedsApplied += 1;
        bled = true;
      }
      pushResolvedEvent(bled);
      return;
    }

    if (outcome === 'blocked') {
      d.stamina = Math.max(0, d.stamina - r.staminaCost);
      d.lastStaminaSpendTick = tick;
      if (d.stamina <= 0) {
        d.exhaustedUntilTick = Math.max(d.exhaustedUntilTick, tick + this.ruleset.exhaustedTicks);
      }
      d.hp = Math.max(0, d.hp - r.damage);
      d.stats.blocks += 1;
      d.stats.damageTaken += r.damage;
      a.stats.damageDealt += r.damage;
      d.currentAction = null;
      this.setStun(d, 'block', r.stunTicks ?? action.blockStunTicks, tick);
      push(d, r.pushback);
      pushResolvedEvent(false);
      return;
    }

    if (outcome === 'parried') {
      const parry = this.getKit(d).parry;
      d.currentAction = null;
      d.riposteUntilTick = tick + parry.riposteTicks;
      d.stamina = Math.min(
        d.maxStamina,
        d.stamina + parry.successStaminaRefund + this.getMods(d).parryRefundBonus,
      );
      d.stats.parries += 1;
      a.currentAction = null;
      this.setStun(a, 'parried', parry.attackerStunTicks, tick);
      pushResolvedEvent(false);
      return;
    }

    // guardBroken | stagger | gbClash
    const gb = action.guardBreak!;
    const staminaCost = r.staminaCost;
    d.stamina = Math.max(0, d.stamina - staminaCost);
    if (staminaCost > 0) d.lastStaminaSpendTick = tick;
    if (d.stamina <= 0) {
      d.exhaustedUntilTick = Math.max(d.exhaustedUntilTick, tick + this.ruleset.exhaustedTicks);
    }
    d.currentAction = null;
    this.setStun(d, r.stunKind ?? 'stagger', r.stunTicks ?? gb.staggerTicks, tick);
    push(d, r.pushback);
    if (outcome === 'guardBroken') a.stats.guardBreaks += 1;
    pushResolvedEvent(false);
  }

  private applyBleed(c: CombatantState, tick: number, sourceId: string): void {
    const def = this.ruleset.bleed;
    const existing = c.effects.find((e) => e.id === 'bleed');
    if (existing) {
      existing.stacks = Math.min(def.maxStacks, existing.stacks + 1);
      existing.pulsesLeft = def.pulses;
      existing.nextTickAt = tick + def.intervalTicks;
      existing.sourceId = sourceId;
      return;
    }
    const eff: ActiveEffectState = {
      id: 'bleed',
      stacks: 1,
      pulsesLeft: def.pulses,
      nextTickAt: tick + def.intervalTicks,
      sourceId,
    };
    c.effects.push(eff);
  }

  private setStun(c: CombatantState, kind: StunKind, ticks: number, tick: number): void {
    if (ticks <= 0) return;
    const untilTick = tick + ticks;
    if (!c.stun) {
      c.stun = { kind, untilTick };
      return;
    }
    const np = STUN_PRIORITY[kind];
    const op = STUN_PRIORITY[c.stun.kind];
    if (np > op || (np === op && untilTick > c.stun.untilTick)) {
      c.stun = { kind, untilTick };
    }
  }

  private spendStamina(c: CombatantState, amount: number, tick: number): void {
    if (amount <= 0) return;
    c.stamina = Math.max(0, c.stamina - amount);
    c.lastStaminaSpendTick = tick;
    if (c.stamina <= 0) {
      c.exhaustedUntilTick = Math.max(c.exhaustedUntilTick, tick + this.ruleset.exhaustedTicks);
    }
  }

  private processDeaths(tick: number, events: SimEvent[]): void {
    for (const c of this.state.combatants) {
      if (!c.alive || c.hp > 0) continue;
      c.hp = 0;
      c.alive = false;
      c.currentAction = null;
      c.stun = null;
      c.effects = [];
      c.buffer = [];
      events.push({ type: 'death', tick, actor: c.id });
    }
  }

  private checkRoundOver(tick: number, events: SimEvent[]): void {
    if (this.state.roundOver) return;
    const aliveTeams = new Set<number>();
    for (const c of this.state.combatants) {
      if (c.alive) aliveTeams.add(c.team);
    }
    if (aliveTeams.size > 1) return;
    this.state.roundOver = true;
    this.state.draw = aliveTeams.size === 0;
    this.state.winnerTeam = aliveTeams.size === 1 ? [...aliveTeams][0]! : null;
    events.push({
      type: 'round.over',
      tick,
      winnerTeam: this.state.winnerTeam,
      draw: this.state.draw,
    });
  }

  // ---------------------------------------------------------------------------
  // Content lookups & targets
  // ---------------------------------------------------------------------------

  private getModsFor(kitId: string, armorId: string): ResolvedGearMods {
    const key = `${kitId}|${armorId}`;
    let mods = this.modsCache.get(key);
    if (!mods) {
      mods = combineGearMods(this.kits[kitId], this.armors[armorId]);
      this.modsCache.set(key, mods);
    }
    return mods;
  }

  private getMods(c: CombatantState): ResolvedGearMods {
    return this.combatantMods.get(c.id) ?? this.getModsFor(c.kitId, c.armorId);
  }

  private parryTiming(c: CombatantState): { detect: number; state: number } {
    const parry = this.getKit(c).parry;
    const bonus = this.getMods(c).parryDetectBonus;
    const detect = Math.max(0, parry.detectPreTicks + bonus);
    // Accepted parry must remain active until the hit it was started for.
    const state = Math.max(detect, parry.stateTicks + bonus);
    return { detect, state };
  }

  private abilityStaminaCost(c: CombatantState, ability: AbilityDef): number {
    const mods = this.getMods(c);
    const mul =
      ability.input === 'light'
        ? mods.lightStaminaMul
        : ability.input === 'heavy'
          ? mods.heavyStaminaMul
          : 1;
    return Math.max(1, Math.round(ability.cost * mul * 10) / 10);
  }

  private getKit(c: CombatantState): WeaponKitDef {
    return this.kits[c.kitId]!;
  }

  private getActionById(c: CombatantState, actionId: string): ActionDef {
    const kit = this.getKit(c);
    const action = kit.actions.find((a) => a.id === actionId);
    if (!action) throw new Error(`Missing action '${actionId}' in kit '${c.kitId}'`);
    return action;
  }

  private getAction(c: CombatantState, abilityId: string): ActionDef {
    const kit = this.getKit(c);
    const ability = kit.abilities.find((a) => a.id === abilityId);
    if (!ability) throw new Error(`Missing ability '${abilityId}' in kit '${c.kitId}'`);
    return this.getActionById(c, ability.action);
  }

  private laneAllowed(allowed: readonly Lane[] | 'any', lane: Lane): boolean {
    return allowed === 'any' || allowed.includes(lane);
  }

  private findAbilityByInput(
    c: CombatantState,
    input: AbilityInput,
    stance: Lane,
  ): AbilityDef | undefined {
    return this.getKit(c).abilities.find(
      (a) => a.input === input && this.laneAllowed(a.allowedLanes, stance),
    );
  }

  private nearestOpponent(c: CombatantState): CombatantState | undefined {
    let best: CombatantState | undefined;
    let bd = Infinity;
    for (const o of this.state.combatants) {
      if (!o.alive || o.team === c.team || o.id === c.id) continue;
      const d = distanceVec2(c.pos, o.pos);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  private resolveTarget(c: CombatantState, input: InputCommand): CombatantState | undefined {
    if (input.lockTarget) {
      const locked = this.getCombatant(input.lockTarget);
      if (locked && locked.alive && locked.team !== c.team) return locked;
    }
    if (c.targetId) {
      const current = this.getCombatant(c.targetId);
      if (current && current.alive && current.team !== c.team) return current;
    }
    return this.nearestOpponent(c);
  }
}
