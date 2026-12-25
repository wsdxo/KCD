import * as THREE from 'three';
import { RULESETS } from '../data/index.ts';
import { CombatSim } from '../sim/combatSim.ts';
import { TRAINING_PROPS } from '../data/destructibles.ts';
import { DuelAI, aiConfigFromPreset, type AIPresetName, type DuelAIConfig } from '../sim/ai.ts';
import type { Sfx } from './audio.ts';
import type { CombatInput } from './controls.ts';
import type { CombatFX } from './effects.ts';
import type { RawInput } from './input.ts';
import type { KnightModel } from './knight.ts';
import type { PostFX } from './postfx.ts';
import type { RuntimeContent } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { ArenaSceneHandle } from './scenes.ts';
import type { UI } from './ui.ts';
import { armorName, firstArmor, firstKit, kitName } from './arenaContent.ts';
import { CombatSession } from './combatSession.ts';
import type { ArenaStage } from './arenaStage.ts';
import {
  PRESET_LABEL,
  renderTrainingPanel,
  trainingDummyHpText,
  trainingOutcomeToast,
  trainingPuppetName,
  trainingStatsText,
  updateTrainingStats,
  type TrainingPanelHandlers,
} from './arenaTrainingUI.ts';

export interface ArenaTrainingDeps {
  ui: UI;
  raw: RawInput;
  audio: Sfx;
  postfx: PostFX;
  progress: GameProgress;
  content: RuntimeContent;
  arena: ArenaSceneHandle;
  fx: CombatFX;
  combatInput: CombatInput;
  stage: ArenaStage;
  onReturnToHub: (status: string) => void;
}

export class ArenaTrainingMode {
  private active = false;
  private kind: 'dummy' | 'ai' = 'dummy';
  private preset: AIPresetName = 'adept';
  private cfg: DuelAIConfig | null = null;
  private session: CombatSession | null = null;
  private dealt = 0;
  private hits = 0;
  private time = 0;
  private readonly models = new Map<string, KnightModel>();
  private propGroup: THREE.Group | null = null;
  private readonly propMeshes = new Map<string, THREE.Mesh>();

  constructor(private readonly deps: ArenaTrainingDeps) {}

  start(kind: 'dummy' | 'ai'): void {
    this.active = true;
    this.kind = kind;
    if (kind === 'ai' && !this.cfg) this.cfg = aiConfigFromPreset(this.preset, 101);
    const { ui, raw, stage } = this.deps;
    ui.hideArenaHub();
    ui.closeModal(true);
    ui.setOnlineBanner(null);
    ui.clearCombatants();
    ui.setRound(null);
    ui.hidePrompt();
    ui.setHudMode('training');
    stage.setFov(56);
    stage.resetCamera();
    stage.resetTrauma();
    raw.requestLock();
    this.setupSim();
  }

  stop(): void {
    this.active = false;
    this.session = null;
    this.models.clear();
    this.clearProps();
  }

  update(dt: number, time: number): void {
    const session = this.session;
    if (!session) return;
    const { ui, raw, audio, postfx, arena, fx, stage, combatInput, content } = this.deps;
    const sim = session.sim;
    stage.decayTrauma(dt);
    if (raw.pressed.has('Escape') && raw.pointerLocked) raw.exitLock();
    if (raw.pressed.has('KeyR') && !ui.isModalOpen()) this.resetRound();
    if (!sim.state.roundOver) {
      this.time += dt;
      session.step(dt, {
        buildLocalInput: (_sim, first) => {
          const p1 = sim.getCombatant('p1')!;
          const p2 = sim.getCombatant('p2')!;
          if (!raw.pointerLocked) raw.consumeMouseDelta();
          const fi = combatInput.sample(raw, p1.pos, p2.pos, first);
          return { move: fi.move, stance: fi.stance, press: fi.press };
        },
      });
      for (const prop of sim.state.props) {
        const mesh = this.propMeshes.get(prop.id);
        if (mesh && !prop.alive) mesh.visible = false;
      }
    }
    session.updateThreat((attacker, info) => {
      ui.setWorldThreatMarker(
        new THREE.Vector3(attacker.pos.x, 2.65 + attacker.y, attacker.pos.z),
        stage.camera,
        { lane: info.lane, ticks: info.ticks, category: info.category },
      );
    });
    session.updateModels(time, dt);
    arena.update(time, dt);
    fx.update(dt);
    const p1 = sim.getCombatant('p1')!;
    const p2 = sim.getCombatant('p2')!;
    const desired = new THREE.Vector3(p1.pos.x - 4.3, 2.9, p1.pos.z + 1.25);
    const look = new THREE.Vector3(p1.pos.x + 2.15, 1.12, p1.pos.z);
    stage.applyCamera(dt, desired, look);
    session.updatePlayerHud({
      loadout: `${kitName(p1.kitId, content, content)} · ${armorName(p1.armorId, content, content)}`,
    });
    ui.setStance(p1.currentAction?.lane ?? p1.stance);
    session.updateEnemyHud([
      {
        id: 'p2',
        name: trainingPuppetName(this.kind, this.preset),
        target: true,
        hpText: this.kind === 'dummy' ? trainingDummyHpText(p2.hp, p2.maxHp) : undefined,
      },
    ]);
    updateTrainingStats(ui, { dealt: this.dealt, time: this.time, hits: this.hits });
    session.updateRoundEnd(dt, {
      delay: 1.6,
      onStart: (win) => {
        postfx.flash(win ? [1.0, 0.88, 0.62] : [0.65, 0.08, 0.06], 0.18);
        audio.play(win ? 'chime' : 'fail', 0.85);
        ui.toast(trainingOutcomeToast(win));
      },
      onResolved: () => this.resetRound(),
    });
  }

