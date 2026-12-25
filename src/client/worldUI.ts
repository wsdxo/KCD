import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

export function renderWorldQuestHud(
  ui: UI,
  stage: GameProgress['questStage'],
  flags: Pick<GameProgress['flags'], 'token' | 'seal' | 'campCleared'>,
): void {
  if (stage === 0) {
    ui.setQuest('未接取委托', '前往灰栎村告示板（靠近后按 E）查看委托。');
  } else if (stage === 1 || stage === 2) {
    if (!flags.campCleared && !flags.token) {
      ui.setQuest('比武资格 · 鉴律令', '清剿东侧「林地土匪营地」，从守卫手中取回鉴律令。');
    } else if (!flags.seal) {
      ui.setQuest('比武资格 · 修会盖印', '前往东北「废弃修道院 · 七锁回廊」，以最少的松手解除死锁。');
    } else {
      ui.setQuest('比武资格 · 鉴律场', '凭证齐备。前往南方旧竞技场大门登记，进入鉴律场。');
    }
  } else if (stage === 3) {
    ui.setQuest('比武资格 · 鉴律场', '凭证齐备。前往南方旧竞技场大门登记，进入鉴律场。');
  } else {
    ui.setQuest('边陲的校准者', '主线试炼完成。可校准山脊烽火台、读手稿，或在鉴律场训练与匹配。');
  }
}

export function renderWorldPlayerHud(
  ui: UI,
  view: {
    loadout: string;
    hp: number;
    maxHp: number;
    stamina: number;
    maxStamina: number;
    gold: number;
    solvedPuzzles: number;
    trialsWon: number;
  },
): void {
  const trialText = view.trialsWon > 0 ? ` · 试炼 ${view.trialsWon}` : '';
  ui.updatePlayer({
    name: '归序者',
    loadout: view.loadout,
    hp: view.hp,
    maxHp: view.maxHp,
    stamina: view.stamina,
    maxStamina: view.maxStamina,
    status: `金币 ${view.gold} · 已解机关 ${view.solvedPuzzles} / 7${trialText}`,
  });
}

export function openWorldPauseModal(
  ui: UI,
  view: {
    questStage: number;
    gold: number;
    solvedPuzzles: number;
    readDocs: number;
    unlockedCodex: number;
  },
  actions: { onSaveTitle: () => void; onQuit: () => void; onHelp: () => void },
): void {
  const body = ui.openModal(`
    <div class="kicker">PAUSED</div>
    <h2>暂歇 · 归序者</h2>
    <p class="muted">当前进度会随时写入浏览器本地存档。再次点击画面可重新锁定鼠标。</p>
    <div class="notice-grid">
      <div class="notice-item"><b>进度</b><span>主线阶段 ${view.questStage} / 4 · 金币 ${view.gold} · 已解机关 ${view.solvedPuzzles} / 7 · 手稿 ${view.readDocs} 篇 · Codex ${view.unlockedCodex} 条</span></div>
    </div>
    <div class="action-row">
      <button class="btn primary" id="pause-resume">继续探索</button>
      <button class="btn" id="pause-save-title">保存并返回标题</button>
      <button class="btn" id="pause-quit">保存并退出游戏</button>
      <button class="btn" id="pause-help">操作说明</button>
    </div>
  `);
  body.querySelector('#pause-resume')?.addEventListener('click', () => ui.closeModal());
  body.querySelector('#pause-save-title')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onSaveTitle();
  });
  body.querySelector('#pause-quit')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onQuit();
  });
  body.querySelector('#pause-help')?.addEventListener('click', () => actions.onHelp());
}

export function openArenaGateModal(ui: UI, flags: { token: boolean; seal: boolean }): void {
  const missing: string[] = [];
  if (!flags.token) missing.push('鉴律令（清剿林地土匪营地）');
  if (!flags.seal) missing.push('修会盖印（疏通废弃修道院七锁回廊）');
  const body = ui.openModal(`
    <div class="kicker">THE PROVING GROUNDS</div>
    <h2>旧竞技场大门</h2>
    <p>司钟卫守在门内，只看两样东西：</p>
    <div class="notice-grid">
      <div class="notice-item ${flags.token ? 'done' : ''}"><b>鉴律令 ${flags.token ? '✓' : '—'}</b><span>${flags.token ? '已取得。' : '从东侧林地土匪营地取回。'}</span></div>
      <div class="notice-item ${flags.seal ? 'done' : ''}"><b>修会盖印 ${flags.seal ? '✓' : '—'}</b><span>${flags.seal ? '已取得。' : '疏通东北废弃修道院的七锁回廊。'}</span></div>
    </div>
    <p class="muted">尚缺：${missing.join('、')}。你也可以随时返回标题界面，从「进入鉴律场」使用训练场或在线匹配。</p>
    <div class="action-row"><button class="btn primary" id="arena-gate-ok">我明白了</button></div>
  `);
  body.querySelector('#arena-gate-ok')?.addEventListener('click', () => ui.closeModal());
}
