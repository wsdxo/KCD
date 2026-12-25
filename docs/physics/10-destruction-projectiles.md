# 第 10 章 可破坏物、投射物与战斗物理

> **本章目标**
> 理解如何把物理量变成可玩的战斗规则：冲量如何变成道具伤害与链式破坏，弩箭如何用扫掠命中并复用格挡/闪避结算，击退和击飞如何由冲量、有效质量和规则组合出来。
>
> **先修知识**
> 第 6 章冲量、第 7 章摩擦、第 8 章扫掠、第 9 章角色属性与击飞。
>
> **对应源码**
> `src/sim/destructibles.ts`、`src/data/destructibles.ts`、`src/sim/projectiles.ts`、`src/sim/combatPhysics.ts`、`src/sim/combatSim.ts`

## 10.1 玩法物理不是“什么都让刚体自己算”

当一个游戏开始有武器、护甲、动作前摇、格挡窗口和命中判定时，纯物理模拟往往不够：

- 玩家要能预判：这一刀砍下去，伤害和硬直应该稳定、可读；
- 联机要能复现：服务器和客户端不能因为浮点差异对“有没有命中”产生分歧；
- 动作时间轴要严格：前摇、有效帧、后摇不能因为角色被轻微推动而错位。

所以 KCD 把物理和玩法分成两层：

```text
玩法层 CombatSim：
  动作时间轴、命中范围、格挡/弹反窗口、伤害/体力、冲量请求

物理层 PhysicsWorld / combatPhysics：
  位置、速度、姿态、接触、击退滑行、击飞弹道、障碍阻挡
```

玩法层决定“这一击有多重、打中了谁、产生多少冲量”；物理层负责“这个冲量让物体怎么移动”。两者通过确定的事件和数据结构连接，而不是互相调用私有状态。

## 10.2 可破坏物的数据与材料

### 10.2.1 一个道具包含什么

训练场里的木箱、木桶等道具在 `src/data/destructibles.ts` 中定义为 `DestructibleSpec`：

```text
id
kind          crate / barrel / barricade / trainingDummy
pos           二维位置 (x, z)
radius        碰撞和命中半径
height        视觉/障碍高度
hp            初始生命值
mass          质量，预留给动态破坏
material      wood / iron / straw
fixedLoot     固定掉落数组
canChain      是否可以引发链式破坏
visualSeed    只给客户端碎片使用的确定性种子
```

道具的运行时状态 `DestructibleState` 会随快照同步，包含当前 `hp`、`maxHp` 和 `alive`。`fixedLoot` 是固定数组，不经过随机数；`visualSeed` 不参与权威计算。

### 10.2.2 材料表

三种材料的参数：

| 材料 | `damagePerImpulse` | `chainTransfer` |
| --- | --- | --- |
| 木头 | 0.12 | 0.35 |
| 铁 | 0.08 | 0.20 |
| 稻草 | 0.18 | 0.25 |

`damagePerImpulse` 表示每 `1 N·s` 冲量造成多少伤害；`chainTransfer` 表示销毁时把多少比例的冲量传给附近道具。木头比铁更容易掉血，也比铁更容易把冲量传出去；稻草最脆但传递比例居中。

数值完全确定，调平衡时只需要改这张表，不需要改命中代码。

## 10.3 冲量如何变成伤害

一次近战命中同时检查角色和范围内的存活道具。对每个命中的道具，`CombatSim` 先用当前动作的击退值算出冲量：

```text
base = action.knockback + action.guardBreak?.pushback
impulse = base × 450 × attacker.attackWeightFactor
```

这里 `450` 是把玩法击退值放大到物理冲量量级的统一系数；`attackWeightFactor` 来自第 9 章，武器越重、力量越高，冲量越大。

然后调用 `applyPropImpulse`：

```text
damage = max(1, round(impulse × damagePerImpulse))
hp     = max(0, hp - damage)
如果 hp <= 0：
    alive = false
    destroyed = true
```

至少造成 1 点伤害，避免极轻的攻击完全无效。

举一个假想例子：木箱 `hp = 90`，某次命中产生 `impulse = 100 N·s`：

```text
damage = max(1, round(100 × 0.12)) = 12
hp_after = 78
```

如果这次攻击把木箱打到 0，木箱变成 `alive = false`，发出 `prop.destroyed` 事件，携带固定掉落和 `visualSeed`。

### 10.3.1 链式破坏

如果销毁的道具 `canChain = true`，`chainImpulseTargets` 会搜索附近存活道具：

- 距离条件：`dist <= 2.0 + other.radius`；
- 传递冲量：`transfer = sourceImpulse × chainTransfer`；
- 距离衰减：

```text
falloff = max(0.25, 1 - dist / (2.0 + other.radius))
otherImpulse = transfer × falloff
```

