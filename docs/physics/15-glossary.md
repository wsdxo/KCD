# 附录 A 术语、符号与公式速查

本附录用于查公式、符号、单位和默认参数。正文中第一次出现的概念都有解释；这里只做浓缩，适合调试或写代码时快速翻看。

## A.1 符号约定

| 符号 | 含义 | 单位 | 源码/说明 |
| --- | --- | --- | --- |
| `x`、`p` | 位置/质心位置 | `m` | `RigidBodyState.position` |
| `v` | 线速度 | `m/s` | `linearVelocity` |
| `a`、`g` | 加速度、重力加速度 | `m/s²` | `DEFAULT_PHYSICS_CONFIG.gravity` |
| `F` | 力 | `N` | 外部力，当前主世界无持续外力队列 |
| `J` | 冲量 | `N·s = kg·m/s` | `applyImpulse`、接触冲量 |
| `m`、`invMass` | 质量、逆质量 | `kg`、`1/kg` | `invMass = 1/m`，静态为 0 |
| `q` | 单位四元数姿态 | 无量纲 | `rotation` |
| `ω` | 角速度 | `rad/s` | `angularVelocity` |
| `I`、`I⁻¹` | 转动惯量、逆惯量 | `kg·m²`、`1/(kg·m²)` | 本地主轴对角线 |
| `r` | 质心到接触点/施力点的向量 | `m` | `rA = P - xA` |
| `n` | 单位法线，约定 A→B | 无量纲 | `ContactManifold.normal` |
| `t1`、`t2` | 接触切向正交基 | 无量纲 | `computeBasis` |
| `vn` | 接触点法向相对速度 | `m/s` | `dot(v_rel, n)` |
| `K` | 逆有效质量 | `1/kg` | `normalMass = 1/K` |
| `λ`、`Δλ` | 累积冲量、本轮增量 | `N·s` | 标量求解器中的 `normalImpulse` 等 |
| `e` | 恢复系数 | 0..1 | `restitution` |
| `μ` | 摩擦系数 | 无量纲 | 组合 `sqrt(μA×μB)` |
| `separation` | 沿法线的有符号间距 | `m` | 正间隙、0 接触、负穿透 |
| `h`、`dt` | 子步长、tick 时长 | `s` | 默认 `dt=1/60`，`h=1/240` |
| `α` | XPBD 柔度 | `m/N` | `compliance` |
| `C` | XPBD 约束函数 | 取决于约束 | 距离约束 `len(b-a)-rest` |
| `λ_xpbd` | XPBD 拉格朗日乘子 | 与约束相关 | `XpbdDistanceConstraint.lambda` |

## A.2 单位制与坐标约定

- MKS：米、千克、秒；力 `N`，冲量 `N·s`，角速度 `rad/s`。
- 右手系：`(1,0,0) × (0,1,0) = (0,0,1)`。
- `Y` 轴向上，地面 `y = 0`，`X/Z` 是水平面。
- `yaw = 0` 面向 `+Z`，`forward = (sin(yaw), 0, cos(yaw))`。
- 接触法线 `normal` 从 A 指向 B。
- 接触点 `separation` 是沿法线到表面的有符号距离；负值是穿透。

## A.3 默认物理配置

来自 `src/sim/physics3d/types.ts::DEFAULT_PHYSICS_CONFIG`：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `gravity` | `(0, -9.81, 0)` | 重力加速度 |
| `substepCount` | 4 | 每 tick 子步数 |
| `solverIterations` | 4 | 带偏置和 relax 各迭代次数 |
| `warmStarting` | `true` | 复用上一 tick 冲量 |
| `contactFrequencyHz` | 30 | 预留字段，当前求解器未使用 |
| `contactDampingRatio` | 10 | 预留字段，当前求解器未使用 |
| `restitutionThreshold` | 0.8 m/s | 低于此法向速度不反弹 |
| `penetrationSlop` | 0.005 m | 允许的微小穿透 |
| `speculativeMargin` | 0 | 推测接触边距，默认关闭 |
| `baumgarteBeta` | 0.2 | 穿透修正软偏置比例 |
| `maxBodies` | 128 | 刚体容量 |
| `maxManifolds` | 256 | 流形容量配置 |
| `maxContacts` | 1024 | 接触容量配置 |
| `enableSleep` | `true` | 是否启用睡眠 |
| `sleepLinearThreshold` | 0.05 m/s | 睡眠线速度阈值 |
| `sleepAngularThreshold` | 0.05 rad/s | 睡眠角速度阈值 |
| `sleepTicks` | 30 | 连续慢多少 tick 后睡眠 |
| `maxLinearSpeed` | 40 m/s | 线速度上限 |
| `maxAngularSpeed` | 20 rad/s | 角速度上限 |

