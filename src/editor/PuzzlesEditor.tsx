import { useEffect, useMemo, useState } from 'react';
import type {
  BeaconProtocolPuzzleDef,
  CircuitNodeDef,
  GateKind,
  LockAgentDef,
  LockGraphPuzzleDef,
  LogicCircuitPuzzleDef,
} from '../puzzles/types.ts';
import {
  buildWaitForEdges,
  findDeadlockCycles,
  findMinimumReleaseSets,
  simulateBeacon,
  solveLogicCircuit,
  validateBeaconPuzzle,
  validateLockGraphPuzzle,
  validateLogicCircuitPuzzle,
} from '../puzzles/index.ts';
import { computeValidation, useEditor, type PuzzleKey } from './store.ts';
import { NumField, Section, SelectField, TextAreaField, TextField } from './widgets.tsx';

const PUZZLE_KEYS: { key: PuzzleKey; label: string; sub: string; target: string }[] = [
  { key: 'logicGate', label: '钟楼符文闸', sub: '逻辑门 · NOT / AND / XOR', target: 'gate' },
  { key: 'deadlockCloister', label: '七锁回廊', sub: '等待图 · 死锁 · 最小释放集', target: 'locks' },
  { key: 'beaconProtocol', label: '烽火十二律', sub: '停等式 ARQ · 丢包与重复包', target: 'beacon' },
];

const GATE_KINDS: GateKind[] = ['INPUT', 'CONST', 'NOT', 'AND', 'OR', 'XOR', 'NAND', 'NOR'];

