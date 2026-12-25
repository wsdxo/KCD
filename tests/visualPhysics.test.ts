import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FragmentSystem,
  stepVerlet,
  type VerletLink,
  type VerletNode,
} from '../src/sim/visualPhysics.ts';

test('visual fragments: event seed is deterministic and identical bursts match', () => {
  const a = new FragmentSystem(16);
  const b = new FragmentSystem(16);
  const origin = { x: 1, y: 0.8, z: -2 };
  const burstA = a.spawnBurst(origin, 42, { count: 8 });
  const burstB = b.spawnBurst(origin, 42, { count: 8 });
  const snapshot = (list: typeof burstA) =>
    list.map((f) => [f.pos.x, f.pos.y, f.pos.z, f.vel.x, f.vel.y, f.vel.z, f.half.x, f.life]);
  assert.deepEqual(snapshot(burstA), snapshot(burstB));

  const other = new FragmentSystem(16);
  assert.notDeepEqual(snapshot(burstA), snapshot(other.spawnBurst(origin, 43, { count: 8 })));
});

test('visual fragments: gravity, floor bounce, lifetime and fixed capacity recycling', () => {
  const sys = new FragmentSystem(12);
  const created = sys.spawnBurst({ x: 0, y: 1, z: 0 }, 7, { count: 12, life: 1.2 });
  assert.equal(created.length, 12);
  assert.equal(sys.activeCount, 12);
  sys.spawnBurst({ x: 0, y: 1, z: 0 }, 8, { count: 4, life: 0.5 });
  assert.ok(sys.activeCount <= 12);
  let minY = Infinity;
  for (let i = 0; i < 40; i++) {
    sys.step(1 / 60);
    for (const f of sys.getActive()) minY = Math.min(minY, f.pos.y - f.half.y);
  }
  assert.ok(minY > -1e-6, `fragment went below floor: ${minY}`);
  for (let i = 0; i < 120; i++) sys.step(1 / 60);
  assert.equal(sys.activeCount, 0);
});

test('visual Verlet: anchored cloth/chain keeps segment lengths and ground constraint', () => {
  const nodes: VerletNode[] = [
    { pos: { x: 0, y: 2, z: 0 }, prev: { x: 0, y: 2, z: 0 }, fixed: true },
    { pos: { x: 0.4, y: 2, z: 0 }, prev: { x: 0.4, y: 2, z: 0 } },
    { pos: { x: 0.8, y: 2, z: 0 }, prev: { x: 0.8, y: 2, z: 0 } },
    { pos: { x: 1.2, y: 2, z: 0 }, prev: { x: 1.2, y: 2, z: 0 } },
  ];
  const links: VerletLink[] = [
    { a: 0, b: 1, rest: 0.4 },
    { a: 1, b: 2, rest: 0.4 },
    { a: 2, b: 3, rest: 0.4 },
  ];
  for (let i = 0; i < 90; i++) stepVerlet(nodes, links, 1 / 60);
  assert.deepEqual(nodes[0]!.pos, { x: 0, y: 2, z: 0 });
  for (const link of links) {
    const a = nodes[link.a]!;
    const b = nodes[link.b]!;
    const dx = b.pos.x - a.pos.x;
    const dy = b.pos.y - a.pos.y;
    const dz = b.pos.z - a.pos.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    assert.ok(Math.abs(len - link.rest) < 0.03, `segment ${len} vs ${link.rest}`);
  }
  assert.ok(nodes.every((n) => n.pos.y >= -1e-9));
});

test('visual ragdoll: multi-link body preserves distances around a fixed root', () => {
  const nodes: VerletNode[] = [
    { pos: { x: 0, y: 1.5, z: 0 }, prev: { x: 0, y: 1.5, z: 0 }, fixed: true },
    { pos: { x: 0.45, y: 1.2, z: 0 }, prev: { x: 0.45, y: 1.2, z: 0 }, radius: 0.1 },
    { pos: { x: -0.45, y: 1.2, z: 0 }, prev: { x: -0.45, y: 1.2, z: 0 }, radius: 0.1 },
    { pos: { x: 0, y: 0.5, z: 0 }, prev: { x: 0, y: 0.5, z: 0 }, radius: 0.1 },
  ];
  const links: VerletLink[] = [
    { a: 0, b: 1, rest: 0.45 },
    { a: 0, b: 2, rest: 0.45 },
    { a: 1, b: 3, rest: 0.75 },
    { a: 2, b: 3, rest: 0.75 },
  ];
  for (let i = 0; i < 60; i++) {
    nodes[1]!.pos.x += 0.01;
    stepVerlet(nodes, links, 1 / 60, { iterations: 4 });
  }
  for (const link of links) {
    const a = nodes[link.a]!;
    const b = nodes[link.b]!;
    const len = Math.sqrt(
      (b.pos.x - a.pos.x) ** 2 + (b.pos.y - a.pos.y) ** 2 + (b.pos.z - a.pos.z) ** 2,
    );
    assert.ok(Math.abs(len - link.rest) < 0.05, `ragdoll link ${len} vs ${link.rest}`);
  }
});
