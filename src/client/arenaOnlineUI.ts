import type { CombatantState, Lane } from '../data/combatTypes.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type { Side } from '../online/protocol.ts';
import { combatantStatus, enemyCardInfo } from './combatFeedback.ts';
import { esc } from './html.ts';
import type { RoundHudInfo, UI } from './ui.ts';

export function onlineRoundHud(
  roomCode: string,
  round: number,
  score: [number, number],
  bestOf: number,
): RoundHudInfo {
  return {
    title: `镜厅决斗 · 第 ${round} 回合`,
    sub: `五局三胜 · 房间 ${roomCode}`,
    score,
    bestOf,
  };
}

export function onlineIntroBanner(roomCode: string, opponentName: string): string {
  return `房间 ${roomCode} · 对手：${opponentName} · 延迟 -- · 点击画面锁定鼠标`;
}

export function onlineLiveBanner(
  roomCode: string,
  opponentName: string,
  ping: number,
  you: Side,
): string {
  const pingText = ping > 0 ? `${ping} ms` : '--';
  return `房间 ${roomCode} · 对手：${opponentName} · 延迟 ${pingText} · 你执${you === 'p1' ? '左位' : '右位'}`;
}

function onlineResultLine(win: boolean, forfeit: boolean): string {
  if (forfeit) {
    return win ? '对手离开了镜厅，本局判你获胜。' : '决斗因连接中断而结束。';
  }
  return win
    ? '你的剑尖停在对手喉前半寸。镜厅记下了这一次胜利。'
    : '对手的节奏压过了你。整理架势，下一局再战。';
}

export function openOnlineConnectionLostModal(
  ui: UI,
  actions: { onClose: () => void; onReturn: () => void },
): void {
  const body = ui.openModal(
    `
    <div class="kicker">CONNECTION LOST</div>
    <h2>与镜厅的连接中断</h2>
    <p>可能是服务器已停止，或网络暂时断开。未结束的对局不会保留比分。</p>
    <p class="muted">在线决斗需要服务器运行（<code>npm start</code>）。离线时仍可返回准备区使用训练场。</p>
    <div class="action-row"><button class="btn primary" id="net-lost-ok">返回准备区</button></div>
  `,
    actions.onClose,
  );
  body.querySelector('#net-lost-ok')?.addEventListener('click', actions.onReturn);
}

export interface OnlineResultView {
  win: boolean;
  forfeit: boolean;
  yourScore: number;
  oppScore: number;
  opponentName: string;
  roomCode: string;
  pvpWins: number;
  pvpLosses: number;
}

export interface OnlineResultActions {
  onClose: () => void;
  onReturn: () => void;
  /** Returns true when a rematch request was sent and the button should wait for the opponent. */
  onRematch: () => boolean;
}

export function openOnlineResultModal(
  ui: UI,
  view: OnlineResultView,
  actions: OnlineResultActions,
): void {
  const canRematch = !view.forfeit;
  const resultLine = onlineResultLine(view.win, view.forfeit);
  const body = ui.openModal(
    `
    <div class="kicker">MIRROR HALL · ${view.win ? 'VICTORY' : 'DEFEAT'}</div>
    <h2>${view.win ? '决斗胜利' : '决斗落败'}</h2>
    <p>${esc(resultLine)}</p>
    <div class="notice-grid">
      <div class="notice-item done"><b>比分 ${view.yourScore} : ${view.oppScore}</b><span>对手：${esc(view.opponentName)} · 房间 ${esc(view.roomCode)} · 五局三胜</span></div>
      <div class="notice-item"><b>生涯战绩</b><span>在线胜利 ${view.pvpWins} · 落败 ${view.pvpLosses}</span></div>
    </div>
    <div class="action-row">
      <button class="btn primary" id="online-rematch" ${canRematch ? '' : 'disabled'}>${canRematch ? '再来一局' : '对手已离开'}</button>
      <button class="btn" id="online-hub">返回准备区</button>
    </div>
  `,
    actions.onClose,
  );
  const rematchBtn = body.querySelector<HTMLButtonElement>('#online-rematch');
  rematchBtn?.addEventListener('click', () => {
    if (!actions.onRematch()) return;
    if (rematchBtn) {
      rematchBtn.disabled = true;
      rematchBtn.textContent = '等待对手确认…';
    }
  });
  body.querySelector('#online-hub')?.addEventListener('click', actions.onReturn);
}

export function updateOnlineRematchButton(disabled: boolean, label: string): void {
  const btn = document.getElementById('online-rematch') as HTMLButtonElement | null;
  if (!btn) return;
  btn.disabled = disabled;
  btn.textContent = label;
}

export interface OnlineHudView {
  local: CombatantState;
  opp: CombatantState;
  sim: CombatSim;
  you: Side;
  opponentName: string;
  roomCode: string;
  yourKitName: string;
  round: number;
  score: [number, number];
  bestOf: number;
  ping: number;
  playing: boolean;
  stance: Lane;
  showBanner: boolean;
}

export function renderOnlineHud(ui: UI, view: OnlineHudView): void {
  const local = view.local;
  ui.updatePlayer({
    name: '归序者',
    loadout: `${view.yourKitName} · 轻甲`,
    hp: local.hp,
    maxHp: local.maxHp,
    stamina: local.stamina,
    maxStamina: local.maxStamina,
    status: combatantStatus(local, view.sim, true),
  });
  ui.setStance(
    view.playing ? view.stance : (local.currentAction?.lane ?? local.stance),
  );
  ui.updateCombatants([
    enemyCardInfo(view.opp, view.sim, { name: view.opponentName, target: true }),
  ]);
  ui.setRound(onlineRoundHud(view.roomCode, view.round, view.score, view.bestOf));
  if (view.showBanner) {
    ui.setOnlineBanner(onlineLiveBanner(view.roomCode, view.opponentName, view.ping, view.you));
  }
}
