import { performance } from 'node:perf_hooks';
import { PhysicsWorld } from '../src/sim/physics3d/world.ts';

const world = new PhysicsWorld({ enableSleep: false });
world.createBody({
  type: 'static',
  shape: { kind: 'plane', normal: { x: 0, y: 1, z: 0 }, offset: 0 },
  position: { x: 0, y: 0, z: 0 },
  friction: 0.8,
});
for (let i = 0; i < 4; i++) {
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
for (let i = 0; i < 8; i++) {
  world.createBody({
    type: 'dynamic',
    shape: { kind: 'sphere', radius: 0.25 },
    position: { x: -2 + i * 0.55, y: 2.5 + (i % 3) * 0.7, z: 1.5 },
    restitution: 0.5,
    friction: 0.4,
  });
}
for (let i = 0; i < 300; i++) world.step(1 / 60);
const samples = [];
let checksum = 0;
const heapBefore = process.memoryUsage().heapUsed;
const total = 3000;
for (let i = 0; i < total; i++) {
  const t0 = performance.now();
  const result = world.step(1 / 60);
  samples.push(performance.now() - t0);
  checksum ^= result.hash;
}
const heapAfter = process.memoryUsage().heapUsed;
samples.sort((a, b) => a - b);
const pick = (p) => samples[Math.min(samples.length - 1, Math.floor(samples.length * p))];
const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
console.log(
  JSON.stringify(
    {
      bodies: world.getBodies().length,
      ticks: total,
      meanMs: Number(mean.toFixed(4)),
      p50Ms: Number(pick(0.5).toFixed(4)),
      p95Ms: Number(pick(0.95).toFixed(4)),
      p99Ms: Number(pick(0.99).toFixed(4)),
      heapDeltaKB: Math.round((heapAfter - heapBefore) / 1024),
      checksum: checksum >>> 0,
      stats: world.stats,
    },
    null,
    2,
  ),
);
