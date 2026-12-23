import { useEffect, useMemo, useState } from 'react';
import type { CodexEntry, ConceptDef, LawDomain, LoreDoc } from '../lore/types.ts';
import { computeValidation, useEditor } from './store.ts';
import { CheckField, Section, SelectField, TextAreaField, TextField } from './widgets.tsx';

type LoreSel = { kind: 'doc' | 'codex' | 'concept'; id: string };

const DOMAINS: { value: LawDomain; label: string }[] = [
  { value: 'org', label: 'org · 时序与逻辑' },
  { value: 'os', label: 'os · 调度与死锁' },
  { value: 'net', label: 'net · 传递与 ARQ' },
  { value: 'dsa', label: 'dsa · 结构与索引' },
  { value: 'ml', label: 'ml · 归纳与泛化' },
  { value: 'rl', label: 'rl · 试炼与奖惩' },
  { value: 'llm', label: 'llm · 言灵与上下文' },
];

function splitIds(v: string): string[] {
  return v
    .split(/[,\n，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function LoreEditor() {
  const doc = useEditor((s) => s.doc);
  const update = useEditor((s) => s.update);
  const setPieTarget = useEditor((s) => s.setPieTarget);
  const lore = doc.lore;
  const puzzleIds = useMemo(
    () => [doc.puzzles.logicGate.id, doc.puzzles.deadlockCloister.id, doc.puzzles.beaconProtocol.id],
    [doc.puzzles],
  );
  const [sel, setSel] = useState<LoreSel | null>(() =>
    lore.docs[0] ? { kind: 'doc', id: lore.docs[0].id } : null,
  );

  useEffect(() => {
    setPieTarget('explore');
  }, [setPieTarget]);

  useEffect(() => {
    if (!sel) return;
    if (sel.kind === 'doc' && !lore.docs.some((d) => d.id === sel.id)) {
      setSel(lore.docs[0] ? { kind: 'doc', id: lore.docs[0].id } : lore.codex[0] ? { kind: 'codex', id: lore.codex[0].id } : null);
    } else if (sel.kind === 'codex' && !lore.codex.some((c) => c.id === sel.id)) {
      setSel(lore.codex[0] ? { kind: 'codex', id: lore.codex[0].id } : lore.docs[0] ? { kind: 'doc', id: lore.docs[0].id } : null);
    } else if (sel.kind === 'concept' && !lore.concepts.some((c) => c.id === sel.id)) {
      setSel(lore.concepts[0] ? { kind: 'concept', id: lore.concepts[0].id } : null);
    }
  }, [lore, sel]);

  const issues = useMemo(() => computeValidation(doc).filter((i) => i.mode === 'lore'), [doc]);
  const selectedDoc = sel?.kind === 'doc' ? lore.docs.find((d) => d.id === sel.id) ?? null : null;
  const selectedCodex = sel?.kind === 'codex' ? lore.codex.find((c) => c.id === sel.id) ?? null : null;
  const selectedConcept = sel?.kind === 'concept' ? lore.concepts.find((c) => c.id === sel.id) ?? null : null;
  const conceptMap = useMemo(() => new Map(lore.concepts.map((c) => [c.id, c])), [lore.concepts]);
  const codexMap = useMemo(() => new Map(lore.codex.map((c) => [c.id, c])), [lore.codex]);

  const patchDoc = (label: string, fn: (d: any) => void): void => {
    if (!selectedDoc) return;
    update(label, (d) => {
      const target = d.lore.docs.find((x: any) => x.id === selectedDoc.id);
      if (target) fn(target);
    });
  };
  const patchCodex = (label: string, fn: (c: any) => void): void => {
    if (!selectedCodex) return;
    update(label, (d) => {
      const target = d.lore.codex.find((x: any) => x.id === selectedCodex.id);
      if (target) fn(target);
    });
  };
  const patchConcept = (label: string, fn: (c: any) => void): void => {
    if (!selectedConcept) return;
    update(label, (d) => {
      const target = d.lore.concepts.find((x: any) => x.id === selectedConcept.id);
      if (target) fn(target);
    });
  };

  const addDoc = (): void => {
    const suffix = Date.now().toString(36).slice(-4);
    const id = `lore.custom_${suffix}`;
    const newDoc: LoreDoc = {
      id,
      title: '新添手稿',
      source: '边陲无名氏 记',
      body: '在此写下新的手稿正文。\n\n第二段可以引用一条知识之律，并在 Codex 中留下学士批注。',
      conceptIds: lore.concepts[0] ? [lore.concepts[0].id] : [],
      unlockCodex: [],
      required: false,
    };
    update('新建手稿', (d) => {
      d.lore.docs.push(newDoc);
    });
    setSel({ kind: 'doc', id });
  };

  const removeDoc = (id: string): void => {
    update('删除手稿', (d) => {
      d.lore.docs = d.lore.docs.filter((x: any) => x.id !== id);
    });
  };

  const addConcept = (): void => {
    const suffix = Date.now().toString(36).slice(-4);
    const id = `concept.custom_${suffix}`;
    const c: ConceptDef = { id, domain: 'org', title: '新概念', summary: '简要概括一条计算规律。', related: [] };
    update('新建概念', (d) => {
      d.lore.concepts.push(c);
    });
    setSel({ kind: 'concept', id });
  };

  const addCodex = (): void => {
    const suffix = Date.now().toString(36).slice(-4);
    const id = `codex.custom_${suffix}`;
    const c: CodexEntry = {
      id,
      conceptId: lore.concepts[0]?.id ?? '',
      title: '新学士批注',
      body: '用现代语言解释这份手稿背后的规律。',
    };
    update('新建 Codex', (d) => {
      d.lore.codex.push(c);
    });
    setSel({ kind: 'codex', id });
  };

  const unlockedEntries: CodexEntry[] = selectedDoc
    ? (selectedDoc.unlockCodex ?? []).map((id) => codexMap.get(id)).filter((c): c is CodexEntry => !!c)
    : [];

  return (
    <div className="workbench">
      <div className="col">
        <div className="col-head">
          <h3>Lore &amp; Codex</h3>
          <span className="sub">{lore.docs.length} 手稿 · {lore.codex.length} 批注</span>
        </div>
        <div className="pad-sm">
          <div className="section-title">
            <span>手稿 Docs</span>
            <button className="btn small" onClick={addDoc}>+ 新建</button>
          </div>
          {lore.docs.map((d) => (
            <button
              key={d.id}
              className={`list-item ${sel?.kind === 'doc' && sel.id === d.id ? 'active' : ''}`}
              onClick={() => setSel({ kind: 'doc', id: d.id })}
            >
              <span>
                {d.title}
                <span className="sub">{d.id}</span>
              </span>
              {d.required ? <span className="badge">必需</span> : null}
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 14 }}>
            <span>学士批注 Codex</span>
            <button className="btn small" onClick={addCodex}>+ 新建</button>
          </div>
          {lore.codex.map((c) => (
            <button
              key={c.id}
              className={`list-item ${sel?.kind === 'codex' && sel.id === c.id ? 'active' : ''}`}
              onClick={() => setSel({ kind: 'codex', id: c.id })}
            >
              <span>
                {c.title}
                <span className="sub">{c.id}</span>
              </span>
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 14 }}>
            <span>概念 Concepts</span>
            <button className="btn small" onClick={addConcept}>+ 新建</button>
          </div>
          {lore.concepts.map((c) => (
            <button
              key={c.id}
              className={`list-item ${sel?.kind === 'concept' && sel.id === c.id ? 'active' : ''}`}
              onClick={() => setSel({ kind: 'concept', id: c.id })}
            >
              <span>
                {c.title}
                <span className="sub">{c.domain} · {c.id}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="col center">
        <div className="mode-desc">
          <b>世界观与知识编辑器</b>：手稿（中世纪见证）+ 学士批注（Codex，现代解释）双层文本。阅读手稿时自动解锁对应的 Codex；关联机关 ID 会显示在游戏的手稿卡片上。
        </div>
        <div className="pad">
          {selectedDoc ? (
            <>
              <Section title="手稿内容 Manuscript">
                <div className="grid2">
                  <TextField label="ID（只读）" value={selectedDoc.id} onChange={() => {}} mono />
                  <TextField label="标题" value={selectedDoc.title} onChange={(v) => patchDoc('修改手稿标题', (d) => (d.title = v))} />
                </div>
                <TextField label="来源 / 作者" value={selectedDoc.source} onChange={(v) => patchDoc('修改手稿来源', (d) => (d.source = v))} />
                <TextAreaField
                  label="正文 body（空行分段）"
                  value={selectedDoc.body}
                  rows={14}
                  onChange={(v) => patchDoc('修改手稿正文', (d) => (d.body = v))}
                />
                <TextField
                  label="关联概念 conceptIds（逗号分隔）"
                  value={selectedDoc.conceptIds.join(', ')}
                  mono
                  onChange={(v) => patchDoc('修改手稿概念', (d) => (d.conceptIds = splitIds(v)))}
                />
                <TextField
                  label="解锁批注 unlockCodex（逗号分隔）"
                  value={(selectedDoc.unlockCodex ?? []).join(', ')}
                  mono
                  onChange={(v) => patchDoc('修改解锁批注', (d) => (d.unlockCodex = splitIds(v)))}
                />
                <div className="grid2">
                  <SelectField
                    label="关联谜题 relatedPuzzleId"
                    value={selectedDoc.relatedPuzzleId ?? ''}
                    options={[{ value: '', label: '（无）' }, ...puzzleIds.map((id) => ({ value: id, label: id }))]}
                    onChange={(v) => patchDoc('修改关联谜题', (d) => (d.relatedPuzzleId = v || undefined))}
                  />
                  <div className="field">
                    <span className="label">标记</span>
                    <CheckField label="主线必需 reading" checked={!!selectedDoc.required} onChange={(v) => patchDoc('修改必需标记', (d) => (d.required = v))} />
                  </div>
                </div>
                <div className="row">
                  <button className="btn danger" onClick={() => removeDoc(selectedDoc.id)}>删除手稿</button>
                </div>
              </Section>
              <Section title="可用 ID 参考">
                <div className="tiny" style={{ lineHeight: 1.8 }}>
                  <b>concepts：</b>{lore.concepts.map((c) => c.id).join(' · ')}<br />
                  <b>codex：</b>{lore.codex.map((c) => c.id).join(' · ')}<br />
                  <b>puzzles：</b>{puzzleIds.join(' · ')}
                </div>
              </Section>
            </>
          ) : selectedCodex ? (
            <Section title="学士批注 Codex">
              <TextField label="ID（只读）" value={selectedCodex.id} onChange={() => {}} mono />
              <SelectField
                label="所属概念 conceptId"
                value={selectedCodex.conceptId}
                options={lore.concepts.map((c) => ({ value: c.id, label: `${c.title} (${c.domain})` }))}
                onChange={(v) => patchCodex('修改 Codex 概念', (c) => (c.conceptId = v))}
              />
              <TextField label="标题" value={selectedCodex.title} onChange={(v) => patchCodex('修改 Codex 标题', (c) => (c.title = v))} />
              <TextAreaField label="批注正文" value={selectedCodex.body} rows={8} onChange={(v) => patchCodex('修改 Codex 正文', (c) => (c.body = v))} />
              <TextField label="图示键 diagramKey（可选）" value={selectedCodex.diagramKey ?? ''} mono onChange={(v) => patchCodex('修改 diagramKey', (c) => (c.diagramKey = v || undefined))} />
            </Section>
          ) : selectedConcept ? (
            <Section title="概念 Concept">
              <TextField label="ID（只读）" value={selectedConcept.id} onChange={() => {}} mono />
              <SelectField label="知识之律 domain" value={selectedConcept.domain} options={DOMAINS} onChange={(v) => patchConcept('修改概念领域', (c) => (c.domain = v))} />
              <TextField label="标题" value={selectedConcept.title} onChange={(v) => patchConcept('修改概念标题', (c) => (c.title = v))} />
              <TextAreaField label="一句话总结 summary" value={selectedConcept.summary} rows={3} onChange={(v) => patchConcept('修改概念总结', (c) => (c.summary = v))} />
              <TextField
                label="相关概念 related（逗号分隔）"
                value={(selectedConcept.related ?? []).join(', ')}
                mono
                onChange={(v) => patchConcept('修改相关概念', (c) => (c.related = splitIds(v)))}
              />
            </Section>
          ) : (
            <div className="empty">从左侧选择手稿、Codex 或概念；或新建一份手稿。</div>
          )}
        </div>
      </div>

      <div className="col right">
        <div className="col-head">
          <h3>Preview</h3>
          <span className="sub">游戏内样式</span>
        </div>
        <div className="pad">
          {selectedDoc ? (
            <>
              <div className="preview-doc">
                <h4>{selectedDoc.title}</h4>
                <div className="src">{selectedDoc.source}</div>
                {selectedDoc.body}
              </div>
              <div className="row wrap" style={{ margin: '8px 0' }}>
                {selectedDoc.conceptIds.map((id) => (
                  <span className="badge" key={id}>{conceptMap.get(id)?.title ?? `未知概念 ${id}`}</span>
                ))}
              </div>
              <Section title="阅读后解锁的学士批注">
                {unlockedEntries.length === 0 ? (
                  <div className="tiny">尚未关联 Codex。在左侧 unlockCodex 中填入批注 ID。</div>
                ) : (
                  unlockedEntries.map((c) => (
                    <div className="codex-prev" key={c.id}>
                      <b>{c.title}</b>
                      <p>{c.body}</p>
                    </div>
                  ))
                )}
              </Section>
            </>
          ) : selectedCodex ? (
            <div className="codex-prev">
              <b>{selectedCodex.title}</b>
              <p>{selectedCodex.body}</p>
              <div className="tiny" style={{ marginTop: 8 }}>
                所属概念：{conceptMap.get(selectedCodex.conceptId)?.title ?? '（未知）'}
              </div>
            </div>
          ) : selectedConcept ? (
            <Section title="概念卡片">
              <b style={{ color: 'var(--accent2)' }}>{selectedConcept.title}</b>
              <div className="tiny" style={{ margin: '3px 0 8px' }}>{selectedConcept.domain} · {selectedConcept.id}</div>
              <div className="muted">{selectedConcept.summary}</div>
              <div className="tiny" style={{ marginTop: 8 }}>
                引用此概念的 Codex：{lore.codex.filter((c) => c.conceptId === selectedConcept.id).map((c) => c.title).join('、') || '暂无'}
              </div>
            </Section>
          ) : null}
          <div className="divider" />
          <Section title="Lore 校验">
            {issues.length === 0 ? (
              <div className="ok-text">手稿 / Codex / 谜题关联校验通过。</div>
            ) : (
              issues.slice(0, 16).map((i, n) => (
                <div key={n} className={i.level === 'error' ? 'err-text' : 'warn-text'} style={{ marginBottom: 4 }}>
                  • {i.message}
                </div>
              ))
            )}
            {issues.length > 16 ? <div className="tiny">…另有 {issues.length - 16} 条</div> : null}
          </Section>
        </div>
      </div>
    </div>
  );
}
