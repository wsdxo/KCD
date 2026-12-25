# 14 · 通用凸体 GJK/EPA 后备

## 实现

`src/sim/physics3d/gjk.ts`：

- `supportShape(shape, position, rotation, dir)` 统一球、盒、胶囊、`convexHull` 的支撑映射；凸包遍历局部顶点取最大点积。
- GJK 在 Minkowski 差 `A ⊖ B` 上迭代；线段/三角形使用最近点与重心区域判断，四面体按面法线判断原点是否在内；退化/重复支撑点有上限退出。
- EPA 从 GJK 四面体建立外向面，找最近面、沿法线取支撑点并扩展多面体；输出 `normal`（A→B）、`depth` 与 witness 中点；最大 32 轮，退化时返回最近面。
- `convexHull` 与平面走顶点-平面解析接触（最多 4 点）；其他含凸包的非平面组合进入 GJK/EPA 单点流形。

## 选型边界

解析球/胶囊/盒组合继续走快路径，box-box 仍使用 4 点 SAT 裁剪流形；GJK/EPA 只作后备，避免单点接触造成堆叠不稳与性能回退。`shape.ts` 为凸包提供 AABB 与包围盒近似质量/惯量。

## 测试

`tests/physicsGjk.test.ts` 3 项：

1. 旋转后的凸包立方体与盒体支撑点一致；
2. 凸包 vs 球（分离/重叠）与凸包 vs 盒穿透深度、法线方向、A/B 交换法线翻转；
3. 凸包 vs 平面顶点接触与分离。

当前共 137 项测试通过。参考：Ericson 第 9 章、Gino van den Bergen 的 GJK/EPA 工作、Catto GDC 2010。
