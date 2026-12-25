# 战斗系统实现规范（已确认 v1.0）

> 日期：2026-12-23
> 状态：已确认并落地第一版纯 TypeScript 模拟核心与 20 项无头测试
> 关联文档：`docs/WebARPG_Plan.md`（v0.4）
> 实现源：`src/data/combatTypes.ts`、`src/data/weapons/`、`src/data/commonActions.ts`、`src/data/armor.ts`、`src/data/rulesets.ts`、`src/sim/combatSim.ts`、`tests/combat.test.ts`

本文档记录用户确认的 8 条战斗口径、正式数据 schema 与当前帧数据。代码中的数据表是最终事实源；后续调整数值时同步更新对应数据文件与本表。

## 1. 已确认的 8 条口径

1. **Tick 模型**：规范逻辑 tick 为 60Hz；在线匹配服务器内部以 60Hz 跑 `sim`，输入与快照按 30Hz 批量收发。训练场、PVE 本地同样 60Hz。
2. **右键重击 / 弹反拦截**：右键平时是重击；若敌方有可弹反攻击将在 `0..detectPreTicks` tick 内命中且方向等于当前架势，右键改为触发弹反，不额外增加格挡键。
3. **格挡**：采用架势匹配的被动格挡（架势正确自动格挡），不做按住格挡键。
4. **闪避取消**：只允许从 `Neutral` 或攻击恢复段的 `dodgeCancel` 之后启动，不能取消攻击前摇/有效帧。
5. **命中区域**：由招式定义的 `region`（头/躯干/手臂/腿）决定，不做逐骨骼 3D 碰撞盒。
6. **破防**：简化为不可格挡、不可弹反、不直接造成生命伤害；命中后扣体力并造成 `GuardBroken` 或 `Stagger`；MVP 不做拆投反制。
7. **PVP 数值**：标准 100 生命 / 100 体力，无随机暴击，无 PVE Perk/装备词条；4 套标准化 T1 流派使用统一棉甲预设。
8. **MVP 规模**：两把武器（长剑、锤盾）；每把 4 条攻击时间轴（左右侧共用，靠 lane 镜像/参数化）+ 共用破防/闪避/弹反 + 每把 3 条连招衔接。

## 2. Tick 与每帧管线

`CombatSim.step(inputs)` 每个 tick 的顺序固定：

1. **动作过期 / 眩晕清理**：动作 age `>= totalTicks` 时结束；弹反状态超过 `stateTicks` 且未成功则进入 `parryWhiff`。
2. **周期 Effect**：当前版本为流血；再处理死亡与回合结束检查。
3. **体力恢复**：满足 `tick >= exhaustedUntilTick` 且距上次消耗 `>= staminaRegenDelayTicks` 时按 `staminaRegenPerTick` 恢复。
4. **输入与技能激活**：清理过期输入缓冲；处理佯攻、闪避、弹反拦截、缓冲输入、新输入、连招。
5. **移动**：快照 tick 开始位置，计算闪避位移、攻击吸附（warp）、普通移动；处理角色间圆形分离与场地边界。
6. **中立/弹反状态朝向**：面向当前目标。
7. **命中**：根据当前动作的 `hitTicks` 生成 `HitRequest`；检测互相破防对撞；对所有请求按 tick 快照统一评估，再统一应用（同时命中双方同时生效）。
8. **后处理**：再次分离/夹回场地、处理死亡、回合结束、`tick++`。

约定：

- `age = currentTick - action.startTick`；激活当 tick `age = 0`。
- 动作在 `age >= totalTicks` 的 tick 开始时失效。
- 连招通过 `skipTicks = startupBonus` 让动作时间轴直接从更晚的 age 开始：有效命中 tick = `hitTick - skipTicks`。
- 同时死亡/双方血量归零：`roundOver = true`、`draw = true`、`winnerTeam = null`。

## 3. 输入、缓冲与激活

```ts
interface InputCommand {
  move: { x: number; z: number };
  stance: 'left' | 'top' | 'right';
  press?: Partial<Record<'light' | 'heavy' | 'guardBreak' | 'feint' | 'dodge', boolean>>;
  lockTarget?: string;
}
```

