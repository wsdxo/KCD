# 第 9 章 角色、重量与运动学控制器

> **本章目标**
> 理解为什么动作游戏里的角色通常不用纯动态刚体，而是使用“运动学胶囊控制器 + 受击切换动态”的混合模型；掌握胶囊分段移动、重叠推出和滑墙；理解装备重量、力量、机动性、有效质量和攻击权重如何进入战斗物理。
>
> **先修知识**
> 第 5 章胶囊接触、第 6 章冲量/有效质量、第 8 章查询。
>
> **对应源码**
> `src/sim/physics3d/controller.ts`、`capsuleBox.ts`、`src/sim/attributes.ts`、`src/sim/combatPhysics.ts`、`src/sim/combatSim.ts`

## 9.1 为什么角色不是“一个会走的刚体”

如果让角色完全由动态刚体驱动，会立刻遇到几个问题：

- 玩家按左键，角色要立刻转向，但刚体需要力矩和摩擦慢慢加速；
- 角色被撞一下就可能倒地、翻滚，动作时间轴全部打乱；
- 站在斜坡上会自己滑下去，走楼梯会卡住；
- 攻击前摇、命中窗口、闪避无敌帧需要严格按 tick 执行，不能被物理抖动打乱。

动作游戏通常需要一个**运动学控制器**：位置主要由输入和动作逻辑决定，碰撞只负责“不要穿墙、不要卡进道具”。KCD 采用混合模型：

```text
正常移动/闪避/突进：
  运动学胶囊控制器决定位置
  不积分角色角速度，朝向由 yaw 控制

被击飞：
  切换到独立的垂直弹道与空中状态
  由水平速度、重力、场地墙反弹和落地接管

落地后：
  回到受控状态，进入短硬直和击飞免疫
```

这样既保留了玩家对移动的完全控制，又能在重击、破防和终结技时让身体“像被物理推走一样”飞出去。

## 9.2 胶囊几何

胶囊由一个线段和半径组成：

```text
轴线段：中心沿局部 Y 轴 ±halfHeight
半径：radius
总高度：2 × (halfHeight + radius)
```

KCD 的角色胶囊总高度约 `1.8 m`：

```text
halfHeight = max(0.2, 0.9 - bodyRadius)
中心高度   = bodyRadius + halfHeight = 0.9 m
总高度     = 2 × (halfHeight + bodyRadius) = 1.8 m
```

胶囊比盒子更适合角色：它在水平方向是圆形，不会因为角色朝向变化而卡住；在垂直方向是圆头，贴地和撞墙时过渡平滑。

角色在 `CombatantState` 里仍用二维 `pos = (x, z)` 存储水平位置，`y` 表示脚底离地高度，`vy` 表示垂直速度。正常移动时角色被放置在 `y = capsuleCenterY` 的胶囊中心；被击飞时使用 `y` 和 `vy` 走弹道。

## 9.3 胶囊控制器如何移动

`CapsuleController` 位于 `src/sim/physics3d/controller.ts`。它的核心接口是：

```ts
move(start, displacement, inputVelocity?)
```

返回：

```text
position  移动后的胶囊中心
velocity  沿接触面滑动后的速度
grounded  是否踩在地面上
contacts  本轮发生推出/接触的次数
```

### 9.3.1 第一步：把长位移切成小段

如果一帧直接移动 5 米，胶囊可能从墙的左边跳到右边。控制器先估算总位移长度 `total`：

```text
stepLen  = max(radius × 0.5, 0.05)
substeps = clamp(ceil(total / stepLen), 1, maxSubsteps)
```

默认 `maxSubsteps = 32`。每段位移是 `displacement / substeps`。这样即使角色在闪避或突进中移动较远，也会被切成若干小段，每段最多移动约半个半径。

### 9.3.2 第二步：先前进，再推出重叠

对每个小段：

```text
position += stepDelta
重复最多 iterations（默认 4）次：
  找出所有与胶囊重叠的静态/运动学体
  取穿透最深的一个
  如果最深穿透 <= 0：结束
  沿推离方向移动 (深度 + skin)
  如果推离方向向上大于 0.5：标记 grounded
  把速度中“钻进表面”的分量去掉，保留切向滑动
```

