import * as THREE from 'three';
import type { CombatantState, InputCommand, SimEvent } from '../data/combatTypes.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type { DuelAI } from '../sim/ai.ts';
import type { UI, ThreatInfo } from './ui.ts';
import type { CombatFX } from './effects.ts';
import type { Sfx } from './audio.ts';
import type { PostFX } from './postfx.ts';
import type { KnightModel } from './knight.ts';
import { ProjectileView } from './projectileView.ts';
import {
  combatantStatus,
  enemyCardInfo,
  handleCombatEvent,
  pickIncomingThreat,
  type FeedbackCtx,
  type IncomingThreat,
} from './combatFeedback.ts';

const STEP = 1 / 60;

export interface CombatSessionDeps {
  sim: CombatSim;
  ui: UI;
  fx: CombatFX;
  audio: Sfx;
  postfx: PostFX;
  camera: THREE.PerspectiveCamera;
  models: Map<string, KnightModel>;
  center: THREE.Vector3;
  localId?: string;
  onShake?: (amount: number) => void;
  onEvents?: (events: SimEvent[], sim: CombatSim) => void;
  scene?: THREE.Scene;
}

export interface CombatStepOptions {
  beforeTick?: (first: boolean) => void;
  buildLocalInput: (sim: CombatSim, first: boolean) => InputCommand;
  maxSteps?: number;
}

export interface RoundEndOptions {
  delay: number;
  onStart?: (win: boolean) => void;
  onResolved: (win: boolean) => void;
}

export interface EnemyHudSpec {
  id: string;
  name: string;
  target?: boolean;
  hpText?: string;
  affix?: string;
  affixDesc?: string;
}

export function toThreatInfo(
  local: CombatantState,
  sim: CombatSim,
  incoming: IncomingThreat,
): ThreatInfo {
  const canAct = !local.currentAction && !local.stun && sim.state.tick >= local.exhaustedUntilTick;
  return {
    lane: incoming.lane,
    tempo: incoming.tempo,
    ticks: incoming.ticks,
    parryWindow: incoming.parryWindow,
    progress: incoming.progress,
    category: incoming.category,
    parryable: incoming.parryable,
    blockable: incoming.blockable,
    blockingNow: canAct && local.stance === incoming.lane,
    busy: !canAct,
  };
}

/** Shared local fixed-step combat runner + HUD/threat/event adapter (PVE + training). */
export class CombatSession {
  readonly sim: CombatSim;
  private readonly ui: UI;
  private readonly fx: CombatFX;
  private readonly audio: Sfx;
  private readonly postfx: PostFX;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly models: Map<string, KnightModel>;
  private readonly center: THREE.Vector3;
  private readonly localId: string;
  private readonly onShake?: (amount: number) => void;
  private readonly onEvents?: (events: SimEvent[], sim: CombatSim) => void;
  private readonly ais = new Map<string, DuelAI>();
  private acc = 0;
  private endTimer = -1;
  private result: 'win' | 'lose' | null = null;
  private resolved = false;
  private readonly projectileView: ProjectileView | null;

  constructor(deps: CombatSessionDeps) {
    this.sim = deps.sim;
    this.ui = deps.ui;
    this.fx = deps.fx;
    this.audio = deps.audio;
    this.postfx = deps.postfx;
    this.camera = deps.camera;
    this.models = deps.models;
    this.center = deps.center;
    this.localId = deps.localId ?? 'p1';
    this.onShake = deps.onShake;
    this.onEvents = deps.onEvents;
    this.projectileView = deps.scene ? new ProjectileView(deps.scene) : null;
  }

  addAI(id: string, ai: DuelAI): void {
    this.ais.set(id, ai);
  }

  clearAIs(): void {
    this.ais.clear();
  }

  local(): CombatantState | undefined {
    return this.sim.getCombatant(this.localId);
  }

