import type { AIPresetName, DuelAIConfig } from '../sim/ai.ts';
import type { UI } from './ui.ts';

export type TrainStat =
  | 'aggression'
  | 'guardSkill'
  | 'parrySkill'
  | 'dodgeSkill'
  | 'guardBreakSkill'
  | 'feintSkill'
  | 'comboSkill';

export const PRESET_ORDER: readonly AIPresetName[] = ['novice', 'adept', 'master'];
export const PRESET_LABEL: Record<AIPresetName, string> = {
  novice: '新手',
  adept: '熟练',
  master: '大师',
};

const TRAIN_SLIDERS: readonly { key: TrainStat; label: string }[] = [
  { key: 'aggression', label: '进攻' },
  { key: 'guardSkill', label: '格挡' },
  { key: 'parrySkill', label: '弹反' },
  { key: 'dodgeSkill', label: '闪避' },
  { key: 'guardBreakSkill', label: '破防' },
  { key: 'feintSkill', label: '佯攻' },
  { key: 'comboSkill', label: '连招' },
];

export type TrainingPanelView =
  | { kind: 'dummy'; statsText: string }
  | { kind: 'ai'; preset: AIPresetName; cfg: DuelAIConfig; statsText: string };

export interface TrainingPanelHandlers {
  onBack: () => void;
  onReset: () => void;
  onPreset: (preset: AIPresetName) => void;
  onStatChange: (key: TrainStat, percent: number) => void;
}

export function trainingStatsText(dealt: number, elapsedSec: number, hits: number): string {
  const dps = dealt / Math.max(1, elapsedSec);
  return `累计伤害 ${dealt} · DPS ${dps.toFixed(1)} · 命中 ${hits} 次`;
}

export function updateTrainingStats(
  ui: UI,
  stats: { dealt: number; time: number; hits: number },
): void {
  const el = ui.trainingPanel.querySelector<HTMLElement>('#tp-stats');
  if (el) el.textContent = trainingStatsText(stats.dealt, stats.time, stats.hits);
}

export function trainingPuppetName(kind: 'dummy' | 'ai', preset: AIPresetName): string {
  return kind === 'dummy' ? '习律傀儡 · 木桩' : `陪练傀儡 · ${PRESET_LABEL[preset]}`;
}

export function trainingDummyHpText(hp: number, maxHp: number): string {
  return `${Math.max(0, Math.ceil(hp))} / ${maxHp} 耐久`;
}

export function trainingOutcomeToast(win: boolean): string {
  return win ? '陪练傀儡已倒下 · 稍后自动重置' : '训练落败 · 稍后自动重置';
}

export function renderTrainingPanel(
  ui: UI,
  view: TrainingPanelView,
  handlers: TrainingPanelHandlers,
): void {
  if (view.kind === 'dummy') {
    ui.showTrainingPanel(`
      <h3>训练场 · 静态傀儡</h3>
      <div class="tp-note">木桩不会反击，拥有 1000 点耐久，并固定以「上段」架势格挡（右上角可读）。按 1 / 3 切到左或右架势攻击即可命中；适合练习三向架势、连招、破防、弹反空挥与流血叠加。</div>
      <div class="tp-stats" id="tp-stats">${view.statsText}</div>
      <div class="tp-actions">
        <button type="button" id="tp-reset">重置木桩 (R)</button>
        <button type="button" id="tp-back">返回准备区</button>
      </div>
    `);
  } else {
    const presetBtns = PRESET_ORDER.map(
      (p) =>
        `<button type="button" data-preset="${p}" class="${view.preset === p ? 'on' : ''}">${PRESET_LABEL[p]}</button>`,
    ).join('');
    const sliders = TRAIN_SLIDERS.map((slider) => {
      const value = Math.round(view.cfg[slider.key] * 100);
      return `<div class="tp-row"><span>${slider.label}</span><input type="range" min="0" max="100" step="5" value="${value}" data-stat="${slider.key}" /><output data-out="${slider.key}">${value}</output></div>`;
    }).join('');
    ui.showTrainingPanel(`
      <h3>训练场 · 陪练傀儡</h3>
      <div class="tp-note">使用与在线决斗相同的规则与轻甲；陪练对手持标准化长剑，你使用主世界当前装备。选择预设或拖动参数，实时改变对手倾向。</div>
      <div class="tp-presets">${presetBtns}</div>
      ${sliders}
      <div class="tp-stats" id="tp-stats">${view.statsText}</div>
      <div class="tp-actions">
        <button type="button" id="tp-reset">重置回合 (R)</button>
        <button type="button" id="tp-back">返回准备区</button>
      </div>
    `);
  }

  const panel = ui.trainingPanel;
  panel.querySelector('#tp-back')?.addEventListener('click', handlers.onBack);
  panel.querySelector('#tp-reset')?.addEventListener('click', handlers.onReset);
  panel.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset as AIPresetName | undefined;
      if (!preset || !PRESET_ORDER.includes(preset)) return;
      handlers.onPreset(preset);
    });
  });
  panel.querySelectorAll<HTMLInputElement>('[data-stat]').forEach((slider) => {
    slider.addEventListener('input', () => {
      const key = slider.dataset.stat as TrainStat | undefined;
      if (!key) return;
      const percent = Math.max(0, Math.min(100, Number(slider.value) || 0));
      handlers.onStatChange(key, percent);
      const out = panel.querySelector<HTMLElement>(`[data-out="${key}"]`);
      if (out) out.textContent = String(Math.round(percent));
      panel.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) => b.classList.remove('on'));
    });
  });
}