- 架势 `stance` 每 tick 立即写入 `desiredStance`；攻击激活时快照为 `lane`，动作期间不可改变。
- 输入缓冲 TTL：`inputBufferTicks = 12`（约 200ms），最多 8 条；`feint` 不进入缓冲。
- 同 tick 输入处理优先级：
  1. 佯攻（在窗口内立即取消当前重击）；
  2. 闪避（可闪避时优先于一切新动作）；
  3. 新按下的右键在满足条件时拦截为弹反；
  4. 缓冲队列按到达顺序尝试激活/连招；
  5. 本 tick 新输入按 `guardBreak → light → heavy` 尝试；剩余进入缓冲。
- 弹反拦截条件：`canParryNow` 且存在敌方攻击满足：`parryable`、`lane === 当前 stance`、`nextPendingHitRemaining ∈ [0, 8]`。
- 冷却保护：体力不足以支付 `AbilityDef.cost` 时无法激活；体力归零触发力竭。
- 目标选择：`lockTarget` → 当前 `targetId` → 最近存活敌对角色。

## 4. 正式数据 Schema（与代码一致）

完整定义见 `src/data/combatTypes.ts`；关键字段：

```ts
interface ActionDef {
  id: ActionId;
  category: 'attack' | 'guardBreak' | 'dodge';
  startup: number; active: number; recovery: number; // 60Hz ticks
  hitTicks: readonly number[];                       // age offsets
  damage?: { amount: number; type: 'slash' | 'pierce' | 'blunt'; region: 'head' | 'torso' | 'arms' | 'legs' };
  guard?: { parryable: boolean; blockable: boolean; blockStaminaCost: number; chipRatio: number };
  hitShape?: { range: number; arcDeg: number };
  hitStunTicks: number; blockStunTicks: number;
  knockback: number; blockPushback: number;
  guardBreak?: { staminaDamage: number; guardBrokenTicks: number; staggerTicks: number; pushback: number };
  dodge?: { distance: number; moveTicks: number };
  warp?: { maxCastDistance: number; maxMove: number; preferredGap: number; maxAngleDeg: number; ticks: number };
  windows: {
    chain?: readonly [number, number];      // 含端点
    feint?: readonly [number, number];      // 含端点
    dodgeCancel?: number;                   // age 起可闪避
    guardOpen?: number;                     // age 起允许恢复段格挡
    armor?: readonly [number, number];      // 霸体窗口（含端点）
    iframes?: readonly [number, number];    // 闪避无敌帧（含端点）
  };
  tags: readonly string[];
  cues: readonly { tick: number; key: string }[];
}

interface AbilityDef {
  id: AbilityId;
  category: 'attack' | 'guardBreak' | 'dodge';
  action: ActionId;
  input: 'light' | 'heavy' | 'guardBreak' | 'dodge';
  allowedLanes: readonly ('left' | 'top' | 'right')[] | 'any';
  cost: number;
  cooldownTicks: number;
  tags: readonly string[];
}

interface ChainDef {
  from: AbilityId; input: 'light' | 'heavy'; to: AbilityId;
  startupBonus: number; damageMul: number;
}

interface ParryDef {
  detectPreTicks: number; stateTicks: number; recoveryTicks: number;
  whiffStaminaCost: number; successStaminaRefund: number;
  riposteTicks: number; attackerStunTicks: number;
}
```

`WeaponKitDef` 包含 `abilities / actions / chains / parry`；`ArmorProfile` 为四个区域分别提供 `slash / pierce / blunt` 乘数；`RulesetDef` 提供生命/体力、恢复、力竭、破防时长、输入缓冲、身体半径、场地半径、流血规则。

## 5. 防御与资源规则

### 5.1 被动格挡

- `canGuard` 为真：存活、无眩晕、未力竭、`stamina > 0`，且处于中立或当前攻击已到 `guardOpen`。
- 格挡条件：`guard.blockable && canGuard && defender.stance === attack.lane`。
- 体力足够：`stamina -= blockStaminaCost`；造成 `round(raw * chipRatio * armorMult)` 的穿透伤害（`chipRatio=0` 则无伤）；施加 `block` 眩晕 `blockStunTicks`；取消当前动作并后推 `blockPushback`。
- 体力不足：`guardBrokenHit`——承受完整伤害、体力清零并力竭、取消动作、施加 `guardBroken`（`ruleset.guardBrokenTicks = 42`）。

### 5.2 弹反（右键拦截）

