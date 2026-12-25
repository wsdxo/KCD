# 08 · 查询与连续碰撞（P8 进行中）

## 已实现

`src/sim/physics3d/queries.ts` + `world.rayCast`：

- 射线对平面：仅从正面命中，返回 `t`、点、法线。
- 射线对球：二次方程取最近正根。
- 射线对有向盒：将射线转到盒局部做 slab 求交，按近面返回世界法线。
- 射线对胶囊：无限圆柱（局部 Y 轴）+ 上下球帽解析求交，取最近有效根并归一化法线。
- 查询先通过动态 AABB 树候选 + 平面列表过滤，再按最小 `t`/id 确定结果，支持 `filter(body)`。
- `PhysicsWorld.shapeCastCapsule(start,end,radius,halfHeight)`：对静态/运动学体与平面做 16 步扫掠 + 8 次二分细化，返回最早碰撞体、`t`、接触点与法线；测试验证薄墙不可穿透。
- `shapeCastSphere` / `shapeCastBox` 复用同一保守扫掠，分别对球与轴对齐盒体；`overlapShape(shape, position, rotation?, filter?)` 返回与指定姿态形状重叠的刚体 id。

测试：`tests/physicsWorld.test.ts` 的 raycast 两项（平面/盒/球顺序与过滤、capsule 侧面与球帽命中）。

## 尚未实现

- 球/盒/胶囊扫掠与 `overlapShape` 已实现（仅静态/运动学体与平面；动态体过滤可经 `filter` 控制）。
- 刚体世界的 CCD（保守推进 TOI）；目前 crossbow 使用独立的 2D 线段扫掠 `ProjectileSystem`，胶囊控制器使用分步重叠推出。
- 通用凸体 GJK/EPA 距离与穿透后备（`convexHull` 形状）。

## 参考

[Ericson, Real-Time Collision Detection](https://doi.org/10.1201/b14581) 第 5 章；[Catto GDC 2013 Continuous Collision](https://box2d.org/publications/)。
