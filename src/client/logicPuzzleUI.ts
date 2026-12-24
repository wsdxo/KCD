import type { LogicCircuitPuzzleDef } from '../puzzles/index.ts';
import {
  evaluateLogicCircuit,
  isLogicCircuitSolution,
  solveLogicCircuit,
} from '../puzzles/index.ts';
import { esc } from './html.ts';
import { markSolved } from './progressActions.ts';
import { hintsHtml, setupHints } from './puzzleHintsUI.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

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
    ${hintsHtml()}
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
