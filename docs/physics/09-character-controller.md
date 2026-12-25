# 09 · 装备重量、力量与角色物理（P3 进行中）

## 本阶段已实现

装备与角色身体属性已接入战斗速度/击飞；胶囊运动学控制器与 `capsule-box` 接触已作为独立模块测试通过，待 P5 道具/场景体接入游戏时接到 `CombatSim`。

### 公式

`src/sim/attributes.ts`：

```text
loadoutWeight      = weaponWeight + armorWeight
carryCapacity      = 4 + strength * 0.8
encumbrance        = max(0, loadoutWeight - carryCapacity)
mobility           = clamp(1 - encumbrance * 0.035, 0.62, 1.0) * gearMoveSpeedMul
effectiveMass      = 70 + armorWeight * 2.2 + strength * 0.8
attackWeightFactor = 1 + weaponWeight * 0.08 + strength * 0.02
```

默认力量 10，合法范围归一化到 `[1,30]`。装备重量在 `src/data/gear.ts` 的 `GearMeta.weight`（kg），未登记的自定义装备使用槽位默认重量（武器 3kg、护甲 4kg）。

### 已接入行为

- 角色移动速度：`CombatSim.advanceMovement` 使用 `mobility`，不再直接乘 `moveSpeedMul`；后者已并入 `mobility`，因此原有装备/词缀手感修正仍保留。
- PvP `finisher` 击飞：攻击者 `attackWeightFactor` 与防御者 `effectiveMass` 通过 `launchPowerScale/launchMassScale` 归一化到默认决斗者（`REFERENCE_EFFECTIVE_MASS=82`、`REFERENCE_ATTACK_WEIGHT_FACTOR=1.456`），再乘到击飞初速；重甲/重武器移动更慢、击飞更短，轻装更易被推远。
- PvE：`buildEncounterSim` 接受 `strength`，`WorldEncounter` 从存档 `attributes.strength` 传入；训练场同样读取玩家力量。在线保持标准 10 力量与统一棉甲，避免匹配数值差。
- 存档：`GameProgress` 升至 v3（`kcd_webarpg_save_v3`），新增 `attributes.strength`；v1/v2 存档自动迁移并补 10，旧 v1/v2 key 仍可读取后写入 v3。
- 胶囊控制器：`src/sim/physics3d/controller.ts::CapsuleController` 在 `PhysicsWorld` 上做分段移动（按半径 0.5 切分）、最多 4 次迭代推出、贴地判定与速度沿接触面滑动；对静态/运动学盒与平面生效。`capsule-box` 接触由 `capsuleBox.ts` 提供（线段到 OBB 距离的三段搜索 + 盒内最近面回退）。
- 运行时接入（P3/P5）：`CombatSim` 在存在道具时创建独立 `PhysicsWorld`（道具半径为 0.9 倍的静态盒）与 `CapsuleController`；移动、dodge、warp 统一通过 `moveWithObstacles` 分步移动，道具销毁后 `destroyBody` 移除障碍，角色可通行。无道具（在线空场）继续走原 2D 路径。

### 代码映射与测试

- 实现：`src/sim/attributes.ts`、`src/sim/combatPhysics.ts`、`src/sim/combatSim.ts`、`src/data/gear.ts`、`src/client/save.ts`、`src/sim/physics3d/capsuleBox.ts`、`controller.ts`。
- 测试：`tests/attributes.test.ts`（公式/下限/装备重量/移动速度/击飞缩放）、`tests/combatPhysics.test.ts`、`tests/save.test.ts`。
- 参考：[PhysicsEngineSpec.md](../PhysicsEngineSpec.md) 6.2、6.4。

## 尚未实现（后续 P3/P4）

- 角色-角色推挤仍由 `resolveBodyAndArena` 做圆-圆分离；场景体目前仅静态道具，后续可把场地墙与更多静态碰撞体纳入同一 `PhysicsWorld`。控制器当前是重叠推出式，尚未做连续 shape cast（P8/需要时补）。
- 角色推挤动态道具、重量影响“推动道具”的有效质量换算。
- 闪避/突进撞墙检测与视觉姿态反馈（当前 `warp/dodge` 进度公式与边界 clamp 保持原行为）。

学习要点：重量不是直接乘速度，而是先形成超重差，再通过 `mobility` 曲线和装备既有修正共同影响速度；有效质量只影响受击运动，不改变动作前摇、命中 tick 与格挡/弹反窗口。