- 按 `propId` 字典序排序，保证顺序确定；
- 递归深度上限 2，防止一个房间里的木箱无限连锁。

“距离衰减”保证靠近爆炸中心的道具受到更多冲量，而不是整个范围一视同仁。排序和深度上限同时服务于确定性和可读性。

## 10.4 投射物：固定容量与扫掠命中

### 10.4.1 为什么弩箭不走普通刚体

弩箭速度是 48–54 m/s。按 `1/60 s` tick，它每 tick 移动约 0.8–0.9 米，已经超过很多目标和角色半径。如果只用离散窄相，弩箭很容易在一个 tick 内从目标左边跳到右边，造成“明明瞄准了却打不中”。

因此 KCD 用独立的 `ProjectileSystem`，在 2D 战斗平面上做线段扫掠。它不模拟完整 3D 弹道和重力，只保证“高速飞行时命中判断准确、结果确定”。

### 10.4.2 固定容量池

`ProjectileSystem` 默认容量 32：

```text
spawn 时优先复用 alive = false 的槽位
没有空位且达到容量上限时返回 null，不静默扩容
```

固定容量让内存可预测，也避免弩箭连发时对象无限增长。每个弹体保存：

```text
id, ownerId, kind ('bolt' | 'thrown')
actionId, abilityId, lane
pos, prevPos, vx, vz, radius
impulse, damageMul, ageTicks, alive
```

### 10.4.3 每 tick 的扫掠

`step(dt, targets, arenaLimit, filter)` 对每个存活弹体：

1. 计算本 tick 位移 `d = (vx×dt, vz×dt)`；
2. 对所有存活目标圆做线段-圆求交，半径取 `target.radius + projectile.radius`；
3. 找到 `t ∈ [0, 1]` 最小的命中；
4. 如果多个目标 `t` 在 `1e-9` 内相同，按 `targetKind` 字典序、再按 `targetId` 字典序决定；
5. 对圆形场地边界求线段离开时刻 `tWall`；
6. 如果 `tWall` 比目标命中更小，命中 `arena`；
7. 把弹体移动到命中点，标记 `alive = false`，输出 `ProjectileHit`。

线段-圆求交的公式和第 8 章一样：解 `|pos + t×d - center|² = radius²`，取最早在 `[0, 1]` 内的根。因为检查的是整条路径，600 m/s 的弹体也不会穿过薄目标。

### 10.4.4 crossbow 接线

`CombatSim` 遇到 `Weapon.Crossbow` 的攻击动作时，不再走解析长距离即时命中，而是在动作的 `hitTick` 生成弹体：

```text
轻弩速度 48 m/s，重弩 54 m/s
起点 = 角色前方 bodyRadius + 0.2 m
方向 = 当前朝向
过滤掉射手本人和同队角色
记录 actionId、abilityId、lane、damageMul、impulse
```

每 tick 推进弹体后，如果命中角色，生成一个延迟的 `HitRequest`，仍然走 `evaluateRequest/applyResolved`：

```text
弹体飞行途中：
  目标举盾 -> 命中瞬间按举盾结算
  目标闪避 i-frame -> 命中瞬间判定 evaded
  目标移动 -> 按实际命中位置和朝向结算
```

命中道具时调用 `damageProp`，可以触发固定掉落和链式破坏；命中墙只销毁弹体。这样弩箭的“飞行”是真实的，但伤害、格挡、护甲和击飞仍然复用同一套战斗规则，不会出现两套不一致的结算逻辑。

### 10.4.5 同步与表现

`CombatSnapshot.projectiles` 保存活动弹体，在线协议逐字段校验。客户端 `projectileView.ts` 用共享的几何体和材质池渲染箭矢，并按活动 id 回收。弹体位置来自权威快照，客户端只负责显示和插值，不能修改命中结果。

## 10.5 击退与击飞在战斗中的位置

### 10.5.1 地面击退

普通命中、格挡、破防都会调用 `push`：

```text
水平初速度 = pushback × 450 × attackWeightFactor / defender.effectiveMass
```

把它累加到 `slideVelocities`，每个 tick 乘以 `0.82` 衰减，并通过 `moveWithObstacles` 移动。因此：

- 重甲防御者速度变化小，滑行短；
- 重武器、高力量攻击者推得更远；
- 中途撞到木箱会被挡住；
- 木箱被击碎后，下一 tick 角色可以继续滑过；
- 角色在空中（`airborne`）时不吃地面击退，避免叠加失控。

### 10.5.2 垂直击飞

垂直击飞由 `launchProfileFor` 生成初速度，规则由 `pvpLaunch` 决定：

- PvP 默认 `finisher`：破防，或连段/终结技重击才击飞；
- PvE 默认 `full`：破防，或任意重击就击飞；
- `off`：完全关闭。

