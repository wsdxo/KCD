# 02 · 刚体状态、质量惯量与半隐式欧拉

## 状态

`RigidBodyState`（`src/sim/physics3d/types.ts`）保存：

```text
position x, rotation q, linearVelocity v, angularVelocity ω
invMass, invInertiaLocal (本地主轴对角逆惯量)
type: static | kinematic | dynamic
```

静态体 `invMass=0/invInertia=0`；运动学体同样不响应冲量，但按给定速度积分位置；动态体由求解器驱动。位置即质心，暂不引入质心偏移。

## 质量与惯量

`src/sim/physics3d/shape.ts` 在创建动态体时一次性计算质量属性。设密度 `ρ`、`mass` 可覆盖密度计算：

| 形状 | 体积 | 惯量（主轴） |
| --- | --- | --- |
| 球半径 r | `4/3 πr³` | `2/5 m r²`（三轴相同） |
| 盒半长 `(hx,hy,hz)` | `8 hx hy hz` | `Ix = m/3 (hy²+hz²)` 等 |
| 胶囊半径 r、圆柱半高 h | `πr²(2h) + 4/3 πr³` | `Iy = 1/2 m r²`，`Ixz = m(3r² + H²)/12`，`H=2h+2r` |

盒惯量由长方体定积分得出：`Ix = ∫(y²+z²)dm = m/3 (hy²+hz²)`。胶囊采用圆柱+球帽近似，满足玩法级稳定与性能。

世界逆惯量不显式存矩阵，而是通过四元数变换施加：

```text
applyInvInertia(ω) = R * diag(invI_local) * R^T * ω
```

`invInertiaApply` 在 `solver.ts` 中先转到本地、乘对角逆惯量、再转回世界；锁旋转时直接返回零向量。

## 半隐式欧拉

每个子步 `h` 对动态刚体：

```text
v ← (v + h * g) / (1 + h * linearDamping)
ω ← ω / (1 + h * angularDamping)
x ← x + h * v
q ← normalize(q + 0.5 * h * quat(ω, 0) * q)
```

先更新速度再用新速度更新位置是辛欧拉（半隐式欧拉）。相比显式欧拉，它不会在固定频率下持续向系统注入能量，适合接触约束与重力同时存在的情形。

离散自由落体闭式（无接触、初速 0、共 N 个子步）：

```text
v_N = N h g
x_N = x_0 + g h² N(N+1)/2
```

`tests/physicsWorld.test.ts` 用该闭式逐位检查世界积分，位置/速度误差 < `1e-9`。

## 代码映射

- 质量/惯量：`src/sim/physics3d/shape.ts::computeMassProperties`。
- 速度积分、位置积分：`src/sim/physics3d/world.ts::integrateVelocities/integratePositions`。
- 四元数积分：`src/core/quat.ts::quatIntegrate`。
- 测试：`tests/physicsWorld.test.ts`（自由落体、反弹）、`tests/physicsGeometry.test.ts`（质量属性）。

## 常见坑

- 用真实质量 70kg 给所有道具会得到不合理的击退，玩法层应使用“有明确来源的有效质量”（见架构 6.2）。
- 惯量必须随姿态旋转；直接在本地惯量上应用世界冲量会得到错误扭矩。
- 重力应在每个子步积分还是每个 tick 施加一次需要统一；当前按子步施加，保证闭式与 `h` 对应。
- 阻尼写成 `v *= (1 - d*h)` 在大 `d*h` 时可能反转速度；当前使用 `1/(1+d*h)`，对任意非负阻尼稳定。
