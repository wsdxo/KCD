# 工程与代码规范（KCD Web ARPG）

本规范面向当前 Web ARPG 的规模，目标是**控制复杂度、保持可测试、避免大泥球**，不追求形式上的“完美架构”。规则参考以下资料并结合本项目裁剪：

- Robert C. Martin，《Clean Architecture》：单一职责、依赖方向、框架与业务解耦。
- John Ousterhout，《A Philosophy of Software Design》：深模块、信息隐藏、复杂度预算、战术编程与战略编程。
- Martin Fowler，《Refactoring》：长方法、大类、霰弹式修改、发散式变化等坏味道。
- Michael Feathers，《Working Effectively with Legacy Code》：可测试接缝、先建安全网再重构。
- Eric Evans，《Domain-Driven Design》与 Gary Bernhardt，“Functional Core, Imperative Shell”：领域规则与 I/O 外壳分离。
- Robert Nystrom，《Game Programming Patterns》：固定时间步、命令、事件、状态模式。
- Martin Kleppmann，《Designing Data-Intensive Applications》：schema 演进与数据迁移。
- Brian Foote & Joseph Yoder，“Big Ball of Mud”；Hunt & Thomas，《The Pragmatic Programmer》：正交、DRY、保持简单。

## 1. 分层与依赖方向

依赖只能从外层指向内层，禁止反向依赖：

```text
core  <-  data  <-  sim  <-  client
                         <-  server
editor -> data / core
```

| 目录 | 职责 | 允许依赖 | 禁止依赖 |
|---|---|---|---|
| `src/core` | 纯数学、几何等通用工具 | 无外部运行时 | `data`、`sim`、`client`、DOM、Three.js |
| `src/data` | schema 类型、内容数据、别名/标签、校验器、装备/Perk 元数据 | `core`、`data` | `sim`、`client`、`server`、DOM、Three.js、业务判定函数 |
| `src/sim` | 确定性规则：战斗、AI、装备数值合并、熟练度/耐久、遭遇定义、巡逻状态机 | `core`、`data`、`sim` | `client`、`server`、DOM、Three.js、`localStorage`、网络 |
| `src/client` | 应用编排、输入、渲染、DOM 视图、存档适配 | `core`、`data`、`sim` | `server`（在线协议类型可单独共享） |
| `server` | WebSocket/HTTP 传输与权威房间循环 | `core`、`data`、`sim` | `client` |
| `src/editor` | 独立可视化编辑器 | `data`、`core` | 游戏运行时内部状态 |

规则：

1. 纯规则放到 `sim/`，内容与展示常量放到 `data/`，DOM/Three.js 只能出现在 `client/`。
2. 不得出现循环 import。新增跨层依赖时先问“它属于哪一层”，不要用 `any` 或重新导出掩盖。
3. 数据文件不写业务判断（如 `unlocked: () => ...`）；判定逻辑放 `sim/progression.ts` 等规则模块。
4. 架构测试 `tests/architecture.test.ts` 会检查关键边界；违反会直接失败。

## 2. 模块与方法规模

这些是软上限，超过时必须在评审中说明，不允许无计划增长：

- 新文件目标 **≤ 400 行**；超过 600 行需要拆分方案；超过 800 行原则上不得合入新功能。
- 新方法/函数目标 **≤ 50 行**；超过 80 行先提取具名子函数或子模块。
- 一个类最多承担一个变化原因；出现“探索 + 战斗 + 存档 + 弹窗 + 模型”混合时拆分为服务/状态机/视图。
- 避免 6 层以上嵌套、过长参数列表（>5 个参数优先用配置对象）和无名魔法数。
- HTML 弹窗属于视图职责：单个视图模板建议 ≤ 80 行，超过时拆成独立视图函数。

## 3. 状态与流程

