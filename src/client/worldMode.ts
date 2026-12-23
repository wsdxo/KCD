import * as THREE from 'three';
import type { CombatantState, InputCommand, SimEvent, WeaponKitDef } from '../data/combatTypes.ts';
import type { PoiDef, WorldLayoutDef, InteractableDef, PoiKind, InteractableKind } from '../data/world.ts';
import { interactableWorldPos } from '../data/world.ts';
import { RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import { DuelAI, aiConfigFromPreset, type DuelAIConfig } from '../sim/ai.ts';
import { makeTelegraphedKit, PVE_ENEMY_WINDUP_EXTRA } from '../sim/telegraph.ts';
import { buildWorldScene, type WorldSceneHandle } from './scenes.ts';
import { CombatFX } from './effects.ts';
import { KnightModel, KNIGHT_PALETTES } from './knight.ts';
import { CombatInput } from './controls.ts';
import type { RawInput } from './input.ts';
import type { Sfx } from './audio.ts';
import type { PostFX } from './postfx.ts';
import type { UI } from './ui.ts';
import type { GameProgress } from './save.ts';
import { clone, type RuntimeContent, type RuntimeLore, type RuntimePuzzles } from './runtime.ts';
import {
  combatantStatus,
  enemyCardInfo,
  handleCombatEvent,
  pickIncomingThreat,
  type FeedbackCtx,
} from './combatFeedback.ts';
import {
  openArmory,
  openBeaconPuzzle,
  openCodex,
  openDeadlockPuzzle,
  openLibrary,
  openLogicPuzzle,
  openMap,
  openNotice,
} from './puzzlesUI.ts';

const STEP = 1 / 60;
const PVE_ARENA_RADIUS = 6.4;
type PveDifficulty = 'easy' | 'standard';
const PVE_EASY_WINDUP_EXTRA = 22;
const PVE_DIFFICULTY_KEY = 'kcd_webarpg_pve_difficulty_v1';
const CAMP_ENEMIES = [
  { id: 'p2', name: '土匪 · 长刀手', offset: { x: -1.9, z: 0.3 }, simPos: { x: -1.7, z: -0.5 } },
  { id: 'p3', name: '土匪 · 锤盾卫', offset: { x: 1.9, z: 0.1 }, simPos: { x: 1.7, z: -0.2 } },
] as const;

export interface WorldModeDeps {
  ui: UI;
  raw: RawInput;
  audio: Sfx;
  progress: GameProgress;
  save: () => void;
  content: RuntimeContent;
  lore: RuntimeLore;
  puzzles: RuntimePuzzles;
  layout: WorldLayoutDef;
  postfx: PostFX;
  camera: THREE.PerspectiveCamera;
  onOpenArena: () => void;
  onExitToTitle: () => void;
  low?: boolean;
}

function dist2(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function angDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class WorldMode {
  readonly scene: THREE.Scene;
  active = false;

  private readonly deps: WorldModeDeps;
  private readonly ui: UI;
  private readonly raw: RawInput;
  private readonly audio: Sfx;
  private readonly progress: GameProgress;
  private readonly save: () => void;
  private readonly content: RuntimeContent;
  private readonly lore: RuntimeLore;
  private readonly puzzles: RuntimePuzzles;
  private readonly layout: WorldLayoutDef;
  private readonly postfx: PostFX;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly world: WorldSceneHandle;
  private readonly fx: CombatFX;
  private readonly combatInput = new CombatInput();

  private playerModel!: KnightModel;
  private campBandit!: KnightModel;
  private campGuard!: KnightModel;

  private readonly campPoi: PoiDef | null;
  private readonly campCenter: { x: number; z: number };

  private submode: 'explore' | 'combat' = 'explore';
  private playerPos = { x: 0, z: 0 };
  private playerFacing = 0;
  private playerMoving = false;
  private camYaw = 0.5;
  private camPitch = 0.38;
  private camDist = 7.4;
  private nearby: InteractableDef | null = null;
  private autosave = 0;

  private sim: CombatSim | null = null;
  private readonly ais = new Map<string, DuelAI>();
  private readonly combatModels = new Map<string, KnightModel>();
  private readonly combatCenter = new THREE.Vector3();
  private combatAcc = 0;
  private trauma = 0;
  private combatEndTimer = -1;
  private combatResult: 'win' | 'lose' | null = null;
  private combatResolved = false;
  private lockedTargetId = 'p2';
  private tokenHolder: 'p2' | 'p3' = 'p2';
  private nextTokenSwitchTick = 0;
  private preCombatProgress: GameProgress | null = null;
  private currentDifficulty: PveDifficulty = 'standard';
  private readonly combatCamPos = new THREE.Vector3();
  private readonly combatCamLook = new THREE.Vector3();
  private combatCamInit = false;

  constructor(deps: WorldModeDeps) {
    this.deps = deps;
    this.ui = deps.ui;
    this.raw = deps.raw;
    this.audio = deps.audio;
    this.progress = deps.progress;
    this.save = deps.save;
    this.content = deps.content;
    this.lore = deps.lore;
    this.puzzles = deps.puzzles;
    this.layout = deps.layout;
    this.postfx = deps.postfx;
    this.camera = deps.camera;

    this.world = buildWorldScene(this.layout, { low: deps.low });
    this.scene = this.world.scene;
    this.fx = new CombatFX(this.scene);

    this.campPoi = this.findPoi('camp');
    this.campCenter = this.campPoi ? { ...this.campPoi.pos } : { x: 18, z: -30 };

    this.playerPos = { ...this.progress.player };
    this.playerFacing = this.progress.player.facing;

    this.createPlayerModel();
    this.campBandit = new KnightModel(
      this.scene,
      this.resolveEnemyKit('longsword', 0),
      KNIGHT_PALETTES.bandit!,
    );
    this.campGuard = new KnightModel(
      this.scene,
      this.resolveEnemyKit('maceshield', 1),
      KNIGHT_PALETTES.guard!,
    );
    this.resetCampIdleModels();
    this.applyCampVisibility();
  }

  /* ---------------- helpers ---------------- */

  private findPoi(kind: PoiKind): PoiDef | null {
    return this.layout.pois.find((p) => p.kind === kind) ?? null;
  }

  private resolvedKit(): string {
    const k = this.progress.player.kitId;
    if (this.content.kits[k]) return k;
    const first = Object.keys(this.content.kits)[0] ?? 'longsword';
    this.progress.player.kitId = first as GameProgress['player']['kitId'];
    return first;
  }

  private resolvedArmor(): string {
    const a = this.progress.player.armorId;
    if (this.content.armors[a]) return a;
    const first = Object.keys(this.content.armors)[0] ?? 'gambeson';
    this.progress.player.armorId = first as GameProgress['player']['armorId'];
    return first;
  }

  private resolveEnemyKit(preferred: string, fallbackIndex: number): string {
    if (this.content.kits[preferred]) return preferred;
    const keys = Object.keys(this.content.kits);
    return keys[Math.min(fallbackIndex, keys.length - 1)] ?? 'longsword';
  }

  private resolveEnemyArmor(): string {
    if (this.content.armors['gambeson']) return 'gambeson';
    return Object.keys(this.content.armors)[0] ?? 'gambeson';
  }

  private kitName(id: string): string {
    return this.content.kits[id]?.name ?? id;
  }

  private armorName(id: string): string {
    return this.content.armors[id]?.name ?? id;
  }

  private pushUnique(arr: string[], id: string): void {
    if (!arr.includes(id)) arr.push(id);
  }

  private grantDoc(docId: string): void {
    const doc = this.lore.docs.find((d) => d.id === docId);
    if (!doc) return;
    this.pushUnique(this.progress.lore.readDocs, doc.id);
    for (const id of doc.unlockCodex ?? []) {
      if (this.lore.codex.some((c) => c.id === id)) this.pushUnique(this.progress.lore.unlockedCodex, id);
    }
  }

  private resolveCollision(p: { x: number; z: number }, clearance = 0.55): { x: number; z: number } {
    let { x, z } = p;
    for (let iter = 0; iter < 4; iter++) {
      for (const c of this.world.colliders) {
        const dx = x - c.x;
        const dz = z - c.z;
        const d = Math.hypot(dx, dz);
        const need = c.r + clearance;
        if (d < need) {
          if (d < 1e-3) {
            x = c.x - need;
          } else {
            x = c.x + (dx / d) * need;
            z = c.z + (dz / d) * need;
          }
        }
      }
    }
    const maxR = Math.max(8, this.layout.radius - 1.8);
    const r = Math.hypot(x, z);
    if (r > maxR) {
      x = (x / r) * maxR;
      z = (z / r) * maxR;
    }
    return { x, z };
  }

  private createPlayerModel(): void {
    if (this.playerModel) this.playerModel.dispose(this.scene);
    const kitId = this.resolvedKit();
    this.playerModel = new KnightModel(this.scene, kitId, KNIGHT_PALETTES.player!);
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
  }

  private rebuildPlayerModelForKit(): void {
    if (this.submode !== 'explore') return;
    this.createPlayerModel();
  }

  private resetCampIdleModels(): void {
    this.campBandit.setWorldTransform(
      this.campCenter.x + CAMP_ENEMIES[0].offset.x,
      this.campCenter.z + CAMP_ENEMIES[0].offset.z,
      0.55,
    );
    this.campGuard.setWorldTransform(
      this.campCenter.x + CAMP_ENEMIES[1].offset.x,
      this.campCenter.z + CAMP_ENEMIES[1].offset.z,
      -0.5,
    );
  }

  private applyCampVisibility(): void {
    const visible = !this.progress.flags.campCleared && this.submode === 'explore';
    this.campBandit.setVisible(visible);
    this.campGuard.setVisible(visible);
  }

  private persistPosition(saveNow = true): void {
    this.progress.player.x = this.playerPos.x;
    this.progress.player.z = this.playerPos.z;
    this.progress.player.facing = this.playerFacing;
    if (saveNow) this.save();
  }

  /* ---------------- lifecycle ---------------- */

  enter(): void {
    this.active = true;
    this.submode = 'explore';
    this.resolvedKit();
    this.resolvedArmor();

    const atDefaultStart =
      Math.abs(this.progress.player.x - this.layout.playerStart.x) < 0.01 &&
      Math.abs(this.progress.player.z - this.layout.playerStart.z) < 0.01 &&
      this.progress.questStage === 0;
    this.playerPos = this.resolveCollision({ x: this.progress.player.x, z: this.progress.player.z }, 0.55);
    if (atDefaultStart) {
      const targetPoi = this.findNearestPoi();
      if (targetPoi) {
        this.playerFacing = Math.atan2(targetPoi.pos.x - this.playerPos.x, targetPoi.pos.z - this.playerPos.z);
      } else {
        this.playerFacing = this.progress.player.facing;
      }
    } else {
      this.playerFacing = this.progress.player.facing;
    }
    this.camYaw = this.playerFacing + Math.PI;
    this.camPitch = 0.36;
    this.camDist = 7.4;
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.resetCampIdleModels();
    this.applyCampVisibility();
    this.ui.setHudMode('world');
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.hidePrompt();
    this.updateQuestHud();
    this.updatePlayerHud();
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.persistPosition(true);
  }

  resume(): void {
    this.active = true;
    this.submode = 'explore';
    this.camYaw = this.playerFacing + Math.PI;
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.applyCampVisibility();
    this.ui.setHudMode('world');
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.hidePrompt();
    this.updateQuestHud();
    this.updatePlayerHud();
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  /** Debug/autostart helper: opens an interactable by semantic kind. */
  debugOpen(kind: string): void {
    if (!this.active || this.submode !== 'explore') return;
    if (kind === 'map') {
      this.openMapModal();
      return;
    }
    if (kind === 'codex') {
      this.openCodexModal();
      return;
    }
    const map: Record<string, InteractableKind> = {
      gate: 'clock',
      clock: 'clock',
      locks: 'locks',
      beacon: 'beacon',
      armory: 'armory',
      notice: 'notice',
      camp: 'camp',
      fire: 'fire',
      library: 'library',
      arena: 'arena',
    };
    const k = map[kind];
    if (!k) return;
    const it = this.layout.interactables.find((i) => i.kind === k);
    if (it) this.handleInteract(it);
  }

  /* ---------------- update ---------------- */

  update(dt: number, time: number): void {
    if (!this.active) return;
    const gameplayActive =
      this.submode === 'explore' || (this.sim != null && !this.sim.state.roundOver);
    this.raw.setAutoLock(gameplayActive && !this.ui.isModalOpen());
    if (this.submode === 'combat' && this.sim) {
      this.updateCombat(dt, time);
    } else {
      this.updateExplore(dt, time);
    }
  }

  private updateExplore(dt: number, time: number): void {
    const raw = this.raw;
    const modalOpen = this.ui.isModalOpen();

    if (modalOpen) {
      raw.consumeMouseDelta();
      this.playerMoving = false;
      this.playerModel.updateExplore(time, false, dt);
      this.campBandit.updateExplore(time, false, dt);
      this.campGuard.updateExplore(time, false, dt);
      this.world.update(time, dt);
      this.fx.update(dt);
      this.updateExploreCamera();
      return;
    }

    if (raw.pointerLocked) {
      const { dx, dy } = raw.consumeMouseDelta();
      this.camYaw -= dx * 0.0024;
      this.camPitch = clamp(this.camPitch + dy * 0.0018, 0.14, 0.95);
    } else {
      raw.consumeMouseDelta();
    }

    if (raw.pressed.has('Escape')) {
      if (raw.pointerLocked) {
        raw.exitLock();
      } else {
        this.openPause();
        return;
      }
    }
    if (raw.pressed.has('KeyM')) {
      this.openMapModal();
      return;
    }
    if (raw.pressed.has('KeyC')) {
      this.openCodexModal();
      return;
    }

    // Movement relative to camera.
    const fwd = { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) };
    const right = { x: -fwd.z, z: fwd.x };
    let mx = 0;
    let mz = 0;
    if (raw.keys.has('KeyW')) {
      mx += fwd.x;
      mz += fwd.z;
    }
    if (raw.keys.has('KeyS')) {
      mx -= fwd.x;
      mz -= fwd.z;
    }
    if (raw.keys.has('KeyD')) {
      mx += right.x;
      mz += right.z;
    }
    if (raw.keys.has('KeyA')) {
      mx -= right.x;
      mz -= right.z;
    }
    const ml = Math.hypot(mx, mz);
    const moving = ml > 0.01;
    this.playerMoving = moving;
    if (moving) {
      mx /= ml;
      mz /= ml;
      const sprint = raw.keys.has('ShiftLeft') || raw.keys.has('ShiftRight');
      const speed = sprint ? 8.1 : 5.5;
      this.playerPos = this.resolveCollision(
        { x: this.playerPos.x + mx * speed * dt, z: this.playerPos.z + mz * speed * dt },
        0.52,
      );
      const targetYaw = Math.atan2(mx, mz);
      const k = 1 - Math.exp(-12 * dt);
      this.playerFacing += angDiff(this.playerFacing, targetYaw) * k;
    }

    // Camera position first, then models & interaction.
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.playerModel.updateExplore(time, moving, dt);
    this.campBandit.updateExplore(time, false, dt);
    this.campGuard.updateExplore(time, false, dt);
    this.updateExploreCamera();
    this.world.update(time, dt);
    this.fx.update(dt);

    // Interaction prompt.
    let best: InteractableDef | null = null;
    let bestScore = Infinity;
    for (const it of this.layout.interactables) {
      const wp = interactableWorldPos(this.layout, it);
      const d = dist2(this.playerPos, wp);
      const reach = it.radius + 1.25;
      if (d <= reach && d / reach < bestScore) {
        best = it;
        bestScore = d / reach;
      }
    }
    this.nearby = best;
    if (best) {
      this.ui.showPrompt(best.prompt);
      if (raw.pressed.has('KeyE')) {
        this.handleInteract(best);
        return;
      }
    } else {
      this.ui.hidePrompt();
    }

    // Compass / area label.
    let nearestPoi: PoiDef | null = null;
    let nearestD = Infinity;
    for (const p of this.layout.pois) {
      const d = dist2(this.playerPos, p.pos);
      if (d < p.radius + 3 && d < nearestD) {
        nearestPoi = p;
        nearestD = d;
      }
    }
    if (nearestPoi) {
      this.ui.setCompass(nearestPoi.name, 'M 地图 / 快行 · C 手稿 / Codex · E 互动');
    } else {
      this.ui.setCompass('边陲荒野', 'M 地图 / 快行 · C 手稿 / Codex');
    }

    // Autosave position.
    this.autosave += dt;
    if (this.autosave >= 6) {
      this.autosave = 0;
      this.progress.stats.playTime += 6;
      this.persistPosition(true);
    }
  }

  private updateExploreCamera(): void {
    const target = new THREE.Vector3(this.playerPos.x, 1.38, this.playerPos.z);
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    const ideal = new THREE.Vector3(
      target.x + Math.sin(this.camYaw) * cp * this.camDist,
      target.y + sp * this.camDist,
      target.z + Math.cos(this.camYaw) * cp * this.camDist,
    );
    this.camera.position.copy(ideal);
    this.camera.lookAt(target.x + Math.sin(this.camYaw) * -0.5, target.y + 0.15, target.z + Math.cos(this.camYaw) * -0.5);
  }

  private findNearestPoi(): PoiDef | null {
    let best: PoiDef | null = null;
    let bd = Infinity;
    for (const p of this.layout.pois) {
      const d = dist2(this.playerPos, p.pos);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /* ---------------- menus & interactions ---------------- */

  private openMapModal(): void {
    this.raw.exitLock();
    this.ui.hidePrompt();
    openMap(this.ui, this.layout, this.progress, (poiId) => this.travelToPoi(poiId));
  }

  private openCodexModal(): void {
    this.raw.exitLock();
    this.ui.hidePrompt();
    openCodex(this.ui, this.lore, this.progress);
  }

  private openPause(): void {
    this.raw.exitLock();
    this.updateQuestHud();
    const body = this.ui.openModal(`
      <div class="kicker">PAUSED</div>
      <h2>暂歇 · 归序者</h2>
      <p class="muted">当前进度会随时写入浏览器本地存档。再次点击画面可重新锁定鼠标。</p>
      <div class="notice-grid">
        <div class="notice-item"><b>进度</b><span>主线阶段 ${this.progress.questStage} / 4 · 金币 ${this.progress.gold} · 已解机关 ${this.progress.lore.solvedPuzzles.length} / 3 · 手稿 ${this.progress.lore.readDocs.length} 篇 · Codex ${this.progress.lore.unlockedCodex.length} 条</span></div>
      </div>
      <div class="action-row">
        <button class="btn primary" id="pause-resume">继续探索</button>
        <button class="btn" id="pause-save-title">保存并返回标题</button>
        <button class="btn" id="pause-help">操作说明</button>
      </div>
    `);
    body.querySelector('#pause-resume')?.addEventListener('click', () => this.ui.closeModal());
    body.querySelector('#pause-save-title')?.addEventListener('click', () => {
      this.ui.closeModal(true);
      this.persistPosition(true);
      this.active = false;
      this.deps.onExitToTitle();
    });
    body.querySelector('#pause-help')?.addEventListener('click', () => this.ui.openHelp());
  }

  private travelToPoi(poiId: string): void {
    const poi = this.layout.pois.find((p) => p.id === poiId);
    if (!poi) return;
    let target = { x: poi.pos.x, z: poi.pos.z + poi.radius * 0.55 };
    const its = this.layout.interactables.filter((it) => it.poiId === poiId);
    const it = its.find((i) => i.kind === 'notice') ?? its[0];
    if (it) {
      const wp = interactableWorldPos(this.layout, it);
      const dx = wp.x - poi.pos.x;
      const dz = wp.z - poi.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const away = it.radius * 0.5 + 1.15;
      target = { x: wp.x + (dx / l) * away, z: wp.z + (dz / l) * away };
    }
    this.playerPos = this.resolveCollision(target, 0.55);
    this.playerFacing = Math.atan2(poi.pos.x - this.playerPos.x, poi.pos.z - this.playerPos.z);
    this.camYaw = this.playerFacing + Math.PI;
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.persistPosition(true);
    this.audio.play('step', 1);
    this.ui.toast(`驿站快行：${poi.name}`);
  }

  private handleInteract(it: InteractableDef): void {
    this.ui.hidePrompt();
    this.persistPosition(true);
    switch (it.kind) {
      case 'notice': {
        this.raw.exitLock();
        openNotice(this.ui, this.progress, this.save, () => {
          this.audio.play('quest');
          this.updateQuestHud();
        });
        break;
      }
      case 'clock': {
        this.raw.exitLock();
        openLogicPuzzle(this.ui, this.puzzles.logicGate, this.progress, this.save, () => {
          if (!this.progress.flags.clockOpened) {
            this.progress.flags.clockOpened = true;
            this.progress.gold += 20;
            this.grantDoc('lore.clockwork_workshop');
          }
          this.save();
          this.audio.play('chime');
          this.ui.toast('钟楼地窖开启 · 获得 20 金币，手记已收录');
          this.updateQuestHud();
          this.updatePlayerHud();
        });
        break;
      }
      case 'armory': {
        this.raw.exitLock();
        openArmory(this.ui, this.progress, this.save, this.content, () => {
          this.rebuildPlayerModelForKit();
          this.updatePlayerHud();
        });
        break;
      }
      case 'fire': {
        this.persistPosition(true);
        this.audio.play('chime', 0.9);
        this.ui.toast('已在锚点火堆旁存档');
        this.updatePlayerHud();
        break;
      }
      case 'camp': {
        if (this.progress.flags.campCleared) {
          this.raw.exitLock();
          const body = this.ui.openModal(`
            <div class="kicker">CAMP CLEARED</div>
            <h2>林地土匪营地</h2>
            <p>营火只剩下余烬。寨栅上挂着灰栎村的旗，曾经盘踞在此的两名守卫已经倒下。</p>
            <p class="muted">营地里仍留着一些旧补给。若想重新磨炼战斗，可以前往鉴律场训练场。</p>
            <div class="action-row"><button class="btn primary" id="camp-ok">离开营地</button></div>
          `);
          body.querySelector('#camp-ok')?.addEventListener('click', () => this.ui.closeModal());
        } else {
          this.openCampPrep();
        }
        break;
      }
      case 'locks': {
        this.raw.exitLock();
        openDeadlockPuzzle(this.ui, this.puzzles.deadlockCloister, this.progress, this.save, () => {
          if (!this.progress.flags.seal) {
            this.progress.flags.seal = true;
            this.progress.gold += 30;
            this.grantDoc('lore.seven_locks');
          }
          this.syncQuestProgress();
          this.save();
          this.audio.play('chime');
          this.ui.toast('七锁回廊已疏通 · 获得修会盖印与 30 金币');
          this.updateQuestHud();
          this.updatePlayerHud();
        });
        break;
      }
      case 'library': {
        this.raw.exitLock();
        openLibrary(this.ui, this.lore, this.progress, this.save, [
          'lore.granary_notes',
          'lore.echo_oracle',
          'lore.seven_locks',
          'lore.beacon_laws',
          'lore.clockwork_workshop',
        ]);
        break;
      }
      case 'beacon': {
        this.raw.exitLock();
        openBeaconPuzzle(this.ui, this.puzzles.beaconProtocol, this.progress, this.save, () => {
          if (!this.progress.flags.beaconFixed) {
            this.progress.flags.beaconFixed = true;
            this.progress.gold += 25;
            this.grantDoc('lore.beacon_laws');
          }
          this.save();
          this.audio.play('chime');
          this.ui.toast('烽火协议已校准 · 获得 25 金币');
          this.updateQuestHud();
          this.updatePlayerHud();
        });
        break;
      }
      case 'arena': {
        const f = this.progress.flags;
        if (f.token && f.seal) {
          this.progress.flags.arenaUnlocked = true;
          this.progress.questStage = 4;
          this.persistPosition(true);
          this.audio.play('quest');
          this.ui.toast('鉴律场大门缓缓开启');
          this.active = false;
          this.raw.exitLock();
          this.deps.onOpenArena();
        } else {
          this.raw.exitLock();
          const missing: string[] = [];
          if (!f.token) missing.push('鉴律令（清剿林地土匪营地）');
          if (!f.seal) missing.push('修会盖印（疏通废弃修道院七锁回廊）');
          const body = this.ui.openModal(`
            <div class="kicker">THE PROVING GROUNDS</div>
            <h2>旧竞技场大门</h2>
            <p>司钟卫守在门内，只看两样东西：</p>
            <div class="notice-grid">
              <div class="notice-item ${f.token ? 'done' : ''}"><b>鉴律令 ${f.token ? '✓' : '—'}</b><span>${f.token ? '已取得。' : '从东侧林地土匪营地取回。'}</span></div>
              <div class="notice-item ${f.seal ? 'done' : ''}"><b>修会盖印 ${f.seal ? '✓' : '—'}</b><span>${f.seal ? '已取得。' : '疏通东北废弃修道院的七锁回廊。'}</span></div>
            </div>
            <p class="muted">尚缺：${missing.join('、')}。你也可以随时返回标题界面，从「进入鉴律场」使用训练场或在线匹配。</p>
            <div class="action-row"><button class="btn primary" id="arena-gate-ok">我明白了</button></div>
          `);
          body.querySelector('#arena-gate-ok')?.addEventListener('click', () => this.ui.closeModal());
        }
        break;
      }
    }
  }

  private syncQuestProgress(): void {
    const f = this.progress.flags;
    if (f.token && f.seal) {
      if (this.progress.questStage < 3) this.progress.questStage = 3;
    } else if (f.token || f.campCleared) {
      if (this.progress.questStage < 2) this.progress.questStage = 2;
    }
  }

  private updateQuestHud(): void {
    const f = this.progress.flags;
    const stage = this.progress.questStage;
    if (stage === 0) {
      this.ui.setQuest('未接取委托', '前往灰栎村告示板（靠近后按 E）查看委托。');
    } else if (stage === 1 || stage === 2) {
      if (!f.campCleared && !f.token) {
        this.ui.setQuest('比武资格 · 鉴律令', '清剿东侧「林地土匪营地」，从守卫手中取回鉴律令。');
      } else if (!f.seal) {
        this.ui.setQuest('比武资格 · 修会盖印', '前往东北「废弃修道院 · 七锁回廊」，以最少的松手解除死锁。');
      } else {
        this.ui.setQuest('比武资格 · 鉴律场', '凭证齐备。前往南方旧竞技场大门登记，进入鉴律场。');
      }
    } else if (stage === 3) {
      this.ui.setQuest('比武资格 · 鉴律场', '凭证齐备。前往南方旧竞技场大门登记，进入鉴律场。');
    } else {
      this.ui.setQuest('边陲的校准者', '主线试炼完成。可校准山脊烽火台、读手稿，或在鉴律场训练与匹配。');
    }
  }

  private updatePlayerHud(): void {
    const kit = this.resolvedKit();
    const armor = this.resolvedArmor();
    this.ui.updatePlayer({
      name: '归序者',
      loadout: `${this.kitName(kit)} · ${this.armorName(armor)}`,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      status: `金币 ${this.progress.gold} · 已解机关 ${this.progress.lore.solvedPuzzles.length} / 3`,
    });
  }

  /* ---------------- PVE encounter ---------------- */

  private makeBanditAI(owner: 'p2' | 'p3'): DuelAI {
    const base = aiConfigFromPreset('adept', owner === 'p2' ? 11 : 23);
    const cfg: DuelAIConfig =
      owner === 'p2'
        ? {
            ...base,
            // 第一位营地守卫：给新玩家读招与反击留出空间。
            aggression: 0.42,
            guardSkill: 0.52,
            parrySkill: 0.02,
            dodgeSkill: 0,
            guardBreakSkill: 0,
            feintSkill: 0,
            comboSkill: 0.12,
            reactionTicks: 15,
            seed: 11,
          }
        : {
            ...base,
            // 锤盾卫稍硬，但仍保留低概率破防作为读招教学。
            aggression: 0.46,
            guardSkill: 0.64,
            parrySkill: 0.01,
            dodgeSkill: 0,
            guardBreakSkill: 0.04,
            feintSkill: 0,
            comboSkill: 0.12,
            reactionTicks: 16,
            seed: 23,
          };
    return new DuelAI(owner, 'p1', cfg, {
      allowAttack: () => this.sim != null && this.tokenHolder === owner,
    });
  }

  private makeBanditAIFor(owner: 'p2' | 'p3', difficulty: PveDifficulty): DuelAI {
    if (difficulty === 'standard') return this.makeBanditAI(owner);
    const base = aiConfigFromPreset('adept', owner === 'p2' ? 11 : 23);
    const cfg: DuelAIConfig =
      owner === 'p2'
        ? {
            ...base,
            aggression: 0.22,
            guardSkill: 0.18,
            parrySkill: 0,
            dodgeSkill: 0,
            guardBreakSkill: 0,
            feintSkill: 0,
            comboSkill: 0,
            reactionTicks: 18,
            seed: 11,
          }
        : {
            ...base,
            aggression: 0.26,
            guardSkill: 0.24,
            parrySkill: 0,
            dodgeSkill: 0,
            guardBreakSkill: 0,
            feintSkill: 0,
            comboSkill: 0,
            reactionTicks: 18,
            seed: 23,
          };
    return new DuelAI(owner, 'p1', cfg, {
      allowAttack: () => this.sim != null && this.tokenHolder === owner,
    });
  }

  private loadDifficulty(): PveDifficulty {
    try {
      return localStorage.getItem(PVE_DIFFICULTY_KEY) === 'standard' ? 'standard' : 'easy';
    } catch {
      return 'easy';
    }
  }

  private saveDifficulty(d: PveDifficulty): void {
    try {
      localStorage.setItem(PVE_DIFFICULTY_KEY, d);
    } catch {
      /* ignore */
    }
  }

  private openCampPrep(): void {
    this.raw.exitLock();
    this.ui.setThreatWarning(null);
    const body = this.ui.openModal(`
      <div class="kicker">BANDIT CAMP</div>
      <h2>林地土匪营地</h2>
      <p>两名土匪守卫盘踞在营火旁，但只有一人会主动进攻。来袭时屏幕下方会显示大箭头、倒计时条与敌人头顶标记。</p>
      <div class="notice-grid">
        <div class="notice-item">
          <b>轻松模式（推荐第一次挑战）</b>
          <span>你 180 HP / 150 体力；敌人 60 / 70 HP，攻击前摇再延长 22 tick（约 0.53–0.70 秒）；<strong>站立且未出招时会自动切到正确架势格挡</strong>；无流血，敌人不破防、不弹反、不连招。先熟悉箭头与反击节奏。</span>
          <div class="action-row"><button class="btn primary" id="camp-easy">以轻松模式挑战</button></div>
        </div>
        <div class="notice-item">
          <b>标准模式</b>
          <span>你 135 HP / 125 体力；敌人 84 / 94 HP，前摇 +12 tick，需要自己按 1 / 2 / 3 切架势，并处理少量破防。推荐掌握节奏后再挑战。</span>
          <div class="action-row"><button class="btn" id="camp-standard">以标准模式挑战</button></div>
        </div>
      </div>
      <p class="muted">战斗中按 Esc 释放鼠标，再按一次 Esc 可暂停并选择「撤退到营地外」，不会丢失已有进度。</p>
      <div class="action-row">
        <button class="btn" id="camp-training">先去鉴律场训练场</button>
        <button class="btn ghost" id="camp-cancel">离开，准备一下</button>
      </div>
    `);
    body.querySelector('#camp-easy')?.addEventListener('click', () => {
      this.ui.closeModal(true);
      this.saveDifficulty('easy');
      this.startEncounter('easy');
      this.raw.requestLock();
    });
    body.querySelector('#camp-standard')?.addEventListener('click', () => {
      this.ui.closeModal(true);
      this.saveDifficulty('standard');
      this.startEncounter('standard');
      this.raw.requestLock();
    });
    body.querySelector('#camp-training')?.addEventListener('click', () => {
      this.ui.closeModal(true);
      this.active = false;
      this.raw.exitLock();
      this.deps.onOpenArena();
    });
    body.querySelector('#camp-cancel')?.addEventListener('click', () => this.ui.closeModal());
  }

  private openCombatPause(): void {
    this.raw.exitLock();
    this.ui.setThreatWarning(null);
    const body = this.ui.openModal(`
      <div class="kicker">PAUSED · COMBAT</div>
      <h2>战斗暂停</h2>
      <p>战斗已暂停，不会继续掉血。你可以继续战斗，或撤退到营地外（不会丢失进度）。</p>
      <p class="muted">关闭本面板或按 Esc 也会继续战斗。若想彻底降低难度，可撤退后再次挑战并选择「轻松模式」。</p>
      <div class="action-row">
        <button class="btn primary" id="combat-resume">继续战斗</button>
        <button class="btn" id="combat-retreat">撤退到营地外</button>
      </div>
    `);
    body.querySelector('#combat-resume')?.addEventListener('click', () => this.ui.closeModal());
    body.querySelector('#combat-retreat')?.addEventListener('click', () => {
      this.ui.closeModal(true);
      this.abortEncounter();
    });
  }

  private abortEncounter(): void {
    this.sim = null;
    this.ais.clear();
    this.combatModels.clear();
    this.submode = 'explore';
    this.combatResolved = true;
    this.combatEndTimer = -1;
    this.combatResult = null;
    this.combatAcc = 0;
    this.preCombatProgress = null;
    this.raw.exitLock();
    this.ui.setThreatWarning(null);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.setHudMode('world');
    this.ui.closeModal(true);
    const camp = this.campPoi;
    if (camp) {
      const dx = this.layout.playerStart.x - camp.pos.x;
      const dz = this.layout.playerStart.z - camp.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      this.playerPos = this.resolveCollision(
        { x: camp.pos.x + (dx / l) * 6.5, z: camp.pos.z + (dz / l) * 6.5 },
        0.55,
      );
      this.playerFacing = Math.atan2(camp.pos.x - this.playerPos.x, camp.pos.z - this.playerPos.z);
    }
    this.camYaw = this.playerFacing + Math.PI;
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.resetCampIdleModels();
    this.applyCampVisibility();
    this.persistPosition(true);
    this.updateQuestHud();
    this.updatePlayerHud();
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.audio.play('ui');
    this.ui.toast('已从战斗中撤退，可在营地重新选择难度', 2400);
  }

  private startEncounter(difficulty: PveDifficulty): void {
    if (this.submode === 'combat') return;
    const easy = difficulty === 'easy';
    this.currentDifficulty = difficulty;
    this.preCombatProgress = clone(this.progress);
    this.combatCenter.set(this.campCenter.x, 0, this.campCenter.z);

    const p1Kit = this.resolvedKit();
    const p1Armor = this.resolvedArmor();
    const p2BaseKit = this.resolveEnemyKit('longsword', 0);
    const p3BaseKit = this.resolveEnemyKit('maceshield', 1);
    const p2Kit = `pve_${p2BaseKit}`;
    const p3Kit = `pve_${p3BaseKit}`;
    const pveKits: Record<string, WeaponKitDef> = { ...this.content.kits };
    const windupExtra = easy ? PVE_EASY_WINDUP_EXTRA : PVE_ENEMY_WINDUP_EXTRA;
    pveKits[p2Kit] = makeTelegraphedKit(this.content.kits[p2BaseKit]!, p2Kit, windupExtra);
    if (!pveKits[p3Kit]) {
      pveKits[p3Kit] = makeTelegraphedKit(this.content.kits[p3BaseKit]!, p3Kit, windupExtra);
    }
    const enemyArmor = easy && this.content.armors['unarmored'] ? 'unarmored' : this.resolveEnemyArmor();
    const p1Hp = easy ? 180 : 135;
    const p1Stamina = easy ? 150 : 125;
    const p2Hp = easy ? 60 : 84;
    const p3Hp = easy ? 70 : 94;
    const enemyStamina = easy ? 60 : 70;

    const ruleset = easy
      ? {
          ...RULESETS.pve,
          name: '林地遭遇战 · 轻松',
          arenaRadius: PVE_ARENA_RADIUS,
          bleed: { ...RULESETS.pve.bleed, enabled: false },
        }
      : { ...RULESETS.pve, name: '林地遭遇战', arenaRadius: PVE_ARENA_RADIUS };
    this.sim = new CombatSim({
      ruleset,
      content: { kits: pveKits, armors: this.content.armors },
      fighters: [
        {
          id: 'p1',
          team: 0,
          kitId: p1Kit,
          armorId: p1Armor,
          pos: { x: 0, z: 4.0 },
          facing: Math.PI,
          hp: p1Hp,
          maxHp: p1Hp,
          stamina: p1Stamina,
          maxStamina: p1Stamina,
        },
        {
          id: 'p2',
          team: 1,
          kitId: p2Kit,
          armorId: enemyArmor,
          pos: { ...CAMP_ENEMIES[0].simPos },
          facing: 0,
          hp: p2Hp,
          maxHp: p2Hp,
          stamina: enemyStamina,
          maxStamina: enemyStamina,
        },
        {
          id: 'p3',
          team: 1,
          kitId: p3Kit,
          armorId: enemyArmor,
          pos: { ...CAMP_ENEMIES[1].simPos },
          facing: 0,
          hp: p3Hp,
          maxHp: p3Hp,
          stamina: enemyStamina,
          maxStamina: enemyStamina,
        },
      ],
    });

    this.ais.clear();
    this.ais.set('p2', this.makeBanditAIFor('p2', difficulty));
    this.ais.set('p3', this.makeBanditAIFor('p3', difficulty));
    this.tokenHolder = 'p2';
    this.nextTokenSwitchTick = easy ? 150 : 120;
    this.lockedTargetId = 'p2';

    this.combatModels.clear();
    this.combatModels.set('p1', this.playerModel);
    this.combatModels.set('p2', this.campBandit);
    this.combatModels.set('p3', this.campGuard);
    this.campBandit.setVisible(true);
    this.campGuard.setVisible(true);
    this.playerModel.setVisible(true);

    this.submode = 'combat';
    this.combatAcc = 0;
    this.trauma = 0;
    this.combatEndTimer = -1;
    this.combatResult = null;
    this.combatResolved = false;
    this.combatCamInit = false;
    this.combatInput.stance = 'top';
    this.ui.hidePrompt();
    this.ui.setHudMode('combat');
    this.ui.clearCombatants();
    this.ui.setStance('top');
    this.ui.setRound({
      title: `${this.campPoi?.name ?? '林地土匪营地'}${easy ? ' · 轻松' : ''}`,
      sub: '击败所有敌人 · Tab 切换目标',
    });
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
    this.audio.play('ui', 0.8);
    this.ui.toast(
      easy
        ? '营地遭遇战（轻松）· 站立时会自动格挡；看箭头按 1/2/3 更稳'
        : '营地遭遇战 · 按下方提示切架势格挡；J 轻击 / K 重击',
      3200,
    );
  }

  private pickTarget(sim: CombatSim): CombatantState | null {
    const enemies = sim.state.combatants.filter((c) => c.team === 1);
    let t = enemies.find((c) => c.id === this.lockedTargetId && c.alive);
    if (!t) t = enemies.find((c) => c.alive);
    if (t) this.lockedTargetId = t.id;
    return t ?? null;
  }

  private cycleTarget(sim: CombatSim): void {
    const alive = sim.state.combatants.filter((c) => c.team === 1 && c.alive);
    if (alive.length === 0) return;
    const idx = alive.findIndex((c) => c.id === this.lockedTargetId);
    this.lockedTargetId = alive[(idx + 1) % alive.length]!.id;
  }

  private updateToken(sim: CombatSim): void {
    const tick = sim.state.tick;
    if (tick < this.nextTokenSwitchTick) return;
    const other: 'p2' | 'p3' = this.tokenHolder === 'p2' ? 'p3' : 'p2';
    const cur = sim.getCombatant(this.tokenHolder);
    // 等当前持有令牌的敌人收完招再换人，避免两人的攻击重叠造成无解夹击。
    if (cur?.alive && cur.currentAction) {
      this.nextTokenSwitchTick = tick + 12;
      return;
    }
    const alt = sim.getCombatant(other);
    if (!cur || !cur.alive) {
      if (alt?.alive) this.tokenHolder = other;
    } else if (alt?.alive) {
      this.tokenHolder = other;
    }
    const base = this.currentDifficulty === 'easy' ? 185 : 145;
    const spread = this.currentDifficulty === 'easy' ? 70 : 60;
    this.nextTokenSwitchTick = tick + base + Math.floor(Math.random() * spread);
  }

  private updateCombat(dt: number, time: number): void {
    const sim = this.sim;
    if (!sim) return;
    const raw = this.raw;
    this.trauma = Math.max(0, this.trauma - dt * 2.3);
    if (this.ui.isModalOpen()) {
      this.raw.consumeMouseDelta();
      this.ui.setThreatWarning(null);
      return;
    }
    if (raw.pressed.has('Escape')) {
      if (raw.pointerLocked) raw.exitLock();
      else this.openCombatPause();
      return;
    }

    if (!sim.state.roundOver) {
      this.combatAcc += dt;
      let steps = 0;
      let first = true;
      while (this.combatAcc >= STEP && steps < 5) {
        if (sim.state.roundOver) break;
        this.combatAcc -= STEP;
        steps += 1;

        if (steps === 1) {
          this.updateToken(sim);
          if (raw.pressed.has('Tab')) this.cycleTarget(sim);
        }

        const p1 = sim.getCombatant('p1')!;
        const target = this.pickTarget(sim);
        if (!raw.pointerLocked) raw.consumeMouseDelta();
        const fi = this.combatInput.sample(raw, p1.pos, target ? target.pos : null, first);
        let cmdStance = fi.stance;
        if (
          this.currentDifficulty === 'easy' &&
          !p1.currentAction &&
          !p1.stun &&
          sim.state.tick >= p1.exhaustedUntilTick
        ) {
          const incomingNow = pickIncomingThreat(
            sim.state.combatants.filter((c) => c.team === 1 && c.alive),
            p1,
            sim,
          );
          if (incomingNow && incomingNow.category === 'attack') cmdStance = incomingNow.lane;
        }
        const cmd: InputCommand = {
          move: fi.move,
          stance: cmdStance,
          press: fi.press,
          lockTarget: target?.id,
        };
        const inputs: Record<string, InputCommand> = { p1: cmd };
        for (const [id, ai] of this.ais) {
          inputs[id] = ai.nextInput(sim);
        }
        const events = sim.step(inputs);
        this.handleCombatEvents(events, sim);
        first = false;
      }
    }

    // Update models even during the short end-of-round delay so death poses settle.
    const p2 = sim.getCombatant('p2')!;
    const p3 = sim.getCombatant('p3')!;
    const p1 = sim.getCombatant('p1')!;
    if (p1) this.playerModel.updateCombat(p1, sim, this.combatCenter, dt, time);
    if (p2) this.campBandit.updateCombat(p2, sim, this.combatCenter, dt, time);
    if (p3) this.campGuard.updateCombat(p3, sim, this.combatCenter, dt, time);
    this.world.update(time, dt);
    this.fx.update(dt);

    // Camera follows player and locked target.
    const target = this.pickTarget(sim);
    const dirX0 = target ? target.pos.x - p1.pos.x : Math.sin(p1.facing);
    const dirZ0 = target ? target.pos.z - p1.pos.z : Math.cos(p1.facing);
    const dl = Math.hypot(dirX0, dirZ0) || 1;
    const dx = dirX0 / dl;
    const dz = dirZ0 / dl;
    const pwx = this.combatCenter.x + p1.pos.x;
    const pwz = this.combatCenter.z + p1.pos.z;
    const rightX = -dz;
    const rightZ = dx;
    const desired = new THREE.Vector3(
      pwx - dx * 5.05 + rightX * 1.35,
      2.95,
      pwz - dz * 5.05 + rightZ * 1.35,
    );
    const look = new THREE.Vector3(pwx + dx * 1.45, 1.12, pwz + dz * 1.45);
    if (!this.combatCamInit) {
      this.combatCamPos.copy(desired);
      this.combatCamLook.copy(look);
      this.combatCamInit = true;
    } else {
      const a = 1 - Math.exp(-9 * dt);
      this.combatCamPos.lerp(desired, a);
      this.combatCamLook.lerp(look, a);
    }
    const sh = this.trauma * 0.16;
    this.camera.position.set(
      this.combatCamPos.x + (Math.random() - 0.5) * sh,
      this.combatCamPos.y + (Math.random() - 0.5) * sh * 0.7,
      this.combatCamPos.z + (Math.random() - 0.5) * sh,
    );
    this.camera.lookAt(
      this.combatCamLook.x + (Math.random() - 0.5) * sh * 0.6,
      this.combatCamLook.y + (Math.random() - 0.5) * sh * 0.5,
      this.combatCamLook.z + (Math.random() - 0.5) * sh * 0.6,
    );

    if (sim.state.roundOver) {
      this.ui.setThreatWarning(null);
    } else {
      const incoming = pickIncomingThreat([p2, p3], p1, sim);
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
        const attackerC = incoming.fromId === 'p2' ? p2 : incoming.fromId === 'p3' ? p3 : null;
        if (attackerC) {
          this.ui.setWorldThreatMarker(
            new THREE.Vector3(
              this.combatCenter.x + attackerC.pos.x,
              2.65,
              this.combatCenter.z + attackerC.pos.z,
            ),
            this.camera,
            { lane: incoming.lane, ticks: incoming.ticks, category: incoming.category },
          );
        }
      } else {
        this.ui.setThreatWarning(null);
      }
    }

    // HUD.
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
    this.ui.updateCombatants([
      enemyCardInfo(p2, sim, { name: CAMP_ENEMIES[0].name, target: p2.id === this.lockedTargetId }),
      enemyCardInfo(p3, sim, { name: CAMP_ENEMIES[1].name, target: p3.id === this.lockedTargetId }),
    ]);
    this.ui.setRound({
      title: `${this.campPoi?.name ?? '林地土匪营地'}${this.currentDifficulty === 'easy' ? ' · 轻松' : ''}`,
      sub: '击败所有敌人 · Tab 切换目标',
    });

    if (sim.state.roundOver) {
      if (this.combatEndTimer < 0) {
        this.combatEndTimer = 1.35;
        const win = sim.state.winnerTeam === 0 || p1.alive;
        this.combatResult = win ? 'win' : 'lose';
        this.postfx.flash(win ? [1.0, 0.88, 0.62] : [0.65, 0.08, 0.06], 0.24);
        this.audio.play(win ? 'chime' : 'fail', 0.95);
      } else {
        this.combatEndTimer -= dt;
        if (this.combatEndTimer <= 0 && !this.combatResolved) {
          this.resolveCombat();
        }
      }
    }
  }

  private handleCombatEvents(events: SimEvent[], sim: CombatSim): void {
    const ctx: FeedbackCtx = {
      ui: this.ui,
      fx: this.fx,
      audio: this.audio,
      postfx: this.postfx,
      sim,
      center: this.combatCenter,
      camera: this.camera,
      localId: 'p1',
      models: this.combatModels,
      shake: (a) => {
        this.trauma = Math.min(1, this.trauma + a);
      },
    };
    for (const ev of events) handleCombatEvent(ev, ctx);
  }

  private resolveCombat(): void {
    this.combatResolved = true;
    this.ui.setThreatWarning(null);
    const result = this.combatResult ?? 'lose';
    this.sim = null;
    this.ais.clear();
    this.combatModels.clear();
    this.submode = 'explore';
    this.raw.exitLock();
    this.combatEndTimer = -1;
    this.combatResult = null;
    this.combatAcc = 0;
    this.ui.closeModal(true);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.setHudMode('world');
    this.fx.update(0);

    if (result === 'win') {
      const f = this.progress.flags;
      f.campCleared = true;
      f.token = true;
      this.syncQuestProgress();
      this.progress.gold += 45;
      this.progress.stats.kills += 2;
      if (this.campPoi) {
        const camp = this.campPoi;
        const dx = this.layout.playerStart.x - camp.pos.x;
        const dz = this.layout.playerStart.z - camp.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        this.playerPos = this.resolveCollision(
          { x: camp.pos.x + (dx / l) * 6.5, z: camp.pos.z + (dz / l) * 6.5 },
          0.55,
        );
        this.playerFacing = Math.atan2(camp.pos.x - this.playerPos.x, camp.pos.z - this.playerPos.z);
      }
      this.camYaw = this.playerFacing + Math.PI;
      this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
      this.resetCampIdleModels();
      this.applyCampVisibility();
      this.persistPosition(true);
      this.updateQuestHud();
      this.updatePlayerHud();
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      this.audio.play('quest');
      const body = this.ui.openModal(`
        <div class="kicker">VICTORY · BANDIT CAMP CLEARED</div>
        <h2>营地已清剿</h2>
        <p>最后一名守卫倒下，营火在空地上噼啪作响。你从领头的锤盾卫怀中找到一枚刻着钟形纹章的铜牌——<b>鉴律令</b>。</p>
        <div class="notice-grid">
          <div class="notice-item done"><b>获得：鉴律令</b><span>司钟卫承认的比武凭证。与修会盖印一起，可开启旧竞技场（鉴律场）。</span></div>
          <div class="notice-item"><b>战利品：45 金币</b><span>当前金币：${this.progress.gold}</span></div>
        </div>
        <p class="muted">下一步：前往东北方「废弃修道院 · 七锁回廊」取得修会盖印。按 M 可打开地图快行。</p>
        <div class="action-row"><button class="btn primary" id="reward-ok">继续探索</button></div>
      `);
      body.querySelector('#reward-ok')?.addEventListener('click', () => {
        this.ui.closeModal();
        this.ui.toast('点击画面可重新锁定鼠标');
      });
    } else {
      if (this.preCombatProgress) {
        const restored = clone(this.preCombatProgress);
        Object.assign(this.progress, restored);
      }
      const village = this.findPoi('village');
      const fire = this.layout.interactables.find((i) => i.kind === 'fire');
      let spawn = { x: this.layout.playerStart.x, z: this.layout.playerStart.z };
      if (fire) {
        const wp = interactableWorldPos(this.layout, fire);
        const cx = village ? village.pos.x : wp.x;
        const cz = village ? village.pos.z : wp.z;
        const dx = wp.x - cx;
        const dz = wp.z - cz;
        const l = Math.hypot(dx, dz) || 1;
        spawn = { x: wp.x + (dx / l) * 1.9, z: wp.z + (dz / l) * 1.9 };
      }
      this.playerPos = this.resolveCollision(spawn, 0.55);
      const center = village ? village.pos : spawn;
      this.playerFacing = Math.atan2(center.x - this.playerPos.x, center.z - this.playerPos.z);
      this.camYaw = this.playerFacing + Math.PI;
      this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
      this.resetCampIdleModels();
      this.applyCampVisibility();
      this.persistPosition(true);
      this.updateQuestHud();
      this.updatePlayerHud();
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      const body = this.ui.openModal(`
        <div class="kicker">DEFEATED</div>
        <h2>你倒下了</h2>
        <p>视野被盐雾与血色吞没。下一次睁眼时，灰栎村篝火的暖意正烘着你的手背。</p>
        <p class="muted">你在边陲的进度已保留，并回到村口锚点。土匪营地尚未清剿；可先去军械架调整武器或护甲，再回来挑战。</p>
        <div class="action-row"><button class="btn primary" id="respawn-ok">在篝火旁醒来</button></div>
      `);
      body.querySelector('#respawn-ok')?.addEventListener('click', () => {
        this.ui.closeModal();
        this.ui.toast('点击画面可重新锁定鼠标');
      });
    }
    this.preCombatProgress = null;
  }
}
