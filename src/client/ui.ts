import * as THREE from 'three';
import type { Lane } from '../data/combatTypes.ts';

export interface CombatantCardInfo {
  id: string;
  name: string;
  affix?: string;
  affixDesc?: string;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  stance: Lane;
  lane?: Lane;
  target?: boolean;
  dead?: boolean;
  status?: string;
  hpText?: string;
}

export interface PlayerHudInfo {
  name?: string;
  loadout?: string;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  status?: string;
}

export interface RoundHudInfo {
  title: string;
  sub?: string;
  score?: [number, number];
  bestOf?: number;
}

export interface ThreatInfo {
  lane: Lane;
  tempo: 'fast' | 'slow';
  ticks: number;
  parryWindow?: number;
  /** 0 at attack start → 1 when the pending hit lands (drives the countdown bar). */
  progress: number;
  category: 'attack' | 'guardBreak';
  parryable: boolean;
  blockable: boolean;
  blockingNow: boolean;
  busy?: boolean;
}

interface EnemyCardRefs {
  root: HTMLElement;
  name: HTMLElement;
  affix: HTMLElement;
  hp: HTMLElement;
  hpText: HTMLElement;
  st: HTMLElement;
  status: HTMLElement;
  pips: Record<Lane, HTMLElement>;
}

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing DOM element #${id}`);
  return node as T;
}

function pct(v: number, max: number): string {
  if (!(max > 0)) return '0%';
  return `${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%`;
}

const LANE_LABEL: Record<Lane, string> = { left: '左', top: '上', right: '右' };
const LANE_GLYPH: Record<Lane, string> = { left: '◀', top: '▲', right: '▶' };

export class UI {
  readonly title = el('title');
  readonly hud = el('hud');
  readonly arenaHub = el('arena-hub');
  readonly modal = el('modal');
  readonly modalBody = el('modal-body');
  readonly modalClose = el<HTMLButtonElement>('modal-close');
  readonly toastEl = el('toast');
  readonly dmgLayer = el('dmg-layer');
  readonly fadeEl = el('fade');
  readonly onlineBanner = el('online-banner');

  readonly btnStartWorld = el<HTMLButtonElement>('btn-start-world');
  readonly btnNewGame = el<HTMLButtonElement>('btn-new-game');
  readonly btnOpenArena = el<HTMLButtonElement>('btn-open-arena');
  readonly btnOpenEditor = el<HTMLButtonElement>('btn-open-editor');
  readonly btnHelp = el<HTMLButtonElement>('btn-help');
  readonly btnQuitGame = el<HTMLButtonElement>('btn-quit-game');
  readonly titleMeta = el('title-meta');
  readonly exitScreen = el('exit-screen');
  readonly exitTitle = el('exit-title');
  readonly exitDesc = el('exit-desc');
  readonly exitSub = el('exit-sub');
  readonly exitClose = el<HTMLButtonElement>('exit-close');
  readonly exitStay = el<HTMLButtonElement>('exit-stay');

  readonly promptEl = el('prompt');
  readonly promptText = el('prompt-text');
  readonly questTitle = el('quest-title');
  readonly questText = el('quest-text');
  readonly compassPlace = el('compass-place');
  readonly compassSub = el('compass-sub');
  readonly worldClock = el('world-clock');
  readonly hpFill = el('hp-fill');
  readonly hpText = el('hp-text');
  readonly staminaFill = el('stamina-fill');
  readonly statusText = el('status-text');
  readonly playerName = el('player-name');
  readonly playerLoadout = el('player-loadout');
  readonly enemyList = el('enemy-list');
  readonly roundBox = el('round-box');
  readonly roundTitle = el('combat-title');
  readonly roundPips = el('round-pips');
  readonly roundSub = el('combat-sub');
  readonly stanceBar = el('stance-bar');
  readonly threatWarning = el('threat-warning');
  readonly threatArrow = el('threat-arrow');
  readonly threatMain = el('threat-main');
  readonly threatHint = el('threat-hint');
  readonly threatTicks = el('threat-ticks');
  readonly threatBar = el('threat-bar');
  readonly threatMarker = el('threat-marker');
  readonly tmArrow = el('tm-arrow');
  readonly tmLane = el('tm-lane');
  readonly tmTicks = el('tm-ticks');
  readonly trainingPanel = el('training-panel');

