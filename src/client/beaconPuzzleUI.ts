import type {
  BeaconEvent,
  BeaconProtocolConfig,
  BeaconProtocolPuzzleDef,
} from '../puzzles/index.ts';
import { simulateBeacon } from '../puzzles/index.ts';
import { esc } from './html.ts';
import { markSolved } from './progressActions.ts';
import { hintsHtml, setupHints } from './puzzleHintsUI.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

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
    ${hintsHtml()}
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
