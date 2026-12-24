import type { LockGraphPuzzleDef } from '../puzzles/index.ts';
import { findMinimumReleaseSets, resolveDeadlock } from '../puzzles/index.ts';
import { esc } from './html.ts';
import { markSolved } from './progressActions.ts';
import { hintsHtml, setupHints } from './puzzleHintsUI.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

export function openDeadlockPuzzle(
  ui: UI,
  def: LockGraphPuzzleDef,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const already = progress.lore.solvedPuzzles.includes(def.id);
  let minSets: string[][] = [];
  try {
    minSets = findMinimumReleaseSets(def);
  } catch {
    minSets = [];
  }
  const minSize = minSets[0]?.length ?? 0;
  const selected = new Set<string>(already && minSets[0] ? minSets[0] : []);
  const names = new Map(def.agents.map((a) => [a.id, a.name]));

  const cards = def.agents
    .map(
      (a) => `
      <button type="button" class="agent-card" data-agent="${esc(a.id)}">
        <b>${esc(a.name)}</b>
        <span>持有锁：${esc(a.holds)}</span>
        <span class="${a.wants ? 'wait' : ''}">${a.wants ? `等待锁：${esc(a.wants)}` : '无所等待'}</span>
      </button>`,
    )
    .join('');

  const body = ui.openModal(`
    <div class="puzzle-head">
      <h2>${esc(def.title)}</h2>
      <span class="domain">调度之律 · DEADLOCK</span>
    </div>
    <div class="puzzle-obj">${esc(def.objective)}</div>
    ${already ? '<p class="muted">回廊已经疏通。你可以再次推演等待图。</p>' : ''}
    <p class="muted">点击执事，让他们松手并退出等待。松手会释放其持有的锁；若某位执事等待的锁变为空闲，它会自动完成并释放自己的锁，依此类推。</p>
    <div class="agent-grid">${cards}</div>
    <div class="muted">已选择松手：<b id="dl-count">${selected.size}</b> 位</div>
    <div class="puzzle-msg" id="dl-msg"></div>
    <div class="puzzle-actions">
      <button type="button" class="btn primary" id="dl-run">推演等待图</button>
    </div>
    ${hintsHtml()}
  `);

  const msg = body.querySelector<HTMLElement>('#dl-msg')!;
  const countEl = body.querySelector<HTMLElement>('#dl-count')!;

  const syncCards = (): void => {
    body.querySelectorAll<HTMLElement>('.agent-card').forEach((c) => {
      c.classList.toggle('selected', selected.has(c.dataset.agent ?? ''));
    });
    countEl.textContent = String(selected.size);
  };
  body.querySelectorAll<HTMLElement>('.agent-card').forEach((c) => {
    c.addEventListener('click', () => {
      const id = c.dataset.agent ?? '';
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      syncCards();
    });
  });

  body.querySelector('#dl-run')?.addEventListener('click', () => {
    const picked = [...selected];
    const res = resolveDeadlock(def, picked);
    const orderNames = res.completionOrder.map((id) => names.get(id) ?? id);
    const orderText = orderNames.length ? `完成顺序：${orderNames.join(' → ')}。` : '';
    if (res.solved && picked.length === minSize && minSize > 0) {
      msg.className = 'puzzle-msg good';
      msg.textContent = `七道锁环依次松开，回廊重新流动。${orderText}`;
      if (markSolved(progress, def.id)) {
        save();
        onSolved?.();
      } else {
        save();
      }
    } else if (res.solved && picked.length > minSize) {
      msg.className = 'puzzle-msg bad';
      msg.textContent = `回廊确实松动了，但你让 ${picked.length} 位执事退出等待；最少只需要 ${minSize} 位。${orderText}`;
    } else if (minSize === 0 && res.solved) {
      msg.className = 'puzzle-msg good';
      msg.textContent = `回廊中没有循环等待，所有执事都能完成。${orderText}`;
    } else {
      const stuck = res.remaining.map((id) => names.get(id) ?? id).join('、');
      msg.className = 'puzzle-msg bad';
      msg.textContent = stuck
        ? `仍有执事卡在循环等待中：${stuck}。${orderText}`
        : '还没有足够的执事松手，锁环纹丝不动。';
    }
  });

  syncCards();
  setupHints(body, def, progress, save);
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '回廊已经疏通。';
  }
}
