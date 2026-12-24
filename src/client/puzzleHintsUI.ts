import { esc } from './html.ts';
import type { GameProgress } from './save.ts';

export function setupHints(
  root: ParentNode,
  def: { id: string; hints: readonly string[] },
  progress: GameProgress,
  save: () => void,
): void {
  const box = root.querySelector<HTMLElement>('#hints-box');
  const btn = root.querySelector<HTMLButtonElement>('#hint-btn');
  if (!box || !btn) return;
  const total = def.hints.length;
  const render = (): void => {
    const level = Math.max(0, Math.min(total, progress.lore.hintLevels[def.id] ?? 0));
    box.innerHTML = def.hints
      .slice(0, level)
      .map((h, i) => `<div class="hint-line">提示 ${i + 1} · ${esc(h)}</div>`)
      .join('');
    btn.textContent = level >= total ? '提示已全部翻阅' : `翻阅提示（${level} / ${total}）`;
    btn.disabled = level >= total;
  };
  btn.addEventListener('click', () => {
    const level = progress.lore.hintLevels[def.id] ?? 0;
    if (level < total) {
      progress.lore.hintLevels[def.id] = level + 1;
      save();
      render();
    }
  });
  render();
}

export function hintsHtml(): string {
  return `
    <div class="hints" id="hints-box"></div>
    <div class="puzzle-actions">
      <button type="button" class="btn small" id="hint-btn">翻阅提示</button>
    </div>`;
}
