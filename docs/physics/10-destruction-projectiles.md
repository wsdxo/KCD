# 10 · 可破坏物与投射物（P5 进行中）

## 已实现：可破坏物

### 数据

`src/data/destructibles.ts` 定义 `DestructibleSpec` / `DestructibleState`、材料表 `PROP_MATERIALS` 与训练场布局 `TRAINING_PROPS`：

```text
wood:  damagePerImpulse = 0.12, chainTransfer = 0.35
iron:  damagePerImpulse = 0.08, chainTransfer = 0.20
straw: damagePerImpulse = 0.18, chainTransfer = 0.25
```

每个规格包含 `id、kind、pos、radius、hp、mass、material、fixedLoot、canChain、visualSeed`。`fixedLoot` 是固定数组，不经过随机数；`visualSeed` 只用于客户端表现。

### 伤害与链式

命中道具时，攻击者用当前动作的 `knockback + guardBreak.pushback` 乘以 `450 × attackWeightFactor` 得到冲量（N·s），再按材料 `damagePerImpulse` 转为整数伤害：

```text
damage = max(1, round(impulse * damagePerImpulse))
```

`CombatSim` 在命中 tick 中同时检查 `inHitShape` 范围内的存活道具，命中后发出 `prop.damaged`；HP 归零时置 `alive=false` 并发出 `prop.destroyed`（携带固定掉落 `loot`）。销毁时 `chainImpulseTargets` 按距离衰减把 `impulse * chainTransfer` 传给 2m 内的其他道具，递归深度上限 2，顺序按 `propId` 排序，保证确定性。

### 训练场与事件

- 训练场构造 `CombatSim` 时注入 `TRAINING_PROPS`（木箱、木桶），`ArenaTrainingMode` 生成简单 Three.js 盒/圆柱网格，销毁后隐藏网格。
- 道具同时作为静态障碍进入 `PhysicsWorld`：角色移动/dodge/warp 经 `CapsuleController` 分步移动，不能穿过存活道具；道具销毁后立即移除静态体，角色可穿过残骸。
- `SimEvent` 新增 `prop.damaged`、`prop.destroyed`；`CombatSnapshot.props` 同步道具状态，在线协议完成字段/事件校验（在线镜厅默认空道具数组）。
- 客户端 `combatFeedback` 在道具位置显示伤害数字、破坏提示与轻微镜头震动；尚未生成碎片（P6 视觉物理）。

### 代码映射与测试

- 实现：`src/data/destructibles.ts`、`src/sim/destructibles.ts`、`src/sim/combatSim.ts`、`src/online/protocol.ts`、`src/client/arenaTrainingMode.ts`、`src/client/combatFeedback.ts`。
- 测试：`tests/destructibles.test.ts` 3 项（伤害/固定掉落/链式目标、命中破坏与事件、训练场注入）；`npm run check` 118/118，`npm run smoke` 通过。

## 已实现：投射物扫掠核心

新增 `src/sim/projectiles.ts::ProjectileSystem`：

- 固定容量（默认 32）+ 复用已死亡弹体；超过容量时 `spawn` 返回 `null`，不静默扩容。
- 每 tick 用扫掠线段 `pos → pos + v*dt` 对角色/道具圆目标（目标半径 + 弹半径）做线段-圆求交，`t∈[0,1]` 取最早命中；同 `t` 按 `targetKind` 再按 `targetId` 字典序确定。
- 对圆形场地边界用二次方程求线段退出时刻；先比较目标与墙的 `t`，墙更近则命中 `arena`。
- 弹体保存 `prevPos/pos/vx/vz/radius/impulse/damageMul/ageTicks/alive`，命中后 `alive=false` 并输出 `ProjectileHit`；同一输入序列重复运行结果一致。
- 4 项测试覆盖最近目标命中、600m/s 不穿透薄目标、墙命中/同 t 排序、容量回收与确定性重复运行。

## 已实现：crossbow 接线

`CombatSim.buildHitRequests` 遇到 `Weapon.Crossbow` 攻击动作时不再走解析长距离即时命中，而是在攻击 `hitTick` 生成弹体：

- 弹体从角色前方 `bodyRadius + 0.2m` 处生成，轻弩 `48 m/s`、重弩 `54 m/s`；记录 `abilityId`、`lane`、`damageMul` 与冲量。
- 每 tick 移动/边界结算后调用 `ProjectileSystem.step`；目标列表包含存活角色与道具，过滤掉射手本人及同队角色。
- 命中角色时生成延迟 `HitRequest`，走现有 `evaluateRequest/applyResolved`：因此子弹飞行期间才举盾、闪避 i-frame、护甲/格挡/弹反/击飞都按**命中瞬间**的目标状态结算。
- 命中道具调用 `damageProp`，可触发固定掉落与链式；命中墙只销毁弹体（客户端轨迹/命中特效留待 P6 视觉层）。
- 新增 2 项接线测试：飞行后举盾成功格挡、走位侧移躲开、击中并摧毁道具。

**弹体同步与表现**：`CombatSnapshot.projectiles` 保存活动弹体（`id/ownerId/kind/actionId/abilityId/pos/prevPos/vx/vz/radius/lane`），在线协议逐字段校验；`src/client/projectileView.ts` 用共享 `BoxGeometry`/材质池创建弩箭网格并按活动 id 回收，`CombatSession`（训练与 PvE）和 `ArenaOnlineMode` 每帧同步快照。命中仍是 `action.resolved` / `prop.damaged`，暂无弹体飞行拖尾与命中火花，留待 P6 碎片/特效层。
