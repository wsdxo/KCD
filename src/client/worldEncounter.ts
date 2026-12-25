import * as THREE from 'three';
import type { CombatantState } from '../data/combatTypes.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import { DuelAI } from '../sim/ai.ts';
import {
  buildEncounterWaves,
  enemyAffixDef,
  enemyAIConfig,
  type EncounterCarry,
  type EncounterKind,
  type EnemyAffixId,
  type WaveSpec,
} from '../sim/pveEncounters.ts';
import { PVE_PROFILE } from '../sim/pveProfile.ts';
import { bandageHealAmount } from '../sim/progression.ts';
import type { Sfx } from './audio.ts';
import type { CombatFX } from './effects.ts';
import type { CombatInput } from './controls.ts';
import type { RawInput } from './input.ts';
import type { KnightModel } from './knight.ts';
import type { PostFX } from './postfx.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';
import { openCombatPauseModal } from './encounterUI.ts';
import { CombatSession } from './combatSession.ts';
import { buildEncounterSim } from '../sim/pveEncounterBuilder.ts';
import { placeOutsideCamp, resolveEncounterResult } from './worldEncounterResult.ts';
import type { WorldEncounterHost } from './worldEncounterHost.ts';
import { cloneProgressSnapshot } from '../sim/pveSettlement.ts';

export class WorldEncounter {
  submode: 'explore' | 'combat' = 'explore';
  private session: CombatSession | null = null;
  private readonly combatModels = new Map<string, KnightModel>();
  private readonly combatCenter = new THREE.Vector3();
  private trauma = 0;
  private lockedTargetId = 'p2';
  private tokenHolder: 'p2' | 'p3' = 'p2';
  private nextTokenSwitchTick = 0;
  private preCombatProgress: GameProgress | null = null;
  private kind: EncounterKind = 'camp';
  private waveIndex = 0;
  private waves: WaveSpec[] = [];
  private carry: EncounterCarry | null = null;
  private armorId = 'gambeson';
  private kitId = 'longsword';
  private enemyNames: [string, string] = ['', ''];
  private enemyBaseKits: [string, string] = ['longsword', 'maceshield'];
  private enemyAffixes: [EnemyAffixId | null, EnemyAffixId | null] = [null, null];
  private captainActive = false;
  private captainEnraged = false;
  private readonly combatCamPos = new THREE.Vector3();
  private readonly combatCamLook = new THREE.Vector3();
  private combatCamInit = false;

  private readonly ui: UI;
  private readonly raw: RawInput;
  private readonly audio: Sfx;
  private readonly postfx: PostFX;
  private readonly progress: GameProgress;
  private readonly save: () => void;
  private readonly fx: CombatFX;
  private readonly combatInput: CombatInput;
  private readonly campCenter: { x: number; z: number };

  constructor(private readonly host: WorldEncounterHost) {
    this.ui = host.ui;
    this.raw = host.raw;
    this.audio = host.audio;
    this.postfx = host.postfx;
    this.progress = host.progress;
    this.save = host.save;
    this.fx = host.fx;
    this.combatInput = host.combatInput;
    this.campCenter = host.campCenter;
  }

  isCombat(): boolean {
    return this.submode === 'combat' && this.session != null;
  }

  gameplayActive(): boolean {
    return this.submode === 'explore' || (this.session != null && !this.session.sim.state.roundOver);
  }

  reset(): void {
    this.session = null;
    this.combatModels.clear();
    this.carry = null;
    this.waves = [];
    this.captainActive = false;
    this.captainEnraged = false;
    this.enemyAffixes = [null, null];
    this.preCombatProgress = null;
    this.submode = 'explore';
  }