  private setupSim(): void {
    const { ui, progress, content, stage, combatInput } = this.deps;
    const p1Kit = firstKit(progress.player.kitId, content);
    const p2Kit = firstKit('longsword', content);
    const armor = firstArmor('gambeson', content);
    const sim = new CombatSim({
      ruleset: RULESETS.duel,
      content,
      props: TRAINING_PROPS,
      fighters: [
        {
          id: 'p1',
          team: 0,
          kitId: p1Kit,
          armorId: armor,
          strength: progress.attributes.strength,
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
    let ai: DuelAI | null = null;
    if (this.kind === 'dummy') {
      const dummy = sim.getCombatant('p2')!;
      dummy.hp = 1000;
      dummy.maxHp = 1000;
    } else {
      const cfg = this.cfg ?? aiConfigFromPreset(this.preset, 101);
      this.cfg = cfg;
      ai = new DuelAI('p2', 'p1', { ...cfg });
    }
    stage.resetTrauma();
    this.dealt = 0;
    this.hits = 0;
    this.time = 0;
    combatInput.stance = 'top';
    ui.setStance('top');
    stage.resetCamera();
    const { m1, m2 } = stage.ensureModels(
      p1Kit,
      p2Kit,
      'player',
      this.kind === 'dummy' ? 'dummy' : 'sparring',
    );
    m1.setVisible(true);
    m2.setVisible(true);
    this.models.clear();
    this.models.set('p1', m1);
    this.models.set('p2', m2);
    this.session = new CombatSession({
      sim,
      ui,
      fx: this.deps.fx,
      audio: this.deps.audio,
      postfx: this.deps.postfx,
      camera: stage.camera,
      models: this.models,
      center: stage.zero,
      scene: stage.scene,
      localId: 'p1',
      onShake: (a) => stage.addTrauma(a),
      onEvents: (events) => {
        for (const ev of events) {
          if (
            ev.type === 'action.resolved' &&
            ev.attacker === 'p1' &&
            (ev.outcome === 'hit' || ev.outcome === 'guardBrokenHit')
          ) {
            this.dealt += ev.damage;
            this.hits += 1;
          }
        }
      },
    });
    if (ai) this.session.addAI('p2', ai);
    this.buildProps();
    this.refreshPanel();
    ui.updatePlayer({
      name: '归序者',
      loadout: `${kitName(p1Kit, content, content)} · ${armorName(armor, content, content)}`,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      status: '架势就绪',
    });
  }

  private resetRound(): void {
    if (!this.active) return;
    this.deps.audio.play('ui');
    this.setupSim();
    this.deps.ui.toast(this.kind === 'dummy' ? '木桩已重置' : '陪练回合已重置');
  }

  private clearProps(): void {
    if (this.propGroup) {
      this.deps.stage.scene.remove(this.propGroup);
      this.propGroup.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material?.dispose();
      });
    }
    this.propGroup = null;
    this.propMeshes.clear();
  }

  private buildProps(): void {
    this.clearProps();
    if (!this.session) return;
    const group = new THREE.Group();
    for (const prop of this.session.sim.state.props) {
      const height = prop.kind === 'barrel' ? prop.radius * 2.2 : prop.radius * 1.7;
      const geo =
        prop.kind === 'barrel'
          ? new THREE.CylinderGeometry(prop.radius, prop.radius * 0.92, height, 12)
          : new THREE.BoxGeometry(prop.radius * 1.8, height, prop.radius * 1.8);
      const mat = new THREE.MeshStandardMaterial({
        color: prop.kind === 'barrel' ? 0x7a5230 : 0x8b6538,
        roughness: 0.9,
        metalness: 0.05,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(prop.pos.x, height * 0.5, prop.pos.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      this.propMeshes.set(prop.id, mesh);
    }
    this.propGroup = group;
    this.deps.stage.scene.add(group);
  }

  private refreshPanel(): void {
    const { ui, audio, raw } = this.deps;
    const statsText = trainingStatsText(this.dealt, this.time, this.hits);
    const handlers: TrainingPanelHandlers = {
      onBack: () => {
        audio.play('ui');
        this.deps.onReturnToHub('已返回准备区。');
      },
      onReset: () => {
        this.resetRound();
        raw.requestLock();
      },
      onPreset: (preset) => {
        this.preset = preset;
        this.cfg = aiConfigFromPreset(preset, 101);
        if (this.session && this.kind === 'ai') {
          this.session.addAI('p2', new DuelAI('p2', 'p1', { ...this.cfg }));
        }
        this.refreshPanel();
        audio.play('ui');
        ui.toast(`陪练预设：${PRESET_LABEL[preset]}`);
      },
      onStatChange: (key, percent) => {
        if (!this.cfg) return;
        this.cfg[key] = percent / 100;
        if (this.kind === 'ai' && this.session) {
          this.session.addAI('p2', new DuelAI('p2', 'p1', { ...this.cfg }));
        }
      },
    };
    if (this.kind === 'dummy') {
      renderTrainingPanel(ui, { kind: 'dummy', statsText }, handlers);
      return;
    }
    const cfg = this.cfg ?? aiConfigFromPreset(this.preset, 101);
    this.cfg = cfg;
    renderTrainingPanel(ui, { kind: 'ai', preset: this.preset, cfg, statsText }, handlers);
  }
}