function splitList(v: string): string[] {
  return v
    .split(/[,\s，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function PuzzlesEditor() {
  const doc = useEditor((s) => s.doc);
  const update = useEditor((s) => s.update);
  const setPieTarget = useEditor((s) => s.setPieTarget);
  const [key, setKey] = useState<PuzzleKey>('logicGate');
  const puzzle = doc.puzzles[key];
  const info = PUZZLE_KEYS.find((p) => p.key === key)!;

  useEffect(() => {
    setPieTarget(info.target);
  }, [info.target, setPieTarget]);

  const issues = useMemo(() => computeValidation(doc).filter((i) => i.mode === 'lore'), [doc]);
  const puzzleIssues = issues.filter(
    (i) => i.message.startsWith(`${key}:`) || i.message.includes(puzzle.id),
  );

  const patch = (label: string, fn: (p: any) => void): void => {
    update(label, (d) => fn(d.puzzles[key]));
  };

  const setHints = (fn: (hints: string[]) => void): void => {
    patch('编辑谜题提示', (p) => fn(p.hints));
  };

  const linkedDocs = doc.lore.docs.filter((d) => d.relatedPuzzleId === puzzle.id);
  const linkedCodex = doc.lore.codex.filter((c) => linkedDocs.some((d) => (d.unlockCodex ?? []).includes(c.id)));

  return (
    <div className="workbench">
      <div className="col">
        <div className="col-head">
          <h3>Knowledge Puzzles</h3>
          <span className="sub">3 知识机关</span>
        </div>
        <div className="pad-sm">
          {PUZZLE_KEYS.map((p) => {
            const def = doc.puzzles[p.key];
            const errs = issues.filter((i) => i.message.startsWith(`${p.key}:`) && i.level === 'error');
            return (
              <button
                key={p.key}
                className={`list-item ${key === p.key ? 'active' : ''}`}
                onClick={() => setKey(p.key)}
                style={{ padding: '10px 10px' }}
              >
                <span>
                  <b>{p.label}</b>
                  <span className="sub">{def.id}</span>
                  <span className="sub">{p.sub}</span>
                </span>
                {errs.length > 0 ? <span className="badge err">{errs.length} 错</span> : <span className="badge ok">OK</span>}
              </button>
            );
          })}
          <div className="divider" />
          <div className="pad-sm" style={{ padding: 0 }}>
            <div className="section-title"><span>试玩对应机关</span></div>
            <div className="tiny" style={{ marginBottom: 8 }}>
              校验通过并保存后，点击顶栏「试玩 ▶」会打开游戏并直接弹出当前选中的机关（需要走到对应地点时也可从标题开始探索）。
            </div>
            <button className="btn" onClick={() => setPieTarget(info.target)}>
              试玩目标：{info.target === 'gate' ? '钟楼符文闸' : info.target === 'locks' ? '七锁回廊' : '烽火台协议'}
            </button>
          </div>
          <div className="divider" />
          <Section title="关联内容">
            <div className="tiny" style={{ lineHeight: 1.7 }}>
              <b>谜题 ID：</b>{puzzle.id}<br />
              <b>关联手稿：</b>{linkedDocs.map((d) => d.title).join('、') || '（无）'}<br />
              <b>解锁 Codex：</b>{linkedCodex.map((c) => c.title).join('、') || '（无）'}
            </div>
          </Section>
        </div>
      </div>

      <div className="col center">
        <div className="mode-desc">
          <b>{info.label}</b>：{puzzle.type}。谜题定义与游戏共用同一个确定性求解器；修改后右侧实时显示校验、解集与事件轨迹。教学机关允许自由改动数值，但请留意不要制造无解状态。
        </div>
        <div className="pad">
          <Section title="基础信息">
            <div className="grid2">
              <TextField label="ID（只读）" value={puzzle.id} onChange={() => {}} mono />
              <TextField label="标题" value={puzzle.title} onChange={(v) => patch('修改谜题标题', (p) => (p.title = v))} />
            </div>
            <TextAreaField label="目标说明 objective" value={puzzle.objective} rows={3} onChange={(v) => patch('修改谜题目标', (p) => (p.objective = v))} />
          </Section>

          {key === 'logicGate' ? (
            <LogicGateEditor def={doc.puzzles.logicGate} patch={patch} setKey={setKey} />
          ) : key === 'deadlockCloister' ? (
            <DeadlockEditor def={doc.puzzles.deadlockCloister} patch={patch} />
          ) : (
            <BeaconEditor def={doc.puzzles.beaconProtocol} patch={patch} />
          )}

          <Section
            title={`三层提示 Hints（${puzzle.hints.length}）`}
            extra={
              puzzle.hints.length < 5 ? (
                <button className="btn small" onClick={() => setHints((h) => h.push('新的提示：请在这里补充线索。'))}>
                  + 添加提示
                </button>
              ) : null
            }
          >
            {puzzle.hints.length === 0 ? <div className="tiny">没有提示。玩家仍可依靠手稿与 Codex 推理。</div> : null}
            {puzzle.hints.map((h, i) => (
              <div className="hint-edit-row" key={i}>
                <div className="hn">提示 {i + 1}</div>
                <textarea
                  rows={2}
                  value={h}
                  onChange={(e) => setHints((arr) => (arr[i] = e.target.value))}
                />
                <button
                  className="btn icon"
                  title="删除提示"
                  onClick={() => setHints((arr) => arr.splice(i, 1))}
                >
                  ×
                </button>
              </div>
            ))}
            <div className="tiny">游戏中每点击一次「翻阅提示」显示下一层，并写入存档的 hintLevels。</div>
          </Section>
        </div>
      </div>

      <div className="col right">
        <div className="col-head">
          <h3>Validation &amp; State</h3>
          <span className="sub">{puzzle.id}</span>
        </div>
        <div className="pad">
          <Section title="校验结果">
            {puzzleIssues.length === 0 ? (
              <div className="ok-text">当前谜题校验通过。</div>
            ) : (
              puzzleIssues.map((i, n) => (
                <div key={n} className={i.level === 'error' ? 'err-text' : 'warn-text'} style={{ marginBottom: 4 }}>
                  • {i.message}
                </div>
              ))
            )}
          </Section>
          <Section title="手稿联动">
            {linkedDocs.length === 0 ? (
              <div className="warning tiny">没有手稿关联到这一机关。</div>
            ) : (
              linkedDocs.map((d) => (
                <div className="codex-prev" key={d.id}>
                  <b>{d.title}</b>
                  <p>{d.source}</p>
                </div>
              ))
            )}
            <div className="tiny" style={{ marginTop: 7 }}>
              手稿正文可在「Lore &amp; Codex」模式编辑；relatedPuzzleId 必须等于 <span className="mono">{puzzle.id}</span> 才会关联。
            </div>
          </Section>
          <Section title="当前谜题 JSON">
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 9,
                background: '#0b1018',
                border: '1px solid var(--line)',
                fontSize: 10.5,
                lineHeight: 1.5,
                maxHeight: 300,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: '#b8c4d8',
              }}
            >
              {JSON.stringify(puzzle, null, 2)}
            </pre>
          </Section>
        </div>
      </div>
    </div>
  );
}

function LogicGateEditor(props: {
  def: LogicCircuitPuzzleDef;
  patch: (label: string, fn: (p: any) => void) => void;
  setKey: (k: PuzzleKey) => void;
}) {
  const { def, patch } = props;
  const validation = useMemo(() => validateLogicCircuitPuzzle(def), [def]);
  let solutions: Record<string, boolean>[] = [];
  let solveError = '';
  try {
    solutions = validateLogicCircuitPuzzle(def).length === 0 ? solveLogicCircuit(def) : [];
  } catch (e) {
    solveError = e instanceof Error ? e.message : String(e);
  }
  const nodeIds = def.nodes.map((n) => n.id);
  const patchNode = (idx: number, label: string, fn: (n: any) => void): void =>
    patch(label, (p) => {
      const n = p.nodes[idx];
      if (n) fn(n);
    });
  const inputCount = (n: CircuitNodeDef): number => (n.kind === 'INPUT' || n.kind === 'CONST' ? 0 : n.kind === 'NOT' ? 1 : 2);

  return (
    <>
      <Section title="输入拉杆">
        <TextField
          label="inputKeys（逗号分隔）"
          value={def.inputKeys.join(', ')}
          mono
          onChange={(v) =>
            patch('修改输入键', (p) => {
              p.inputKeys = splitList(v);
            })
          }
        />
      </Section>
      <Section
        title={`电路节点 Nodes（${def.nodes.length}）`}
        extra={
          <button
            className="btn small"
            onClick={() =>
              patch('添加电路节点', (p) => {
                const first = p.nodes.find((n: any) => n.kind !== 'CONST')?.id ?? '';
                p.nodes.push({ id: `gate${p.nodes.length + 1}`, kind: 'AND', inputs: [first, first] });
              })
            }
          >
            + 添加节点
          </button>
        }
      >
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>id</th>
              <th>kind</th>
              <th>inputKey / value</th>
              <th>inputs（逗号）</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {def.nodes.map((n, idx) => (
              <tr key={idx}>
                <td className="idx">{idx}</td>
                <td>
                  <input
                    type="text"
                    className="mono"
                    value={n.id}
                    onChange={(e) => patchNode(idx, '修改节点 id', (d) => (d.id = e.target.value))}
                  />
                </td>
                <td>
                  <select value={n.kind} onChange={(e) => patchNode(idx, '修改门类型', (d) => (d.kind = e.target.value))}>
                    {GATE_KINDS.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </td>
                <td>
                  {n.kind === 'INPUT' ? (
                    <input
                      type="text"
                      className="mono"
                      value={n.inputKey ?? ''}
                      placeholder="A"
                      onChange={(e) => patchNode(idx, '修改节点 inputKey', (d) => (d.inputKey = e.target.value))}
                    />
                  ) : n.kind === 'CONST' ? (
                    <select
                      value={n.value ? '1' : '0'}
                      onChange={(e) => patchNode(idx, '修改常量值', (d) => (d.value = e.target.value === '1'))}
                    >
                      <option value="1">true (1)</option>
                      <option value="0">false (0)</option>
                    </select>
                  ) : (
                    <span className="tiny">—</span>
                  )}
                </td>
                <td>
                  {n.kind === 'INPUT' || n.kind === 'CONST' ? (
                    <span className="tiny">—</span>
                  ) : (
                    <input
                      type="text"
                      className="mono"
                      value={(n.inputs ?? []).join(', ')}
                      placeholder={`需要 ${inputCount(n)} 个输入`}
                      onChange={(e) => patchNode(idx, '修改节点输入', (d) => (d.inputs = splitList(e.target.value)))}
                    />
                  )}
                </td>
                <td>
                  <button
                    className="del"
                    title="删除节点"
                    onClick={() =>
                      patch('删除电路节点', (p) => {
                        p.nodes.splice(idx, 1);
                      })
                    }
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section
        title={`目标输出 expectedOutputs（${def.expectedOutputs.length}）`}
        extra={
          <button
            className="btn small"
            onClick={() =>
              patch('添加目标输出', (p) => {
                p.expectedOutputs.push({ node: nodeIds[nodeIds.length - 1] ?? '', value: true });
              })
            }
          >
            + 添加输出
          </button>
        }
      >
        <table className="table">
          <thead>
            <tr><th>#</th><th>节点 node</th><th>期望值 value</th><th /></tr>
          </thead>
          <tbody>
            {def.expectedOutputs.map((o, idx) => (
              <tr key={idx}>
                <td className="idx">{idx}</td>
                <td>
                  <select
                    value={o.node}
                    onChange={(e) =>
                      patch('修改目标输出节点', (p) => {
                        p.expectedOutputs[idx].node = e.target.value;
                      })
                    }
                  >
                    {nodeIds.map((id) => (
                      <option key={id} value={id}>{id}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={o.value}
                      onChange={(e) =>
                        patch('修改目标输出值', (p) => {
                          p.expectedOutputs[idx].value = e.target.checked;
                        })
                      }
                    />
                    {o.value ? 'true (1)' : 'false (0)'}
                  </label>
                </td>
                <td>
                  <button
                    className="del"
                    title="删除目标输出"
                    onClick={() =>
                      patch('删除目标输出', (p) => {
                        p.expectedOutputs.splice(idx, 1);
                      })
                    }
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Solver · 解集预览">
        <div className="solver-box">
          {validation.length > 0 ? (
            <div className="bad">校验错误：{validation.join('; ')}</div>
          ) : solveError ? (
            <div className="bad">求解异常：{solveError}</div>
          ) : solutions.length === 0 ? (
            <div className="bad">无解：没有任何输入组合能使所有 expectedOutputs 成立。</div>
          ) : (
            <>
              <div>
                <b>共有 {solutions.length} 组解</b>（{def.inputKeys.length} 个输入，共 {1 << def.inputKeys.length} 种组合）
              </div>
              {solutions.slice(0, 8).map((s, i) => (
                <div key={i} className="mono">
                  解 {i + 1}：{def.inputKeys.map((k) => `${k}=${s[k] ? 1 : 0}`).join('  ')}
                </div>
              ))}
              {solutions.length > 8 ? <div className="dim">…另有 {solutions.length - 8} 组解</div> : null}
            </>
          )}
        </div>
      </Section>
    </>
  );
}

function DeadlockEditor(props: {
  def: LockGraphPuzzleDef;
  patch: (label: string, fn: (p: any) => void) => void;
}) {
  const { def, patch } = props;
  const validation = useMemo(() => validateLockGraphPuzzle(def), [def]);
  let edges: ReturnType<typeof buildWaitForEdges> = [];
  let cycles: string[][] = [];
  let minSets: string[][] = [];
  let solverError = '';
  try {
    edges = buildWaitForEdges(def);
    cycles = findDeadlockCycles(def);
    if (validation.length === 0) minSets = findMinimumReleaseSets(def);
  } catch (e) {
    solverError = e instanceof Error ? e.message : String(e);
  }
  const names = new Map(def.agents.map((a) => [a.id, a.name]));
  const patchAgent = (idx: number, label: string, fn: (a: any) => void): void =>
    patch(label, (p) => {
      const a = p.agents[idx];
      if (a) fn(a);
    });
  const agentLabel = (id: string): string => {
    const n = names.get(id) ?? id;
    return n === id ? id : `${n}(${id})`;
  };

  return (
    <>
      <Section
        title={`执事与锁 Agents（${def.agents.length}）`}
        extra={
          <button
            className="btn small"
            onClick={() =>
              patch('添加执事', (p) => {
                const next = String.fromCharCode(65 + p.agents.length);
                p.agents.push({ id: next, name: `执事${next}`, holds: `R${p.agents.length + 1}`, wants: null });
              })
            }
          >
            + 添加执事
          </button>
        }
      >
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>id</th>
              <th>name</th>
              <th>持有 holds</th>
              <th>等待 wants（留空=无）</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {def.agents.map((a, idx) => (
              <tr key={idx}>
                <td className="idx">{idx}</td>
                <td>
                  <input
                    type="text"
                    className="mono"
                    value={a.id}
                    style={{ width: 48 }}
                    onChange={(e) => patchAgent(idx, '修改执事 id', (d) => (d.id = e.target.value))}
                  />
                </td>
                <td>
                  <input type="text" value={a.name} onChange={(e) => patchAgent(idx, '修改执事名称', (d) => (d.name = e.target.value))} />
                </td>
                <td>
                  <input
                    type="text"
                    className="mono"
                    value={a.holds}
                    style={{ width: 64 }}
                    onChange={(e) => patchAgent(idx, '修改持有锁', (d) => (d.holds = e.target.value))}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    className="mono"
                    value={a.wants ?? ''}
                    placeholder="无"
                    style={{ width: 76 }}
                    onChange={(e) => patchAgent(idx, '修改等待锁', (d) => (d.wants = e.target.value.trim() || null))}
                  />
                </td>
                <td>
                  <button
                    className="del"
                    title="删除执事"
                    onClick={() =>
                      patch('删除执事', (p) => {
                        p.agents.splice(idx, 1);
                      })
                    }
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Solver · 等待图推演">
        <div className="solver-box">
          {validation.length > 0 ? (
            <div className="bad">校验错误：{validation.join('; ')}</div>
          ) : solverError ? (
            <div className="bad">求解异常：{solverError}</div>
          ) : (
            <>
              <div>
                <b>等待边 Wait-for edges</b>（waiter → holder / resource）：{edges.length === 0 ? '无' : ''}
              </div>
              {edges.map((e, i) => (
                <div key={i} className="mono">{agentLabel(e.waiter)} → {agentLabel(e.holder)} · {e.resource}</div>
              ))}
              <div style={{ marginTop: 7 }}>
                <b>死锁环 Cycles：</b>{cycles.length === 0 ? <span className="ok">无死锁</span> : cycles.length}
              </div>
              {cycles.map((c, i) => (
                <div key={i} className="mono bad">{c.map((id) => names.get(id) ?? id).join(' → ')} → {names.get(c[0]!) ?? c[0]}</div>
              ))}
              <div style={{ marginTop: 7 }}>
                <b>最少松手集合：</b>{minSets.length === 0 ? <span className="bad">无解</span> : `${minSets.length} 组，每组 ${minSets[0]!.length} 人`}
              </div>
              {minSets.slice(0, 10).map((set, i) => (
                <div key={i} className="mono ok">
                  {i + 1}. {set.map(agentLabel).join(' + ')}
                </div>
              ))}
              {minSets.length > 10 ? <div className="tiny">…另有 {minSets.length - 10} 组等价解</div> : null}
              <div className="tiny" style={{ marginTop: 6 }}>
                游戏内要求玩家选择恰好最少人数的松手集合；人数更多即使能解除死锁也不会判定成功。
              </div>
            </>
          )}
        </div>
      </Section>
    </>
  );
}

function BeaconEditor(props: {
  def: BeaconProtocolPuzzleDef;
  patch: (label: string, fn: (p: any) => void) => void;
}) {
  const { def, patch } = props;
  const validation = useMemo(() => validateBeaconPuzzle(def), [def]);
  const [attemptsText, setAttemptsText] = useState(() => JSON.stringify(def.channel, null, 2));
  const [attemptsErr, setAttemptsErr] = useState('');
  const [ack, setAck] = useState(true);
  const [dedupe, setDedupe] = useState(true);
  const [timeout, setTimeoutTicks] = useState(8);
  useEffect(() => {
    setAttemptsText(JSON.stringify(def.channel, null, 2));
    setAttemptsErr('');
  }, [def.channel]);

  const sim = useMemo(() => {
    if (validation.length > 0) return null;
    try {
      return simulateBeacon(def, { ack, timeoutTicks: Math.max(1, timeout), dedupeBySeq: dedupe });
    } catch {
      return null;
    }
  }, [def, ack, dedupe, timeout, validation.length]);

  const commitChannel = (): void => {
    try {
      const parsed = JSON.parse(attemptsText);
      if (!parsed || typeof parsed !== 'object' || !parsed.attempts || typeof parsed.attempts !== 'object') {
        setAttemptsErr('channel 必须是包含 attempts 的对象');
        return;
      }
      if (typeof parsed.baseDelay !== 'number' || typeof parsed.ackDelay !== 'number') {
        setAttemptsErr('channel 需要数值型 baseDelay 和 ackDelay');
        return;
      }
      patch('修改烽火信道配置', (p) => {
        p.channel = parsed;
      });
      setAttemptsErr('');
    } catch (e) {
      setAttemptsErr(`JSON 解析失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const kindLabel: Record<string, string> = {
    send: '发送',
    deliver: '送达',
    ack: '确认',
    timeout: '超时',
    success: '成功',
    fail: '失败',
  };

  return (
    <>
      <Section title="军情与期限">
        <div className="grid2">
          <TextField
            label="messages（逗号分隔）"
            value={def.messages.join(', ')}
            mono
            onChange={(v) =>
              patch('修改军情序列', (p) => {
                p.messages = splitList(v);
              })
            }
          />
          <div className="grid2">
            <NumField label="deadlineTicks" value={def.deadlineTicks} min={1} onChange={(v) => patch('修改期限', (p) => (p.deadlineTicks = v))} />
            <NumField label="maxTransmissions" value={def.maxTransmissions} min={1} onChange={(v) => patch('修改发送上限', (p) => (p.maxTransmissions = v))} />
          </div>
        </div>
        <div className="grid2">
          <NumField label="channel.baseDelay" value={def.channel.baseDelay} min={0} onChange={(v) => patch('修改基准延迟', (p) => (p.channel.baseDelay = v))} />
          <NumField label="channel.ackDelay" value={def.channel.ackDelay} min={0} onChange={(v) => patch('修改确认延迟', (p) => (p.channel.ackDelay = v))} />
        </div>
      </Section>
      <Section title="信道丢包 / 重复配置（JSON）">
        <TextAreaField
          label="channel 对象（attempts 按消息给每次发送的 deliver/delay；duplicateDeliveries 可制造重复包）"
          value={attemptsText}
          rows={11}
          mono
          onChange={(v) => setAttemptsText(v)}
        />
        <div className="row">
          <button className="btn" onClick={commitChannel}>应用信道 JSON</button>
          <button className="btn ghost" onClick={() => { setAttemptsText(JSON.stringify(def.channel, null, 2)); setAttemptsErr(''); }}>
            还原
          </button>
        </div>
        {attemptsErr ? <div className="err-text" style={{ marginTop: 6 }}>{attemptsErr}</div> : null}
        <div className="tiny" style={{ marginTop: 6 }}>
          默认信道：m1 首次重复送达（+5tick），m2 首次送达，m3 首次丢失、第二次成功。此 JSON 在失焦/应用时写入谜题定义。
        </div>
      </Section>
      <Section title="Solver · 协议推演">
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <label className="chk"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> 玩家配置启用 ACK</label>
          <label className="chk"><input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} /> 序号去重</label>
          <label className="chk">
            timeout
            <input
              type="number"
              min={1}
              max={def.deadlineTicks}
              value={timeout}
              style={{ width: 70 }}
              onChange={(e) => setTimeoutTicks(Number(e.target.value) || 1)}
            />
            tick
          </label>
        </div>
        <div className="solver-box">
          {validation.length > 0 ? (
            <div className="bad">校验错误：{validation.join('; ')}</div>
          ) : !sim ? (
            <div className="bad">无法推演当前配置</div>
          ) : (
            <>
              <div className={sim.success ? 'ok' : 'bad'}>
                <b>{sim.success ? '协议推演成功' : '协议推演失败'}</b> · 送达 {sim.received.length}/{def.messages.length} · 发送 {sim.transmissions} 次 · finishTick {sim.finishTick ?? '—'}
                {sim.reason ? ` · ${sim.reason}` : ''}
              </div>
              <div className="mono" style={{ maxHeight: 220, overflow: 'auto', marginTop: 6 }}>
                {sim.events.map((ev, i) => (
                  <div key={i} className={ev.kind === 'fail' || ev.detail === 'duplicate-accepted' ? 'bad' : ev.kind === 'success' ? 'ok' : ''}>
                    [t={String(ev.tick).padStart(2)}] {kindLabel[ev.kind] ?? ev.kind} {ev.msg ?? '—'}{ev.detail ? ` · ${ev.detail}` : ''}
                  </div>
                ))}
              </div>
              <div className="tiny" style={{ marginTop: 6 }}>
                成功条件：期限前全部送达、无重复包被接受、总发送次数 ≤ maxTransmissions。求解器与游戏内「点燃烽火」完全一致。
              </div>
            </>
          )}
        </div>
      </Section>
    </>
  );
}
