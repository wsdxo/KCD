import * as THREE from 'three';
import type {
  CombatantState,
  CombatSnapshot,
  Lane,
  PressKind,
  SimEvent,
} from '../data/combatTypes.ts';
import { RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import type { Sfx } from './audio.ts';
import type { CombatInput } from './controls.ts';
import type { CombatFX } from './effects.ts';
import type { RawInput } from './input.ts';
import type { KnightModel } from './knight.ts';
import { OnlineClient, type OnlineCloseInfo } from './online.ts';
import type {
  MatchedMessage,
  RematchStartMessage,
  ServerMessage,
  Side,
  SnapshotMessage,
} from '../online/protocol.ts';
import type { PostFX } from './postfx.ts';
import type { RuntimeContent } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { ArenaSceneHandle } from './scenes.ts';
import type { UI } from './ui.ts';
import { kitName } from './arenaContent.ts';
import type { ArenaModeKind } from './arenaTypes.ts';
import type { ArenaStage } from './arenaStage.ts';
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

const PRESS_KEYS: readonly PressKind[] = ['light', 'heavy', 'guardBreak', 'feint', 'dodge'];

export type NetAction =
  | { type: 'quick' }
  | { type: 'create' }
  | { type: 'join'; code: string };

type OnlineStatus =
  | 'idle'
  | 'connecting'
  | 'queued'
  | 'waiting'
  | 'playing'
  | 'rematch'
  | 'ended';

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

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class ArenaOnlineMode {
  private readonly client = new OnlineClient();
  private readonly myAlias = `归序者·${Math.floor(10 + Math.random() * 90)}`;
  private pendingAction: NetAction | null = null;
  private status: OnlineStatus = 'idle';
  private roomCode = '';
  private you: Side = 'p1';
  private opponentName = '另一位归序者';
  private yourKit = 'longsword';
  private opponentKit = 'longsword';
  private sim: CombatSim | null = null;
  private snap: CombatSnapshot | null = null;
  private prevSnap: CombatSnapshot | null = null;
  private snapAt = 0;
  private readonly snapInterval = 33;
  private score: [number, number] = [0, 0];
  private round = 1;
  private bestOf = 5;
  private matchOver = false;
  private winnerId: string | null = null;
  private resultShown = false;
  private opponentLeft = false;
  private seq = 0;
  private lastInputAt = 0;
  private pendingPress: Partial<Record<PressKind, boolean>> = {};
  private pendingMove = { x: 0, z: 0 };
  private pendingStance: Lane = 'top';
  private ping = 0;
  private lastPingAt = 0;
  private lastBannerAt = 0;
  private readonly models = new Map<string, KnightModel>();

  constructor(private readonly deps: ArenaOnlineDeps) {
    this.client.onOpen = () => {
      this.client.send({ t: 'hello', name: this.myAlias });
      this.flushNetIntent();
    };
    this.client.onMessage = (msg) => this.onMessage(msg);
    this.client.onClose = (info) => this.onClose(info);
  }

  isPlaying(): boolean {
    return this.status === 'playing' && !this.resultShown && !this.matchOver;
  }

  isResultShown(): boolean {
    return this.resultShown;
  }

  begin(action: NetAction): void {
    const { audio } = this.deps;
    if (this.deps.getMode() !== 'hub') return;
    if (this.status === 'queued' || this.status === 'waiting') {
      this.setHubStatus('已在队列或房间中。请等待对手，或点击「离开鉴律场」取消。');
      return;
    }
    if (this.status === 'playing') return;
    audio.unlock();
    audio.play('ui');
    this.pendingAction = action;
    this.status = 'connecting';
    if (action.type === 'join') this.setHubStatus(`正在连接并加入房间 ${action.code}…`);
    else if (action.type === 'create') this.setHubStatus('正在连接并创建房间…');
    else this.setHubStatus('正在连接匹配服务器…');
    if (this.client.isOpen()) this.flushNetIntent();
    else this.client.connect();
  }

  stop(sendLeave = true): void {
    if (sendLeave && this.client.isOpen()) this.client.send({ t: 'leave' });
    this.client.close();
    this.pendingAction = null;
    this.status = 'idle';
    this.matchOver = false;
    this.resultShown = false;
    this.opponentLeft = false;
    this.sim = null;
    this.snap = null;
    this.prevSnap = null;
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
    const active = this.status === 'playing' && !this.matchOver && !this.resultShown;
    if (active) {
      if (!raw.pointerLocked) raw.consumeMouseDelta();
      const fi = combatInput.sample(raw, local.pos, opp.pos, true);
      this.pendingMove = fi.move;
      this.pendingStance = fi.stance;
      for (const k of PRESS_KEYS) {
        if (fi.press[k]) this.pendingPress[k] = true;
      }
      if (now - this.lastInputAt >= 33) {
        this.lastInputAt = now;
        const press = this.pendingPress;
        this.pendingPress = {};
        this.client.send({
          t: 'input',
          seq: ++this.seq,
          input: { move: this.pendingMove, stance: this.pendingStance, press },
        });
      }
      if (now - this.lastPingAt > 1500) {
        this.lastPingAt = now;
        this.client.send({ t: 'ping', ts: Date.now() });
      }
    } else {
      raw.consumeMouseDelta();
    }
    const alpha = this.snap
      ? clamp((now - this.snapAt) / Math.max(16, this.snapInterval), 0, 1)
      : 1;
    const disp1 = this.interpCombatant(sim.state, 'p1', alpha);
    const disp2 = this.interpCombatant(sim.state, 'p2', alpha);
    const fallback = stage.getModels();
    const m1 = this.models.get('p1') ?? fallback.p1;
    const m2 = this.models.get('p2') ?? fallback.p2;
    if (disp1 && m1) m1.updateCombat(disp1, sim, stage.zero, dt, time);
    if (disp2 && m2) m2.updateCombat(disp2, sim, stage.zero, dt, time);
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
          new THREE.Vector3(opp.pos.x, 2.65, opp.pos.z),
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
      ping: this.ping,
      playing: this.status === 'playing',
      stance: combatInput.stance,
      showBanner: refreshBanner,
    });
  }

  private setHubStatus(text: string): void {
    this.deps.ui.setHubStatus(text);
  }

  private flushNetIntent(): void {
    const act = this.pendingAction;
    if (!act) return;
    this.pendingAction = null;
    if (act.type === 'quick') {
      this.status = 'queued';
      this.setHubStatus('正在排队寻找对手…');
      this.client.send({ t: 'quick' });
    } else if (act.type === 'create') {
      this.status = 'waiting';
      this.setHubStatus('正在创建房间…');
      this.client.send({ t: 'create' });
    } else {
      this.status = 'waiting';
      this.setHubStatus(`正在加入房间 ${act.code}…`);
      this.client.send({ t: 'join', code: act.code });
    }
  }

  private onClose(_info: OnlineCloseInfo): void {
    const { ui, raw, audio } = this.deps;
    const mode = this.deps.getMode();
    if (mode === 'online') {
      if (this.resultShown) return;
      this.status = 'idle';
      raw.exitLock();
      openOnlineConnectionLostModal(ui, {
        onClose: () => {
          if (this.deps.getMode() === 'online') {
            this.deps.onReturnToHub('连接已断开，可重新匹配。');
          }
        },
        onReturn: () => this.deps.onReturnToHub('连接已断开，可重新匹配。'),
      });
      return;
    }
    if (mode === 'hub') {
      const hadIntent =
        this.status === 'connecting' || this.status === 'queued' || this.status === 'waiting';
      this.status = 'idle';
      this.pendingAction = null;
      this.setHubStatus(
        hadIntent
          ? `无法连接匹配服务器（${this.client.url()}）。请确认已运行 npm start，或先使用训练场离线练习。`
          : '连接已断开。',
      );
      audio.play('fail', 0.7);
    }
  }

  private onMessage(msg: ServerMessage): void {
    const { ui, audio } = this.deps;
    const mode = this.deps.getMode();
    switch (msg.t) {
      case 'queued':
        if (mode === 'hub') {
          this.status = 'queued';
          this.setHubStatus('正在排队寻找对手…');
        }
        break;
      case 'room':
        if (mode === 'hub') {
          this.status = 'waiting';
          this.roomCode = msg.code;
          this.setHubStatus(`房间已创建：${this.roomCode} · 等待对手输入房间码加入…`);
          audio.play('ui');
        }
        break;
      case 'matched':
        this.startMatch(msg, false);
        break;
      case 'rematchStart':
        this.startMatch(msg, true);
        break;
      case 'roundStart':
        if (mode !== 'online') break;
        this.round = msg.round || this.round + 1;
        this.score = [msg.score[0], msg.score[1]];
        this.snap = null;
        this.prevSnap = null;
        this.pendingPress = {};
        this.pendingMove = { x: 0, z: 0 };
        this.pendingStance = 'top';
        this.deps.combatInput.stance = 'top';
        ui.setStance('top');
        ui.toast(`第 ${this.round} 回合`);
        audio.play('ui');
        break;
      case 'events':
        if (mode !== 'online') break;
        this.handleEvents(msg.events);
        break;
      case 'snapshot':
        if (mode !== 'online') break;
        this.applySnapshot(msg);
        break;
      case 'matchOver':
        if (mode !== 'online') break;
        this.score = [msg.score[0], msg.score[1]];
        {
          const reason = msg.reason || 'ko';
          this.matchOver = true;
          this.winnerId = msg.winnerId;
          if (reason === 'forfeit') this.opponentLeft = true;
          this.showResult(reason);
        }
        break;
      case 'opponentLeft':
        if (mode !== 'online') break;
        this.opponentLeft = true;
        ui.toast('对手已离开房间');
        updateOnlineRematchButton(true, '对手已离开');
        break;
      case 'error': {
        const message = msg.message || '未知错误';
        if (mode === 'hub') {
          this.status = 'idle';
          this.pendingAction = null;
          this.setHubStatus(`匹配失败：${message}`);
          audio.play('fail', 0.7);
        } else {
          ui.toast(`服务器：${message}`);
          if (this.status === 'rematch') {
            this.status = 'ended';
            updateOnlineRematchButton(false, '再来一局');
          }
        }
        break;
      }
      case 'pong':
        this.ping = Math.max(0, Date.now() - msg.ts);
        break;
      default:
        break;
    }
  }

  private startMatch(msg: MatchedMessage | RematchStartMessage, isRematch: boolean): void {
    const { ui, audio, onlineContent, stage } = this.deps;
    this.status = 'playing';
    this.pendingAction = null;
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
    this.snap = null;
    this.prevSnap = null;
    this.snapAt = 0;
    this.score = [0, 0];
    this.round = 1;
    this.bestOf = 5;
    this.seq = 0;
    this.lastInputAt = 0;
    this.pendingPress = {};
    this.pendingMove = { x: 0, z: 0 };
    this.pendingStance = 'top';
    this.ping = 0;
    this.lastPingAt = 0;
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
    const prev = sim.state;
    sim.state = msg.snap;
    this.prevSnap = prev;
    this.snap = sim.state;
    this.snapAt = performance.now();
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

  private interpCombatant(state: CombatSnapshot, id: string, alpha: number): CombatantState | null {
    const curr = state.combatants.find((c) => c.id === id);
    if (!curr) return null;
    const prev = this.prevSnap?.combatants.find((c) => c.id === id);
    if (!prev || alpha >= 0.999) return curr;
    const a = clamp(alpha, 0, 1);
    return {
      ...curr,
      pos: {
        x: prev.pos.x + (curr.pos.x - prev.pos.x) * a,
        z: prev.pos.z + (curr.pos.z - prev.pos.z) * a,
      },
      facing: prev.facing + angleDelta(prev.facing, curr.facing) * a,
    };
  }

  private showResult(reason: string): void {
    const { ui, raw, audio, postfx, progress, save } = this.deps;
    if (this.deps.getMode() !== 'online' || this.resultShown) return;
    this.resultShown = true;
    this.status = 'ended';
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
          if (!this.client.isOpen()) {
            ui.toast('与服务器的连接已断开');
            return false;
          }
          this.status = 'rematch';
          this.pendingPress = {};
          this.client.send({ t: 'rematch' });
          ui.toast('已请求再战，等待对手确认…');
          return true;
        },
      },
    );
  }
}
