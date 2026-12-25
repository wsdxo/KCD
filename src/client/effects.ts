import * as THREE from 'three';
import type { PropKind } from '../data/destructibles.ts';
import { FragmentSystem, type FragmentState } from '../sim/visualPhysics.ts';

interface Spark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  active: boolean;
  gravity: number;
}

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  r0: number;
  r1: number;
}

function rgbColor(c: [number, number, number]): THREE.Color {
  return new THREE.Color().setRGB(c[0], c[1], c[2]);
}

export class CombatFX {
  readonly scene: THREE.Scene;
  private sparks: Spark[] = [];
  private rings: RingFx[] = [];
  private sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  private ringGeo = new THREE.RingGeometry(0.82, 1, 36);
  private readonly fragments = new FragmentSystem(192);
  private readonly fragmentGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly fragmentMat = new THREE.MeshStandardMaterial({ color: 0x8b6538, roughness: 0.9 });
  private readonly fragmentMeshes = new Map<number, THREE.Mesh>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private getSpark(): Spark {
    let s = this.sparks.find((x) => !x.active);
    if (!s) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 8;
      this.scene.add(mesh);
      s = {
        mesh,
        mat,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0,
        size: 1,
        active: false,
        gravity: 0,
      };
      this.sparks.push(s);
    }
    return s;
  }

  spawnSparks(pos: THREE.Vector3, color: [number, number, number], count = 8, speed = 4.2, up = 2.0, size = 1): void {
    for (let i = 0; i < count; i++) {
      const s = this.getSpark();
      const a = Math.random() * Math.PI * 2;
      const e = (Math.random() - 0.25) * 1.6;
      const v = speed * (0.4 + Math.random() * 0.8);
      s.mesh.position.copy(pos);
      s.mesh.position.x += (Math.random() - 0.5) * 0.25;
      s.mesh.position.y += (Math.random() - 0.5) * 0.25;
      s.vel.set(Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v + up, Math.sin(a) * Math.cos(e) * v);
      s.maxLife = 0.28 + Math.random() * 0.35;
      s.life = s.maxLife;
      s.size = size * (0.65 + Math.random() * 0.9);
      s.gravity = 9;
      s.active = true;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(s.size);
      s.mat.color.copy(rgbColor(color));
      s.mat.opacity = 1;
    }
  }

  spawnRing(pos: THREE.Vector3, color: [number, number, number], r0 = 0.4, r1 = 2.2, life = 0.32): void {
    const mat = new THREE.MeshBasicMaterial({
      color: rgbColor(color),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, Math.max(0.08, pos.y), pos.z);
    mesh.renderOrder = 7;
    mesh.visible = true;
    this.scene.add(mesh);
    this.rings.push({ mesh, mat, life, maxLife: life, r0, r1 });
  }

  hit(pos: THREE.Vector3, strong = false): void {
    const color: [number, number, number] = strong ? [4.2, 2.8, 1.2] : [3.4, 1.4, 1.9];
    this.spawnSparks(pos, color, strong ? 14 : 8, strong ? 5.2 : 4.0, 2.2, strong ? 1.35 : 1);
    this.spawnRing(pos, color, 0.25, strong ? 1.6 : 1.05, 0.24);
  }

  block(pos: THREE.Vector3): void {
    this.spawnSparks(pos, [1.8, 2.2, 3.4], 6, 3.2, 1.6, 0.8);
    this.spawnRing(pos, [1.2, 1.8, 3.0], 0.2, 0.8, 0.18);
  }

  parry(pos: THREE.Vector3): void {
    this.spawnSparks(pos, [3.8, 3.4, 1.8], 18, 5.4, 2.4, 1.2);
    this.spawnRing(pos, [4.0, 3.3, 1.4], 0.35, 2.4, 0.36);
    this.spawnRing(pos, [2.6, 2.8, 4.4], 0.2, 1.5, 0.28);
  }

  guardBreak(pos: THREE.Vector3): void {
    this.spawnSparks(pos, [3.2, 1.0, 0.5], 12, 4.6, 1.4, 1.0);
    this.spawnRing(pos, [3.0, 0.7, 0.3], 0.3, 1.8, 0.34);
  }

  dodge(pos: THREE.Vector3): void {
    this.spawnRing(pos, [1.4, 2.0, 3.4], 0.25, 1.2, 0.26);
  }

  /** Event-seeded wood/iron/straw debris plus a ground dust ring. */
  propBurst(pos: THREE.Vector3, kind: PropKind, seed: number): void {
    const count = kind === 'barrel' ? 16 : kind === 'crate' ? 13 : 10;
    const created = this.fragments.spawnBurst(
      { x: pos.x, y: Math.max(0.45, pos.y), z: pos.z },
      (seed ^ 0x9e3779b9) >>> 0,
      { count, speed: 3.4, up: 2.7, spread: 0.65, halfSize: 0.14, life: 2.2 },
    );
    for (const f of created) this.ensureFragmentMesh(f);
    this.spawnSparks(pos, [0.7, 0.56, 0.38], 10, 1.5, 0.7, 1.5);
    this.spawnRing(pos, [0.8, 0.66, 0.46], 0.25, 1.7, 0.34);
  }

  private ensureFragmentMesh(f: FragmentState): void {
    let mesh = this.fragmentMeshes.get(f.id);
    if (!mesh) {
      mesh = new THREE.Mesh(this.fragmentGeo, this.fragmentMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.fragmentMeshes.set(f.id, mesh);
      this.scene.add(mesh);
    }
    mesh.visible = true;
    mesh.scale.set(f.half.x * 2, f.half.y * 2, f.half.z * 2);
    mesh.position.set(f.pos.x, f.pos.y, f.pos.z);
    mesh.rotation.set(f.angle.x, f.angle.y, f.angle.z);
  }

  update(dt: number): void {
    this.fragments.step(dt);
    const alive = new Set<number>();
    for (const f of this.fragments.getActive()) {
      alive.add(f.id);
      this.ensureFragmentMesh(f);
    }
    for (const [id, mesh] of this.fragmentMeshes) {
      if (alive.has(id)) continue;
      this.scene.remove(mesh);
      this.fragmentMeshes.delete(id);
    }
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= s.gravity * dt;
      s.vel.multiplyScalar(Math.exp(-2.4 * dt));
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < 0.04) {
        s.mesh.position.y = 0.04;
        s.vel.y = Math.abs(s.vel.y) * 0.25;
        s.vel.x *= 0.6;
        s.vel.z *= 0.6;
      }
      const u = s.life / s.maxLife;
      s.mat.opacity = Math.min(1, u * 2.2);
      s.mesh.scale.setScalar(s.size * (0.4 + u * 0.75));
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      r.life -= dt;
      const u = 1 - Math.max(0, r.life / r.maxLife);
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - u) ** 3);
      r.mesh.scale.setScalar(rad);
      r.mat.opacity = (1 - u) * 0.9;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
      }
    }
  }
}
