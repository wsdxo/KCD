# Web ARPG Demo 规划文档（v1.0 · 已落地 Demo v1.0）

> 日期：2026-12-25
> 工作区：`E:\GameDev\KCD`
> 状态：Demo v1.0 已落地并可试玩——60Hz 战斗核心、程序化 3D 开放世界与角色演出、昼夜/天气、PVE 营地/试炼/巡逻轮换/悬赏与精英词缀、训练场与陪练 AI、在线 1v1 四流派服务器（匹配/房间码/五局三胜/重赛）、完整七律知识机关、经济补给与双层手稿/Codex，以及 React + Three.js 可视化编辑器（World / Combat / Lore / Puzzles / Assets，校验、撤销、导入导出、保存覆盖与 PIE）。运行方式、操作与试玩流程见根目录 `README.md`。
> 说明：本文件记录玩法方向、技术方案、Post-MVP 规划、防重构架构、参考项目、UE 源码参考位置与可视化编辑器规划；战斗实现细节见 `docs/CombatSpec.md`，世界观与 CS 知识玩法见 `docs/WorldLore_CS.md`。当前 Demo v1.0 的纳入/排除范围与验收记录见 `docs/DemoCompletionPlan.md`；P3/P4 仍属于上线后演进规划。

## 1. 项目目标

在工作区 `E:\GameDev\KCD` 下实现一个 Web 端 3D ARPG 游戏 Demo，包含：

- **PVE 开放世界**：参考《天国：拯救 2》的中世纪写实氛围、体力/护甲/受伤/多敌压力与开放世界探索，但第一版做“微型开放世界”，不做完整开放世界 RPG。
- **PVP 决斗**：参考《荣耀战魂》的锁定 1v1、三向架势、轻/重击、格挡/弹反/破防/佯攻/闪避与心理博弈。
- **大世界中的竞技场**：竞技场是 PVE 大世界里的一个地点；进入后加载独立竞技场场景，可选择“训练场”或“匹配决斗”。
- **训练场**：本地可直接与静态木桩和 AI 陪练假人对战，使用 PVP 标准规则。
- **可视化编辑器**：不是只做一个能玩的网页，还要有用于编辑战斗动作、世界、AI/任务、资产数据的可视化编辑器，并提供 PIE（Play In Editor）预览、校验与构建。
- **无美术资产的实现路线**：单人开发、不依赖外部美术资源，采用程序化角色/场景/贴图/音效 + 风格化低多边形中世纪视觉方向。
- **世界观与 CS 知识玩法**：表层中世纪边陲 + 隐藏的「世界织机」；以「七印之律」对应计算机组成原理、操作系统、计算机网络、数据结构与算法、机器学习、强化学习、大语言模型；通过双层物品文本（世界内手稿 + 学士批注/Codex）与可交互知识机关呈现。
- **可演进的架构**：在 MVP 阶段就预留后续玩法的数据模型与系统接缝（Mini-GAS、事件/触发、世界状态、Effect/Perk、任务/对话、匹配主机抽象、回放日志），避免后续加功能时需要大幅重构。

### 1.1 当前用户已确认的方向

- PVE 要做成开放世界模式。
- PVP 玩法参考《荣耀战魂》，除匹配外还要有训练场，能与 AI 假人对战。
- 竞技场位于 PVE 大世界内，进入后开始匹配或进入假人训练场。
- 项目参考前面两个项目：
  - `E:\GameDev\JM\几猫国产3A大作_V1.html`
  - `E:\GameDev\JM\SakuraBlade`
- 单人开发，没有美术能力，主要依靠技术实现与程序化内容。
- 世界观采用“表层中世纪 + 隐藏世界织机”；主角为归序者；七律 = 时序/调度/传递/索引/归纳/试炼/言灵。
- 主线放 2–3 个需理解才能通过的知识机关；MVP 先做钟楼符文闸（逻辑门）、七锁回廊（死锁）、烽火十二律（可靠传输）。
- LLM 机关采用离线确定性模拟，不依赖在线 LLM API。

### 1.2 当前建议的 Demo 边界

| 项目 | 当前建议 |
|---|---|
| 视角 | 第三人称越肩锁定；开放世界探索时自由环视，进入战斗后锁定目标 |
| 美术 | 风格化低多边形中世纪；全员戴头盔/面甲，用轮廓、配色、纹章、披风和武器区分角色 |
| PVE 世界尺度 | 约 400–600 米见方的微型开放世界，5 个左右 POI，15–30 分钟可体验内容 |
| PVP 规模 | 只做 1v1 决斗，五局三胜；不做 4v4、占点、排位、装备成长 |
| 在线架构 | 在线 PVP 使用独立 Node WebSocket 服务器；开放世界 PVE 为本地单机实例 |
| 竞技场 | 大世界中的真实地点；实现上进入时加载独立场景实例，与 PVE 世界解耦 |
| 编辑器 | 本地开发工具（`npm run editor`），独立于游戏发布包；游戏可继续打包为单 HTML |
| 知识玩法 | 七律世界观；物品双层文本（手稿 + 学士批注/Codex）；三层提示；MVP 三谜题（逻辑门 / 死锁 / ARQ）；主线知识门 2–3 个 |
| 扩展原则 | 先用同一张地图和同一套 `sim` 做深度扩展；竞技场 PVE 试炼作为 PVE/PVP 桥梁；跨模式成长以声望、金币、外观为主 |
| V1 明确不做 | 马匹/骑战、开锁、炼金、潜行扒窃、商店经济、复杂对话树、多人在线共享大世界、排位/账号系统 |

> “V1 明确不做”指第一版不实现对应玩法和 UI，不代表架构上封死；第 3.4 节会为这些后续方向预留数据与接口接缝。

## 2. 核心玩法设计

### 2.1 共享战斗内核

PVE 和 PVP 共用同一套确定性战斗模拟，只切换规则集、装备数值与驱动方式。

> 已确认的正式 schema、帧数据表、判定顺序与测试映射见 `docs/CombatSpec.md`（v1.0，2026-12-23 确认）。本节为概要，数值与实现细节以 `src/data/` 数据表与 CombatSpec 为准。
>
> 已确认要点：60Hz 规范逻辑 tick、输入/快照 30Hz 批量收发；右键平时重击、在敌方命中前 8 tick 内且方向匹配时拦截为弹反；架势匹配被动格挡；闪避只能从 Neutral 或攻击恢复段 `dodgeCancel` 启动；命中区域由招式定义；简化破防（不可格挡/不可弹反、不造成生命伤害、无拆投）；PVP 100 生命/100 体力标准化、无随机暴击与 PVE 词条；MVP 两把武器（长剑、锤盾）各 4 条攻击时间轴 + 共用破防/闪避/弹反 + 每把 3 条连招。

#### 架势与攻击方向

- 三个防御/攻击架势：**左、上、右**。
- 每个方向有两种攻击：
  - 左/右轻击：快速横斩；
  - 左/右重击：蓄力大范围横扫，PVE 中可扫到多个敌人；
  - 上轻击：**突刺**，速度快、消耗低，对锁甲/板甲有更高穿透；
  - 上重击：**劈砍**，前摇长、伤害和破防值高。
- 逻辑层使用统一的 L/T/R 方向标签，动画层根据武器和对手镜像播放对应姿态。

#### 动作克制关系（建议）

| 动作 | 作用 | 主要被什么克制 |
|---|---|---|
| 轻击 | 快、低耗，惩罚重击和破防起手 | 格挡、弹反、闪避 |
| 重击 | 伤害高、削体力多、侧向可横扫 | 弹反、闪避、轻击抢招 |
| 破防 | 无视普通格挡，打空格挡/造成大硬直 | 轻击打断、闪避、反破防 |
| 弹反 / 大师反击 | 架势方向正确且在短窗口内触发，反制轻/重击 | 佯攻、破防、空挥 |
| 闪避 | 短无敌帧，重置距离 | 延迟重击、追击、破防压制 |
| 佯攻 | 重击前摇中取消，骗对手弹反 | 消耗体力，被快攻惩罚 |

#### 动作时间轴

每个动作以数据定义：

- `startup` 前摇、`active` 有效帧、`recovery` 后摇；
- 可取消窗口、佯攻窗口、连招衔接窗口；
- 体力消耗、硬直/削韧、伤害倍率、击退；
- 可格挡/可弹反/不可格挡属性；
- 命中形状（扇形/直线/圆形）、范围、方向；
- 突进距离/时间曲线、目标吸附（Motion Warping）参数；
- Cue 事件（命中、挥砍声、格挡音、粒子、镜头震动）。

逻辑与动画共用同一组时序数据，避免“动画看着打到了但判定没到”。

#### 资源与伤害

- **体力**：当前数据为轻击 10–11、重击 22–26、破防 16、闪避 16（详见 CombatSpec 帧表）；格挡消耗体力；体力耗尽进入 1.25 秒力竭，架势被打崩、无法格挡并承受额外伤害。
- **生命**：建议 100 基准；PVP 标准化，无随机暴击；PVE 可带小幅随机/装备差异。
- **护甲与部位**：头、躯干、手臂、腿四个命中区域；不同护甲对斩击（Slash）/穿刺（Pierce）/钝击（Blunt）有不同减免。
- **伤害类型**：
  - 斩击：对无甲/轻甲造成流血；
  - 穿刺：克制锁甲/部分护甲；
  - 钝击：克制重甲并额外削体力/硬直。