  readonly hubStatus = el('hub-status');
  readonly arenaQuickMatch = el<HTMLButtonElement>('arena-quick-match');
  readonly arenaCreateRoom = el<HTMLButtonElement>('arena-create-room');
  readonly arenaJoinRoom = el<HTMLButtonElement>('arena-join-room');
  readonly arenaRoomCode = el<HTMLInputElement>('room-code');
  readonly arenaKitSelect = el<HTMLSelectElement>('arena-kit-select');
  readonly arenaLeave = el<HTMLButtonElement>('arena-leave');
  readonly arenaTrainDummy = el<HTMLButtonElement>('arena-train-dummy');
  readonly arenaTrainAi = el<HTMLButtonElement>('arena-train-ai');

  private enemySig = '';
  private enemyCards = new Map<string, EnemyCardRefs>();
  private modalOnClose: (() => void) | null = null;
  private toastTimer = 0;
  private stanceEls: Record<Lane, HTMLElement>;
  private threatLane: Lane | null = null;

  constructor() {
    const stanceRoot = this.stanceBar.querySelectorAll<HTMLElement>('.stances > div');
    this.stanceEls = {
      left: stanceRoot[0]!,
      top: stanceRoot[1]!,
      right: stanceRoot[2]!,
    };

    this.modalClose.addEventListener('click', () => this.closeModal());
    this.modal.addEventListener('mousedown', (e) => {
      if (e.target === this.modal) this.closeModal();
    });
    this.exitClose.addEventListener('click', () => {
      window.close();
      window.setTimeout(() => {
        if (!document.hidden) {
          this.exitDesc.textContent = '浏览器阻止了自动关闭，请手动点击浏览器标签页上的 × 关闭此页面。';
        }
      }, 180);
    });
  }

  /* ---------------- boot / screens ---------------- */

  boot(progress: number, text: string): void {
    const bar = document.getElementById('boot-bar');
    const sub = document.getElementById('boot-sub');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    if (sub) sub.textContent = text;
  }

  bootDone(): void {
    const boot = document.getElementById('boot');
    if (!boot) return;
    boot.classList.add('done');
    window.setTimeout(() => boot.remove(), 750);
  }

  showTitle(meta?: string): void {
    this.title.classList.remove('hidden');
    if (meta != null) this.titleMeta.textContent = meta;
  }

  hideTitle(): void {
    this.title.classList.add('hidden');
  }

  showExitScreen(serverStopped: boolean): void {
    if (serverStopped) {
      this.exitTitle.textContent = '已保存并退出';
      this.exitDesc.textContent = '本地游戏服务已停止，可以安全关闭此标签页或浏览器窗口。';
      this.exitSub.textContent = '下次双击「启动游戏.bat」即可重新开始；标题界面会显示「继续旅程」。';
      this.exitStay.classList.add('hidden');
    } else {
      this.exitTitle.textContent = '进度已保存';
      this.exitDesc.textContent = '当前进度已写入本地存档。浏览器通常不允许网页直接关闭标签页，请手动关闭此窗口。';
      this.exitSub.textContent = '如果仍想继续游玩，可以点击「返回标题」。';
      this.exitStay.classList.remove('hidden');
    }
    this.exitScreen.classList.remove('hidden');
  }

  hideExitScreen(): void {
    this.exitScreen.classList.add('hidden');
  }

  showArenaHub(): void {
    this.arenaHub.classList.remove('hidden');
  }

  hideArenaHub(): void {
    this.arenaHub.classList.add('hidden');
  }

  setHubStatus(text: string): void {
    this.hubStatus.textContent = text;
  }

