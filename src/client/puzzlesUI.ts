import type { RuntimeContent, RuntimeLore } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';
import type { WorldLayoutDef } from '../data/world.ts';
import type {
  BeaconEvent,
  BeaconProtocolConfig,
  BeaconProtocolPuzzleDef,
  LockGraphPuzzleDef,
  LogicCircuitPuzzleDef,
} from '../puzzles/index.ts';
import type { CodexEntry, ConceptDef, LawDomain, LoreDoc } from '../lore/index.ts';
import {
  evaluateLogicCircuit,
  findMinimumReleaseSets,
  isLogicCircuitSolution,
  resolveDeadlock,
  simulateBeacon,
  solveLogicCircuit,
} from '../puzzles/index.ts';

export function esc(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pushUnique(arr: string[], id: string): boolean {
  if (arr.includes(id)) return false;
  arr.push(id);
  return true;
}

function markSolved(progress: GameProgress, id: string): boolean {
  return pushUnique(progress.lore.solvedPuzzles, id);
}

function markDocRead(lore: RuntimeLore, progress: GameProgress, doc: LoreDoc): void {
  pushUnique(progress.lore.readDocs, doc.id);
  for (const id of doc.unlockCodex ?? []) {
    if (lore.codex.some((c) => c.id === id)) pushUnique(progress.lore.unlockedCodex, id);
  }
}

const DOMAIN_NAME: Record<LawDomain, string> = {
  org: '时序之律 · 组织与逻辑',
  os: '调度之律 · 并发与死锁',
  net: '传递之律 · 可靠通信',
  dsa: '索引之律 · 结构与管理',
  ml: '归纳之律 · 从经验到规则',
  rl: '试炼之律 · 奖惩与策略',
  llm: '言灵之律 · 上下文与预测',
};

/* ------------------------------------------------------------------ */
/* Lore / Codex / Library                                              */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Map / Armory / Notice                                               */
/* ------------------------------------------------------------------ */

function poiStatus(id: string, progress: GameProgress): string {
  const f = progress.flags;
  switch (id) {
    case 'village':
      return `安全区 · 已解机关 ${f.clockOpened ? '钟楼地窖' : '—'} · 金币 ${progress.gold}`;
    case 'camp':
      return f.campCleared ? '已清剿 · 鉴律令已取得' : '土匪盘踞 · 击败两名守卫可获得鉴律令';
    case 'abbey':
      return f.seal ? '回廊已疏通 · 修会盖印已取得' : '七位执事仍困在等待中';
    case 'beacon':
      return f.beaconFixed ? '烽火协议已校准' : '试图在丢包与重复中送达军情';
    case 'arena':
      return f.token && f.seal ? '条件满足 · 可从大门进入鉴律场' : '需要鉴律令与修会盖印（也可从标题界面直接进入）';
    default:
      return '';
  }
}

export function openMap(
  ui: UI,
  layout: WorldLayoutDef,
  progress: GameProgress,
  onTravel: (poiId: string) => void,
): void {
  const cards = layout.pois
    .map(
      (p) => `
      <div class="poi-card">
        <div class="poi-sub">${esc(p.subtitle)}</div>
        <h4>${esc(p.name)}</h4>
        <p>${esc(p.description)}</p>
        <div class="poi-status">${esc(poiStatus(p.id, progress))}</div>
        <button class="btn small" data-travel="${esc(p.id)}">驿站快行 · 前往</button>
      </div>`,
    )
    .join('');
  const body = ui.openModal(`
    <div class="kicker">THE BORDERLAND</div>
    <h2>边陲地图</h2>
    <p class="muted">沿着土路可以步行前往所有地点，也可以在已发现的驿站快速旅行。世界是连续的程序化地形。</p>
    <div class="map-grid">${cards}</div>
    <div class="action-row"><button class="btn primary" id="map-close">收起地图</button></div>
  `);
  body.querySelectorAll<HTMLElement>('[data-travel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.travel;
      if (!id) return;
      ui.closeModal();
      onTravel(id);
    });
  });
  body.querySelector('#map-close')?.addEventListener('click', () => ui.closeModal());
}

const KIT_DESC: Record<string, string> = {
  longsword: '长剑 · 均衡的斩击与刺击，轻击迅捷，重击可佯攻并衔接连段。',
  maceshield: '锤盾 · 钝击克制重甲，重击伤害更高；挥速略慢，但破防压力强。',
};

