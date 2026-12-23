import * as THREE from 'three';
import { buildArenaScene, type ArenaSceneHandle } from './scenes.ts';
import { KnightModel, KNIGHT_PALETTES } from './knight.ts';

/**
 * Slowly orbiting living-diorama behind the title screen. Reuses the arena
 * environment so the title doubles as an atmospheric preview of the duel hall.
 */
export class TitleScene {
  readonly scene: THREE.Scene;
  private readonly arena: ArenaSceneHandle;
  private readonly p1: KnightModel;
  private readonly p2: KnightModel;

  constructor(opts: { low?: boolean } = {}) {
    this.arena = buildArenaScene({ low: opts.low });
    this.scene = this.arena.scene;
    this.p1 = new KnightModel(this.scene, 'longsword', KNIGHT_PALETTES.player!);
    this.p2 = new KnightModel(this.scene, 'longsword', KNIGHT_PALETTES.sparring!);
    this.p1.setWorldTransform(-0.15, 0.55, 0.55);
    this.p2.setWorldTransform(1.75, -0.75, -0.65);
  }

  update(time: number, dt: number): void {
    this.p1.updateExplore(time, false, dt);
    this.p2.updateExplore(time + 1.7, false, dt);
    this.arena.update(time, dt);
  }

  applyCamera(camera: THREE.PerspectiveCamera, time: number): void {
    const a = time * 0.045 + 0.74;
    camera.position.set(Math.sin(a) * 9.2, 3.25, Math.cos(a) * 9.2);
    camera.lookAt(-2.05, 1.32, 0.15);
  }
}
