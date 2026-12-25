import * as THREE from 'three';
import type { CombatSim } from '../sim/combatSim.ts';
import type { ActionDef, CombatantState, Lane, WeaponKitDef } from '../data/combatTypes.ts';
import { clamp, degToRad } from '../core/vec2.ts';

function isShieldKit(kitId: string): boolean {
  return kitId.includes('maceshield');
}

function isGreatswordKit(kitId: string): boolean {
  return kitId.includes('greatsword');
}

function isRiposteKit(kitId: string): boolean {
  return kitId.includes('riposte');
}

function isSpearKit(kitId: string): boolean {
  return kitId.includes('spear');
}

function isAxeKit(kitId: string): boolean {
  return kitId.includes('axe');
}

function isCrossbowKit(kitId: string): boolean {
  return kitId.includes('crossbow');
}

export interface KnightPalette {
  armor: number;
  armorDark: number;
  cloth: number;
  clothDark: number;
  leather: number;
  steel: number;
  accent: number;
  plume: number;
  glow: [number, number, number];
}

export const KNIGHT_PALETTES: Record<string, KnightPalette> = {
  player: {
    armor: 0x9aa6b8,
    armorDark: 0x4a5466,
    cloth: 0x234c82,
    clothDark: 0x162c4e,
    leather: 0x3d2b1f,
    steel: 0xd7deea,
    accent: 0xd8a84a,
    plume: 0x3f7bd1,
    glow: [0.55, 0.78, 1.45],
  },
  bandit: {
    armor: 0x635552,
    armorDark: 0x302725,
    cloth: 0x5e2b25,
    clothDark: 0x331714,
    leather: 0x2f2119,
    steel: 0xb7b2aa,
    accent: 0x9c6b3b,
    plume: 0x8b2d24,
    glow: [1.2, 0.45, 0.3],
  },
  guard: {
    armor: 0x857063,
    armorDark: 0x3f332d,
    cloth: 0x70251f,
    clothDark: 0x3a1110,
    leather: 0x2c1d17,
    steel: 0xc7c1b8,
    accent: 0xc99242,
    plume: 0xb33a28,
    glow: [1.35, 0.4, 0.28],
  },
  sparring: {
    armor: 0x7f9a92,
    armorDark: 0x354f4c,
    cloth: 0x1f5c5e,
    clothDark: 0x103335,
    leather: 0x2b2a22,
    steel: 0xd7dfd9,
    accent: 0xcbab63,
    plume: 0x40b9b1,
    glow: [0.4, 1.35, 1.3],
  },
  dummy: {
    armor: 0x9c7b4f,
    armorDark: 0x5c4528,
    cloth: 0x8b6a3f,
    clothDark: 0x4e3a20,
    leather: 0x4a3521,
    steel: 0xd8c39a,
    accent: 0xcfa14c,
    plume: 0xb08a4a,
    glow: [1.2, 0.9, 0.4],
  },
  opponent: {
    armor: 0x75616b,
    armorDark: 0x3a2c35,
    cloth: 0x7d2133,
    clothDark: 0x40101b,
    leather: 0x2e1e1e,
    steel: 0xd7d0da,
    accent: 0xd9a44a,
    plume: 0xd53a50,
    glow: [1.45, 0.4, 0.48],
  },
};

interface Joints {
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  weapon: THREE.Group;
  shield: THREE.Group | null;
  slash: THREE.Mesh;
}

interface Targets {
  bodyY: number;
  bodyRotX: number;
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  headX: number;
  headY: number;
  armRX: number;
  armRY: number;
  armRZ: number;
  foreRX: number;
  armLX: number;
  armLY: number;
  armLZ: number;
  foreLX: number;
  legLX: number;
  legRX: number;
  shinLX: number;
  shinRX: number;
  wpX: number;
  wpY: number;
  wpZ: number;
  wrX: number;
  wrY: number;
  wrZ: number;
  shX: number;
  shY: number;
  shZ: number;
}

function freshTargets(): Targets {
  return {
    bodyY: 0,
    bodyRotX: 0,
    torsoX: 0.03,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    armRX: -0.55,
    armRY: 0,
    armRZ: 0.18,
    foreRX: -0.6,
    armLX: -0.28,
    armLY: 0,
    armLZ: -0.22,
    foreLX: -0.45,
    legLX: 0,
    legRX: 0,
    shinLX: 0,
    shinRX: 0,
    wpX: 0.42,
    wpY: 0.04,
    wpZ: 0.22,
    wrX: -0.42,
    wrY: -0.12,
    wrZ: -0.25,
    shX: -0.48,
    shY: 0.12,
    shZ: 0.26,
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

function std(color: number, opts: { metal?: number; rough?: number; emissive?: number } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.rough ?? 0.68,
    metalness: opts.metal ?? 0.25,
  });
  if (opts.emissive) {
    m.emissive = new THREE.Color(color);
    m.emissiveIntensity = opts.emissive;
  }
  return m;
}

