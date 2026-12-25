import * as THREE from 'three';
import type { Lane, PressKind, SimEvent } from '../data/combatTypes.ts';
import { RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import type { MatchedMessage, RematchStartMessage, Side, SnapshotMessage } from '../online/protocol.ts';
import type { Sfx } from './audio.ts';
import type { CombatInput } from './controls.ts';
import type { CombatFX } from './effects.ts';
import type { RawInput } from './input.ts';
import type { KnightModel } from './knight.ts';
import type { PostFX } from './postfx.ts';
import type { RuntimeContent } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { ArenaSceneHandle } from './scenes.ts';
import type { UI } from './ui.ts';
import { kitName } from './arenaContent.ts';
import type { ArenaModeKind } from './arenaTypes.ts';
import type { ArenaStage } from './arenaStage.ts';
import { OnlineSnapshotBuffer, OnlineTransport, type NetAction } from './arenaOnlineTransport.ts';
import {
  onlineIntroBanner,
  onlineRoundHud,
  openOnlineConnectionLostModal,
  openOnlineResultModal,
  renderOnlineHud,
  updateOnlineRematchButton,
} from './arenaOnlineUI.ts';
import { handleCombatEvent, pickIncomingThreat, type FeedbackCtx } from './combatFeedback.ts';
import { toThreatInfo } from './combatSession.ts';
import { ProjectileView } from './projectileView.ts';

const PRESS_KEYS: readonly PressKind[] = ['light', 'heavy', 'guardBreak', 'feint', 'dodge'];

export interface ArenaOnlineDeps {
  ui: UI;
  raw: RawInput;
  audio: Sfx;
  postfx: PostFX;
  progress: GameProgress;
  save: () => void;
  content: RuntimeContent;
  onlineContent: RuntimeContent;
  arena: ArenaSceneHandle;
  fx: CombatFX;
  combatInput: CombatInput;
  stage: ArenaStage;
  getMode: () => ArenaModeKind;
  onEnterOnlineMode: () => void;
  onReturnToHub: (status: string) => void;
}

export class ArenaOnlineMode {
  private readonly transport: OnlineTransport;
  private readonly snapshots = new OnlineSnapshotBuffer();
  private roomCode = '';
  private you: Side = 'p1';
  private opponentName = '另一位归序者';
  private yourKit = 'longsword';
  private opponentKit = 'longsword';
  private sim: CombatSim | null = null;
  private score: [number, number] = [0, 0];
  private round = 1;
  private bestOf = 5;
  private matchOver = false;
  private winnerId: string | null = null;
  private resultShown = false;
  private opponentLeft = false;
  private pendingPress: Partial<Record<PressKind, boolean>> = {};
  private pendingMove = { x: 0, z: 0 };
  private pendingStance: Lane = 'top';
  private lastBannerAt = 0;
  private readonly models = new Map<string, KnightModel>();
  private readonly projectileView: ProjectileView;

  constructor(private readonly deps: ArenaOnlineDeps) {
    const { ui, audio } = deps;
    this.projectileView = new ProjectileView(deps.stage.scene);
    this.transport = new OnlineTransport({
      getMode: deps.getMode,
      setHubStatus: (text) => ui.setHubStatus(text),
      onRoom: (code) => {
        this.roomCode = code;
      },
      onMatched: (msg, isRematch) => this.startMatch(msg, isRematch),
      onRoundStart: (round, score) => {
        this.round = round || this.round + 1;
        this.score = [score[0], score[1]];
        this.snapshots.reset();
        this.pendingPress = {};
        this.pendingMove = { x: 0, z: 0 };
        this.pendingStance = 'top';
        this.deps.combatInput.stance = 'top';
        ui.setStance('top');
        ui.toast(`第 ${this.round} 回合`);
        audio.play('ui');
      },
      onEvents: (events) => this.handleEvents(events),
      onSnapshot: (msg) => this.applySnapshot(msg),
      onMatchOver: (winnerId, score, reason) => {
        this.score = [score[0], score[1]];
        this.matchOver = true;
        this.winnerId = winnerId;
        if (reason === 'forfeit') this.opponentLeft = true;
        this.showResult(reason);
      },
      onOpponentLeft: () => {
        this.opponentLeft = true;
        ui.toast('对手已离开房间');
        updateOnlineRematchButton(true, '对手已离开');
      },
      onError: (message, status) => {
        ui.toast(`服务器：${message}`);
        if (status === 'rematch') {
          this.transport.status = 'ended';
          updateOnlineRematchButton(false, '再来一局');
        }
      },
      onOnlineClose: () => this.onOnlineClose(),
      unlockAudio: () => audio.unlock(),
      playUi: () => audio.play('ui'),
      playFail: () => audio.play('fail', 0.7),
    });
  }

  setKit(kit: Parameters<OnlineTransport['setKit']>[0]): void {
    this.transport.setKit(kit);
  }

  isPlaying(): boolean {
    return this.transport.status === 'playing' && !this.resultShown && !this.matchOver;
  }

  isResultShown(): boolean {
    return this.resultShown;
  }

  begin(action: NetAction): void {
    this.transport.begin(action);
  }

  stop(sendLeave = true): void {
    this.transport.stop(sendLeave);
    this.matchOver = false;
    this.resultShown = false;
    this.opponentLeft = false;
    this.sim = null;
    this.snapshots.reset();
    this.models.clear();
  }

  update(dt: number, time: number): void {
    const sim = this.sim;
    if (!sim) return;
    const { ui, raw, stage, arena, fx, combatInput, content, onlineContent } = this.deps;
    stage.decayTrauma(dt);
    const now = performance.now();
    const otherId: Side = this.you === 'p1' ? 'p2' : 'p1';
    const local = sim.getCombatant(this.you);
    const opp = sim.getCombatant(otherId);
    if (!local || !opp) return;
    if (raw.pressed.has('Escape') && raw.pointerLocked) raw.exitLock();
    const active = this.transport.status === 'playing' && !this.matchOver && !this.resultShown;
    if (active) {
      if (!raw.pointerLocked) raw.consumeMouseDelta();
      const fi = combatInput.sample(raw, local.pos, opp.pos, true);
      this.pendingMove = fi.move;
      this.pendingStance = fi.stance;
      for (const k of PRESS_KEYS) {
        if (fi.press[k]) this.pendingPress[k] = true;
      }
      const press = this.pendingPress;
      if (this.transport.sendInput(this.pendingMove, this.pendingStance, press)) {
        this.pendingPress = {};
      }
      this.transport.maybePing(now);
    } else {
      raw.consumeMouseDelta();
    }
    const disp1 = this.snapshots.interpolate(sim.state, 'p1');
    const disp2 = this.snapshots.interpolate(sim.state, 'p2');
    const fallback = stage.getModels();
    const m1 = this.models.get('p1') ?? fallback.p1;
    const m2 = this.models.get('p2') ?? fallback.p2;
    if (disp1 && m1) m1.updateCombat(disp1, sim, stage.zero, dt, time);
    if (disp2 && m2) m2.updateCombat(disp2, sim, stage.zero, dt, time);
    this.projectileView.sync(sim.state.projectiles);
    arena.update(time, dt);
    fx.update(dt);
    const desired =
      this.you === 'p1'
        ? new THREE.Vector3(-5.15, 2.9, 1.25)
        : new THREE.Vector3(5.15, 2.9, 1.25);
    const look =
      this.you === 'p1' ? new THREE.Vector3(0.15, 1.12, 0) : new THREE.Vector3(-0.15, 1.12, 0);
    stage.applyCamera(dt, desired, look);
    if (active) {
      const incoming = pickIncomingThreat([opp], local, sim);
      if (incoming) {
        const canAct = !local.currentAction && !local.stun && sim.state.tick >= local.exhaustedUntilTick;
        ui.setThreatWarning({
          ...toThreatInfo(local, sim, incoming),
          blockingNow: canAct && combatInput.stance === incoming.lane,
        });
        ui.setWorldThreatMarker(
          new THREE.Vector3(opp.pos.x, 2.65 + opp.y, opp.pos.z),
          stage.camera,
          { lane: incoming.lane, ticks: incoming.ticks, category: incoming.category },
        );
      } else {
        ui.setThreatWarning(null);
      }
    } else {
      ui.setThreatWarning(null);
    }
    const refreshBanner = now - this.lastBannerAt > 350;
    if (refreshBanner) this.lastBannerAt = now;
    renderOnlineHud(ui, {
      local,
      opp,
      sim,
      you: this.you,
      opponentName: this.opponentName,
      roomCode: this.roomCode,
      yourKitName: kitName(this.yourKit, content, onlineContent),
      round: this.round,
      score: this.score,
      bestOf: this.bestOf,
      ping: this.transport.ping,
      playing: this.transport.status === 'playing',
      stance: combatInput.stance,
      showBanner: refreshBanner,
    });
  }

  private onOnlineClose(): void {
    const { ui, raw } = this.deps;
    if (this.resultShown) return;
    this.transport.status = 'idle';
    raw.exitLock();
    openOnlineConnectionLostModal(ui, {
      onClose: () => {
        if (this.deps.getMode() === 'online') {
          this.deps.onReturnToHub('连接已断开，可重新匹配。');
        }
      },
      onReturn: () => this.deps.onReturnToHub('连接已断开，可重新匹配。'),
    });
  }

  private startMatch(msg: MatchedMessage | RematchStartMessage, isRematch: boolean): void {
    const { ui, audio, onlineContent, stage } = this.deps;
    this.transport.markPlaying();
    this.deps.onEnterOnlineMode();
    stage.resetTrauma();
    this.resultShown = false;
    this.matchOver = false;
    this.opponentLeft = false;
    this.winnerId = null;
    this.roomCode = msg.roomId || this.roomCode || '----';
    this.you = msg.you;
    this.opponentName = msg.opponentName || '另一位归序者';
    this.yourKit = onlineContent.kits[msg.yourKit] ? msg.yourKit : 'longsword';
    this.opponentKit = onlineContent.kits[msg.opponentKit] ? msg.opponentKit : 'longsword';
    const kitP1 = this.you === 'p1' ? this.yourKit : this.opponentKit;
    const kitP2 = this.you === 'p2' ? this.yourKit : this.opponentKit;
    this.sim = new CombatSim({
      ruleset: RULESETS.duel,
      content: onlineContent,
      fighters: [
        { id: 'p1', team: 0, kitId: kitP1, armorId: 'gambeson', pos: { x: -1.4, z: 0.12 }, facing: Math.PI / 2 },
        { id: 'p2', team: 1, kitId: kitP2, armorId: 'gambeson', pos: { x: 1.4, z: -0.12 }, facing: -Math.PI / 2 },
      ],
    });
    this.snapshots.reset();
    this.score = [0, 0];
    this.round = 1;
    this.bestOf = 5;
    this.pendingPress = {};
    this.pendingMove = { x: 0, z: 0 };
    this.pendingStance = 'top';
    this.lastBannerAt = 0;
    this.deps.combatInput.stance = 'top';
    const p1Pal = this.you === 'p1' ? 'player' : 'opponent';
    const p2Pal = this.you === 'p2' ? 'player' : 'opponent';
    const { m1, m2 } = stage.ensureModels(kitP1, kitP2, p1Pal, p2Pal);
    m1.setVisible(true);
    m2.setVisible(true);
    this.models.clear();
    this.models.set('p1', m1);
    this.models.set('p2', m2);
    stage.resetCamera();
    stage.setFov(56);
    ui.closeModal(true);
    ui.hideArenaHub();
    ui.hideTrainingPanel();
    ui.clearCombatants();
    ui.hidePrompt();
    ui.setHudMode('online');
    ui.setStance('top');
    ui.setRound(onlineRoundHud(this.roomCode, this.round, this.score, this.bestOf));
    ui.setOnlineBanner(onlineIntroBanner(this.roomCode, this.opponentName));
    audio.play('quest', 0.9);
    ui.toast(isRematch ? '重赛开始 · 第 1 回合' : '匹配成功 · 点击画面锁定鼠标');
  }

  private applySnapshot(msg: SnapshotMessage): void {
    const sim = this.sim;
    if (!sim) return;
    this.score = [msg.score[0], msg.score[1]];
    this.round = msg.round;
    this.bestOf = msg.bestOf;
    this.snapshots.apply(sim, msg);
    if (msg.matchOver && !this.resultShown) {
      this.matchOver = true;
      this.winnerId = msg.winnerId;
      this.showResult('ko');
    }
  }

  private handleEvents(events: SimEvent[]): void {
    const sim = this.sim;
    if (!sim || events.length === 0) return;
    const { ui, audio, postfx, fx, stage } = this.deps;
    const ctx: FeedbackCtx = {
      ui,
      fx,
      audio,
      postfx,
      sim,
      center: stage.zero,
      camera: stage.camera,
      localId: this.you,
      models: this.models,
      shake: (a) => stage.addTrauma(a),
    };
    for (const ev of events) handleCombatEvent(ev, ctx);
  }

  private showResult(reason: string): void {
    const { ui, raw, audio, postfx, progress, save } = this.deps;
    if (this.deps.getMode() !== 'online' || this.resultShown) return;
    this.resultShown = true;
    this.transport.status = 'ended';
    this.matchOver = true;
    ui.setThreatWarning(null);
    const win = this.winnerId === this.you;
    if (win) progress.stats.pvpWins += 1;
    else progress.stats.pvpLosses += 1;
    save();
    raw.exitLock();
    audio.play(win ? 'quest' : 'fail', 0.95);
    postfx.flash(win ? [1.0, 0.86, 0.55] : [0.62, 0.08, 0.06], 0.22);
    const yourScore = this.you === 'p1' ? this.score[0] : this.score[1];
    const oppScore = this.you === 'p1' ? this.score[1] : this.score[0];
    const forfeit = reason === 'forfeit' || this.opponentLeft;
    openOnlineResultModal(
      ui,
      {
        win,
        forfeit,
        yourScore,
        oppScore,
        opponentName: this.opponentName,
        roomCode: this.roomCode,
        pvpWins: progress.stats.pvpWins,
        pvpLosses: progress.stats.pvpLosses,
      },
      {
        onClose: () => {
          if (this.deps.getMode() === 'online' && this.resultShown) {
            this.deps.onReturnToHub('决斗结束 · 可再次匹配或训练。');
          }
        },
        onReturn: () => this.deps.onReturnToHub('决斗结束 · 可再次匹配或训练。'),
        onRematch: () => {
          if (!this.transport.requestRematch()) {
            ui.toast('与服务器的连接已断开');
            return false;
          }
          this.pendingPress = {};
          ui.toast('已请求再战，等待对手确认…');
          return true;
        },
      },
    );
  }
}
