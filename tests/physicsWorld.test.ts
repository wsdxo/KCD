import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsWorld } from '../src/sim/physics3d/world.ts';
import { DEFAULT_PHYSICS_CONFIG } from '../src/sim/physics3d/types.ts';
import type { BodyId } from '../src/sim/physics3d/types.ts';
import { CapsuleController } from '../src/sim/physics3d/controller.ts';
import { stepXpbd, type XpbdDistanceConstraint, type XpbdParticle } from '../src/sim/physics3d/xpbd.ts';
import { contactPoolSize } from '../src/sim/physics3d/pool.ts';

const PLANE = {
  type: 'static' as const,
  shape: { kind: 'plane' as const, normal: { x: 0, y: 1, z: 0 }, offset: 0 },
  position: { x: 0, y: 0, z: 0 },
  friction: 0.8,
  restitution: 0,
};

function addBox(world: PhysicsWorld, x: number, y: number, z = 0, rest = false): BodyId {
  return world.createBody({
    type: 'dynamic',
    shape: { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } },
    position: { x, y, z },
    friction: 0.8,
    restitution: 0,
    linearDamping: 0,
    angularDamping: 0,
    lockRotation: rest,
  });
}

test('world: semi-implicit free fall matches the discrete closed form', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  const id = world.createBody({
    type: 'dynamic',
    shape: { kind: 'sphere', radius: 0.5 },
    position: { x: 0, y: 10, z: 0 },
    linearDamping: 0,
    angularDamping: 0,
  });
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  const h = (1 / 60) / DEFAULT_PHYSICS_CONFIG.substepCount;
  const n = 60 * DEFAULT_PHYSICS_CONFIG.substepCount;
  const g = -9.81;
  const expectedY = 10 + 0.5 * g * h * h * n * (n + 1);
  const expectedVy = g * h * n;
  const body = world.getBody(id)!;
  assert.ok(Math.abs(body.position.y - expectedY) < 1e-9, `${body.position.y} vs ${expectedY}`);
  assert.ok(Math.abs(body.linearVelocity.y - expectedVy) < 1e-9);
});

test('world: sphere bounces with restitution and settles on the plane', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  world.createBody(PLANE);
  const id = world.createBody({
    type: 'dynamic',
    shape: { kind: 'sphere', radius: 0.5 },
    position: { x: 0, y: 3, z: 0 },
    restitution: 0.8,
    friction: 0.5,
    linearDamping: 0,
    angularDamping: 0,
  });
  let maxAfterBounce = 0;
  let bounced = false;
  let minY = Infinity;
  for (let i = 0; i < 600; i++) {
    const before = world.getBody(id)!.position.y;
    world.step(1 / 60);
    const y = world.getBody(id)!.position.y;
    if (y > before + 1e-6) bounced = true;
    if (bounced) maxAfterBounce = Math.max(maxAfterBounce, y);
    minY = Math.min(minY, y);
  }
  assert.equal(bounced, true);
  assert.ok(maxAfterBounce > 1.5 && maxAfterBounce < 2.25, `rebound height ${maxAfterBounce}`);
  // Continuous collision (CCD) is a later phase: at ~11 m/s the discrete tick
  // may penetrate briefly, but the solver must recover and bounce.
  assert.ok(minY > 0.35, `sphere penetrated ground: ${minY}`);
  assert.ok(Math.abs(world.getBody(id)!.position.y - 0.5) < 0.01);
});

test('world: friction decelerates a sliding box and stops it', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  world.createBody({ ...PLANE, friction: 0.5 });
  const id = world.createBody({
    type: 'dynamic',
    shape: { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } },
    position: { x: 0, y: 0.5, z: 0 },
    friction: 0.5,
    restitution: 0,
    linearVelocity: { x: 4, y: 0, z: 0 },
    linearDamping: 0,
    angularDamping: 0,
    lockRotation: true,
  });
  for (let i = 0; i < 150; i++) world.step(1 / 60);
  const body = world.getBody(id)!;
  assert.ok(Math.abs(body.linearVelocity.x) < 0.02);
  assert.ok(body.position.x > 1.3 && body.position.x < 2.0, `slide distance ${body.position.x}`);
  assert.ok(Math.abs(body.position.y - 0.5) < 0.02);
});

