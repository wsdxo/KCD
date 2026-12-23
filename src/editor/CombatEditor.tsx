import { useEffect, useMemo, useState } from 'react';
import type { ActionDef, ArmorProfile, WeaponKitDef } from '../data/combatTypes.ts';
import { computeValidation, useEditor } from './store.ts';
import { CheckField, NumField, Section, SelectField, TextAreaField, TextField } from './widgets.tsx';

type CombatSel =
  | { type: 'action'; id: string }
  | { type: 'ability'; id: string }
  | { type: 'chain'; id: number }
  | { type: 'parry'; id: string }
  | { type: 'armor'; id: string };

function InlineNum(props: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  width?: number | string;
}) {
  const [text, setText] = useState(String(props.value));
  useEffect(() => setText(String(props.value)), [props.value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n)) {
      setText(String(props.value));
      return;
    }
    let v = n;
    if (props.min != null) v = Math.max(props.min, v);
    if (props.max != null) v = Math.min(props.max, v);
    props.onChange(v);
    setText(String(v));
  };
  return (
    <input
      type="number"
      value={text}
      step={props.step ?? 1}
      disabled={props.disabled}
      style={{ width: props.width ?? '100%' }}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function OptNum(props: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number;
}) {
  const [text, setText] = useState(props.value == null ? '' : String(props.value));
  useEffect(() => setText(props.value == null ? '' : String(props.value)), [props.value]);
  const commit = () => {
    const t = text.trim();
    if (t === '') {
      props.onChange(undefined);
      return;
    }
    const n = Number(t);
    if (Number.isFinite(n)) {
      props.onChange(n);
      setText(String(n));
    } else {
      setText(props.value == null ? '' : String(props.value));
    }
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="number"
        step={props.step ?? 1}
        value={text}
        placeholder="无"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function PairField(props: {
  label: string;
  value: readonly [number, number] | undefined;
  onChange: (v: [number, number] | undefined) => void;
}) {
  return (
    <div className="field">
      <span className="label">
        {props.label}
        <label className="chk">
          <input
            type="checkbox"
            checked={!!props.value}
            onChange={(e) =>
              props.onChange(e.target.checked ? [0, Math.max(1, Math.floor((props.value?.[1] ?? 5)))] : undefined)
            }
          />
          启用
        </label>
      </span>
      <div className="row">
        <InlineNum
          value={props.value?.[0] ?? 0}
          disabled={!props.value}
          min={0}
          onChange={(v) => props.value && props.onChange([v, Math.max(v, props.value[1])])}
        />
        <span className="muted">至</span>
        <InlineNum
          value={props.value?.[1] ?? 0}
          disabled={!props.value}
          min={0}
          onChange={(v) => props.value && props.onChange([Math.min(v, props.value[0]), v])}
        />
      </div>
    </div>
  );
}

function ActionTimeline({ action }: { action: ActionDef }) {
  const total = Math.max(1, action.startup + action.active + action.recovery);
  const pct = (t: number): number => Math.max(0, Math.min(100, (t / total) * 100));
  const winRows: {
    label: string;
    range?: readonly [number, number];
    cls: string;
    point?: number;
  }[] = [];
  if (action.windows.chain) winRows.push({ label: '连招 chain', range: action.windows.chain, cls: 'chain' });
  if (action.windows.feint) winRows.push({ label: '佯攻 feint', range: action.windows.feint, cls: 'feint' });
  if (action.windows.armor) winRows.push({ label: '霸体 armor', range: action.windows.armor, cls: 'armor' });
  if (action.windows.iframes) winRows.push({ label: '无敌帧 iframes', range: action.windows.iframes, cls: 'iframes' });
  if (action.windows.guardOpen != null) {
    winRows.push({ label: '可格挡 guardOpen', point: action.windows.guardOpen, cls: 'guard' });
  }
  if (action.windows.dodgeCancel != null) {
    winRows.push({ label: '闪避取消 dodgeCancel', point: action.windows.dodgeCancel, cls: 'dodge' });
  }
  const rulerStep = total > 60 ? 10 : total > 30 ? 5 : total > 14 ? 2 : 1;
  const ruler: number[] = [];
  for (let t = 0; t <= total; t += rulerStep) ruler.push(t);
  if (ruler[ruler.length - 1] !== total) ruler.push(total);

  return (
    <div className="timeline-panel">
      <div className="timeline-head">
        <b>{action.id} · {action.category}</b>
        <span className="total">{total} ticks · {((total / 60) * 1000).toFixed(0)} ms</span>
      </div>
      <div className="timeline-ruler">
        {ruler.map((t) => (
          <span key={t} style={{ left: `${pct(t)}%` }}>{t}</span>
        ))}
      </div>
      <div className="timeline-bar">
        {action.startup > 0 ? (
          <div className="tl-seg startup" style={{ width: `${(action.startup / total) * 100}%` }}>
            前摇 {action.startup}
          </div>
        ) : null}
        {action.active > 0 ? (
          <div className="tl-seg active" style={{ width: `${(action.active / total) * 100}%` }}>
            判定 {action.active}
          </div>
        ) : null}
        {action.recovery > 0 ? (
          <div className="tl-seg recovery" style={{ width: `${(action.recovery / total) * 100}%` }}>
            收招 {action.recovery}
          </div>
        ) : null}
        {action.hitTicks.map((ht, i) => (
          <div key={i} className="timeline-hit" style={{ left: `${pct(ht)}%` }} title={`hitTick ${ht}`} />
        ))}
      </div>
      <div style={{ marginTop: 9 }}>
        {winRows.length === 0 ? (
          <div className="tiny">此动作没有特殊窗口（chain / feint / armor / iframes / guardOpen / dodgeCancel）。</div>
        ) : (
          winRows.map((r) => (
            <div className="win-row" key={r.label}>
              <div className="win-label">{r.label}</div>
              <div className="win-track">
                {ruler.map((t) => (
                  <span key={t} className="tickline" style={{ left: `${pct(t)}%` }} />
                ))}
                {r.range ? (
                  <div
                    className={`win-fill ${r.cls}`}
                    style={{
                      left: `${pct(r.range[0])}%`,
                      width: `${Math.max(1.2, ((r.range[1] - r.range[0] + 1) / total) * 100)}%`,
                    }}
                  />
                ) : null}
                {r.point != null ? (
                  <div
                    className="win-point"
                    style={{
                      left: `${pct(r.point)}%`,
                      background: r.cls === 'guard' ? '#f0a24b' : '#f0685e',
                    }}
                  />
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        <span className="badge">hitTicks {action.hitTicks.join(', ') || '—'}</span>
        {action.tags.map((t) => (
          <span className="badge" key={t}>{t}</span>
        ))}
        <span className="badge">cues {action.cues.length}</span>
      </div>
    </div>
  );
}

export function CombatEditor() {
  const doc = useEditor((s) => s.doc);
  const update = useEditor((s) => s.update);
  const setPieTarget = useEditor((s) => s.setPieTarget);
  const kitIds = useMemo(() => Object.keys(doc.kits), [doc.kits]);
  const [kitId, setKitId] = useState(kitIds[0] ?? 'longsword');
  const kit: WeaponKitDef | undefined = doc.kits[kitId] ?? doc.kits[kitIds[0] ?? ''];
  const [sel, setSel] = useState<CombatSel | null>(() => {
    const k = doc.kits[kitIds[0] ?? ''];
    const firstAction = k?.actions[0];
    return firstAction ? { type: 'action', id: firstAction.id } : null;
  });

  useEffect(() => {
    setPieTarget('training');
  }, [setPieTarget]);

  useEffect(() => {
    if (!sel) return;
    if (!kit) return;
    if (sel.type === 'action' && !kit.actions.some((a) => a.id === sel.id)) {
      setSel(kit.actions[0] ? { type: 'action', id: kit.actions[0].id } : null);
    } else if (sel.type === 'ability' && !kit.abilities.some((a) => a.id === sel.id)) {
      setSel(kit.abilities[0] ? { type: 'ability', id: kit.abilities[0].id } : null);
    } else if (sel.type === 'chain' && (sel.id < 0 || sel.id >= kit.chains.length)) {
      setSel(kit.chains[0] ? { type: 'chain', id: 0 } : null);
    } else if (sel.type === 'armor' && !doc.armors[sel.id]) {
      setSel(kit.actions[0] ? { type: 'action', id: kit.actions[0].id } : null);
    }
  }, [kit, sel, doc.armors]);

  const issues = useMemo(() => computeValidation(doc).filter((i) => i.mode === 'combat'), [doc]);
  const selectedAction = kit && sel?.type === 'action' ? kit.actions.find((a) => a.id === sel.id) ?? null : null;
  const selectedAbility = kit && sel?.type === 'ability' ? kit.abilities.find((a) => a.id === sel.id) ?? null : null;
  const selectedChain = kit && sel?.type === 'chain' ? kit.chains[sel.id] ?? null : null;
  const selectedArmor = sel?.type === 'armor' ? doc.armors[sel.id] ?? null : null;

  const switchKit = (id: string): void => {
    setKitId(id);
    const k = doc.kits[id];
    setSel(k?.actions[0] ? { type: 'action', id: k.actions[0].id } : null);
  };

  const patchKit = (label: string, fn: (k: any) => void): void => {
    if (!kit) return;
    update(label, (d) => {
      const k = d.kits[kitId];
      if (k) fn(k);
    });
  };

  const patchAction = (label: string, fn: (a: any) => void): void => {
    if (!selectedAction) return;
    patchKit(label, (k) => {
      const a = k.actions.find((x: any) => x.id === selectedAction.id);
      if (a) fn(a);
    });
  };

  const patchAbility = (label: string, fn: (a: any) => void): void => {
    if (!selectedAbility) return;
    patchKit(label, (k) => {
      const a = k.abilities.find((x: any) => x.id === selectedAbility.id);
      if (a) fn(a);
    });
  };

  const patchChain = (label: string, fn: (c: any) => void): void => {
    if (!selectedChain || !sel || sel.type !== 'chain') return;
    patchKit(label, (k) => {
      const c = k.chains[sel.id];
      if (c) fn(c);
    });
  };

  const patchParry = (label: string, fn: (p: any) => void): void => {
    patchKit(label, (k) => fn(k.parry));
  };

  const patchArmor = (id: string, label: string, fn: (a: any) => void): void => {
    update(label, (d) => {
      const a = d.armors[id];
      if (a) fn(a);
    });
  };

  const addChain = (): void => {
    if (!kit) return;
    const from = kit.abilities.find((a) => a.input === 'light')?.id ?? kit.abilities[0]?.id ?? '';
    const to = kit.abilities.find((a) => a.id !== from)?.id ?? from;
    const idx = kit.chains.length;
    patchKit('添加连招', (k) => {
      k.chains.push({ from, input: 'light', to, startupBonus: 2, damageMul: 1 });
    });
    setSel({ type: 'chain', id: idx });
  };

  const removeChain = (idx: number): void => {
    patchKit('删除连招', (k) => {
      k.chains.splice(idx, 1);
    });
    setSel(kit?.chains[0] && kit.chains.length > 1 ? { type: 'chain', id: 0 } : kit?.actions[0] ? { type: 'action', id: kit.actions[0].id } : null);
  };

  const selectedJson = (
    selectedAction ??
    selectedAbility ??
    selectedChain ??
    (sel?.type === 'parry' ? kit?.parry : null) ??
    selectedArmor ??
    null
  );

  return (
    <div className="workbench">
      <div className="col">
        <div className="col-head">
          <h3>Weapon Kits</h3>
          <span className="sub">{kitIds.length} 武器</span>
        </div>
        <div className="pad-sm">
          {kitIds.map((id) => (
            <button
              key={id}
              className={`list-item ${id === kitId && sel?.type !== 'armor' ? 'active' : ''}`}
              onClick={() => switchKit(id)}
            >
              <span>
                <b>{doc.kits[id]?.name ?? id}</b>
                <span className="sub">{id}</span>
              </span>
              <span className="meta">{doc.kits[id]?.actions.length ?? 0}a</span>
            </button>
          ))}
        </div>
        <div className="divider" />
        <div className="pad-sm">
          <div className="section-title">
            <span>动作 Actions · {kit?.id}</span>
          </div>
          {kit?.actions.map((a) => (
            <button
              key={a.id}
              className={`list-item ${sel?.type === 'action' && sel.id === a.id ? 'active' : ''}`}
              onClick={() => setSel({ type: 'action', id: a.id })}
            >
              <span>
                {a.id}
                <span className="sub">{a.category} · hit {a.hitTicks.join('/') || '—'}</span>
              </span>
              <span className="meta">{a.startup + a.active + a.recovery}t</span>
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 12 }}>
            <span>能力 Abilities</span>
          </div>
          {kit?.abilities.map((a) => (
            <button
              key={a.id}
              className={`list-item ${sel?.type === 'ability' && sel.id === a.id ? 'active' : ''}`}
              onClick={() => setSel({ type: 'ability', id: a.id })}
            >
              <span>
                {a.id}
                <span className="sub">{a.input} · → {a.action}</span>
              </span>
              <span className="meta">{a.cost}st</span>
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 12 }}>
            <span>连招 Chains</span>
            <button className="btn small" onClick={addChain}>+ 添加</button>
          </div>
          {kit?.chains.map((c, idx) => (
            <button
              key={`${c.from}-${c.to}-${idx}`}
              className={`list-item ${sel?.type === 'chain' && sel.id === idx ? 'active' : ''}`}
              onClick={() => setSel({ type: 'chain', id: idx })}
            >
              <span>
                {c.from} → {c.to}
                <span className="sub">{c.input} · +{c.startupBonus}t · ×{c.damageMul}</span>
              </span>
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 12 }}>
            <span>弹反 Parry</span>
          </div>
          <button
            className={`list-item ${sel?.type === 'parry' ? 'active' : ''}`}
            onClick={() => setSel({ type: 'parry', id: 'parry' })}
          >
            <span>
              弹反规则
              <span className="sub">detect {kit?.parry.detectPreTicks}t · state {kit?.parry.stateTicks}t</span>
            </span>
          </button>
          <div className="section-title" style={{ marginTop: 12 }}>
            <span>护甲 Armors</span>
          </div>
          {Object.entries(doc.armors).map(([id, a]) => (
            <button
              key={id}
              className={`list-item ${sel?.type === 'armor' && sel.id === id ? 'active' : ''}`}
              onClick={() => setSel({ type: 'armor', id })}
            >
              <span>
                {a.name}
                <span className="sub">{id}</span>
              </span>
              <span className="meta">躯干 {a.regions.torso.blunt.toFixed(2)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="col center">
        <div className="mode-desc">
          <b>战斗编辑器</b>：这里的数据直接驱动 60Hz 战斗模拟。动作时间轴以 tick（1/60 s）为单位——蓝=前摇，红=判定，灰=收招，金色竖线=hitTick。修改后校验通过即可保存，并通过顶栏「试玩」在训练场加载。
        </div>
        <div className="pad">
          {selectedAction && kit ? (
            <>
              <ActionTimeline action={selectedAction} />
              <Section title="时间轴与判定">
                <div className="grid3">
                  <NumField label="前摇 startup" value={selectedAction.startup} min={0} onChange={(v) => patchAction('修改前摇', (a) => (a.startup = v))} />
                  <NumField label="判定 active" value={selectedAction.active} min={0} onChange={(v) => patchAction('修改判定长度', (a) => (a.active = v))} />
                  <NumField label="收招 recovery" value={selectedAction.recovery} min={0} onChange={(v) => patchAction('修改收招', (a) => (a.recovery = v))} />
                </div>
                <div className="grid2">
                  <SelectField
                    label="类别 category"
                    value={selectedAction.category}
                    options={[
                      { value: 'attack', label: 'attack 攻击' },
                      { value: 'guardBreak', label: 'guardBreak 破防' },
                      { value: 'dodge', label: 'dodge 闪避' },
                    ]}
                    onChange={(v) => patchAction('修改动作类别', (a) => (a.category = v))}
                  />
                  <HitTicksField
                    value={selectedAction.hitTicks}
                    onChange={(v) => patchAction('修改 hitTicks', (a) => (a.hitTicks = v))}
                  />
                </div>
              </Section>
              {selectedAction.damage ? (
                <Section title="伤害 Damage">
                  <div className="grid3">
                    <NumField label="伤害量" value={selectedAction.damage.amount} min={0} onChange={(v) => patchAction('修改伤害量', (a) => (a.damage.amount = v))} />
                    <SelectField
                      label="伤害类型"
                      value={selectedAction.damage.type}
                      options={[
                        { value: 'slash', label: 'slash 斩击' },
                        { value: 'pierce', label: 'pierce 刺击' },
                        { value: 'blunt', label: 'blunt 钝击' },
                      ]}
                      onChange={(v) => patchAction('修改伤害类型', (a) => (a.damage.type = v))}
                    />
                    <SelectField
                      label="命中区域 region"
                      value={selectedAction.damage.region}
                      options={[
                        { value: 'head', label: 'head 头部' },
                        { value: 'torso', label: 'torso 躯干' },
                        { value: 'arms', label: 'arms 手臂' },
                        { value: 'legs', label: 'legs 腿部' },
                      ]}
                      onChange={(v) => patchAction('修改命中区域', (a) => (a.damage.region = v))}
                    />
                  </div>
                </Section>
              ) : (
                <Section title="伤害 Damage">
                  <div className="tiny">此动作没有 damage 配置（破防或闪避动作）。</div>
                </Section>
              )}
              {selectedAction.guard ? (
                <Section title="防御交互 Guard">
                  <div className="row wrap" style={{ marginBottom: 8 }}>
                    <CheckField label="可弹反 parryable" checked={selectedAction.guard.parryable} onChange={(v) => patchAction('修改 parryable', (a) => (a.guard.parryable = v))} />
                    <CheckField label="可格挡 blockable" checked={selectedAction.guard.blockable} onChange={(v) => patchAction('修改 blockable', (a) => (a.guard.blockable = v))} />
                  </div>
                  <div className="grid2">
                    <NumField label="格挡体力消耗" value={selectedAction.guard.blockStaminaCost} min={0} onChange={(v) => patchAction('修改格挡体力消耗', (a) => (a.guard.blockStaminaCost = v))} />
                    <NumField label="削韧比例 chipRatio" value={selectedAction.guard.chipRatio} min={0} max={1} step={0.05} onChange={(v) => patchAction('修改 chipRatio', (a) => (a.guard.chipRatio = v))} />
                  </div>
                </Section>
              ) : null}
              {selectedAction.hitShape ? (
                <Section title="命中形状与硬直">
                  <div className="grid4">
                    <NumField label="范围 range" value={selectedAction.hitShape.range} step={0.1} min={0} onChange={(v) => patchAction('修改攻击范围', (a) => (a.hitShape.range = v))} />
                    <NumField label="角度 arcDeg" value={selectedAction.hitShape.arcDeg} step={5} min={10} max={360} onChange={(v) => patchAction('修改攻击角度', (a) => (a.hitShape.arcDeg = v))} />
                    <NumField label="命中硬直 hitStun" value={selectedAction.hitStunTicks} min={0} onChange={(v) => patchAction('修改命中硬直', (a) => (a.hitStunTicks = v))} />
                    <NumField label="格挡硬直 blockStun" value={selectedAction.blockStunTicks} min={0} onChange={(v) => patchAction('修改格挡硬直', (a) => (a.blockStunTicks = v))} />
                  </div>
                  <div className="grid2">
                    <NumField label="命中击退 knockback" value={selectedAction.knockback} step={0.05} min={0} onChange={(v) => patchAction('修改命中击退', (a) => (a.knockback = v))} />
                    <NumField label="格挡击退 blockPushback" value={selectedAction.blockPushback} step={0.05} min={0} onChange={(v) => patchAction('修改格挡击退', (a) => (a.blockPushback = v))} />
                  </div>
                </Section>
              ) : null}
              <Section title="动作窗口 Windows">
                <div className="grid2">
                  <PairField label="连招窗口 chain" value={selectedAction.windows.chain} onChange={(v) => patchAction('修改连招窗口', (a) => (a.windows.chain = v))} />
                  <PairField label="佯攻窗口 feint" value={selectedAction.windows.feint} onChange={(v) => patchAction('修改佯攻窗口', (a) => (a.windows.feint = v))} />
                  <PairField label="霸体窗口 armor" value={selectedAction.windows.armor} onChange={(v) => patchAction('修改霸体窗口', (a) => (a.windows.armor = v))} />
                  <PairField label="无敌帧 iframes" value={selectedAction.windows.iframes} onChange={(v) => patchAction('修改无敌帧', (a) => (a.windows.iframes = v))} />
                  <OptNum label="闪避取消起点 dodgeCancel" value={selectedAction.windows.dodgeCancel} onChange={(v) => patchAction('修改闪避取消', (a) => (a.windows.dodgeCancel = v))} />
                  <OptNum label="恢复段可格挡 guardOpen" value={selectedAction.windows.guardOpen} onChange={(v) => patchAction('修改可格挡起点', (a) => (a.windows.guardOpen = v))} />
                </div>
              </Section>
              <Section
                title="命中修正 Warp"
                extra={
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={!!selectedAction.warp}
                      onChange={(e) =>
                        patchAction('切换 warp', (a) => {
                          a.warp = e.target.checked
                            ? { maxCastDistance: 3.2, maxMove: 1.2, preferredGap: 1.9, maxAngleDeg: 70, ticks: 12 }
                            : undefined;
                        })
                      }
                    />
                    启用
                  </label>
                }
              >
                {selectedAction.warp ? (
                  <>
                    <div className="grid3">
                      <NumField label="最大施放距离" value={selectedAction.warp.maxCastDistance} step={0.1} onChange={(v) => patchAction('修改 warp', (a) => (a.warp.maxCastDistance = v))} />
                      <NumField label="最大前冲 maxMove" value={selectedAction.warp.maxMove} step={0.1} onChange={(v) => patchAction('修改 warp', (a) => (a.warp.maxMove = v))} />
                      <NumField label="理想间距 preferredGap" value={selectedAction.warp.preferredGap} step={0.1} onChange={(v) => patchAction('修改 warp', (a) => (a.warp.preferredGap = v))} />
                    </div>
                    <div className="grid2">
                      <NumField label="最大转向角 maxAngleDeg" value={selectedAction.warp.maxAngleDeg} step={5} onChange={(v) => patchAction('修改 warp', (a) => (a.warp.maxAngleDeg = v))} />
                      <NumField label="持续 ticks" value={selectedAction.warp.ticks} min={1} onChange={(v) => patchAction('修改 warp', (a) => (a.warp.ticks = v))} />
                    </div>
                  </>
                ) : (
                  <div className="tiny">关闭时，动作不会在出手时向锁定目标修正朝向或缩短间距。</div>
                )}
              </Section>
              {selectedAction.category === 'dodge' || selectedAction.dodge ? (
                <Section title="闪避参数 Dodge">
                  {selectedAction.dodge ? (
                    <div className="grid2">
                      <NumField label="位移距离 distance" value={selectedAction.dodge.distance} step={0.1} min={0} onChange={(v) => patchAction('修改闪避距离', (a) => (a.dodge.distance = v))} />
                      <NumField label="位移持续 moveTicks" value={selectedAction.dodge.moveTicks} min={1} onChange={(v) => patchAction('修改闪避位移时长', (a) => (a.dodge.moveTicks = v))} />
                    </div>
                  ) : (
                    <button className="btn small" onClick={() => patchAction('添加闪避参数', (a) => (a.dodge = { distance: 3, moveTicks: 14 }))}>
                      + 添加 dodge 参数
                    </button>
                  )}
                </Section>
              ) : null}
              {selectedAction.category === 'guardBreak' || selectedAction.guardBreak ? (
                <Section title="破防参数 Guard Break">
                  {selectedAction.guardBreak ? (
                    <>
                      <div className="grid2">
                        <NumField label="体力伤害 staminaDamage" value={selectedAction.guardBreak.staminaDamage} min={0} onChange={(v) => patchAction('修改破防体力伤害', (a) => (a.guardBreak.staminaDamage = v))} />
                        <NumField label="破防时长 guardBrokenTicks" value={selectedAction.guardBreak.guardBrokenTicks} min={0} onChange={(v) => patchAction('修改破防时长', (a) => (a.guardBreak.guardBrokenTicks = v))} />
                      </div>
                      <div className="grid2">
                        <NumField label="非防御失衡 staggerTicks" value={selectedAction.guardBreak.staggerTicks} min={0} onChange={(v) => patchAction('修改破防失衡', (a) => (a.guardBreak.staggerTicks = v))} />
                        <NumField label="推开 pushback" value={selectedAction.guardBreak.pushback} step={0.05} min={0} onChange={(v) => patchAction('修改破防推开', (a) => (a.guardBreak.pushback = v))} />
                      </div>
                    </>
                  ) : (
                    <button className="btn small" onClick={() => patchAction('添加破防参数', (a) => (a.guardBreak = { staminaDamage: 18, guardBrokenTicks: 42, staggerTicks: 20, pushback: 0.35 }))}>
                      + 添加 guardBreak 参数
                    </button>
                  )}
                </Section>
              ) : null}
              <Section title="提示 Cues（只读）">
                <div className="row wrap">
                  {selectedAction.cues.length === 0 ? <span className="tiny">无 cue 标记</span> : selectedAction.cues.map((c, i) => (
                    <span className="badge" key={i}>t{c.tick} · {c.key}</span>
                  ))}
                </div>
              </Section>
            </>
          ) : selectedAbility && kit ? (
            <>
              <Section title={`能力 ${selectedAbility.id}`}>
                <TextField label="ID（只读）" value={selectedAbility.id} onChange={() => {}} mono />
                <div className="grid2">
                  <SelectField
                    label="输入 input"
                    value={selectedAbility.input}
                    options={[
                      { value: 'light', label: 'light 左键' },
                      { value: 'heavy', label: 'heavy 右键' },
                      { value: 'guardBreak', label: 'guardBreak F' },
                      { value: 'dodge', label: 'dodge 空格' },
                    ]}
                    onChange={(v) => patchAbility('修改能力输入', (a) => (a.input = v))}
                  />
                  <SelectField
                    label="动作 action"
                    value={selectedAbility.action}
                    options={kit.actions.map((a) => ({ value: a.id, label: `${a.id} (${a.category})` }))}
                    onChange={(v) => patchAbility('修改能力动作', (a) => (a.action = v))}
                  />
                </div>
                <div className="grid2">
                  <NumField label="体力消耗 cost" value={selectedAbility.cost} min={0} onChange={(v) => patchAbility('修改能力体力消耗', (a) => (a.cost = v))} />
                  <NumField label="冷却 cooldownTicks" value={selectedAbility.cooldownTicks} min={0} onChange={(v) => patchAbility('修改能力冷却', (a) => (a.cooldownTicks = v))} />
                </div>
                <div className="row wrap">
                  <span className="badge">lanes {selectedAbility.allowedLanes === 'any' ? 'any' : selectedAbility.allowedLanes.join(', ')}</span>
                  {selectedAbility.tags.map((t) => (
                    <span className="badge" key={t}>{t}</span>
                  ))}
                </div>
                <div className="tiny" style={{ marginTop: 8 }}>
                  能力是输入映射：input（左/右键或功能键）→ action。注：左右侧共用 lane 镜像，所以 light_side 的 allowedLanes 通常是 ['left','right']。
                </div>
              </Section>
            </>
          ) : selectedChain && kit ? (
            <Section title={`连招 #${sel?.type === 'chain' ? sel.id : 0}`}>
              <div className="grid2">
                <SelectField
                  label="起手 from"
                  value={selectedChain.from}
                  options={kit.abilities.map((a) => ({ value: a.id, label: `${a.id} (${a.input})` }))}
                  onChange={(v) => patchChain('修改连招起手', (c) => (c.from = v))}
                />
                <SelectField
                  label="输入 input"
                  value={selectedChain.input}
                  options={[
                    { value: 'light', label: 'light 左键' },
                    { value: 'heavy', label: 'heavy 右键' },
                  ]}
                  onChange={(v) => patchChain('修改连招输入', (c) => (c.input = v))}
                />
                <SelectField
                  label="接续 to"
                  value={selectedChain.to}
                  options={kit.abilities.map((a) => ({ value: a.id, label: `${a.id} (${a.input})` }))}
                  onChange={(v) => patchChain('修改连招接续', (c) => (c.to = v))}
                />
                <NumField label="跳过前摇 startupBonus" value={selectedChain.startupBonus} min={0} onChange={(v) => patchChain('修改连招 startupBonus', (c) => (c.startupBonus = v))} />
              </div>
              <NumField label="伤害倍率 damageMul" value={selectedChain.damageMul} step={0.05} min={0.1} onChange={(v) => patchChain('修改连招伤害倍率', (c) => (c.damageMul = v))} />
              <div className="tiny" style={{ marginBottom: 10 }}>
                当起手动作处于 chain 窗口且玩家按下 input 时触发，接续动作会跳过 startupBonus 个前摇 tick，并以 damageMul 计算伤害。校验会检查起手/接续是否存在、startupBonus 是否跳过首个 hitTick。
              </div>
              <button className="btn danger" onClick={() => sel?.type === 'chain' && removeChain(sel.id)}>删除此连招</button>
            </Section>
          ) : sel?.type === 'parry' && kit ? (
            <Section title={`弹反规则 · ${kit.name}`}>
              <div className="grid2">
                <NumField label="预判窗口 detectPreTicks" value={kit.parry.detectPreTicks} min={0} onChange={(v) => patchParry('修改弹反预判', (p) => (p.detectPreTicks = v))} hint="命中前 N tick 内右键转弹反" />
                <NumField label="架势时长 stateTicks" value={kit.parry.stateTicks} min={1} onChange={(v) => patchParry('修改弹反架势时长', (p) => (p.stateTicks = v))} />
                <NumField label="空挥收招 recoveryTicks" value={kit.parry.recoveryTicks} min={0} onChange={(v) => patchParry('修改弹反空挥', (p) => (p.recoveryTicks = v))} />
                <NumField label="空挥扣体力 whiffStaminaCost" value={kit.parry.whiffStaminaCost} min={0} onChange={(v) => patchParry('修改弹反空挥体力', (p) => (p.whiffStaminaCost = v))} />
                <NumField label="成功返还体力 successStaminaRefund" value={kit.parry.successStaminaRefund} min={0} onChange={(v) => patchParry('修改弹反返还', (p) => (p.successStaminaRefund = v))} />
                <NumField label="反击窗口 riposteTicks" value={kit.parry.riposteTicks} min={0} onChange={(v) => patchParry('修改反击窗口', (p) => (p.riposteTicks = v))} />
                <NumField label="攻方硬直 attackerStunTicks" value={kit.parry.attackerStunTicks} min={0} onChange={(v) => patchParry('修改被弹反硬直', (p) => (p.attackerStunTicks = v))} />
              </div>
              <div className="tiny">
                弹反是被动格挡之外的高风险选项：敌方攻击将在 detectPreTicks 内命中且架势匹配时，按右键（heavy 输入）会被拦截为弹反。空挥触发 recoveryTicks 硬直并扣体力；成功后返还体力并开启反击窗口。
              </div>
            </Section>
          ) : selectedArmor ? (
            <>
              <Section title={`护甲 · ${selectedArmor.name}`}>
                <div className="grid2">
                  <TextField label="ID（只读）" value={selectedArmor.id} onChange={() => {}} mono />
                  <TextField label="名称" value={selectedArmor.name} onChange={(v) => patchArmor(selectedArmor.id, '修改护甲名称', (a) => (a.name = v))} />
                </div>
                <div className="tiny" style={{ marginBottom: 8 }}>
                  乘数直接乘在招式伤害上，按命中区域（行）与伤害类型（列）分别生效。斩击乘数 ≥ 0.85 时命中会叠加流血（规则集配置）。
                </div>
                <table className="table">
                  <thead>
                    <tr>
                      <th>区域 region</th>
                      <th>斩击 slash</th>
                      <th>刺击 pierce</th>
                      <th>钝击 blunt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['head', 'torso', 'arms', 'legs'] as const).map((region) => (
                      <tr key={region}>
                        <td><b>{region}</b></td>
                        {(['slash', 'pierce', 'blunt'] as const).map((dmg) => (
                          <td key={dmg}>
                            <InlineNum
                              value={selectedArmor.regions[region][dmg]}
                              step={0.05}
                              min={0}
                              onChange={(v) => patchArmor(selectedArmor.id, '修改护甲减伤', (a) => (a.regions[region][dmg] = v))}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>
              <ArmorBarPreview armor={selectedArmor} />
            </>
          ) : (
            <div className="empty">从左侧选择一个动作、能力、连招、弹反或护甲进行编辑。</div>
          )}
        </div>
      </div>

      <div className="col right">
        <div className="col-head">
          <h3>Inspector</h3>
          <span className="sub">Combat</span>
        </div>
        <div className="pad">
          {kit ? (
            <Section title={`当前武器 · ${kit.name}`}>
              <TextField
                label="武器名称"
                value={kit.name}
                onChange={(v) =>
                  patchKit('修改武器名称', (k) => {
                    k.name = v;
                  })
                }
              />
              <div className="kv">
                <span className="k">kit id</span><span className="v mono">{kit.id}</span>
                <span className="k">actions</span><span className="v">{kit.actions.length}</span>
                <span className="k">abilities</span><span className="v">{kit.abilities.length}</span>
                <span className="k">chains</span><span className="v">{kit.chains.length}</span>
                <span className="k">弹反预判</span><span className="v">{kit.parry.detectPreTicks} ticks</span>
                <span className="k">空挥收招</span><span className="v">{kit.parry.recoveryTicks} ticks</span>
              </div>
              <div className="inspector-note">动作的左右侧共用 lane 镜像（allowedLanes=['left','right']）；上段动作为 ['top']。</div>
            </Section>
          ) : null}
          <Section title="校验结果">
            {issues.length === 0 ? (
              <div className="ok-text">战斗数据校验通过。</div>
            ) : (
              issues.slice(0, 14).map((i, n) => (
                <div key={n} className={i.level === 'error' ? 'err-text' : 'warn-text'} style={{ marginBottom: 4 }}>
                  • {i.message}
                </div>
              ))
            )}
            {issues.length > 14 ? <div className="tiny">…另有 {issues.length - 14} 条，见底部校验面板。</div> : null}
          </Section>
          <Section title="试玩">
            <div className="tiny" style={{ marginBottom: 8 }}>
              保存后点击顶栏「试玩 ▶」会在训练场（木桩）以 <b>当前编辑内容</b> 加载；训练场面板可切换到陪练 AI。
            </div>
            <button className="btn" onClick={() => setPieTarget('training')}>目标已设为：训练场</button>
          </Section>
          <Section title="当前对象 JSON">
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 9,
                background: '#0b1018',
                border: '1px solid var(--line)',
                fontSize: 10.5,
                lineHeight: 1.5,
                maxHeight: 260,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: '#b8c4d8',
              }}
            >
              {JSON.stringify(selectedJson, null, 2)}
            </pre>
          </Section>
        </div>
      </div>
    </div>
  );
}

function HitTicksField(props: { value: readonly number[]; onChange: (v: number[]) => void }) {
  const [text, setText] = useState(props.value.join(', '));
  useEffect(() => setText(props.value.join(', ')), [props.value]);
  const commit = () => {
    const parts = text
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
      setText(props.value.join(', '));
      return;
    }
    props.onChange(parts.map((n) => Math.floor(n)));
    setText(parts.map((n) => Math.floor(n)).join(', '));
  };
  return (
    <label className="field">
      <span>hitTicks（逗号分隔）</span>
      <input
        type="text"
        className="mono"
        value={text}
        placeholder="例如 10 或 6, 24"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function ArmorBarPreview({ armor }: { armor: ArmorProfile }) {
  const regions = ['head', 'torso', 'arms', 'legs'] as const;
  const types = ['slash', 'pierce', 'blunt'] as const;
  return (
    <Section title="减伤矩阵预览">
      <div style={{ display: 'grid', gap: 6 }}>
        {regions.map((r) => (
          <div key={r} className="row">
            <span className="tiny" style={{ width: 42 }}>{r}</span>
            {types.map((t) => {
              const v = armor.regions[r][t];
              const col = t === 'slash' ? '#e0544a' : t === 'pierce' ? '#5aa9ff' : '#d6ab5b';
              return (
                <div key={t} style={{ flex: 1 }}>
                  <div style={{ height: 6, background: '#1a2230', position: 'relative' }}>
                    <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, v * 60)}%`, background: col, opacity: 0.8 }} />
                  </div>
                  <div className="tiny" style={{ marginTop: 2 }}>{t} ×{v.toFixed(2)}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Section>
  );
}