1. 战斗核心保持**输入命令 → 确定性步进 → 领域事件**单向数据流；AI 只能输出 `InputCommand`，不能直接改战斗状态。
2. 跨多字段的状态机（遭遇、波次、巡逻、页面切换）必须有显式状态枚举和单一迁移入口，禁止靠散落的布尔值约定状态。
3. 纯逻辑状态机放 `sim/`，客户端只负责把输入、碰撞、音效、镜头和 UI 事件接起来（Functional Core / Imperative Shell）。
4. 不在渲染/视图函数里修改业务状态；由应用层调用 `sim/` 中的服务函数完成规则变更。
5. 所有随机行为必须使用可注入/可复现的随机数或显式种子，便于测试。

## 4. 数据、规则与展示文案

1. **内容数据（`data/`）**：ID、数值、动作帧、标签、解锁枚举、装备说明文本。
2. **规则（`sim/`）**：解锁判定、数值合成、熟练度公式、耐久退化/修理、Perk 效果合并、遭遇波次与缩放。
3. **视图（`client/`）**：HTML、DOM 事件、Toast、按钮状态；视图只读取状态并调用规则/应用服务。
4. 同一业务规则只允许一个实现（DRY），禁止在 UI、存档、编排层各写一遍。

## 5. TypeScript 与编码约定

- 保持 `tsconfig.json` 的 `strict: true`；新代码不得引入 `any`。外部输入用 `unknown` + 类型守卫/校验。
- 跨模块契约优先 `interface` / 判别联合；回调状态用明确类型，不用 `as any` 绕过。
- 常量使用具名 `const`；帧数、Tick、时长需标明单位（如 `ticks`、`ms`、`perSec`）。
- 只为“为什么”写注释；代码本身应说明“做什么”。不保留被注释掉的死代码。
- 空 `catch` 必须带原因注释；可恢复错误在边界处理，不吞掉编程错误。
- 路径使用仓库相对 import，并保留 `.ts` 扩展名（与 `allowImportingTsExtensions` 一致）。

## 6. UI 与 DOM

1. 业务规则不进 DOM 点击处理函数；按钮处理只调用应用/规则函数并刷新视图。
2. 弹窗视图返回 HTML 字符串时，函数名以 `render*` / `*Modal` 命名，参数用对象，禁止在字符串中计算业务公式。
3. DOM id 与视图函数放在同一模块，跨模块复用必须通过明确导出函数，不散落 `querySelector`。
4. 玩家可见文案集中管理，避免规则数据里混入流程说明；数值条目的 `summary/mechanics` 视为内容元数据，允许保留在 `data/`。

## 7. 持久化与网络协议

- 存档必须带版本号；新增字段使用默认值 + 迁移函数，不允许无提示丢弃旧档。
- 存档结构使用 `SaveEnvelope { version, data }`；当前为 v2（`kcd_webarpg_save_v2`），由 `src/client/save.ts` 的 `parseSave` / `serializeSave` 统一处理迁移、校验与归一化，旧 `kcd_webarpg_save_v1` 读取后自动迁移。新增字段必须追加迁移步骤与测试。
- 网络消息使用共享判别联合类型（`src/online/protocol.ts`）+ 入口运行时校验；新代码不得使用 `any`。
- 服务端必须校验所有客户端输入（方向、枚举、有限数值），客户端仅做体验层预测/校验。

## 8. 测试与验证

1. 纯规则（`sim/`、`puzzles/`、`lore/`、`data/validate`）必须有单元测试；修复 bug 必须补回归测试。
2. 状态机（巡逻、遭遇波次）优先在 `sim/` 中以纯函数/类实现并测试，不在客户端靠人工试玩验证。
3. 每次提交前至少运行统一检查命令 `npm run check`（等价于 `npm run typecheck && npm test && npm run build`）。
4. 客户端/UI 或模板改动后运行 `npm run smoke`：自动重新生成 `index.html`，并用无头 Chrome 覆盖训练、在线匹配、营地/词缀战斗、悬赏、结算与军械架补给流程。
5. 架构规则由 `tests/architecture.test.ts` 自动检查：禁止跨层反向依赖、禁止 `data`/`sim` 引入 DOM/Three.js、禁止 `client`/`online`/`server` 显式 `any`、新运行时模块不得超过 600 行，遗留大文件只能按预算收缩。
6. 重构与功能改动分开提交；先加安全网，再小步移动代码（《Refactoring》《Working Effectively with Legacy Code》）。

