import test from 'node:test';
import assert from 'node:assert/strict';
import { aabbOverlaps, type Aabb } from '../src/core/vec3.ts';
import { quatFromYaw, quatIdentity } from '../src/core/quat.ts';
import { DynamicAabbTree } from '../src/sim/physics3d/broadphase.ts';
import { collideShapes } from '../src/sim/physics3d/narrowphase.ts';
import { computeMassProperties, computeShapeAabb } from '../src/sim/physics3d/shape.ts';
import type { ShapeDesc } from '../src/sim/physics3d/types.ts';

const IDENTITY = quatIdentity();
const BOX: ShapeDesc = { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } };
const PLANE: ShapeDesc = { kind: 'plane', normal: { x: 0, y: 1, z: 0 }, offset: 0 };

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function randomAabb(rng: () => number): Aabb {
  const x = rng() * 20 - 10;
  const y = rng() * 10;
  const z = rng() * 20 - 10;
  const hx = 0.2 + rng() * 1.2;
  const hy = 0.2 + rng() * 1.2;
  const hz = 0.2 + rng() * 1.2;
  return { min: { x: x - hx, y: y - hy, z: z - hz }, max: { x: x + hx, y: y + hy, z: z + hz } };
}

test('broadphase: dynamic tree queries match brute force through insert/move/remove', () => {
  const rng = makeRng(12345);
  const tree = new DynamicAabbTree(128);
  const bounds = new Map<number, Aabb>();
  for (let id = 0; id < 60; id++) {
    const b = randomAabb(rng);
    bounds.set(id, b);
    tree.createProxy(b, id);
  }
  const assertMatches = () => {
    for (let probe = 0; probe < 15; probe++) {
      const query = randomAabb(rng);
      const got: number[] = [];
      tree.query(query, (id) => got.push(id));
      got.sort((a, b) => a - b);
      const expected: number[] = [];
      for (const [id, b] of bounds) {
        const fat = tree.getFatAabb(id)!;
        if (aabbOverlaps(fat, query)) expected.push(id);
      }
      expected.sort((a, b) => a - b);
      assert.deepEqual(got, expected);
    }
  };
  assertMatches();
  for (let step = 0; step < 25; step++) {
    const id = Math.floor(rng() * 60);
    const next = randomAabb(rng);
    const prev = bounds.get(id)!;
    tree.moveProxy(id, next, {
      x: next.min.x - prev.min.x,
      y: next.min.y - prev.min.y,
      z: next.min.z - prev.min.z,
    });
    bounds.set(id, next);
    assertMatches();
  }
  for (let id = 0; id < 60; id += 4) {
    tree.destroyProxy(id);
    bounds.delete(id);
    assertMatches();
  }
  assert.equal(tree.count, bounds.size);
});