  setOnlineBanner(text: string | null): void {
    if (!text) {
      this.onlineBanner.classList.add('hidden');
      return;
    }
    this.onlineBanner.textContent = text;
    this.onlineBanner.classList.remove('hidden');
  }

  setWorldClock(text: string): void {
    this.worldClock.textContent = text;
  }

  /* ---------------- fade / modal / toast ---------------- */

  fadeThrough(cb: () => void, ms = 230): void {
    this.fadeEl.classList.add('on');
    window.setTimeout(() => {
      try {
        cb();
      } finally {
        window.setTimeout(() => this.fadeEl.classList.remove('on'), 40);
      }
    }, ms);
  }

  isModalOpen(): boolean {
    return !this.modal.classList.contains('hidden');
  }

  openModal(html: string, onClose?: () => void): HTMLElement {
    this.modalOnClose = onClose ?? null;
    this.modalBody.innerHTML = html;
    this.modal.classList.remove('hidden');
    this.modalBody.scrollTop = 0;
    this.modal.querySelector('.modal-box')?.scrollTo?.(0, 0);
    return this.modalBody;
  }

  closeModal(silent = false): void {
    if (this.modal.classList.contains('hidden')) return;
    this.modal.classList.add('hidden');
    const fn = this.modalOnClose;
    this.modalOnClose = null;
    if (!silent && fn) fn();
  }

  toast(text: string, ms = 2300): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  floatText(world: THREE.Vector3, camera: THREE.Camera, text: string, cls = ''): void {
    const v = world.clone().project(camera);
    if (v.z < -1 || v.z > 1.2) return;
    const w = this.dmgLayer.clientWidth;
    const h = this.dmgLayer.clientHeight;
    const x = Math.max(30, Math.min(w - 30, (v.x * 0.5 + 0.5) * w));
    const y = Math.max(40, Math.min(h - 60, (-v.y * 0.5 + 0.5) * h));
    const span = document.createElement('span');
    span.className = `dmg ${cls}`.trim();
    span.textContent = text;
    span.style.left = `${x.toFixed(1)}px`;
    span.style.top = `${y.toFixed(1)}px`;
    this.dmgLayer.appendChild(span);
    window.setTimeout(() => span.remove(), 880);
  }

  /* ---------------- HUD ---------------- */

  setHudMode(mode: 'none' | 'world' | 'combat' | 'training' | 'online'): void {
    if (mode === 'none') {
      this.setThreatWarning(null);
      this.hud.classList.add('hidden');
      return;
    }
    this.hud.classList.remove('hidden');
    this.hud.dataset.mode = mode;
    if (mode !== 'world') this.hidePrompt();
    if (mode === 'world') this.setThreatWarning(null);
  }

  updatePlayer(info: PlayerHudInfo): void {
    if (info.name != null) this.playerName.textContent = info.name;
    if (info.loadout != null) this.playerLoadout.textContent = info.loadout;
    this.hpFill.style.width = pct(info.hp, info.maxHp);
    this.hpText.textContent = `${Math.ceil(Math.max(0, info.hp))} / ${Math.round(info.maxHp)}`;
    this.staminaFill.style.width = pct(info.stamina, info.maxStamina);
    this.statusText.textContent = info.status ?? '就绪';
  }

  setQuest(title: string, text: string): void {
    this.questTitle.textContent = title;
    this.questText.textContent = text;
  }

  setCompass(place: string, sub: string): void {
    this.compassPlace.textContent = place;
    this.compassSub.textContent = sub;
  }

  setStance(lane: Lane): void {
    (['left', 'top', 'right'] as const).forEach((l) => {
      this.stanceEls[l].classList.toggle('on', l === lane);
    });
  }