  step(dt: number, options: CombatStepOptions): SimEvent[] {
    const sim = this.sim;
    if (sim.state.roundOver) return [];
    this.acc += dt;
    const all: SimEvent[] = [];
    let steps = 0;
    let first = true;
    const maxSteps = options.maxSteps ?? 5;
    while (this.acc >= STEP && steps < maxSteps) {
      if (sim.state.roundOver) break;
      this.acc -= STEP;
      steps += 1;
      options.beforeTick?.(first);
      const inputs: Record<string, InputCommand> = {
        [this.localId]: options.buildLocalInput(sim, first),
      };
      for (const [id, ai] of this.ais) inputs[id] = ai.nextInput(sim);
      const events = sim.step(inputs);
      all.push(...events);
      this.dispatch(events);
      first = false;
    }
    return all;
  }

  dispatch(events: SimEvent[]): void {
    if (events.length === 0) return;
    const ctx: FeedbackCtx = {
      ui: this.ui,
      fx: this.fx,
      audio: this.audio,
      postfx: this.postfx,
      sim: this.sim,
      center: this.center,
      camera: this.camera,
      localId: this.localId,
      models: this.models,
      shake: (a) => this.onShake?.(a),
    };
    for (const ev of events) handleCombatEvent(ev, ctx);
    this.onEvents?.(events, this.sim);
  }

  updateModels(time: number, dt: number, display?: Map<string, CombatantState>): void {
    for (const [id, model] of this.models) {
      const c = display?.get(id) ?? this.sim.getCombatant(id);
      if (c) model.updateCombat(c, this.sim, this.center, dt, time);
    }
    this.projectileView?.sync(this.sim.state.projectiles);
  }

  updateThreat(
    marker?: (attacker: CombatantState, info: ThreatInfo) => void,
  ): void {
    if (this.sim.state.roundOver) {
      this.ui.setThreatWarning(null);
      return;
    }
    const local = this.local();
    if (!local || !local.alive) {
      this.ui.setThreatWarning(null);
      return;
    }
    const enemies = this.sim.state.combatants.filter(
      (c) => c.team !== local.team && c.alive,
    );
    const incoming = pickIncomingThreat(enemies, local, this.sim);
    if (!incoming) {
      this.ui.setThreatWarning(null);
      return;
    }
    const info = toThreatInfo(local, this.sim, incoming);
    this.ui.setThreatWarning(info);
    const attacker = this.sim.getCombatant(incoming.fromId);
    if (attacker) marker?.(attacker, info);
  }

  updatePlayerHud(options: { loadout: string; status?: string; name?: string }): CombatantState | null {
    const local = this.local();
    if (!local) return null;
    this.ui.updatePlayer({
      name: options.name ?? '归序者',
      loadout: options.loadout,
      hp: local.hp,
      maxHp: local.maxHp,
      stamina: local.stamina,
      maxStamina: local.maxStamina,
      status: options.status ?? combatantStatus(local, this.sim, true),
    });
    return local;
  }

  updateEnemyHud(cards: readonly EnemyHudSpec[]): void {
    const infos = cards
      .map((spec) => {
        const c = this.sim.getCombatant(spec.id);
        if (!c) return null;
        return enemyCardInfo(c, this.sim, {
          name: spec.name,
          target: spec.target,
          hpText: spec.hpText,
          affix: spec.affix,
          affixDesc: spec.affixDesc,
        });
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    this.ui.updateCombatants(infos);
  }

  updateRoundEnd(dt: number, options: RoundEndOptions): void {
    if (!this.sim.state.roundOver) return;
    if (this.endTimer < 0) {
      this.endTimer = options.delay;
      const local = this.local();
      const win = !!local && (local.alive || this.sim.state.winnerTeam === local.team);
      this.result = win ? 'win' : 'lose';
      options.onStart?.(win);
      return;
    }
    this.endTimer -= dt;
    if (this.endTimer <= 0 && !this.resolved) {
      this.resolved = true;
      options.onResolved(this.result === 'win');
    }
  }
}