export class KnightModel {
  readonly root = new THREE.Group();
  readonly kitId: string;
  readonly palette: KnightPalette;
  private j: Joints;
  private t: Targets = freshTargets();
  private flash = 0;
  private baseEmissive: { mat: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  private planeMat: THREE.MeshBasicMaterial;
  private bladeMat: THREE.MeshStandardMaterial;
  private kit: WeaponKitDef;
  private lastCombatSig = '';
  private walkPhase = 0;
  private isDeadLerp = 0;

  constructor(scene: THREE.Scene, kitId: string, palette: KnightPalette) {
    this.kitId = kitId;
    this.palette = palette;
    this.root.name = `knight-${kitId}`;
    scene.add(this.root);
    this.kit = { id: kitId, name: kitId, abilities: [], actions: [], chains: [], parry: { detectPreTicks: 8, stateTicks: 10, recoveryTicks: 18, whiffStaminaCost: 10, successStaminaRefund: 15, riposteTicks: 24, attackerStunTicks: 32 } };

    const p = palette;
    const armor = std(p.armor, { metal: 0.6, rough: 0.42 });
    const armorDark = std(p.armorDark, { metal: 0.5, rough: 0.5 });
    const cloth = std(p.cloth, { metal: 0.05, rough: 0.9 });
    const clothDark = std(p.clothDark, { metal: 0.05, rough: 0.92 });
    const leather = std(p.leather, { metal: 0.05, rough: 0.88 });
    const steel = std(p.steel, { metal: 0.85, rough: 0.25 });
    const accent = std(p.accent, { metal: 0.65, rough: 0.35 });
    this.bladeMat = std(p.steel, { metal: 0.95, rough: 0.16, emissive: 0.35 });
    this.bladeMat.emissive = new THREE.Color().setRGB(p.glow[0] * 0.4, p.glow[1] * 0.4, p.glow[2] * 0.4);
    this.bladeMat.emissiveIntensity = 1.4;
    for (const mat of [armor, armorDark, cloth, clothDark, leather, steel, accent]) {
      this.baseEmissive.push({ mat, color: mat.emissive.clone() });
    }

    const body = new THREE.Group();
    this.root.add(body);
    const torso = new THREE.Group();
    torso.position.set(0, 0.98, 0);
    body.add(torso);

    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, cast = true): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };

    // Pelvis / skirt / tassets
    mk(new THREE.CylinderGeometry(0.25, 0.31, 0.25, 10), clothDark, torso, 0, -0.04, 0);
    mk(new THREE.CylinderGeometry(0.22, 0.27, 0.18, 8), leather, torso, 0, 0.09, 0);
    // Chest and fauld
    const chest = mk(new THREE.CylinderGeometry(0.31, 0.25, 0.48, 8), armor, torso, 0, 0.36, 0);
    chest.scale.set(1.08, 1, 0.72);
    mk(new THREE.BoxGeometry(0.18, 0.32, 0.06), cloth, torso, 0, 0.36, 0.24);
    mk(new THREE.BoxGeometry(0.09, 0.12, 0.03), accent, torso, 0, 0.4, 0.275, false);
    mk(new THREE.CylinderGeometry(0.33, 0.3, 0.07, 8), accent, torso, 0, 0.56, 0);
    // Cape / back cloth
    const cape = mk(new THREE.BoxGeometry(0.52, 0.72, 0.045), cloth, torso, 0, 0.12, -0.32);
    cape.rotation.x = -0.1;
    // Belt
    mk(new THREE.CylinderGeometry(0.265, 0.27, 0.09, 8), leather, torso, 0, 0.09, 0);
    mk(new THREE.BoxGeometry(0.11, 0.11, 0.05), accent, torso, 0, 0.09, 0.26, false);

    // Head
    const head = new THREE.Group();
    head.position.set(0, 0.76, 0);
    torso.add(head);
    mk(new THREE.CylinderGeometry(0.1, 0.13, 0.13, 8), clothDark, head, 0, -0.08, 0);
    const helm = mk(new THREE.SphereGeometry(0.205, 14, 10), armor, head, 0, 0.08, 0);
    helm.scale.set(1, 1.14, 1.02);
    mk(new THREE.CylinderGeometry(0.202, 0.19, 0.16, 10), armorDark, head, 0, 0.0, 0.01);
    mk(new THREE.BoxGeometry(0.27, 0.038, 0.05), std(0x0c0e13, { metal: 0.8, rough: 0.3 }), head, 0, 0.09, 0.185, false);
    mk(new THREE.BoxGeometry(0.045, 0.22, 0.05), accent, head, 0, 0.08, 0.195, false);
    // Plume / crest
    const plume = mk(new THREE.ConeGeometry(0.07, 0.34, 8), std(p.plume, { rough: 0.8 }), head, 0, 0.5, -0.05, false);
    plume.rotation.x = -0.55;
    // dummy has a wooden bucket look
    if (this.kitId === 'dummy') {
      helm.scale.set(1.05, 1, 1);
      plume.visible = false;
      mk(new THREE.TorusGeometry(0.21, 0.025, 6, 12), leather, head, 0, 0.06, 0).rotation.x = Math.PI / 2;
    }

