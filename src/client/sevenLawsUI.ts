import { esc } from './html.ts';
import { markSolved } from './progressActions.ts';
import { hintsHtml, setupHints } from './puzzleHintsUI.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';
import {
  DSA_BOOKS,
  DSA_LIBRARY_PUZZLE,
  DSA_MAX_STEPS,
  HERB_FEATURES,
  HERB_SAMPLES,
  LLM_ORACLE_PUZZLE,
  ML_FORAGING_PUZZLE,
  ORACLE_MAX_PAGES,
  ORACLE_PAGES,
  ORACLE_QUESTION,
  RL_ACTION_ARROWS,
  RL_DEFAULT_CONFIG,
  RL_GOAL,
  RL_GRID_SIZE,
  RL_PUPPET_PUZZLE,
  RL_START,
  RL_TRAP,
  createDsaSearchState,
  dsaChoose,
  dsaMid,
  queryOracle,
  trainHerbClassifier,
  trainRlPuppet,
  type DsaChoice,
  type HerbFeature,
} from '../puzzles/sevenLaws.ts';

function solvePuzzle(
  progress: GameProgress,
  save: () => void,
  id: string,
  onSolved?: () => void,
): boolean {
  const first = markSolved(progress, id);
  save();
  if (first) onSolved?.();
  return first;
}

function puzzleHead(title: string, domain: string): string {
  return `<div class="puzzle-head"><h2>${esc(title)}</h2><span class="domain">${esc(domain)}</span></div>`;
}

/* -------------------------------------------------------------------------- */
/* 索引之律 · 大索引书库                                                       */
/* -------------------------------------------------------------------------- */

export function openDsaLibrary(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const def = DSA_LIBRARY_PUZZLE;
  const already = progress.lore.solvedPuzzles.includes(def.id);
  let state = createDsaSearchState();
  const body = ui.openModal(`
    ${puzzleHead(def.title, '索引之律 · BINARY SEARCH')}
    <div class="puzzle-obj">${esc(def.objective)}</div>
    <p class="muted">书架共 ${DSA_BOOKS.length} 卷，只允许 ${DSA_MAX_STEPS} 次询问。每次对比中间卷即可排除一半范围。</p>
    <div class="puzzle-stage" id="dsa-stage"></div>
    <div class="puzzle-msg" id="dsa-msg"></div>
    <div class="puzzle-actions">
      <button type="button" class="btn" id="dsa-reset">重新整理书架</button>
    </div>
    ${hintsHtml()}
  `);
  const stage = body.querySelector<HTMLElement>('#dsa-stage')!;
  const msg = body.querySelector<HTMLElement>('#dsa-msg')!;
  const render = (): void => {
    const mid = dsaMid(state);
    const book = DSA_BOOKS[mid]!;
    stage.innerHTML = `
      <div class="notice-grid">
        <div class="notice-item"><b>当前范围</b><span>第 ${state.lo + 1}–${state.hi + 1} 卷（共 ${state.hi - state.lo + 1} 卷）</span></div>
        <div class="notice-item"><b>询问次数</b><span>${state.steps} / ${DSA_MAX_STEPS}</span></div>
        <div class="notice-item"><b>中间卷：第 ${mid + 1} 卷</b><span>《${esc(book.title)}》</span></div>
      </div>
      <div class="action-row">
        <button type="button" class="btn" id="dsa-left" ${state.done ? 'disabled' : ''}>在左半边</button>
        <button type="button" class="btn primary" id="dsa-found" ${state.done ? 'disabled' : ''}>就是这本</button>
        <button type="button" class="btn" id="dsa-right" ${state.done ? 'disabled' : ''}>在右半边</button>
      </div>`;
    msg.className = `puzzle-msg ${state.done ? (state.won ? 'good' : 'bad') : ''}`;
    msg.textContent = state.message;
    const choose = (choice: DsaChoice): void => {
      if (state.done) return;
      state = dsaChoose(state, choice);
      render();
      if (state.won) solvePuzzle(progress, save, def.id, onSolved);
    };
    stage.querySelector('#dsa-left')?.addEventListener('click', () => choose('left'));
    stage.querySelector('#dsa-found')?.addEventListener('click', () => choose('found'));
    stage.querySelector('#dsa-right')?.addEventListener('click', () => choose('right'));
  };
  body.querySelector('#dsa-reset')?.addEventListener('click', () => {
    state = createDsaSearchState();
    render();
  });
  setupHints(body, def, progress, save);
  render();
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '书架已经恢复秩序。可以再次推演二分路径。';
  }
}

