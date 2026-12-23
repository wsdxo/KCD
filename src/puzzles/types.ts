export type PuzzleId = string;

export interface PuzzleBase {
  id: PuzzleId;
  title: string;
  objective: string;
  hints: readonly string[];
  rewardKey?: string;
}

// ---------------------------------------------------------------------------
// 时序之律：组合逻辑门电路
// ---------------------------------------------------------------------------

export type GateKind = 'INPUT' | 'CONST' | 'NOT' | 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR';

export interface CircuitNodeDef {
  id: string;
  kind: GateKind;
  /** INPUT nodes */
  inputKey?: string;
  /** CONST nodes */
  value?: boolean;
  /** Gate inputs (node ids). NOT uses 1 input; others use 2. */
  inputs?: readonly string[];
}

export interface LogicCircuitPuzzleDef extends PuzzleBase {
  type: 'logic_circuit';
  inputKeys: readonly string[];
  nodes: readonly CircuitNodeDef[];
  expectedOutputs: readonly { node: string; value: boolean }[];
}

// ---------------------------------------------------------------------------
// 调度之律：等待图 / 死锁
// ---------------------------------------------------------------------------

export interface LockAgentDef {
  id: string;
  name: string;
  holds: string;
  wants: string | null;
}

export interface LockGraphPuzzleDef extends PuzzleBase {
  type: 'lock_graph';
  agents: readonly LockAgentDef[];
}

// ---------------------------------------------------------------------------
// 传递之律：烽火台 ARQ 协议
// ---------------------------------------------------------------------------

export interface ChannelAttemptDef {
  deliver: boolean;
  delay: number;
}

export interface BeaconChannelDef {
  baseDelay: number;
  ackDelay: number;
  /** Per-message attempt list; missing attempts fall back to delivered at baseDelay. */
  attempts: Readonly<Record<string, readonly ChannelAttemptDef[]>>;
  /** Extra duplicate deliveries caused by the network itself. */
  duplicateDeliveries?: readonly { msg: string; extraDelay: number }[];
}

export interface BeaconProtocolPuzzleDef extends PuzzleBase {
  type: 'beacon_protocol';
  messages: readonly string[];
  deadlineTicks: number;
  maxTransmissions: number;
  channel: BeaconChannelDef;
}

export interface BeaconProtocolConfig {
  ack: boolean;
  timeoutTicks: number;
  dedupeBySeq: boolean;
}

export interface BeaconEvent {
  tick: number;
  kind: 'send' | 'deliver' | 'ack' | 'timeout' | 'success' | 'fail';
  msg?: string;
  detail?: string;
}

export type PuzzleDef =
  | LogicCircuitPuzzleDef
  | LockGraphPuzzleDef
  | BeaconProtocolPuzzleDef;
