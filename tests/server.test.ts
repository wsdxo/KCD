import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { startDuelServer } from '../server/server.ts';
import {
  parseClientMessage,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from '../src/online/protocol.ts';

class TestClient {
  private readonly ws: WebSocket;
  private readonly queue: ServerMessage[] = [];
  private notify: (() => void) | null = null;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const msg = parseServerMessage(String(data));
      if (!msg) return;
      this.queue.push(msg);
      const wake = this.notify;
      this.notify = null;
      wake?.();
    });
  }

  async open(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await once(this.ws, 'open');
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  sendRaw(raw: string): void {
    this.ws.send(raw);
  }

  async next(
    predicate: (msg: ServerMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerMessage> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.queue.findIndex(predicate);
      if (index >= 0) return this.queue.splice(index, 1)[0]!;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('timed out waiting for server message');
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.notify = null;
          reject(new Error('timed out waiting for server message'));
        }, remaining);
        const wake = () => {
          clearTimeout(timer);
          resolve();
        };
        this.notify = wake;
      });
    }
  }

  close(): void {
    this.ws.close();
  }
}

async function startTestServer(): Promise<{ port: number; close: () => void }> {
  const server = startDuelServer(0);
  if (!server.httpServer.listening) await once(server.httpServer, 'listening');
  const address = server.httpServer.address() as AddressInfo | null;
  assert.ok(address);
  return { port: address.port, close: server.close };
}

test('protocol: client and server parsers reject malformed frames', () => {
  assert.equal(parseClientMessage('not-json'), null);
  assert.equal(parseClientMessage(JSON.stringify({ t: 'unknown' })), null);
  assert.equal(
    parseClientMessage(
      JSON.stringify({ t: 'input', seq: 1, input: { move: { x: 'bad', z: 0 }, stance: 'top' } }),
    ),
    null,
  );
  assert.equal(
    parseClientMessage(
      JSON.stringify({ t: 'input', seq: 1, input: { move: { x: 0, z: 0 }, stance: 'up' } }),
    ),
    null,
  );
  const input = parseClientMessage(
    JSON.stringify({
      t: 'input',
      seq: 4,
      input: { move: { x: 3, z: 4 }, stance: 'left', press: { light: true, dodge: false } },
    }),
  );
  assert.ok(input && input.t === 'input');
  assert.equal(input.input.stance, 'left');
  assert.ok(Math.hypot(input.input.move.x, input.input.move.z) <= 1.000001);
  assert.deepEqual(input.input.press, { light: true });

  assert.equal(parseServerMessage('not-json'), null);
  assert.equal(parseServerMessage(JSON.stringify({ t: 'snapshot', snap: {} })), null);
  assert.equal(
    parseServerMessage(JSON.stringify({ t: 'matched', roomId: 'Q123', you: 'p3' })),
    null,
  );
  assert.equal(
    parseClientMessage(JSON.stringify({ t: 'hello', name: '甲', kit: 'crossbow' })),
    null,
  );
  const hello = parseClientMessage(JSON.stringify({ t: 'hello', name: ' 甲 ', kit: 'spear' }));
  assert.ok(hello && hello.t === 'hello');
  assert.equal(hello.name, '甲');
  assert.equal(hello.kit, 'spear');

  const launchEvents = parseServerMessage(
    JSON.stringify({
      t: 'events',
      tick: 11,
      events: [
        { type: 'body.launched', tick: 11, actor: 'p2', source: 'p1', vx: 1.7, vy: 3, vz: 0 },
        { type: 'body.landed', tick: 47, actor: 'p2', impactSpeed: 2.8, x: 1.9, z: 0 },
      ],
    }),
  );
  assert.ok(launchEvents && launchEvents.t === 'events');
  assert.equal(launchEvents.events.length, 2);
});

