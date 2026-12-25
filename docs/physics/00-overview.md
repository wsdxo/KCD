# 物理引擎实现文档 · 总览

> 配套架构：[PhysicsEngineSpec.md](../PhysicsEngineSpec.md) / [PhysicsReferences.md](../PhysicsReferences.md)
> 当前状态（2026-12-25）：P0–P2 刚体核心、P3 装备属性/存档 v3/胶囊控制器、P5 可破坏物与投射物均已接入 `CombatSim`、训练场与在线快照；crossbow 走真实弹道扫掠并复用命中结算，弹体已由客户端网格渲染，详见 [10-destruction-projectiles.md](./10-destruction-projectiles.md)。

## 已实现模块

| 阶段 | 文件 | 内容 |
| --- | --- | --- |
| P0 | `src/core/vec3.ts`、`quat.ts`、`detMath.ts` | 向量/AABB/四元数、确定性 sqrt/哈希 |
| P1 | `src/sim/physics3d/broadphase.ts`、`shape.ts`、`narrowphase.ts`、`queries.ts` | 动态 AABB 树、形状 AABB/质量、解析窄相、OBB 流形、射线查询 |
| P2 | `src/sim/physics3d/solver.ts`、`world.ts`、`types.ts` | 刚体世界、子步进接触、摩擦/恢复、warm start、岛睡眠、事件与状态哈希 |

游戏接入仍使用上一阶段已落地的 PvP `finisher` 击飞模块 `src/sim/combatPhysics.ts`；P3 才会把角色控制器与重量/力量接入本内核，因此目前战斗手感不受新内核影响。

## 如何验证

```powershell
node --test tests/physicsMath.test.ts tests/physicsGeometry.test.ts tests/physicsWorld.test.ts
npm run check
```

当前物理专项测试 41 项（P0–P2 核心 22 项 + P3 属性/负重 5 项 + P5 可破坏物 4 项 + 投射物 6 项 + 视觉物理 4 项）：

- 数学 3 项：向量/AABB、四元数/积分、确定性哈希。
- 几何 5 项：AABB 树对比暴力查询、形状质量/AABB、解析窄相、box-box 流形、capsule-box。
- 世界 11 项：自由落体闭式、球体反弹、摩擦滑行、四箱堆叠与睡眠唤醒、射线（含 capsule）、双运行哈希一致、XPBD、接触池稳定、胶囊控制器、capsule/box/sphere shape cast 与 overlap。
- GJK/EPA 3 项：支撑映射对照盒体、凸包-球/盒穿透深度与 A/B 法线对称、凸包-平面顶点接触。
- 属性 5 项：公式/下限、装备重量表、移动速度差异、PvP 击飞有效质量缩放、地面击退冲量/有效质量衰减。
- 可破坏物 4 项：脉冲伤害/固定掉落/链式目标、CombatSim 命中与事件、训练场注入、障碍阻挡与销毁后通行。
- 投射物 6 项：最近目标命中、高速不穿透、墙/同 t 排序、容量回收与双运行一致、延迟格挡、走位躲避与击毁道具。
- 视觉物理 4 项：碎片种子确定性、重力/落地/寿命/容量、Verlet 链长度与地面、简化布娃娃多连杆约束。

## 学习与阅读顺序

1. [01-math.md](./01-math.md)：向量、四元数、AABB 与坐标约定。
2. [02-rigid-body-dynamics.md](./02-rigid-body-dynamics.md)：质量/惯量、半隐式欧拉、冲量与有效质量。
3. [03-integration-determinism.md](./03-integration-determinism.md)：固定 tick、子步、顺序与确定性。
4. [04-broadphase.md](./04-broadphase.md)：增量动态 AABB 树。
5. [05-narrowphase.md](./05-narrowphase.md)：解析接触、SAT 与裁剪流形。
6. [06-solver-sequential-impulses.md](./06-solver-sequential-impulses.md)：序列冲量、累积夹紧、软偏置与恢复。
7. [07-friction-stacking-sleep.md](./07-friction-stacking-sleep.md)：摩擦锥、堆叠稳定性与岛睡眠。
8. [09-character-controller.md](./09-character-controller.md)：装备重量/力量、机动性、有效质量与存档 v3（P3 已实现部分）。
9. [10-destruction-projectiles.md](./10-destruction-projectiles.md)：可破坏物伤害、链式、固定掉落与训练场接入（P5 首块）。
10. [11-visual-physics.md](./11-visual-physics.md)：事件种子碎片、尘土、Verlet 链与简化布娃娃（P6）。
11. [12-performance.md](./12-performance.md)：P7 基准方法、已做缓冲复用与剩余零分配项。

## 当前已知边界

- 连续碰撞（CCD）尚未实现：高速球体可能在一个 tick 内短暂穿透地面后再被推回；P2 测试注明了该现象，弩箭/高速击飞将在 P5 接入扫掠 TOI。
- 通用凸体 GJK/EPA、capsule-box、球/胶囊射线查询尚未实现，列入 P8 或 P3 需要时补齐。
- `world.ts` 的接触收集与事件缓冲仍有少量每 tick 分配；零分配优化按计划在 P7 完成。
- 在线/权威战斗尚未切到 `PhysicsWorld`；P3–P4 通过 `combatPhysics.ts` 适配器逐步替换。
