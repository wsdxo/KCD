import * as THREE from 'three';
import type { ArenaSceneHandle } from './scenes.ts';
import { KnightModel, KNIGHT_PALETTES } from './knight.ts';

export class ArenaStage {
  readonly zero = new THREE.Vector3();
  private p1Model: KnightModel | null = null;
  private p2Model: KnightModel | null = null;
  private modelKey1 = '';
  private modelKey2 = '';
  private readonly arenaCamPos = new THREE.Vector3();
  private readonly arenaCamLook = new THREE.Vector3();
  private arenaCamInit = false;
  private trauma = 0;

  constructor(
    readonly scene: THREE.Scene,
    readonly camera: THREE.PerspectiveCamera,
    readonly arena: ArenaSceneHandle,
  ) {}

  ensureModels(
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

  getModels(): { p1: KnightModel | null; p2: KnightModel | null } {
    return { p1: this.p1Model, p2: this.p2Model };
  }

  setHubModelsIdle(kit: string): void {
    const { m1, m2 } = this.ensureModels(kit, kit, 'player', 'sparring');
    m1.setVisible(true);
    m2.setVisible(true);
    m1.setWorldTransform(-1.9, 0, Math.PI / 2);
    m2.setWorldTransform(1.9, 0, -Math.PI / 2);
  }

  updateHub(time: number, dt: number): void {
    if (this.p1Model) this.p1Model.updateExplore(time, false, dt);
    if (this.p2Model) this.p2Model.updateExplore(time, false, dt);
    this.arena.update(time, dt);
    const angle = time * 0.06 + 0.55;
    this.camera.position.set(Math.sin(angle) * 12.2, 5.2, Math.cos(angle) * 12.2);
    this.camera.lookAt(0, 1.25, 0);
    this.arenaCamInit = false;
  }

  setFov(fov: number): void {
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  resetCamera(): void {
    this.arenaCamInit = false;
  }

  resetTrauma(): void {
    this.trauma = 0;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  decayTrauma(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 2.3);
  }

  applyCamera(dt: number, desired: THREE.Vector3, look: THREE.Vector3, snap = false): void {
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
}
