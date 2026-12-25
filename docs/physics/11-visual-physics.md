# 11 · 视觉物理：碎片、尘土、Verlet 链与简化布娃娃

## 边界

视觉物理只消费 `SimEvent`，不参与权威战斗：不改变 `CombatSim` 位置/HP/随机结果。所有随机性由事件携带的 `visualSeed` 或 `propId+tick` 派生，重复播放同一事件得到相同碎片轨迹。

## 碎片系统（`src/sim/visualPhysics.ts`）

`FragmentSystem`：

- 固定容量（默认 192）；新碎片优先复用死亡槽位，容量满时覆盖最旧碎片。
- `spawnBurst(origin, seed, opts)` 用 `mulberry32(seed)` 生成位置扰动、径向速度、向上初速、尺寸、三轴自转与寿命，默认 12 片。
- 每步半隐式重力积分，落到 `y = half.y` 时反弹并衰减：`vy = -vy*0.35`，水平速度 `*0.72`，自转 `*0.55`；`age >= life` 后回收。
- `CombatFX.propBurst(pos, kind, seed)` 用共享 `BoxGeometry`/材质渲染碎片，同时在 `update` 中回收已死亡网格；另生成尘土环与土黄色微尘粒子。

## 尘土与碎片触发

`CombatSim` 的 `prop.destroyed` 事件新增 `kind`、`visualSeed`（由 `DestructibleSpec` 提供，不参与权威计算）。`combatFeedback` 收到事件后调用 `fx.propBurst(...)`，形成：

1. 木箱/木桶碎片（`FragmentSystem` 确定性弹道）；
2. 地面扩散尘土环（`CombatFX.spawnRing`）；
3. 土黄色微尘（`CombatFX.spawnSparks`）。

## Verlet 链与简化布娃娃

`stepVerlet(nodes, links, dt, opts)` 是纯位置型积分器：

```text
predict: x_new = x + damping*(x - x_prev) + g*dt²
for each link (a,b,rest):
  diff = (|b-a| - rest) / |b-a|
  fixed 节点权重 0，其余按 1/w 分配修正
ground: y >= groundY + radius
```

用于披风/旗绳/锁链（锚定节点 `fixed=true`）与简化布娃娃（多连杆 + 根节点固定或跟随角色）。当前客户端布娃娃仍使用程序化倒地动画，`stepVerlet` 已作为后续替换/调试接口并通过长度保持测试。

## 代码与测试

- 实现：`src/sim/visualPhysics.ts`、`src/client/effects.ts`、`src/client/combatFeedback.ts`。
- 测试：`tests/visualPhysics.test.ts` 4 项（碎片确定性、重力/落地/寿命/容量、Verlet 链、简化布娃娃）。
- 参考：`docs/PhysicsEngineSpec.md` 第 7 节；`PhysicsReferences.md` XPBD/Position Based Dynamics 条目。