test('shape AABB and mass properties: sphere, capsule, box and rotated box', () => {
  const sphere: ShapeDesc = { kind: 'sphere', radius: 0.5 };
  const sphereAabb = computeShapeAabb(sphere, { x: 1, y: 2, z: 3 }, IDENTITY)!;
  assert.deepEqual(sphereAabb.min, { x: 0.5, y: 1.5, z: 2.5 });
  assert.deepEqual(sphereAabb.max, { x: 1.5, y: 2.5, z: 3.5 });

  const cap: ShapeDesc = { kind: 'capsule', radius: 0.4, halfHeight: 0.6 };
  const capAabb = computeShapeAabb(cap, { x: 0, y: 1, z: 0 }, IDENTITY)!;
  assert.ok(Math.abs(capAabb.min.y) < 1e-9 && Math.abs(capAabb.max.y - 2) < 1e-9);

  const rotated = computeShapeAabb(BOX, { x: 0, y: 0, z: 0 }, quatFromYaw(Math.PI / 4))!;
  assert.ok(Math.abs(rotated.max.x - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(rotated.max.z - Math.SQRT1_2) < 1e-9);
  assert.equal(computeShapeAabb(PLANE, { x: 0, y: 0, z: 0 }, IDENTITY), null);

  const boxMass = computeMassProperties(BOX, 1, 12);
  assert.equal(boxMass.mass, 12);
  assert.ok(Math.abs(boxMass.inertia.x - 2) < 1e-9);
  const sphereMass = computeMassProperties(sphere, 1, 10);
  assert.ok(Math.abs(sphereMass.inertia.x - 0.4 * 10 * 0.25) < 1e-9);
});

test('narrowphase: spheres, capsules, plane contacts and sphere-box', () => {
  const s1 = collideShapes(
    { kind: 'sphere', radius: 1 },
    { x: 0, y: 0, z: 0 },
    IDENTITY,
    { kind: 'sphere', radius: 1 },
    { x: 1.5, y: 0, z: 0 },
    IDENTITY,
  );
  assert.ok(s1 && s1.points.length === 1);
  assert.deepEqual(s1.normal, { x: 1, y: 0, z: 0 });
  assert.ok(Math.abs(s1.points[0]!.separation + 0.5) < 1e-12);

  const cap: ShapeDesc = { kind: 'capsule', radius: 0.4, halfHeight: 0.6 };
  const capPlane = collideShapes(cap, { x: 0, y: 0.9, z: 0 }, IDENTITY, PLANE, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.ok(capPlane && capPlane.points.length === 1);
  assert.ok(Math.abs(capPlane.points[0]!.separation + 0.1) < 1e-9);
  assert.ok(Math.abs(capPlane.normal.y + 1) < 1e-9);

  const capA = collideShapes(
    cap,
    { x: 0, y: 1, z: 0 },
    IDENTITY,
    cap,
    { x: 0.6, y: 1, z: 0 },
    IDENTITY,
  );
  assert.ok(capA);
  assert.ok(Math.abs(capA.normal.x - 1) < 1e-9);
  assert.ok(Math.abs(capA.points[0]!.separation + 0.2) < 1e-9);

  const sphereAbove = collideShapes(
    { kind: 'sphere', radius: 0.3 },
    { x: 0, y: 1.31, z: 0 },
    IDENTITY,
    BOX,
    { x: 0, y: 0.5, z: 0 },
    IDENTITY,
  );
  assert.equal(sphereAbove, null);
  const sphereHit = collideShapes(
    { kind: 'sphere', radius: 0.3 },
    { x: 0, y: 1.2, z: 0 },
    IDENTITY,
    BOX,
    { x: 0, y: 0.5, z: 0 },
    IDENTITY,
  );
  assert.ok(sphereHit);
  assert.ok(sphereHit.normal.y < -0.99);
  assert.ok(Math.abs(sphereHit.points[0]!.separation + 0.1) < 1e-9);

  const boxPlane = collideShapes(BOX, { x: 0, y: 0.5, z: 0 }, IDENTITY, PLANE, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.ok(boxPlane && boxPlane.points.length === 4);
  assert.ok(Math.abs(boxPlane.normal.y + 1) < 1e-9);
  const halfSunk = collideShapes(BOX, { x: 0, y: 0.4, z: 0 }, IDENTITY, PLANE, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.ok(halfSunk && halfSunk.points.length === 4);
  assert.ok(halfSunk.points.every((p) => Math.abs(p.separation + 0.1) < 1e-9));
});

test('box-box: four-point face manifold and tilted edge-only contacts', () => {
  const flat = collideShapes(BOX, { x: 0, y: 0.5, z: 0 }, IDENTITY, BOX, { x: 0, y: 1.5, z: 0 }, IDENTITY);
  assert.ok(flat);
  assert.equal(flat.points.length, 4);
  assert.ok(flat.normal.y > 0.999);
  assert.ok(flat.points.every((p) => Math.abs(p.separation) < 1e-9));

  const tilt = quatFromYaw(0);
  const tiltedQuat = { x: Math.sin(0.01), y: tilt.y, z: 0, w: Math.cos(0.01) };
  const tilted = collideShapes(BOX, { x: 0, y: 0.5, z: 0 }, IDENTITY, BOX, { x: 0, y: 1.5, z: 0 }, tiltedQuat);
  assert.ok(tilted);
  assert.ok(tilted.points.length >= 1 && tilted.points.length <= 4);
  assert.ok(tilted.points.every((p) => p.separation <= 1e-9));
});

test('capsule-box: top contact, penetration depth and normal direction', () => {
  const cap: ShapeDesc = { kind: 'capsule', radius: 0.4, halfHeight: 0.6 };
  const touching = collideShapes(
    cap,
    { x: 0, y: 1.5, z: 0 },
    IDENTITY,
    BOX,
    { x: 0, y: 0, z: 0 },
    IDENTITY,
  );
  assert.ok(touching);
  assert.ok(touching.points[0]!.separation >= -1e-4);
  assert.ok(touching.normal.y < -0.99);

  const sunk = collideShapes(
    cap,
    { x: 0, y: 1.4, z: 0 },
    IDENTITY,
    BOX,
    { x: 0, y: 0, z: 0 },
    IDENTITY,
  );
  assert.ok(sunk);
  assert.ok(Math.abs(sunk.points[0]!.separation + 0.1) < 1e-3);
  assert.ok(sunk.normal.y < -0.99);
});