## A.4 数学公式速查

### A.4.1 向量与几何

```text
dot(a,b) = ax bx + ay by + az bz
cross(a,b) = (ay bz - az by, az bx - ax bz, ax by - ay bx)
|a| = sqrt(ax² + ay² + az²)
normalize(a) = a / |a|
```

### A.4.2 四元数

```text
单位四元数：x² + y² + z² + w² = 1
轴角：q = (axis × sin(θ/2), cos(θ/2))
绕 +Y 的 yaw：q = (0, sin(yaw/2), 0, cos(yaw/2))
旋转向量：v' = q × (v,0) × q⁻¹
共轭（单位四元数的逆）：q⁻¹ = (-x, -y, -z, w)
积分：q_new = normalize(q + 0.5 × h × quat(ω,0) × q)
```

### A.4.3 积分与运动

```text
半隐式欧拉：
v_new = (v + h×g) / (1 + h×linearDamping)
ω_new = ω / (1 + h×angularDamping)
x_new = x + h×v_new
q_new = normalize(q + 0.5×h×quat(ω_new,0)×q)

自由落体离散解（初速 0）：
v_N = N×h×g
x_N = x_0 + g×h²×N(N+1)/2

冲量：J = F×Δt，Δv = J/m
力矩：τ = r×F
角冲量：ΔL = r×J，Δω = I⁻¹×ΔL
```

### A.4.4 质量与惯量

```text
球（半径 r）：
  V = 4/3 πr³，I = 2/5 m r²

盒（半长 hx,hy,hz）：
  V = 8 hx hy hz
  Ix = m/3 (hy² + hz²)
  Iy = m/3 (hx² + hz²)
  Iz = m/3 (hx² + hy²)

胶囊（半径 r，圆柱半高 h，H = 2h+2r）：
  V = πr²(2h) + 4/3 πr³
  Iy = 1/2 m r²
  Ix = Iz = m(3r² + H²)/12
```

### A.4.5 接触求解

```text
v_rel = (vB + ωB×rB) - (vA + ωA×rA)
vn = dot(v_rel, n)

K = 1/mA + 1/mB
  + dot(rA×n, IA⁻¹(rA×n))
  + dot(rB×n, IB⁻¹(rB×n))

J = (target - vn) / K

法向恢复：target = -e × vn_initial（低于阈值时 e = 0）
推测接触：target = -separation / dt
软偏置：penetration = max(0, -separation - penetrationSlop)
        softBias = baumgarteBeta × penetration / h
        target = max(restitutionBias, softBias)

单边累积夹紧：
new = max(0, old + Δ)
实际施加 = new - old
```

### A.4.6 摩擦

```text
切向基：t1 = normalize(helper × n)，t2 = n × t1
切向速度：vt1 = dot(v_rel, t1)，vt2 = dot(v_rel, t2)
候选增量：d1 = -vt1 × tangentMass1，d2 = -vt2 × tangentMass2
半径：maxFriction = μ × normalImpulse，μ = sqrt(μA × μB)
圆盘投影：||(λt1, λt2)|| <= maxFriction
```

### A.4.7 AABB 与 SAT

```text
AABB 相交：三轴都满足 a.min <= b.max 且 a.max >= b.min
周长：2 × (dx + dy + dz)

SAT 投影半径：
rA = Σ hA_i × |dot(A_axis_i, L)|
rB = Σ hB_i × |dot(B_axis_i, L)|
overlap = rA + rB - |dot(pB - pA, L)|
```

盒-盒 15 轴：A 的 3 个面轴 + B 的 3 个面轴 + 9 个边叉积轴。边轴比面轴小超过 `0.002 m` 才替换面轴。

### A.4.8 查询

```text
射线：P(t) = O + tD，t >= 0
平面：t = (offset - dot(n,O)) / dot(n,D)，要求 dot(n,D) < 0
球：|D|²t² + 2(oc·D)t + (|oc|²-r²) = 0，取较小正根
盒：转到局部空间，对三轴做 slab 求交
胶囊：无限圆柱 + 上下两个球帽，取最小有效根
```

### A.4.9 XPBD 距离约束

```text
C = |b - a| - rest
n = (b - a) / |b - a|
α̃ = compliance / dt²
Δλ = (-C - α̃ × λ) / (wA + wB + α̃)
λ += Δλ
a.pos -= n × Δλ × wA
b.pos += n × Δλ × wB
```

### A.4.10 玩法层公式

