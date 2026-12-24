import type { WorldLayoutDef } from '../data/world.ts';
import { esc } from './html.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';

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
