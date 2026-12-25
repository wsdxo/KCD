import * as THREE from 'three';
import type { ProjectileSnapshot } from '../data/combatTypes.ts';

/** Lightweight Three.js pool for authoritative projectile snapshots. */
export class ProjectileView {
  private readonly scene: THREE.Scene;
  private readonly geometry = new THREE.BoxGeometry(0.06, 0.06, 0.9);
  private readonly material = new THREE.MeshStandardMaterial({
    color: 0xd8c9a3,
    roughness: 0.55,
    metalness: 0.35,
  });
  private readonly meshes = new Map<number, THREE.Mesh>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  sync(list: readonly ProjectileSnapshot[]): void {
    const active = new Set<number>();
    for (const p of list) {
      active.add(p.id);
      let mesh = this.meshes.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.geometry, this.material);
        mesh.castShadow = true;
        this.meshes.set(p.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(p.pos.x, 1.15, p.pos.z);
      mesh.rotation.y = Math.atan2(p.vx, p.vz);
      mesh.visible = true;
    }
    for (const [id, mesh] of this.meshes) {
      if (active.has(id)) continue;
      this.scene.remove(mesh);
      this.meshes.delete(id);
    }
  }

  clear(): void {
    for (const mesh of this.meshes.values()) this.scene.remove(mesh);
    this.meshes.clear();
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}
