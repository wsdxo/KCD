import * as THREE from 'three';
import type { InteractableDef, WorldLayoutDef } from '../data/world.ts';
import { interactableWorldPos } from '../data/world.ts';

const LANDMARKS: readonly { id: string; color: number; shape: 'cube' | 'gem' | 'ring' }[] = [
  { id: 'abbey.index', color: 0x69b7d8, shape: 'cube' },
  { id: 'abbey.oracle', color: 0xa78bfa, shape: 'ring' },
  { id: 'beacon.eagle', color: 0x7bd389, shape: 'gem' },
  { id: 'arena.puppet', color: 0xe6b450, shape: 'gem' },
];

function findIt(layout: WorldLayoutDef, id: string): InteractableDef | null {
  return layout.interactables.find((i) => i.id === id) ?? null;
}

/** Adds compact glowing markers for the four remaining seven-law trials. */
export function addLawLandmarks(parent: THREE.Object3D, layout: WorldLayoutDef): void {
  const group = new THREE.Group();
  group.name = 'seven-law-landmarks';
  const stone = new THREE.MeshStandardMaterial({ color: 0x5a534b, roughness: 0.9 });
  for (const item of LANDMARKS) {
    const it = findIt(layout, item.id);
    if (!it) continue;
    const { x, z } = interactableWorldPos(layout, it);
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.15, 0.35, 12), stone);
    base.position.y = 0.175;
    base.receiveShadow = true;
    root.add(base);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.7, 8), stone);
    pillar.position.y = 1.1;
    pillar.castShadow = true;
    root.add(pillar);
    const glow = new THREE.MeshStandardMaterial({
      color: item.color,
      emissive: item.color,
      emissiveIntensity: 0.85,
      roughness: 0.35,
    });
    const orb =
      item.shape === 'cube'
        ? new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.52), glow)
        : item.shape === 'ring'
          ? new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.12, 8, 20), glow)
          : new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glow);
    orb.position.y = 2.18;
    orb.castShadow = true;
    root.add(orb);
    root.name = `landmark-${it.id}`;
    group.add(root);
  }
  parent.add(group);
}
