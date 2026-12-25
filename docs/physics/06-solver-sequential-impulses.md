# 06 · 序列冲量、有效质量与软偏置

## 接触速度约束

设 A、B 质心到接触点为 `rA`、`rB`，法线 `n` 从 A 指向 B。接触点相对速度：

```text
v_rel = (vB + ωB × rB) - (vA + ωA × rA)
vn    = dot(v_rel, n)
```

`vn < 0` 表示接近；约束目标为 `vn >= 0`（非穿透）。沿 `n` 施加冲量 `λn` 时，B 受 `+λn n`，A 受 `-λn n`，速度变化为：

```text
Δv_rel = K * λn * n
K = 1/mA + 1/mB
    + dot(rA × n, I_A^-1 (rA × n))
    + dot(rB × n, I_B^-1 (rB × n))
```

`K` 的角项来自 `Δω = I^-1(r × P)` 与接触点速度 `Δω × r` 的点积，使用三向量混合积恒等式化简成 `dot(t, I^-1 t)`，`t = r × n`。

若希望接触后相对法向速度为 `target`（0 或恢复速度），则：

```text
λn = (target - vn) / K
```

单边约束只允许推力：累加冲量夹紧为 `λn_total = max(0, λn_total + Δλn)`，实际施加差值 `Δλn = λn_total_new - λn_total_old`。对 `e` 恢复系数，`target = -e * vn_initial` 仅在 `vn_initial < -restitutionThreshold` 时启用，否则为 0，避免静置微小弹跳。

**守恒说明**：A、B 受到等大反向的线冲量，线动量守恒；`r × P` 的角冲量也等大反向，角动量守恒。`e=1` 时能量不变，`0<=e<1` 时能量耗散。

## 当前求解器结构（Soft Step 初始实现）

`world.step` 每个 tick 先生成一次流形，然后执行 `substepCount`（默认 4）个子步：

```text
for sub in 0..3:
  integrateVelocities(h)
  if sub == 0: applyWarmStart()
  repeat solverIterations: solveManifold(withBias = true)
  integratePositions(h)
  repeat solverIterations: solveManifold(withBias = false)
```

`withBias=true` 时，法向目标速度：

```text
penetration = max(0, -separation - penetrationSlop)
softBias    = baumgarteBeta * penetration / h
target      = max(restitutionBias, softBias)
```

`withBias=false`（relax）时 `target = restitutionBias`，用于消除穿透修正产生的多余分离速度，同时保留弹性反弹。

与架构基线相比，当前实现是“可工作初版”：`solverIterations` 默认 4，`substepCount=4`，`baumgarteBeta=0.2`，`penetrationSlop=0.005`，`restitutionThreshold=0.8`。P7 会按基准对比 Box2D v3 的软约束频率/阻尼参数化，并用更接近 Soft Step 的块求解/relax 方案替代偏置参数。

## Warm Starting

接触点按 `featureId` 拷贝上一 tick 的 `normalImpulse/tangentImpulse1/tangentImpulse2`；下一 tick 第一个子步开始前一次性施加。这样静置堆叠无需每 tick 从零建立支撑力，能显著降低残差。当前对 box-box 使用参考面局部象限生成稳定 featureId；其他形状使用固定 featureId。

## PGS 与收敛

顺序冲量等价于带投影的 Gauss-Seidel（PGS）：每次处理一个约束，把当前速度拉回可行域，其他约束被扰动后在后续迭代修正。它不保证有限迭代下的精确 LCP 解，但对游戏场景以固定迭代数换取可预测成本。当前 `solverIterations=4` 是通过四箱堆叠测试选出的；增加迭代可减小残差/漂移，但增加 CPU 成本（P7 基准会记录）。

## 代码映射与测试

- 实现：`src/sim/physics3d/solver.ts`、`world.ts::step`。
- 测试：`tests/physicsWorld.test.ts`（自由落体、弹性球、四箱堆叠、确定性）、`tests/physicsGeometry.test.ts`（流形）。
- 常见坑：法向冲量增量直接夹紧而不是夹紧累积量；忽略角项导致旋转体“粘住”；relax 把恢复系数产生的反弹速度也消掉；两个方向摩擦分别夹紧而不是摩擦锥；接触点顺序不稳定导致 warm start 注入错误力矩。

## P4 战斗冲量补充

战斗层的普通命中、格挡与破防不直接改坐标：`pushback` 先转为冲量 `pushback × 450 × attackWeightFactor`，再除以防守者 `effectiveMass` 得到水平初速度，写入 `slideVelocities`。每 tick 以 0.82 衰减并通过 `moveWithObstacles` 位移（可被道具阻挡），因此轻甲退得更远、重甲更稳；`finisher` 击飞仍走独立的垂直弹道与空中状态，不叠加地面滑动。
- 参考：[Catto GDC 2005](https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf)、[GDC 2009](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf)、[Allen Chou](https://allenchou.net/2013/12/game-physics-constraints-sequential-impulse)。