`skin` 默认 `0.001 m`，让推出后留 1 毫米安全间隙，避免下一次检测又因为浮点误差贴在一起。

为什么每次只处理**最深的一个**接触？因为同时沿多个法线推出可能互相抵消，或者在墙角来回弹。先解决最深的穿透，再迭代处理其余接触，行为更可预测。4 次迭代足以处理墙角、两个紧挨的木箱等常见情况。

### 9.3.3 第三步：滑墙

假设推出法线是 `pushNormal`，当前速度是 `v`。如果 `dot(v, pushNormal) < 0`，说明速度有钻进表面的分量，把它去掉：

```text
into = dot(v, pushNormal)
如果 into < 0：
    v = v - pushNormal × into
```

这一步的几何意义是：把速度投影到与法线垂直的切平面上。角色正面撞墙时，法向分量被消掉，只剩沿墙滑动的分量，于是角色会“贴着墙走”，而不是急停。

当前更新速度的写法是对三个分量分别减：

```text
v.x -= pushNormal.x * into
v.y -= pushNormal.y * into
v.z -= pushNormal.z * into
```

效果与向量写法完全一致。

### 9.3.4 候选怎么找

`candidatesAt(position)` 先用胶囊 AABB 向外扩 0.05 米调用 `world.queryAabb`，然后：

- 跳过动态体，只保留静态/运动学体；
- 额外加入所有平面，因为平面没有有限 AABB，不进入宽相树。

这种“宽相候选 + 窄相精确”的结构和第 4、5 章一致，只是调用方从 `PhysicsWorld.step` 换成了角色控制器。

## 9.4 胶囊-盒接触为什么单独拆文件

胶囊-盒的接触在 `capsuleBox.ts`。它需要回答“线段上哪一点离盒子最近”。当前实现把胶囊两端点转到盒子局部空间，在线段参数 `t ∈ [0, 1]` 上做 28 轮三分搜索，找到最小距离后再检查端点，并用盒内最近面作为内部情况的回退。

这样做的好处是：

- 不依赖胶囊朝向与盒子轴的相对关系分类；
- 对任意旋转的盒子都成立；
- 结果是确定的，没有随机初值。

代价是每对候选约 28 次距离评估。战斗场景中角色胶囊只需和附近几个静态道具比较，这个成本很低。如果未来要支持大量动态盒子，可以改用解析的线段-OBB 最近点算法来降低常数。

## 9.5 把道具接入角色移动

训练场和 PvE 中每个存活道具都会在 `PhysicsWorld` 里创建一个静态盒：

```text
半长 x/z = prop.radius × 0.9
高度     = prop.radius × 1.8
中心 y   = 高度 / 2
摩擦     = 0.8
```

角色移动、闪避和突进统一走 `CombatSim.moveWithObstacles`：

```text
没有控制器或位移为 0：直接加二维位移
否则：把 (x, 0, z) 位移交给 CapsuleController.move
      只取回新的 x/z
```

道具被击碎后，`CombatSim` 调用 `destroyBody` 从物理世界移除静态盒，角色立刻可以通过原来被挡住的位置。这个细节让“打碎木箱开出一条路”成为真实的物理结果，而不是另外写一套开门逻辑。

角色之间仍然使用二维圆-圆分离 `resolveBodyAndArena`，不通过胶囊刚体互推；场地边界也用圆形 clamp。这样做是为了保证对战双方的位置关系简单、可预测，避免胶囊互相卡住。

## 9.6 装备重量与角色属性

`src/sim/attributes.ts` 把装备重量和力量转成四个玩法量：

```text
carryCapacity      = 4 + strength × 0.8
loadoutWeight      = weaponWeight + armorWeight
encumbrance        = max(0, loadoutWeight - carryCapacity)
mobility           = clamp(1 - encumbrance × 0.035, 0.62, 1.0) × gearMoveSpeedMul
effectiveMass      = 70 + armorWeight × 2.2 + strength × 0.8
attackWeightFactor = 1 + weaponWeight × 0.08 + strength × 0.02
```

