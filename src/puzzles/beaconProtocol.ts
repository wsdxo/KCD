import type {
  BeaconEvent,
  BeaconProtocolConfig,
  BeaconProtocolPuzzleDef,
} from './types.ts';

export interface BeaconResult {
  success: boolean;
  finishTick: number | null;
  transmissions: number;
  duplicateAccepted: boolean;
  received: string[];
  events: BeaconEvent[];
  reason?: string;
}

type ScheduledKind = 'deliver' | 'ack' | 'timeout';

interface ScheduledEvent {
  tick: number;
  kind: ScheduledKind;
  msg: string;
  dup?: boolean;
  order: number;
}

const KIND_PRIORITY: Record<ScheduledKind, number> = { deliver: 0, ack: 1, timeout: 2 };

export function simulateBeacon(
  def: BeaconProtocolPuzzleDef,
  cfg: BeaconProtocolConfig,
): BeaconResult {
  const events: BeaconEvent[] = [];
  const received = new Set<string>();
  let duplicateAccepted = false;
  let transmissions = 0;
  let finishTick: number | null = null;
  let eventOrder = 0;
  const attemptsSent = new Map<string, number>();
  const buckets = new Map<number, ScheduledEvent[]>();

  const schedule = (tick: number, ev: Omit<ScheduledEvent, 'order'>): void => {
    const arr = buckets.get(tick) ?? [];
    arr.push({ ...ev, order: eventOrder++ });
    buckets.set(tick, arr);
  };

  if (!Number.isFinite(cfg.timeoutTicks) || cfg.timeoutTicks <= 0) {
    return {
      success: false,
      finishTick: null,
      transmissions: 0,
      duplicateAccepted: false,
      received: [],
      events,
      reason: 'timeoutTicks must be > 0',
    };
  }

  const sendPacket = (tick: number, msg: string): void => {
    const attemptIdx = attemptsSent.get(msg) ?? 0;
    attemptsSent.set(msg, attemptIdx + 1);
    transmissions += 1;
    events.push({
      tick,
      kind: 'send',
      msg,
      detail: `attempt ${attemptIdx + 1}`,
    });

    const list = def.channel.attempts[msg] ?? [];
    const outcome = list[attemptIdx] ?? { deliver: true, delay: def.channel.baseDelay };
    if (outcome.deliver) {
      const deliverTick = tick + outcome.delay;
      if (deliverTick <= def.deadlineTicks) {
        schedule(deliverTick, { tick: deliverTick, kind: 'deliver', msg });
      }
      if (attemptIdx === 0 && def.channel.duplicateDeliveries) {
        for (const dup of def.channel.duplicateDeliveries) {
          if (dup.msg !== msg) continue;
          const dupTick = deliverTick + dup.extraDelay;
          if (dupTick <= def.deadlineTicks) {
            schedule(dupTick, { tick: dupTick, kind: 'deliver', msg, dup: true });
          }
        }
      }
    }
    if (cfg.ack) {
      const timeoutTick = tick + cfg.timeoutTicks;
      if (timeoutTick <= def.deadlineTicks) {
        schedule(timeoutTick, { tick: timeoutTick, kind: 'timeout', msg });
      }
    }
  };

  let currentIdx = 0;
  let awaitingAck = false;

  if (cfg.ack) {
    awaitingAck = true;
    sendPacket(0, def.messages[0]!);
  } else {
    // Without ACK the sender can only follow a fixed schedule and never retransmits.
    def.messages.forEach((msg, i) => {
      const t = i * cfg.timeoutTicks;
      if (t <= def.deadlineTicks) sendPacket(t, msg);
    });
  }

  for (let tick = 0; tick <= def.deadlineTicks; tick++) {
    const bucket = buckets.get(tick);
    if (bucket) {
      bucket.sort((x, y) => KIND_PRIORITY[x.kind] - KIND_PRIORITY[y.kind] || x.order - y.order);
      for (const ev of bucket) {
        if (ev.kind === 'deliver') {
          const already = received.has(ev.msg);
          if (!already) {
            received.add(ev.msg);
            events.push({ tick, kind: 'deliver', msg: ev.msg });
            if (received.size === def.messages.length && finishTick == null) {
              finishTick = tick;
            }
          } else if (cfg.dedupeBySeq) {
            events.push({ tick, kind: 'deliver', msg: ev.msg, detail: 'duplicate-ignored' });
          } else {
            duplicateAccepted = true;
            events.push({ tick, kind: 'deliver', msg: ev.msg, detail: 'duplicate-accepted' });
          }
          if (cfg.ack) {
            const ackTick = tick + def.channel.ackDelay;
            if (ackTick <= def.deadlineTicks) {
              schedule(ackTick, { tick: ackTick, kind: 'ack', msg: ev.msg });
            }
          }
        } else if (ev.kind === 'ack') {
          events.push({ tick, kind: 'ack', msg: ev.msg });
          if (
            awaitingAck &&
            currentIdx < def.messages.length &&
            ev.msg === def.messages[currentIdx]
          ) {
            awaitingAck = false;
            currentIdx += 1;
            if (currentIdx < def.messages.length) {
              awaitingAck = true;
              sendPacket(tick, def.messages[currentIdx]!);
            }
          }
        } else {
          events.push({ tick, kind: 'timeout', msg: ev.msg });
          if (
            awaitingAck &&
            currentIdx < def.messages.length &&
            ev.msg === def.messages[currentIdx]
          ) {
            sendPacket(tick, ev.msg);
          }
        }
      }
    }
    if (finishTick != null) break;
  }

  const receivedList = def.messages.filter((m) => received.has(m));
  let success = finishTick != null && finishTick <= def.deadlineTicks;
  let reason: string | undefined;
  if (finishTick == null) {
    reason = 'message not fully delivered before deadline';
    success = false;
  } else if (duplicateAccepted) {
    reason = 'duplicate delivery accepted (missing sequence dedupe)';
    success = false;
  } else if (transmissions > def.maxTransmissions) {
    reason = `too many transmissions (${transmissions} > ${def.maxTransmissions})`;
    success = false;
  }
  if (success) {
    events.push({ tick: finishTick!, kind: 'success', detail: `transmissions=${transmissions}` });
  } else {
    events.push({ tick: finishTick ?? def.deadlineTicks, kind: 'fail', detail: reason });
  }

  return {
    success,
    finishTick,
    transmissions,
    duplicateAccepted,
    received: receivedList,
    events,
    reason,
  };
}

export function validateBeaconPuzzle(def: BeaconProtocolPuzzleDef): string[] {
  const errors: string[] = [];
  if (def.messages.length === 0) errors.push(`beacon '${def.id}': no messages`);
  if (new Set(def.messages).size !== def.messages.length) {
    errors.push(`beacon '${def.id}': duplicate message ids`);
  }
  if (def.deadlineTicks <= 0) errors.push(`beacon '${def.id}': deadlineTicks must be > 0`);
  if (def.maxTransmissions < def.messages.length) {
    errors.push(`beacon '${def.id}': maxTransmissions must be >= message count`);
  }
  if (def.channel.baseDelay < 0 || def.channel.ackDelay < 0) {
    errors.push(`beacon '${def.id}': negative channel delay`);
  }
  for (const [msg, attempts] of Object.entries(def.channel.attempts)) {
    if (!def.messages.includes(msg)) errors.push(`beacon '${def.id}': attempts reference unknown '${msg}'`);
    for (const a of attempts) {
      if (a.delay < 0) errors.push(`beacon '${def.id}': negative attempt delay for '${msg}'`);
    }
  }
  return errors;
}