const ARMOR_DESC: Record<string, string> = {
  unarmored: '无甲 · 移动轻便，但斩击会直接叠加流血。',
  gambeson: '棉甲 · 均衡的入门护甲，仍会被斩击撕开并引发流血。',
  mail: '锁甲 · 对斩击与刺击防护优秀，钝器仍能穿透。',
};

export function openArmory(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  content: RuntimeContent,
  onChange?: () => void,
): void {
  const kitIds = Object.keys(content.kits);
  const armorIds = ['unarmored', 'gambeson', 'mail'].filter((id) => !!content.armors[id]);
  for (const id of Object.keys(content.armors)) if (!armorIds.includes(id)) armorIds.push(id);

  const kitButtons = kitIds
    .map((id) => {
      const k = content.kits[id]!;
      return `<button class="btn armory-btn ${progress.player.kitId === id ? 'on' : ''}" data-kit="${esc(id)}">
        <b>${esc(k.name)}</b><br/><span class="muted">${esc(KIT_DESC[id] ?? `${k.abilities.length} 个能力 · ${k.actions.length} 条动作`)}</span>
      </button>`;
    })
    .join('');

  const armorButtons = armorIds
    .map((id) => {
      const a = content.armors[id]!;
      const t = a.regions.torso;
      return `<button class="btn armory-btn ${progress.player.armorId === id ? 'on' : ''}" data-armor="${esc(id)}">
        <b>${esc(a.name)}</b><br/><span class="muted">${esc(ARMOR_DESC[id] ?? '自定义护甲配置')}</span><br/>
        <span class="muted">躯干：斩 ${t.slash.toFixed(2)} / 刺 ${t.pierce.toFixed(2)} / 钝 ${t.blunt.toFixed(2)}</span>
      </button>`;
    })
    .join('');

  const body = ui.openModal(`
    <div class="kicker">ARMORY</div>
    <h2>军械架</h2>
    <p class="muted">在主世界与营地遭遇战中，武器与护甲会实际改变攻击时间轴、伤害类型与部位减伤。鉴律场决斗使用标准化装备。</p>
    <div class="armory-grid">
      <div class="armory-box"><h3>武器</h3>${kitButtons}</div>
      <div class="armory-box"><h3>护甲</h3>${armorButtons}</div>
    </div>
    <div class="action-row"><button class="btn primary" id="armory-close">装备完毕</button></div>
  `);

  body.querySelectorAll<HTMLElement>('[data-kit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.kit as GameProgress['player']['kitId'] | undefined;
      if (!id || !content.kits[id]) return;
      progress.player.kitId = id;
      save();
      onChange?.();
      ui.toast(`已装备：${content.kits[id]!.name}`);
      openArmory(ui, progress, save, content, onChange);
    });
  });
  body.querySelectorAll<HTMLElement>('[data-armor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.armor as GameProgress['player']['armorId'] | undefined;
      if (!id || !content.armors[id]) return;
      progress.player.armorId = id;
      save();
      onChange?.();
      ui.toast(`已更换护甲：${content.armors[id]!.name}`);
      openArmory(ui, progress, save, content, onChange);
    });
  });
  body.querySelector('#armory-close')?.addEventListener('click', () => ui.closeModal());
}