    // Arms
    const armL = new THREE.Group();
    armL.position.set(-0.39, 0.5, 0);
    torso.add(armL);
    const armR = new THREE.Group();
    armR.position.set(0.39, 0.5, 0);
    torso.add(armR);
    for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
      const pauldron = mk(new THREE.SphereGeometry(0.15, 10, 8), armor, arm, side * 0.015, 0.03, 0);
      pauldron.scale.set(1.12, 0.88, 1.08);
      mk(new THREE.CapsuleGeometry(0.085, 0.24, 4, 8), armorDark, arm, 0, -0.19, 0);
    }
    const foreL = new THREE.Group();
    foreL.position.set(0, -0.36, 0);
    armL.add(foreL);
    const foreR = new THREE.Group();
    foreR.position.set(0, -0.36, 0);
    armR.add(foreR);
    for (const [fore, side] of [[foreL, -1], [foreR, 1]] as const) {
      mk(new THREE.CapsuleGeometry(0.075, 0.22, 4, 8), armor, fore, 0, -0.15, 0);
      mk(new THREE.SphereGeometry(0.09, 8, 6), leather, fore, 0, -0.31, 0);
      mk(new THREE.CylinderGeometry(0.085, 0.08, 0.09, 8), accent, fore, 0, -0.24, 0);
      void side;
    }

    // Legs
    const legL = new THREE.Group();
    legL.position.set(-0.16, 0.86, 0);
    body.add(legL);
    const legR = new THREE.Group();
    legR.position.set(0.16, 0.86, 0);
    body.add(legR);
    for (const leg of [legL, legR]) {
      mk(new THREE.CapsuleGeometry(0.1, 0.29, 4, 8), clothDark, leg, 0, -0.23, 0);
      const shin = new THREE.Group();
      shin.position.set(0, -0.45, 0);
      leg.add(shin);
      mk(new THREE.CapsuleGeometry(0.08, 0.28, 4, 8), armorDark, shin, 0, -0.17, 0);
      mk(new THREE.BoxGeometry(0.16, 0.11, 0.28), leather, shin, 0, -0.39, 0.06);
      mk(new THREE.SphereGeometry(0.09, 8, 6), armor, shin, 0, -0.06, 0.06).scale.set(1, 0.8, 1);
      if (leg === legL) (this as unknown as { _shinL: THREE.Group })._shinL = shin;
      else (this as unknown as { _shinR: THREE.Group })._shinR = shin;
    }
    const shinL = (this as unknown as { _shinL: THREE.Group })._shinL;
    const shinR = (this as unknown as { _shinR: THREE.Group })._shinR;
    delete (this as unknown as { _shinL?: unknown })._shinL;
    delete (this as unknown as { _shinR?: unknown })._shinR;

    // Weapon group and shield group, posed relative to torso.
    const weapon = new THREE.Group();
    torso.add(weapon);
    let shield: THREE.Group | null = null;
    if (isShieldKit(kitId)) {
      shield = new THREE.Group();
      torso.add(shield);
      const plate = mk(new THREE.CylinderGeometry(0.38, 0.38, 0.055, 18), cloth, shield, 0, 0, 0);
      plate.rotation.x = Math.PI / 2;
      const rim = mk(new THREE.TorusGeometry(0.38, 0.035, 8, 20), accent, shield, 0, 0, 0);
      rim.rotation.x = 0;
      const boss = mk(new THREE.SphereGeometry(0.11, 10, 8), armor, shield, 0, 0, 0.045);
      boss.scale.set(1, 1, 0.55);
      mk(new THREE.BoxGeometry(0.06, 0.62, 0.03), accent, shield, 0, 0, 0.045, false);
      mk(new THREE.BoxGeometry(0.62, 0.06, 0.03), accent, shield, 0, 0, 0.045, false);
      shield.position.set(-0.22, 0.1, 0.28);
      shield.rotation.set(-0.25, -0.35, 0.1);
    }
    this.buildWeapon(weapon, kitId, steel, accent, leather);

    // Slash arc mesh (composite additive).
    this.planeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(p.glow[0], p.glow[1], p.glow[2]),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const slashGeo = new THREE.RingGeometry(0.55, 1.5, 24, 1, -0.4, Math.PI * 0.9);
    const slash = new THREE.Mesh(slashGeo, this.planeMat);
    slash.position.set(0, 1.15, 0.25);
    slash.visible = false;
    slash.renderOrder = 4;
    body.add(slash);

    this.j = { body, torso, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, weapon, shield, slash };
  }

  private buildWeapon(weapon: THREE.Group, kitId: string, steel: THREE.MeshStandardMaterial, accent: THREE.MeshStandardMaterial, leather: THREE.MeshStandardMaterial): void {
    while (weapon.children.length) {
      const child = weapon.children.pop()!;
      weapon.remove(child);
    }
    const p = this.palette;
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, y, z);
      m.castShadow = true;
      weapon.add(m);
      return m;
    };
    if (isShieldKit(kitId)) {
      // Mace: wooden shaft + flanged iron head.
      part(new THREE.CylinderGeometry(0.032, 0.038, 0.92, 8), leather, 0.34);
      part(new THREE.SphereGeometry(0.045, 8, 6), accent, 0.83);
      const heavy = kitId.includes('bulwark') || kitId.includes('oath');
      const head = part(new THREE.IcosahedronGeometry(heavy ? 0.175 : 0.15, 0), steel, 0.98);
      head.scale.set(1.15, 1.25, 1.15);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = part(new THREE.ConeGeometry(0.036, 0.16, 5), accent, 0.98, 0);
        spike.position.set(Math.cos(a) * 0.14, 0.98, Math.sin(a) * 0.14);
        spike.rotation.z = -Math.cos(a) * 1.2;
        spike.rotation.x = Math.sin(a) * 1.2;
      }
    } else if (kitId === 'dummy') {
      // Practice sword: wooden blade.
      part(new THREE.CylinderGeometry(0.032, 0.035, 0.36, 6), leather, 0.16);
      part(new THREE.BoxGeometry(0.24, 0.045, 0.075), accent, 0.36);
      const blade = part(new THREE.BoxGeometry(0.085, 0.95, 0.028), std(0xa47d49, { rough: 0.8 }), 0.85);
      blade.scale.set(1, 1, 1);
    } else if (isGreatswordKit(kitId)) {
      // Greatsword: long grip, broad crossguard, massive glowing blade.
      part(new THREE.CylinderGeometry(0.04, 0.046, 0.5, 8), leather, 0.14);
      part(new THREE.SphereGeometry(0.07, 8, 6), accent, -0.13);
      part(new THREE.BoxGeometry(0.52, 0.07, 0.095), accent, 0.42);
      const blade = part(new THREE.BoxGeometry(0.135, 1.58, 0.048), this.bladeMat, 1.18);
      blade.castShadow = true;
      const tip = part(new THREE.ConeGeometry(0.07, 0.24, 4), this.bladeMat, 2.08);
      tip.rotation.y = Math.PI / 4;
      part(new THREE.BoxGeometry(0.032, 1.3, 0.054), std(p.steel, { metal: 0.9, rough: 0.2 }), 1.15);
    } else if (isRiposteKit(kitId)) {
      // Rapier: slender blade with swept guard.
      part(new THREE.CylinderGeometry(0.028, 0.033, 0.28, 8), leather, 0.1);
      part(new THREE.SphereGeometry(0.052, 8, 6), accent, -0.08);
      part(new THREE.BoxGeometry(0.3, 0.04, 0.07), accent, 0.27);
      const ring = part(new THREE.TorusGeometry(0.11, 0.018, 6, 14), accent, 0.42);
      ring.rotation.x = Math.PI / 2;
      const blade = part(new THREE.BoxGeometry(0.048, 1.24, 0.022), this.bladeMat, 0.94);
      blade.castShadow = true;
      const tip = part(new THREE.ConeGeometry(0.028, 0.18, 4), this.bladeMat, 1.65);
      tip.rotation.y = Math.PI / 4;
    } else if (isSpearKit(kitId)) {
      // Spear: long ash shaft with leaf-shaped tip.
      part(new THREE.CylinderGeometry(0.028, 0.032, 1.95, 8), leather, 0.62);
      part(new THREE.CylinderGeometry(0.036, 0.032, 0.12, 8), accent, 1.62);
      const tip = part(new THREE.ConeGeometry(0.065, 0.34, 4), this.bladeMat, 1.84);
      tip.rotation.y = Math.PI / 4;
      part(new THREE.BoxGeometry(0.2, 0.035, 0.035), accent, 1.58, 0.02);
    } else if (isAxeKit(kitId)) {
      // Battle axe: heavy shaft with broad crescent head.
      part(new THREE.CylinderGeometry(0.036, 0.04, 1.18, 8), leather, 0.36);
      part(new THREE.BoxGeometry(0.34, 0.42, 0.075), steel, 0.98, 0.12);
      const edge = part(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 12, 1, false, 0, Math.PI), this.bladeMat, 0.98, 0.18);
      edge.rotation.z = Math.PI / 2;
      edge.rotation.y = 0;
      part(new THREE.BoxGeometry(0.14, 0.16, 0.1), accent, 0.98, 0);
    } else if (isCrossbowKit(kitId)) {
      // Crossbow: wooden stock, horizontal bow limbs and bolt rail.
      part(new THREE.BoxGeometry(0.09, 0.68, 0.11), leather, 0.3, 0.02);
      const bow = part(new THREE.TorusGeometry(0.34, 0.026, 6, 18, Math.PI), steel, 0.62, 0.04);
      bow.rotation.z = Math.PI;
      bow.rotation.y = Math.PI / 2;
      part(new THREE.BoxGeometry(0.025, 0.54, 0.025), accent, 0.42, 0.09);
      part(new THREE.ConeGeometry(0.035, 0.16, 4), this.bladeMat, 0.78, 0.09).rotation.x = 0;
    } else {
      // Longsword: leather grip, gold crossguard, tapered blade with glow edge.
      part(new THREE.CylinderGeometry(0.035, 0.038, 0.3, 8), leather, 0.12);
      part(new THREE.SphereGeometry(0.055, 8, 6), accent, -0.05);
      part(new THREE.BoxGeometry(0.34, 0.055, 0.08), accent, 0.3);
      const blade = part(new THREE.BoxGeometry(0.08, 1.08, 0.028), this.bladeMat, 0.86);
      blade.castShadow = true;
      const tip = part(new THREE.ConeGeometry(0.045, 0.18, 4), this.bladeMat, 1.49);
      tip.rotation.y = Math.PI / 4;
      // fuller line
      part(new THREE.BoxGeometry(0.022, 0.92, 0.034), std(p.steel, { metal: 0.9, rough: 0.2 }), 0.85);
    }
  }

  hitFlash(v = 1): void {
    this.flash = Math.max(this.flash, v);
  }

  private setTargets(center: THREE.Vector3 | null, c: CombatantState, sim: CombatSim, dt: number, time: number): void {
    const t = (this.t = freshTargets());
    this.j.slash.visible = false;
    this.planeMat.opacity = 0;
    const rt = c.currentAction;
    const stun = c.stun;
    // Base guard lane presentation.
    let lane: Lane = c.stance;
    if (rt && rt.category !== 'parry') lane = rt.lane;
    if (lane === 'left') {
      t.wpX = 0.02;
      t.wpY = 0.2;
      t.wpZ = 0.34;
      t.wrX = -0.5;
      t.wrY = 0.5;
      t.wrZ = 0.75;
      t.armRZ = 0.42;
      t.armRX = -0.7;
      t.torsoY = 0.15;
      t.shX = -0.12;
      t.shY = 0.1;
      t.shZ = 0.34;
    } else if (lane === 'right') {
      t.wpX = 0.5;
      t.wpY = 0.14;
      t.wpZ = 0.25;
      t.wrX = -0.45;
      t.wrY = -0.3;
      t.wrZ = -0.55;
      t.armRZ = 0.05;
      t.torsoY = -0.15;
      t.shX = -0.3;
      t.shY = 0.05;
      t.shZ = 0.24;
    } else {
      t.wpX = 0.24;
      t.wpY = 0.5;
      t.wpZ = 0.26;
      t.wrX = -0.85;
      t.wrY = 0.02;
      t.wrZ = -0.12;
      t.armRX = -1.15;
      t.armRZ = 0.35;
      t.foreRX = -0.75;
      t.shX = -0.2;
      t.shY = 0.08;
      t.shZ = 0.34;
    }

    if (rt) {
      const age = sim.state.tick - rt.startTick;
      if (rt.category === 'dodge') {
        t.bodyY = -0.18;
        t.torsoX = 0.55;
        t.torsoY = 0;
        t.armRX = -0.9;
        t.armLX = -0.8;
        t.legLX = -0.85;
        t.legRX = 0.55;
        t.shinLX = 0.9;
        t.shinRX = 0.55;
        t.wrX = -0.2;
        t.wpZ = 0.18;
      } else if (rt.category === 'parry') {
        t.torsoY = lane === 'left' ? 0.3 : lane === 'right' ? -0.3 : 0;
        t.torsoX = -0.08;
        t.wpX = lane === 'left' ? 0.02 : lane === 'right' ? 0.55 : 0.24;
        t.wpY = lane === 'top' ? 0.6 : 0.28;
        t.wpZ = 0.42;
        t.wrX = -1.15;
        t.wrZ = lane === 'left' ? 0.9 : lane === 'right' ? -0.9 : 0.2;
        t.armRX = -1.3;
        t.armRZ = 0.5;
        t.foreRX = -0.4;
      } else {
        const action = this.actionFor(sim, c, rt.abilityId);
        if (action) {
          const hitTick = action.hitTicks[0] ?? action.startup;
          const effAge = age + rt.skipTicks;
          const pre = effAge < hitTick;
          const isHeavy = action.tags.includes('Action.Heavy');
          const isHeavyTop = action.id.endsWith('heavy_top');
          const isLightTop = action.id.endsWith('light_top');
          const isGB = action.category === 'guardBreak';
          const preP = clamp(effAge / Math.max(1, hitTick), 0, 1);
          const postP = clamp((effAge - hitTick) / Math.max(1, action.active + 4), 0, 1);
          if (isGB) {
            t.torsoY = 0;
            t.torsoX = pre ? -0.18 : 0.35;
            t.armLX = pre ? -0.5 : -1.5;
            t.armLZ = -0.1;
            t.foreLX = pre ? -0.8 : -0.1;
            t.wpX = 0.38;
            t.wpY = 0.2;
            t.wpZ = pre ? 0.08 : 0.43;
            t.wrX = -0.35;
            t.armRX = -0.5;
          } else if (isHeavyTop) {
            t.torsoX = pre ? -0.24 * preP : 0.42 * (1 - postP);
            t.armRX = -2.35 + preP * 0.2;
            t.armRZ = 0.1;
            t.foreRX = -0.25;
            t.wpX = 0.08;
            t.wpY = 0.5 + preP * 0.52;
            t.wpZ = pre ? -0.05 : 0.4;
            t.wrX = pre ? 0.55 : -2.2 + postP * 2.9;
            t.wrZ = 0;
          } else if (isLightTop) {
            t.torsoX = pre ? -0.15 : 0.35;
            t.armRX = pre ? -1.4 : -1.65;
            t.armRZ = 0.3;
            t.foreRX = pre ? -1.55 : -0.1;
            t.wpX = 0.22;
            t.wpY = 0.22;
            t.wpZ = pre ? 0.02 : 0.8;
            t.wrX = Math.PI / 2 - 0.05;
            t.wrZ = 0;
          } else if (lane === 'left') {
            // Swing from left to right.
            const sw = pre ? -1 : 1;
            const p = pre ? preP : postP;
            t.torsoY = pre ? -0.55 * p : 0.55 * (1 - p * 0.4);
            t.torsoX = 0.08;
            t.wpX = pre ? 0.04 - 0.12 * p : -0.2 + 0.85 * p;
            t.wpY = 0.22 + (isHeavy ? 0.16 : 0);
            t.wpZ = 0.34 + (isHeavy ? 0.06 : 0.05) * p;
            t.wrX = -0.55;
            t.wrY = 0.6 - 1.2 * (pre ? 0 : p);
            t.wrZ = 1.15 - 2.35 * (pre ? 0 : p);
            t.armRX = pre ? -0.95 : -1.5;
            t.armRZ = 0.45;
            void sw;
          } else {
            // Right lane: mirror swing.
            const p = pre ? preP : postP;
            t.torsoY = pre ? 0.55 * p : -0.55 * (1 - p * 0.4);
            t.torsoX = 0.08;
            t.wpX = pre ? 0.62 + 0.1 * p : 0.72 - 0.95 * p;
            t.wpY = 0.2 + (isHeavy ? 0.16 : 0);
            t.wpZ = 0.3 + 0.1 * p;
            t.wrX = -0.5;
            t.wrY = -0.6 + 1.2 * (pre ? 0 : p);
            t.wrZ = -1.05 + 2.3 * (pre ? 0 : p);
            t.armRX = pre ? -0.95 : -1.5;
            t.armRZ = 0.05;
          }
          // Slash FX on active frames.
          const showSlash = effAge >= hitTick - 2 && effAge <= hitTick + action.active + 2;
          if (showSlash) {
            const j = this.j;
            j.slash.visible = true;
            j.slash.rotation.set(0, 0, 0);
            j.slash.position.set(0.05, 1.16, 0.3);
            const fade = 1 - clamp((effAge - hitTick) / (action.active + 3), 0, 1);
            this.planeMat.opacity = 0.72 * fade;
            if (isHeavyTop) {
              j.slash.rotation.set(Math.PI * 0.5, 0, -0.15);
              j.slash.position.set(0, 1.45, 0.45);
            } else if (isLightTop) {
              j.slash.rotation.set(Math.PI * 0.5, 0, 0.15);
              j.slash.position.set(0.2, 1.15, 0.85);
              j.slash.scale.set(0.55, 0.55, 0.55);
            } else if (lane === 'left') {
              j.slash.rotation.set(-Math.PI * 0.5, 0, 1.25);
              j.slash.scale.set(1.05, 1.05, 1.05);
            } else {
              j.slash.rotation.set(-Math.PI * 0.5, 0, 1.95);
              j.slash.scale.set(1.05, 1.05, 1.05);
            }
          }
        }
      }
    }

    if (stun) {
      const k = stun.kind;
      if (k === 'hit') {
        t.torsoX = -0.34;
        t.headX = -0.2;
        t.bodyY = -0.03;
        t.armLX = -0.9;
        t.armRX = -0.2;
        t.wpY = -0.05;
        t.wrX = 0.25;
      } else if (k === 'parried') {
        t.torsoX = -0.5;
        t.torsoY = 0.3;
        t.armRX = 0.5;
        t.armRZ = -0.1;
        t.armLX = -1.0;
        t.wpX = 0.7;
        t.wpY = -0.1;
        t.wpZ = 0.05;
        t.wrX = 0.9;
        t.wrZ = -1.0;
      } else if (k === 'guardBroken') {
        t.torsoX = -0.24;
        t.torsoZ = 0.18;
        t.armRX = -0.15;
        t.armRZ = -0.2;
        t.armLX = -0.1;
        t.wpX = 0.56;
        t.wpY = -0.18;
        t.wrX = 1.0;
        t.wrZ = -0.9;
      } else if (k === 'block') {
        t.torsoX = -0.12;
        t.wpZ = 0.32;
        t.shX = -0.25;
      } else if (k === 'stagger') {
        t.torsoX = 0.28;
        t.headX = -0.15;
        t.armLX = -0.8;
      } else if (k === 'parryWhiff') {
        t.torsoY = 0.3;
        t.armRX = -0.3;
        t.armRZ = -0.5;
        t.wpX = 0.65;
        t.wpY = 0.0;
        t.wrZ = -1.2;
      } else if (k === 'feint') {
        t.torsoX = 0.12;
        t.wpY = 0.15;
      }
    }

    if (c.airborne) {
      t.bodyRotX = -0.28;
      t.torsoX = -0.22;
      t.armLX = -1.05;
      t.armRX = -0.85;
      t.armLZ = -0.35;
      t.foreLX = -0.35;
      t.legLX = -0.38;
      t.legRX = 0.28;
      t.shinLX = 0.5;
      t.shinRX = 0.3;
      t.wpY = 0.18;
    }

    if (!c.alive) {
      t.bodyRotX = -1.42;
      t.bodyY = 0.2;
      t.torsoX = 0;
      t.armLX = 0.3;
      t.armRX = 0.2;
      t.wpX = 0.66;
      t.wpY = 0.05;
      t.wrZ = -1.3;
      t.legLX = -0.2;
      t.legRX = 0.15;
      t.shinLX = 0.3;
      t.shinRX = 0.1;
    }
    void time;
    void center;
  }

  private actionFor(sim: CombatSim, c: CombatantState, abilityId: string): ActionDef | null {
    const kit = sim.kits[c.kitId];
    if (!kit) return null;
    const ab = kit.abilities.find((a) => a.id === abilityId);
    if (!ab) return null;
    return kit.actions.find((a) => a.id === ab.action) ?? null;
  }

  updateCombat(c: CombatantState, sim: CombatSim, center: THREE.Vector3, dt: number, time: number): void {
    const fx = center.x + c.pos.x;
    const fz = center.z + c.pos.z;
    this.root.position.x = fx;
    this.root.position.z = fz;
    this.root.position.y = center.y + c.y;
    this.root.rotation.y = c.facing;
    this.updatePose(c, sim, dt, time);
  }

  setWorldTransform(x: number, z: number, yaw: number, y = 0): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
  }

  updateExplore(time: number, moving: boolean, dt: number): void {
    const t = (this.t = freshTargets());
    // Sword resting on shoulder, shield relaxed at side.
    t.torsoX = 0.07;
    t.torsoY = 0.06;
    t.armRX = -1.05;
    t.armRZ = 0.45;
    t.foreRX = -1.15;
    t.wpX = 0.34;
    t.wpY = 0.58;
    t.wpZ = 0.02;
    t.wrX = 0.65;
    t.wrZ = 0.15;
    t.armLX = -0.25;
    t.armLZ = -0.25;
    t.shX = -0.25;
    t.shY = 0.04;
    t.shZ = 0.28;
    if (moving) {
      this.walkPhase += dt * 9.2;
      const s = Math.sin(this.walkPhase);
      const c = Math.cos(this.walkPhase);
      t.legLX = s * 0.68;
      t.legRX = -s * 0.68;
      t.shinLX = Math.max(0, -c) * 0.95;
      t.shinRX = Math.max(0, c) * 0.95;
      t.armLX = -0.25 - s * 0.4;
      t.torsoY = s * 0.12;
      t.torsoX = 0.1;
      t.bodyY = Math.abs(c) * 0.045 - 0.03;
      t.headX = -0.05;
    } else {
      t.bodyY = Math.sin(time * 2.1) * 0.01;
      t.torsoX = 0.05 + Math.sin(time * 2.1) * 0.012;
      t.headY = Math.sin(time * 0.5) * 0.08;
      t.legLX = 0.02;
      t.legRX = -0.02;
    }
    this.dampPose(dt);
  }

  private updatePose(c: CombatantState, sim: CombatSim, dt: number, time: number): void {
    this.setTargets(null, c, sim, dt, time);
    // Dead body droop ignores most pose damping.
    if (!c.alive) this.isDeadLerp = Math.min(1, this.isDeadLerp + dt * 3);
    else this.isDeadLerp = Math.max(0, this.isDeadLerp - dt * 5);
    this.dampPose(dt, !c.alive ? 9 : 18);
  }

  private dampPose(dt: number, lambda = 16): void {
    const j = this.j;
    const t = this.t;
    const L = lambda;
    j.body.position.y = damp(j.body.position.y, t.bodyY, L * 0.7, dt);
    j.body.rotation.x = damp(j.body.rotation.x, t.bodyRotX, L * 0.7, dt);
    j.torso.rotation.x = damp(j.torso.rotation.x, t.torsoX, L, dt);
    j.torso.rotation.y = damp(j.torso.rotation.y, t.torsoY, L, dt);
    j.torso.rotation.z = damp(j.torso.rotation.z, t.torsoZ, L, dt);
    j.head.rotation.x = damp(j.head.rotation.x, t.headX, L, dt);
    j.head.rotation.y = damp(j.head.rotation.y, t.headY, L, dt);
    j.armR.rotation.x = damp(j.armR.rotation.x, t.armRX, L * 1.2, dt);
    j.armR.rotation.y = damp(j.armR.rotation.y, t.armRY, L, dt);
    j.armR.rotation.z = damp(j.armR.rotation.z, t.armRZ, L, dt);
    j.foreR.rotation.x = damp(j.foreR.rotation.x, t.foreRX, L, dt);
    j.armL.rotation.x = damp(j.armL.rotation.x, t.armLX, L, dt);
    j.armL.rotation.y = damp(j.armL.rotation.y, t.armLY, L, dt);
    j.armL.rotation.z = damp(j.armL.rotation.z, t.armLZ, L, dt);
    j.foreL.rotation.x = damp(j.foreL.rotation.x, t.foreLX, L, dt);
    j.legL.rotation.x = damp(j.legL.rotation.x, t.legLX, L, dt);
    j.legR.rotation.x = damp(j.legR.rotation.x, t.legRX, L, dt);
    j.shinL.rotation.x = damp(j.shinL.rotation.x, t.shinLX, L, dt);
    j.shinR.rotation.x = damp(j.shinR.rotation.x, t.shinRX, L, dt);
    j.weapon.position.x = damp(j.weapon.position.x, t.wpX, L * 1.5, dt);
    j.weapon.position.y = damp(j.weapon.position.y, t.wpY, L * 1.5, dt);
    j.weapon.position.z = damp(j.weapon.position.z, t.wpZ, L * 1.5, dt);
    j.weapon.rotation.x = damp(j.weapon.rotation.x, t.wrX, L * 1.4, dt);
    j.weapon.rotation.y = damp(j.weapon.rotation.y, t.wrY, L * 1.4, dt);
    j.weapon.rotation.z = damp(j.weapon.rotation.z, t.wrZ, L * 1.4, dt);
    if (j.shield) {
      j.shield.position.x = damp(j.shield.position.x, t.shX - 0.2, L, dt);
      j.shield.position.y = damp(j.shield.position.y, t.shY + 0.1, L, dt);
      j.shield.position.z = damp(j.shield.position.z, t.shZ + 0.02, L, dt);
      j.shield.rotation.z = damp(j.shield.rotation.z, t.shZ * 0.5, L, dt);
    }
    // Hit flash decay.
    this.flash = Math.max(0, this.flash - dt * 5.5);
    const f = this.flash;
    for (const { mat, color } of this.baseEmissive) {
      mat.emissive.copy(color);
      mat.emissive.r += f * 1.6;
      mat.emissive.g += f * 0.75;
      mat.emissive.b += f * 0.55;
    }
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
  }
}
