import type {
  CombatantState,
  CombatSnapshot,
  Lane,
  PressKind,
  SimEvent,
} from '../data/combatTypes.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type {
  MatchedMessage,
  OnlineKitId,
  RematchStartMessage,
  ServerMessage,
  Side,
  SnapshotMessage,
} from '../online/protocol.ts';
import type { ArenaModeKind } from './arenaTypes.ts';
import { OnlineClient } from './online.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Holds the latest authoritative snapshot pair and interpolates 30Hz poses to render rate. */
export class OnlineSnapshotBuffer {
  private snap: CombatSnapshot | null = null;
  private prevSnap: CombatSnapshot | null = null;
  private snapAt = 0;
  private readonly snapInterval = 33;

  reset(): void {
    this.snap = null;
    this.prevSnap = null;
    this.snapAt = 0;
  }

  apply(sim: CombatSim, msg: SnapshotMessage): void {
    const prev = sim.state;
    sim.state = msg.snap;
    this.prevSnap = prev;
    this.snap = sim.state;
    this.snapAt = performance.now();
  }

  interpolate(state: CombatSnapshot, id: string): CombatantState | null {
    const curr = state.combatants.find((c) => c.id === id);
    if (!curr) return null;
    const prev = this.prevSnap?.combatants.find((c) => c.id === id);
    const alpha = this.snap
      ? clamp((performance.now() - this.snapAt) / Math.max(16, this.snapInterval), 0, 1)
      : 1;
    if (!prev || alpha >= 0.999) return curr;
    return {
      ...curr,
      pos: {
        x: prev.pos.x + (curr.pos.x - prev.pos.x) * alpha,
        z: prev.pos.z + (curr.pos.z - prev.pos.z) * alpha,
      },
      y: prev.y + (curr.y - prev.y) * alpha,
      facing: prev.facing + angleDelta(prev.facing, curr.facing) * alpha,
    };
  }
}

export type OnlineStatus =
  | 'idle'
  | 'connecting'
  | 'queued'
  | 'waiting'
  | 'playing'
  | 'rematch'
  | 'ended';

export type NetAction =
  | { type: 'quick' }
  | { type: 'create' }
  | { type: 'join'; code: string };

export interface OnlineTransportHandlers {
  getMode: () => ArenaModeKind;
  setHubStatus: (text: string) => void;
  onRoom: (code: string) => void;
  onMatched: (msg: MatchedMessage | RematchStartMessage, isRematch: boolean) => void;
  onRoundStart: (round: number, score: [number, number]) => void;
  onEvents: (events: SimEvent[]) => void;
  onSnapshot: (msg: SnapshotMessage) => void;
  onMatchOver: (winnerId: Side, score: [number, number], reason: string) => void;
  onOpponentLeft: () => void;
  onError: (message: string, status: OnlineStatus) => void;
  onOnlineClose: () => void;
  unlockAudio: () => void;
  playUi: () => void;
  playFail: () => void;
}

export class OnlineTransport {
  status: OnlineStatus = 'idle';
  ping = 0;
  private readonly client = new OnlineClient();
  private readonly myAlias = `归序者·${Math.floor(10 + Math.random() * 90)}`;
  private pendingAction: NetAction | null = null;
  private selectedKit: OnlineKitId = 'longsword';
  private seq = 0;
  private lastInputAt = 0;
  private lastPingAt = 0;

  constructor(private readonly handlers: OnlineTransportHandlers) {
    this.client.onOpen = () => {
      this.client.send({ t: 'hello', name: this.myAlias, kit: this.selectedKit });
      this.flushIntent();
    };
    this.client.onMessage = (msg) => this.onMessage(msg);
    this.client.onClose = () => this.onClose();
  }

  setKit(kit: OnlineKitId): void {
    this.selectedKit = kit;
  }

  isOpen(): boolean {
    return this.client.isOpen();
  }

  begin(action: NetAction): void {
    if (this.handlers.getMode() !== 'hub') return;
    if (this.status === 'queued' || this.status === 'waiting') {
      this.handlers.setHubStatus('已在队列或房间中。请等待对手，或点击「离开鉴律场」取消。');
      return;
    }
    if (this.status === 'playing') return;
    this.handlers.unlockAudio();
    this.handlers.playUi();
    this.pendingAction = action;
    this.status = 'connecting';
    if (action.type === 'join') this.handlers.setHubStatus(`正在连接并加入房间 ${action.code}…`);
    else if (action.type === 'create') this.handlers.setHubStatus('正在连接并创建房间…');
    else this.handlers.setHubStatus('正在连接匹配服务器…');
    if (this.client.isOpen()) this.flushIntent();
    else this.client.connect();
  }