- 参数（`DEFAULT_PARRY`）：`detectPreTicks=8`、`stateTicks=10`、`recoveryTicks=18`、`whiffStaminaCost=10`、`successStaminaRefund=15`、`riposteTicks=24`、`attackerStunTicks=32`。
- 成功：来袭攻击被完全抵消（0 伤害）；防方清除弹反动作、获得 `riposteUntilTick = tick + 24`、回复 15 体力（不超上限）；攻方动作取消并陷入 32 tick `parried`。
- 空挥（对方佯攻或无攻击到达）：状态 10 tick 结束后进入 18 tick `parryWhiff`，扣 10 体力。
- 方向错误或不在窗口内按右键：按普通重击处理。

### 5.3 闪避

- 共用动作：`startup=0 / active=14 / recovery=8`（总 22 tick），消耗 16 体力；`iframes = [0, 6]`（7 tick，约 117ms，含激活当 tick）。
- 位移：前 14 tick 按 `easeOutQuad` 移动 `distance=3.0` 米；无移动输入时默认后撤。
- 闪避期间不能格挡/攻击；只可从 `Neutral` 或攻击 `age >= dodgeCancel` 的恢复段启动。

### 5.4 破防（F）

- 共用动作：`startup=11 / active=2 / recovery=22`（总 35 tick），hitTick=11，范围 2.0m、扇形 60°，消耗 16 体力；`parryable=false, blockable=false`，无生命伤害。
- 命中防御态（`canGuard` 或正在弹反）：`GuardBroken` 42 tick、扣 18 体力、后推 0.35m。
- 命中非防御态：`Stagger` 20 tick、扣 18 体力、后推 0.35m。
- 命中闪避无敌帧：`evaded`；命中有效帧攻击：同 tick 同时结算，破防不取消已生效攻击。
- 双方同 tick 互相破防：双方 `gbClash`、各 `Stagger` 20 tick、不扣额外体力。
- 命中弹反状态：因不可弹反，按防御态处理为 `GuardBroken`。
- MVP 不做拆投反制。

### 5.5 佯攻（Q）

- 只对含 `windows.feint` 的攻击有效；在窗口内取消动作，额外消耗 `feintExtraStaminaCost = 8` 体力，进入 `feintRecoveryTicks = 12` 的 `feint` 眩晕（不可格挡）。
- 激活时已支付的体力不返还；对手已进入的弹反状态不会取消，会继续走完并进入空挥后摇。

### 5.6 体力、力竭、硬直与霸体

- 体力消耗：由各 `AbilityDef.cost` 决定；格挡、破防命中、弹反空挥另计。
- 恢复：`staminaRegenPerTick = 22/60`，上次消耗后 `45 tick` 才开始；力竭期间不恢复。
- 力竭：体力到 0 时 `exhaustedUntilTick = tick + 75`；期间不能攻击/闪避/格挡/弹反，移动速度 ×0.6。
- 眩晕优先级：`block/feint = 1`，`parryWhiff/hit/stagger = 2`，`guardBroken/parried = 3`；高优先级覆盖低优先级，同优先级取更晚结束时间。
- 命中硬直：轻击 14、重击 22–28 tick；命中通常取消目标当前动作，除非目标处于 `windows.armor` 霸体窗口（仍吃伤害与状态，但不被打断、不进入 hit stun）。

## 6. 命中检测、护甲与流血

- `inHitShape`：XZ 平面距离 `<= range + bodyRadius`；距离 `<= 0.35m` 直接命中；否则以攻击者朝向 `forward=(sin(yaw), cos(yaw))` 与目标方向夹角 `<= arcDeg/2` 判定。
- 目标吸附（warp）：攻击激活后 `age < warp.ticks` 期间，若锁定目标在 `maxCastDistance` 内且夹角不超过 `maxAngleDeg`，每 tick 朝目标移动，累计位移不超过 `maxMove`，保持 `preferredGap` 间距；每 tick 朝向目标；有效帧开始后不再追踪。
- 命中区域由 `ActionDef.damage.region` 决定。
- 最终伤害：`max(1, round(rawDamage * damageMul * armorMult))`；`rawDamage = ActionDef.damage.amount`。
- 格挡穿透：`guard.chipRatio > 0 && raw > 0` 时 `max(1, round(raw * chipRatio * armorMult))`。