/* -------------------------------------------------------------------------- */
/* 归纳之律 · 训鹰辨药                                                         */
/* -------------------------------------------------------------------------- */

export function openMlForaging(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const def = ML_FORAGING_PUZZLE;
  const already = progress.lore.solvedPuzzles.includes(def.id);
  const defaults = new Set<HerbFeature>(['veins', 'smell']);
  const checks = HERB_FEATURES.map(
    (f) => `
      <label class="check-row">
        <input type="checkbox" data-feature="${f.key}" ${defaults.has(f.key) ? 'checked' : ''} />
        <b>${esc(f.label)}</b> · ${esc(f.hint)}
      </label>`,
  ).join('');
  const body = ui.openModal(`
    ${puzzleHead(def.title, '归纳之律 · LOGISTIC REGRESSION')}
    <div class="puzzle-obj">${esc(def.objective)}</div>
    <p class="muted">共 ${HERB_SAMPLES.length} 份样本（8 份训练、4 份验证）。模型只使用你勾选的特征进行逻辑回归；验证集才检验是否真正学会。</p>
    <div class="beacon-form">${checks}</div>
    <div class="puzzle-actions"><button type="button" class="btn primary" id="ml-train">训练辨药鹰</button></div>
    <div class="puzzle-msg" id="ml-msg"></div>
    <div class="notice-grid" id="ml-result"></div>
    ${hintsHtml()}
  `);
  const msg = body.querySelector<HTMLElement>('#ml-msg')!;
  const resultEl = body.querySelector<HTMLElement>('#ml-result')!;
  body.querySelector('#ml-train')?.addEventListener('click', () => {
    const active: HerbFeature[] = [];
    body.querySelectorAll<HTMLInputElement>('[data-feature]').forEach((el) => {
      if (el.checked) active.push(el.dataset.feature as HerbFeature);
    });
    if (active.length === 0) {
      msg.className = 'puzzle-msg bad';
      msg.textContent = '至少选择一个特征，辨药鹰才有线索可看。';
      return;
    }
    const res = trainHerbClassifier(HERB_SAMPLES, active);
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    resultEl.innerHTML = `
      <div class="notice-item ${res.trainAccuracy === 1 ? 'done' : ''}"><b>训练集准确率：${pct(res.trainAccuracy)}</b><span>模型见过的 8 份样本</span></div>
      <div class="notice-item ${res.valAccuracy === 1 ? 'done' : ''}"><b>验证集准确率：${pct(res.valAccuracy)}</b><span>模型没见过的 4 份样本</span></div>
      <div class="notice-item"><b>特征权重</b><span>${HERB_FEATURES.map((f) => `${esc(f.label)} ${res.weights[f.key].toFixed(2)}`).join(' · ')}</span></div>`;
    if (res.valAccuracy >= 1) {
      msg.className = 'puzzle-msg good';
      msg.textContent = '辨药鹰在验证集上全中——它学会了可迁移的规律，而不是死记训练样本。';
      solvePuzzle(progress, save, def.id, onSolved);
    } else {
      msg.className = 'puzzle-msg bad';
      msg.textContent =
        res.trainAccuracy >= 1
          ? '训练集全中、验证集却失手：模型过拟合了。去掉只在训练集里碰巧有效的特征再试。'
          : '训练集都没学会：再选择更有区分度的特征。';
    }
  });
  setupHints(body, def, progress, save);
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '辨药鹰已经校准。可以继续试验不同特征组合。';
  }
}