- **连招**：每个武器提供 2–3 条简单连招；在窗口内按正确方向接下一击会缩短后摇、提高终结伤害；连错或超时回到普通攻击。
- **输入缓冲**：按键保留 150–250ms 缓冲，避免吞输入。

#### 建议操作方案

- `WASD` 移动，`Shift` 冲刺；
- 鼠标移动 / 手柄右摇杆切换左/上/右架势；
- `Tab` 锁定或切换目标；
- 鼠标左键轻击；右键平时重击，敌方命中前 8 tick 内且方向匹配时自动触发弹反；
- `F` 破防，`Q` 佯攻，`空格` 闪避；
- 架势方向正确时被动格挡；闪避只能从 Neutral 或攻击恢复段 `dodgeCancel` 启动；
- 最终键位在原型阶段通过 PIE 手感验证后确定。

#### 武器原型（第一版建议 2 种）

- **长剑**：均衡型；突刺、劈砍、标准连招、弹反。
- **锤盾**：重甲型；盾击破防、钝击克甲、较慢但削体力强。

PVE 敌人复用同一套骨架、动作数据与规则，只改变 AI、护甲和武器参数。

### 2.2 PVE 开放世界

#### 世界范围与 POI

第一版做约 400–600 米见方的微型开放世界，包含：

1. **边陲村庄/旅店**：起点、告示板、篝火存档点、装备架；钟楼地窖有“符文闸”（时序之律入门机关）与《钟楼地窖的接线手记》。
2. **森林土匪营地**：多敌战斗；清理后标记为已清剿并写入存档。
3. **废弃礼拜堂/七印修道院**：精英敌人、宝箱、七锁回廊（调度之律/死锁机关）；侧室预留索引书库与回声神谕。
4. **河谷/林间道路与山脊烽火台**：巡逻敌人、商路环境叙事、烽火十二律（传递之律机关）。
5. **旧竞技场 / 鉴律场**：PVP 入口与训练场入口；训练假人在世界观中称“习律傀儡”。

#### 主线任务“比武资格”

作为把 PVE 大世界、七律知识与竞技场串起来的首个任务（世界观内亦称“鉴律令”）：

1. 在村庄告示板接取任务；
2. 清剿土匪营地，取回被夺的「鉴律令」；
3. 前往废弃修道院，通过七锁回廊取得修会盖印；
4. 到旧竞技场向执事出示鉴律令，解锁训练场与匹配决斗；
5. 完成后回到大世界继续探索、解烽火机关或进入决斗。

可选知识支线：村庄钟楼地窖符文闸（获得 Codex 与时序之律奖励）；河谷烽火台烽火十二律（恢复商路/烽火通讯）；后续开放索引书库、观星台与多舌圣堂。

#### 敌人与 AI

- 剑士：均衡近战，会格挡、偶尔弹反；
- 盾卫：擅长格挡、盾击破防，重甲；
- 弩手：中距离瞄准射击，需要玩家逼近或利用遮挡；
- 队长：重击、破防、范围横扫，血量过半进入二阶段。

群体战斗原则：

- 使用攻击令牌，同一时刻最多 1–2 个敌人进攻，其余绕侧/等待，保证可读性；
- 屏幕外用方向提示显示来袭攻击；
- 敌人驻守营地、巡逻、带感知范围，超出追击半径回巢；
- 只有玩家附近活跃 chunk 的 AI 全速运行，远处对象降低更新频率（参考 SignificanceManager）。

#### 开放世界必须有

- 分块地形（建议 48–64 米一个 chunk，视距约 100–140 米）；
- 程序化地形/植被 + 数据表配置 POI/道路；
- 探索与战斗双镜头；
- 营地/巡逻/回巢 AI；
- 任务与告示板、篝火、宝箱、竞技场执事等交互点；
- 知识机关与 Lore/Codex：MVP 实装符文闸、七锁回廊、烽火十二律；双层文本（手稿 + 学士批注）；三层提示；
- 基础装备：两把武器、轻/中/重护甲、绷带；
- 存档：世界种子 + 玩家位置/装备/任务标志/已清营地/已开宝箱/已解谜题/已读文档/Codex 解锁/提示等级的增量数据，使用 IndexedDB 或 localStorage，支持导出 JSON；
- 简单昼夜与天气氛围；
- 竞技场进入/退出、场景卸载与预加载；
- 死亡/重生/读档流程。

#### 第一版明确不做

- 马匹与骑乘战斗；
- 开锁、炼金、潜行扒窃、犯罪/声望；
- 商店经济、复杂对话树、NPC 完整日程；
- 大型城镇、房屋系统、手工支线量产；
- 多人共享开放世界。

### 2.3 竞技场、训练场与 PVP

#### 整体流转

```mermaid
flowchart TD
  W["开放世界 PVE 本地实例 / 分块流式加载 / 本地存档"] -->|"走到竞技场入口并交互"| H["竞技场准备区 / 独立场景实例 / 暂停并暂存大世界"]
  H --> TR["训练场 本地 60Hz / 木桩 + 陪练 AI / 使用决斗规则"]
  H --> Q["匹配队列 / WebSocket"]
  Q -->|"匹配成功"| D["在线决斗 / 服务端 60Hz 逻辑 + 30Hz 快照 / 共享 sim 模块"]
  TR --> H
  D -->|"结算或返回"| H
  H -->|"离开竞技场"| W
```

#### 为什么竞技场在大世界里，但加载独立场景

- 玩家体验上：竞技场是大世界地图上的真实地标，有入口、执事、准备区。
- 技术上：进入时暂停/暂存大世界，卸载当前 chunk，加载固定对称的竞技场场景；离开时回到门口并恢复大世界。
- 好处：PVP 公平、场景固定、资源预算集中、不需要同步开放世界、训练场和在线决斗复用同一场景。
- 不做“大厅里可见其他真人玩家”的共享 Hub；第一版只有匹配成功后对手进入同一决斗实例。

#### 训练场

1. **静态测试木桩**：
   - 无限生命、可选无甲/锁甲/板甲；
   - 可选择命中头/躯干/四肢测试；
   - 显示伤害数字、伤害类型、流血/破甲/削体力、DPS 统计。
2. **AI 陪练假人**：
   - 与在线 PVP 使用完全相同的规则、动作与数值，不作弊；
   - 难度：新手 / 熟练 / 大师；
   - 可调参数：进攻频率、格挡率、弹反率、破防使用率、佯攻频率；
   - 无限血量/体力开关、重置站位/回满状态快捷键；
   - 弹反窗口反馈：完美/良好/失败，帮助玩家学习时机；
   - 本地 60Hz 运行，不依赖网络；训练场解锁全部武器。

#### 匹配决斗

- 竞技场准备区与执事交互：`训练场 / 匹配决斗 / 离开`。
- 第一版：1v1 决斗，五局三胜；匿名快速匹配 + 房间码邀请；不登录账号、不做排位/排行榜；单区域服务器。
- 流程：匹配 → 双端进入同一竞技场实例 → 倒计时 → 回合 → 结算 → 再来一局/返回准备区 → 离开回到大世界门口。
- 断线/超时/取消匹配/平局在协议层明确处理。
- 奖励第一版只做记录；若未来给大世界货币/称号，由服务器签发结果凭证，避免信任客户端。

#### 在线同步方案

- `sim` 为纯 TypeScript 模块，浏览器与 Node 服务器共用，不依赖 Three.js。
- 服务器权威 60Hz 逻辑模拟（输入与快照按 30Hz 批量收发），处理所有参与者的位置、架势、动作帧、体力、生命、回合。
- 客户端本地 60Hz 预测自己的输入与动作时间线；对手使用快照插值；收到服务器快照后校正并平滑回拉。
- 弹反、格挡、破防、命中判定全部以服务器为准；输入带 1–2 tick 缓冲；界面显示延迟与输入延迟。
- PVE 本地使用固定 60Hz 步长累加；训练场本地 60Hz；在线服务器内部 60Hz 逻辑、输入/快照 30Hz、客户端 60Hz 渲染与预测。

### 2.4 后续玩法路线（Post-MVP）

#### 最小可玩闭环的定义

按本文规划，M0–M3 完成且基础匹配可用后，最小可玩闭环是：

```text
大世界探索/接任务 → 准备装备 → 清营地或进竞技场训练/匹配 → 获得装备/结算 → 挑战更高难度
```

这个闭环足以验证项目，但会有三个短板：**战斗重复度、开放世界的目的性、长期追求不足**。后续功能必须至少加强其中一项，否则只是增加与核心无关的内容。

#### 扩展原则

- **先深度后广度**：优先复用同一张地图、同一套 `sim`、同一套动作与 AI 框架增加变体，再考虑新区、新大模式。
- **规则统一**：PVE 与 PVP 共用动作、命中、体力、护甲骨架，只切换 `pve` / `duel` 规则集。
- **PVP 公平隔离**：PVE 装备、专精、词条不进入 PVP 数值；PVP 成长只给外观、称号、战旗、声望。
- **功能可编辑、可验证**：每个新系统都要能接入内容 schema、编辑器与无头测试，不写一次性硬编码逻辑。
- **小游戏克制**：撬锁、炼金、锻造等独立小游戏最多挑选 1–2 个，且必须反哺战斗、探索或竞技场。

#### P1：战斗与装备纵深（最高优先）

