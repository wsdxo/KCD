# 03 · 固定步进、子步与确定性

## 时间模型

- 权威世界 tick 由调用方固定驱动（`world.step(1/60)`），内部按 `config.substepCount` 分成子步 `h = dt / substeps`，默认 4 子步（240Hz）。
- 每个 tick 的流程：

```text
1. 记录 tick 起始位置（用于宽相位移）
2. 窄相/宽相收集接触流形，复制 warm-start 冲量
3. 生成 contact.begin/contact.end 事件（按 pair key 排序）
4. 每个子步：
   a. 重力/阻尼/速度限幅
   b. 第一个子步应用 warm start
   c. 软接触迭代（默认 4 次）
   d. 积分位置/姿态
   e. relax 迭代（默认 4 次，无穿透偏置）
5. 更新 AABB 树、睡眠、接触缓存与状态哈希
```

`solverIterations=4` 是当前实现为四箱堆叠稳定性选定的初始值；它对小场景 CPU 开销可接受，P7 会按基准与软约束/块求解器重新校准。

## 确定性约定

1. 所有容器顺序固定：刚体按 id 升序；宽相候选对按 `combinePairKey(a,b)` 升序；接触点按 featureId 排序。
2. 随机数为零；任何视觉/调试随机都必须来自事件 seed，不进入权威世界。
3. 物理热路径不使用 `Math.random`、`Date.now`、`performance.now`、`Math.hypot`。四元数构造中的 `Math.sin/cos` 只发生在创建/外部角度输入，不在积分循环。
4. 状态哈希对每个存活体的位置、姿态、速度、awake 状态量化后做 FNV-1a，用于同实现回放测试与调试。

当前保证等级是架构文档中的 D1/D2（同一构建/同一输入逐位一致、回放哈希一致），不承诺跨 JS 引擎/CPU 逐位一致；在线服务器是唯一权威。

## 代码映射与测试

- 实现：`src/sim/physics3d/world.ts::step/stateHash`、`src/core/detMath.ts`。
- 测试：`tests/physicsWorld.test.ts` 的两次同输入模拟哈希完全一致；`tests/combatPhysics.test.ts` 验证击飞弹道。
- 常见坑：遍历 `Map/Set` 后直接用于求解而没有排序；用 `Date.now()` 驱动 tick；把调试可视化随机混入模拟；不同机器浮点库差异被误当作逻辑 bug。
- 参考：[Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)、[Jolt Architecture](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0)。