/* -------------------------------------------------------------------------- */
/* 试炼之律 · 习律傀儡                                                         */
/* -------------------------------------------------------------------------- */

function rlRange(
  id: string,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
): string {
  return `<div class="tp-row"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" /><output data-out="${id}">${value}</output></div>`;
}

export function openRlPuppet(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const def = RL_PUPPET_PUZZLE;
  const already = progress.lore.solvedPuzzles.includes(def.id);
  const d = RL_DEFAULT_CONFIG;
  const body = ui.openModal(`
    ${puzzleHead(def.title, '试炼之律 · Q-LEARNING')}
    <div class="puzzle-obj">${esc(def.objective)}</div>
    <p class="muted">4×4 网格：S 出生点，T 中央陷阱，G 目标。每一步 -${d.stepPenalty}，撞陷阱扣分，到达目标得分。调整奖励塑形后训练 600 回合。</p>
    ${rlRange('rl-goal', '目标奖励', 1, 20, 1, d.goalReward)}
    ${rlRange('rl-trap', '陷阱惩罚', 0, 20, 1, d.trapPenalty)}
    ${rlRange('rl-eps', '探索率 ε', 0, 0.8, 0.05, d.epsilon)}
    <div class="puzzle-actions"><button type="button" class="btn primary" id="rl-train">训练 600 回合</button></div>
    <div class="puzzle-msg" id="rl-msg"></div>
    <div class="agent-grid" id="rl-grid" style="grid-template-columns: repeat(4, 1fr)"></div>
    ${hintsHtml()}
  `);
  const msg = body.querySelector<HTMLElement>('#rl-msg')!;
  const grid = body.querySelector<HTMLElement>('#rl-grid')!;
  body.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((input) => {
    input.addEventListener('input', () => {
      const out = body.querySelector<HTMLElement>(`[data-out="${input.id}"]`);
      if (out) out.textContent = input.value;
    });
  });
  const drawGrid = (policy: readonly number[] | null): void => {
    let html = '';
    for (let i = 0; i < RL_GRID_SIZE * RL_GRID_SIZE; i++) {
      const mark = i === RL_START ? 'S ' : i === RL_GOAL ? 'G ' : i === RL_TRAP ? 'T ' : '';
      const arrow = policy ? RL_ACTION_ARROWS[policy[i] as 0 | 1 | 2 | 3] : '·';
      html += `<div class="agent-card ${i === RL_TRAP ? 'selected' : ''}"><b>${mark || arrow}</b><span>${mark ? arrow : `#${i}`}</span></div>`;
    }
    grid.innerHTML = html;
  };
  body.querySelector('#rl-train')?.addEventListener('click', () => {
    const val = (id: string): number =>
      Number(body.querySelector<HTMLInputElement>(`#${id}`)?.value ?? '0');
    const res = trainRlPuppet({
      goalReward: val('rl-goal'),
      trapPenalty: val('rl-trap'),
      epsilon: val('rl-eps'),
    });
    drawGrid(res.policy);
    if (res.goalReached && !res.hitTrap) {
      msg.className = 'puzzle-msg good';
      msg.textContent = `傀儡学会了安全路线：从 S 出发 ${res.stepsFromStart} 步抵达 G，避开中央陷阱。平均回报 ${res.averageReward.toFixed(2)}。`;
      solvePuzzle(progress, save, def.id, onSolved);
    } else {
      msg.className = 'puzzle-msg bad';
      msg.textContent = res.hitTrap
        ? '傀儡踩中了陷阱：陷阱惩罚相对目标奖励太低，或探索率太高导致策略未稳定。'
        : '傀儡没有学会到达目标：提高目标奖励、降低探索率或增加训练回合。';
    }
  });
  setupHints(body, def, progress, save);
  drawGrid(null);
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '习律傀儡已经完成奖励塑形。可以继续试验不同参数。';
  }
}

/* -------------------------------------------------------------------------- */
/* 言灵之律 · 回声神谕                                                         */
/* -------------------------------------------------------------------------- */