| 功能 | 参考 | 具体设计 | 复用 / 新增系统 |
|---|---|---|---|
| 第 3、4 套武器原型 | 《荣耀战魂》《天国拯救2》 | 长柄（距离控制/横扫/突刺）、轻装刺客（快速连段/闪避攻击/流血），或大斧/双手锤（霸体、重击破防）。每套只给 1 个专属机制，其余共用三向内核 | 复用动作时间轴、姿态、命中判定；新增 Moveset/专属动作与编辑器数据 |
| 武器熟练度与专精 Perk | 《天国拯救2》 | 用武器战斗获得熟练度；每把武器 2–3 条 Perk 分支（弹反窗口、连招终结、流血、体力效率、破防强化）；PVE 生效，PVP 使用标准化预设 | Mini-GAS 的 Effect、条件、属性修饰；Perk 编辑器 |
| 护甲/装备纵深 | 《天国拯救2》 | 轻甲/锁甲/板甲/布甲差异；耐久与修理；磨刀；流血、绷带、放血；装备词条与稀有度 | Inventory/Equipment 容器 + Effect/Modifier；铁匠与掉落表 |
| 敌人变体与精英词缀 | 两作 | 重甲盾卫、长柄兵、双持/精锐弩手、队长变体、夜间强化、精英词缀；“复仇/血怒”式群战反击资源 | StateTree/Consideration + Loot；Combatant 配置表 |
| 竞技场 PVE 试炼 | 连接两作的桥梁 | AI 冠军车轮战、限时决斗、词缀挑战（更快/更重/更多破防） | 复用竞技场、AI、奖励；ArenaTrial 规则数据 |
| 训练场进阶科目 | 《荣耀战魂》 | 弹反练习、破防反制、佯攻识别、连招挑战；AI 参数预设；帧数据/弹反窗口显示；最近一回合回放 | 训练场、陪练 AI、输入日志回放 |
| 战技 / Feats（PVE 优先） | 《荣耀战魂》 | 2 个主动战技 + 若干被动（回春、震击、破甲、战吼）；PVP 1v1 默认关闭或使用统一预设 | Mini-GAS Ability/Cooldown/Cue |

#### P2：世界生态与经济闭环

| 功能 | 参考 | 具体设计 | 复用 / 新增系统 |
|---|---|---|---|
| 城镇服务与经济 | 《天国拯救2》 | 旅店（休息/存档/传闻）、铁匠（修理/打造）、商人（卖战利品/买绷带）、酒馆、金币 | `ShopDef`、`ShopService`、SmartObjects、通用交易 UI |
| 悬赏板与支线任务 | 《天国拯救2》 | 清营地、取回失物、调查、护送、击杀队长；2–3 条支线链 | Quest 图 + `WorldState` 标志 + 奖励表 |
| NPC 日程与巡逻/昼夜 | 《天国拯救2》 | 白天村庄活动、夜间营地/巡逻；NPC 按时间表在 POI 间移动；远处降频 | StateTree + 日程表 + SignificanceManager 分层 Tick |
| 动态遭遇 | 《天国拯救2》 | 路遇劫匪、商人求救、巡逻队冲突、逃兵、夜间狼群等 | Encounter Director + 活跃 chunk 事件表 |
| 对话检定与多解任务 | 《天国拯救2》 | 简单对话面板 + 1–2 个选择；口才/金币/物品/战斗/潜行多种解决方式 | Dialogue 图 + Condition/Action VM + GameplayTags |
| 潜行轻量版 | 《天国拯救2》 | 蹲伏、可见度/噪音、警戒/搜索、背刺/安静解决；不做完整犯罪系统 | 感知模块、StateTree、交互点 |
| 玩家远程：弓/弩 | 《天国拯救2》 | 瞄准、蓄力、箭矢下坠、弹药；一箭开战/制造硬直 | 新动作、弹道、Projectile、输入上下文 |
| 生活技能小游戏（最多 1–2 个） | 《天国拯救2》 | 撬锁开宝箱、炼金做药、锻造/修理；先选一个验证是否合适 | 独立小游戏 UI + SmartObject + 产出表 |
| 坐骑与旅行 | 《天国拯救2》 | 马匹/驿站/道路快速旅行；骑乘战斗不强制做 | 新移动控制器、流送加速、世界地图 UI |
| 犯罪、声望与守卫 | 《天国拯救2》 | 通缉、守卫追捕、罚款、阵营声望 | WorldState 服务 + 事件订阅 + NPC 日程/AI |
| 第二区域/生态 | 《天国拯救2》 | 新村落、森林、修道院等区域；先验证留存再扩 | 世界布局数据、新 biome/POI 预制体、任务链 |

#### P3：竞技场长期目标与社交

| 功能 | 参考 | 具体设计 | 复用 / 新增系统 |
|---|---|---|---|
| 外观与竞技场声望 | 两作 | 纹章、披风、武器涂装、头盔装饰、称号、战旗；可由 PVE 掉落、竞技场试炼与 PVP 共同产出；PVP 无属性 | Cosmetic 资产 + Arena Reputation + 存档 |
| 观战与回放 | 《荣耀战魂》 | 使用确定性 `sim` 的命令日志回放最近对局/回合；观战使用延迟快照 | Command Log、Replay 格式、观战接口 |
| PVE 冠军试炼/竞技场剧情 | 原创桥梁 | 竞技场冠军阶梯、限时试炼、带词缀的冠军战；奖励声望/金币/外观 | ArenaTrial + AI 预设 + 奖励表 |
| 2v2 乱斗 / 自定义房间 | 《荣耀战魂》 | 两人组队、房间码、队伍同步、禁止友伤/统一规则 | `MatchHost` 多参与者模型、房间协议 |
| 非排位锦标赛 / 天梯 | 《荣耀战魂》 | 4/8 人淘汰赛、账号、MMR、赛季奖励；公开运营后再做 | 账号服务、匹配队列扩展、结果凭证 |
| 4v4 占领/兵线模式 | 《荣耀战魂》 | 小兵、占点、复活、团队技能、地图目标 | 最后考虑；网络、AI、内容成本极高，单人阶段不做 |

#### P4：规模化与谨慎项

- 马匹、犯罪/声望、第二区域、合作 PVE、4v4、赛季内容，只有在核心留存与完成度达标后再做。
- 不做：完整开放世界 MMO、共享大世界、十套以上英雄的长期平衡、完整生存条（饥饿/口渴/睡眠）、多套复杂制作小游戏同时上线。
- 每个阶段验收标准：新增功能至少连接“战斗/探索/竞技场/成长”中的两条链路，并能通过编辑器编辑、无头测试与性能预算。

#### 推荐落地顺序

1. **P1 战斗与装备纵深**（对应 M5）：第 3/4 套武器、Perk/熟练度、护甲与状态、敌人变体、竞技场试炼、训练进阶。
2. **P2 世界生态与经济**（对应 M6）：城镇服务/经济、悬赏板、NPC 日程/动态遭遇、对话检定/支线，再视资源选一个 KCD2 小系统（潜行、弓弩或撬锁）。
3. **P3 竞技场长期目标**（对应 M7）：外观/声望、观战/回放、2v2 自定义房间、锦标赛；公开运营后再评估账号与 MMR。
4. **P4 规模化**（对应 M8）：马匹、犯罪/声望、第二区域；4v4 占领模式最后评估或放弃。

#### 七律知识线（世界观与玩法结合）

- **M1–M2（MVP）**：钟楼符文闸（时序/逻辑门）、七锁回廊（调度/死锁）、烽火十二律（传递/ARQ）；双层物品文本、Codex、三层提示；主线“比武资格·鉴律令”串联村庄、营地、修道院与竞技场。
- **M5 起**：大索引书库（二分查找、链表指针、商路最短路）与服务商路/烽火进阶。
- **M6 起**：观星台 ML（训鹰辨药）、习律傀儡 RL（奖励塑形/Q-learning，与训练场 AI 参数面板统一）、多舌圣堂 LLM（离线上文/证据选择/幻觉核验）。
- **M7–M8**：七律试炼主线与真结局；知识门主线控制在 2–3 个，其余为支线与困难试炼。

## 3. 技术架构

### 3.1 技术栈

- TypeScript + Vite 或 esbuild + Three.js r180（WebGL2 优先）。
- 不使用外部物理引擎：命中判定使用解析几何（XZ 距离、方向夹角、刃段/胶囊近似检测），确定性、轻量，便于服务器复用。
- WebAudio 程序化合成音效与配乐，不依赖音频文件。
- 游戏运行时框架无关（Three.js + 原生 DOM/TS）；编辑器使用 React。
- 离线模式输出单 HTML；在线模式为单 HTML 客户端 + Node WebSocket 服务器；编辑器本地运行。

### 3.2 模块划分（建议）

```text
src/
  core/          固定步长、事件总线/领域事件、数学、RNG、ID/注册表、GameplayTags、端口接口
  sim/           纯 TS 战斗模拟：角色、动作/技能、命中、属性/Effect、规则集、回合
  data/          内容类型、schema、校验、迁移、内容仓库（MVP 后扩展点）
  lore/          概念、手稿、Codex、引用校验与 LoreProgress（世界观知识层）
  puzzles/       确定性谜题定义、模拟器与校验器（逻辑门/死锁/ARQ，后续 ML/RL/LLM）
  services/      世界状态、物品/装备、经济/商店、任务/对话、遭遇、成长、存档
  world/         地形、分块、POI 预制体、交互点、导航、生成
  ai/            状态树/考虑因素、感知、黑灰板、攻击令牌、寻路
  render/        Three.js 场景、程序化角色、姿态、特效、后处理、天气
  audio/         程序化音效、配乐、Cue 映射
  ui/            HUD、菜单、训练场设置、结算、通用列表/确认/交易面板
  game/          模式管理、开放世界控制器、PIE/MatchHost 适配
  net/           协议、预测/校正、在线匹配客户端、回放/观战通道
  editor/        本地可视化编辑器（独立入口）
content/         编辑器读写的文本内容（JSON/TS；含 lore/、puzzles/）
server/          本地编辑器 API + 在线匹配/决斗服务器
docs/            规划与设计文档
```