  stop(sendLeave = true): void {
    if (sendLeave && this.client.isOpen()) this.client.send({ t: 'leave' });
    this.client.close();
    this.pendingAction = null;
    this.status = 'idle';
  }

  markPlaying(): void {
    this.status = 'playing';
    this.pendingAction = null;
    this.seq = 0;
    this.lastInputAt = 0;
    this.ping = 0;
    this.lastPingAt = 0;
  }

  sendInput(
    move: { x: number; z: number },
    stance: Lane,
    press: Partial<Record<PressKind, boolean>>,
  ): boolean {
    const now = performance.now();
    if (now - this.lastInputAt < 33) return false;
    this.lastInputAt = now;
    this.client.send({ t: 'input', seq: ++this.seq, input: { move, stance, press } });
    return true;
  }

  maybePing(now = performance.now()): void {
    if (now - this.lastPingAt <= 1500) return;
    this.lastPingAt = now;
    this.client.send({ t: 'ping', ts: Date.now() });
  }

  requestRematch(): boolean {
    if (!this.client.isOpen()) return false;
    this.status = 'rematch';
    this.client.send({ t: 'rematch' });
    return true;
  }

  private flushIntent(): void {
    const act = this.pendingAction;
    if (!act) return;
    this.pendingAction = null;
    if (act.type === 'quick') {
      this.status = 'queued';
      this.handlers.setHubStatus('正在排队寻找对手…');
      this.client.send({ t: 'quick' });
    } else if (act.type === 'create') {
      this.status = 'waiting';
      this.handlers.setHubStatus('正在创建房间…');
      this.client.send({ t: 'create' });
    } else {
      this.status = 'waiting';
      this.handlers.setHubStatus(`正在加入房间 ${act.code}…`);
      this.client.send({ t: 'join', code: act.code });
    }
  }

  private onClose(): void {
    const mode = this.handlers.getMode();
    if (mode === 'online') {
      this.handlers.onOnlineClose();
      return;
    }
    if (mode === 'hub') {
      const hadIntent =
        this.status === 'connecting' || this.status === 'queued' || this.status === 'waiting';
      this.status = 'idle';
      this.pendingAction = null;
      this.handlers.setHubStatus(
        hadIntent
          ? `无法连接匹配服务器（${this.client.url()}）。请确认已运行 npm start，或先使用训练场离线练习。`
          : '连接已断开。',
      );
      this.handlers.playFail();
    }
  }

  private onMessage(msg: ServerMessage): void {
    const mode = this.handlers.getMode();
    switch (msg.t) {
      case 'queued':
        if (mode === 'hub') {
          this.status = 'queued';
          this.handlers.setHubStatus('正在排队寻找对手…');
        }
        break;
      case 'room':
        if (mode === 'hub') {
          this.status = 'waiting';
          this.handlers.onRoom(msg.code);
          this.handlers.setHubStatus(`房间已创建：${msg.code} · 等待对手输入房间码加入…`);
          this.handlers.playUi();
        }
        break;
      case 'matched':
        this.handlers.onMatched(msg, false);
        break;
      case 'rematchStart':
        this.handlers.onMatched(msg, true);
        break;
      case 'roundStart':
        if (mode === 'online') {
          this.handlers.onRoundStart(msg.round, [msg.score[0], msg.score[1]]);
        }
        break;
      case 'events':
        if (mode === 'online') this.handlers.onEvents(msg.events);
        break;
      case 'snapshot':
        if (mode === 'online') this.handlers.onSnapshot(msg);
        break;
      case 'matchOver':
        if (mode === 'online') {
          this.handlers.onMatchOver(
            msg.winnerId,
            [msg.score[0], msg.score[1]],
            msg.reason || 'ko',
          );
        }
        break;
      case 'opponentLeft':
        if (mode === 'online') this.handlers.onOpponentLeft();
        break;
      case 'error': {
        const message = msg.message || '未知错误';
        if (mode === 'hub') {
          this.status = 'idle';
          this.pendingAction = null;
          this.handlers.setHubStatus(`匹配失败：${message}`);
          this.handlers.playFail();
        } else {
          this.handlers.onError(message, this.status);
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
}
