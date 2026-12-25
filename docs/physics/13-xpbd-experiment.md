# 13 · XPBD 距离约束实验（P8）

`src/sim/physics3d/xpbd.ts` 提供最小 XPBD（Macklin et al. 2016）后端实验：

```text
predict: v += g*dt; x += v*dt
for iteration in 0..N:
  for constraint (a,b,rest,α):
    C = |b-a| - rest
    α̃ = α / dt²
    Δλ = (-C - α̃ λ) / (w_a + w_b + α̃)
    λ += Δλ
    a.pos -= n * Δλ * w_a;  b.pos += n * Δλ * w_b
velocity: v = (x - x_prev) / dt
```

- `invMass=0` 的粒子固定；`compliance=0` 退化为刚性 PBD 投影。
- 测试验证：单步刚性约束把 2m 距离投到 1m；柔度 0.05 在 4 次与 10 次迭代下结果差 < 0.08，说明刚度不再随迭代次数显著漂移。
- 当前是独立实验后端，未接入 `PhysicsWorld` 主接触求解；可供未来软体/链条/XPBD 关节和教学对照使用。
- 参考：[XPBD 2016](https://doi.org/10.1145/2994258.2994272)、[Rigid Body XPBD 2020](https://matthias-research.github.io/pages/publications/PBDBodies.pdf)。
