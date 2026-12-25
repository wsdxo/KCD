import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aabb,
  aabbContains,
  aabbOverlaps,
  addVec3,
  crossVec3,
  dotVec3,
  lengthVec3,
  mergeAabb,
  normalizeVec3,
  subVec3,
} from '../src/core/vec3.ts';
import {
  quatApproxEquals,
  quatConjugate,
  quatFromYaw,
  quatIdentity,
  quatIntegrate,
  quatNormalize,
  quatRotateVec3,
} from '../src/core/quat.ts';
import { clamp, hashFloatArray } from '../src/core/detMath.ts';

test('vec3: arithmetic, cross product, normalization and AABB utilities', () => {
  const a = { x: 1, y: 2, z: 3 };
  const b = { x: 4, y: -5, z: 6 };
  assert.deepEqual(addVec3(a, b), { x: 5, y: -3, z: 9 });
  assert.deepEqual(subVec3(b, a), { x: 3, y: -7, z: 3 });
  assert.equal(dotVec3({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), 0);
  assert.deepEqual(crossVec3({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(lengthVec3({ x: 3, y: 4, z: 12 }) - 13) < 1e-12);
  assert.deepEqual(normalizeVec3({ x: 0, y: 0, z: 5 }), { x: 0, y: 0, z: 1 });
  assert.deepEqual(normalizeVec3({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), {
    x: 0,
    y: 1,
    z: 0,
  });

  const box = aabb(-1, -1, -1, 1, 1, 1);
  const inside = aabb(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5);
  const other = aabb(0.75, 0.75, 0.75, 2, 2, 2);
  assert.equal(aabbContains(box, inside), true);
  assert.equal(aabbContains(inside, box), false);
  assert.equal(aabbOverlaps(box, other), true);
  assert.equal(aabbOverlaps(inside, other), false);
  const merged = mergeAabb(box, other);
  assert.deepEqual(merged.min, { x: -1, y: -1, z: -1 });
  assert.deepEqual(merged.max, { x: 2, y: 2, z: 2 });
});

test('quat: yaw rotation, inverse, normalization and semi-implicit integration', () => {
  const q = quatFromYaw(Math.PI / 2);
  const forward = quatRotateVec3(q, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(forward.x - 1) < 1e-12 && Math.abs(forward.z) < 1e-12);
  const right = quatRotateVec3(q, { x: 1, y: 0, z: 0 });
  assert.ok(Math.abs(right.z + 1) < 1e-12);
  const back = quatRotateVec3(quatConjugate(q), forward);
  assert.ok(Math.abs(back.z - 1) < 1e-12 && Math.abs(back.x) < 1e-12);
  assert.ok(quatApproxEquals(quatNormalize({ x: 0, y: 2, z: 0, w: 0 }), quatFromYaw(Math.PI), 1e-12));

  let state = quatIdentity();
  for (let i = 0; i < 60; i++) state = quatIntegrate(state, { x: 0, y: 1, z: 0 }, 1 / 60);
  const rotated = quatRotateVec3(state, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(rotated.x - Math.sin(1)) < 2e-3, `expected sin(1), got ${rotated.x}`);
  assert.ok(Math.abs(rotated.z - Math.cos(1)) < 2e-3, `expected cos(1), got ${rotated.z}`);
});

test('detMath: clamp and deterministic float hash', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-2, 0, 3), 0);
  const values = [1, 2, 3.1415926, -0.000001];
  assert.equal(hashFloatArray(values), hashFloatArray(values));
  assert.notEqual(hashFloatArray(values), hashFloatArray([...values, 0.1]));
});
