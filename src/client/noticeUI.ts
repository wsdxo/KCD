import { esc } from './html.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

export function openNotice(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  onQuestChange: () => void,
  onStartBounty?: () => void,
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
      <div class="notice-item ${f.campCleared ? '' : 'locked'}">
        <b>悬赏 · 流亡队长</b>
        <span>${f.campCleared ? '铁壁盾卫护阵、嗜血队长半血狂暴。击败后获得 80 金币 + 3 绷带，并按词缀敌人追加精英战利品（+20 金币）。' : '清剿林地土匪营地后开放。'}</span>
        ${
          f.campCleared && onStartBounty
            ? '<div class="action-row"><button class="btn primary" id="bounty-start">接下悬赏并迎战</button></div>'
            : ''
        }
      </div>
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
    openNotice(ui, progress, save, onQuestChange, onStartBounty);
  });
  body.querySelector('#bounty-start')?.addEventListener('click', () => {
    ui.closeModal(true);
    onStartBounty?.();
  });
  body.querySelector('#notice-close')?.addEventListener('click', () => ui.closeModal());
}