export function openLlmOracle(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  const def = LLM_ORACLE_PUZZLE;
  const already = progress.lore.solvedPuzzles.includes(def.id);
  const cards = ORACLE_PAGES.map(
    (p) => `
      <label class="check-row" style="align-items:flex-start">
        <input type="checkbox" data-page="${esc(p.id)}" />
        <span><b>${esc(p.title)}</b>（${p.kind === 'evidence' ? '原始记录' : p.kind === 'contradiction' ? '传闻' : '杂项'}）<br/>${esc(p.text)}</span>
      </label>`,
  ).join('');
  const body = ui.openModal(`
    ${puzzleHead(def.title, '言灵之律 · CONTEXT & GROUNDING')}
    <div class="puzzle-obj">${esc(def.objective)}</div>
    <p class="muted">神谕问题：<b>${esc(ORACLE_QUESTION)}</b>。耳室最多放入 ${ORACLE_MAX_PAGES} 页材料；神谕只依据这些页和内置先验作答。</p>
    <div class="beacon-form" style="grid-template-columns: 1fr">${cards}</div>
    <div class="muted">已选：<b id="oracle-count">0</b> / ${ORACLE_MAX_PAGES} 页</div>
    <div class="puzzle-actions"><button type="button" class="btn primary" id="oracle-ask">询问神谕</button></div>
    <div class="puzzle-msg" id="oracle-msg"></div>
    <div class="codex-card" id="oracle-result"></div>
    ${hintsHtml()}
  `);
  const msg = body.querySelector<HTMLElement>('#oracle-msg')!;
  const countEl = body.querySelector<HTMLElement>('#oracle-count')!;
  const resultEl = body.querySelector<HTMLElement>('#oracle-result')!;
  const selected = (): string[] =>
    Array.from(body.querySelectorAll<HTMLInputElement>('[data-page]:checked')).map(
      (el) => el.dataset.page ?? '',
    );
  body.querySelectorAll<HTMLInputElement>('[data-page]').forEach((el) => {
    el.addEventListener('change', () => {
      const chosen = selected();
      if (chosen.length > ORACLE_MAX_PAGES) {
        el.checked = false;
        msg.className = 'puzzle-msg bad';
        msg.textContent = `耳室最多只能放入 ${ORACLE_MAX_PAGES} 页材料。`;
      }
      countEl.textContent = String(selected().length);
    });
  });
  body.querySelector('#oracle-ask')?.addEventListener('click', () => {
    const res = queryOracle(selected());
    resultEl.innerHTML = `<h4>回声神谕：${esc(res.answer)}</h4>
      <p class="muted">依据：${res.citations.length ? esc(res.citations.join('、')) : '（无）'}</p>
      <p>${esc(res.verdict)}</p>`;
    if (res.grounded && !res.conflict) {
      msg.className = 'puzzle-msg good';
      msg.textContent = '有据的回答已通过来源核验，多舌圣像发出了平静的回声。';
      solvePuzzle(progress, save, def.id, onSolved);
    } else {
      msg.className = 'puzzle-msg bad';
      msg.textContent = res.conflict
        ? '耳室混入了与原书冲突的传闻，先核对来源再问。'
        : '回答虽然流畅，却缺少直接证据——这是幻觉。换入更可靠的材料。';
    }
  });
  setupHints(body, def, progress, save);
  if (already) {
    msg.className = 'puzzle-msg good';
    msg.textContent = '回声神谕已经通过核验。可以再次试验不同证据组合。';
  }
}

export type LawTrialKind = 'index' | 'eagle' | 'puppet' | 'oracle';

export function openLawTrial(
  kind: LawTrialKind,
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onSolved?: () => void,
): void {
  if (kind === 'index') openDsaLibrary(ui, progress, save, onSolved);
  else if (kind === 'eagle') openMlForaging(ui, progress, save, onSolved);
  else if (kind === 'puppet') openRlPuppet(ui, progress, save, onSolved);
  else openLlmOracle(ui, progress, save, onSolved);
}
