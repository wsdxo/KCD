import * as THREE from 'three';
import type { ArmorProfile, WeaponKitDef } from '../data/combatTypes.ts';
import { DEFAULT_CONTENT } from '../data/index.ts';
import { clone, type RuntimeContent } from './runtime.ts';
import { buildArenaScene, type ArenaSceneHandle } from './scenes.ts';
import { CombatFX } from './effects.ts';
import { CombatInput } from './controls.ts';
import type { RawInput } from './input.ts';
import type { Sfx } from './audio.ts';
import type { PostFX } from './postfx.ts';
import type { UI } from './ui.ts';
import type { GameProgress } from './save.ts';
import { bindArenaHubControls, clearArenaHud } from './arenaHubUI.ts';
import { firstKit } from './arenaContent.ts';
import { ArenaStage } from './arenaStage.ts';
import { ArenaTrainingMode } from './arenaTrainingMode.ts';
import { ArenaOnlineMode } from './arenaOnlineMode.ts';
import type { ArenaModeKind } from './arenaTypes.ts';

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
  private readonly stage: ArenaStage;
  private readonly training: ArenaTrainingMode;
  private readonly online: ArenaOnlineMode;
  private mode: ArenaModeKind = 'inactive';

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
    this.stage = new ArenaStage(this.scene, this.camera, this.arena);
    this.training = new ArenaTrainingMode({
      ui: this.ui,
      raw: this.raw,
      audio: this.audio,
      postfx: this.postfx,
      progress: this.progress,
      content: this.content,
      arena: this.arena,
      fx: this.fx,
      combatInput: this.combatInput,
      stage: this.stage,
      onReturnToHub: (status) => this.returnToHub(status),
    });
    this.online = new ArenaOnlineMode({
      ui: this.ui,
      raw: this.raw,
      audio: this.audio,
      postfx: this.postfx,
      progress: this.progress,
      save: this.save,
      content: this.content,
      onlineContent: this.onlineContent,
      arena: this.arena,
      fx: this.fx,
      combatInput: this.combatInput,
      stage: this.stage,
      getMode: () => this.mode,
      onEnterOnlineMode: () => {
        this.mode = 'online';
        this.active = true;
        this.training.stop();
      },
      onReturnToHub: (status) => this.returnToHub(status),
    });
    bindArenaHubControls(this.ui, {
      onTrainDummy: () => this.startTraining('dummy'),
      onTrainAi: () => this.startTraining('ai'),
      onQuickMatch: () => this.online.begin({ type: 'quick' }),
      onCreateRoom: () => this.online.begin({ type: 'create' }),
      onJoinRoom: (code) => this.online.begin({ type: 'join', code }),
      onLeave: () => this.leaveHub(),
      onKitChange: (kit) => this.online.setKit(kit),
    });
    this.ensureHubModels();
    this.setHubModelsIdle();
  }

  private ensureHubModels(): void {
    const kit = firstKit('longsword', this.content);
    const { m1, m2 } = this.stage.ensureModels(kit, kit, 'player', 'sparring');
    m1.setVisible(true);
    m2.setVisible(true);
  }

  private setHubModelsIdle(): void {
    this.stage.setHubModelsIdle(firstKit('longsword', this.content));
  }

  private startTraining(kind: 'dummy' | 'ai'): void {
    this.audio.unlock();
    this.audio.play('ui');
    this.online.stop(true);
    this.mode = 'training';
    this.active = true;
    this.training.start(kind);
  }

  enterHub(): void {
    this.active = true;
    this.mode = 'hub';
    this.raw.setAutoLock(false);
    this.online.stop(true);
    this.training.stop();
    this.stage.resetTrauma();
    this.raw.exitLock();
    clearArenaHud(this.ui);
    this.ui.setHubStatus('');
    this.ensureHubModels();
    this.setHubModelsIdle();
    this.stage.setFov(52);
    this.stage.resetCamera();
    this.ui.showArenaHub();
  }

  private returnToHub(status = ''): void {
    this.online.stop(true);
    this.training.stop();
    this.mode = 'hub';
    this.active = true;
    this.raw.setAutoLock(false);
    this.stage.resetTrauma();
    this.raw.exitLock();
    clearArenaHud(this.ui);
    this.ui.setHubStatus(status);
    this.ensureHubModels();
    this.setHubModelsIdle();
    this.stage.setFov(52);
    this.stage.resetCamera();
    this.ui.showArenaHub();
  }

  private leaveHub(): void {
    this.online.stop(true);
    this.training.stop();
    this.active = false;
    this.mode = 'inactive';
    this.raw.setAutoLock(false);
    this.stage.resetTrauma();
    this.raw.exitLock();
    clearArenaHud(this.ui);
    this.ui.hideArenaHub();
    this.deps.onExit();
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  isGameplay(): boolean {
    return (
      this.active &&
      (this.mode === 'training' || (this.mode === 'online' && !this.online.isResultShown()))
    );
  }

  /** Disconnect an online duel and stop arena updates when quitting the game. */
  prepareQuit(): void {
    this.online.stop(true);
    this.training.stop();
    this.active = false;
    this.mode = 'inactive';
    this.raw.setAutoLock(false);
    this.raw.exitLock();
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
    const gameplay = this.mode === 'training' || (this.mode === 'online' && this.online.isPlaying());
    this.raw.setAutoLock(gameplay && !this.ui.isModalOpen());
    if (this.mode === 'hub') {
      this.updateHub(dt, time);
    } else if (this.mode === 'training') {
      this.training.update(dt, time);
    } else if (this.mode === 'online') {
      this.online.update(dt, time);
    }
  }

  private updateHub(dt: number, time: number): void {
    this.stage.updateHub(time, dt);
    this.fx.update(dt);
  }
}