export function openNotice(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onQuestChange: () => void,
): void {
  const f = progress.flags;
  const stage = progress.questStage;
  let mainBody = '';
  if (stage === 0) {
    mainBody = `
      <div class="notice-item">
        <b>比武资格 · 鉴律令</b>
        <span>司钟卫招募能读懂旧机关、又敢握剑的人。先去东侧林地土匪营地取回「鉴律令」，再到废弃修道院疏通七锁回廊取得修会盖印，方可进入旧竞技场（鉴律场）。</span>
        <div class="action-row"><button class="btn primary" id="quest-accept">接下委托</button></div>
      </div>`;
  } else {
    const step = !f.campCleared
      ? '第一步：前往东侧「林地土匪营地」，击败两名土匪守卫，取回鉴律令。'
      : !f.seal
        ? '第二步：前往东北「废弃修道院 · 七锁回廊」，用最少的执事松手解除死锁，取得修会盖印。'
        : stage < 4
          ? '第三步：两件凭证齐备。前往南方「旧竞技场 · 鉴律场」，在大门登记并参加试炼。'
          : '试炼已完成。你可以继续探索边陲、校准烽火台，或在鉴律场继续训练与在线决斗。';
    mainBody = `
      <div class="notice-item ${stage >= 4 ? 'done' : ''}">
        <b>比武资格 · 鉴律令</b>
        <span>${esc(step)}</span>
        <span style="margin-top:5px">凭证：鉴律令 ${f.token ? '✓' : '—'} · 修会盖印 ${f.seal ? '✓' : '—'}</span>
      </div>`;
  }
  const body = ui.openModal(`
    <div class="kicker">NOTICE BOARD · GREYOAK</div>
    <h2>灰栎村告示板</h2>
    <p class="muted">羊皮纸被钉在橡木板上，边角还留着雨水的盐渍。告示板同时记录了村中的知识机关线索。</p>
    <div class="notice-grid">
      ${mainBody}
      <div class="notice-item ${f.clockOpened ? 'done' : ''}">
        <b>钟楼地窖的符文闸（可选）</b>
        <span>${f.clockOpened ? '闸门已通电。' : '三根拉杆控制 NOT / AND / XOR 门。调整输入，让符文闸亮起正确的输出。'}</span>
      </div>
      <div class="notice-item ${f.beaconFixed ? 'done' : ''}">
        <b>山脊烽火台 · 军情十二律（可选）</b>
        <span>${f.beaconFixed ? '烽火协议已校准。' : '为停等式 ARQ 选择确认、超时与去重策略，在丢包与重复包中按期送达三段军情。'}</span>
      </div>
    </div>
    <div class="action-row"><button class="btn" id="notice-close">离开告示板</button></div>
  `);
  body.querySelector('#quest-accept')?.addEventListener('click', () => {
    if (progress.questStage < 1) progress.questStage = 1;
    save();
    onQuestChange();
    ui.toast('已接取委托：比武资格 · 鉴律令');
    openNotice(ui, progress, save, onQuestChange);
  });
  body.querySelector('#notice-close')?.addEventListener('click', () => ui.closeModal());
}

/* ------------------------------------------------------------------ */
/* Shared hints                                                        */
/* ------------------------------------------------------------------ */

