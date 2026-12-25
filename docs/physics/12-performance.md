# 12 · 性能与零分配（P7 进行中）

## 基准方法

`npm run bench:physics` 运行 `scripts/bench-physics.mjs`：1 个静态平面 + 4 个叠放盒 + 8 个球（共 13 体，关闭睡眠以保持热路径活跃），预热 300 tick 后测量 3000 tick，输出均值/p50/p95/p99、粗略堆变化与状态哈希校验值。

当前参考结果（本机 Node 24）：

```text
bodies=13, ticks=3000, mean≈0.13ms, p50≈0.11ms, p95≈0.24ms, p99≈0.38ms
awake=12, broadphasePairs=12, manifolds=12, contacts=24, substeps=4
```

`heapDeltaKB` 受 V8 GC 时机影响较大，只能作为粗指标，不能当作精确分配计数；后续接入分配计数器/`--trace-gc` 才能断言零分配。

## 已做的优化

1. `stateHash` 复用 `hashScratch` 数组，避免每 tick 创建状态数组。
2. tick 起始位置改用按 body id 索引的 `tickStartX/Y/Z` 数组，`refreshBroadphase` 复用 `tickDisp` 对象，不再每体创建位移对象。
3. 宽相候选对改用可复用 `pairSeen: Set<number>` + `pairKeys: number[]`，去掉每 tick 的 `Map<number, CandidatePair>` 与 `CandidatePair` 对象；候选对按 key 排序后解码出 `aId/bId`。
4. 物理世界、道具障碍与发射弹体均为固定容量/对象池，避免运行时扩容。
5. 求解热路径标量化的第一版：新增 `src/sim/physics3d/solverScalar.ts`，每 tick `prepareManifold` 预计算 `rA/rB`、法向/两切向有效质量与 soft bias，求解与 warm start 循环改为纯标量四元数旋转与冲量施加；`solveManifold` 不再创建切线基、相对速度向量或冲量向量，基准 mean 从约 0.21ms 降到约 0.13ms、p95 从约 0.31ms 降到约 0.24ms（同机 Node 24）。
6. 接触点对象池：新增 `src/sim/physics3d/pool.ts`，`beginContactPoolTick()` 每轮复用 `ContactPoint` 对象，`world.collectManifolds` 直接使用窄相返回的接触数组而不再逐点 `{...point}` 复制，并复用 `this.manifolds` 流形数组（`out.length=0`）；`CapsuleController` 每次候选扫描前同步重置池。基准保持 mean≈0.13ms、p95≈0.23ms，状态哈希不变。
7. 接触池稳定性测试：连续运行 3 箱 + 平面，断言预热后继续 60 tick 的 `contactPoolSize()` 不再增长。
8. `ContactManifold` 对象池：`PhysicsWorld` 复用流形对象与 `manifolds` 数组，`manifoldPoolSize()` 在预热后保持稳定；测试同时断言接触点池与流形池容量不增长。

## 尚未完成

- `narrowphase.ts` 仍每接触返回小数组/结果对象（`ContactPoint` 已池化、`ContactManifold` 已池化），`collectManifolds` 的 `relativeVelocity` 与 `query` 回调闭包仍每 tick 存在。下一步是把结果对象/单点数组也池化，并引入分配计数器断言。
- `bench:physics` 目前未纳入 `npm run check`（耗时基准独立运行），P7 后续增加“无分配”断言测试。

## 参考

[PhysicsEngineSpec.md](../PhysicsEngineSpec.md) 第 9 节、[Jolt GDC 2022](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon)、[Box2D v3](https://github.com/erincatto/box2d)。