力量默认 10，会被归一化到 `[1, 30]`。`weaponWeight` 和 `armorWeight` 来自装备数据，单位是 kg。

### 9.6.1 一个具体例子

设角色力量 10，武器 5 kg，护甲 20 kg：

```text
负重上限   = 4 + 8 = 12 kg
总负重     = 25 kg
超重       = 25 - 12 = 13 kg
机动性     = clamp(1 - 13×0.035, 0.62, 1) = clamp(0.545, 0.62, 1) = 0.62
有效质量   = 70 + 20×2.2 + 10×0.8 = 70 + 44 + 8 = 122 kg
攻击权重   = 1 + 5×0.08 + 10×0.02 = 1 + 0.4 + 0.2 = 1.6
```

这组数字怎么读？

- 超重 13 kg 把机动性压到了下限 0.62，角色移动明显变慢；
- 有效质量变成 122 kg，被同一招击中时速度变化更小；
- 攻击权重 1.6，让角色自己的击退和冲量伤害更高。

设计上，重量不是直接乘速度，而是先算“超重差”，再通过 `mobility` 曲线和装备修正共同影响速度。这样轻装和重装之间有连续过渡，不会在某个重量点突然断崖。

### 9.6.2 参考决斗者与归一化

为了让不同力量/装备的数值围绕一个基准平衡，代码定义：

```text
REFERENCE_EFFECTIVE_MASS        = 82
REFERENCE_ATTACK_WEIGHT_FACTOR  = 1.456
```

击飞时使用两个缩放：

```text
launchMassScale  = clamp(82 / effectiveMass, 0.65, 1.25)
launchPowerScale = clamp(attackWeightFactor / 1.456, 0.8, 1.35)
```

防御者有效质量越大，`launchMassScale` 越小，飞得越近；攻击者攻击权重越大，`launchPowerScale` 越大，飞得越远。两个缩放相乘后再夹紧到 `[0.55, 1.5]`，避免极端配装把击飞距离拉得失控。

## 9.7 地面击退与垂直击飞

### 9.7.1 地面击退

普通命中、格挡、破防的水平击退不是直接改坐标，而是写入 `slideVelocities`：

```text
水平初速度 = pushback × 450 × 攻击权重 / 防御者有效质量
```

之后每 tick：

```text
位移 = 速度 × (1/60)
通过 moveWithObstacles 移动，可被道具阻挡
速度 *= 0.82
速度平方 < 0.01 时移除
```

这相当于一个“离散化的指数衰减”：轻甲角色初速度更大、滑得更远；重甲角色初速度更小；撞到木箱会被挡住；木箱被打碎后可以继续滑过去。

### 9.7.2 垂直击飞的三种策略

`combatPhysics.ts` 定义三种 `LaunchMode`：

| 模式 | 默认场景 | 触发条件 |
| --- | --- | --- |
| `off` | 未配置 | 不击飞 |
| `finisher` | PvP 默认 | 破防，或连段/终结技重击 |
| `full` | PvE 默认 | 破防，或任意重击 |

判断逻辑 `canLaunchOutcome`：

```text
if mode 不是 finisher/full: false
if outcome 是 guardBroken / guardBrokenHit: true
if outcome 不是 hit: false
if action 不是 Heavy: false
if mode 是 full: true
if mode 是 finisher: 连段 chained 或带 Finisher 标签才 true
```

触发击飞后，水平方向取攻击方向归一化后的单位向量，垂直和水平初速度由当前动作的 `knockback` 插值并夹紧：

```text
finisher:
  破防: vy = 3.0, horizontal = 1.7
  重击: vy = clamp(2.4 + kb×1.2, 2.5, 3.3)
        horizontal = clamp(0.9 + kb×2.0, 1.2, 2.2)

full:
  破防: vy = 5.0, horizontal = 2.6
  重击: vy = clamp(4.0 + kb×2.5, 4.2, 6.0)
        horizontal = clamp(1.8 + kb×3.5, 2.2, 4.5)
```

然后乘以 `clamp(powerScale × massScale, 0.55, 1.5)`，最终 `vy` 再夹紧到 `[2.5, 6.5]`。

### 9.7.3 空中弹道与落地