  setThreatWarning(info: ThreatInfo | null): void {
    if (!info) {
      if (!this.threatWarning.classList.contains('hidden')) this.threatWarning.classList.add('hidden');
      this.hideThreatMarker();
      if (this.threatLane) {
        this.stanceEls[this.threatLane].classList.remove('incoming');
        this.threatLane = null;
      }
      return;
    }
    (['left', 'top', 'right'] as const).forEach((l) => {
      this.stanceEls[l].classList.toggle('incoming', l === info.lane);
    });
    this.threatLane = info.lane;
    this.threatWarning.classList.remove('hidden');
    this.threatWarning.classList.toggle('gb', info.category === 'guardBreak');
    const parryWindow = Math.max(0, info.parryWindow ?? 8);
    const urgent = info.category === 'guardBreak' ? info.ticks <= 6 : info.ticks <= parryWindow;
    this.threatWarning.classList.toggle('urgent', urgent);
    const lname = LANE_LABEL[info.lane];
    const key = info.lane === 'left' ? '1' : info.lane === 'top' ? '2' : '3';
    const ticks = Math.max(1, Math.ceil(info.ticks));
    if (info.category === 'guardBreak') {
      this.threatArrow.textContent = '⚠';
      this.threatMain.textContent = '破防来袭';
      this.threatHint.textContent = '不可格挡：倒计时 ≤4t 按 空格 闪避，或抢先攻击';
    } else {
      this.threatArrow.textContent = LANE_GLYPH[info.lane];
      this.threatMain.textContent = `${info.tempo === 'slow' ? '慢刀' : '快刀'} · ${lname}段来袭`;
      const parryText = !info.parryable
        ? ''
        : info.ticks <= parryWindow
          ? ' · 右键/K 弹反！'
          : ` · ≤${parryWindow}t 右键/K 弹反`;
      if (info.busy) {
        this.threatHint.textContent = '动作/硬直中：按空格闪避 · 提前收招';
      } else if (info.blockingNow) {
        this.threatHint.textContent = `已对上「${lname}」架势：将自动格挡${parryText}`;
      } else {
        this.threatHint.textContent = `按 ${key} 切到「${lname}」自动格挡${parryText}`;
      }
    }
    this.threatTicks.textContent = String(ticks);
    this.threatBar.style.width = `${Math.max(0, Math.min(100, (1 - info.progress) * 100)).toFixed(1)}%`;
  }

  hideThreatMarker(): void {
    if (!this.threatMarker.classList.contains('hidden')) this.threatMarker.classList.add('hidden');
  }

  /** Project the attacking enemy into screen space and show a large lane glyph above their head. */
  setWorldThreatMarker(
    world: THREE.Vector3 | null,
    camera: THREE.Camera,
    info: { lane: Lane; ticks: number; category: 'attack' | 'guardBreak' } | null,
  ): void {
    if (!world || !info) {
      this.hideThreatMarker();
      return;
    }
    const v = world.clone().project(camera);
    const w = this.hud.clientWidth || window.innerWidth;
    const h = this.hud.clientHeight || window.innerHeight;
    if (v.z < -1 || v.z > 1) {
      this.hideThreatMarker();
      return;
    }
    const x = Math.max(76, Math.min(w - 76, (v.x * 0.5 + 0.5) * w));
    const y = Math.max(96, Math.min(h - 188, (-v.y * 0.5 + 0.5) * h));
    this.threatMarker.style.left = `${x.toFixed(1)}px`;
    this.threatMarker.style.top = `${y.toFixed(1)}px`;
    const gb = info.category === 'guardBreak';
    this.threatMarker.classList.toggle('gb', gb);
    this.tmArrow.textContent = gb ? '⚠' : LANE_GLYPH[info.lane];
    this.tmLane.textContent = gb ? '空格闪避' : `${LANE_LABEL[info.lane]}段`;
    this.tmTicks.textContent = `${Math.max(1, Math.ceil(info.ticks))}t`;
    this.threatMarker.classList.remove('hidden');
  }

  showPrompt(text: string): void {
    if (this.promptText.textContent !== text) this.promptText.textContent = text;
    this.promptEl.classList.remove('hidden');
  }

  hidePrompt(): void {
    this.promptEl.classList.add('hidden');
  }