### 6.1 护甲乘数（当前数据）

| 护甲 | 头部 斩/刺/钝 | 躯干 斩/刺/钝 | 手臂 斩/刺/钝 | 腿 斩/刺/钝 |
|---|---|---|---|---|
| 无甲 `unarmored` | 1.25 / 1.20 / 1.15 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| 轻甲/棉甲 `gambeson` | 1.05 / 1.00 / 1.05 | 0.85 / 0.95 / 1.00 | 0.85 / 0.90 / 1.00 | 0.85 / 0.90 / 1.00 |
| 锁甲 `mail` | 0.80 / 0.90 / 0.95 | 0.65 / 0.85 / 0.95 | 0.70 / 0.85 / 0.95 | 0.70 / 0.85 / 0.95 |
| 板甲 `plate` | 0.45 / 0.50 / 0.95 | 0.50 / 0.55 / 1.00 | 0.55 / 0.55 / 1.00 | 0.50 / 0.55 / 1.00 |

### 6.2 流血

- 条件：`bleed.enabled`、伤害类型为 `slash`、命中区域护甲斩击乘数 `>= thresholdSlashMultiplier = 0.85`。
- 当前阈值下：无甲与轻甲触发，锁甲/板甲不触发。
- 参数：`intervalTicks=30`、`pulses=6`、`damagePerStackPerPulse=2`、`maxStacks=3`。
- 再次触发：层数 +1（不超过 3），脉冲次数重置为 6，下次结算延后 30 tick。

## 7. 当前帧数据

所有时长单位为 60Hz tick；`总长 = startup + active + recovery`。默认 `guard`：轻击 `parryable=true, blockable=true, blockStaminaCost=6, chipRatio=0`；重击 `parryable=true, blockable=true, blockStaminaCost=15(锤盾16), chipRatio=0.1`。

### 7.1 长剑 `longsword`

| 动作 / Ability | 前摇 / 有效 / 后摇 = 总长 | 命中 tick | 伤害 | 体力 | 范围 / 弧度 | 硬直 / 格挡硬直 | 击退 / 格挡后推 | 关键窗口 | 吸附 warp |
|---|---|---|---|---|---|---|---|---|---|
| `light_side` | 10 / 3 / 16 = 29 | 10 | 14 斩 躯干 | 10 | 2.35m / 100° | 14 / 8 | 0.25 / 0.15 | 连招 [14,28]，闪避 20，格挡 26 | 3.4m 内，最多 0.9m，间距 1.65，夹角 70°，10 tick |
| `light_top`（突刺） | 9 / 3 / 18 = 30 | 9 | 16 刺 躯干 | 10 | 2.80m / 32° | 14 / 8 | 0.25 / 0.15 | 连招 [13,29]，闪避 20，格挡 28 | 3.6m 内，最多 0.95m，间距 1.95，夹角 65°，9 tick |
| `heavy_side` | 18 / 4 / 26 = 48 | 18 | 26 斩 手臂 | 22 | 2.60m / 160° | 22 / 14 | 0.50 / 0.35 | 佯攻 [4,13]，连招 [34,47]，闪避 34，格挡 44 | 3.8m 内，最多 1.2m，间距 1.75，夹角 70°，18 tick |
| `heavy_top` | 22 / 3 / 28 = 53 | 22 | 30 斩 头部 | 24 | 2.60m / 45° | 26 / 14 | 0.55 / 0.35 | 佯攻 [5,17]，连招 [38,52]，闪避 38，格挡 50 | 3.8m 内，最多 1.2m，间距 1.65，夹角 65°，22 tick |

连招：

- `light_side --light--> light_top`：`startupBonus=2, damageMul=1.0`（需当前架势为 top）
- `light_top --heavy--> heavy_top`：`startupBonus=3, damageMul=1.15`（需 top）
- `heavy_side --light--> light_side`：`startupBonus=2, damageMul=1.05`（需 left/right）

### 7.2 锤盾 `maceshield`

