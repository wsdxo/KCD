# 07 · 摩擦、堆叠稳定性与岛睡眠

## 库仑摩擦

对每个接触点先构造法线的正交切基 `(t1, t2)`：根据法线最大分量选参考轴，`t1 = normalize(helper × n)`，`t2 = n × t1`。切向相对速度 `vt1=dot(v_rel,t1)`、`vt2=dot(v_rel,t2)`。

切向有效逆质量 `K1/K2` 与法向同构。增量：

```text
d1 = -vt1 / K1
d2 = -vt2 / K2
candidate = (old1 + d1, old2 + d2)
clamp 到半径 μ * λn_total 的圆盘
实际施加 = (new1-old1) t1 + (new2-old2) t2
```

证明/性质：

- 圆盘投影 `clampDisk` 是欧氏范数下到库仑摩擦锥的最近点，满足 `||λt|| <= μλn`。
- 切向冲量垂直于 `n`，不改变法向速度，因而不破坏非穿透约束。
- 组合摩擦系数使用 `μ = sqrt(μA * μB)`；恢复系数当前用 `max(eA, eB)`，保证弹性球撞静态平面仍会弹起。
- 摩擦与法向一样使用累积冲量夹紧；若每步只夹紧增量会收敛到错误值。

当前实现将静/动摩擦合并为单一 `μ`，通过 `friction` 参数表示；滑行测试中箱体在 `μ=0.5` 下从 `vx=4` 减速并停在约 `1.62m`。

## 四箱堆叠为什么难

堆叠的每一个接触都被上方物体压住，而修正某个角点会改变其他角点法向速度和扭矩。三点关键实现：

1. **四点流形**：box-box 裁剪生成最多 4 个接触点；单点会让箱体像立在小球上一样倾倒。
2. **稳定 featureId**：裁剪后的点按参考面象限编号，跨 tick 的 warm-start 冲量不会跑到另一个角；否则会持续注入同向扭矩。
3. **固定顺序/迭代**：接触对与接触点排序固定；默认 4 子步 × 4 次软求解 + 4 次 relax。四箱在 700 tick 内保持直立并整体入睡（测试断言 y 误差 < 0.02m、水平漂移 < 0.03m）。

## 岛睡眠

单体检判会导致堆叠顶部先睡、底部仍醒，随后接触缺失而“炸开”。当前 `updateSleep` 以本 tick 的接触流形为边，对所有 awake 动态体做连通分量（岛）：

1. 只把动态-动态接触作为岛内连接；静态平面不加入岛。
2. 对每个岛，所有体都必须 `canSleep` 且 `|v|² <= sleepLinearThreshold²`、`|ω|² <= sleepAngularThreshold²`。
3. 全都慢则该岛每个体 `sleepTicks++`；任一快则整个岛清零。
4. 所有体 `sleepTicks >= sleepTicks` 时一起休眠、速度清零、发 `sleep` 事件。
5. 休眠体跳过宽相/窄相/求解；被外部冲量 `applyImpulse` 直接唤醒；邻近快速运动体（速度 > 0.1 m/s）接触时会唤醒休眠体。

默认参数：`sleepLinearThreshold=0.05 m/s`、`sleepAngularThreshold=0.05 rad/s`、`sleepTicks=30`（0.5 秒）。这正是 Box2D 一类引擎常用的“速度阈值 + 0.5s”策略。

## 代码映射与测试

- 实现：`src/sim/physics3d/solver.ts::solveManifold`、`world.ts::updateSleep`、`physics3d/types.ts` 配置。
- 测试：`tests/physicsWorld.test.ts` 的摩擦滑行、四箱堆叠与唤醒。
- 常见坑：把 `maxFriction` 用上一 tick 的法向冲量而不是当前值；切向冲量不夹紧到圆锥；每个体独立睡眠导致堆叠炸开；睡眠体被碰撞后不唤醒；把 `canSleep=false` 的体放进可睡眠岛。
- 参考：[Catto GDC 2009](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf)、[Solver2D](https://box2d.org/posts/2024/02/solver2d/)、[Box2D v3 源码](https://github.com/erincatto/box2d)。