击飞时角色脱离动作状态，进入 `airborne`，每 tick 用 `stepAirBody` 积分：

```text
vy -= 9.81×dt
y  += vy×dt
水平速度乘以空气阻力 (1 - 1.2×dt)
场地边界法向反弹（0.15），切向衰减（0.85）
y <= 0 且 vy <= 0 时落地
```

落地产生 `body.landed` 事件，角色获得短硬直和再次击飞免疫。这样“击飞”有清晰的开始、空中段和结束，而不是一个瞬移或直接改坐标的动画。

### 10.5.3 事件流

战斗权威模拟产生以下与物理相关的事件：

| 事件 | 触发时机 | 携带数据 |
| --- | --- | --- |
| `action.resolved` | 攻击结算完成 | outcome、伤害、区域、HP 等 |
| `body.launched` | 角色开始击飞 | vx、vy、vz |
| `body.landed` | 角色落地 | impactSpeed、x、z |
| `prop.damaged` | 道具受到冲量伤害 | 伤害、冲量、hpAfter、位置 |
| `prop.destroyed` | 道具 HP 归零 | 类型、visualSeed、固定掉落 |

客户端只消费这些事件来播放反馈和碎片，不反向修改 `CombatSim`。这是第 11 章视觉物理的前提。

## 10.6 当前边界

- 可破坏物目前是静态障碍，破坏后直接移除，不生成会继续碰撞的动态残骸；
- 链式破坏只沿 2D 圆形距离传播，不检查中间是否有遮挡；
- 弩箭在 2D 战斗平面上扫掠，没有垂直弹道和高度命中；
- 掉落固定，不引入随机数，因此没有“随机掉落表”；
- 角色与道具之间没有双向冲量交换，道具不会因为被角色撞击而移动。

这些边界让战斗结果可复现、可读，也符合当前“动作战斗 + 小型可破坏竞技场”的范围。

## 10.7 源码映射与测试

- 可破坏物数据：`src/data/destructibles.ts`；
- 冲量伤害与链式：`src/sim/destructibles.ts`；
- 投射物扫掠：`src/sim/projectiles.ts`；
- 击飞弹道：`src/sim/combatPhysics.ts`；
- 战斗接入：`src/sim/combatSim.ts::applyResolved`、`buildHitRequests`、`damageProp`、`moveWithObstacles`；
- 测试：`tests/destructibles.test.ts`、`tests/projectiles.test.ts`、`tests/combatPhysics.test.ts`、`tests/attributes.test.ts`。

运行：

```powershell
node --test tests/destructibles.test.ts tests/projectiles.test.ts tests/combatPhysics.test.ts
```

## 本章小结

玩法物理把物理量映射成游戏规则：攻击动作产生冲量，冲量乘材料系数变成道具伤害，销毁后按距离衰减传给附近道具；弩箭用固定容量池和线段扫掠避免高速穿透，命中瞬间再走格挡/闪避/护甲结算；地面击退用“冲量 ÷ 有效质量”得到初速度并指数衰减，垂直击飞用半隐式弹道、墙反弹、落地和免疫。所有这些都通过确定性事件流连接到客户端表现。

下一章看视觉物理：碎片、尘土、Verlet 链和简化布娃娃如何在不影响权威模拟的前提下，让物理“看起来更丰富”。

## 练习

1. 一个木箱 `hp = 90`，一次命中冲量 `150 N·s`，按木头 `damagePerImpulse = 0.12` 计算伤害和剩余 HP。
2. 一个木箱被摧毁时冲量为 `200 N·s`，旁边 1 米处有一个半径 0.6 的木桶。求传递冲量和木桶受到的伤害。
3. 为什么链式目标要按 `propId` 排序？如果不排序，联机结果可能怎样？
4. 弩箭速度 54 m/s，tick `1/60 s`，目标半径 0.5 m、弹半径 0.12 m。如果只检查终点，最多可能跨过多长的目标而不被发现？
5. 为什么弩箭命中角色时不直接扣血，而是生成延迟的 `HitRequest` 再走现有结算？
6. 地面击退公式里，为什么攻击者用 `attackWeightFactor` 乘、防御者用 `effectiveMass` 除？
7. PvP 的 `finisher` 为什么不允许普通轻击击飞？从节奏和公平性的角度解释。

## 小项目：做一个可破坏物 + 投射物小场景

1. 创建 3 个不同材料的道具，分别给出 HP 和位置；
2. 实现 `applyPropImpulse` 和 2 米范围的链式传递，深度上限 2；
3. 实现一个固定容量的 2D 弹体系统，每 tick 做线段-圆扫掠；
4. 让弹体命中道具后触发伤害，道具销毁后输出固定掉落；
5. 记录每次事件的顺序，重复运行两次，确认结果完全一致；
6. 把“只检查终点”改成“检查线段”，比较高速弹体的命中率。