`stepAirBody` 是半隐式欧拉：

```text
vy -= 9.81 × dt
y  += vy × dt

水平速度乘以 (1 - 1.2×dt) 的空气阻力
x/z += 水平速度 × dt

如果超出圆形场地边界：
  位置 clamp 回边界
  法向速度按 0.15 反弹，切向速度乘以 0.85

如果 y <= 0 且 vy <= 0：
  落地，impactSpeed = -vy，清零速度
```

击飞期间角色处于 `airborne = true`，不能出招；落地后进入 8 或 10 tick 的恢复硬直，并获得 24 或 30 tick 的再次击飞免疫。这样连续重击不会把角色无限连在空中。

## 9.8 当前边界

- 角色正常移动是 2D 平面运动，胶囊中心高度固定；没有斜坡、台阶、跳跃和蹲伏；
- 角色与动态道具之间没有互相推动，道具被当作静态障碍；
- 胶囊控制器是“分段移动 + 重叠推出”，不是连续 TOI；依赖每段长度足够小；
- 角色之间的推挤是 2D 圆-圆分离，不共用刚体求解器；
- 角色在空中时只有 `y/vy` 弹道，没有完整的 3D 刚体翻滚。

这些取舍让角色控制保持响应和可读，同时把有限的物理复杂度用在真正影响战斗的地方：击退、击飞、撞墙、落地和障碍阻挡。

## 9.9 源码映射与测试

- 胶囊控制器：`src/sim/physics3d/controller.ts`；
- 胶囊-盒接触：`src/sim/physics3d/capsuleBox.ts`；
- 属性公式：`src/sim/attributes.ts`；
- 击飞弹道：`src/sim/combatPhysics.ts`；
- 接入与地面击退：`src/sim/combatSim.ts::moveWithObstacles`、`applyResolved`、`advanceMovement`；
- 测试：`tests/attributes.test.ts`、`tests/combatPhysics.test.ts`、`tests/physicsWorld.test.ts` 的胶囊控制器/障碍测试。

运行：

```powershell
node --test tests/attributes.test.ts tests/combatPhysics.test.ts tests/physicsWorld.test.ts
```

## 本章小结

动作游戏角色通常由运动学胶囊控制器驱动，保证移动响应和动作时序；被击飞时才切到动态弹道。控制器把长位移切成小段，先前进，再用迭代推出解决最深穿透，并把速度投影到接触切平面实现滑墙。装备重量和力量先转成机动性、有效质量和攻击权重，再进入地面击退、击飞缩放和障碍移动。这样物理量最终变成玩家能感知的战斗手感。

下一章继续看玩法层：可破坏物如何把冲量变成伤害和碎片，弩箭如何用扫掠命中目标。

## 练习

1. 一个角色力量 15、武器 4 kg、护甲 10 kg，求负重上限、超重、机动性、有效质量和攻击权重。
2. 为什么胶囊控制器的步长取 `max(radius×0.5, 0.05)`？如果直接一帧移动 5 米会怎样？
3. 写出滑墙公式，并解释为什么它不会影响沿墙方向的速度。
4. 为什么角色之间用 2D 圆-圆分离，而角色和道具用胶囊-盒？这样分工的好处是什么？
5. `finisher` 和 `full` 在触发条件上有什么区别？为什么 PvP 默认用 `finisher`？
6. 一个轻甲角色 `effectiveMass = 80`，一个重甲角色 `effectiveMass = 130`，其他条件相同。比较他们被同一击退击中时的水平初速度。
7. 如果 `launchMassScale` 不做夹紧，极端重甲或极端轻甲会发生什么？

## 小项目：做一个俯视角胶囊控制实验

在 2D/3D 中放一个胶囊和几个静态盒子：

1. 实现 `move` 的分段位移和重叠推出；
2. 加入滑墙：撞墙时保留切向速度；
3. 比较 `iterations = 1` 与 `iterations = 4` 在墙角处的卡住情况；
4. 把 `stepLen` 从 `radius×0.5` 改成 `radius×2`，尝试以高速穿过薄盒子，观察隧穿；
5. 把角色移动速度乘上 `mobility`，对比轻装与重装的移动距离。