test('world: four-box stack remains upright, sleeps as an island, and wakes on impulse', () => {
  const world = new PhysicsWorld({ enableSleep: true });
  world.createBody(PLANE);
  const ids: BodyId[] = [];
  for (let i = 0; i < 4; i++) ids.push(addBox(world, 0, 0.5 + i));
  let sleepEvents = 0;
  for (let i = 0; i < 700; i++) {
    const result = world.step(1 / 60);
    sleepEvents += result.events.filter((e) => e.type === 'sleep').length;
  }
  assert.equal(sleepEvents, 4);
  for (let i = 0; i < ids.length; i++) {
    const body = world.getBody(ids[i]!)!;
    assert.equal(body.awake, false);
    assert.ok(Math.abs(body.position.y - (0.5 + i)) < 0.02, `box ${i} y=${body.position.y}`);
    assert.ok(Math.abs(body.position.x) < 0.03 && Math.abs(body.position.z) < 0.03);
  }
  world.applyImpulse(ids[0]!, { x: 2, y: 0, z: 0 }, { x: -0.5, y: 0.5, z: 0 });
  assert.equal(world.getBody(ids[0]!)!.awake, true);
  for (let i = 0; i < 20; i++) world.step(1 / 60);
  assert.ok(world.getBody(ids[0]!)!.position.x > 0.01);
});