  updateCombatants(entries: CombatantCardInfo[]): void {
    const sig = entries.map((e) => e.id).join('|');
    if (sig !== this.enemySig) {
      this.enemySig = sig;
      this.enemyCards.clear();
      this.enemyList.innerHTML = '';
      for (const e of entries) {
        const card = document.createElement('div');
        card.className = 'enemy-card';
        card.dataset.id = e.id;
        card.innerHTML =
          `<div class="enemy-top"><b class="e-name"></b><span class="enemy-affix hidden"></span><span class="enemy-stance">` +
          `<i class="lane-pip" data-lane="left">左</i><i class="lane-pip" data-lane="top">上</i><i class="lane-pip" data-lane="right">右</i>` +
          `</span></div>` +
          `<div class="bar hp"><i class="e-hp"></i><span class="e-hp-text"></span></div>` +
          `<div class="bar st"><i class="e-st"></i></div>` +
          `<div class="enemy-status"></div>`;
        this.enemyList.appendChild(card);
        const pips = card.querySelectorAll<HTMLElement>('.lane-pip');
        this.enemyCards.set(e.id, {
          root: card,
          name: card.querySelector<HTMLElement>('.e-name')!,
          affix: card.querySelector<HTMLElement>('.enemy-affix')!,
          hp: card.querySelector<HTMLElement>('.e-hp')!,
          hpText: card.querySelector<HTMLElement>('.e-hp-text')!,
          st: card.querySelector<HTMLElement>('.e-st')!,
          status: card.querySelector<HTMLElement>('.enemy-status')!,
          pips: { left: pips[0]!, top: pips[1]!, right: pips[2]! },
        });
      }
    }
    for (const e of entries) {
      const ref = this.enemyCards.get(e.id);
      if (!ref) continue;
      ref.root.classList.toggle('target', !!e.target);
      ref.root.classList.toggle('dead', !!e.dead);
      ref.name.textContent = e.name;
      ref.affix.textContent = e.affix ? `【${e.affix}】` : '';
      ref.affix.title = e.affixDesc ?? '';
      ref.affix.classList.toggle('hidden', !e.affix);
      ref.hp.style.width = pct(e.hp, e.maxHp);
      ref.hpText.textContent = e.hpText ?? `${Math.ceil(Math.max(0, e.hp))} / ${Math.round(e.maxHp)}`;
      ref.st.style.width = pct(e.stamina, e.maxStamina);
      ref.status.textContent = e.status ?? '';
      const lane = e.lane ?? e.stance;
      (['left', 'top', 'right'] as const).forEach((l) => {
        ref.pips[l].classList.toggle('on', l === lane);
      });
    }
  }

  clearCombatants(): void {
    this.enemySig = '';
    this.enemyCards.clear();
    this.enemyList.innerHTML = '';
  }

  setRound(info: RoundHudInfo | null): void {
    if (!info) {
      this.roundBox.classList.add('hidden');
      return;
    }
    this.roundBox.classList.remove('hidden');
    this.roundTitle.textContent = info.title;
    this.roundSub.textContent = info.sub ?? '';
    this.roundSub.style.display = info.sub ? '' : 'none';
    this.roundPips.innerHTML = '';
    if (info.score) {
      const bestOf = info.bestOf ?? 5;
      const [a, b] = info.score;
      for (let i = 0; i < bestOf; i++) {
        const pip = document.createElement('i');
        pip.className = 'round-pip';
        if (i < a) pip.classList.add('won');
        else if (i < a + b) pip.classList.add('lost');
        this.roundPips.appendChild(pip);
      }
    }
  }

  showTrainingPanel(html: string): void {
    this.trainingPanel.innerHTML = html;
    this.trainingPanel.classList.remove('hidden');
  }

  hideTrainingPanel(): void {
    this.trainingPanel.classList.add('hidden');
    this.trainingPanel.innerHTML = '';
  }

  /* ---------------- help ---------------- */