  start(
    kind: EncounterKind = 'camp',
    waveIndex = 0,
    carry: EncounterCarry | null = null,
  ): void {
    if (this.submode === 'combat') return;
    if (waveIndex === 0 || this.waves.length === 0 || this.kind !== kind) {
      const variant =
        kind === 'patrol' ? Math.floor((this.progress.stats.kills ?? 0) / 2) : 0;
      this.waves = buildEncounterWaves(
        kind,
        this.host.campPoi?.name ?? '林地土匪营地',
        variant,
      );
    }
    this.kind = kind;
    this.waveIndex = waveIndex;
    const wave = this.waves[waveIndex]!;
    if (waveIndex === 0) this.preCombatProgress = cloneProgressSnapshot(this.progress);
    this.carry = carry;

    const build = buildEncounterSim({
      kind,
      wave,
      carry,
      progress: this.progress,
      strength: this.progress.attributes.strength,
      content: this.host.content,
      resolvedKit: this.host.resolvedKit(),
      resolvedArmor: this.host.resolvedArmor(),
      resolveEnemyKit: this.host.resolveEnemyKit,
      resolveArmorId: this.host.resolveArmorId,
    });
    this.combatCenter.set(this.campCenter.x, 0, this.campCenter.z);
    if (kind === 'patrol') {
      const pp = this.host.getPatrolPos();
      this.combatCenter.set(pp.x, 0, pp.z);
    } else if (kind === 'bounty') {
      const pp = this.host.getPlayerPose().pos;
      this.combatCenter.set(pp.x, 0, pp.z);
    }

    this.armorId = build.armorId;
    this.kitId = build.kitId;
    this.enemyNames = build.enemyNames;
    this.enemyBaseKits = build.enemyBaseKits;
    this.enemyAffixes = build.enemyAffixes;
    this.captainActive = build.captainActive;
    this.captainEnraged = false;
    this.tokenHolder = 'p2';
    this.nextTokenSwitchTick = PVE_PROFILE.token.firstSwitchTick;
    this.lockedTargetId = 'p2';

    this.host.ensureEnemyModels(build.p2BaseKit, build.p3BaseKit);
    const playerModel = this.host.getPlayerModel();
    const campBandit = this.host.getCampBandit();
    const campGuard = this.host.getCampGuard();
    this.combatModels.clear();
    this.combatModels.set('p1', playerModel);
    this.combatModels.set('p2', campBandit);
    this.combatModels.set('p3', campGuard);
    campBandit.setVisible(true);
    campGuard.setVisible(true);
    playerModel.setVisible(true);
    this.host.getPatrolModel().setVisible(false);

    this.session = new CombatSession({
      sim: build.sim,
      ui: this.ui,
      fx: this.fx,
      audio: this.audio,
      postfx: this.postfx,
      camera: this.host.camera,
      models: this.combatModels,
      center: this.combatCenter,
      scene: this.host.scene,
      localId: 'p1',
      onShake: (a) => {
        this.trauma = Math.min(1, this.trauma + a);
      },
    });
    this.session.addAI('p2', this.makeBanditAI('p2', build.p2BaseKit));
    this.session.addAI('p3', this.makeBanditAI('p3', build.p3BaseKit, this.captainActive));

    this.submode = 'combat';
    this.trauma = 0;
    this.combatCamInit = false;
    this.combatInput.stance = 'top';
    this.ui.hidePrompt();
    this.ui.setHudMode('combat');
    this.ui.clearCombatants();
    this.ui.setStance('top');
    this.ui.setRound({ title: wave.title, sub: wave.sub });
    this.host.setCameraFov(56);
    this.audio.play('ui', 0.8);
    const toast =
      kind === 'camp'
        ? '营地遭遇战 · 轻击快刀 / 重击慢刀；看箭头切架势格挡'
        : kind === 'patrol'
          ? '林道巡逻队 · 弩手会保持距离射击，靠近压制并赢取战利品'
          : kind === 'bounty'
            ? '悬赏追猎 · 铁壁盾卫与嗜血队长；击败后领取悬赏金币与绷带'
          : waveIndex === 0
            ? `营地试炼 · 第一波（生命 ×${build.scales.enemyHp.toFixed(1)} / 伤害 ×${build.scales.enemyDamage.toFixed(1)}），读招时间不变`
            : '营地试炼 · 第二波：队长半血进入二阶段，弩手远程狙击；读招时间不变';
    this.ui.toast(toast, 3600);
  }

