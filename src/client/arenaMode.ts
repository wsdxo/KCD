import * as THREE from 'three';
import type {
  ArmorProfile,
  CombatantState,
  CombatSnapshot,
  InputCommand,
  Lane,
  PressKind,
  SimEvent,
  WeaponKitDef,
} from '../data/combatTypes.ts';
import { DEFAULT_CONTENT, RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import { DuelAI, aiConfigFromPreset, type AIPresetName, type DuelAIConfig } from '../sim/ai.ts';
import { buildArenaScene, type ArenaSceneHandle } from './scenes.ts';
import { CombatFX } from './effects.ts';
import { KnightModel, KNIGHT_PALETTES } from './knight.ts';
import { CombatInput } from './controls.ts';
import { OnlineClient, type OnlineCloseInfo } from './online.ts';
import type { RawInput } from './input.ts';
import type { Sfx } from './audio.ts';
import type { PostFX } from './postfx.ts';
import type { UI } from './ui.ts';
import type { GameProgress } from './save.ts';
import { clone, type RuntimeContent } from './runtime.ts';
import {
  combatantStatus,
  enemyCardInfo,
  handleCombatEvent,
  pickIncomingThreat,
  type FeedbackCtx,
} from './combatFeedback.ts';

const STEP = 1 / 60;
const PRESS_KEYS: readonly PressKind[] = ['light', 'heavy', 'guardBreak', 'feint', 'dodge'];
const PRESET_ORDER: readonly AIPresetName[] = ['novice', 'adept', 'master'];
const PRESET_LABEL: Record<AIPresetName, string> = {
  novice: '新手',
  adept: '熟练',
  master: '大师',
};

type TrainStat =
  | 'aggression'
  | 'guardSkill'
  | 'parrySkill'
  | 'dodgeSkill'
  | 'guardBreakSkill'
  | 'feintSkill'
  | 'comboSkill';

const TRAIN_SLIDERS: readonly { key: TrainStat; label: string }[] = [
  { key: 'aggression', label: '进攻' },
  { key: 'guardSkill', label: '格挡' },
  { key: 'parrySkill', label: '弹反' },
  { key: 'dodgeSkill', label: '闪避' },
  { key: 'guardBreakSkill', label: '破防' },
  { key: 'feintSkill', label: '佯攻' },
  { key: 'comboSkill', label: '连招' },
];

type NetAction =
  | { type: 'quick' }
  | { type: 'create' }
  | { type: 'join'; code: string };

type OnlineStatus =
  | 'idle'
  | 'connecting'
  | 'queued'
  | 'waiting'
  | 'playing'
  | 'rematch'
  | 'ended';

export interface ArenaModeDeps {
  ui: UI;
  raw: RawInput;
  audio: Sfx;
  postfx: PostFX;
  camera: THREE.PerspectiveCamera;
  progress: GameProgress;
  save: () => void;
  content: RuntimeContent;
  onExit: () => void;
  low?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function escHtml(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class ArenaMode {
  readonly scene: THREE.Scene;
  active = false;

  private readonly ui: UI;
  private readonly raw: RawInput;
  private readonly audio: Sfx;
  private readonly postfx: PostFX;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly progress: GameProgress;
  private readonly save: () => void;
  private readonly content: RuntimeContent;
  private readonly deps: ArenaModeDeps;
  private readonly onlineContent: RuntimeContent;
  private readonly arena: ArenaSceneHandle;
  private readonly fx: CombatFX;
  private readonly combatInput = new CombatInput();
  private readonly zero = new THREE.Vector3();

  private mode: 'inactive' | 'hub' | 'training' | 'online' = 'inactive';
  private p1Model: KnightModel | null = null;
  private p2Model: KnightModel | null = null;
  private modelKey1 = '';
  private modelKey2 = '';
  private readonly arenaCamPos = new THREE.Vector3();
  private readonly arenaCamLook = new THREE.Vector3();
  private arenaCamInit = false;
  private trauma = 0;

  private trainingKind: 'dummy' | 'ai' = 'dummy';
  private trainingPreset: AIPresetName = 'adept';
  private trainingCfg: DuelAIConfig | null = null;
  private localSim: CombatSim | null = null;
  private localAI: DuelAI | null = null;
  private localAcc = 0;
  private trainingRoundTimer = -1;
  private trainingDealt = 0;
  private trainingHits = 0;
  private trainingTime = 0;
  private readonly trainingModels = new Map<string, KnightModel>();

  private readonly online = new OnlineClient();
  private readonly myAlias = `归序者·${Math.floor(10 + Math.random() * 90)}`;
  private pendingNetAction: NetAction | null = null;
  private onlineStatus: OnlineStatus = 'idle';
  private onlineRoomCode = '';
  private onlineYou: 'p1' | 'p2' = 'p1';
  private onlineOpponentName = '另一位归序者';
  private onlineYourKit = 'longsword';
  private onlineOpponentKit = 'longsword';
  private onlineSim: CombatSim | null = null;
  private onlineSnap: CombatSnapshot | null = null;
  private onlinePrevSnap: CombatSnapshot | null = null;
  private onlineSnapAt = 0;
  private onlineSnapInterval = 33;
  private onlineScore: [number, number] = [0, 0];
  private onlineRound = 1;
  private onlineBestOf = 5;
  private onlineMatchOver = false;
  private onlineWinnerId: string | null = null;
  private onlineResultShown = false;
  private onlineOpponentLeft = false;
  private onlineSeq = 0;
  private onlineLastInputAt = 0;
  private onlinePendingPress: Partial<Record<PressKind, boolean>> = {};
  private onlinePendingMove = { x: 0, z: 0 };
  private onlinePendingStance: Lane = 'top';
  private onlinePing = 0;
  private onlineLastPingAt = 0;
  private onlineLastBannerAt = 0;
  private readonly onlineModels = new Map<string, KnightModel>();

  constructor(deps: ArenaModeDeps) {
    this.deps = deps;
    this.ui = deps.ui;
    this.raw = deps.raw;
    this.audio = deps.audio;
    this.postfx = deps.postfx;
    this.camera = deps.camera;
    this.progress = deps.progress;
    this.save = deps.save;
    this.content = deps.content;
    this.arena = buildArenaScene({ low: deps.low });
    this.scene = this.arena.scene;
    this.fx = new CombatFX(this.scene);
    this.onlineContent = {
      kits: clone(DEFAULT_CONTENT.kits) as Record<string, WeaponKitDef>,
      armors: clone(DEFAULT_CONTENT.armors) as Record<string, ArmorProfile>,
    };
    this.online.onOpen = () => {
      this.online.send({ t: 'hello', name: this.myAlias });
      this.flushNetIntent();
    };
    this.online.onMessage = (msg: any) => this.onOnlineMessage(msg);
    this.online.onClose = (info: OnlineCloseInfo) => this.onOnlineClose(info);
    this.bindHubButtons();
    this.ensureHubModels();
    this.setHubModelsIdle();
  }

  private firstKit(preferred: string, content = this.content): string {
    if (content.kits[preferred]) return preferred;
    return Object.keys(content.kits)[0] ?? 'longsword';
  }

  private firstArmor(preferred: string, content = this.content): string {
    if (content.armors[preferred]) return preferred;
    return Object.keys(content.armors)[0] ?? 'gambeson';
  }

  private kitName(id: string): string {
    return this.content.kits[id]?.name ?? this.onlineContent.kits[id]?.name ?? id;
  }

  private armorName(id: string): string {
    return this.content.armors[id]?.name ?? this.onlineContent.armors[id]?.name ?? id;
  }

  private setFov(fov: number): void {
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private ensureModels(
    p1Kit: string,
    p2Kit: string,
    p1Pal: string,
    p2Pal: string,
  ): { m1: KnightModel; m2: KnightModel } {
    const key1 = `${p1Kit}|${p1Pal}`;
    if (!this.p1Model || this.modelKey1 !== key1) {
      this.p1Model?.dispose(this.scene);
      this.p1Model = new KnightModel(this.scene, p1Kit, KNIGHT_PALETTES[p1Pal] ?? KNIGHT_PALETTES.player!);
      this.modelKey1 = key1;
    }
    const key2 = `${p2Kit}|${p2Pal}`;
    if (!this.p2Model || this.modelKey2 !== key2) {
      this.p2Model?.dispose(this.scene);
      this.p2Model = new KnightModel(this.scene, p2Kit, KNIGHT_PALETTES[p2Pal] ?? KNIGHT_PALETTES.opponent!);
      this.modelKey2 = key2;
    }
    return { m1: this.p1Model, m2: this.p2Model };
  }

  private ensureHubModels(): void {
    const kit = this.firstKit('longsword');
    const { m1, m2 } = this.ensureModels(kit, kit, 'player', 'sparring');
    m1.setVisible(true);
    m2.setVisible(true);
  }

  private setHubModelsIdle(): void {
    const { m1, m2 } = this.ensureModels(this.firstKit('longsword'), this.firstKit('longsword'), 'player', 'sparring');
    m1.setVisible(true);
    m2.setVisible(true);
    m1.setWorldTransform(-1.9, 0, Math.PI / 2);
    m2.setWorldTransform(1.9, 0, -Math.PI / 2);
  }

  private applyArenaCamera(dt: number, desired: THREE.Vector3, look: THREE.Vector3, snap = false): void {
    if (snap || !this.arenaCamInit) {
      this.arenaCamPos.copy(desired);
      this.arenaCamLook.copy(look);
      this.arenaCamInit = true;
    } else {
      const a = 1 - Math.exp(-10 * dt);
      this.arenaCamPos.lerp(desired, a);
      this.arenaCamLook.lerp(look, a);
    }
    const sh = this.trauma * 0.16;
    this.camera.position.set(
      this.arenaCamPos.x + (Math.random() - 0.5) * sh,
      this.arenaCamPos.y + (Math.random() - 0.5) * sh * 0.6,
      this.arenaCamPos.z + (Math.random() - 0.5) * sh,
    );
    this.camera.lookAt(
      this.arenaCamLook.x + (Math.random() - 0.5) * sh * 0.5,
      this.arenaCamLook.y + (Math.random() - 0.5) * sh * 0.4,
      this.arenaCamLook.z + (Math.random() - 0.5) * sh * 0.5,
    );
  }

  private bindHubButtons(): void {
    this.ui.arenaTrainDummy.addEventListener('click', () => this.startTraining('dummy'));
    this.ui.arenaTrainAi.addEventListener('click', () => this.startTraining('ai'));
    this.ui.arenaQuickMatch.addEventListener('click', () => this.beginOnline({ type: 'quick' }));
    this.ui.arenaCreateRoom.addEventListener('click', () => this.beginOnline({ type: 'create' }));
    const join = (): void => {
      const code = this.ui.arenaRoomCode.value.trim().toUpperCase();
      if (code.length < 4) {
        this.ui.setHubStatus('请输入 4 位房间码。');
        this.ui.arenaRoomCode.focus();
        return;
      }
      this.beginOnline({ type: 'join', code });
    };
    this.ui.arenaJoinRoom.addEventListener('click', join);
    this.ui.arenaRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') join();
    });
    this.ui.arenaLeave.addEventListener('click', () => this.leaveHub());
  }

  enterHub(): void {
    this.active = true;
    this.mode = 'hub';
    this.raw.setAutoLock(false);
    this.localSim = null;
    this.localAI = null;
    this.onlineSim = null;
    this.onlineSnap = null;
    this.onlinePrevSnap = null;
    this.onlineResultShown = false;
    this.onlineMatchOver = false;
    this.onlineOpponentLeft = false;
    this.pendingNetAction = null;
    this.onlineStatus = 'idle';
    this.trauma = 0;
    this.raw.exitLock();
    this.ui.closeModal(true);
    this.ui.hideTrainingPanel();
    this.ui.setHudMode('none');
    this.ui.setRound(null);
    this.ui.clearCombatants();
    this.ui.hidePrompt();
    this.ui.setOnlineBanner(null);
    this.ui.setHubStatus('');
    this.ensureHubModels();
    this.setHubModelsIdle();
    this.setFov(52);
    this.arenaCamInit = false;
    this.ui.showArenaHub();
  }

  private returnToHub(status = ''): void {
    this.stopOnlineConnection(true);
    this.mode = 'hub';
    this.active = true;
    this.raw.setAutoLock(false);
    this.localSim = null;
    this.localAI = null;
    this.onlineSim = null;
    this.onlineSnap = null;
    this.onlinePrevSnap = null;
    this.trauma = 0;
    this.raw.exitLock();
    this.ui.closeModal(true);
    this.ui.hideTrainingPanel();
    this.ui.setHudMode('none');
    this.ui.setRound(null);
    this.ui.clearCombatants();
    this.ui.hidePrompt();
    this.ui.setOnlineBanner(null);
    this.ui.setHubStatus(status);
    this.ensureHubModels();
    this.setHubModelsIdle();
    this.setFov(52);
    this.arenaCamInit = false;
    this.ui.showArenaHub();
  }

  private leaveHub(): void {
    this.stopOnlineConnection(true);
    this.active = false;
    this.mode = 'inactive';
    this.raw.setAutoLock(false);
    this.localSim = null;
    this.localAI = null;
    this.onlineSim = null;
    this.trauma = 0;
    this.raw.exitLock();
    this.ui.closeModal(true);
    this.ui.hideTrainingPanel();
    this.ui.hideArenaHub();
    this.ui.setHudMode('none');
    this.ui.setRound(null);
    this.ui.clearCombatants();
    this.ui.hidePrompt();
    this.ui.setOnlineBanner(null);
    this.deps.onExit();
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  isGameplay(): boolean {
    return (
      this.active &&
      (this.mode === 'training' || (this.mode === 'online' && !this.onlineResultShown))
    );
  }

  /** Debug/autostart helper. */
  debugStart(kind: 'dummy' | 'ai'): void {
    this.startTraining(kind);
  }

  update(dt: number, time: number): void {
    if (!this.active) {
      this.raw.setAutoLock(false);
      return;
    }
    const gameplay =
      this.mode === 'training' ||
      (this.mode === 'online' &&
        this.onlineStatus === 'playing' &&
        !this.onlineResultShown &&
        !this.onlineMatchOver);
    this.raw.setAutoLock(gameplay && !this.ui.isModalOpen());
    if (this.mode === 'hub') {
      this.updateHub(dt, time);
    } else if (this.mode === 'training') {
      this.updateTraining(dt, time);
    } else if (this.mode === 'online') {
      this.updateOnline(dt, time);
    }
  }

  private updateHub(dt: number, time: number): void {
    if (this.p1Model) this.p1Model.updateExplore(time, false, dt);
    if (this.p2Model) this.p2Model.updateExplore(time, false, dt);
    this.arena.update(time, dt);
    this.fx.update(dt);
    const angle = time * 0.06 + 0.55;
    this.camera.position.set(Math.sin(angle) * 12.2, 5.2, Math.cos(angle) * 12.2);
    this.camera.lookAt(0, 1.25, 0);
    this.arenaCamInit = false;
  }

  /* ============================ Training ============================ */

  private startTraining(kind: 'dummy' | 'ai'): void {
    this.audio.unlock();
    this.audio.play('ui');
    this.stopOnlineConnection(true);
    this.mode = 'training';
    this.active = true;
    this.trainingKind = kind;
    if (kind === 'ai' && !this.trainingCfg) {
      this.trainingCfg = aiConfigFromPreset(this.trainingPreset, 101);
    }
    this.ui.hideArenaHub();
    this.ui.closeModal(true);
    this.ui.setOnlineBanner(null);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.hidePrompt();
    this.ui.setHudMode('training');
    this.setFov(56);
    this.arenaCamInit = false;
    this.trauma = 0;
    this.raw.requestLock();
    this.setupTrainingSim();
  }

  private setupTrainingSim(): void {
    const p1Kit = this.firstKit(this.progress.player.kitId);
    const p2Kit = this.firstKit('longsword');
    const armor = this.firstArmor('gambeson');
    const sim = new CombatSim({
      ruleset: RULESETS.duel,
      content: this.content,
      fighters: [
        {
          id: 'p1',
          team: 0,
          kitId: p1Kit,
          armorId: armor,
          pos: { x: -1.35, z: 0.12 },
          facing: Math.PI / 2,
        },
        {
          id: 'p2',
          team: 1,
          kitId: p2Kit,
          armorId: armor,
          pos: { x: 1.35, z: -0.12 },
          facing: -Math.PI / 2,
        },
      ],
    });
    if (this.trainingKind === 'dummy') {
      const dummy = sim.getCombatant('p2')!;
      dummy.hp = 1000;
      dummy.maxHp = 1000;
      this.localAI = null;
    } else {
      const cfg = this.trainingCfg ?? aiConfigFromPreset(this.trainingPreset, 101);
      this.trainingCfg = cfg;
      this.localAI = new DuelAI('p2', 'p1', { ...cfg });
    }
    this.localSim = sim;
    this.localAcc = 0;
    this.trauma = 0;
    this.trainingRoundTimer = -1;
    this.trainingDealt = 0;
    this.trainingHits = 0;
    this.trainingTime = 0;
    this.combatInput.stance = 'top';
    this.ui.setStance('top');
    this.arenaCamInit = false;
    const { m1, m2 } = this.ensureModels(
      p1Kit,
      p2Kit,
      'player',
      this.trainingKind === 'dummy' ? 'dummy' : 'sparring',
    );
    m1.setVisible(true);
    m2.setVisible(true);
    this.trainingModels.clear();
    this.trainingModels.set('p1', m1);
    this.trainingModels.set('p2', m2);
    this.renderTrainingPanel();
    this.bindTrainingPanel();
    this.ui.updatePlayer({
      name: '归序者',
      loadout: `${this.kitName(p1Kit)} · ${this.armorName(armor)}`,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      status: '架势就绪',
    });
  }

  private renderTrainingPanel(): void {
    if (this.trainingKind === 'dummy') {
      this.ui.showTrainingPanel(`
        <h3>训练场 · 静态傀儡</h3>
        <div class="tp-note">木桩不会反击，拥有 1000 点耐久，并固定以「上段」架势格挡（右上角可读）。按 1 / 3 切到左或右架势攻击即可命中；适合练习三向架势、连招、破防、弹反空挥与流血叠加。</div>
        <div class="tp-stats" id="tp-stats">累计伤害 0 · DPS 0.0 · 命中 0 次</div>
        <div class="tp-actions">
          <button type="button" id="tp-reset">重置木桩 (R)</button>
          <button type="button" id="tp-back">返回准备区</button>
        </div>
      `);
      return;
    }
    const cfg = this.trainingCfg ?? aiConfigFromPreset(this.trainingPreset, 101);
    const presetBtns = PRESET_ORDER.map(
      (p) =>
        `<button type="button" data-preset="${p}" class="${this.trainingPreset === p ? 'on' : ''}">${PRESET_LABEL[p]}</button>`,
    ).join('');
    const sliders = TRAIN_SLIDERS.map((s) => {
      const v = Math.round(cfg[s.key] * 100);
      return `<div class="tp-row"><span>${s.label}</span><input type="range" min="0" max="100" step="5" value="${v}" data-stat="${s.key}" /><output data-out="${s.key}">${v}</output></div>`;
    }).join('');
    this.ui.showTrainingPanel(`
      <h3>训练场 · 陪练傀儡</h3>
      <div class="tp-note">使用与在线决斗相同的规则与轻甲；陪练对手持标准化长剑，你使用主世界当前装备。选择预设或拖动参数，实时改变对手倾向。</div>
      <div class="tp-presets">${presetBtns}</div>
      ${sliders}
      <div class="tp-stats" id="tp-stats">累计伤害 0 · DPS 0.0 · 命中 0 次</div>
      <div class="tp-actions">
        <button type="button" id="tp-reset">重置回合 (R)</button>
        <button type="button" id="tp-back">返回准备区</button>
      </div>
    `);
  }

  private bindTrainingPanel(): void {
    const panel = this.ui.trainingPanel;
    panel.querySelector('#tp-back')?.addEventListener('click', () => {
      this.audio.play('ui');
      this.returnToHub('已返回准备区。');
    });
    panel.querySelector('#tp-reset')?.addEventListener('click', () => {
      this.resetTrainingRound();
      this.raw.requestLock();
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.preset as AIPresetName | undefined;
        if (!p || !PRESET_ORDER.includes(p)) return;
        this.trainingPreset = p;
        this.trainingCfg = aiConfigFromPreset(p, 101);
        if (this.localSim && this.trainingKind === 'ai') {
          this.localAI = new DuelAI('p2', 'p1', { ...this.trainingCfg });
        }
        this.renderTrainingPanel();
        this.bindTrainingPanel();
        this.audio.play('ui');
        this.ui.toast(`陪练预设：${PRESET_LABEL[p]}`);
      });
    });
    panel.querySelectorAll<HTMLInputElement>('[data-stat]').forEach((slider) => {
      slider.addEventListener('input', () => {
        const key = slider.dataset.stat as TrainStat | undefined;
        if (!key || !this.trainingCfg) return;
        const v = clamp(Number(slider.value) || 0, 0, 100);
        this.trainingCfg[key] = v / 100;
        const out = panel.querySelector<HTMLElement>(`[data-out="${key}"]`);
        if (out) out.textContent = String(Math.round(v));
        panel.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) => b.classList.remove('on'));
        if (this.trainingKind === 'ai' && this.localSim) {
          this.localAI = new DuelAI('p2', 'p1', { ...this.trainingCfg });
        }
      });
    });
  }

  private resetTrainingRound(): void {
    if (this.mode !== 'training') return;
    this.audio.play('ui');
    this.setupTrainingSim();
    this.ui.toast(this.trainingKind === 'dummy' ? '木桩已重置' : '陪练回合已重置');
  }

  private handleTrainingEvents(events: SimEvent[], sim: CombatSim): void {
    const ctx: FeedbackCtx = {
      ui: this.ui,
      fx: this.fx,
      audio: this.audio,
      postfx: this.postfx,
      sim,
      center: this.zero,
      camera: this.camera,
      localId: 'p1',
      models: this.trainingModels,
      shake: (a) => {
        this.trauma = Math.min(1, this.trauma + a);
      },
    };
    for (const ev of events) {
      handleCombatEvent(ev, ctx);
      if (
        ev.type === 'action.resolved' &&
        ev.attacker === 'p1' &&
        (ev.outcome === 'hit' || ev.outcome === 'guardBrokenHit')
      ) {
        this.trainingDealt += ev.damage;
        this.trainingHits += 1;
      }
    }
  }

  private updateTraining(dt: number, time: number): void {
    const sim = this.localSim;
    if (!sim) return;
    this.trauma = Math.max(0, this.trauma - dt * 2.3);
    const raw = this.raw;
    if (raw.pressed.has('Escape') && raw.pointerLocked) raw.exitLock();
    if (raw.pressed.has('KeyR') && !this.ui.isModalOpen()) {
      this.resetTrainingRound();
    }
    if (!sim.state.roundOver) {
      this.trainingTime += dt;
      this.localAcc += dt;
      let steps = 0;
      let first = true;
      while (this.localAcc >= STEP && steps < 5) {
        if (sim.state.roundOver) break;
        this.localAcc -= STEP;
        steps += 1;
        const p1 = sim.getCombatant('p1')!;
        const p2 = sim.getCombatant('p2')!;
        if (!raw.pointerLocked) raw.consumeMouseDelta();
        const fi = this.combatInput.sample(raw, p1.pos, p2.pos, first);
        const cmd: InputCommand = { move: fi.move, stance: fi.stance, press: fi.press };
        const opp: InputCommand = this.localAI
          ? this.localAI.nextInput(sim)
          : { move: { x: 0, z: 0 }, stance: 'top', press: {} };
        const events = sim.step({ p1: cmd, p2: opp });
        this.handleTrainingEvents(events, sim);
        first = false;
      }
    }
    const p1 = sim.getCombatant('p1')!;
    const p2 = sim.getCombatant('p2')!;
    if (sim.state.roundOver) {
      this.ui.setThreatWarning(null);
    } else {
      const incoming = pickIncomingThreat([p2], p1, sim);
      if (incoming) {
        const canAct = !p1.currentAction && !p1.stun && sim.state.tick >= p1.exhaustedUntilTick;
        this.ui.setThreatWarning({
          lane: incoming.lane,
          ticks: incoming.ticks,
          progress: incoming.progress,
          category: incoming.category,
          parryable: incoming.parryable,
          blockable: incoming.blockable,
          blockingNow: canAct && p1.stance === incoming.lane,
          busy: !canAct,
        });
        this.ui.setWorldThreatMarker(
          new THREE.Vector3(p2.pos.x, 2.65, p2.pos.z),
          this.camera,
          { lane: incoming.lane, ticks: incoming.ticks, category: incoming.category },
        );
      } else {
        this.ui.setThreatWarning(null);
      }
    }
    this.trainingModels.get('p1')?.updateCombat(p1, sim, this.zero, dt, time);
    this.trainingModels.get('p2')?.updateCombat(p2, sim, this.zero, dt, time);
    this.arena.update(time, dt);
    this.fx.update(dt);
    const desired = new THREE.Vector3(p1.pos.x - 4.3, 2.9, p1.pos.z + 1.25);
    const look = new THREE.Vector3(p1.pos.x + 2.15, 1.12, p1.pos.z);
    this.applyArenaCamera(dt, desired, look);
    this.ui.updatePlayer({
      name: '归序者',
      loadout: `${this.kitName(p1.kitId)} · ${this.armorName(p1.armorId)}`,
      hp: p1.hp,
      maxHp: p1.maxHp,
      stamina: p1.stamina,
      maxStamina: p1.maxStamina,
      status: combatantStatus(p1, sim, true),
    });
    this.ui.setStance(p1.currentAction?.lane ?? p1.stance);
    const p2Name =
      this.trainingKind === 'dummy'
        ? '习律傀儡 · 木桩'
        : `陪练傀儡 · ${PRESET_LABEL[this.trainingPreset]}`;
    this.ui.updateCombatants([
      enemyCardInfo(p2, sim, {
        name: p2Name,
        target: true,
        hpText:
          this.trainingKind === 'dummy'
            ? `${Math.max(0, Math.ceil(p2.hp))} / ${p2.maxHp} 耐久`
            : undefined,
      }),
    ]);
    const statsEl = this.ui.trainingPanel.querySelector<HTMLElement>('#tp-stats');
    if (statsEl) {
      const dps = this.trainingDealt / Math.max(1, this.trainingTime);
      statsEl.textContent = `累计伤害 ${this.trainingDealt} · DPS ${dps.toFixed(1)} · 命中 ${this.trainingHits} 次`;
    }
    if (sim.state.roundOver) {
      if (this.trainingRoundTimer < 0) {
        this.trainingRoundTimer = 1.6;
        const win = p1.alive;
        this.postfx.flash(win ? [1.0, 0.88, 0.62] : [0.65, 0.08, 0.06], 0.18);
        this.audio.play(win ? 'chime' : 'fail', 0.85);
        this.ui.toast(win ? '陪练傀儡已倒下 · 稍后自动重置' : '训练落败 · 稍后自动重置');
      } else {
        this.trainingRoundTimer -= dt;
        if (this.trainingRoundTimer <= 0) this.resetTrainingRound();
      }
    }
  }

  /* ============================= Online ============================= */

  private beginOnline(action: NetAction): void {
    if (this.mode !== 'hub') return;
    if (this.onlineStatus === 'queued' || this.onlineStatus === 'waiting') {
      this.setHubStatus('已在队列或房间中。请等待对手，或点击「离开鉴律场」取消。');
      return;
    }
    if (this.onlineStatus === 'playing') return;
    this.audio.unlock();
    this.audio.play('ui');
    this.pendingNetAction = action;
    this.onlineStatus = 'connecting';
    if (action.type === 'join') this.setHubStatus(`正在连接并加入房间 ${action.code}…`);
    else if (action.type === 'create') this.setHubStatus('正在连接并创建房间…');
    else this.setHubStatus('正在连接匹配服务器…');
    if (this.online.isOpen()) this.flushNetIntent();
    else this.online.connect();
  }

  private setHubStatus(text: string): void {
    this.ui.setHubStatus(text);
  }

  private flushNetIntent(): void {
    const act = this.pendingNetAction;
    if (!act) return;
    this.pendingNetAction = null;
    if (act.type === 'quick') {
      this.onlineStatus = 'queued';
      this.setHubStatus('正在排队寻找对手…');
      this.online.send({ t: 'quick' });
    } else if (act.type === 'create') {
      this.onlineStatus = 'waiting';
      this.setHubStatus('正在创建房间…');
      this.online.send({ t: 'create' });
    } else {
      this.onlineStatus = 'waiting';
      this.setHubStatus(`正在加入房间 ${act.code}…`);
      this.online.send({ t: 'join', code: act.code });
    }
  }

  private stopOnlineConnection(sendLeave = true): void {
    if (sendLeave && this.online.isOpen()) this.online.send({ t: 'leave' });
    this.online.close();
    this.pendingNetAction = null;
    this.onlineStatus = 'idle';
    this.onlineMatchOver = false;
    this.onlineResultShown = false;
    this.onlineOpponentLeft = false;
    this.onlineModels.clear();
  }

  private onOnlineClose(info: OnlineCloseInfo): void {
    if (this.mode === 'online') {
      if (this.onlineResultShown) return;
      this.onlineStatus = 'idle';
      this.raw.exitLock();
      const body = this.ui.openModal(
        `
        <div class="kicker">CONNECTION LOST</div>
        <h2>与镜厅的连接中断</h2>
        <p>可能是服务器已停止，或网络暂时断开。未结束的对局不会保留比分。</p>
        <p class="muted">在线决斗需要服务器运行（<code>npm start</code>）。离线时仍可返回准备区使用训练场。</p>
        <div class="action-row"><button class="btn primary" id="net-lost-ok">返回准备区</button></div>
      `,
        () => {
          if (this.mode === 'online') this.returnToHub('连接已断开，可重新匹配。');
        },
      );
      body.querySelector('#net-lost-ok')?.addEventListener('click', () => {
        this.returnToHub('连接已断开，可重新匹配。');
      });
      return;
    }
    if (this.mode === 'hub') {
      const hadIntent =
        this.onlineStatus === 'connecting' ||
        this.onlineStatus === 'queued' ||
        this.onlineStatus === 'waiting';
      this.onlineStatus = 'idle';
      this.pendingNetAction = null;
      this.setHubStatus(
        hadIntent
          ? `无法连接匹配服务器（${this.online.url()}）。请确认已运行 npm start，或先使用训练场离线练习。`
          : '连接已断开。',
      );
      this.audio.play('fail', 0.7);
      void info;
    }
  }

  private onOnlineMessage(msg: any): void {
    if (!msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'queued':
        if (this.mode === 'hub') {
          this.onlineStatus = 'queued';
          this.setHubStatus('正在排队寻找对手…');
        }
        break;
      case 'room':
        if (this.mode === 'hub') {
          this.onlineStatus = 'waiting';
          this.onlineRoomCode = String(msg.code ?? '');
          this.setHubStatus(`房间已创建：${this.onlineRoomCode} · 等待对手输入房间码加入…`);
          this.audio.play('ui');
        }
        break;
      case 'matched':
        this.startOnlineMatch(msg, false);
        break;
      case 'rematchStart':
        this.startOnlineMatch(msg, true);
        break;
      case 'roundStart':
        if (this.mode !== 'online') break;
        this.onlineRound = Number(msg.round) || this.onlineRound + 1;
        if (Array.isArray(msg.score)) {
          this.onlineScore = [Number(msg.score[0]) || 0, Number(msg.score[1]) || 0];
        }
        this.onlineSnap = null;
        this.onlinePrevSnap = null;
        this.onlinePendingPress = {};
        this.onlinePendingMove = { x: 0, z: 0 };
        this.onlinePendingStance = 'top';
        this.combatInput.stance = 'top';
        this.ui.setStance('top');
        this.ui.toast(`第 ${this.onlineRound} 回合`);
        this.audio.play('ui');
        break;
      case 'events': {
        if (this.mode !== 'online') break;
        const events = Array.isArray(msg.events) ? (msg.events as SimEvent[]) : [];
        this.handleOnlineEvents(events);
        break;
      }
      case 'snapshot':
        if (this.mode !== 'online') break;
        this.applyOnlineSnapshot(msg);
        break;
      case 'matchOver': {
        if (this.mode !== 'online') break;
        if (Array.isArray(msg.score)) {
          this.onlineScore = [Number(msg.score[0]) || 0, Number(msg.score[1]) || 0];
        }
        const reason = String(msg.reason ?? 'ko');
        this.onlineMatchOver = true;
        this.onlineWinnerId = msg.winnerId ?? null;
        if (reason === 'forfeit') this.onlineOpponentLeft = true;
        this.showOnlineResult(reason);
        break;
      }
      case 'opponentLeft': {
        if (this.mode !== 'online') break;
        this.onlineOpponentLeft = true;
        this.ui.toast('对手已离开房间');
        const btn = document.getElementById('online-rematch') as HTMLButtonElement | null;
        if (btn) {
          btn.disabled = true;
          btn.textContent = '对手已离开';
        }
        break;
      }
      case 'error': {
        const message = String(msg.message ?? '未知错误');
        if (this.mode === 'hub') {
          this.onlineStatus = 'idle';
          this.pendingNetAction = null;
          this.setHubStatus(`匹配失败：${message}`);
          this.audio.play('fail', 0.7);
        } else {
          this.ui.toast(`服务器：${message}`);
          if (this.onlineStatus === 'rematch') {
            this.onlineStatus = 'ended';
            const btn = document.getElementById('online-rematch') as HTMLButtonElement | null;
            if (btn) {
              btn.disabled = false;
              btn.textContent = '再来一局';
            }
          }
        }
        break;
      }
      case 'pong':
        if (typeof msg.ts === 'number') this.onlinePing = Math.max(0, Date.now() - msg.ts);
        break;
      default:
        break;
    }
  }

  private startOnlineMatch(msg: any, isRematch: boolean): void {
    this.onlineStatus = 'playing';
    this.pendingNetAction = null;
    this.mode = 'online';
    this.active = true;
    this.localSim = null;
    this.localAI = null;
    this.trainingModels.clear();
    this.trauma = 0;
    this.onlineResultShown = false;
    this.onlineMatchOver = false;
    this.onlineOpponentLeft = false;
    this.onlineWinnerId = null;
    this.onlineRoomCode = String(msg.roomId ?? this.onlineRoomCode ?? '????');
    this.onlineYou = msg.you === 'p2' ? 'p2' : 'p1';
    this.onlineOpponentName = String(msg.opponentName ?? '另一位归序者');
    this.onlineYourKit = this.onlineContent.kits[String(msg.yourKit ?? '')] ? String(msg.yourKit) : 'longsword';
    this.onlineOpponentKit = this.onlineContent.kits[String(msg.opponentKit ?? '')]
      ? String(msg.opponentKit)
      : 'longsword';
    const kitP1 = this.onlineYou === 'p1' ? this.onlineYourKit : this.onlineOpponentKit;
    const kitP2 = this.onlineYou === 'p2' ? this.onlineYourKit : this.onlineOpponentKit;
    this.onlineSim = new CombatSim({
      ruleset: RULESETS.duel,
      content: this.onlineContent,
      fighters: [
        { id: 'p1', team: 0, kitId: kitP1, armorId: 'gambeson', pos: { x: -1.4, z: 0.12 }, facing: Math.PI / 2 },
        { id: 'p2', team: 1, kitId: kitP2, armorId: 'gambeson', pos: { x: 1.4, z: -0.12 }, facing: -Math.PI / 2 },
      ],
    });
    this.onlineSnap = null;
    this.onlinePrevSnap = null;
    this.onlineSnapAt = 0;
    this.onlineScore = [0, 0];
    this.onlineRound = 1;
    this.onlineBestOf = 5;
    this.onlineSeq = 0;
    this.onlineLastInputAt = 0;
    this.onlinePendingPress = {};
    this.onlinePendingMove = { x: 0, z: 0 };
    this.onlinePendingStance = 'top';
    this.onlinePing = 0;
    this.onlineLastPingAt = 0;
    this.onlineLastBannerAt = 0;
    this.combatInput.stance = 'top';
    const p1Pal = this.onlineYou === 'p1' ? 'player' : 'opponent';
    const p2Pal = this.onlineYou === 'p2' ? 'player' : 'opponent';
    const { m1, m2 } = this.ensureModels(kitP1, kitP2, p1Pal, p2Pal);
    m1.setVisible(true);
    m2.setVisible(true);
    this.onlineModels.clear();
    this.onlineModels.set('p1', m1);
    this.onlineModels.set('p2', m2);
    this.arenaCamInit = false;
    this.setFov(56);
    this.ui.closeModal(true);
    this.ui.hideArenaHub();
    this.ui.hideTrainingPanel();
    this.ui.clearCombatants();
    this.ui.hidePrompt();
    this.ui.setHudMode('online');
    this.ui.setStance('top');
    this.ui.setRound({
      title: `镜厅决斗 · 第 ${this.onlineRound} 回合`,
      sub: `五局三胜 · 房间 ${this.onlineRoomCode}`,
      score: this.onlineScore,
      bestOf: this.onlineBestOf,
    });
    this.ui.setOnlineBanner(
      `房间 ${this.onlineRoomCode} · 对手：${this.onlineOpponentName} · 延迟 -- · 点击画面锁定鼠标`,
    );
    this.audio.play('quest', 0.9);
    this.ui.toast(isRematch ? '重赛开始 · 第 1 回合' : '匹配成功 · 点击画面锁定鼠标');
  }

  private applyOnlineSnapshot(msg: any): void {
    const sim = this.onlineSim;
    if (!sim || !msg.snap) return;
    if (Array.isArray(msg.score)) {
      this.onlineScore = [Number(msg.score[0]) || 0, Number(msg.score[1]) || 0];
    }
    if (typeof msg.round === 'number') this.onlineRound = msg.round;
    if (typeof msg.bestOf === 'number') this.onlineBestOf = msg.bestOf;
    const prev = sim.state;
    sim.state = msg.snap as CombatSnapshot;
    this.onlinePrevSnap = prev;
    this.onlineSnap = sim.state;
    this.onlineSnapAt = performance.now();
    if (msg.matchOver && !this.onlineResultShown) {
      this.onlineMatchOver = true;
      this.onlineWinnerId = msg.winnerId ?? null;
      this.showOnlineResult('ko');
    }
  }

  private handleOnlineEvents(events: SimEvent[]): void {
    const sim = this.onlineSim;
    if (!sim || events.length === 0) return;
    const ctx: FeedbackCtx = {
      ui: this.ui,
      fx: this.fx,
      audio: this.audio,
      postfx: this.postfx,
      sim,
      center: this.zero,
      camera: this.camera,
      localId: this.onlineYou,
      models: this.onlineModels,
      shake: (a) => {
        this.trauma = Math.min(1, this.trauma + a);
      },
    };
    for (const ev of events) handleCombatEvent(ev, ctx);
  }

  private interpCombatant(state: CombatSnapshot, id: string, alpha: number): CombatantState | null {
    const curr = state.combatants.find((c) => c.id === id);
    if (!curr) return null;
    const prev = this.onlinePrevSnap?.combatants.find((c) => c.id === id);
    if (!prev || alpha >= 0.999) return curr;
    const a = clamp(alpha, 0, 1);
    return {
      ...curr,
      pos: {
        x: prev.pos.x + (curr.pos.x - prev.pos.x) * a,
        z: prev.pos.z + (curr.pos.z - prev.pos.z) * a,
      },
      facing: prev.facing + angleDelta(prev.facing, curr.facing) * a,
    };
  }

  private showOnlineResult(reason: string): void {
    if (this.mode !== 'online' || this.onlineResultShown) return;
    this.onlineResultShown = true;
    this.onlineStatus = 'ended';
    this.onlineMatchOver = true;
    this.ui.setThreatWarning(null);
    const win = this.onlineWinnerId === this.onlineYou;
    if (win) this.progress.stats.pvpWins += 1;
    else this.progress.stats.pvpLosses += 1;
    this.save();
    this.raw.exitLock();
    this.audio.play(win ? 'quest' : 'fail', 0.95);
    this.postfx.flash(win ? [1.0, 0.86, 0.55] : [0.62, 0.08, 0.06], 0.22);
    const yourScore = this.onlineYou === 'p1' ? this.onlineScore[0] : this.onlineScore[1];
    const oppScore = this.onlineYou === 'p1' ? this.onlineScore[1] : this.onlineScore[0];
    const forfeit = reason === 'forfeit' || this.onlineOpponentLeft;
    const canRematch = !forfeit;
    const resultLine = forfeit
      ? win
        ? '对手离开了镜厅，本局判你获胜。'
        : '决斗因连接中断而结束。'
      : win
        ? '你的剑尖停在对手喉前半寸。镜厅记下了这一次胜利。'
        : '对手的节奏压过了你。整理架势，下一局再战。';
    const body = this.ui.openModal(
      `
      <div class="kicker">MIRROR HALL · ${win ? 'VICTORY' : 'DEFEAT'}</div>
      <h2>${win ? '决斗胜利' : '决斗落败'}</h2>
      <p>${escHtml(resultLine)}</p>
      <div class="notice-grid">
        <div class="notice-item done"><b>比分 ${yourScore} : ${oppScore}</b><span>对手：${escHtml(this.onlineOpponentName)} · 房间 ${escHtml(this.onlineRoomCode)} · 五局三胜</span></div>
        <div class="notice-item"><b>生涯战绩</b><span>在线胜利 ${this.progress.stats.pvpWins} · 落败 ${this.progress.stats.pvpLosses}</span></div>
      </div>
      <div class="action-row">
        <button class="btn primary" id="online-rematch" ${canRematch ? '' : 'disabled'}>${canRematch ? '再来一局' : '对手已离开'}</button>
        <button class="btn" id="online-hub">返回准备区</button>
      </div>
    `,
      () => {
        if (this.mode === 'online' && this.onlineResultShown) {
          this.returnToHub('决斗结束 · 可再次匹配或训练。');
        }
      },
    );
    body.querySelector('#online-rematch')?.addEventListener('click', () => {
      if (!this.online.isOpen()) {
        this.ui.toast('与服务器的连接已断开');
        return;
      }
      this.onlineStatus = 'rematch';
      this.onlinePendingPress = {};
      this.online.send({ t: 'rematch' });
      const btn = body.querySelector<HTMLButtonElement>('#online-rematch');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '等待对手确认…';
      }
      this.ui.toast('已请求再战，等待对手确认…');
    });
    body.querySelector('#online-hub')?.addEventListener('click', () => {
      this.returnToHub('决斗结束 · 可再次匹配或训练。');
    });
  }

  private updateOnline(dt: number, time: number): void {
    const sim = this.onlineSim;
    if (!sim) return;
    this.trauma = Math.max(0, this.trauma - dt * 2.3);
    const raw = this.raw;
    const now = performance.now();
    const otherId: 'p1' | 'p2' = this.onlineYou === 'p1' ? 'p2' : 'p1';
    const local = sim.getCombatant(this.onlineYou);
    const opp = sim.getCombatant(otherId);
    if (!local || !opp) return;
    if (raw.pressed.has('Escape') && raw.pointerLocked) raw.exitLock();
    if (this.onlineStatus === 'playing' && !this.onlineMatchOver && !this.onlineResultShown) {
      if (!raw.pointerLocked) raw.consumeMouseDelta();
      const fi = this.combatInput.sample(raw, local.pos, opp.pos, true);
      this.onlinePendingMove = fi.move;
      this.onlinePendingStance = fi.stance;
      for (const k of PRESS_KEYS) {
        if (fi.press[k]) this.onlinePendingPress[k] = true;
      }
      if (now - this.onlineLastInputAt >= 33) {
        this.onlineLastInputAt = now;
        const press = this.onlinePendingPress;
        this.onlinePendingPress = {};
        this.online.send({
          t: 'input',
          seq: ++this.onlineSeq,
          input: { move: this.onlinePendingMove, stance: this.onlinePendingStance, press },
        });
      }
      if (now - this.onlineLastPingAt > 1500) {
        this.onlineLastPingAt = now;
        this.online.send({ t: 'ping', ts: Date.now() });
      }
    } else {
      raw.consumeMouseDelta();
    }
    const alpha = this.onlineSnap
      ? clamp((now - this.onlineSnapAt) / Math.max(16, this.onlineSnapInterval), 0, 1)
      : 1;
    const disp1 = this.interpCombatant(sim.state, 'p1', alpha);
    const disp2 = this.interpCombatant(sim.state, 'p2', alpha);
    const m1 = this.onlineModels.get('p1') ?? this.p1Model;
    const m2 = this.onlineModels.get('p2') ?? this.p2Model;
    if (disp1 && m1) m1.updateCombat(disp1, sim, this.zero, dt, time);
    if (disp2 && m2) m2.updateCombat(disp2, sim, this.zero, dt, time);
    this.arena.update(time, dt);
    this.fx.update(dt);
    const desired =
      this.onlineYou === 'p1'
        ? new THREE.Vector3(-5.15, 2.9, 1.25)
        : new THREE.Vector3(5.15, 2.9, 1.25);
    const look =
      this.onlineYou === 'p1' ? new THREE.Vector3(0.15, 1.12, 0) : new THREE.Vector3(-0.15, 1.12, 0);
    this.applyArenaCamera(dt, desired, look);
    if (this.onlineStatus === 'playing' && !this.onlineMatchOver && !this.onlineResultShown) {
      const incoming = pickIncomingThreat([opp], local, sim);
      if (incoming) {
        const canAct = !local.currentAction && !local.stun && sim.state.tick >= local.exhaustedUntilTick;
        this.ui.setThreatWarning({
          lane: incoming.lane,
          ticks: incoming.ticks,
          progress: incoming.progress,
          category: incoming.category,
          parryable: incoming.parryable,
          blockable: incoming.blockable,
          blockingNow: canAct && this.combatInput.stance === incoming.lane,
          busy: !canAct,
        });
        this.ui.setWorldThreatMarker(
          new THREE.Vector3(opp.pos.x, 2.65, opp.pos.z),
          this.camera,
          { lane: incoming.lane, ticks: incoming.ticks, category: incoming.category },
        );
      } else {
        this.ui.setThreatWarning(null);
      }
    } else {
      this.ui.setThreatWarning(null);
    }
    this.ui.updatePlayer({
      name: '归序者',
      loadout: `${this.kitName(this.onlineYourKit)} · 轻甲`,
      hp: local.hp,
      maxHp: local.maxHp,
      stamina: local.stamina,
      maxStamina: local.maxStamina,
      status: combatantStatus(local, sim, true),
    });
    this.ui.setStance(
      this.onlineStatus === 'playing'
        ? this.combatInput.stance
        : (local.currentAction?.lane ?? local.stance),
    );
    this.ui.updateCombatants([enemyCardInfo(opp, sim, { name: this.onlineOpponentName, target: true })]);
    this.ui.setRound({
      title: `镜厅决斗 · 第 ${this.onlineRound} 回合`,
      sub: `五局三胜 · 房间 ${this.onlineRoomCode}`,
      score: this.onlineScore,
      bestOf: this.onlineBestOf,
    });
    if (now - this.onlineLastBannerAt > 350) {
      this.onlineLastBannerAt = now;
      this.ui.setOnlineBanner(
        `房间 ${this.onlineRoomCode} · 对手：${this.onlineOpponentName} · 延迟 ${this.onlinePing > 0 ? `${this.onlinePing} ms` : '--'} · 你执${this.onlineYou === 'p1' ? '左位' : '右位'}`,
      );
    }
  }
}