### 3.3 模拟与渲染分离

- `sim` 不 import Three.js、不碰 DOM，可在浏览器、Node 测试和服务器中运行。
- 动作状态按 tick 计数（帧数据），渲染层只读取快照并插值。
- 两套规则集：
  - `pve`：装备、护甲、流血、种子随机、60Hz 本地；
  - `duel`：标准化数值、无随机暴击、60Hz 服务端逻辑（30Hz 输入/快照）/ 本地训练 60Hz。
- 战斗反馈通过 Cue/事件解耦：命中、格挡、弹反、破防、流血触发粒子、刀光、镜头震动、音效、后期参数。

### 3.4 为后续功能预留的架构（防大重构）

目标：MVP 只实现最小玩法子集，但提前把“会随内容量增长的轴”抽出来，使后续加武器、Perk、状态、敌人、经济、任务、2v2 或试炼时主要增加数据和模块，而不是重写核心。

#### 3.4.1 核心原则

- **数据驱动 + 稳定 ID**：内容差异优先通过定义、标签、Effect、状态树、事件表表达，不在核心 update 中不断加 `switch` 或特判。
- **三层边界**：
  - `sim` 只依赖 `core` 与只读内容定义，负责确定性战斗/规则；
  - `game / services` 负责世界状态、模式流程、任务、经济与编排；
  - `render / audio / ui / net / editor` 是外围适配器，接收快照、意图或 Cue，不反向修改玩法状态。
- **事件驱动而非深层调用**：战斗与系统通过稳定的领域事件/触发扩展点交互，避免战斗函数直接调用 UI、任务、成就或存档。
- **Now vs Later**：MVP 只搭接缝和最小实现；后续加内容不改骨架，也不提前实现用不上的功能。

#### 3.4.2 必须从 MVP 就存在的扩展接缝

| 接缝 | MVP 的最小实现 | 后续可直接扩展 | 避免的重构 |
|---|---|---|---|
| 稳定 ID 与注册表 | `Registry<T>`；`weapon.longsword`、`action.longsword.top_light`、`effect.bleed`、`quest.arena_qualification` 等 ID 引用；加载时校验引用 | 新武器、Perk、状态、掉落、任务、商店项、竞技场试炼作为内容注册 | 避免在代码里散落字符串与文件名 |
| Mini-GAS 属性 / Effect / 标签 | 属性 Base/Current；EffectDef 修饰器、持续时间、堆叠、周期、标签、Cue；MVP 的体力、护甲、流血已走这套 | Perk、装备词条、磨损/磨刀、食物/药水、Buff/Debuff、战技冷却只需加数据 | 避免以后重写伤害、状态与属性计算 |
| 统一 Ability / Action / Moveset | `AbilityDef` 包装 `ActionDef`（帧数据、取消/佯攻窗口、消耗、冷却、条件、Cue）；`MovesetDef` 引用一组 Ability | 新武器专属招式、盾击、战技、Feats、连招分支、处决动作作为定义 | 避免 `Player.update` 随技能数量不断膨胀 |
| 领域事件 / 触发 | 类型化事件：`damage.dealt`、`actor.killed`、`action.parried`、`dash.ended`、`interact.used`、`item.acquired`、`region.entered`、`quest.event` | Perk、任务、悬赏、犯罪/声望、成就、教学、动态遭遇订阅事件 | 避免在 `deal()/hurt()` 里堆 `if (flag)` |
| 组件组合的 Actor | `Fighter`、`StatusSet`、`Inventory`、`Equipment`、`AIState`、`Interactable`、`Appearance`；实体 = ID + 组件映射（普通对象即可，不引入完整 ECS） | 商贩、动物、弓箭手、弩手、可破坏物、坐骑等自由组合组件 | 避免每种 NPC/敌人复制一个类 |
| 世界状态 `WorldState` | 任务标志、已清营地、已开宝箱、金币、时间、已发现 POI 统一存于可序列化状态；带版本号与增量保存 | 经济、声望、犯罪、NPC 日程、动态遭遇、DLC 区域在同一状态上扩展 | 避免字段散落在各路 localStorage 与存档重写 |
| 物品 / 装备 / 掉落 | `ItemDef`、槽位、稀有度、词条、`Inventory`、`Equipment`、掉落表；`WeaponDef` 引用 `MovesetDef` | 商店、打造/修理、耐久、消耗品、宝箱、任务奖励复用同一物品实例 | 避免把武器/护甲写死在玩家结构里 |
| 任务 / 对话 / 遭遇 VM | 统一的 `Trigger → Conditions → Actions` 节点或事件表；MVP 的“比武资格”任务就用它执行 | 支线、对话选择、悬赏、竞技场试炼、动态遭遇、教学中加入新节点类型与数据 | 避免每加一个任务就写一段脚本或 if |
| 统一 AI 运行时 | `StateTreeDef` + Consideration 打分 + Perception + Blackboard；强盗、队长、决斗 AI、陪练 AI 共用解释器，只换 Profile | 新兵种、冠军、NPC 日程、动物、弓箭手占位与技能选择 | 避免每类 AI 各写一套状态机 |
| MatchHost 抽象与多参与者模型 | `MatchHost` 接口：本地 loop / 服务端房间两种实现；`MatchConfig { mode, ruleset, participants[], arenaId, seed }`；客户端与服务器逻辑不写死“恰好两人” | 训练场、1v1、PVE 试炼、未来 2v2、锦标赛、观战只需要新配置/房间容量 | 避免以后为 2v2 重写整个决斗流程与协议 |
| 命令日志 / 回放 | `sim` 接收每 tick 输入；记录 seed + 输入日志即可重放；MVP 用于 `?demo=1`、测试、训练场复盘 | 观战、回放、精彩回合、反作弊校验、教程演示 | 避免后期另造一套录像系统 |
| 存档版本迁移 | `SaveEnvelope { version, worldState, profile, inventory, ... }`；迁移函数按版本递进执行 | 每加系统只加字段与迁移，不丢旧存档 | 避免加功能就清档或重写存档结构 |
| 内容 / 编辑器扩展注册表 | 每种内容类型注册 Schema、Inspector、校验规则、渲染/预览器；新增类型不改编辑器核心 | Perk、商店、对话、日程、竞技场规则、锦标赛等直接新增内容类型 | 避免编辑器每加字段就改一堆表单代码 |
| 世界观 / 知识谜题接缝 | `ConceptDef / LoreDoc / CodexEntry / LoreState` 与 `PuzzleDef` 联合类型；谜题模拟器为纯 TS 确定性函数；`solvedPuzzles / codexUnlocked / hintLevels` 进入 `WorldState` | 新概念、手稿、Codex、谜题类型只需注册内容类型；ML/RL/LLM 模拟器按同一接口扩展；Lore 与任务/奖励通过 ID 和领域事件连接 | 避免把知识玩法写成散落脚本或硬编码问答 |

#### 3.4.3 模块依赖方向

```text
UI / Render / Audio / Net / Editor
        ↓ 只读快照、意图、Cue、内容读写接口
Game / Services（模式、世界状态、任务、经济、存档、MatchHost 编排）
        ↓ 命令 / 查询 / 事件
Sim（纯 TS：战斗、动作、属性/Effect、命中、规则集）
        ↑ 只读引用
Content Defs（Schema 校验后的武器、动作、Effect、敌人、AI、任务数据）
```

硬约束：

- `sim` 不 import Three.js、DOM、React、WebAudio、WebSocket；
- `render / audio / ui / net / editor` 不直接改 `sim` 内部对象，只发意图或订阅快照/事件；
- PVE 专属数值、Perk、装备词条不得进入 `duel` 规则集；
- 内容引用一律走 ID 与注册表，不在运行时拼文件路径。

#### 3.4.4 示意数据结构（非最终 schema）

```ts
interface EffectDef {
  id: EffectId; durationTicks?: number; stacking: 'refresh' | 'stack' | 'ignore';
  modifiers: AttributeModifier[]; periodic?: { everyTicks: number; action: EffectAction };
  tags: GameplayTag[]; cues: CueId[];
}

interface AbilityDef {
  id: AbilityId; action: ActionId; cost?: ResourceCost; cooldownTicks?: number;
  tags: GameplayTag[]; blockedByTags?: GameplayTag[]; cancelTags?: GameplayTag[];
  requirements?: Condition[]; cues: CueId[];
}

interface CombatantDef {
  id: CombatantId; model: ModelId; moveset: MovesetId;
  attributes: Record<AttributeId, number>; armorProfile: ArmorProfileId;
  appearance: AppearanceId; aiProfile?: AiProfileId;
}

interface MatchConfig {
  mode: 'duel' | 'training' | 'trial' | 'brawl';
  ruleset: RulesetId; participants: ParticipantSpec[]; arenaId: ArenaId; seed: number;
}

interface DomainEvent {
  type: EventType; tick: number; source: EntityId; target?: EntityId; data?: Record<string, unknown>;
}
```

#### 3.4.5 现在建接缝，但不要提前做功能

