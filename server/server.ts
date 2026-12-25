import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { CombatSim } from '../src/sim/combatSim.ts';
import { DUEL_RULESET } from '../src/data/rulesets.ts';
import { ARMOR_PROFILES } from '../src/data/armor.ts';
import { AXE_KIT, LONGSWORD_KIT, MACE_SHIELD_KIT, SPEAR_KIT } from '../src/data/index.ts';
import type { InputCommand, Lane, PressKind, SimEvent, WeaponKitDef } from '../src/data/combatTypes.ts';
import {
  parseClientMessage,
  type InputMessage,
  type MatchedMessage,
  type OnlineKitId,
  type RematchStartMessage,
  type ServerMessage,
  type Side,
} from '../src/online/protocol.ts';

const ONLINE_KITS: Record<OnlineKitId, WeaponKitDef> = {
  longsword: LONGSWORD_KIT,
  maceshield: MACE_SHIELD_KIT,
  spear: SPEAR_KIT,
  axe: AXE_KIT,
};

const STANDARD_CONTENT = {
  kits: ONLINE_KITS,
  armors: ARMOR_PROFILES,
};

const PRESS_KEYS: readonly PressKind[] = ['light', 'heavy', 'guardBreak', 'feint', 'dodge'];
const TICK_MS = 1000 / 60;
const BEST_OF = 5;
const WIN_ROUNDS = Math.ceil(BEST_OF / 2);
const ROUND_OVER_TICKS = 100;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface Client {
  id: number;
  ws: WebSocket;
  name: string;
  kit: OnlineKitId;
  room: Room | null;
  you: Side | null;
  alive: boolean;
}

interface PlayerSlot {
  client: Client;
  you: Side;
  lastMove: { x: number; z: number };
  stance: Lane;
  pendingPress: Partial<Record<PressKind, boolean>>;
}

interface Room {
  code: string;
  privateRoom: boolean;
  players: PlayerSlot[];
  sim: CombatSim | null;
  score: [number, number];
  round: number;
  bestOf: number;
  phase: 'waiting' | 'playing' | 'roundOver' | 'matchOver';
  roundOverTicks: number;
  snapAcc: number;
  pendingEvents: SimEvent[];
  matchWinner: Side | null;
  rematchVotes: Set<Side>;
  finishedReason: string | null;
  loop: NodeJS.Timeout | null;
  lastLoopTime: number;
}

function makeSim(kits: [OnlineKitId, OnlineKitId]): CombatSim {
  return new CombatSim({
    ruleset: DUEL_RULESET,
    content: STANDARD_CONTENT,
    fighters: [
      {
        id: 'p1',
        team: 0,
        kitId: kits[0],
        armorId: 'gambeson',
        pos: { x: -1.4, z: 0.12 },
        facing: Math.PI / 2,
      },
      {
        id: 'p2',
        team: 1,
        kitId: kits[1],
        armorId: 'gambeson',
        pos: { x: 1.4, z: -0.12 },
        facing: -Math.PI / 2,
      },
    ],
  });
}

function roomKits(room: Room): [OnlineKitId, OnlineKitId] {
  const p1 = room.players.find((p) => p.you === 'p1');
  const p2 = room.players.find((p) => p.you === 'p2');
  return [p1?.client.kit ?? 'longsword', p2?.client.kit ?? 'longsword'];
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket closing */
    }
  }
}

function resetPlayerInputs(room: Room): void {
  for (const p of room.players) {
    p.lastMove = { x: 0, z: 0 };
    p.stance = 'top';
    p.pendingPress = {};
  }
}