  update(dt: number, time: number): void {
    const session = this.session;
    if (!session) return;
    const sim = session.sim;
    const raw = this.raw;
    this.trauma = Math.max(0, this.trauma - dt * 2.3);
    if (this.ui.isModalOpen()) {
      raw.consumeMouseDelta();
      this.ui.setThreatWarning(null);
      return;
    }
    if (raw.pressed.has('Escape')) {
      if (raw.pointerLocked) raw.exitLock();
      else {
        raw.exitLock();
        openCombatPauseModal(this.ui, this.kind === 'patrol', {
          onRetreat: () => this.abort(),
          onQuit: () => {
            this.host.persistPosition(true);
            this.host.onQuitGame();
          },
        });
      }
      return;
    }
    if (raw.pressed.has('KeyH')) this.tryUseBandage(sim);

    session.step(dt, {
      beforeTick: (first) => {
        if (!first) return;
        this.updateToken(sim);
        if (raw.pressed.has('Tab')) this.cycleTarget(sim);
      },
      buildLocalInput: (_sim, first) => {
        const p1 = sim.getCombatant('p1')!;
        const target = this.pickTarget(sim);
        if (!raw.pointerLocked) raw.consumeMouseDelta();
        const fi = this.combatInput.sample(raw, p1.pos, target ? target.pos : null, first);
        return {
          move: fi.move,
          stance: fi.stance,
          press: fi.press,
          lockTarget: target?.id,
        };
      },
    });

    if (this.captainActive && !this.captainEnraged) {
      const cap = sim.getCombatant('p3');
      if (cap?.alive && cap.hp <= cap.maxHp * 0.5) {
        this.captainEnraged = true;
        session.addAI('p3', this.makeBanditAI('p3', this.enemyBaseKits[1], true, true));
        this.nextTokenSwitchTick = sim.state.tick;
        this.ui.toast('流亡队长进入狂暴阶段 · 连续进攻并摆脱令牌限制！', 3200);
        this.audio.play('quest', 0.8);
      }
    }

    session.updateModels(time, dt);
    this.host.worldUpdate(time, dt);
    this.fx.update(dt);

    const p1 = sim.getCombatant('p1')!;
    const p2 = sim.getCombatant('p2')!;
    const p3 = sim.getCombatant('p3')!;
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
    this.host.camera.position.set(
      this.combatCamPos.x + (Math.random() - 0.5) * sh,
      this.combatCamPos.y + (Math.random() - 0.5) * sh * 0.7,
      this.combatCamPos.z + (Math.random() - 0.5) * sh,
    );
    this.host.camera.lookAt(
      this.combatCamLook.x + (Math.random() - 0.5) * sh * 0.6,
      this.combatCamLook.y + (Math.random() - 0.5) * sh * 0.5,
      this.combatCamLook.z + (Math.random() - 0.5) * sh * 0.6,
    );

    session.updateThreat((attacker, info) => {
      this.ui.setWorldThreatMarker(
        new THREE.Vector3(
          this.combatCenter.x + attacker.pos.x,
          2.65 + attacker.y,
          this.combatCenter.z + attacker.pos.z,
        ),
        this.host.camera,
        { lane: info.lane, ticks: info.ticks, category: info.category },
      );
    });

    session.updatePlayerHud({
      loadout: `${this.host.kitName(p1.kitId)} · ${this.host.armorName(p1.armorId)} · 绷带×${this.progress.bandages}`,
    });
    this.ui.setStance(p1.currentAction?.lane ?? p1.stance);
    const p3Name = this.captainEnraged ? `${this.enemyNames[1]} · 狂暴` : this.enemyNames[1];
    const affix2 = enemyAffixDef(this.enemyAffixes[0] ?? undefined);
    const affix3 = enemyAffixDef(this.enemyAffixes[1] ?? undefined);
    session.updateEnemyHud([
      {
        id: 'p2',
        name: this.enemyNames[0],
        target: p2.id === this.lockedTargetId,
        affix: affix2?.name,
        affixDesc: affix2?.description,
      },
      {
        id: 'p3',
        name: p3Name,
        target: p3.id === this.lockedTargetId,
        affix: affix3?.name,
        affixDesc: affix3?.description,
      },
    ]);
    const wave = this.waves[this.waveIndex];
    this.ui.setRound({
      title: wave?.title ?? this.host.campPoi?.name ?? '林地遭遇',
      sub: wave?.sub ?? '击败所有敌人 · Tab 切换目标',
    });

    session.updateRoundEnd(dt, {
      delay: 1.35,
      onStart: (win) => {
        this.postfx.flash(win ? [1.0, 0.88, 0.62] : [0.65, 0.08, 0.06], 0.24);
        this.audio.play(win ? 'chime' : 'fail', 0.95);
      },
      onResolved: (win) => this.resolveCombat(win ? 'win' : 'lose'),
    });
  }