| 现在（M0–M4）就要有 | 后续再做（P1–P4） |
|---|---|
| 稳定 ID/注册表、Mini-GAS 属性+Effect、Ability/Moveset、核心领域事件、WorldState 外壳与存档版本、`MatchHost` 接口与参与者数组、命令日志、Schema/校验、最小 StateTree 解释器、Lore/Codex/Puzzle 内容类型与 MVP 三谜题校验器 | 第 3/4 套武器、Perk/熟练度、护甲耐久/词条、经济/商店、NPC 日程、对话/多解任务、潜行/弓弩、坐骑、犯罪/声望、2v2/锦标赛、4v4；索引/归纳/试炼/言灵完整机关与真结局 |

#### 3.4.6 MVP 阶段必须避免的捷径

- 不在 `Player` / `Enemy` 里直接堆武器分支、祝福 flag 或特殊状态判断；属性与行为走 Effect / Modifier / Ability。
- 战斗代码不直接调用 UI、后期、镜头震动或 WebAudio；统一发 Cue / 事件。
- 不把决斗逻辑写死为两个固定变量；从一开始使用参与者数组与规则集配置，即使 MVP 只使用 2 个参与者。
- 不把 PVE 数值写进共享角色默认值；`pve` 与 `duel` 使用独立规则集与装备标准化流程。
- 不把任务、营地、宝箱状态散落在各处存储；统一进入 `WorldState` 与带版本的存档。
- 不为每类敌人、任务、竞技场模式复制整套 `update`；复用状态树、任务 VM、MatchHost 与数据表。

### 3.5 渲染与美术方向

- 第三人称越肩锁定；探索时自由环视，战斗锁定后自动构图。
- 全员戴头盔/面甲，避免写实人脸与口型；用头盔形制、肩甲、披风、纹章颜色、武器和体型区分角色。
- 程序化骑士：基础几何部件 + 关节层级 + 姿势混合 + IK；披风可复用 Verlet 物理。
- 场景：废墟/营地/森林/泥地/火把/雨雾；湿地面和水洼可参考《几猫》的思路做简化版本。
- 后处理：HDR HalfFloat、Bloom、ACES、色差、暗角、颗粒、受击闪白、必杀速度线等。
- 粒子与刀光：粒子池、Catmull-Rom 刀光带、残影、危险预警贴花/直线、命中星芒。

### 3.6 音频

- 程序化金属碰撞、挥砍破空、格挡、弹反、破防、脚步、雨声、风声、鼓点/弦乐。
- 音效通过 Cue 触发，逻辑层不直接操作 WebAudio。

### 3.7 构建与交付

- 离线游戏：`dist/index.html`（内联 JS/CSS/内容数据，零外部资源）。
- 在线模式：静态客户端 + `server/` Node WebSocket 服务。
- 编辑器：本地 `npm run editor`，通过本地 Node API 读写 `content/`、执行校验和构建；不进入玩家发布包。
- 所有内容文件为文本，便于 git diff 和版本管理。

### 3.8 验证与测试

- `sim` 无头单元测试：弹反/格挡/破防/体力耗尽/同时命中/护甲公式/回合胜负。
- `?demo=1` 机器人对打：以相同规则跑完整局，验证稳定性和数值。
- 固定种子回放：复现战斗结果。
- 开放世界：沿路径遍历所有 chunk，验证无空洞、无碰撞穿透、存档/读档一致。
- 在线：人工延迟模拟（80/150/250ms）、断线重连、输入缓冲、结算一致性。
- 知识谜题：每个谜题至少有一个已知解无头测试、反例/失败分支测试、边界测试与可解性校验；每个手稿/Codex/概念引用通过 `validateLore`；谜题模拟器必须确定性可重放。
- 扩展回归：每种内容类型（Ability/Effect/Perk/Item/Quest/Dialogue/ArenaTrial 等）都有 schema 校验、至少一条无头规则测试与编辑器加载测试；新增类型不通过不得合入。
- 存档兼容：每次加字段/系统都保留旧版本存档样本，迁移脚本必须让旧档读入并通过基本流程回归。
- 回放一致性：固定 seed + 输入日志逐 tick 重放；客户端预测与服务器权威结果在容差内一致。
- 视觉：无头 Chrome 截图回归 + 性能面板（draw calls、三角形、帧时间、内存）。
- 发布前构建门：schema 校验、引用检查、无头测试、构建体积预算。

## 4. 参考项目

### 4.1 几猫国产3A大作_V1.html

- 路径：`E:\GameDev\JM\几猫国产3A大作_V1.html`
- 特点：单文件约 1.43MB、内联 Three.js r180、零外部美术/音频资产、写实向单场景技术演示。
- 可借鉴：
  - 程序化 PBR 材质与运行时贴图生成；
  - 湿地面、积水反射、雨、海面、体积光、PCSS 软阴影、自动曝光、电影化后处理；
  - 动态分辨率/画质降档；粒子池与性能预算；
  - 程序化音频（离线合成音效、卷积混响、动态音乐层）；
  - `__stats()`、Benchmark、`?shot=1` 等调试/验证入口。
- 不照搬：
  - 单文件高密度压缩代码、缺少可读源模块；
  - 固定单场景与固定天气的光照技巧；
  - 没有可视化编辑器或长期内容管线。

### 4.2 SakuraBlade

- 路径：`E:\GameDev\JM\SakuraBlade`
- 构建产物：`E:\GameDev\JM\SakuraBlade\dist\SakuraBlade.html`
- 压缩包：`E:\GameDev\JM\SakuraBlade.zip`
- 特点：20 个可读 ES 模块、约 200KB 源码、esbuild 打包为约 680KB 单 HTML；二次元俯视角动作肉鸽。
- 可借鉴：
  - 模块化源码 + 单文件构建产物的工程形态；
  - 程序化角色、Canvas 表情图集、Verlet 发丝/布料、姿态混合；
  - 动作数据表（ATTACKS）、状态机、输入缓冲、命中/伤害/反馈中心化管线；
  - 卡通着色 + 描边 + 边缘光 + HDR Bloom + ACES 后处理；
  - 剑光 Trajectory、残影、粒子池、伤害数字、hitstop、镜头震动；
  - 实时 WebAudio 合成音效与多轨动态配乐；
  - `?demo=1` 自动战斗、`?room=`、`?god`、`?q=` 等 QA 入口。
- 不照搬：
  - 俯视角 2D 判定与简单 AI；
  - 没有在线同步、开放世界和内容编辑器；
  - 装备/构筑与 PVP 平衡不适用。

## 5. UE 源码参考

### 5.1 本地源码位置

- UE 5.8：`E:\UE\Engine`（Build.version：5.8.0）
- UE 6.0：`E:\UE6\UnrealEngine\Engine`（Build.version：6.0.0）

建议：

- 以 UE 5.8 源码作为主要阅读对象，UE 6 用来对照新版本接口与设计变化；
- 只借鉴架构、数据模型、算法思想，不把 UE C++ 代码直接复制到 Web 项目；
- 不尝试编译或改造 UE 来服务 Web 项目。

### 5.2 运行时模块参考清单