test('server: quick match connects two players, relays input, and handles forfeit', async () => {
  const server = await startTestServer();
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const a = new TestClient(url);
  const b = new TestClient(url);
  try {
    await Promise.all([a.open(), b.open()]);
    a.send({ t: 'hello', name: '甲' });
    b.send({ t: 'hello', name: '乙' });

    a.send({ t: 'quick' });
    const queued = await a.next((m) => m.t === 'queued');
    assert.equal(queued.t, 'queued');

    b.send({ t: 'quick' });
    const [matchedA, matchedB] = await Promise.all([
      a.next((m) => m.t === 'matched'),
      b.next((m) => m.t === 'matched'),
    ]);
    assert.ok(matchedA.t === 'matched' && matchedB.t === 'matched');
    assert.equal(matchedA.roomId, matchedB.roomId);
    assert.equal(matchedA.you, 'p1');
    assert.equal(matchedB.you, 'p2');
    assert.equal(matchedA.opponentName, '乙');
    assert.equal(matchedB.opponentName, '甲');
    assert.equal(matchedA.yourKit, 'longsword');
    assert.equal(matchedB.yourKit, 'longsword');

    a.send({
      t: 'input',
      seq: 1,
      input: { move: { x: 0.5, z: 0.2 }, stance: 'left', press: { light: true } },
    });
    const snapshot = await b.next((m) => m.t === 'snapshot');
    assert.ok(snapshot.t === 'snapshot');
    assert.equal(snapshot.snap.combatants.length, 2);
    assert.equal(snapshot.score.length, 2);
    assert.equal(snapshot.matchOver, false);

    a.sendRaw('{not valid json');
    a.sendRaw(
      JSON.stringify({
        t: 'input',
        seq: 9,
        input: { move: { x: 'bad', z: 0 }, stance: 'top' },
      }),
    );
    a.send({ t: 'ping', ts: 12345 });
    const pong = await a.next((m) => m.t === 'pong');
    assert.ok(pong.t === 'pong');
    assert.equal(pong.ts, 12345);

    a.send({ t: 'leave' });
    const left = await b.next((m) => m.t === 'opponentLeft');
    assert.equal(left.t, 'opponentLeft');
    const over = await b.next((m) => m.t === 'matchOver');
    assert.ok(over.t === 'matchOver');
    assert.equal(over.reason, 'forfeit');
    assert.equal(over.winnerId, 'p2');
  } finally {
    a.close();
    b.close();
    server.close();
  }
});

test('server: online duel honors selected kits for both fighters', async () => {
  const server = await startTestServer();
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const a = new TestClient(url);
  const b = new TestClient(url);
  try {
    await Promise.all([a.open(), b.open()]);
    a.send({ t: 'hello', name: '矛手', kit: 'spear' });
    b.send({ t: 'hello', name: '斧手', kit: 'axe' });
    a.send({ t: 'quick' });
    await a.next((m) => m.t === 'queued');
    b.send({ t: 'quick' });
    const [matchedA, matchedB] = await Promise.all([
      a.next((m) => m.t === 'matched'),
      b.next((m) => m.t === 'matched'),
    ]);
    assert.ok(matchedA.t === 'matched' && matchedB.t === 'matched');
    assert.equal(matchedA.yourKit, 'spear');
    assert.equal(matchedA.opponentKit, 'axe');
    assert.equal(matchedB.yourKit, 'axe');
    assert.equal(matchedB.opponentKit, 'spear');

    const snapshot = await a.next((m) => m.t === 'snapshot');
    assert.ok(snapshot.t === 'snapshot');
    const p1 = snapshot.snap.combatants.find((c) => c.id === 'p1');
    const p2 = snapshot.snap.combatants.find((c) => c.id === 'p2');
    assert.equal(p1?.kitId, 'spear');
    assert.equal(p2?.kitId, 'axe');
    assert.equal(typeof p1?.y, 'number');
    assert.equal(typeof p1?.airborne, 'boolean');
  } finally {
    a.close();
    b.close();
    server.close();
  }
});

test('server: private room create/join and disconnect forfeit', async () => {
  const server = await startTestServer();
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const host = new TestClient(url);
  const guest = new TestClient(url);
  try {
    await Promise.all([host.open(), guest.open()]);
    host.send({ t: 'hello', name: '房主' });
    guest.send({ t: 'hello', name: '来客' });

    host.send({ t: 'create' });
    const room = await host.next((m) => m.t === 'room');
    assert.ok(room.t === 'room');
    assert.equal(room.you, 'p1');
    assert.match(room.code, /^[A-Z2-9]{4}$/);

    guest.send({ t: 'join', code: '0000' });
    const missing = await guest.next((m) => m.t === 'error');
    assert.ok(missing.t === 'error');
    assert.match(missing.message, /房间不存在/);

    guest.send({ t: 'join', code: room.code.toLowerCase() });
    const [matchedHost, matchedGuest] = await Promise.all([
      host.next((m) => m.t === 'matched'),
      guest.next((m) => m.t === 'matched'),
    ]);
    assert.ok(matchedHost.t === 'matched' && matchedGuest.t === 'matched');
    assert.equal(matchedHost.you, 'p1');
    assert.equal(matchedGuest.you, 'p2');
    assert.equal(matchedGuest.opponentName, '房主');

    guest.close();
    const left = await host.next((m) => m.t === 'opponentLeft');
    assert.equal(left.t, 'opponentLeft');
    const over = await host.next((m) => m.t === 'matchOver');
    assert.ok(over.t === 'matchOver');
    assert.equal(over.reason, 'forfeit');
    assert.equal(over.winnerId, 'p1');
  } finally {
    host.close();
    guest.close();
    server.close();
  }
});
