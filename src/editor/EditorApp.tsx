import { useEffect, useRef, useState } from 'react';
import { useEditor, computeValidation, type EditorMode } from './store.ts';
import { WorldEditor } from './WorldEditor.tsx';
import { CombatEditor } from './CombatEditor.tsx';
import { LoreEditor } from './LoreEditor.tsx';
import { PuzzlesEditor } from './PuzzlesEditor.tsx';
import { AssetsEditor } from './AssetsEditor.tsx';

type Tab = 'world' | 'combat' | 'lore' | 'puzzles' | 'assets';

const TABS: { id: Tab; label: string; k: string; mode: EditorMode }[] = [
  { id: 'world', label: 'World 场景', k: '1', mode: 'world' },
  { id: 'combat', label: 'Combat 战斗', k: '2', mode: 'combat' },
  { id: 'lore', label: 'Lore 手稿', k: '3', mode: 'lore' },
  { id: 'puzzles', label: 'Puzzles 机关', k: '4', mode: 'lore' },
  { id: 'assets', label: 'Assets 总览', k: '5', mode: 'assets' },
];

export function EditorApp() {
  const doc = useEditor((s) => s.doc);
  const mode = useEditor((s) => s.mode);
  const setMode = useEditor((s) => s.setMode);
  const dirty = useEditor((s) => s.dirty);
  const lastSavedAt = useEditor((s) => s.lastSavedAt);
  const undoStack = useEditor((s) => s.undoStack);
  const redoStack = useEditor((s) => s.redoStack);
  const lastAction = useEditor((s) => s.lastAction);
  const statusNote = useEditor((s) => s.statusNote);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const save = useEditor((s) => s.save);
  const exportJSON = useEditor((s) => s.exportJSON);
  const importJSON = useEditor((s) => s.importJSON);
  const setStatusNote = useEditor((s) => s.setStatusNote);

  const [tab, setTab] = useState<Tab>('world');
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [toast, setToast] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<number | null>(null);

  const issues = computeValidation(doc);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');

  const flash = (text: string): void => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  };

  const switchTab = (t: Tab): void => {
    setTab(t);
    const target = TABS.find((x) => x.id === t)!;
    setMode(target.mode);
  };

  const jumpToIssue = (issueMode: EditorMode, message: string): void => {
    if (issueMode === 'lore') {
      const isPuzzle = /^(logicGate|deadlockCloister|beaconProtocol):/.test(message);
      switchTab(isPuzzle ? 'puzzles' : 'lore');
    } else if (issueMode === 'world') switchTab('world');
    else if (issueMode === 'combat') switchTab('combat');
    else switchTab('assets');
  };

  const doSave = (): void => {
    const res = save();
    if (!res.ok) {
      setIssuesOpen(true);
      flash(`保存被拦截：${res.errors.length} 个校验错误。`);
    } else {
      flash('已保存到浏览器本地覆盖（kcd.editor.*）。');
    }
  };

  const doExport = (): void => {
    const text = exportJSON();
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kcd-editor-content.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 800);
    setStatusNote('已导出 kcd-editor-content.json。');
    flash('已导出完整内容包 JSON。');
  };

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = importJSON(text);
    if (!res.ok) {
      setIssuesOpen(true);
      const first = res.errors[0]?.message ?? '格式无效';
      setStatusNote(`导入失败：${first}`);
      flash(`导入失败：${first}`);
    } else {
      setIssuesOpen(false);
      setStatusNote('导入成功（尚未保存；点击「保存」写入本地覆盖）。');
      flash('导入成功，已替换当前编辑内容。');
    }
  };

  const doPie = (): void => {
    const state = useEditor.getState();
    const currentIssues = computeValidation(state.doc);
    const errs = currentIssues.filter((i) => i.level === 'error');
    if (errs.length > 0) {
      setIssuesOpen(true);
      setStatusNote(`无法试玩：存在 ${errs.length} 个校验错误，请先修复。`);
      flash(`无法试玩：存在 ${errs.length} 个校验错误。`);
      return;
    }
    const res = state.save();
    if (!res.ok) {
      setIssuesOpen(true);
      flash('保存失败，无法启动试玩。');
      return;
    }
    let qualityParam = '';
    try {
      const s = JSON.parse(localStorage.getItem('kcd.editor.settings') ?? '{}');
      if (s.quality === 'low') qualityParam = '&q=low';
    } catch {
      /* ignore */
    }
    const target = state.pieTarget || (state.mode === 'combat' ? 'training' : 'explore');
    const url = `./?fromEditor&autostart=${encodeURIComponent(target)}${qualityParam}`;
    setStatusNote(`正在新窗口试玩：${url}`);
    flash(`已写入覆盖并打开试玩窗口（${target}）。`);
    window.open(url, '_blank', 'noopener');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        doSave();
      } else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const statusText = dirty
    ? `● 未保存 · ${lastAction}`
    : `✓ 已保存${lastSavedAt ? ` · ${new Date(lastSavedAt).toLocaleTimeString()}` : '（无待保存修改）'}`;

  return (
    <div className="shell">
      <div className="topbar">
        <div className="brand">
          <div className="brand-mark"><span>织</span></div>
          <div>
            <b>织境边陲 · 编辑器</b>
            <small>World Loom Content Studio</small>
          </div>
        </div>
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => switchTab(t.id)}
              title={`快捷键 ${t.k}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <div className={`status-line ${dirty ? 'dirty' : 'saved'}`} title={statusText}>{statusText}</div>
        <div className="top-actions">
          <button className="btn icon" title="撤销 (Ctrl+Z)" disabled={undoStack.length === 0} onClick={undo}>↶</button>
          <button className="btn icon" title="重做 (Ctrl+Y)" disabled={redoStack.length === 0} onClick={redo}>↷</button>
          <button className="btn" onClick={() => setIssuesOpen((v) => !v)}>
            校验 {errors.length > 0 ? `(${errors.length} 错)` : warnings.length > 0 ? `(${warnings.length} 警)` : '✓'}
          </button>
          <button className="btn" onClick={doSave} title="Ctrl+S">保存</button>
          <button className="btn" onClick={doExport}>导出 JSON</button>
          <button className="btn" onClick={() => fileInputRef.current?.click()}>导入 JSON</button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={onFileSelected}
          />
          <button className="btn primary" onClick={doPie}>试玩 ▶</button>
        </div>
      </div>

      <div className="main">
        {tab === 'world' ? <WorldEditor /> : null}
        {tab === 'combat' ? <CombatEditor /> : null}
        {tab === 'lore' ? <LoreEditor /> : null}
        {tab === 'puzzles' ? <PuzzlesEditor /> : null}
        {tab === 'assets' ? <AssetsEditor /> : null}

        {issuesOpen ? (
          <div className="issues-drawer">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
              <b style={{ fontSize: 11.5, letterSpacing: '.1em', color: 'var(--accent2)' }}>
                全项目校验 · {errors.length} 错误 / {warnings.length} 警告
              </b>
              <button className="btn small" onClick={() => setIssuesOpen(false)}>收起</button>
            </div>
            {issues.length === 0 ? (
              <div className="ok-text">所有内容校验通过：战斗时间轴、世界布局、手稿关联、三个知识机关均有效。</div>
            ) : (
              issues.map((i, n) => (
                <div className="issue" key={n}>
                  <span className={`badge ${i.level === 'error' ? 'err' : 'warn'}`}>{i.level === 'error' ? '错误' : '警告'}</span>
                  <span className="badge">{i.mode}</span>
                  <span className={i.level === 'error' ? 'err-text' : 'warn-text'} style={{ flex: 1 }}>{i.message}</span>
                  <button className="btn small" onClick={() => { jumpToIssue(i.mode, i.message); setIssuesOpen(false); }}>前往</button>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      {toast ? <div className="toast-note">{toast}</div> : null}

      <div className="bottom">
        <span>模式：<b style={{ color: 'var(--ink)' }}>{TABS.find((t) => t.id === tab)?.label}</b></span>
        <span className="sep" />
        <span>最近操作：{lastAction}</span>
        <span className="sep" />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={statusNote}>
          {statusNote || (dirty ? '有未保存修改，校验通过后点击「保存」或「试玩」。' : '内容已与本地覆盖同步。')}
        </span>
        <button className={`issue-chip ${errors.length ? 'err' : 'ok'}`} onClick={() => setIssuesOpen((v) => !v)}>
          {errors.length} 错误
        </button>
        <button className={`issue-chip ${warnings.length ? 'warn' : 'ok'}`} onClick={() => setIssuesOpen((v) => !v)}>
          {warnings.length} 警告
        </button>
        <span className="sep" />
        <span className="mono">undo {undoStack.length} / redo {redoStack.length}</span>
      </div>
    </div>
  );
}
