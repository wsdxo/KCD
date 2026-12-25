import test from 'node:test';
import assert from 'node:assert/strict';
import { quatFromYaw, quatIdentity } from '../src/core/quat.ts';
import { quatRotateVec3 } from '../src/core/quat.ts';
import { collideShapes } from '../src/sim/physics3d/narrowphase.ts';
import { supportShape } from '../src/sim/physics3d/gjk.ts';
import type { ShapeDesc } from '../src/sim/physics3d/types.ts';

const IDENTITY = quatIdentity();
const CUBE_POINTS = [
  { x: -0.5, y: -0.5, z: -0.5 },
  { x: 0.5, y: -0.5, z: -0.5 },
  { x: -0.5, y: 0.5, z: -0.5 },
  { x: 0.5, y: 0.5, z: -0.5 },
  { x: -0.5, y: -0.5, z: 0.5 },
  { x: 0.5, y: -0.5, z: 0.5 },
  { x: -0.5, y: 0.5, z: 0.5 },
  { x: 0.5, y: 0.5, z: 0.5 },
] as const;
const HULL: ShapeDesc = { kind: 'convexHull', points: CUBE_POINTS };
const BOX: ShapeDesc = { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } };
const SPHERE: ShapeDesc = { kind: 'sphere', radius: 0.25 };

test('gjk support mapping: hull cube matches box support', () => {
  const rotation = quatFromYaw(Math.PI / 2);
  const dir = quatRotateVec3(rotation, { x: 0.3, y: 1, z: 0.2 });
  const hull = supportShape(
    { shape: HULL, position: { x: 1, y: 2, z: 3 }, rotation },
    dir,
  );
  const box = supportShape(
    { shape: BOX, position: { x: 1, y: 2, z: 3 }, rotation },
    dir,
  );
  assert.ok(Math.abs(hull.x - box.x) < 1e-9 && Math.abs(hull.y - box.y) < 1e-9 && Math.abs(hull.z - box.z) < 1e-9);
});

test('gjk/epa: convex hull vs sphere and box overlap with analytic depth', () => {
  const vsSphere = collideShapes(
    HULL,
    { x: 0, y: 0, z: 0 },
    IDENTITY,
    SPHERE,
    { x: 0.6, y: 0, z: 0 },
    IDENTITY,
  );
  assert.ok(vsSphere, 'hull and sphere should overlap');
  assert.ok(vsSphere.normal.x > 0.95, `normal ${vsSphere.normal.x}`);
  assert.ok(Math.abs(vsSphere.points[0]!.separation + 0.15) < 0.02, `sep ${vsSphere.points[0]!.separation}`);

  const apart = collideShapes(
    HULL,
    { x: 0, y: 0, z: 0 },
    IDENTITY,
    SPHERE,
    { x: 1.2, y: 0, z: 0 },
    IDENTITY,
  );
  assert.equal(apart, null);

  const vsBox = collideShapes(HULL, { x: 0, y: 0, z: 0 }, IDENTITY, BOX, { x: 0.8, y: 0, z: 0 }, IDENTITY);
  assert.ok(vsBox);
  assert.ok(vsBox.normal.x > 0.95);
  assert.ok(Math.abs(vsBox.points[0]!.separation + 0.2) < 0.02);
  const swapped = collideShapes(BOX, { x: 0.8, y: 0, z: 0 }, IDENTITY, HULL, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.ok(swapped);
  assert.ok(swapped.normal.x < -0.95);
});

test('gjk/epa: convex hull vs plane uses analytic vertex contacts', () => {
  const plane: ShapeDesc = { kind: 'plane', normal: { x: 0, y: 1, z: 0 }, offset: 0 };
  const hit = collideShapes(HULL, { x: 0, y: 0.4, z: 0 }, IDENTITY, plane, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.ok(hit);
  assert.equal(hit.points.length, 4);
  assert.ok(hit.points.every((p) => Math.abs(p.separation + 0.1) < 1e-9));
  assert.ok(hit.normal.y < -0.99);
  const miss = collideShapes(HULL, { x: 0, y: 1.0, z: 0 }, IDENTITY, plane, { x: 0, y: 0, z: 0 }, IDENTITY);
  assert.equal(miss, null);
});