| 动作 / Ability | 前摇 / 有效 / 后摇 = 总长 | 命中 tick | 伤害 | 体力 | 范围 / 弧度 | 硬直 / 格挡硬直 | 击退 / 格挡后推 | 关键窗口 | 吸附 warp |
|---|---|---|---|---|---|---|---|---|---|
| `light_side` | 12 / 3 / 17 = 32 | 12 | 16 钝 躯干 | 11 | 2.20m / 90° | 15 / 8 | 0.30 / 0.15 | 连招 [16,31]，闪避 22，格挡 28 | 3.2m 内，最多 0.85m，间距 1.60，夹角 70°，12 tick |
| `light_top` | 10 / 3 / 18 = 31 | 10 | 15 钝 躯干 | 10 | 2.15m / 35° | 14 / 8 | 0.25 / 0.15 | 连招 [14,30]，闪避 21，格挡 28 | 3.2m 内，最多 0.85m，间距 1.65，夹角 65°，10 tick |
| `heavy_side` | 20 / 4 / 27 = 51 | 20 | 30 钝 腿 | 24 | 2.35m / 160° | 24 / 14 | 0.55 / 0.35 | 佯攻 [5,14]，连招 [36,50]，闪避 36，格挡 46，霸体 [6,22] | 3.5m 内，最多 1.05m，间距 1.70，夹角 70°，20 tick |
| `heavy_top` | 24 / 3 / 29 = 56 | 24 | 34 钝 头 | 26 | 2.35m / 45° | 28 / 14 | 0.60 / 0.35 | 佯攻 [6,18]，连招 [40,55]，闪避 40，格挡 52，霸体 [8,26] | 3.5m 内，最多 1.1m，间距 1.65，夹角 65°，24 tick |

连招：

- `light_side --light--> light_top`：`startupBonus=2, damageMul=1.0`
- `light_top --heavy--> heavy_top`：`startupBonus=3, damageMul=1.1`
- `light_side --heavy--> heavy_side`：`startupBonus=2, damageMul=1.1`

### 7.3 共用动作

| 动作 | 前摇 / 有效 / 后摇 = 总长 | 命中 tick | 体力 | 关键参数 |
|---|---|---|---|---|
| 破防 `common.guard_break` | 11 / 2 / 22 = 35 | 11 | 16 | 范围 2.0m / 60°；不可格挡、不可弹反；体力伤害 18；GuardBroken 42t；Stagger 20t；后推 0.35m |
| 闪避 `common.dodge` | 0 / 14 / 8 = 22 | — | 16 | 位移 3.0m / 14 tick easeOutQuad；无敌帧 [0,6] |
| 弹反 | 状态 10 tick | — | 成功 +15 / 空挥 -10 | 检测命中前 8 tick；空挥恢复 18t；攻方硬直 32t；riposte 24t |

### 7.4 规则集 `DUEL_RULESET`

- 生命 100、体力 100、移动 4.2 m/s、力竭移动 ×0.6；
- 体力恢复 22/s，延迟 45 tick；力竭 75 tick；破防失败硬直 42 tick；
- 佯攻额外 8 体力、佯攻后摇 12 tick；
- 输入缓冲 12 tick；身体半径 0.42m；场地半径 9m；
- 流血：启用，阈值 0.85，间隔 30 tick，6 次脉冲，每层每次 2，最多 3 层。
- `PVE_RULESET` 与 `DUEL_RULESET` 共用同一基础数值；PVE 固定单档口径由 `src/sim/pveProfile.ts` 控制，装备机制通过 `WeaponKitDef.mods` / `ArmorProfile.mods` 合并进 `CombatSim`（伤害倍率、护甲穿透、格挡/削血消耗、弹反窗口与返体、反击窗口伤害、吸血、持续生命回复、闪避无敌帧、移速、体力回复、固定减伤、最大生命/体力）。在线决斗使用准备区所选标准化 T1 流派（长剑/锤盾/长枪/战斧）+ 统一棉甲，不携带 PVE 装备机制。PVE 精英词缀（铁壁/嗜血/迅捷）只调整数值、移速/吸血与 AI 倾向，所有动作前摇、hitTicks 与读招窗口保持不变。

## 8. 已落地代码与测试

