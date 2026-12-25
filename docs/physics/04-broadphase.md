# 04 · 宽相：增量动态 AABB 树

## 问题

若对 N 个刚体两两做窄相，每 tick 复杂度 `O(N²)`。宽相用包围盒快速剔除不可能接触的物体对，只把候选交给窄相。

当前实现采用单棵动态 AABB 树（`src/sim/physics3d/broadphase.ts`），静态与动态有限形状共树；无限平面不进入树，由世界在每 tick 单独与动态体配对。

## 数据结构

每个节点保存：

```text
AABB(min/max), parent, left, right, height, proxyId
```

叶子对应一个代理（`proxyId` 即刚体 id）；内部节点合并子节点 AABB。`height` 用于 AVL 式平衡，`parent` 让删除与旋转无需递归。

## 关键算法

**插入**：从根向下选择代价最小的子树。对节点 `i`，合并后的周长代价：

```text
combined = perimeter(union(i, leaf))
cost     = 2 * combined
costChild = (child 为叶 ? combinedChild : combinedChild - perimeter(child)) + 2*(combined - perimeter(i))
```

直到当前节点代价已优于两个子节点，选择该位置作为兄弟；创建新父节点，再沿父链更新 AABB/高度并做旋转。

**删除**：把叶子的兄弟提升到父节点位置，释放父节点，沿祖父链重新平衡；若父是根则兄弟成为根。

**旋转**：当左右子树高度差超过 1，把较高子树旋转上来，并只更新受影响的 2 个节点。这样树高保持在期望 `O(log N)`，避免按插入顺序退化成链。

**移动**：`moveProxy(proxyId, tightAabb, displacement, margin)` 判断旧 fat AABB 是否仍包含紧 AABB；若包含直接跳过更新（多数静止/小移动帧）。否则按 `margin` 和位移扩张后删除重插。

**查询**：用显式栈遍历；节点 AABB 与查询 AABB 不重叠则跳过；叶节点回调 `visitor(proxyId)`。世界查询返回后还会用 `body.aabb` 做一次紧 AABB 过滤，避免 fat AABB 的误报进入窄相。

## 正确性说明

- 树的每个内部节点 AABB 是子节点 AABB 的并集，所以任何与叶 AABB 相交的查询都不会被剪掉；旋转/删除后的沿链更新保持该不变量。
- `moveProxy` 的 fat AABB 包含刚体紧 AABB 与位移范围，因此移动后的本次查询不会漏掉新接触。
- 测试 `tests/physicsGeometry.test.ts` 随机插入/移动/删除 60 个代理，并逐步把树查询结果与遍历全部 fat AABB 的暴力结果比较，覆盖树旋转与重插路径。

## 复杂度

- 建树/更新：单次插入/删除期望 `O(log N)`；静态体只建一次。
- 查询：期望 `O(log N + k)`，`k` 为命中代理数。世界每 tick 对所有非静态有限体查询，候选对按 `pair key` 去重/排序，保证确定性。
- 小场景下 brute force 可能更快，P7 可加 `broadphaseMode` 自动切换；当前树实现已足够 128 体上限。

## 代码映射与常见坑

- 实现：`src/sim/physics3d/broadphase.ts`；世界接入口：`world.ts::collectManifolds/refreshBroadphase`。
- 测试：`tests/physicsGeometry.test.ts` 第一项。
- 常见坑：只比较紧 AABB 而不扩张，导致高速/大位移漏检；删除节点时忘记改 `parent`；旋转后忘更新父指针；把 fat AABB 的命中当作真实接触而不再做紧 AABB/窄相。
- 参考：[Catto GDC 2019 Dynamic BVH](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf)、[Box2D](https://github.com/erincatto/box2d)、[Ericson 第 6/7 章](https://doi.org/10.1201/b14581)。
