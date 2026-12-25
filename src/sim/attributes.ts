import { clamp } from '../core/detMath.ts';

export const BASE_STRENGTH = 10;
/** Reference values used to normalise launch impulses around a default duelist. */
export const REFERENCE_EFFECTIVE_MASS = 82;
export const REFERENCE_ATTACK_WEIGHT_FACTOR = 1.456;

export interface DerivedCombatAttributes {
  strength: number;
  weaponWeight: number;
  armorWeight: number;
  loadoutWeight: number;
  carryCapacity: number;
  encumbrance: number;
  mobility: number;
  effectiveMass: number;
  attackWeightFactor: number;
}

export function normalizeStrength(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return BASE_STRENGTH;
  return clamp(value, 1, 30);
}

/**
 * Deterministic loadout rules (architecture §6.2):
 * weight + strength derive mobility, effective mass and attack impulse factor.
 */
export function deriveCombatAttributes(
  weaponWeight: number,
  armorWeight: number,
  strengthInput: number | undefined,
  gearMoveSpeedMul = 1,
): DerivedCombatAttributes {
  const strength = normalizeStrength(strengthInput);
  const weapon = Math.max(0, weaponWeight);
  const armor = Math.max(0, armorWeight);
  const loadoutWeight = weapon + armor;
  const carryCapacity = 4 + strength * 0.8;
  const encumbrance = Math.max(0, loadoutWeight - carryCapacity);
  const mobility =
    clamp(1 - encumbrance * 0.035, 0.62, 1.0) * Math.max(0.1, gearMoveSpeedMul);
  return {
    strength,
    weaponWeight: weapon,
    armorWeight: armor,
    loadoutWeight,
    carryCapacity,
    encumbrance,
    mobility,
    effectiveMass: 70 + armor * 2.2 + strength * 0.8,
    attackWeightFactor: 1 + weapon * 0.08 + strength * 0.02,
  };
}

export function launchMassScale(attributes: DerivedCombatAttributes): number {
  return clamp(REFERENCE_EFFECTIVE_MASS / attributes.effectiveMass, 0.65, 1.25);
}

export function launchPowerScale(attributes: DerivedCombatAttributes): number {
  return clamp(attributes.attackWeightFactor / REFERENCE_ATTACK_WEIGHT_FACTOR, 0.8, 1.35);
}