```text
carryCapacity = 4 + strength × 0.8
encumbrance = max(0, weaponWeight + armorWeight - carryCapacity)
mobility = clamp(1 - encumbrance × 0.035, 0.62, 1.0) × gearMoveSpeedMul
effectiveMass = 70 + armorWeight × 2.2 + strength × 0.8
attackWeightFactor = 1 + weaponWeight × 0.08 + strength × 0.02

地面击退初速度 = pushback × 450 × attackWeightFactor / effectiveMass
每 tick 衰减：×0.82

道具伤害 = max(1, round(impulse × damagePerImpulse))
链式传递 = sourceImpulse × chainTransfer × falloff
falloff = max(0.25, 1 - dist / (2.0 + other.radius))
```

## A.5 术语表

**AABB**：轴对齐包围盒，用 `min`/`max` 两个角点表示，用来快速筛选候选。

**Broadphase（宽相）**：用简单包围体剔除明显不会碰撞的物体对。

**Narrowphase（窄相）**：对候选物体做精确几何计算，生成接触流形。

**Contact Manifold（接触流形）**：同一对物体的一组接触点、法线和有符号间距。

**Feature ID**：接触点跨 tick 的稳定编号，用于 warm starting 匹配。

**Warm Starting**：把上一 tick 的接触冲量作为下一 tick 初始冲量，加速静置接触收敛。

**PGS / Sequential Impulses（顺序冲量）**：逐个求解约束并迭代修正的求解器。

**Restitution（恢复系数）**：碰撞后法向速度与碰撞前法向速度的比值，决定反弹程度。

**Coulomb Friction（库仑摩擦）**：切向冲量大小不超过法向冲量乘以摩擦系数。

**Penetration Slop**：允许保留的微小穿透，减少静置接触的数值抖动。

**Baumgarte Bias / Soft Bias**：把穿透误差转换成目标分离速度的软修正项。

**Relax Pass**：位置积分后的无位置偏置求解，用于消除位置修正产生的多余速度。

**Island（岛）**：通过动态-动态接触连通的一组刚体，睡眠以岛为单位。

**Sleep（睡眠）**：长时间低于速度阈值的岛停止参与宽相、窄相和积分，直到被唤醒。

**CCD（连续碰撞检测）**：检查物体在两个时刻之间整个运动路径，避免高速隧穿。

**TOI（Time of Impact）**：两个运动形状第一次接触的时间。

**Shape Cast**：把一个形状从起点扫到终点，找最早接触。

**GJK**：通过支撑函数在 Minkowski 差上迭代单纯形，判断凸体是否相交。

**EPA**：从 GJK 四面体扩展多面体，求凸体穿透深度和法线。

**XPBD**：带柔度和拉格朗日乘子的位置驱动约束求解方法。

**Verlet**：用当前位置与上一位置推算下一位置的位置积分方法。

**D1 / D2 / D3**：确定性等级：同实现重复一致、回放哈希一致、跨平台逐位一致。

## A.6 常见问题

**Q：为什么 `normal` 要从 A 指向 B？**

A：这样求解器可以统一地给 A 施加 `-Jn×n`、给 B 施加 `+Jn×n`。如果法线方向不统一，冲量会把物体吸进对方。

**Q：为什么 `separation` 负值表示穿透？**

A：它表示沿法线从 A 表面到 B 表面的有符号距离。两者分开时距离为正；相交后，B 的表面越过了 A 的表面，距离变成负，负值大小就是穿透深度。

**Q：为什么静态物体用 `invMass = 0`？**

A：求解器只需要做乘法，不需要分支。`invMass = 0` 表示无限质量，冲量乘 0 后速度不变。

**Q：为什么 `warmStarting` 只在第一个子步做？**

A：上一 tick 的冲量只代表“一帧的总支撑力”。每个子步都加会放大 4 倍；只在第一个子步加，再由后续迭代修正，才符合物理量级。

**Q：为什么接触只收集一次？**

A：降低窄相成本并保持 `featureId` 稳定。代价是高速物体可能在一个 tick 内穿过障碍，所以需要子步、扫掠或 CCD 补充。

**Q：为什么 `contactFrequencyHz` 和 `contactDampingRatio` 在配置里但不生效？**

A：它们是完整 Soft Step 的参数，当前实现使用的是 `baumgarteBeta + penetrationSlop + relax`。文档和代码必须如实说明，避免读者误以为这两个参数已经参与求解。

**Q：为什么 GJK/EPA 不用于所有碰撞？**

A：解析形状更快、更精确；GJK/EPA 当前只输出单点接触，不如 box-box 四点流形适合堆叠。它是凸包后备。

**Q：为什么视觉碎片不算权威物理？**

A：视觉碎片只消费事件，不反写战斗状态，所以不会影响联机、回放和胜负；它可以便宜、夸张、只和地面碰撞。