function setupHints(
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

function hintsHtml(def: { id: string }): string {
  return `
    <div class="hints" id="hints-box"></div>
    <div class="puzzle-actions">
      <button type="button" class="btn small" id="hint-btn">翻阅提示</button>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Logic gate circuit                                                   */
/* ------------------------------------------------------------------ */

export function openLogicPuzzle(
  ui: UI,
  def: LogicCircuitPuzzleDef,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const already = progress.lore.solvedPuzzles.includes(def.id);
  const solutions = solveLogicCircuit(def);
  const init: Record<string, boolean> = {};
  for (const k of def.inputKeys) init[k] = false;
  if (already && solutions[0]) Object.assign(init, solutions[0]);
  const state: Record<string, boolean> = { ...init };

  const gates = def.nodes.filter((n) => n.kind !== 'INPUT');
  const levers = def.inputKeys
    .map(
      (k) => `
      <button type="button" class="lever" data-input="${esc(k)}">
        <span class="led"></span>
        <span>拉杆 ${esc(k.toUpperCase())}</span>
        <b class="lv-val">0</b>
      </button>`,
    )
    .join('');
  const gateChips = gates
    .map(
      (n) => `
      <div class="gate-chip" data-gate="${esc(n.id)}">
        <span><b>${esc(n.id)}</b> · ${esc(n.kind)}</span>
        <span class="g-val">0</span>
      </div>`,
    )
    .join('');
  const outputs = def.expectedOutputs
    .map(
      (o) => `
      <div class="out-chip" data-out="${esc(o.node)}" data-expect="${o.value ? '1' : '0'}">
        <span>${esc(o.node)} · 目标 ${o.value ? '1' : '0'} · 当前 <b class="out-val">0</b></span>
      </div>`,
    )
    .join('');

  const body = ui.openModal(`
    <div class="puzzle-head">
      <h2>${esc(def.title)}</h2>
      <span class="domain">时序之律 · LOGIC CIRCUIT</span>
    </div>
    <div class="puzzle-obj">${esc(def.objective)}</div>
    ${already ? '<p class="muted">此机关已经通电。可自由拉动拉杆观察电流变化。</p>' : ''}
    <div class="puzzle-stage">
      <div class="lever-col">${levers}</div>
      <div class="flow-arrow">→</div>
      <div class="gates-grid">${gateChips}</div>
      <div class="flow-arrow">→</div>
      <div class="lever-col">${outputs}</div>
    </div>
    <div class="puzzle-msg" id="logic-msg"></div>
    <div class="puzzle-actions">
      <button type="button" class="btn primary" id="logic-submit">合上闸刀</button>
    </div>
    ${hintsHtml(def)}
  `);

  const msg = body.querySelector<HTMLElement>('#logic-msg')!;

  const refresh = (): void => {
    let values: Record<string, boolean> = {};
    let err = '';
    try {
      values = evaluateLogicCircuit(def, state);
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
    }
    body.querySelectorAll<HTMLElement>('.lever').forEach((lv) => {
      const k = lv.dataset.input ?? '';
      const on = !!state[k];
      lv.classList.toggle('on', on);
      const v = lv.querySelector<HTMLElement>('.lv-val');
      if (v) v.textContent = on ? '1' : '0';
    });
    body.querySelectorAll<HTMLElement>('.gate-chip').forEach((chip) => {
      const id = chip.dataset.gate ?? '';
      const on = !!values[id];
      chip.classList.toggle('on', on);
      const v = chip.querySelector<HTMLElement>('.g-val');
      if (v) v.textContent = on ? '1' : '0';
    });
    body.querySelectorAll<HTMLElement>('.out-chip').forEach((chip) => {
      const id = chip.dataset.out ?? '';
      const expect = chip.dataset.expect === '1';
      const on = !!values[id];
      chip.classList.toggle('on', on === expect);
      const v = chip.querySelector<HTMLElement>('.out-val');
      if (v) v.textContent = on ? '1' : '0';
    });
    if (err) {
      msg.className = 'puzzle-msg bad';
      msg.textContent = `电路异常：${err}`;
    }
  };

  body.querySelectorAll<HTMLElement>('.lever').forEach((lv) => {
    lv.addEventListener('click', () => {
      const k = lv.dataset.input ?? '';
      state[k] = !state[k];
      if (msg.classList.contains('bad')) {
        msg.className = 'puzzle-msg';
        msg.textContent = '';
      }
      refresh();
    });
  });

  body.querySelector('#logic-submit')?.addEventListener('click', () => {
    if (isLogicCircuitSolution(def, state)) {
      msg.className = 'puzzle-msg good';
      msg.textContent = '闸刀合拢，符文沿铜线依次亮起——钟楼地窖的机关解开了。';
      if (markSolved(progress, def.id)) {
        save();
        onSolved?.();
      } else {
        save();
      }
    } else {
      msg.className = 'puzzle-msg bad';
      msg.textContent = '符文闸毫无反应。检查每个门的输入与目标输出是否一致。';
    }
  });

  setupHints(body, def, progress, save);
  refresh();
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '机关已通电。';
  }
}

/* ------------------------------------------------------------------ */
/* Deadlock cloister                                                    */
/* ------------------------------------------------------------------ */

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
    ${hintsHtml(def)}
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

/* ------------------------------------------------------------------ */
/* Beacon ARQ protocol                                                  */
/* ------------------------------------------------------------------ */

const BEACON_KIND: Record<BeaconEvent['kind'], string> = {
  send: '发送',
  deliver: '送达',
  ack: '确认',
  timeout: '超时',
  success: '成功',
  fail: '失败',
};

function beaconReason(reason: string | undefined): string {
  if (!reason) return '未知原因';
  if (reason.includes('duplicate')) return '接收端接受了重复包（没有按序号去重）';
  if (reason.includes('too many')) return '重传次数超过了十二律允许的上限';
  if (reason.includes('not fully')) return '期限前没有集齐三段军情（缺少 ACK 或超时过长，导致重传不及时）';
  if (reason.includes('timeoutTicks')) return '超时时间必须为正整数';
  return reason;
}

function beaconDetail(detail: string | undefined, kind: BeaconEvent['kind']): string {
  if (!detail) return '';
  const m = /^attempt (\d+)$/.exec(detail);
  if (m) return `第 ${m[1]} 次发送`;
  if (detail === 'duplicate-ignored') return '重复包：按序号忽略';
  if (detail === 'duplicate-accepted') return '重复包：被误当作新消息接收';
  const tm = /^transmissions=(\d+)$/.exec(detail);
  if (tm) return `总发送 ${tm[1]} 次`;
  if (kind === 'fail') return beaconReason(detail);
  return detail;
}

function renderBeaconLog(events: BeaconEvent[]): string {
  return events
    .map((e) => {
      let cls = '';
      if (e.kind === 'success') cls = 'ok';
      else if (e.kind === 'fail' || e.detail === 'duplicate-accepted') cls = 'bad';
      else if (e.kind === 'timeout' || e.detail === 'duplicate-ignored') cls = 'dim';
      const detail = beaconDetail(e.detail, e.kind);
      return `<div class="${cls}">[t=${String(e.tick).padStart(2)}] ${BEACON_KIND[e.kind]} ${esc(e.msg ?? '—')}${detail ? ` · ${esc(detail)}` : ''}</div>`;
    })
    .join('');
}

export function openBeaconPuzzle(
  ui: UI,
  def: BeaconProtocolPuzzleDef,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const already = progress.lore.solvedPuzzles.includes(def.id);
  const defaults: BeaconProtocolConfig = already
    ? { ack: true, timeoutTicks: 8, dedupeBySeq: true }
    : { ack: true, timeoutTicks: 12, dedupeBySeq: false };

  const body = ui.openModal(`
    <div class="puzzle-head">
      <h2>${esc(def.title)}</h2>
      <span class="domain">传递之律 · RELIABLE ARQ</span>
    </div>
    <div class="puzzle-obj">${esc(def.objective)}</div>
    <p class="muted">军情序列：${esc(def.messages.join(' → '))}　·　期限 ${def.deadlineTicks} tick　·　发送上限 ${def.maxTransmissions} 次　·　基准延迟 ${def.channel.baseDelay} tick / 确认回程 ${def.channel.ackDelay} tick</p>
    ${already ? '<p class="muted">烽火协议已经校准。下方保留着成功推演作为参考。</p>' : ''}
    <div class="beacon-form">
      <label class="check-row"><input type="checkbox" id="b-ack" ${defaults.ack ? 'checked' : ''}/> 等待回执（ACK）后再发下一段</label>
      <label class="check-row"><input type="checkbox" id="b-dedupe" ${defaults.dedupeBySeq ? 'checked' : ''}/> 接收端按序号去重</label>
      <label class="b-field">超时重传间隔（tick，1–${def.deadlineTicks}）
        <input type="number" id="b-timeout" min="1" max="${def.deadlineTicks}" value="${defaults.timeoutTicks}" />
      </label>
      <div class="b-field">推演
        <button type="button" class="btn primary" id="b-run">点燃烽火</button>
      </div>
    </div>
    <div class="puzzle-msg" id="b-msg"></div>
    <div class="beacon-log" id="b-log"><span class="dim">尚未推演。配置协议后点燃烽火。</span></div>
    ${hintsHtml(def)}
  `);

  const msg = body.querySelector<HTMLElement>('#b-msg')!;
  const logEl = body.querySelector<HTMLElement>('#b-log')!;
  const ackEl = body.querySelector<HTMLInputElement>('#b-ack')!;
  const dedupeEl = body.querySelector<HTMLInputElement>('#b-dedupe')!;
  const timeoutEl = body.querySelector<HTMLInputElement>('#b-timeout')!;

  const run = (): void => {
    const timeoutTicks = Math.max(1, Math.min(def.deadlineTicks, Math.floor(Number(timeoutEl.value) || 1)));
    timeoutEl.value = String(timeoutTicks);
    const cfg: BeaconProtocolConfig = { ack: ackEl.checked, timeoutTicks, dedupeBySeq: dedupeEl.checked };
    const res = simulateBeacon(def, cfg);
    logEl.innerHTML = renderBeaconLog(res.events);
    logEl.scrollTop = 0;
    if (res.success) {
      msg.className = 'puzzle-msg good';
      msg.textContent = `三段军情于第 ${res.finishTick} tick 全部送达，共发送 ${res.transmissions} 次（上限 ${def.maxTransmissions}）。烽火台重新燃起。`;
      if (markSolved(progress, def.id)) {
        save();
        onSolved?.();
      } else {
        save();
      }
    } else {
      msg.className = 'puzzle-msg bad';
      msg.textContent = `推演失败：${beaconReason(res.reason)}。已送达 ${res.received.length} / ${def.messages.length} 段。`;
    }
  };

  body.querySelector('#b-run')?.addEventListener('click', run);
  setupHints(body, def, progress, save);
  if (already) {
    run();
    msg.className = 'puzzle-msg good';
    msg.textContent = '烽火协议已校准。下方为参考推演。';
  }
}