| 优先级 | 模块 / 本地源码路径 | 借鉴内容 | Web 项目用法 |
|---|---|---|---|
| P0 | GameplayTags：`E:\UE\Engine\Source\Runtime\GameplayTags\Classes\GameplayTagContainer.h` | 层级标签、容器查询、匹配策略 | `State.*`、`Damage.*`、`Ability.Cancel.*`、`Interact.*` 标签；稳定 ID/位掩码查询 |
| P0 | GAS：`E:\UE\Engine\Plugins\Runtime\GameplayAbilities\Source\GameplayAbilities\Public\GameplayEffectAggregator.h`、`AbilitySystemComponent.h`、`GameplayCueInterface.h` | 属性聚合（Base/Add/Multiply/Override）、Effect、冷却/消耗、标签阻断/取消、Cue 解耦表现 | 轻量 Mini-GAS：装备/护甲/Buff/流血统一走属性修饰；动作走 Ability 消耗/冷却/取消窗口；表现订阅 Cue |
| P0 | StateTree：`E:\UE\Engine\Plugins\Runtime\StateTree\Source\StateTreeModule\Public\StateTree.h`、`StateTreeExecutionContext.h`、`StateTreeConsiderationBase.h`、`StateTreeTaskBase.h`、`StateTreeEvaluatorBase.h` | 状态树、Task/Evaluator/Condition/Consideration、上下文数据、状态转换 | 开放世界敌人与 NPC 上层决策：巡逻/调查/追击/战斗/回巢；动作层仍用帧状态机 |
| P0 | AIModule：`E:\UE\Engine\Source\Runtime\AIModule\Classes\BehaviorTree\BehaviorTree.h`、`EnvironmentQuery\EnvQueryManager.h`、`Perception\AIPerceptionComponent.h` | Blackboard、感知、EQS 空间打分、行为树 | Blackboard 存 target/lastSeen/threat；EQS 思路做站位/招式打分；攻击令牌协调群体 AI |
| P0 | EnhancedInput：`E:\UE\Engine\Plugins\EnhancedInput\Source\EnhancedInput\Public\InputAction.h`、`InputMappingContext.h` | InputAction、InputMappingContext、Modifier/Trigger、上下文切换 | 数据驱动输入映射；Explore/Combat/UI/Dialogue 上下文；键鼠/手柄/触摸统一 Action |
| P1 | SmartObjects：`E:\UE\Engine\Plugins\Runtime\SmartObjects\Source\SmartObjectsModule\Public\SmartObjectDefinition.h`、`SmartObjectComponent.h`、`SmartObjectHashGrid.h`；GameplayInteractions：`E:\UE\Engine\Plugins\Runtime\GameplayInteractions` | 交互定义、槽位、标签过滤、占用声明、空间查询 | 篝火、告示板、宝箱、武器架、竞技场执事、训练假人、巡逻点、任务点统一为 Interactable + Slot |
| P1 | World Partition / LevelInstance：`E:\UE\Engine\Source\Runtime\Engine\Public\WorldPartition`、`E:\UE\Engine\Source\Editor\WorldPartitionEditor`、`E:\UE\Engine\Source\Editor\LevelInstanceEditor` | 分块流送、DataLayer、HLOD、LevelInstance 预制体 | `WorldChunk` + `POIPrefab` + 流送半径；编辑器显示 chunk 边界与 HLOD 代理 |
| P1 | SignificanceManager：`E:\UE\Engine\Plugins\Runtime\SignificanceManager\Source\SignificanceManager\Public\SignificanceManager.h` | 按距离/可见性/状态分配更新频率和预算 | 远处 NPC 降低 AI/动画/特效 Tick；接近或进入战斗时提升到全速 |
| P1 | NetworkPrediction：`E:\UE\Engine\Plugins\Runtime\NetworkPrediction\Source\NetworkPrediction\Private\NetworkPredictionComponent.cpp`、`NetworkPredictionModelDefRegistry.cpp`、`NetworkPredictionCues.cpp` | 输入帧缓冲、本地预测、服务器校正、预测 Cue | 在线 1v1：60Hz 权威逻辑 + 30Hz 输入/快照 + 客户端预测/插值/校正；不复制 UObject/网络层 |
| P1 | AnimMontage + MotionWarping：`E:\UE\Engine\Source\Runtime\Engine\Classes\Animation\AnimMontage.h`、`E:\UE\Engine\Plugins\Animation\MotionWarping` | Section/Notify、取消窗口、Root Motion、目标对齐 Warp | 动作时间轴与编辑器：前摇/有效帧/后摇、取消/佯攻窗口、突进与目标吸附曲线 |
| P1 | AssetRegistry / DataValidation / MessageLog：`E:\UE\Engine\Source\Runtime\AssetRegistry`、`E:\UE\Engine\Plugins\Editor\DataValidation`、`E:\UE\Engine\Source\Developer\MessageLog` | 资产索引、引用关系、数据校验、问题面板 | 内容 ID、引用检查、重复 ID、缺失引用、任务死路检查；编辑器错误面板与构建门 |
| P1 | 数据/扩展注册：`E:\UE\Engine\Plugins\Runtime\DataRegistry\Source\DataRegistry`、`E:\UE\Engine\Plugins\Runtime\ModularGameplay\Source\ModularGameplay` | 按 ID/类型提供内容注册表；框架组件扩展与初始化阶段 | `Registry<T>`、内容类型注册表、Actor 组件化扩展与初始化顺序 |
| P2 | NavigationSystem / Recast-Detour、MassEntity：`E:\UE\Engine\Source\Runtime\NavigationSystem`、`E:\UE\Engine\Source\Runtime\MassEntity` | 导航网格/区域代价/避让；数据导向批处理 | Web 端优先用 `recast-navigation-js` 或网格 A*；NPC 数量上来后再考虑数据导向更新 |

#### 5.2.1 后续玩法与 UE 参考映射

| 后续系统 | 首要参考 UE 模块 | 落地要点 |
|---|---|---|
| Perk、专精、流血/磨损、护甲、战技、食物/药水 | GAS 的 Effect/Aggregator/GameplayTags/Cue | 所有属性变化走 Effect 与 Modifier；标签控制可用/禁用/取消；Cue 触发表现 |
| 悬赏、支线、对话选择、动态遭遇、竞技场试炼 | StateTree、GameplayTags、SmartObjects、WorldState | 统一 Trigger/Condition/Action VM；条件读 WorldState 与角色组件；任务失败/完成不直接改 UI |
| 商店、金币、铁匠、掉落表、制作 | DataRegistry / PrimaryDataAsset 思路、SaveGame 增量存档 | 所有商品/物品/掉落表用 ID 注册；交易是服务层事务，写 WorldState |
| NPC 日程、村庄活动、巡逻 | StateTree、AIModule、SmartObjects、SignificanceManager | 日程是数据表 + 状态树任务；远处降频，不启动完整 AI |
| 观战、回放、训练复盘、竞技场判定 | NetworkPrediction、命令日志 | 确定性 `sim` + 输入日志 + seed；观战为延迟快照 |
| 2v2 / 锦标赛 / 天梯 | NetworkPrediction、MatchHost 抽象 | `MatchConfig.participants[]` 与房间容量从 MVP 就泛化；账号/MMR 单独服务 |
| 世界观、手稿、Codex 与知识机关 | StateTree、GameplayTags、DataRegistry、SmartObjects、DataValidation | 手稿/Codex/概念用稳定 ID 互链；谜题交互点作为 Interactable；谜题模拟器纯 TS 可测，结果写入 WorldState 并触发事件 |
| 编辑器扩展（Perk/商店/对话/日程） | DataRegistry、PropertyEditor、AssetRegistry、DataValidation | 新内容类型只需注册 Schema/Inspector/校验/预览器 |

### 5.3 编辑器模块参考清单

| 模块 / 本地源码路径 | 借鉴内容 | Web 编辑器落地 |
|---|---|---|
| `E:\UE\Engine\Source\Editor\UnrealEd\Public\ScopedTransaction.h`、`Editor.h` | 事务、Undo/Redo、脏状态、属性变更事件 | Command + Transaction 栈；拖动合并；撤销重做；脏标记 |
| `E:\UE\Engine\Source\Editor\UnrealEd\Public\EditorModeRegistry.h`、`EditorModeManager.h` | 编辑器模式注册与切换 | World / Combat / AI&Quests / Assets 模式切换 |
| `E:\UE\Engine\Source\Editor\UnrealEd\Public\Toolkits\AssetEditorToolkit.h`、`E:\UE\Engine\Source\Editor\EditorFramework\Public\EditorModes.h` | 资产编辑器外壳、Tab/模式框架 | 每个资产/系统一个编辑器视图；共享壳层 |
| `E:\UE\Engine\Source\Editor\PropertyEditor\Public\PropertyEditorModule.h`、`E:\UE\Engine\Source\Editor\DetailCustomizations` | 反射/元数据驱动的 Details 属性面板与自定义控件 | Schema 驱动的自动 Inspector、分组、范围、枚举、资产引用选择器 |
| `E:\UE\Engine\Source\Editor\ComponentVisualizers\Public\ComponentVisualizers.h` | 组件可视化、手柄、范围/朝向辅助显示 | 出生点朝向、巡逻路径、交互范围、攻击扇形、UI 锚点、chunk 边界叠加 |
| `E:\UE\Engine\Source\Editor\CurveEditor`、`DataTableEditor`、`Sequencer`、`GraphEditor` | 曲线、表格、时间轴、节点图编辑体验 | 动作时间轴/曲线、数据表、任务节点图、StateTree 图 |
| `E:\UE\Engine\Source\Editor\LevelInstanceEditor`、`WorldPartitionEditor` | 预制体与分块世界编辑 | POI 预制体编辑、chunk 网格与流送范围可视化 |
| `E:\UE\Engine\Source\Runtime\AssetRegistry`、`E:\UE\Engine\Plugins\Editor\DataValidation`、`E:\UE\Engine\Source\Developer\MessageLog` | 资产索引、依赖图、校验与消息面板 | 资产浏览器、引用查找、保存/构建校验、错误跳转 |

### 5.4 不建议直接借鉴

- Nanite、Lumen、Virtual Shadow Maps、Substrate、Chaos、MetaHuman：与 UE 渲染/物理深度绑定，WebGL/WebGPU 无法直接使用；只借概念。
- 完整 GAS 的 UObject/复制体系、Iris/ReplicationGraph：对 1v1 与单机开放世界过重。
- Blueprint 虚拟机、Slate、UMG、完整 StateTree 编辑器：只借交互与数据组织方式，不做通用 Blueprint 克隆。
- PoseSearch / Motion Matching：当前程序化角色不需要。
- UE C++ 源码直接复制：只作为设计参考，不进入 Web 项目源码。

## 6. 可视化编辑器规划

### 6.1 定位

- 编辑器是**本地开发工具**，通过 `npm run editor` 启动；浏览器访问本地地址。
- 一个轻量本地 Node 服务提供文件读写、校验、构建、测试入口；只监听本机，不做公网写入 API。
- 编辑器与游戏共享 `sim`、`data`、`world` 构建器、`render` 模块；但编辑器 UI 使用 React，游戏运行时保持框架无关。
- 编辑器代码不进入玩家游戏包；游戏离线产物仍可为单个 HTML。

### 6.2 五个子编辑器