export function startDuelServer(port = 8787): { httpServer: http.Server; close: () => void } {
  const clients = new Map<WebSocket, Client>();
  const queue: Client[] = [];
  const rooms = new Map<string, Room>();
  let nextClientId = 1;

  function randomCode(prefix = ''): string {
    let code = prefix;
    const len = prefix ? 3 : 4;
    for (let i = 0; i < len; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return code;
  }

  function uniqueRoomCode(prefix = ''): string {
    for (let i = 0; i < 200; i++) {
      const code = randomCode(prefix);
      if (!rooms.has(code)) return code;
    }
    return `${prefix}${Date.now().toString(36).toUpperCase().slice(-4)}`;
  }

  function stopRoomLoop(room: Room): void {
    if (room.loop) clearInterval(room.loop);
    room.loop = null;
  }

  function startRoomLoop(room: Room): void {
    if (room.loop) return;
    room.lastLoopTime = performance.now();
    room.loop = setInterval(() => roomLoop(room), 8);
  }

  function cleanupRoom(room: Room): void {
    stopRoomLoop(room);
    rooms.delete(room.code);
    for (const p of room.players) {
      if (p.client.room === room) {
        p.client.room = null;
        p.client.you = null;
      }
    }
    room.players = [];
    room.sim = null;
  }

  function removeFromQueue(client: Client): void {
    const idx = queue.indexOf(client);
    if (idx >= 0) queue.splice(idx, 1);
  }

  function broadcast(room: Room, msg: ServerMessage): void {
    for (const p of room.players) send(p.client.ws, msg);
  }

  function flushRoom(room: Room): void {
    const sim = room.sim;
    if (!sim) return;
    if (room.pendingEvents.length > 0) {
      const events = room.pendingEvents;
      room.pendingEvents = [];
      broadcast(room, { t: 'events', tick: sim.state.tick, events });
    }
    broadcast(room, {
      t: 'snapshot',
      snap: sim.state,
      score: room.score,
      round: room.round,
      bestOf: room.bestOf,
      matchOver: room.phase === 'matchOver',
      winnerId: room.matchWinner,
      serverTime: Date.now(),
    });
  }

  function matchedInfo(room: Room, slot: PlayerSlot): MatchedMessage {
    const other = room.players.find((p) => p.you !== slot.you);
    return {
      t: 'matched',
      roomId: room.code,
      you: slot.you,
      opponentName: other?.client.name ?? '另一位归序者',
      yourKit: slot.client.kit,
      opponentKit: other?.client.kit ?? 'longsword',
    };
  }

  function startMatch(room: Room): void {
    if (room.players.length !== 2) return;
    const [a, b] = room.players;
    a.you = 'p1';
    b.you = 'p2';
    a.client.you = 'p1';
    b.client.you = 'p2';
    room.sim = makeSim(roomKits(room));
    room.score = [0, 0];
    room.round = 1;
    room.bestOf = BEST_OF;
    room.phase = 'playing';
    room.roundOverTicks = 0;
    room.snapAcc = 0;
    room.pendingEvents = [];
    room.matchWinner = null;
    room.finishedReason = null;
    room.rematchVotes.clear();
    resetPlayerInputs(room);
    for (const slot of room.players) send(slot.client.ws, matchedInfo(room, slot));
    startRoomLoop(room);
    console.log(`[room ${room.code}] match started: ${a.client.name} vs ${b.client.name}`);
  }

  function resetRound(room: Room): void {
    room.round += 1;
    room.sim = makeSim(roomKits(room));
    room.phase = 'playing';
    room.roundOverTicks = 0;
    room.snapAcc = 0;
    room.pendingEvents = [];
    resetPlayerInputs(room);
    broadcast(room, { t: 'roundStart', round: room.round, score: room.score });
    console.log(`[room ${room.code}] round ${room.round} start (${room.score[0]}:${room.score[1]})`);
  }

  function finishMatch(room: Room, winner: Side, reason: string): void {
    if (room.phase === 'matchOver') return;
    room.phase = 'matchOver';
    room.matchWinner = winner;
    room.finishedReason = reason;
    room.rematchVotes.clear();
    broadcast(room, { t: 'matchOver', winnerId: winner, score: room.score, reason });
    flushRoom(room);
    stopRoomLoop(room);
    console.log(
      `[room ${room.code}] match over: winner=${winner} score=${room.score[0]}:${room.score[1]} reason=${reason}`,
    );
  }

  function startRematch(room: Room): void {
    if (room.players.length !== 2) return;
    room.sim = makeSim(roomKits(room));
    room.score = [0, 0];
    room.round = 1;
    room.phase = 'playing';
    room.roundOverTicks = 0;
    room.snapAcc = 0;
    room.pendingEvents = [];
    room.matchWinner = null;
    room.finishedReason = null;
    room.rematchVotes.clear();
    resetPlayerInputs(room);
    for (const slot of room.players) {
      const other = room.players.find((p) => p.you !== slot.you);
      const msg: RematchStartMessage = {
        t: 'rematchStart',
        roomId: room.code,
        you: slot.you,
        opponentName: other?.client.name ?? '另一位归序者',
        yourKit: 'longsword',
        opponentKit: 'longsword',
      };
      send(slot.client.ws, msg);
    }
    startRoomLoop(room);
    console.log(`[room ${room.code}] rematch started`);
  }

  function leaveCurrent(client: Client): void {
    removeFromQueue(client);
    const room = client.room;
    if (!room) {
      client.you = null;
      return;
    }
    const opponent = room.players.find((p) => p.client !== client)?.client ?? null;
    if (room.phase === 'waiting') {
      cleanupRoom(room);
      return;
    }
    if (room.phase === 'playing' || room.phase === 'roundOver') {
      if (opponent && opponent.alive) {
        send(opponent.ws, { t: 'opponentLeft' });
        const winner: Side = room.players.find((p) => p.client === opponent)?.you ?? 'p1';
        finishMatch(room, winner, 'forfeit');
      }
      cleanupRoom(room);
      return;
    }
    if (room.phase === 'matchOver') {
      if (opponent && opponent.alive) send(opponent.ws, { t: 'opponentLeft' });
      cleanupRoom(room);
    }
  }

  function roomTick(room: Room): void {
    if (room.phase === 'playing' && room.sim) {
      const [slotA, slotB] = room.players;
      if (!slotA || !slotB) return;
      const mk = (p: PlayerSlot): InputCommand => {
        const press = p.pendingPress;
        p.pendingPress = {};
        return { move: { ...p.lastMove }, stance: p.stance, press };
      };
      const events = room.sim.step({ p1: mk(slotA), p2: mk(slotB) });
      if (events.length > 0) room.pendingEvents.push(...events);
      if (room.sim.state.roundOver) {
        const w = room.sim.state.winnerTeam;
        if (w === 0) room.score[0] += 1;
        else if (w === 1) room.score[1] += 1;
        room.phase = 'roundOver';
        room.roundOverTicks = ROUND_OVER_TICKS;
        room.snapAcc = 2;
      }
      room.snapAcc += 1;
      if (room.snapAcc >= 2) {
        room.snapAcc = 0;
        flushRoom(room);
      }
      return;
    }
    if (room.phase === 'roundOver') {
      room.roundOverTicks -= 1;
      room.snapAcc += 1;
      if (room.snapAcc >= 2) {
        room.snapAcc = 0;
        flushRoom(room);
      }
      if (room.roundOverTicks <= 0) {
        if (room.score[0] >= WIN_ROUNDS) finishMatch(room, 'p1', 'ko');
        else if (room.score[1] >= WIN_ROUNDS) finishMatch(room, 'p2', 'ko');
        else resetRound(room);
      }
    }
  }

  function roomLoop(room: Room): void {
    const now = performance.now();
    let steps = 0;
    while (now - room.lastLoopTime >= TICK_MS && steps < 4) {
      room.lastLoopTime += TICK_MS;
      steps += 1;
      roomTick(room);
      if (!rooms.has(room.code)) break;
    }
    if (now - room.lastLoopTime > 250) room.lastLoopTime = now;
  }

  function handleQuick(client: Client): void {
    if (client.room) leaveCurrent(client);
    if (queue.includes(client)) {
      send(client.ws, { t: 'queued' });
      return;
    }
    while (queue.length > 0) {
      const other = queue.shift()!;
      if (!other.alive || other.room) continue;
      const code = uniqueRoomCode('Q');
      const room: Room = {
        code,
        privateRoom: false,
        players: [],
        sim: null,
        score: [0, 0],
        round: 1,
        bestOf: BEST_OF,
        phase: 'waiting',
        roundOverTicks: 0,
        snapAcc: 0,
        pendingEvents: [],
        matchWinner: null,
        rematchVotes: new Set(),
        finishedReason: null,
        loop: null,
        lastLoopTime: 0,
      };
      const slotOther: PlayerSlot = {
        client: other,
        you: 'p1',
        lastMove: { x: 0, z: 0 },
        stance: 'top',
        pendingPress: {},
      };
      const slotClient: PlayerSlot = {
        client,
        you: 'p2',
        lastMove: { x: 0, z: 0 },
        stance: 'top',
        pendingPress: {},
      };
      room.players = [slotOther, slotClient];
      rooms.set(code, room);
      other.room = room;
      client.room = room;
      startMatch(room);
      return;
    }
    queue.push(client);
    send(client.ws, { t: 'queued' });
  }

  function handleCreate(client: Client): void {
    if (client.room) leaveCurrent(client);
    removeFromQueue(client);
    const code = uniqueRoomCode('');
    const room: Room = {
      code,
      privateRoom: true,
      players: [],
      sim: null,
      score: [0, 0],
      round: 1,
      bestOf: BEST_OF,
      phase: 'waiting',
      roundOverTicks: 0,
      snapAcc: 0,
      pendingEvents: [],
      matchWinner: null,
      rematchVotes: new Set(),
      finishedReason: null,
      loop: null,
      lastLoopTime: 0,
    };
    const slot: PlayerSlot = {
      client,
      you: 'p1',
      lastMove: { x: 0, z: 0 },
      stance: 'top',
      pendingPress: {},
    };
    room.players.push(slot);
    rooms.set(code, room);
    client.room = room;
    client.you = 'p1';
    send(client.ws, { t: 'room', code, you: 'p1' });
    console.log(`[room ${code}] created by ${client.name}`);
  }

  function handleJoin(client: Client, rawCode: string): void {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      send(client.ws, { t: 'error', message: '请输入房间码' });
      return;
    }
    if (client.room) leaveCurrent(client);
    removeFromQueue(client);
    const room = rooms.get(code);
    if (!room) {
      send(client.ws, { t: 'error', message: '房间不存在或已关闭' });
      return;
    }
    if (room.phase !== 'waiting' || room.players.length >= 2) {
      send(client.ws, { t: 'error', message: '房间已满或对局已开始' });
      return;
    }
    const slot: PlayerSlot = {
      client,
      you: 'p2',
      lastMove: { x: 0, z: 0 },
      stance: 'top',
      pendingPress: {},
    };
    room.players.push(slot);
    client.room = room;
    startMatch(room);
  }

  function handleInput(client: Client, msg: InputMessage): void {
    const room = client.room;
    if (!room || room.phase !== 'playing' || !client.you) return;
    const slot = room.players.find((p) => p.client === client);
    if (!slot) return;
    const input = msg.input;
    slot.lastMove = input.move;
    slot.stance = input.stance;
    if (input.press) {
      for (const k of PRESS_KEYS) {
        if (input.press[k] === true) slot.pendingPress[k] = true;
      }
    }
  }

  function handleRematch(client: Client): void {
    const room = client.room;
    if (!room || room.phase !== 'matchOver' || !client.you) {
      send(client.ws, { t: 'error', message: '当前没有可重赛的对局' });
      return;
    }
    if (room.finishedReason === 'forfeit') {
      send(client.ws, { t: 'error', message: '对手已离开，无法重赛' });
      return;
    }
    room.rematchVotes.add(client.you);
    if (room.rematchVotes.size >= 2 && room.players.length === 2) {
      startRematch(room);
    }
  }

  function handleMessage(client: Client, raw: string): void {
    const msg = parseClientMessage(raw);
    if (!msg) return;
    switch (msg.t) {
      case 'hello':
        if (msg.name) client.name = msg.name;
        if (msg.kit) client.kit = msg.kit;
        break;
      case 'quick':
        handleQuick(client);
        break;
      case 'create':
        handleCreate(client);
        break;
      case 'join':
        handleJoin(client, msg.code);
        break;
      case 'input':
        handleInput(client, msg);
        break;
      case 'rematch':
        handleRematch(client);
        break;
      case 'leave':
        leaveCurrent(client);
        break;
      case 'ping':
        send(client.ws, { t: 'pong', ts: msg.ts });
        break;
      default:
        break;
    }
  }

  const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.map': 'application/json',
  };

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          clients: clients.size,
          queued: queue.length,
          rooms: rooms.size,
          uptime: Math.round(process.uptime()),
        }),
      );
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }
    const indexFile = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(
        'KCD WebARPG duel server is running. Use "npm start" for the combined dev server (Vite UI + WS), or run "npm run build" and restart this server to serve the built game from ./dist.',
      );
      return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const file = path.resolve(distDir, `.${pathname}`);
    if (!file.startsWith(distDir + path.sep) && file !== path.join(distDir, 'index.html')) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wss.on('connection', (ws) => {
    const client: Client = {
      id: nextClientId++,
      ws,
      name: `归序者${nextClientId - 1}`,
      kit: 'longsword',
      room: null,
      you: null,
      alive: true,
    };
    clients.set(ws, client);
    ws.on('message', (data) => handleMessage(client, String(data)));
    ws.on('close', () => {
      client.alive = false;
      leaveCurrent(client);
      clients.delete(ws);
    });
    ws.on('error', () => {
      /* close follows */
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[duel-server] listening on http://127.0.0.1:${port} (ws path /ws, health /health)`);
  });

  return {
    httpServer,
    close: () => {
      for (const room of [...rooms.values()]) cleanupRoom(room);
      for (const ws of clients.keys()) ws.terminate();
      clients.clear();
      wss.close();
      httpServer.close();
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startDuelServer(Number(process.env.PORT || 8787));
}