## 9. 代码评审清单

- [ ] 新代码是否放在正确层？依赖方向是否正确？
- [ ] 是否新增了 >600 行文件或 >80 行方法？有拆分计划吗？
- [ ] 是否把业务规则写进了 UI/存档/编排层？
- [ ] 是否出现新的 `any`、魔法数、重复实现？
- [ ] 状态迁移是否显式、可测试？失败路径是否恢复一致状态？
- [ ] 是否为纯规则/状态机补了测试？原有测试与构建是否通过？
- [ ] 文档和“已知债务”是否同步更新？

## 10. 当前已知债务（Grandfathered）

以下问题在本规范落地前已存在，允许暂时保留，但新增代码不得扩大：

| 位置 | 问题 | 处理方向 |
|---|---|---|
| `src/client/worldMode.ts` | 仍偏大（约 960 行，已到架构预算上限），探索交互与世界编排集中 | 战斗已迁入 `WorldEncounter`；新功能优先加到 `sim/`、`worldEncounter*` 或独立视图 |
| `src/client/scenes.ts`、`knight.ts`、`server/server.ts` | 历史大文件（约 986 / 849 / 648 行） | 架构测试锁定行数预算；修改对应系统时按场景/模型/房间阶段拆分，只减不增 |
| `src/client/worldEncounter.ts` | 控制器已低于 600 行阈值但高于 400 行目标（约 512 行） | 继续增长前先拆目标令牌/相机处理；禁止继续堆入 UI 模板 |
| `src/sim/combatSim.ts` | `evaluateRequest` / `applyResolved` 分支多 | 保持纯函数与回归测试；后续按伤害/防御阶段拆 resolver |

新增债务必须更新本表并给出处理计划。

## 11. 本次规范落地记录

