import { useEffect, useState } from 'react';
import { STORAGE_KEYS, computeValidation, useEditor, type EditorMode } from './store.ts';
import { NumField, Section } from './widgets.tsx';

const LAW_SUMMARY: { domain: string; name: string; hint: string }[] = [
  { domain: 'org', name: '时序之律', hint: '逻辑门、状态机与时钟 — 钟楼地窖符文闸' },
  { domain: 'os', name: '调度之律', hint: '等待图、死锁与最小释放集 — 七锁回廊' },
  { domain: 'net', name: '传递之律', hint: '停等式 ARQ、超时、去重、期限 — 山脊烽火台' },
  { domain: 'dsa', name: '索引之律', hint: '图、树与缓存替换 — 仓廪手记 · 卷三' },
  { domain: 'ml', name: '归纳之律', hint: '从样本到泛化 — 后续书库谜题' },
  { domain: 'rl', name: '试炼之律', hint: '奖励、策略与训练 — 后续习律傀儡' },
  { domain: 'llm', name: '言灵之律', hint: '上下文、预测与幻觉 — 多舌圣像的耳朵' },
];

export function AssetsEditor() {
  const doc = useEditor((s) => s.doc);
  const update = useEditor((s) => s.update);
  const setMode = useEditor((s) => s.setMode);
  const save = useEditor((s) => s.save);
  const loadSaved = useEditor((s) => s.loadSaved);
  const resetDefaults = useEditor((s) => s.resetDefaults);
  const setStatusNote = useEditor((s) => s.setStatusNote);
  const [quality, setQuality] = useState<'auto' | 'low'>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) ?? '{}');
      return s.quality === 'low' ? 'low' : 'auto';
    } catch {
      return 'auto';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ quality }));
    } catch {
      /* ignore */
    }
  }, [quality]);

  const issues = computeValidation(doc);
  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.filter((i) => i.level === 'warning').length;
  const cards: { label: string; num: number; hint: string; mode: EditorMode }[] = [
    { label: '武器 Kits', num: Object.keys(doc.kits).length, hint: '动作 / 能力 / 连招 / 弹反', mode: 'combat' },
    { label: '护甲 Armors', num: Object.keys(doc.armors).length, hint: '四部位 × 三伤害类型', mode: 'combat' },
    { label: '地点 POIs', num: doc.layout.pois.length, hint: '建筑、道路、碰撞与地图卡片', mode: 'world' },
    { label: '交互点', num: doc.layout.interactables.length, hint: 'E 键互动的入口', mode: 'world' },
    { label: '手稿 Docs', num: doc.lore.docs.length, hint: '双层文本的中世纪正文', mode: 'lore' },
    { label: '学士批注 Codex', num: doc.lore.codex.length, hint: '由手稿解锁的现代解释', mode: 'lore' },
    { label: '概念 Concepts', num: doc.lore.concepts.length, hint: '七律知识图谱的节点', mode: 'lore' },
    { label: '知识机关', num: 3, hint: '逻辑门 / 死锁 / ARQ', mode: 'lore' },
  ];

  return (
    <div className="workbench dual" style={{ gridTemplateColumns: '280px minmax(0, 1fr)' }}>
      <div className="col">
        <div className="col-head">
          <h3>Project Overview</h3>
          <span className="sub">织境边陲</span>
        </div>
        <div className="pad">
          <Section title="项目健康">
            <div className="kv">
              <span className="k">校验错误</span><span className={`v ${errors ? 'err-text' : 'ok-text'}`}>{errors}</span>
              <span className="k">警告</span><span className={`v ${warnings ? 'warn-text' : 'ok-text'}`}>{warnings}</span>
              <span className="k">世界半径</span><span className="v">{doc.layout.radius} m</span>
              <span className="k">出生点</span><span className="v">({doc.layout.playerStart.x}, {doc.layout.playerStart.z})</span>
              <span className="k">本地覆盖</span><span className="v mono">kcd.editor.*</span>
            </div>
          </Section>
          <Section title="快速跳转">
            <button className="btn" style={{ width: '100%', marginBottom: 6 }} onClick={() => setMode('world')}>World · 场景与 POI</button>
            <button className="btn" style={{ width: '100%', marginBottom: 6 }} onClick={() => setMode('combat')}>Combat · 动作与时间轴</button>
            <button className="btn" style={{ width: '100%', marginBottom: 6 }} onClick={() => setMode('lore')}>Lore &amp; Puzzles · 手稿与机关</button>
          </Section>
          <Section title="本地覆盖数据">
            <div className="tiny" style={{ lineHeight: 1.8 }}>
              <div><span className="mono">kcd.editor.combat</span> — 武器与护甲</div>
              <div><span className="mono">kcd.editor.world</span> — 世界布局</div>
              <div><span className="mono">kcd.editor.lore</span> — 手稿、Codex、概念</div>
              <div><span className="mono">kcd.editor.puzzles</span> — 三个知识机关</div>
            </div>
            <div className="action-row" style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => {
                const res = save();
                if (res.ok) setStatusNote('已保存到本地覆盖（Assets 面板）。');
              }}>保存覆盖</button>
              <button className="btn" onClick={loadSaved}>载入上次</button>
              <button className="btn danger" onClick={() => {
                if (window.confirm('恢复全部默认内容？当前未保存的编辑将进入撤销栈。')) resetDefaults();
              }}>恢复默认</button>
            </div>
          </Section>
          <Section title="使用说明">
            <div className="tiny" style={{ lineHeight: 1.75 }}>
              1. 在左侧标签切换 World / Combat / Lore &amp; Puzzles 编辑内容。<br />
              2. 顶栏「校验」查看所有错误；底部栏实时显示错误/警告计数。<br />
              3. 顶栏「保存」把校验通过的内容写入 localStorage 覆盖。<br />
              4. 顶栏「试玩 ▶」在新窗口打开游戏（<span className="mono">?fromEditor</span>），游戏会优先读取有效的编辑器覆盖；即使某种数据校验失败，也只回退该部分到默认值。<br />
              5. 「导出 JSON」可备份整个内容包；「导入 JSON」在通过校验后替换当前编辑内容。
            </div>
          </Section>
        </div>
      </div>
      <div className="col center">
        <div className="mode-desc">
          <b>Assets · 资产与世界总览</b>：集中查看当前内容包的规模、世界出生点与 PIE 画质设置。所有资产都是程序化或数据驱动的，没有外部美术/音频文件。
        </div>
        <div className="pad">
          <Section title="内容规模">
            <div className="asset-cards">
              {cards.map((c) => (
                <button
                  key={c.label}
                  className="asset-card"
                  style={{ textAlign: 'left', cursor: 'pointer', color: 'inherit' }}
                  onClick={() => setMode(c.mode)}
                  title="点击跳转到对应编辑器"
                >
                  <h4>{c.label}</h4>
                  <div className="num">{c.num}</div>
                  <p>{c.hint}</p>
                </button>
              ))}
            </div>
          </Section>
          <Section title="世界默认参数">
            <div className="panel pad" style={{ marginBottom: 10 }}>
              <div className="grid3">
                <NumField label="出生点 X" value={doc.layout.playerStart.x} step={0.5} onChange={(v) => update('修改出生点 X', (d) => (d.layout.playerStart.x = v))} />
                <NumField label="出生点 Z" value={doc.layout.playerStart.z} step={0.5} onChange={(v) => update('修改出生点 Z', (d) => (d.layout.playerStart.z = v))} />
                <NumField label="世界半径" value={doc.layout.radius} step={1} min={15} onChange={(v) => update('修改世界半径', (d) => (d.layout.radius = v))} />
              </div>
              <div className="tiny">与 World 模式共享同一份 layout；出生点过远或半径过小会被校验器拦截。</div>
            </div>
          </Section>
          <Section title="PIE 试玩设置">
            <div className="panel pad">
              <div className="row" style={{ marginBottom: 8 }}>
                <span className="muted">画质参数（附加到试玩 URL）：</span>
                <div className="seg">
                  <button className={quality === 'auto' ? 'on' : ''} onClick={() => setQuality('auto')}>auto（自动检测）</button>
                  <button className={quality === 'low' ? 'on' : ''} onClick={() => setQuality('low')}>low（q=low）</button>
                </div>
              </div>
              <div className="tiny">
                试玩 URL 还会附加 <span className="mono">?fromEditor</span> 并根据当前模式附上 <span className="mono">autostart</span>（world→explore，combat→training，机关→gate/locks/beacon）。
              </div>
            </div>
          </Section>
          <Section title="资产清单">
            <div className="grid2">
              <div className="panel pad">
                <div className="section-title"><span>武器 Kits</span></div>
                {Object.entries(doc.kits).map(([id, k]) => (
                  <div key={id} className="row" style={{ justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--line-soft)' }}>
                    <span><b>{k.name}</b> <span className="tiny mono">{id}</span></span>
                    <span className="badge">{k.actions.length} 动作</span>
                  </div>
                ))}
              </div>
              <div className="panel pad">
                <div className="section-title"><span>护甲 Armors</span></div>
                {Object.entries(doc.armors).map(([id, a]) => (
                  <div key={id} className="row" style={{ justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--line-soft)' }}>
                    <span><b>{a.name}</b> <span className="tiny mono">{id}</span></span>
                    <span className="badge">躯干斩 ×{a.regions.torso.slash.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Section>
          <Section title="七印之律 · 世界观速览">
            <div className="asset-cards">
              {LAW_SUMMARY.map((l) => (
                <div className="asset-card" key={l.domain}>
                  <h4>{l.domain} · {l.name}</h4>
                  <p style={{ marginTop: 7 }}>{l.hint}</p>
                </div>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
