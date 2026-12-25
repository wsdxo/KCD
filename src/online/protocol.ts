import type {
  CombatantState,
  CombatSnapshot,
  Lane,
  Outcome,
  PressKind,
  SimEvent,
} from '../data/combatTypes.ts';

export type Side = 'p1' | 'p2';

export const ONLINE_KIT_IDS = ['longsword', 'maceshield', 'spear', 'axe'] as const;
export type OnlineKitId = (typeof ONLINE_KIT_IDS)[number];

export function isOnlineKitId(value: unknown): value is OnlineKitId {
  return typeof value === 'string' && (ONLINE_KIT_IDS as readonly string[]).includes(value);
}

export interface ClientInput {
  move: { x: number; z: number };
  stance: Lane;
  press?: Partial<Record<PressKind, boolean>>;
}

export interface HelloMessage { t: 'hello'; name: string; kit?: OnlineKitId }
export interface QuickMessage { t: 'quick' }
export interface CreateMessage { t: 'create' }
export interface JoinMessage { t: 'join'; code: string }
export interface InputMessage {
  t: 'input';
  seq: number;
  input: ClientInput;
}
export interface RematchMessage { t: 'rematch' }
export interface LeaveMessage { t: 'leave' }
export interface PingMessage { t: 'ping'; ts: number }

export type ClientMessage =
  | HelloMessage
  | QuickMessage
  | CreateMessage
  | JoinMessage
  | InputMessage
  | RematchMessage
  | LeaveMessage
  | PingMessage;

export interface QueuedMessage { t: 'queued' }
export interface RoomMessage {
  t: 'room';
  code: string;
  you: Side;
}
export interface MatchedMessage {
  t: 'matched';
  roomId: string;
  you: Side;
  opponentName: string;
  yourKit: string;
  opponentKit: string;
}
export interface RematchStartMessage {
  t: 'rematchStart';
  roomId: string;
  you: Side;
  opponentName: string;
  yourKit: string;
  opponentKit: string;
}
export interface RoundStartMessage {
  t: 'roundStart';
  round: number;
  score: [number, number];
}
export interface EventsMessage {
  t: 'events';
  tick: number;
  events: SimEvent[];
}
export interface SnapshotMessage {
  t: 'snapshot';
  snap: CombatSnapshot;
  score: [number, number];
  round: number;
  bestOf: number;
  matchOver: boolean;
  winnerId: Side | null;
  serverTime: number;
}
export interface MatchOverMessage {
  t: 'matchOver';
  winnerId: Side;
  score: [number, number];
  reason: string;
}
export interface OpponentLeftMessage { t: 'opponentLeft' }
export interface ErrorMessage { t: 'error'; message: string }
export interface PongMessage { t: 'pong'; ts: number }

export type ServerMessage =
  | QueuedMessage
  | RoomMessage
  | MatchedMessage
  | RematchStartMessage
  | RoundStartMessage
  | EventsMessage
  | SnapshotMessage
  | MatchOverMessage
  | OpponentLeftMessage
  | ErrorMessage
  | PongMessage;

const PRESS_KEYS: readonly PressKind[] = ['light', 'heavy', 'guardBreak', 'feint', 'dodge'];
const OUTCOMES: readonly Outcome[] = [
  'hit', 'guardBrokenHit', 'blocked', 'parried', 'guardBroken', 'stagger', 'evaded', 'gbClash',
];
const OUTCOME_SET = new Set<Outcome>(OUTCOMES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSide(value: unknown): value is Side {
  return value === 'p1' || value === 'p2';
}

function isLane(value: unknown): value is Lane {
  return value === 'left' || value === 'top' || value === 'right';
}

function isScore(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1]);
}

function parseMove(value: unknown): { x: number; z: number } | null {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.z)) return null;
  let x = Math.max(-1, Math.min(1, value.x));
  let z = Math.max(-1, Math.min(1, value.z));
  const length = Math.hypot(x, z);
  if (length > 1) {
    x /= length;
    z /= length;
  }
  return { x, z };
}

function parsePress(value: unknown): Partial<Record<PressKind, boolean>> | undefined | null {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  const press: Partial<Record<PressKind, boolean>> = {};
  for (const key of PRESS_KEYS) {
    if (value[key] === true) press[key] = true;
  }
  return press;
}

function parseClientInput(value: unknown): ClientInput | null {
  if (!isRecord(value)) return null;
  const move = parseMove(value.move);
  if (!move || !isLane(value.stance)) return null;
  const press = parsePress(value.press);
  if (press === null) return null;
  return press ? { move, stance: value.stance, press } : { move, stance: value.stance };
}