- 规则提取：`src/sim/progression.ts`（解锁、熟练度、耐久、修理、Perk 判定、配装修正）、`src/sim/pveEncounters.ts`（波次定义与敌人 AI 配置）、`src/sim/patrol.ts`（巡逻/警戒/追击/回巢状态机）。
- 数据去规则化：`src/data/perks.ts` 只保留内容数据与解锁枚举；`src/data/gear.ts` 只保留装备元数据、标签与展示文本。
- 视图拆分：`src/client/armoryUI.ts`（军械架）、`src/client/html.ts`（HTML 转义）；`puzzlesUI.ts` 不再包含军械架逻辑。
- 战斗编排统一：新增 `src/client/combatSession.ts`（固定步长循环、AI 输入、HUD/威胁/回合结束适配），`worldMode.ts` 与 `arenaMode.ts` 的训练/在线战斗均已迁移。
- 遭遇视图拆分：新增 `src/client/encounterUI.ts`（营地准备、试炼入口、战斗暂停、波次结算、胜利/失败弹窗）；`worldMode.ts` 约 1693 → 1618 行。
- 存档升级：`src/client/save.ts` 使用 `{ version: 2, data }` 信封、迁移链与 `unknown` 运行时归一化，保留旧 v1 key 自动迁移。
- 在线协议：新增 `src/online/protocol.ts` 共享判别联合类型与 `parseClientMessage` / `parseServerMessage`；`online.ts`、`arenaMode.ts`、`server/server.ts` 已移除在线消息的 `any`。
- 安全网：新增 `tests/save.test.ts`（5 项）与 `tests/server.test.ts`（3 项：协议校验、快速匹配、自建房间/断线判负）；加上 `tests/progression.test.ts`、`tests/architecture.test.ts` 等共 61 项测试通过；`package.json` 新增 `npm run check`。
- 竞技场视图拆分：新增 `src/client/arenaTrainingUI.ts`（训练面板模板、预设/滑条事件、统计文本）、`src/client/arenaOnlineUI.ts`（连接中断/结算弹窗、在线 HUD、比分与横幅文本）、`src/client/arenaHubUI.ts`（准备区按钮绑定与 HUD 清理）；`arenaMode.ts` 约 1206 → 1075 行。
- 世界视图补充：新增 `src/client/worldUI.ts`（暂停面板、旧竞技场入口弹窗、任务/玩家 HUD 渲染）；`worldMode.ts` 约 1618 → 1590 行，并修复了若干被破坏的中文提示文案。
- 谜题视图拆分：删除 727 行的 `src/client/puzzlesUI.ts`，拆为 `progressActions.ts`、`loreUI.ts`、`mapUI.ts`、`noticeUI.ts`、`puzzleHintsUI.ts`、`logicPuzzleUI.ts`、`deadlockPuzzleUI.ts`、`beaconPuzzleUI.ts`。
- 竞技场控制器：新增 `arenaTrainingMode.ts`、`arenaOnlineMode.ts`、`arenaStage.ts`、`arenaContent.ts`、`arenaTypes.ts`；`arenaMode.ts` 约 1075 → 233 行，训练与在线对局不再堆在入口类中。
- 世界遭遇控制器：新增 `worldEncounter.ts`、`worldEncounterSim.ts`、`worldEncounterResult.ts`、`worldEncounterHost.ts`；`worldMode.ts` 约 1590 → 940 行，战斗循环/波次/结算从探索模式剥离。
- 架构护栏：`tests/architecture.test.ts` 增至 4 项，新增运行时显式 `any` 检查与文件行数预算；当前共 90 项测试通过。
- PVE 纯规则与测试：新增 `src/sim/pveSettlement.ts`（跨波 carry、模式奖励、熟练度/护甲结算、失败快照恢复）与 `src/sim/pveEncounterBuilder.ts`（快慢刀、词缀数值、carry 与护甲耐久构建）；`worldEncounterResult.ts` 只保留世界放置与弹窗编排。新增 `tests/pveSettlement.test.ts`（5 项）与 `tests/pveEncounterBuilder.test.ts`（6 项），当前共 74 项测试通过。
- 玩法纵深（精英词缀）：`src/sim/pveEncounters.ts` 新增铁壁/嗜血/迅捷词缀；词缀只修改生命、伤害、移速、吸血与 AI 倾向，不改变任何动作前摇、hitTicks 或读招窗口；试炼与巡逻波次已接入，HUD 敌人名显示词缀标签。
- 在线多流派与拆分：`src/online/protocol.ts` 增加 `ONLINE_KIT_IDS` / `OnlineKitId` 白名单与 `hello.kit` 校验；服务端按玩家所选 T1 流派（长剑/锤盾/长枪/战斧）构建双方 `CombatSim`，准备区增加流派选择。`arenaOnlineMode.ts` 缩至约 384 行，传输/快照抽到 `arenaOnlineTransport.ts`（约 294 行），两者均回到 400 行目标内。
- PVE 经济与补给：新增 `src/sim/economy.ts`（绷带 12 金币 / 条、上限 9 条、原子购买），军械架增加购买绷带入口；`pveSettlement.ts` 对每个被击败的词缀敌人额外结算 10 金币，胜利弹窗展示精英战利品；新增 `tests/economy.test.ts`（2 项）与精英战利品结算测试。
- 冒烟与模板工作流：`scripts/smoke.mjs` 与 `npm run smoke` 固化真实流程验证；`server/dev.ts` 与 `predev:ui` 自动执行 `scripts/build-html.mjs`，避免模板更新后 `index.html` 过期。
- 战斗可读性与变化：敌人 HUD 增加词缀徽标与悬停说明；巡逻队改为 3 套确定性轮换阵容（弩盾 / 剑斧 / 弩斧），按累计击杀数每 2 杀轮换一次。
- 悬赏遭遇：灰栎村告示板新增可重复接取的「悬赏 · 流亡队长」，使用铁壁盾卫 + 嗜血队长组合、试炼级数值缩放、80 金币 + 3 绷带 + 每词缀 10 金币精英战利品；`resolveEncounterResult` 保留玩家位置，不强制传送回营地。
- Demo v1.0 收尾：新增 `src/sim/worldClock.ts`、`src/client/worldAtmosphere.ts` 与 HUD 时钟，补齐 M2 昼夜/天气；新增 `src/puzzles/sevenLaws.ts`、`src/client/sevenLawsUI.ts` 与 `src/client/lawLandmarks.ts`，补齐索引/归纳/试炼/言灵四律交互机关并接入世界交互点与 `solvedPuzzles` 存档。
- 范围文档：新增 `docs/DemoCompletionPlan.md`，明确 Demo v1.0 纳入项与 Post-MVP P3/P4 排除项；当前 90 项测试通过。
- 物理架构基线与首版实现：新增 `docs/PhysicsEngineSpec.md`、`docs/PhysicsReferences.md`，确定 v1.1 物理战斗分层、固定 60Hz、确定性纪律与 P0–P8 顺序；首版 PvP `finisher` 受限击飞新增纯规则模块 `src/sim/combatPhysics.ts`（无 DOM/随机数/`Math.hypot`），接入 `combatSim.ts`、在线协议/快照、客户端高度与落地反馈，并新增 `tests/combatPhysics.test.ts` 5 项测试（该步完成时 95 项通过）。
- 物理核心 P0–P2：新增 `src/core/{vec3,quat,detMath}.ts` 与 `src/sim/physics3d/{types,shape,broadphase,narrowphase,queries,solver,world}.ts`，实现确定性数学、动态 AABB 树、解析窄相与 OBB 四点点流形、子步进序列冲量、摩擦/恢复、岛睡眠、射线查询与状态哈希；新增 `docs/physics/00–07` 实现文档与 13 项专项测试（`tests/physicsMath/physicsGeometry/physicsWorld.test.ts`），该步完成时 108 项测试通过；游戏战斗逻辑尚未切换到新内核。
- 物理属性 P3（部分）：新增 `src/sim/attributes.ts`，为 `GearMeta` 补全 `weight`（kg），接入 `FighterConfig.strength`，移动速度改由 `mobility` 派生，PvP `finisher` 击飞按攻防有效质量/攻击权重缩放；存档升级 v3（`attributes.strength`，v1/v2 自动迁移）；新增 `tests/attributes.test.ts` 4 项（该步完成时 113 项通过）；角色胶囊与场景物理碰撞仍待接入。
- 胶囊接触与控制器 P3：新增 `src/sim/physics3d/capsuleBox.ts`（将 capsule-box 接触从窄相拆分以控制文件规模）与 `controller.ts::CapsuleController`（分段移动、迭代推出、贴地与滑墙，仅静态/运动学体阻挡）；新增 2 项测试，当前共 115 项测试通过；游戏角色控制接入与动态道具推挤留待 P3 收尾/P5。
- 可破坏物 P5（首块）：新增 `src/data/destructibles.ts`（材料/规格/固定掉落/训练场布局）与 `src/sim/destructibles.ts`（脉冲伤害、链式目标、状态创建）；`CombatSim` 接入道具命中、`prop.damaged/destroyed` 事件、链式深度 2 与固定掉落；在线协议/快照与训练场网格/反馈同步；新增 `tests/destructibles.test.ts` 3 项，当前共 118 项测试通过，smoke 通过。
- 投射物 P5（扫掠核心）：新增 `src/sim/projectiles.ts`（固定容量弹池、线段-圆目标扫掠、场地墙退出检测、同 t 确定性排序、高速不穿透）与 `tests/projectiles.test.ts` 4 项，当前共 122 项测试通过；crossbow 动作与伤害管线接线待下一步完成。
- 投射物 P5（crossbow 接线）：`CombatSim` 的 `Weapon.Crossbow` 攻击在 hitTick 生成弹体（48/54 m/s、阵营过滤、按动作记录 lane/damageMul），命中时生成延迟 `HitRequest` 复用格挡/闪避/护甲/伤害结算，命中道具则走 `damageProp`；crossbow 不再走解析长距离即时命中；新增 2 项接线测试，共 124 项测试通过，smoke 通过。
- 场景障碍 P3/P5 集成：`CombatSim` 为道具创建 `PhysicsWorld` 静态盒并实例化 `CapsuleController`；地面移动、dodge、warp 走 `moveWithObstacles`，道具销毁时移除对应静态体；无道具时保持原路径。新增障碍阻挡/破坏后通行测试，共 125 项测试通过，smoke 通过。
- 弹体快照与表现：`CombatSnapshot.projectiles` 与在线协议校验新增 `ProjectileSnapshot`；`src/client/projectileView.ts` 用共享几何/材质池渲染活动弹体；`CombatSession`（训练/PvE）与 `ArenaOnlineMode` 每帧同步，在线客户端通过服务器快照看到弩箭飞行。
- P6 视觉物理：新增 `src/sim/visualPhysics.ts`（确定性 `FragmentSystem`、`stepVerlet` 链式/简化布娃娃积分器，使用事件 seed 与固定容量）、`tests/visualPhysics.test.ts` 4 项；`CombatFX.propBurst` 在 `prop.destroyed` 时生成共享几何/材质碎片与尘土环并按寿命回收；`prop.destroyed` 事件新增 `kind/visualSeed` 并同步协议；当前共 129 项测试通过，smoke 通过。
- P4 冲量收尾：`CombatSim` 普通命中/格挡/破防的 `push` 改为 `attackWeightFactor × pushback × 450 / defenderEffectiveMass` 的水平滑动速度，`slideVelocities` 每 tick 按 0.82 衰减并经 `moveWithObstacles` 移动（可被道具阻挡）；新增轻重甲击退差异测试，共 130 项测试通过，smoke 通过。
- P7 性能初版：新增 `scripts/bench-physics.mjs` 与 `npm run bench:physics`；`PhysicsWorld` 复用状态哈希数组、tick 起始位置数组、位移对象与候选对 Set/key 数组，`refreshBroadphase` 不再每体分配位移对象；12 活跃体 3000 tick 实测 p95≈0.3ms；完整零分配仍需把窄相接触对象与求解临时向量池化。
- P7 求解标量化：新增 `src/sim/physics3d/solverScalar.ts`（`prepareManifold` 每 tick 预计算接触有效质量/soft bias，`applyWarmStart/solveManifold` 纯标量无临时向量），`world.ts` 接入；12 活跃体基准 mean≈0.13ms、p95≈0.24ms；130 项测试与 smoke 通过；窄相接触池尚未完成。
- P7 接触池：新增 `src/sim/physics3d/pool.ts` 池化 `ContactPoint`，`collectManifolds` 复用流形数组并直接复用窄相接触数组，`CapsuleController` 每轮扫描重置；消除每 tick 接触对象复制；130 项测试与 smoke 通过，窄相小数组/结果对象与闭包仍待池化。
- P8 查询补齐：`queries.ts` 新增解析 `capsule raycast`（无限圆柱 + 上下球帽，命中返回法线与 t），新增 1 项测试，共 131 项测试通过；`docs/physics/08-ccd-queries.md` 记录当前查询与未实现 CCD/shape cast 范围。
- P8 收尾：`PhysicsWorld.shapeCastCapsule`（16 步扫掠 + 8 次二分细化，静态/运动学体与平面）与 `src/sim/physics3d/xpbd.ts`（XPBD 距离约束柔度/迭代稳定性实验）落地；新增 shape cast、XPBD 与接触池大小稳定测试，共 134 项测试通过。
- P8 查询与流形池：新增 `shapeCastSphere/shapeCastBox/overlapShape` 与 `PhysicsWorld.manifoldPool` 对象池；接触池测试同时断言 `manifoldPoolSize()` 稳定；共 134 项测试通过。
- P8 GJK/EPA：新增 `src/sim/physics3d/gjk.ts`（支撑映射、GJK 单纯形最近点、EPA 多面体扩展、单点接触输出）与 `convexHull` 形状 AABB/质量近似；`narrowphase` 对含 `convexHull` 的非平面组合走 GJK/EPA、凸包-平面走顶点解析接触；新增 3 项对照测试，共 137 项测试通过。
- 当前仍未完成的主要债务：`worldMode.ts` 到 960 行架构预算上限；`worldEncounter.ts` 高于 400 行目标；`scenes.ts`、`knight.ts`、`server.ts`、`combatSim.ts` 仍在遗产清单内。新增功能应优先投向 `sim/` 或独立模块，不得继续膨胀这些文件。