  openHelp(): void {
    const body = this.openModal(`
      <div class="kicker">FIELD MANUAL</div>
      <h2>操作与玩法说明</h2>
      <p class="muted">所有战斗采用 60Hz 规范逻辑；键鼠操作，浏览器需要一次点击来获取鼠标锁定与音频权限。</p>
      <h3>大世界探索</h3>
      <p><span class="tag">W A S D</span> 移动　<span class="tag">Shift</span> 疾跑　<span class="tag">鼠标</span> 旋转视角　<span class="tag">E</span> 互动</p>
      <p><span class="tag">M</span> 地图与驿站快行　<span class="tag">C</span> 手稿与 Codex　<span class="tag">Esc</span> 暂停 / 释放鼠标</p>
      <p class="muted">接取灰栎村告示板委托后，依次处理：林地土匪营地 → 废弃修道院七锁回廊 → 前往旧竞技场（鉴律场）。烽火台与钟楼地窖是可选的知识支线。</p>
      <h3>战斗（三向架势）</h3>
      <p><span class="tag">鼠标划动 / 1 2 3</span> 切换左 / 上 / 右架势。你的架势同时是<b>攻击方向</b>与<b>被动格挡方向</b>：对方攻击命中时若你处于同一架势，会自动格挡（消耗体力）。</p>
      <p><b>看屏幕下方的大箭头与倒计时条</b>：<span class="tag">◀ 左</span>按 1、<span class="tag">▲ 上</span>按 2、<span class="tag">▶ 右</span>按 3；敌人头顶也会显示对应方向标记，对应架势键会闪烁。只要切到同方向并在站立状态，就会自动格挡。倒计时进入当前武器的弹反窗口时按右键或 K 可<b>弹反</b>（基础 ≤8 tick，刺剑更宽、巨剑 ≤6 tick，提示会显示实际窗口）；金色「⚠ 破防来袭」需按空格闪避或抢先攻击。营地敌人使用快慢刀：快刀约 0.55–0.60 秒、慢刀约 0.77–0.87 秒。在线与大师陪练保持标准速度。</p>
      <p><span class="tag">鼠标左键 / J</span> 轻击　<span class="tag">鼠标右键 / K</span> 重击；若敌方攻击在弹反窗口内命中且架势匹配，按下右键或 K 会转为<b>弹反</b>（时机准确才生效，空挥会硬直并扣体力）。</p>
      <p><b>推荐键盘战斗</b>：<span class="tag">1 / 2 / 3</span> 切架势、<span class="tag">J</span> 轻击、<span class="tag">K</span> 重击/弹反、<span class="tag">F</span> 破防、<span class="tag">Q</span> 佯攻、<span class="tag">空格</span> 闪避。若浏览器或扩展启用了“按住右键拖动”的鼠标手势（后退/关闭/刷新），全程用键盘即可完全避开；游戏已屏蔽右键菜单、在战斗中自动锁定鼠标并拦截误触发的后退。</p>
      <p class="muted">营地采用固定单档难度（没有难度选择）：你 160 HP / 140 体力，敌人 70 / 80 HP；需要自己按 1 / 2 / 3 切架势。清剿营地后开放<b>两波营地试炼</b>（第二波为弩手 + 半血进入二阶段的流亡队长），数值按当前装备平均档位提高但不压缩读招时间；试炼、巡逻与悬赏敌人带有铁壁/嗜血/迅捷精英词缀，敌人卡显示词缀徽标并可悬停查看说明，击败后额外获得金币。林道还有<b>3 套轮换巡逻队</b>（弩盾 / 剑斧 / 弩斧）：靠近会先警戒再追击，拉远会脱战回巢；击败后可反复获得金币、绷带与熟练度。灰栎村告示板在清剿营地后提供可重复接取的<b>悬赏 · 流亡队长</b>，击败后获得 80 金币 + 3 绷带与精英战利品。战斗中按 <span class="tag">H</span> 使用绷带（恢复 35% 最大生命并止血）；按 Esc（若鼠标锁定则先释放，再按一次）可暂停、撤退或保存并退出。</p>
      <p class="muted"><b>装备与流派</b>：灰栎村军械架随主线解锁装备（T1 初装 → 清剿营地 T2 → 修会盖印 T3 → 进入鉴律场 T4 七印毕业）。锤盾 / 壁垒 / 不动壁垒 + 板甲是简单稳健的「轮椅流」：壁垒系命中吸血（12% / 25%），板甲系持续回血（锁甲 0.5、板甲 1.5、不动板甲 4.0 生命/秒），毕业组合可以硬吃招式站撸。刺剑系 + 迅影轻装吃弹反与闪避；长枪系控距穿刺；战斧系慢重斩与破防；断律巨剑系是高风险高收益；誓约长剑是通用均衡毕业装。军械架还会显示武器熟练度（Lv2 起每级该系伤害 +2.5%，Lv5 共 +10%）、可装备最多 2 个 Perk、显示并修理护甲耐久，并出售绷带（12 金币 / 条，上限 9 条）。鉴律场在线决斗可选长剑 / 锤盾 / 长枪 / 战斧 4 套标准化 T1 流派与统一棉甲。</p>
      <p><span class="tag">F</span> 破防（不可格挡/弹反，削减体力并使防御者失衡）　<span class="tag">Q</span> 佯攻（重击前摇中取消）　<span class="tag">空格</span> 闪避（仅可在站立或攻击恢复段使用，带无敌帧）</p>
      <p><span class="tag">W A S D</span> 相对目标移动　<span class="tag">Tab</span> 切换 PVE 目标。攻击命中前会进行短距离冲刺与朝向修正。</p>
      <p class="muted">连招：轻击后接轻击 / 重击可触发连段（视武器而定）；重击消耗大量体力；体力耗尽时移动变慢且无法出招或防御。流血：斩击命中轻甲会叠加流血层数，周期造成伤害。</p>
      <p class="muted">退出游戏：标题界面或暂停菜单点击「保存并退出游戏」会先写入存档；通过一键启动器运行时会同时停止本地后台服务并尝试关闭页面。</p>
      <h3>知识机关</h3>
      <p>钟楼地窖：组合 NOT / AND / XOR 逻辑门使符文闸通电。七锁回廊：判断死锁循环，选择最少的执事松手。烽火台：为停等式 ARQ 选择确认、超时与去重策略，在丢包和重复包下于期限内送达三段军情。</p>
      <p>七律后续四机关：修道院侧堂的<b>大索引书库</b>（4 次内二分查禁书）与<b>多舌圣堂</b>（最多 3 页证据核验回声神谕是否幻觉）、烽火台旁的<b>观星台</b>（选择特征训练辨药鹰，避免过拟合）、竞技场外的<b>习律傀儡</b>（调整奖励塑形训练 Q-learning 傀儡避开陷阱）。</p>
      <p class="muted">每个谜题都有 3 层提示，界面中可逐层翻阅；解开后会记录进度，部分机关同时解锁对应手稿与学士批注（Codex）。</p>
      <h3>鉴律场与在线</h3>
      <p>标题界面可直接进入鉴律场。训练场可选静态木桩或可调参数/预设的陪练 AI；镜厅决斗使用服务器权威的 60Hz 模拟、30Hz 输入与快照，五局三胜。在线功能需要启动本地服务器（<code>npm start</code>），单机可离线训练。</p>
      <h3>可视化编辑器</h3>
      <p>标题界面或直接访问 <code>/editor.html</code>。可编辑世界布局、战斗动作时间轴与数值、手稿/Codex 与三个谜题，校验后可写入浏览器本地覆盖数据并在游戏里试玩（<code>?fromEditor</code>）。</p>
      <div class="action-row"><button class="btn primary" id="help-ok">明白了</button></div>
    `);
    body.querySelector('#help-ok')?.addEventListener('click', () => this.closeModal());
  }
}