function isCombatantState(value: unknown): value is CombatantState {
  if (!isRecord(value)) return false;
  const pos = value.pos;
  return (
    typeof value.id === 'string' &&
    isFiniteNumber(value.team) &&
    typeof value.kitId === 'string' &&
    typeof value.armorId === 'string' &&
    isRecord(pos) &&
    isFiniteNumber(pos.x) &&
    isFiniteNumber(pos.z) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.vy) &&
    isFiniteNumber(value.airVx) &&
    isFiniteNumber(value.airVz) &&
    typeof value.airborne === 'boolean' &&
    isFiniteNumber(value.launchImmunityUntilTick) &&
    isFiniteNumber(value.facing) &&
    isLane(value.stance) &&
    isFiniteNumber(value.hp) &&
    isFiniteNumber(value.maxHp) &&
    isFiniteNumber(value.stamina) &&
    isFiniteNumber(value.maxStamina) &&
    typeof value.alive === 'boolean' &&
    (value.currentAction === null || isRecord(value.currentAction)) &&
    (value.stun === null || isRecord(value.stun)) &&
    isFiniteNumber(value.exhaustedUntilTick) &&
    isFiniteNumber(value.lastStaminaSpendTick) &&
    isFiniteNumber(value.riposteUntilTick) &&
    Array.isArray(value.effects) &&
    Array.isArray(value.buffer) &&
    isRecord(value.stats)
  );
}

function isDestructibleState(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const pos = value.pos;
  return (
    typeof value.id === 'string' &&
    typeof value.kind === 'string' &&
    isRecord(pos) &&
    isFiniteNumber(pos.x) &&
    isFiniteNumber(pos.z) &&
    isFiniteNumber(value.radius) &&
    isFiniteNumber(value.hp) &&
    isFiniteNumber(value.maxHp) &&
    isFiniteNumber(value.mass) &&
    typeof value.material === 'string' &&
    Array.isArray(value.fixedLoot) &&
    typeof value.canChain === 'boolean' &&
    isFiniteNumber(value.visualSeed) &&
    typeof value.alive === 'boolean'
  );
}

function isProjectileSnapshot(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const pos = value.pos;
  const prev = value.prevPos;
  return (
    isFiniteNumber(value.id) &&
    typeof value.ownerId === 'string' &&
    (value.kind === 'bolt' || value.kind === 'thrown') &&
    typeof value.actionId === 'string' &&
    typeof value.abilityId === 'string' &&
    isRecord(pos) &&
    isFiniteNumber(pos.x) &&
    isFiniteNumber(pos.z) &&
    isRecord(prev) &&
    isFiniteNumber(prev.x) &&
    isFiniteNumber(prev.z) &&
    isFiniteNumber(value.vx) &&
    isFiniteNumber(value.vz) &&
    isFiniteNumber(value.radius) &&
    (value.lane === 'left' || value.lane === 'top' || value.lane === 'right')
  );
}

function isCombatSnapshot(value: unknown): value is CombatSnapshot {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.tick) &&
    Array.isArray(value.combatants) &&
    value.combatants.every(isCombatantState) &&
    Array.isArray(value.props) &&
    value.props.every(isDestructibleState) &&
    Array.isArray(value.projectiles) &&
    value.projectiles.every(isProjectileSnapshot) &&
    typeof value.roundOver === 'boolean' &&
    (value.winnerTeam === null || isFiniteNumber(value.winnerTeam)) &&
    typeof value.draw === 'boolean'
  );
}

function isSimEvent(value: unknown): value is SimEvent {
  if (!isRecord(value) || typeof value.type !== 'string' || !isFiniteNumber(value.tick)) return false;
  switch (value.type) {
    case 'action.started':
      return (
        typeof value.actor === 'string' &&
        typeof value.abilityId === 'string' &&
        isLane(value.lane) &&
        typeof value.chained === 'boolean'
      );
    case 'feint':
      return typeof value.actor === 'string' && typeof value.abilityId === 'string';
    case 'parry.whiff':
      return typeof value.actor === 'string';
    case 'action.resolved':
      return (
        typeof value.attacker === 'string' &&
        typeof value.defender === 'string' &&
        typeof value.abilityId === 'string' &&
        typeof value.outcome === 'string' &&
        OUTCOME_SET.has(value.outcome as Outcome) &&
        isFiniteNumber(value.damage) &&
        isFiniteNumber(value.rawDamage) &&
        isFiniteNumber(value.hpAfter) &&
        isFiniteNumber(value.staminaAfter) &&
        typeof value.bleedApplied === 'boolean' &&
        (value.region === undefined || typeof value.region === 'string') &&
        (value.damageType === undefined || typeof value.damageType === 'string')
      );
    case 'bleed.tick':
      return (
        typeof value.actor === 'string' &&
        isFiniteNumber(value.damage) &&
        isFiniteNumber(value.stacks) &&
        isFiniteNumber(value.hpAfter)
      );
    case 'death':
      return typeof value.actor === 'string';
    case 'round.over':
      return (
        (value.winnerTeam === null || isFiniteNumber(value.winnerTeam)) &&
        typeof value.draw === 'boolean'
      );
    case 'body.launched':
      return (
        typeof value.actor === 'string' &&
        typeof value.source === 'string' &&
        isFiniteNumber(value.vx) &&
        isFiniteNumber(value.vy) &&
        isFiniteNumber(value.vz)
      );
    case 'body.landed':
      return (
        typeof value.actor === 'string' &&
        isFiniteNumber(value.impactSpeed) &&
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.z)
      );
    case 'prop.damaged':
      return (
        typeof value.propId === 'string' &&
        typeof value.source === 'string' &&
        isFiniteNumber(value.damage) &&
        isFiniteNumber(value.impulse) &&
        isFiniteNumber(value.hpAfter) &&
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.z)
      );
    case 'prop.destroyed':
      return (
        typeof value.propId === 'string' &&
        typeof value.source === 'string' &&
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.z) &&
        typeof value.kind === 'string' &&
        isFiniteNumber(value.visualSeed) &&
        Array.isArray(value.loot) &&
        value.loot.every(
          (entry) =>
            isRecord(entry) &&
            typeof entry.itemId === 'string' &&
            isFiniteNumber(entry.count),
        )
      );
    default:
      return false;
  }
}