test('world: raycast hits plane, box and sphere in nearest order and supports filters', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  const plane = world.createBody(PLANE);
  const box = world.createBody({
    type: 'dynamic',
    shape: { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } },
    position: { x: 2, y: 1, z: 0 },
    canSleep: false,
  });
  const sphere = world.createBody({
    type: 'dynamic',
    shape: { kind: 'sphere', radius: 0.5 },
    position: { x: 5, y: 1, z: 0 },
    canSleep: false,
  });
  const down = world.rayCast({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
  assert.ok(down);
  assert.equal(down.bodyId, plane);
  assert.ok(Math.abs(down.t - 3) < 1e-9);
  assert.equal(down.normal.y, 1);

  const horizontal = world.rayCast({ x: -2, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 20);
  assert.ok(horizontal);
  assert.equal(horizontal.bodyId, box);
  assert.ok(Math.abs(horizontal.t - 3.5) < 1e-9);
  assert.ok(horizontal.normal.x < -0.99);

  const second = world.rayCast(
    { x: -2, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 },
    20,
    (body) => body.id !== box,
  );
  assert.ok(second);
  assert.equal(second.bodyId, sphere);
  assert.ok(Math.abs(second.t - 6.5) < 1e-9);
});

test('world: raycast hits capsule body and top/bottom sphere caps', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  world.createBody({
    type: 'static',
    shape: { kind: 'capsule', radius: 0.4, halfHeight: 0.6 },
    position: { x: 0, y: 1, z: 0 },
  });
  const side = world.rayCast({ x: -3, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 10);
  assert.ok(side);
  assert.ok(Math.abs(side.t - 2.6) < 1e-9);
  assert.ok(side.normal.x < -0.99);
  const top = world.rayCast({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
  assert.ok(top);
  assert.ok(Math.abs(top.t - 1) < 1e-9);
  assert.ok(top.normal.y > 0.99);
  const miss = world.rayCast({ x: 2, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
  assert.equal(miss, null);
});

test('world: identical input produces identical state hashes across runs', () => {
  const run = () => {
    const world = new PhysicsWorld({ enableSleep: true });
    world.createBody(PLANE);
    const ball = world.createBody({
      type: 'dynamic',
      shape: { kind: 'sphere', radius: 0.4 },
      position: { x: -1, y: 2.5, z: 0.2 },
      restitution: 0.6,
      friction: 0.4,
    });
    const crate = addBox(world, 0.8, 0.5, 0);
    const hashes: number[] = [];
    for (let i = 0; i < 180; i++) {
      if (i === 20) world.applyImpulse(ball, { x: 3, y: 0, z: 0 });
      if (i === 40) world.applyImpulse(crate, { x: -2, y: 0, z: 1 });
      hashes.push(world.step(1 / 60).hash);
    }
    return { hashes, state: world.stateHash() };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.hashes, b.hashes);
  assert.equal(a.state, b.state);
  assert.ok(new Set(a.hashes).size > 100);
});

test('xpbd: rigid distance converges, compliance is stable across iterations', () => {
  const make = (iterations: number, compliance: number) => {
    const particles: XpbdParticle[] = [
      { pos: { x: 0, y: 0, z: 0 }, prev: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, invMass: 0 },
      { pos: { x: 2, y: 0, z: 0 }, prev: { x: 2, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, invMass: 1 },
    ];
    const constraints: XpbdDistanceConstraint[] = [
      { a: 0, b: 1, rest: 1, compliance, lambda: 0 },
    ];
    stepXpbd(particles, constraints, 1 / 60, { gravityY: 0, iterations });
    return particles[1]!.pos.x;
  };
  assert.ok(Math.abs(make(4, 0) - 1) < 0.02, `rigid ${make(4, 0)}`);
  const soft4 = make(4, 0.05);
  const soft10 = make(10, 0.05);
  assert.ok(soft4 > 1, `soft should stretch: ${soft4}`);
  assert.ok(Math.abs(soft4 - soft10) < 0.08, `compliance drifted: ${soft4} vs ${soft10}`);
});

test('contact pool size stabilizes across repeated ticks', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  world.createBody(PLANE);
  for (let i = 0; i < 3; i++) {
    world.createBody({
      type: 'dynamic',
      shape: { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } },
      position: { x: 0, y: 0.5 + i, z: 0 },
      friction: 0.8,
      restitution: 0,
      linearDamping: 0,
      angularDamping: 0,
    });
  }
  for (let i = 0; i < 30; i++) world.step(1 / 60);
  const size = contactPoolSize();
  const manifoldSize = world.manifoldPoolSize();
  assert.ok(size > 0);
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  assert.equal(contactPoolSize(), size);
  assert.equal(world.manifoldPoolSize(), manifoldSize);
});

test('capsule controller: stands on plane, stops at wall, and slides along it', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  world.createBody(PLANE);
  world.createBody({
    type: 'static',
    shape: { kind: 'box', halfExtents: { x: 0.5, y: 1, z: 3 } },
    position: { x: 2, y: 1, z: 0 },
    friction: 0.8,
  });
  const controller = new CapsuleController(world, 0.4, 0.6);
  const start = { x: 0, y: 1, z: 0 };
  const down = controller.move({ x: 0, y: 1.4, z: 0 }, { x: 0, y: -0.7, z: 0 });
  assert.ok(Math.abs(down.position.y - 1.0) < 0.02, `floor y=${down.position.y}`);
  assert.equal(down.grounded, true);

  const wall = controller.move(start, { x: 3, y: 0, z: 0 });
  assert.ok(wall.position.x > 1.06 && wall.position.x < 1.14, `wall x=${wall.position.x}`);
  assert.ok(Math.abs(wall.position.y - 1.0) < 0.02);
  const slide = controller.move(start, { x: 3, y: 0, z: 2 }, { x: 3, y: 0, z: 2 });
  assert.ok(slide.position.x > 1.06 && slide.position.x < 1.14);
  assert.ok(slide.position.z > 1.5, `slide z=${slide.position.z}`);
  assert.ok(slide.velocity.z > 1.9, `slide velocity=${slide.velocity.z}`);
  assert.ok(Math.abs(slide.velocity.x) < 0.05);
});

test('world: capsule shape cast finds thin wall without tunnelling', () => {
  const world = new PhysicsWorld({ enableSleep: false });
  const wall = world.createBody({
    type: 'static',
    shape: { kind: 'box', halfExtents: { x: 0.1, y: 1, z: 1 } },
    position: { x: 2, y: 1, z: 0 },
  });
  const hit = world.shapeCastCapsule(
    { x: -2, y: 1, z: 0 },
    { x: 2, y: 1, z: 0 },
    0.4,
    0.6,
  );
  assert.ok(hit);
  assert.equal(hit.bodyId, wall);
  assert.ok(Math.abs(hit.t - 0.875) < 0.01, `t=${hit.t}`);
  assert.ok(hit.normal.x < -0.99);
  const sphereHit = world.shapeCastSphere({ x: -2, y: 1, z: 0 }, { x: 2, y: 1, z: 0 }, 0.4);
  assert.ok(sphereHit && Math.abs(sphereHit.t - 0.875) < 0.01);
  const boxHit = world.shapeCastBox(
    { x: 0.3, y: 0.3, z: 0.3 },
    { x: -2, y: 1, z: 0 },
    { x: 2, y: 1, z: 0 },
  );
  assert.ok(boxHit && Math.abs(boxHit.t - 0.9) < 0.01);
  assert.deepEqual(world.overlapShape({ kind: 'sphere', radius: 0.2 }, { x: 2, y: 1, z: 0 }), [wall]);
});
