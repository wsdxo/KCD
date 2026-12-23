import type {
  BeaconProtocolPuzzleDef,
  LockGraphPuzzleDef,
  LogicCircuitPuzzleDef,
} from './types.ts';

export const LOGIC_GATE_PUZZLE: LogicCircuitPuzzleDef = {
  id: 'puzzle.org.clockwork_lock',
  type: 'logic_circuit',
  title: '钟楼地窖的符文闸',
  objective: '调整三枚拉杆 A / B / C，使「启」灯亮起并打开地窖铁闸。',
  rewardKey: 'reward.codex.org.gates',
  hints: [
    '循着光线读：先看「异或」只在哪两个拉杆不同时发亮，再看「非」如何熄灭一路信号。',
    '闸门需要 t2 与 t3 同时为真；t3 是 B 的反相，因此 B 必须为假。',
    'B 熄灭后，XOR(A, B) 等于 A；要让 t2=(A XOR B) AND C 为真，只需 A、C 同时拉起。',
  ],
  inputKeys: ['A', 'B', 'C'],
  nodes: [
    { id: 'A', kind: 'INPUT', inputKey: 'A' },
    { id: 'B', kind: 'INPUT', inputKey: 'B' },
    { id: 'C', kind: 'INPUT', inputKey: 'C' },
    { id: 'notB', kind: 'NOT', inputs: ['B'] },
    { id: 'xorAB', kind: 'XOR', inputs: ['A', 'B'] },
    { id: 'andC', kind: 'AND', inputs: ['xorAB', 'C'] },
    { id: 'lock', kind: 'AND', inputs: ['andC', 'notB'] },
  ],
  expectedOutputs: [{ node: 'lock', value: true }],
};

/**
 * Two independent wait-for cycles:
 *   A -> B -> C -> D -> A (resources R1..R4)
 *   E -> F -> E           (resources R5..R6)
 * G holds R7 and waits for R5 (blocked behind the E/F cycle).
 * Minimum abort set: 1 agent from {A,B,C,D} and 1 from {E,F}.
 */
export const DEADLOCK_CLOISTER_PUZZLE: LockGraphPuzzleDef = {
  id: 'puzzle.os.seven_locks',
  type: 'lock_graph',
  title: '七锁回廊',
  objective: '回廊里七位执事各持一钥、各等一印。找出最少的「松手」人选，让所有人最终都能离开。',
  rewardKey: 'reward.codex.os.deadlock',
  hints: [
    '把「谁在等谁」画成箭头：若箭头绕回原处，就形成了无人能先动的环。',
    '回廊里有两个互不相交的等待环；第三把钥匙只是排在其中一环后面。',
    '每个环至少劝退一人：四环 A→B→C→D→A 选一人，二环 E↔F 选一人，共两人即可。',
  ],
  agents: [
    { id: 'A', name: '掌钥者甲', holds: 'R1', wants: 'R2' },
    { id: 'B', name: '掌钥者乙', holds: 'R2', wants: 'R3' },
    { id: 'C', name: '掌钥者丙', holds: 'R3', wants: 'R4' },
    { id: 'D', name: '掌钥者丁', holds: 'R4', wants: 'R1' },
    { id: 'E', name: '抄写员戊', holds: 'R5', wants: 'R6' },
    { id: 'F', name: '抄写员己', holds: 'R6', wants: 'R5' },
    { id: 'G', name: '守灯人庚', holds: 'R7', wants: 'R5' },
  ],
};

export const BEACON_PROTOCOL_PUZZLE: BeaconProtocolPuzzleDef = {
  id: 'puzzle.net.beacon_protocol',
  type: 'beacon_protocol',
  title: '烽火十二律',
  objective: '在三座烽火台间传递三段军情：网络会丢信、迟信、重信；在 30 tick 内以不超过 4 次传讯完成。',
  rewardKey: 'reward.codex.net.arq',
  hints: [
    '第三段军情的首次传讯会丢失，所以必须能发现「没有回音」并重传。',
    '确认与回应之间有往返延迟；回音还没到就重传会浪费传讯次数。',
    '把应答开启、超时设在一次往返之后、按序号丢弃重复信：ack=true，timeout≈5..17，dedupeBySeq=true。',
  ],
  messages: ['m1', 'm2', 'm3'],
  deadlineTicks: 30,
  maxTransmissions: 4,
  channel: {
    baseDelay: 3,
    ackDelay: 2,
    attempts: {
      m1: [{ deliver: true, delay: 3 }],
      m2: [{ deliver: true, delay: 3 }],
      m3: [
        { deliver: false, delay: 0 },
        { deliver: true, delay: 3 },
      ],
    },
    duplicateDeliveries: [{ msg: 'm1', extraDelay: 5 }],
  },
};

export const MVP_PUZZLES = {
  logicGate: LOGIC_GATE_PUZZLE,
  deadlockCloister: DEADLOCK_CLOISTER_PUZZLE,
  beaconProtocol: BEACON_PROTOCOL_PUZZLE,
} as const;