function parseMatchedFields(
  value: Record<string, unknown>,
): {
  roomId: string;
  you: Side;
  opponentName: string;
  yourKit: string;
  opponentKit: string;
} | null {
  if (
    typeof value.roomId !== 'string' ||
    !isSide(value.you) ||
    typeof value.opponentName !== 'string' ||
    typeof value.yourKit !== 'string' ||
    typeof value.opponentKit !== 'string'
  ) {
    return null;
  }
  return {
    roomId: value.roomId,
    you: value.you,
    opponentName: value.opponentName,
    yourKit: value.yourKit,
    opponentKit: value.opponentKit,
  };
}

/** Runtime-validates and normalizes a client frame. Invalid frames return null. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.t !== 'string') return null;
  switch (value.t) {
    case 'hello': {
      const name = typeof value.name === 'string' ? value.name.trim().slice(0, 24) : '';
      if (value.kit === undefined) return { t: 'hello', name };
      if (!isOnlineKitId(value.kit)) return null;
      return { t: 'hello', name, kit: value.kit };
    }
    case 'quick':
    case 'create':
    case 'rematch':
    case 'leave':
      return { t: value.t };
    case 'join': {
      const code = typeof value.code === 'string' ? value.code.trim().toUpperCase().slice(0, 32) : '';
      return { t: 'join', code };
    }
    case 'input': {
      if (!isFiniteNumber(value.seq)) return null;
      const input = parseClientInput(value.input);
      if (!input) return null;
      return { t: 'input', seq: Math.floor(value.seq), input };
    }
    case 'ping': {
      if (!isFiniteNumber(value.ts)) return null;
      return { t: 'ping', ts: value.ts };
    }
    default:
      return null;
  }
}

/** Runtime-validates a server frame. Invalid frames return null and are ignored by the client. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.t !== 'string') return null;
  switch (value.t) {
    case 'queued':
      return { t: 'queued' };
    case 'opponentLeft':
      return { t: 'opponentLeft' };
    case 'room': {
      if (typeof value.code !== 'string' || !isSide(value.you)) return null;
      return { t: 'room', code: value.code, you: value.you };
    }
    case 'matched':
    case 'rematchStart': {
      const fields = parseMatchedFields(value);
      return fields ? { t: value.t, ...fields } : null;
    }
    case 'roundStart': {
      if (!isFiniteNumber(value.round) || !isScore(value.score)) return null;
      return { t: 'roundStart', round: Math.floor(value.round), score: [value.score[0], value.score[1]] };
    }
    case 'events': {
      if (!isFiniteNumber(value.tick) || !Array.isArray(value.events) || !value.events.every(isSimEvent)) {
        return null;
      }
      return { t: 'events', tick: Math.floor(value.tick), events: value.events };
    }
    case 'snapshot': {
      if (
        !isCombatSnapshot(value.snap) ||
        !isScore(value.score) ||
        !isFiniteNumber(value.round) ||
        !isFiniteNumber(value.bestOf) ||
        typeof value.matchOver !== 'boolean' ||
        (value.winnerId !== null && !isSide(value.winnerId)) ||
        !isFiniteNumber(value.serverTime)
      ) {
        return null;
      }
      return {
        t: 'snapshot',
        snap: value.snap,
        score: [value.score[0], value.score[1]],
        round: Math.floor(value.round),
        bestOf: Math.floor(value.bestOf),
        matchOver: value.matchOver,
        winnerId: value.winnerId,
        serverTime: value.serverTime,
      };
    }
    case 'matchOver': {
      if (!isSide(value.winnerId) || !isScore(value.score) || typeof value.reason !== 'string') {
        return null;
      }
      return {
        t: 'matchOver',
        winnerId: value.winnerId,
        score: [value.score[0], value.score[1]],
        reason: value.reason,
      };
    }
    case 'error': {
      if (typeof value.message !== 'string') return null;
      return { t: 'error', message: value.message };
    }
    case 'pong': {
      if (!isFiniteNumber(value.ts)) return null;
      return { t: 'pong', ts: value.ts };
    }
    default:
      return null;
  }
}