  private makeBanditAI(
    owner: 'p2' | 'p3',
    baseKit: string,
    isCaptain = false,
    enraged = false,
  ): DuelAI {
    const affix = this.enemyAffixes[owner === 'p2' ? 0 : 1] ?? undefined;
    return new DuelAI(owner, 'p1', enemyAIConfig(owner, baseKit, isCaptain, enraged, affix), {
      allowAttack: () =>
        this.session != null &&
        (this.tokenHolder === owner || (isCaptain && this.captainEnraged)),
    });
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
    const token = PVE_PROFILE.token;
    const base = token.switchBase;
    const spread = token.switchSpread;
    this.nextTokenSwitchTick = tick + base + Math.floor(Math.random() * spread);
  }

  private tryUseBandage(sim: CombatSim): void {
    const p1 = sim.getCombatant('p1');
    if (!p1 || !p1.alive) return;
    if (this.progress.bandages <= 0) {
      this.ui.toast('绷带用完了', 1600);
      return;
    }
    if (p1.hp >= p1.maxHp - 0.5) {
      this.ui.toast('生命已满，无需使用绷带', 1600);
      return;
    }
    if (p1.stun || p1.currentAction) {
      this.ui.toast('动作或硬直中无法使用绷带', 1600);
      return;
    }
    this.progress.bandages -= 1;
    const heal = bandageHealAmount(p1.maxHp);
    p1.hp = Math.min(p1.maxHp, p1.hp + heal);
    p1.effects = p1.effects.filter((e) => e.id !== 'bleed');
    this.save();
    this.audio.play('chime', 0.8);
    this.ui.toast(`使用绷带：恢复 ${heal} 生命并止血（剩余 ${this.progress.bandages}）`, 1900);
  }

  private abort(): void {
    const kind = this.kind;
    this.session = null;
    this.combatModels.clear();
    this.carry = null;
    this.waves = [];
    this.captainActive = false;
    this.captainEnraged = false;
    this.preCombatProgress = null;
    this.submode = 'explore';
    this.raw.exitLock();
    this.ui.setThreatWarning(null);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.setHudMode('world');
    this.ui.closeModal(true);
    if (kind === 'patrol') {
      this.host.resetPatrolState(8);
    } else {
      placeOutsideCamp(this.host);
    }
    const pose = this.host.getPlayerPose();
    this.host.settlePlayer(pose.pos, pose.facing);
    this.host.resetCampIdleModels();
    this.host.applyCampVisibility();
    this.host.persistPosition(true);
    this.host.updateQuestHud();
    this.host.updatePlayerHud();
    this.host.setCameraFov(52);
    this.audio.play('ui');
    this.ui.toast(
      kind === 'patrol' ? '已甩开巡逻队，他们正在返回驻地' : '已从战斗中撤退，重新整备后可再次挑战',
      2400,
    );
  }

  private resolveCombat(result: 'win' | 'lose'): void {
    const sim = this.session?.sim ?? null;
    const kind = this.kind;
    const waveIndex = this.waveIndex;
    const waveCount = this.waves.length;
    const eliteAffixes = this.waves.reduce(
      (count, wave) => count + wave.enemies.filter((enemy) => enemy.affix).length,
      0,
    );
    this.session = null;
    this.combatModels.clear();
    this.submode = 'explore';
    this.ui.setThreatWarning(null);
    this.raw.exitLock();
    this.ui.closeModal(true);
    this.ui.clearCombatants();
    this.ui.setRound(null);
    this.ui.setHudMode('world');
    this.fx.update(0);
    const keepWaves = resolveEncounterResult(
      this.host,
      {
        kind,
        waveIndex,
        waveCount,
        armorId: this.armorId,
        kitId: this.kitId,
        carry: this.carry,
        eliteAffixes,
        preCombatProgress: this.preCombatProgress,
      },
      sim,
      result,
      (nextWave, carry) => this.start(kind, nextWave, carry),
    );
    if (!keepWaves) {
      this.carry = null;
      this.waves = [];
      this.captainActive = false;
      this.captainEnraged = false;
      this.preCombatProgress = null;
    }
  }
}
