# 01 · 向量、四元数与 AABB

## 目标

用最小、确定性的数学层表示三维运动与碰撞几何。所有实现集中在 `src/core/vec3.ts`、`src/core/quat.ts` 与 `src/core/detMath.ts`，不依赖游戏数据层。

## 坐标约定

- 世界坐标：`Y` 向上，地面为 `y=0`；`(x, z)` 为水平面。
- 角色 `yaw=0` 朝向 `+Z`；绕 `+Y` 旋转 `yaw` 后，`+Z` 变为 `(sin(yaw), 0, cos(yaw))`，与现有 `forwardFromYaw` 一致。
- 右手系叉积：`(1,0,0) × (0,1,0) = (0,0,1)`。
- 长度、质量、时间采用 MKS；重力默认 `(0, -9.81, 0)`。

## 向量与 AABB

`src/core/vec3.ts` 提供 `add/sub/scale/dot/cross/length/normalize` 以及 AABB 的合并、包含、相交、周长测试。归一化与长度只使用 `Math.sqrt`，不使用 `Math.hypot`：

```text
normalize(v) = v / sqrt(v·v)        # 长度平方 <= 1e-24 时返回 fallback
perimeter(AABB) = 2 * (dx + dy + dz)
```

AABB 相交判断使用闭区间（接触也算相交），这是宽相保守过滤需要的行为。

## 四元数

单位四元数 `q = (x, y, z, w)` 表示旋转；旋转向量：

```text
v' = q * (v, 0) * q^-1
```

推导要点：纯虚四元数表示三维向量，`q` 与 `q^-1` 的共轭夹心把虚部旋转到新方向；实现中展开为无矩阵形式以减少临时对象。

绕 `+Y` 旋转 `yaw`：

```text
q = (0, sin(yaw/2), 0, cos(yaw/2))
q * (0,0,1) * q^-1 = (sin(yaw), 0, cos(yaw))
```

角速度积分采用一阶四元数更新并归一化：

```text
q_{n+1} = normalize(q_n + 0.5 * dt * quat(ω, 0) * q_n)
```

证明/误差：对连续方程 `dq/dt = 0.5 * ω_q * q` 做显式欧拉，局部截断误差为 `O(dt²)`；单位化消除一阶长度漂移。当前 60Hz 固定 tick 下每 tick 旋转误差远小于可见阈值，测试验证 1 rad 旋转误差 < `2e-3`。

## 确定性工具

`detMath.ts` 提供 `clamp`、`detSqrt`（负数归零）、`combinePairKey`（刚体对排序键）与 `hashFloatArray`（量化到 `1e-5` 后 FNV-1a）。状态哈希只用于测试、回放和调试，不参与物理规则。

## 代码映射与测试

- 实现：`src/core/vec3.ts`、`quat.ts`、`detMath.ts`。
- 测试：`tests/physicsMath.test.ts`。
- 常见坑：四元数乘法顺序（世界角速度左乘、局部角速度右乘）；四元数未归一化导致缩放；把 `yaw` 的旋转方向写反；把 AABB 相交写成严格小于导致接触漏检。
- 参考：[House & Keyser 第 1/9 章](https://doi.org/10.1201/9781315373140)、[Baraff & Witkin](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf)。
