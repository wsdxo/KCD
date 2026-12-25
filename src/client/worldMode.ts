import * as THREE from 'three';
import type { PoiDef, WorldLayoutDef, InteractableDef, PoiKind, InteractableKind } from '../data/world.ts';
import { interactableWorldPos } from '../data/world.ts';
import { CROSSBOW_KIT } from '../data/index.ts';
import { PVE_PROFILE } from '../sim/pveProfile.ts';
import { PatrolAgent } from '../sim/patrol.ts';
import { gearMeta } from '../data/gear.ts';
import {
  armorDurabilityOf,
  gearPower,
  isGearUnlocked,
  playerEffectiveMods,
} from '../sim/progression.ts';
import { buildWorldScene, type WorldSceneHandle } from './scenes.ts';
import { CombatFX } from './effects.ts';
import { KnightModel, KNIGHT_PALETTES } from './knight.ts';
import { CombatInput } from './controls.ts';
import type { RawInput } from './input.ts';
import type { Sfx } from './audio.ts';
import type { PostFX } from './postfx.ts';
import type { UI } from './ui.ts';
import type { GameProgress } from './save.ts';
import type { RuntimeContent, RuntimeLore, RuntimePuzzles } from './runtime.ts';
import { openBeaconPuzzle } from './beaconPuzzleUI.ts';
import { openDeadlockPuzzle } from './deadlockPuzzleUI.ts';
import { openCodex, openLibrary } from './loreUI.ts';
import { openLogicPuzzle } from './logicPuzzleUI.ts';
import { openMap } from './mapUI.ts';
import { openNotice } from './noticeUI.ts';
import { openArmory } from './armoryUI.ts';
import { openLawTrial } from './sevenLawsUI.ts';
import {
  openCampPrepModal,
  openCampTrialModal,
} from './encounterUI.ts';
import {
  openArenaGateModal,
  openWorldPauseModal,
  renderWorldPlayerHud,
  renderWorldQuestHud,
} from './worldUI.ts';
import { WorldEncounter } from './worldEncounter.ts';
import { applyWorldClock } from './worldAtmosphere.ts';
import { DEFAULT_CLOCK_MINUTES, advanceWorldClock } from '../sim/worldClock.ts';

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
  onQuitGame: () => void;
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
  private patrolModel!: KnightModel;

  private readonly campPoi: PoiDef | null;
  private readonly campCenter: { x: number; z: number };
  private readonly patrol: PatrolAgent;

  private playerPos = { x: 0, z: 0 };
  private playerFacing = 0;
  private camYaw = 0.5;
  private camPitch = 0.38;
  private camDist = 7.4;
  private autosave = 0;

  private readonly encounter: WorldEncounter;
  private lastTime = 0;
  private enemyModelKits = { p2: '', p3: '' };
  private clockMinutes = DEFAULT_CLOCK_MINUTES;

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
    const p2Base = this.resolveEnemyKit('longsword', 0);
    const p3Base = this.resolveEnemyKit('maceshield', 1);
    this.campBandit = new KnightModel(this.scene, p2Base, KNIGHT_PALETTES.bandit!);
    this.campGuard = new KnightModel(this.scene, p3Base, KNIGHT_PALETTES.guard!);
    this.enemyModelKits = { p2: p2Base, p3: p3Base };
    this.patrolModel = new KnightModel(this.scene, CROSSBOW_KIT.id, KNIGHT_PALETTES.bandit!);
    this.patrol = new PatrolAgent(
      { x: this.campCenter.x - 14, z: this.campCenter.z + 12 },
      (pos, clearance) => this.resolveCollision(pos, clearance),
    );
    this.encounter = new WorldEncounter({
      ui: this.ui,
      raw: this.raw,
      audio: this.audio,
      postfx: this.postfx,
      camera: this.camera, scene: this.scene,
      progress: this.progress,
      save: this.save,
      content: this.content,
      layout: this.layout,
      fx: this.fx,
      combatInput: this.combatInput,
      campPoi: this.campPoi,
      campCenter: this.campCenter,
      worldUpdate: (time, dt) => this.world.update(time, dt),
      getPlayerModel: () => this.playerModel,
      getCampBandit: () => this.campBandit,
      getCampGuard: () => this.campGuard,
      getPatrolModel: () => this.patrolModel,
      getPatrolPos: () => this.patrol.pos,
      getPlayerPose: () => ({ pos: { ...this.playerPos }, facing: this.playerFacing }),
      resolvedKit: () => this.resolvedKit(),
      resolvedArmor: () => this.resolvedArmor(),
      resolveEnemyKit: (preferred, idx) => this.resolveEnemyKit(preferred, idx),
      resolveArmorId: (preferred) => this.resolveArmorId(preferred),
      ensureEnemyModels: (p2Base, p3Base) => this.ensureEnemyModels(p2Base, p3Base),
      kitName: (id) => this.kitName(id),
      armorName: (id) => this.armorName(id),
      resetPatrolState: (cooldown) => this.resetPatrolState(cooldown),
      resolveCollision: (pos, clearance) => this.resolveCollision(pos, clearance),
      settlePlayer: (pos, facing) => this.settlePlayer(pos, facing),
      findPoi: (kind) => this.findPoi(kind),
      resetCampIdleModels: () => this.resetCampIdleModels(),
      applyCampVisibility: () => this.applyCampVisibility(),
      persistPosition: (saveNow) => this.persistPosition(saveNow),
      syncQuestProgress: () => this.syncQuestProgress(),
      updateQuestHud: () => this.updateQuestHud(),
      updatePlayerHud: () => this.updatePlayerHud(),
      setCameraFov: (fov) => this.setCameraFov(fov),
      onQuitGame: () => {
        this.active = false;
        this.deps.onQuitGame();
      },
    });
    this.syncPatrolModel();
    this.resetCampIdleModels();
    this.applyCampVisibility();
  }

  /* ---------------- helpers ---------------- */

  private findPoi(kind: PoiKind): PoiDef | null {
    return this.layout.pois.find((p) => p.kind === kind) ?? null;
  }

  private isGearAllowed(id: string, slot: 'weapon' | 'armor'): boolean {
    return isGearUnlocked(gearMeta(id, slot).unlock, this.progress.flags);
  }

  private resolvedKit(): string {
    const k = this.progress.player.kitId;
    if (this.content.kits[k] && this.isGearAllowed(k, 'weapon')) return k;
    const fallback =
      ['longsword', 'maceshield'].find(
        (id) => this.content.kits[id] && this.isGearAllowed(id, 'weapon'),
      ) ??
      Object.keys(this.content.kits).find((id) => this.isGearAllowed(id, 'weapon')) ??
      Object.keys(this.content.kits)[0] ??
      'longsword';
    this.progress.player.kitId = fallback;
    return fallback;
  }

  private resolvedArmor(): string {
    const a = this.progress.player.armorId;
    if (this.content.armors[a] && this.isGearAllowed(a, 'armor')) return a;
    const fallback =
      ['gambeson', 'unarmored'].find(
        (id) => this.content.armors[id] && this.isGearAllowed(id, 'armor'),
      ) ??
      Object.keys(this.content.armors).find((id) => this.isGearAllowed(id, 'armor')) ??
      Object.keys(this.content.armors)[0] ??
      'gambeson';
    this.progress.player.armorId = fallback;
    return fallback;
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

  private resolveArmorId(preferred: string): string {
    return this.content.armors[preferred] ? preferred : this.resolveEnemyArmor();
  }

  private ensureEnemyModels(p2KitId: string, p3KitId: string): void {
    if (this.enemyModelKits.p2 === p2KitId && this.enemyModelKits.p3 === p3KitId) return;
    this.campBandit?.dispose(this.scene);
    this.campGuard?.dispose(this.scene);
    this.campBandit = new KnightModel(this.scene, p2KitId, KNIGHT_PALETTES.bandit!);
    this.campGuard = new KnightModel(this.scene, p3KitId, KNIGHT_PALETTES.guard!);
    this.enemyModelKits = { p2: p2KitId, p3: p3KitId };
    this.resetCampIdleModels();
    this.applyCampVisibility();
  }

  private syncPatrolModel(): void {
    this.patrolModel.setWorldTransform(this.patrol.pos.x, this.patrol.pos.z, this.patrol.facing);
  }

  private resetPatrolState(cooldown = 0): void {
    this.patrol.reset(this.lastTime, cooldown);
    this.patrolModel.setVisible(this.patrol.isVisible(this.lastTime));
    this.syncPatrolModel();
  }

  /** Adapt the pure patrol state machine to world feedback and combat entry. */
  private updatePatrol(dt: number, time: number): boolean {
    if (!this.patrol.isVisible(time)) {
      this.patrolModel.setVisible(false);
      return false;
    }
    this.patrolModel.setVisible(true);
    const result = this.patrol.update(dt, this.playerPos, time);
    for (const event of result.events) {
      if (event === 'alert') {
        this.audio.play('ui');
        this.ui.toast('巡逻队发现了你的踪迹！', 1800);
      } else if (event === 'chase') {
        this.ui.toast('巡逻队开始追击！', 1800);
      } else if (event === 'return') {
        this.ui.toast('巡逻队放弃追击，返回驻地。', 1800);
      }
    }
    this.syncPatrolModel();
    this.patrolModel.updateExplore(time, result.moving, dt);
    if (result.events.includes('engage')) {
      this.patrolModel.setVisible(false);
      this.encounter.start('patrol');
      this.raw.requestLock();
      return true;
    }
    return false;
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
    if (this.encounter.isCombat()) return;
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
    const visible = !this.progress.flags.campCleared && !this.encounter.isCombat();
    this.campBandit.setVisible(visible);
    this.campGuard.setVisible(visible);
  }

  private setCameraFov(fov: number): void {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private settlePlayer(pos: { x: number; z: number }, facing: number): void {
    this.playerPos = { ...pos };
    this.playerFacing = facing;
    this.camYaw = facing + Math.PI;
    this.playerModel.setWorldTransform(pos.x, pos.z, facing);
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
    this.encounter.reset();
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
    this.resetPatrolState();
    this.ui.setHudMode('world');
    applyWorldClock(this.world, this.ui, this.clockMinutes);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.hidePrompt();
    this.updateQuestHud();
    this.updatePlayerHud();
    this.setCameraFov(52);
    this.persistPosition(true);
  }

  resume(): void {
    this.active = true;
    this.encounter.reset();
    this.camYaw = this.playerFacing + Math.PI;
    this.playerModel.setWorldTransform(this.playerPos.x, this.playerPos.z, this.playerFacing);
    this.setCameraFov(52);
    this.applyCampVisibility();
    this.resetPatrolState();
    this.ui.setHudMode('world');
    applyWorldClock(this.world, this.ui, this.clockMinutes);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.hidePrompt();
    this.updateQuestHud();
    this.updatePlayerHud();
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  /** Flush the current position and progress before exiting the whole game. */
  saveNow(): void {
    this.persistPosition(true);
  }

  /** Debug/autostart helper: opens an interactable by semantic kind. */
  debugOpen(kind: string): void {
    if (!this.active || this.encounter.isCombat()) return;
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
      index: 'index', eagle: 'eagle', puppet: 'puppet', oracle: 'oracle',
    };
    const k = map[kind];
    if (!k) return;
    const it = this.layout.interactables.find((i) => i.kind === k);
    if (it) this.handleInteract(it);
  }

  /* ---------------- update ---------------- */

  update(dt: number, time: number): void {
    if (!this.active) return;
    this.clockMinutes = advanceWorldClock(this.clockMinutes, dt);
    applyWorldClock(this.world, this.ui, this.clockMinutes);
    const gameplayActive = this.encounter.gameplayActive();
    this.raw.setAutoLock(gameplayActive && !this.ui.isModalOpen());
    if (this.encounter.isCombat()) {
      this.encounter.update(dt, time);
    } else {
      this.updateExplore(dt, time);
    }
  }

  private updateExplore(dt: number, time: number): void {
    this.lastTime = time;
    const raw = this.raw;
    const modalOpen = this.ui.isModalOpen();

    if (modalOpen) {
      raw.consumeMouseDelta();
      this.playerModel.updateExplore(time, false, dt);
      this.campBandit.updateExplore(time, false, dt);
      this.campGuard.updateExplore(time, false, dt);
      this.patrolModel.updateExplore(time, false, dt);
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
    if (this.updatePatrol(dt, time)) return;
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
    openWorldPauseModal(
      this.ui,
      {
        questStage: this.progress.questStage,
        gold: this.progress.gold,
        solvedPuzzles: this.progress.lore.solvedPuzzles.length,
        readDocs: this.progress.lore.readDocs.length,
        unlockedCodex: this.progress.lore.unlockedCodex.length,
      },
      {
        onSaveTitle: () => {
          this.persistPosition(true);
          this.active = false;
          this.deps.onExitToTitle();
        },
        onQuit: () => {
          this.persistPosition(true);
          this.active = false;
          this.deps.onQuitGame();
        },
        onHelp: () => this.ui.openHelp(),
      },
    );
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
        }, () => {
          this.encounter.start('bounty');
          this.raw.requestLock();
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
          const curKit = this.resolvedKit();
          const curArmor = this.resolvedArmor();
          const power = gearPower(this.resolvedKit(), this.resolvedArmor());
          openCampTrialModal(
            this.ui,
            {
              kitName: this.kitName(curKit),
              kitTier: gearMeta(curKit, 'weapon').tier,
              armorName: this.armorName(curArmor),
              armorTier: gearMeta(curArmor, 'armor').tier,
              power,
              trialsWon: this.progress.stats.trialsWon,
            },
            {
              onTrial: () => {
                this.encounter.start('trial');
                this.raw.requestLock();
              },
            },
          );
        } else {
          this.raw.exitLock();
          openCampPrepModal(this.ui, {
            onStart: () => {
              this.encounter.start('camp');
              this.raw.requestLock();
            },
            onTraining: () => {
              this.active = false;
              this.raw.exitLock();
              this.deps.onOpenArena();
            },
          });
        }
        break;
      }
      case 'locks': {
        this.raw.exitLock();
        openDeadlockPuzzle(this.ui, this.puzzles.deadlockCloister, this.progress, this.save, () => {
          const firstSeal = !this.progress.flags.seal;
          if (firstSeal) {
            this.progress.flags.seal = true;
            this.progress.gold += 30;
            this.grantDoc('lore.seven_locks');
          }
          this.syncQuestProgress();
          this.save();
          this.audio.play('chime');
          this.ui.toast(
            firstSeal
              ? '七锁回廊已疏通 · 获得修会盖印与 30 金币 · 解锁重装装备（断律巨剑 / 板甲）'
              : '七锁回廊已疏通 · 获得修会盖印与 30 金币',
            3600,
          );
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
      case 'index':
      case 'eagle':
      case 'puppet':
      case 'oracle': {
        this.raw.exitLock();
        openLawTrial(it.kind, this.ui, this.progress, this.save, () => this.audio.play('quest'));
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
          const firstUnlock = !f.arenaUnlocked;
          this.progress.flags.arenaUnlocked = true;
          this.progress.questStage = 4;
          this.persistPosition(true);
          this.audio.play('quest');
          this.ui.toast(
            firstUnlock
              ? '鉴律场大门开启 · 七印毕业装备已解锁（返回军械架可装备）'
              : '鉴律场大门缓缓开启',
            3600,
          );
          this.active = false;
          this.raw.exitLock();
          this.deps.onOpenArena();
        } else {
          this.raw.exitLock();
          openArenaGateModal(this.ui, { token: f.token, seal: f.seal });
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
    renderWorldQuestHud(this.ui, this.progress.questStage, this.progress.flags);
  }

  private updatePlayerHud(): void {
    const kit = this.resolvedKit();
    const armor = this.resolvedArmor();
    const mods = playerEffectiveMods(
      kit,
      armor,
      this.content.kits[kit],
      this.content.armors[armor],
      armorDurabilityOf(this.progress, armor),
      this.progress.perks,
      this.progress.mastery,
    );
    const hp = PVE_PROFILE.player.hp + mods.maxHpBonus;
    const stamina = PVE_PROFILE.player.stamina + mods.maxStaminaBonus;
    renderWorldPlayerHud(this.ui, {
      loadout: `${this.kitName(kit)} · ${this.armorName(armor)} · 绷带×${this.progress.bandages}`,
      hp,
      maxHp: hp,
      stamina,
      maxStamina: stamina,
      gold: this.progress.gold,
      solvedPuzzles: this.progress.lore.solvedPuzzles.length,
      trialsWon: this.progress.stats.trialsWon,
    });
  }

  /* ---------------- PVE encounter ---------------- */
}
