import type { Vec3 } from '../../core/vec3.ts';
import type { ContactPoint } from './types.ts';

const pointPool: ContactPoint[] = [];
let usedPoints = 0;

/** Call once before a collection/controller sweep; contacts from this sweep share the pool. */
export function beginContactPoolTick(): void {
  usedPoints = 0;
}

export function acquireContactPoint(position: Vec3, separation: number, featureId: number): ContactPoint {
  let p = pointPool[usedPoints];
  if (!p) {
    p = {
      position: { x: 0, y: 0, z: 0 },
      separation: 0,
      featureId: 0,
      normalImpulse: 0,
      tangentImpulse1: 0,
      tangentImpulse2: 0,
      restitutionBias: 0,
      rAx: 0, rAy: 0, rAz: 0,
      rBx: 0, rBy: 0, rBz: 0,
      normalMass: 0, tangentMass1: 0, tangentMass2: 0,
      softBias: 0,
    };
    pointPool.push(p);
  }
  usedPoints += 1;
  p.position.x = position.x;
  p.position.y = position.y;
  p.position.z = position.z;
  p.separation = separation;
  p.featureId = featureId;
  p.normalImpulse = 0;
  p.tangentImpulse1 = 0;
  p.tangentImpulse2 = 0;
  p.restitutionBias = 0;
  p.rAx = 0; p.rAy = 0; p.rAz = 0;
  p.rBx = 0; p.rBy = 0; p.rBz = 0;
  p.normalMass = 0; p.tangentMass1 = 0; p.tangentMass2 = 0;
  p.softBias = 0;
  return p;
}

export function contactPoolSize(): number {
  return pointPool.length;
}