| 子编辑器 | 编辑对象 | 关键能力 |
|---|---|---|
| 世界编辑器 | 世界种子、地形参数、chunk 边界、POI 预制体、竞技场、交互点、出生点、巡逻点、天气/时间预设 | 3D 视口自由相机、选择/框选、平移/旋转/缩放 gizmo、吸附、拖入预制体、chunk 与流送半径叠加、从选中点进入 PIE |
| 战斗动作编辑器 | 武器动作表、攻击分段、架势、刀光轨迹、连招、取消/佯攻窗口、命中形状、突进/吸附曲线、Cue 事件 | 帧时间轴、逐帧播放/步进、多轨道、3D 角色+影子对手+假人预览、命中/弹反调试叠加、复制动作、即时 PIE |
| AI / 逻辑编辑器 | 敌人 StateTree/参数、考虑因素、感知、攻击令牌、任务图、交互条件 | 树/表编辑 StateTree、考虑因素权重；任务节点图；PIE 中高亮当前状态与 Blackboard；任务死路/未引用校验 |
| 世界观 / 谜题编辑器 | 概念、手稿 `LoreDoc`、`CodexEntry`、谜题 `PuzzleDef`（门电路/等待图/ARQ、后续 ML/RL/LLM）、三层提示与奖励 | 双层文本预览；门电路画布、等待图画布、信道时间线；可解性/已知解验证；模拟运行；手稿↔概念↔谜题引用图 |
| 资产 / 数据编辑器 | 武器、护甲、敌人、掉落表、装备、配色、音频 Cue、输入映射、竞技场规则、UI 配置 | Schema 自动生成 Inspector、资产浏览器、缩略图、引用查找、复制/新建/重命名、字段级校验 |

### 6.3 编辑器外壳

```text
┌ 顶栏：项目 / 保存 / 撤销重做 / 当前编辑模式 / PIE 播放·暂停·逐帧 / 校验 / 构建 ┐
├ 左：Outliner 或资产浏览器 ┬ 中：3D 视口 / 动作时间轴 / 任务节点图 ┬ 右：Inspector ┤
└ 底：时间轴 / 曲线 / 控制台与校验问题列表（可折叠、可拖拽调整） ┘
```

### 6.4 五个基础服务（优先实现）

1. **Schema + 文档模型**
   - 每个内容类型一个带版本号的文档（`ActionDoc`、`WeaponDoc`、`EnemyDoc`、`StateTreeDoc`、`QuestDoc`、`RegionDoc`、`PrefabDoc` 等）。
   - 字段 schema：类型、最小值/最大值、步进、枚举、分组、提示、只读、引用资产。
   - 运行时与编辑器共用 schema 与校验器（Zod / TypeBox）。

2. **事务 / 撤销重做**
   - 所有修改走命令：`SetField`、`TransformEntity`、`AddEntity`、`DeleteEntities`、`MoveNode`、`AddNode`、`LinkPins` 等。
   - 连续拖动按 transaction key 合并；支持 Undo/Redo、脏标记、保存点。

3. **选择与 Gizmo**
   - Selection Store 管理单选/多选；3D 拾取与框选；选中高亮。
   - 平移/旋转/缩放 gizmo，世界/局部坐标，轴约束与吸附。
   - 编辑叠加层：网格、chunk 边界、流送半径、导航网格、出生点朝向、巡逻路径、交互范围、攻击扇形、竞技场对称轴。

4. **资产索引与本地文件服务**
   - 启动扫描 `content/`，建立 ID/类型/标签索引；引用使用稳定 ID。
   - 重复 ID、缺失引用、循环引用即时提示。
   - 缩略图由共享 Three.js 渲染器离屏渲染并缓存。
   - 本地 Node API：列表、读取、写入、校验、构建、测试。

5. **PIE 与校验**
   - 将当前未保存文档编译成运行时数据，在编辑器视口内直接运行真实游戏循环。
   - 支持暂停、逐帧、慢动作、从选中 POI/出生点/镜头开始、返回编辑模式、暂停时热重启。
   - 校验面板错误可点击跳转到对应资产/节点/字段；构建前自动运行。

### 6.5 面向后续功能的编辑器扩展点

编辑器本身也要避免“每加一种玩法就改一次编辑器核心”。MVP 就按注册表结构组织：

| 扩展点 | 作用 | 后续使用示例 |
|---|---|---|
| `EditorModuleRegistry` | 注册独立编辑模块（id、标题、面板、选择类型、命令、校验、构建钩子）；壳层只负责加载模块 | 新增 Lore/Codex 编辑器、Puzzle 编辑器、Perk 编辑器、商店/经济编辑器、对话编辑器、日程编辑器，不改编辑器外壳 |
| `ContentTypeRegistry` | 每种内容类型注册 Schema、默认工厂、Inspector 配置、预览器、校验器、引用解析、版本迁移 | `lore.*`、`codex.*`、`puzzle.*`、`effect.*`、`perk.*`、`item.*`、`shop.*`、`dialogue.*`、`schedule.*` 直接成为可编辑资产 |
| `NodeTypeRegistry` | 任务/对话/AI 节点注册：类型、输入输出端口、字段 Schema、校验、编译到运行时指令 | 新条件节点（金币、声望、已完成任务）、新动作节点（给奖励、开商店、播对话、触发试炼） |
| `EditorGraphRegistry` | 多种图共用同一套缩放/连线/框选/Undo 画布，只注册图类型与节点集合 | 任务图、对话图、StateTree、竞技场回合流程、未来教程图 |
| `PreviewRegistry` | 自定义资产预览器，复用共享 Three.js 视口与角色构建器 | 武器/护甲预览、角色外观组合、动作/Effect 预览、敌人 AI 调试预览 |
| `ValidationRuleRegistry` | 全局与跨资产规则注册；问题可定位、可跳转 | 逻辑门有环或无解、死锁无解、烽火无通过配置、手稿引用未知概念/谜题、任务不可达、商店出售不存在物品、NPC 日程引用不存在 POI |
| `CommandRegistry` | 通用命令与模块自定义命令共用事务/Undo | `AddPerkNode`、`SetShopPrice`、`MoveScheduleEntry` |
| `BuildPluginRegistry` | 构建管线注册内容打包、校验、内容清单、版本号与产物报告 | 新内容包/第二区域/外观包/竞技场试炼无需修改构建脚本主流程 |

硬规则：

- 新增内容类型 = 注册 `ContentType` + 写内容 JSON + 必要时注册预览器/校验器，不修改 Inspector 核心。
- 新增编辑器面板 = 注册 `EditorModule`，不修改主布局代码。
- 新增图节点 = 注册 `NodeType`，运行时解释器与编辑器共享同一 Schema，避免两边字段漂移。
- 所有内容类型都带 `version` 与迁移函数；重构数据结构时旧项目仍可打开。

### 6.6 编辑器技术选型

- React + TypeScript + Vite（仅编辑器壳层）。
- Zustand + Immer（状态修改与 patch 撤销栈）；禁止面板直接改 store。
- Three.js 复用游戏视口与资产构建器；自己封装 EditorViewport 相机、拾取、gizmo、叠加层。
- 节点图：`@xyflow/react`（React Flow）或等价库；不自写节点图引擎。
- 面板停靠：`dockview` / `flexlayout-react` 或先做固定 CSS Grid 布局。
- Schema 校验：Zod 或 TypeBox；导出 JSON Schema。
- 本地服务：Hono / Express / Fastify 任一；提供 `/api/content/*`、`/api/validate`、`/api/build`、`/api/test`。
- 内容文件：一个实体一个 JSON 文件，便于 git diff；带 `$schema` / `version` / `id`。

### 6.7 建议内容目录

```text
content/
  project.json
  actions/          # 动作帧数据与时间轴
  abilities/        # Ability / Moveset（后续含战技、Perk 触发技能）
  effects/          # 状态、Buff/Debuff、词条修饰（后续扩展）
  weapons/
  armor/
  items/            # 物品、消耗品、材料（后续扩展）
  enemies/
  ai/               # StateTree、Consideration、AI Profile
  prefabs/          # POI/建筑/道具预制体
  world/
    region.json
    pois/
    schedules/      # 后续：NPC 日程
    encounters/     # 后续：动态遭遇/营地配置
  quests/
  dialogues/        # 后续：对话与选择
  shops/            # 后续：商人/铁匠/酒馆库存与价格
  loot/
  lore/             # 概念、手稿、Codex、关联谜题与解锁条件
  puzzles/          # LogicCircuit / LockGraph / BeaconProtocol，以及后续 DSA/ML/RL/LLM 谜题
  arenas/           # 决斗与训练场规则
  trials/           # 后续：PVE 竞技场试炼/冠军战
  cosmetic/         # 后续：纹章、披风、涂装、称号
  input/
  audio/
```

### 6.8 编辑器分阶段

| 阶段 | 内容 | 对应游戏阶段 |
|---|---|---|
| E0 数据地基 | schema、文档 store、命令/撤销栈、通用 Inspector、资产列表、本地读写 API、校验面板；Lore/Puzzle 内容类型注册 | 可与 M0 并行，服务所有内容 |
| E1 战斗动作编辑器 + PIE | 帧时间轴、姿态/有效帧/取消窗口/突进曲线、3D 预览、木桩与陪练 AI 即时对战 | M0 战斗内核 |
| E2 世界编辑器 | chunk 边界、地形种子/参数、POI 预制体拖放、gizmo/吸附、交互点、出生点、竞技场场地、从选中 POI PIE | M1 微型开放世界 |
| E3 AI 与任务逻辑 | StateTree/考虑因素编辑与 PIE 调试高亮、任务节点图/事件表、掉落与遭遇配置；Lore/Codex 编辑器与门电路/等待图/ARQ 谜题预览 | M2 PVE 内容闭环 |
| E4 后续玩法注册与编辑器 | `EditorModuleRegistry` / `ContentTypeRegistry` / `NodeTypeRegistry` / `ValidationRuleRegistry`；Perk/Effect、Loot/Shop、Dialogue、NPC Schedule、Arena Trial、Cosmetic 等编辑器；ML/RL/LLM 谜题模拟器预览；回放浏览 | M5–M7（P1–P3） |
| E5 打磨与发布 | 缩略图、引用/依赖图、批量重命名、多选编辑、布局保存、构建报告、项目 zip 导入导出、内容迁移工具 | M4–M8 |

