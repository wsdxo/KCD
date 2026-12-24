import type { CodexEntry, ConceptDef, LawDomain, LoreDoc } from '../lore/index.ts';
import { esc } from './html.ts';
import { markDocRead } from './progressActions.ts';
import type { RuntimeLore } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

const DOMAIN_NAME: Record<LawDomain, string> = {
  org: '时序之律 · 组织与逻辑',
  os: '调度之律 · 并发与死锁',
  net: '传递之律 · 可靠通信',
  dsa: '索引之律 · 结构与管理',
  ml: '归纳之律 · 从经验到规则',
  rl: '试炼之律 · 奖惩与策略',
  llm: '言灵之律 · 上下文与预测',
};

export function openDoc(
  ui: UI,
  lore: RuntimeLore,
  progress: GameProgress,
  save: () => void,
  docId: string,
  onRead?: (doc: LoreDoc) => void,
): void {
  const doc = lore.docs.find((d) => d.id === docId);
  if (!doc) {
    ui.toast('手稿缺失');
    return;
  }
  markDocRead(lore, progress, doc);
  save();
  onRead?.(doc);

  const conceptMap = new Map(lore.concepts.map((c) => [c.id, c]));
  const conceptTags = doc.conceptIds
    .map((id) => conceptMap.get(id))
    .filter((c): c is ConceptDef => !!c)
    .map((c) => `<span class="tag">${esc(DOMAIN_NAME[c.domain] ?? c.domain)} · ${esc(c.title)}</span>`)
    .join('');

  const paragraphs = doc.body
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`)
    .join('');

  const codexIds = doc.unlockCodex ?? [];
  const entries = codexIds
    .map((id) => lore.codex.find((c) => c.id === id))
    .filter((c): c is CodexEntry => !!c);
  const codexHtml = entries.length
    ? entries
        .map(
          (c) =>
            `<div class="codex-card"><h4>学士批注 · ${esc(c.title)}</h4><p>${esc(c.body).replace(/\n/g, '<br/>')}</p></div>`,
        )
        .join('')
    : '<p class="muted">这份文本尚未被学士批注。</p>';

  const solvedTag = doc.relatedPuzzleId && progress.lore.solvedPuzzles.includes(doc.relatedPuzzleId)
    ? '<span class="tag">相关机关已解开</span>'
    : '';

  const body = ui.openModal(`
    <div class="kicker">MANUSCRIPT</div>
    <h2>${esc(doc.title)}</h2>
    <div class="source">${esc(doc.source)}</div>
    <div>${conceptTags}${solvedTag}</div>
    <div class="doc-body">${paragraphs}</div>
    <h3>学士批注 / Codex</h3>
    ${codexHtml}
    <div class="action-row">
      <button class="btn primary" id="doc-close">合上手稿</button>
      <button class="btn" id="doc-codex">查看全部 Codex</button>
    </div>
  `);
  body.querySelector('#doc-close')?.addEventListener('click', () => ui.closeModal());
  body.querySelector('#doc-codex')?.addEventListener('click', () => openCodex(ui, lore, progress));
}

export function openCodex(ui: UI, lore: RuntimeLore, progress: GameProgress): void {
  const unlocked = new Set(progress.lore.unlockedCodex);
  const conceptMap = new Map(lore.concepts.map((c) => [c.id, c]));
  const domains: LawDomain[] = ['org', 'os', 'net', 'dsa', 'ml', 'rl', 'llm'];

  let html = `
    <div class="kicker">THE SEVEN SEALS · CODEX</div>
    <h2>学士批注</h2>
    <p class="muted">已解读 ${progress.lore.unlockedCodex.length} / ${lore.codex.length} 条。手稿给出中世纪的见证，批注则把它翻译成世界织机的规律。</p>
  `;
  for (const d of domains) {
    const entries = lore.codex.filter((e) => conceptMap.get(e.conceptId)?.domain === d);
    if (entries.length === 0) continue;
    html += `<h3>${esc(DOMAIN_NAME[d])}</h3>`;
    for (const e of entries) {
      const c = conceptMap.get(e.conceptId);
      const isOpen = unlocked.has(e.id);
      if (isOpen) {
        html += `
          <div class="codex-card">
            <h4>${esc(e.title)}</h4>
            <p>${esc(e.body).replace(/\n/g, '<br/>')}</p>
            ${c ? `<p class="muted">关联概念：${esc(c.title)} — ${esc(c.summary)}</p>` : ''}
          </div>`;
      } else {
        html += `
          <div class="codex-card locked">
            <h4>？？？</h4>
            <p>${c ? `尚未解读。线索方向：${esc(c.title)}。` : '尚未解读。'}</p>
          </div>`;
      }
    }
  }
  html += `<div class="action-row">
    <button class="btn" id="codex-back">返回手稿</button>
    <button class="btn primary" id="codex-close">关闭</button>
  </div>`;
  const body = ui.openModal(html);
  body.querySelector('#codex-close')?.addEventListener('click', () => ui.closeModal());
  body.querySelector('#codex-back')?.addEventListener('click', () =>
    openLibrary(ui, lore, progress, () => {}, undefined),
  );
}

export function openLibrary(
  ui: UI,
  lore: RuntimeLore,
  progress: GameProgress,
  save: () => void,
  docIds?: string[],
): void {
  const docs = (docIds && docIds.length > 0
    ? docIds.map((id) => lore.docs.find((d) => d.id === id)).filter((d): d is LoreDoc => !!d)
    : [...lore.docs]);
  const read = new Set(progress.lore.readDocs);
  const items = docs
    .map(
      (d) => `
      <div class="notice-item ${read.has(d.id) ? 'done' : ''}">
        <b>${esc(d.title)}</b>
        <span>${esc(d.source)}</span>
        <div class="action-row" style="margin-top:8px">
          <button class="btn small" data-doc="${esc(d.id)}">${read.has(d.id) ? '重读手稿' : '阅读手稿'}</button>
        </div>
      </div>`,
    )
    .join('');
  const body = ui.openModal(`
    <div class="kicker">SCRIPTORIUM</div>
    <h2>手稿与旧书</h2>
    <p class="muted">阅读会记录进度，并自动把相关的学士批注收录进 Codex。正在推演知识机关时，手稿就是最可靠的提示。</p>
    <div class="notice-grid">${items || '<p class="muted">这里没有可读的文本。</p>'}</div>
    <div class="action-row">
      <button class="btn" id="lib-codex">打开 Codex</button>
      <button class="btn primary" id="lib-close">收起书卷</button>
    </div>
  `);
  body.querySelectorAll<HTMLElement>('[data-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.doc;
      if (id) openDoc(ui, lore, progress, save, id);
    });
  });
  body.querySelector('#lib-codex')?.addEventListener('click', () => openCodex(ui, lore, progress));
  body.querySelector('#lib-close')?.addEventListener('click', () => ui.closeModal());
}
