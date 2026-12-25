# 05 · 窄相：接触流形与 Separating Axis Test

> 标题中保留英文原词 Separating Axis Test（SAT）；实现文件：`src/sim/physics3d/narrowphase.ts`。

## 约定

- 每个碰撞结果包含单位法线 `normal`（从 A 指向 B）与若干接触点。
- 接触点的 `separation` 沿法线测量：正值为间隙，0 为接触，负值为穿透深度。
- 当前支持：球、胶囊（沿本地 Y 轴的线段 + 半径）、有向盒、平面；配对包括球-球、球-胶囊、胶囊-胶囊、球-盒、球/胶囊/盒-平面、盒-盒。
- 平面方程的约定：世界法线 `n` 与 `offset`，点 `x` 在平面上当且仅当 `dot(n,x)=offset`。平面实体在法线指向的半空间之外，遇到 `separation > 0` 不接触。

## 解析接触

**球-球**：`d = pB - pA`，`dist=|d|`，`separation=dist-(rA+rB)`，`n=d/dist`（退化用 `(0,1,0)`）。接触点取球面与另一球面重叠区中点 `pA + n*(rA + sep/2)`。

**球-平面**：`sep = dot(n_plane, center) - offset - r`；若 `sep <= 0` 接触。法线（A=球，B=平面）为 `-n_plane`，接触点为球面上靠平面的点沿法线回退半个穿透量。

**胶囊-平面**：胶囊轴两端点 `a±` 取到平面有符号距离较小者，`sep = minD - radius`。只取最低端点是凸体对平面接触的解析特例；倾斜胶囊若两端都穿过平面，可在后续扩展为两端两点流形。

**球-盒**：把球心变换到盒局部，夹紧到 `[-h,h]` 得到最近点 `q`。若球心在盒外：`d=center-q`，`sep=|d|-r`，`n`（A=球→B=盒）为 `-normalize(d)`。若球心在盒内：选择离球心最近的盒面（`h_i - |c_i|` 最小），`sep=faceDist-r`，法线朝盒内。外部接触点取盒表面与球面重叠中点。

**胶囊-胶囊**：求两条空间线段的最近点 `(p,q)`（Ericson 线段-线段算法；处理平行/端点夹紧/退化）。`dist=|q-p|`，`sep=dist-(rA+rB)`，`n=(q-p)/dist`。线段最近点公式：

```text
s,t ∈ [0,1] 最小化 |(a0 + s d1) - (b0 + t d2)|²
无约束解后按端点夹紧重新投影
```

## 盒-盒 SAT 与裁剪流形

SAT 定理：两个凸体不相交，当且仅当存在一条轴把它们的投影分离。对 OBB 只需测试 15 条候选轴：A 的 3 条局部轴、B 的 3 条局部轴、以及 9 条边叉积轴 `A_i × B_j`。

对单位轴 `L`，投影半径为：

```text
rA = Σ_i hA_i |dot(A_i, L)|
rB = Σ_j hB_j |dot(B_j, L)|
overlap = rA + rB - |dot(pB - pA, L)|
```

若 `overlap < 0` 则分离；取最小 overlap 的轴作为法线。实现中当最佳轴是面轴时，对 0.002m 以内的边轴重叠做“优先面轴”处理，避免近平行堆叠箱因浮点误差跳到边-边单点接触。

**面-面流形**（最多 4 点）：

1. 选定参考面：若最佳轴来自 A（faceA），`refNormal` 指向 B；若来自 B（faceB），取 B 面向 A 的法线。
2. 在另一个盒上选择与 `refNormal` 最反向的面作为入射面。
3. 把入射面的 4 个顶点投影到参考面局部二维坐标 `(u,v,z)`，其中 `z` 是沿 `refNormal` 到参考面的有符号距离。
4. 对 4 条侧面（`±u`、`±v`）做 Sutherland-Hodgman 裁剪；裁剪插值时同时插值 `(x,y,z)`。
5. 保留 `z <= 0` 的裁剪点；接触点为入射点与参考面之间的中点，`separation = z`。按参考面局部象限生成稳定 `featureId` 并排序，保证跨 tick 的 warm-start 冲量匹配。

**边-边后备**：若最佳轴来自叉积轴，取 A 沿 `+axis` 的支撑点与 B 沿 `-axis` 的支撑点，取中点作为单点接触。当前 4 点面流形是堆叠稳定的主路径。

## 为什么裁剪时需要保留 z

早期实现把裁剪后的 `(u,v)` 直接重建成参考面上的点，导致所有 box-box 接触 separation 恒为 0，并使倾斜箱的接触点落在完整面的四角，产生错误支撑力矩。正确做法是把入射面顶点沿法线的深度 `z` 一起带入裁剪并插值，最终 `separation=z`、接触点在入射面与参考面之间。这个问题由四箱堆叠测试捕获并修正。

## 代码映射与常见坑

- 实现：`src/sim/physics3d/narrowphase.ts`、`shape.ts`（AABB/质量）。
- 测试：`tests/physicsGeometry.test.ts`（球/胶囊/盒/平面、倾斜 box-box）。
- 常见坑：法线方向没有统一 A→B；接触点放在穿透区外导致力矩错误；把大间隙的正 separation 当真实接触；近平行轴导致法线翻转；featureId 随裁剪顺序变化导致 warm start 把冲量施加到错误角点。
- 参考：[Ericson, Real-Time Collision Detection](https://doi.org/10.1201/b14581) 第 5/9 章、[Catto GDC 2007 Contact Manifolds](https://box2d.org/publications/)、Dirk Gregorius GDC 2013 SAT 教程。