### 6.9 编辑器明确不做

- 通用网格/骨骼动画建模编辑器（角色与武器是程序化参数构建）；
- Blueprint 级通用可视化脚本；
- 玩家可见的在线编辑器（第一版仅本地开发工具）；
- 完整地形雕刻笔刷（先用种子 + 高度/噪声参数 + 道路样条 + 地表权重预设 + POI 摆放）；
- 多人协同编辑与云端项目存储。

## 7. 里程碑规划

| 里程碑 | 游戏内容 | 编辑器 / 工具 | 退出条件 |
|---|---|---|---|
| M0 战斗内核 + 训练场 | 第三人称锁定、三向架势、两把武器、格挡/弹反/破防/佯攻/闪避、体力/护甲/流血、静态木桩与陪练 AI | E0 数据地基 + E1 动作时间轴与 PIE | 本地训练场可玩；sim 无头测试通过；`?demo=1` 机器人对打稳定 |
| M1 微型开放世界骨架 | 地形分块流式加载、探索镜头、村庄/营地/竞技场入口、进入训练场并返回、存档读写；村庄钟楼符文闸 + 手稿/Codex 基础 UI | E2 世界编辑器 | 400–600m 区域可连续探索无空洞；进出竞技场状态保持；符文闸可解且存档往返一致 |
| M2 PVE 内容闭环 | 告示板任务“比武资格·鉴律令”、营地清剿、七锁回廊（取得修会盖印）、烽火十二律、双层物品文本、装备掉落、队长、昼夜/天气、状态持久化 | E3 AI/任务编辑器 + Lore/Puzzle 编辑器 | 从接任务到通过知识机关解锁竞技场完整可玩；清营地/解谜/读档后状态正确 |
| M3 在线匹配 | Node WebSocket 匹配、房间码、60Hz 逻辑 / 30Hz 快照权威 1v1、重赛、断线处理 | 网络调试面板 | 双客户端可完整打完五局三胜；延迟模拟下判定与回拉稳定 |
| M4 打磨 | 第二武器平衡、音效/配乐、后处理、性能优化、部署说明 | E5 编辑器打磨 | 性能预算达标；截图/回归通过；可交付演示 |

### 7.1 Post-MVP 里程碑（基于同一架构增量扩展）

| 里程碑 | 玩法内容 | 新增系统（均按 3.4 的接缝扩展） | 编辑器 / 工具 | 退出条件 |
|---|---|---|---|---|
| M5 战斗与装备纵深（P1） | 第 3/4 套武器与专属技、武器熟练度/Perk、护甲与耐久/流血/绷带、敌人变体、战技（PVE）、竞技场 PVE 试炼、训练场进阶科目；习律傀儡 RL 实验、索引书库（二分/链表/商路） | Moveset/Ability 扩展、Effect/Perk、装备词条与耐久、Loot/奖励、ArenaTrial、训练回放、DSA/RL 模拟器 | E4：Effect/Perk、Loot、ArenaTrial、回放浏览、DSA/RL 谜题编辑器 | 新武器/Perk 无需改核心即可添加；索引与试炼机关可玩；无头回归通过 |
| M6 世界生态与经济（P2） | 城镇服务/经济、悬赏板、NPC 日程与动态遭遇、对话检定/多解支线、1 个 KCD2 特色小系统（潜行/弓弩/撬锁三选一）；归纳之律（训鹰辨药 ML）、言灵之律（回声神谕 LLM）、观星台与多舌圣堂 POI | `WorldState` 扩展、Shop/经济服务、Dialogue/Quest VM、Encounter Director、Schedule、ML/LLM 模拟器 | E4：Shop、Dialogue、Schedule、Encounter、ML/LLM 编辑器 | 玩家能通过探索、战斗、交易、任务与知识机关形成持续循环；存档迁移与旧档兼容通过 |
| M7 竞技场长期目标（P3） | 外观与竞技场声望、观战/回放、AI 冠军阶梯、2v2 自定义房间、非排位锦标赛（按在线人数决定）；七律试炼主线、回声神谕真相与真结局 | Cosmetic、Replay/Spectator、MatchHost 多参与者扩展、房间/服务端协议扩展、七律内容包 | E4/E5：Cosmetic、Tournament、回放浏览器、七律全编辑器 | 声望与外观闭环成立；2v2 或回放在模拟延迟下稳定；PVP 无数值成长；七律主线可通关 |
| M8 规模化（P4，可选） | 马匹/旅行、犯罪/声望、第二区域/生态；4v4 占领模式最后评估 | 新移动控制器、Faction/Crime 服务、第二世界包、团队模式房间 | E5：内容包/多区域/迁移工具 | 仅在核心留存、性能与内容消耗验证达标后启动；不达标则砍掉 |

## 8. 待确认事项

第 2.4 节的 Post-MVP 玩法路线与第 3.4 节的防重构架构已按本轮要求纳入当前规划基线；以下问题仍尚未最终拍板，后续讨论决定后再回写本文件：

**已确认（2026-12-23）**：战斗部分 8 条口径全部确认并写入 `docs/CombatSpec.md`——60Hz 逻辑 + 30Hz 输入/快照；右键重击/弹反拦截；被动架势格挡；闪避取消限制；招式定义命中区域；简化破防；PVP 100/100 标准化；MVP 两把武器 × 4 动作时间轴 + 共用动作 + 连招。

**已确认（2026-12-23）世界观与知识玩法**：表层中世纪 + 隐藏世界织机；主角归序者；七律对应计算机组成原理/操作系统/计算机网络/数据结构与算法/机器学习/强化学习/大语言模型；主线 2–3 个知识门且线索在游戏内完整给出；MVP 三机关为符文闸（逻辑门）、七锁回廊（死锁）、烽火十二律（ARQ）；LLM 机关采用离线确定性模拟。详见 `docs/WorldLore_CS.md`。

1. 大世界是否确定为“单人本地开放世界 + 独立竞技场实例”，不做多人共享大世界？
2. 微型开放世界约 400–600 米见方、5 个 POI、一个主线任务“比武资格”的规模是否接受？
3. PVE 系统取舍：保留任务/营地/装备/存档/昼夜天气；马匹、开锁、炼金、商店、复杂对话第一版砍掉，是否同意？
4. 训练场是否确定同时包含静态测试木桩 + 可调参数陪练 AI？
5. 匹配第一版是否确定为匿名快速匹配 + 房间码，不做账号/排位/排行榜？
6. 里程碑是否按“训练场战斗内核 → 微型大世界 → PVE 内容 → 在线匹配”推进，还是把在线匹配提前？
7. 编辑器是否按“本地开发工具（`npm run editor`）”定位？动作时间轴/PIE 是否优先于 3D 世界编辑器先做？
8. 编辑器技术栈用 React + Zustand + Three.js 共享视口是否可以？
9. 工作区当前 HEAD 中存在已从工作树删除的 `PROCESS` 流程文档；开工前是恢复这套流程，还是直接新建干净的 Vite/TypeScript 工程？
10. Post-MVP 里程碑（M5–M8）与第 3.4 节规定的 MVP 接缝（Mini-GAS、领域事件、WorldState、MatchHost 多参与者、命令日志等）是否作为 M0–M4 的强制架构基线？

## 9. 工作区当前状态

- `E:\GameDev\KCD` 已初始化项目骨架：`package.json`、`tsconfig.json`、`.gitignore`、`src/`、`tests/`、`docs/`；依赖 `three`、`typescript`、`@types/node` 已安装，`node_modules/` 已忽略。
- 已落地第一版纯 TS 战斗模拟：`src/data/`（schema、两套武器帧数据、护甲、规则集、内容校验）、`src/sim/combatSim.ts`；`tests/combat.test.ts` 共 20 项测试全部通过，`npm run typecheck` 通过。
- 已落地世界观/知识玩法地基：`docs/WorldLore_CS.md`、`src/lore/`（11 个概念、11 条 Codex、5 篇示例手稿、`validateLore`）、`src/puzzles/`（逻辑门、死锁等待图、ARQ 离散事件模拟器与三个 MVP 谜题数据）、`tests/puzzles.test.ts` 共 8 项测试；总测试数 28/28 通过。
- 尚未实现：3D 渲染与程序化骑士、AI 输入控制器、在线匹配/预测、可视化编辑器、构建脚本、谜题游戏内 UI 与交互点接入。
- HEAD 提交 `64ba77a` 包含 `ProcessOverview.md` 与 `PROCESS/` 下的流程文档、门禁脚本与模板，但当前工作树中这些文件处于删除状态。
- 尚未做 git 提交；原有 `PROCESS` 文件保持删除状态未恢复、未改动。
- 本文件为规划草案 v0.4：已纳入 Post-MVP 玩法路线（第 2.4 节）、防大重构的演进架构（第 3.4 节）、后续玩法与 UE/编辑器的扩展映射（第 5.2.1、6.5、7.1 节），并同步了已确认的战斗口径（CombatSpec）与世界观/知识玩法（WorldLore_CS）；后续设计、源码参考与里程碑如有变化，应直接更新本文件。