- `src/core/vec2.ts`：Vec2 数学、角度/射线辅助。
- `src/data/combatTypes.ts`：正式 schema、输入、状态、事件类型。
- `src/data/commonActions.ts`：破防/闪避动作、默认弹反参数。
- `src/data/weapons/longsword.ts`、`maceShield.ts`、`spear.ts`、`axe.ts`、`crossbow.ts`：四套玩家基础招式 + 敌人专属手弩；`weapons/variants.ts` 派生 T2–T4 分档武器。
- `src/data/armor.ts`、`rulesets.ts`、`gear.ts`、`perks.ts`：护甲乘数、规则集、装备/Perk 内容数据；解锁、熟练度、耐久与配装规则位于 `src/sim/progression.ts`。
- `src/sim/pveEncounters.ts`、`pveEncounterBuilder.ts`、`pveSettlement.ts`、`economy.ts`、`patrol.ts`、`worldClock.ts`：营地/试炼/巡逻轮换/悬赏遭遇定义与精英词缀、纯遭遇构建、跨波继承/奖励/精英战利品/失败回档、绷带补给、昼夜/天气时钟与巡逻状态机；客户端只负责事件适配与表现。
- `src/data/validate.ts`：内容静态校验。
- `src/sim/combatSim.ts`：固定 tick 模拟核心（输入缓冲、动作、弹反、格挡、破防、闪避、连招、流血、同时结算、回合结束）。
- `src/client/combatSession.ts`：本地固定步长战斗循环与 HUD/威胁/回合结束适配，供 `worldMode.ts` 与 `arenaMode.ts` 的训练/在线战斗共用。
- `src/client/encounterUI.ts`、`worldUI.ts`、`arenaTrainingUI.ts`、`arenaOnlineUI.ts`、`arenaHubUI.ts`、`loreUI.ts`、`mapUI.ts`、`noticeUI.ts`、`logicPuzzleUI.ts`、`deadlockPuzzleUI.ts`、`beaconPuzzleUI.ts`、`sevenLawsUI.ts`、`worldAtmosphere.ts`、`lawLandmarks.ts`：世界/遭遇弹窗与 HUD、训练面板与统计、在线结算/连接中断弹窗与 HUD、任务/手稿/地图、七律机关与世界氛围/地标视图。
- `src/client/worldEncounter.ts`、`worldEncounterResult.ts`、`arenaTrainingMode.ts`、`arenaOnlineMode.ts`、`arenaOnlineTransport.ts`、`arenaStage.ts`：PVE 遭遇、训练场与在线对局编排/传输快照模块；`worldMode.ts` 与 `arenaMode.ts` 只保留探索/hub 编排。
- `src/client/save.ts`、`src/online/protocol.ts`、`server/server.ts`：v2 存档信封与迁移、在线协议判别联合与运行时校验、权威房间循环。
- `tests/combat.test.ts`（20 项）、`tests/gear.test.ts`（9 项）、`tests/pveProfile.test.ts`（3 项）、`tests/progression.test.ts`（3 项）、`tests/pveSettlement.test.ts`（7 项）、`tests/pveEncounterBuilder.test.ts`（8 项）、`tests/sevenLaws.test.ts`（5 项）、`tests/worldClock.test.ts`（4 项）、`tests/economy.test.ts`（2 项）、`tests/save.test.ts`（5 项）、`tests/server.test.ts`（4 项）与 `tests/architecture.test.ts`（4 项）：覆盖既有战斗规则、内容校验（含长枪/战斧/手弩招式）、装备/成长机制、巡逻状态机与轮换、遭遇与 AI 配置、精英词缀、悬赏构建、波次 carry/奖励/失败回档、七律四机关、昼夜/天气、绷带补给、存档迁移、在线协议/流派/房间、分层依赖、运行时 `any` 卫生与文件行数预算。

运行命令：

```text
npm run typecheck
npm test
npm run smoke
```

当前结果：TypeScript 严格类型检查通过；全量 90/90 测试通过；`npm run check` 可一次完成类型检查、测试与构建；`npm run smoke` 可自动校验模板并跑真实 UI/战斗/在线/结算流程。

## 9. Demo v1.0 与 Post-MVP 边界

- Demo v1.0 已覆盖：陪练 AI/PVE 输入控制器、四套基础武器与 T2–T4 变体、熟练度/Perk/护甲耐久/绷带、3D 程序化骑士与特效、在线 1v1 四流派协议、可视化编辑器与 PIE、七律完整交互机关、昼夜/天气、PVE 悬赏与经济补给。
- 文档中 P3/P4 明确排除在 Demo v1.0 之外：2v2/锦标赛/外观声望、观战/回放、坐骑/犯罪/第二区域、4v4、共享大世界等。详见 `docs/DemoCompletionPlan.md`。
