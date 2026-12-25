# Demo v1.0 完成清单

> 日期：2026-12-25
> 依据：`docs/WebARPG_Plan.md` 第 1.2 节 Demo 边界、第 7 节 M0–M4 里程碑、`docs/WorldLore_CS.md` 第 3.3 节、`README.md` 已知限制。

## 1. 范围定义

本次“完整 Demo”指 **Demo v1.0**：文档第 1.2 节约定的单机微型开放世界 + 独立竞技场/在线 1v1 + 编辑器 + 七律知识线；不包含文档明确归入 Post-MVP 上线后阶段的 P3/P4 内容。

### 纳入本次完成

1. **世界节律（M2 遗漏）**：昼夜时钟、确定性天气、天空/雾/太阳/半球光联动、HUD 时钟与天气显示。
2. **七律知识线补齐**：在已有 时序（符文闸）/ 调度（七锁回廊）/ 传递（烽火十二律）基础上，补齐：
   - 索引之律 · 大索引书库（二分查禁书）
   - 归纳之律 · 训鹰辨药（特征选择 + 逻辑回归训练/验证）
   - 试炼之律 · 习律傀儡（Q-learning 网格策略）
   - 言灵之律 · 回声神谕（离线确定性上下文/证据/幻觉核验）
3. **世界接入**：新区块交互点与程序化地标、统一三层提示、存档 `solvedPuzzles` 记录、帮助文案、测试与冒烟覆盖。
4. **交付验收**：`npm run check`、`npm run smoke`、本地预览 HTTP 200。

### 已在先前迭代完成（本次只做回归与文档同步）

- 战斗内核、四套基础武器与 T2–T4 变体、熟练度/Perk/护甲耐久/绷带/流血。
- PVE 营地、两波试炼、3 套巡逻轮换、词缀精英、悬赏遭遇、精英战利品、军械架绷带补给。
- 在线 1v1 四流派选择、房间码/快速匹配/重赛/断线判负。
- 存档 v2、共享在线协议、模式控制器拆分、架构护栏、`npm run smoke`。

### 明确不纳入 Demo v1.0（文档 Post-MVP P3/P4）

- 2v2 乱斗、非排位锦标赛/MMR、观战、赛季、账号与数据库持久化。
- 外观声望商店、武器涂装/称号/战旗长期追求。
- 坐骑、犯罪/守卫、声望系统、第二区域、共享大世界、4v4 占领。
- 完整经济商店/背包库存、随机词条掉落、复杂对话树、NPC 日程、潜行/撬锁/炼金小游戏。

## 2. 任务清单与验收

| # | 任务 | 关键文件 | 验收 |
|---|---|---|---|
| 1 | 纯时钟与天气模型 | `src/sim/worldClock.ts`、`tests/worldClock.test.ts` | 时间回绕、昼夜/天气确定性、夜晚/雨天视觉参数可测 |
| 2 | 场景氛围与 HUD 时钟 | `src/client/worldAtmosphere.ts`、`worldMode.ts`、`ui.ts`、`template.html` | 探索/战斗时天空、雾、光照随昼夜天气变化，HUD 显示时钟 |
| 3 | 索引之律 | `src/puzzles/sevenLaws.ts`、`tests/sevenLaws.test.ts` | 16 卷书架 4 步内可解，错误选择消耗步数 |
| 4 | 归纳之律 | 同上 | 选定有效特征时验证集 100%，加入噪声特征后验证集下降 |
| 5 | 试炼之律 | 同上 | 平衡奖励参数下 Q-learning 学会避开陷阱到达目标 |
| 6 | 言灵之律 | 同上 | 必需证据齐全时 grounded，缺证据产生幻觉，伪证导致错误 |
| 7 | 四律游戏内视图 | `src/client/sevenLawsUI.ts` | 四机关均可操作、三层提示、解出后写入 `solvedPuzzles` |
| 8 | 世界交互点与地标 | `src/data/world.ts`、`src/client/lawLandmarks.ts`、`worldMode.ts`、`scenes.ts` | 四个交互点可发现、可触发，场景有可辨识地标 |
| 9 | 文档、测试与冒烟 | `README.md`、`docs/*`、`scripts/smoke.mjs` | `npm run check` 与 `npm run smoke` 通过 |

## 3. 完成状态

- [x] 世界节律（`src/sim/worldClock.ts`、`worldAtmosphere.ts`、HUD 时钟）
- [x] 索引之律 · 大索引书库（4 步二分查禁书）
- [x] 归纳之律 · 训鹰辨药（逻辑回归训练/验证 + 过拟合演示）
- [x] 试炼之律 · 习律傀儡（Q-learning 网格 + 奖励塑形）
- [x] 言灵之律 · 回声神谕（上下文/证据/幻觉/来源冲突）
- [x] 世界接入与视觉地标（4 个交互点 + 程序化地标 + 存档 `solvedPuzzles`）
- [x] 文档、全量测试与冒烟（`npm run check`：137/137；`npm run smoke` 覆盖四机关与时钟）

## 4. 后续 v1.1「物理战斗」（架构已定，首片已落地）

- 架构基线：[PhysicsEngineSpec.md](./PhysicsEngineSpec.md)，覆盖确定性 3D 战斗物理内核、重量/力量与有效质量、Soft Step 求解、PvE 击飞与 PvP 水平击退、可破坏物、弩箭 CCD、视觉物理、性能预算与 P0–P8 实现顺序。
- 参考资料：[PhysicsReferences.md](./PhysicsReferences.md)，按书籍、GDC 演讲、论文、开源源码与实现主题整理，并给出每章的阅读顺序。
- 当前状态（2026-12-25）：P0–P6 全部物理功能、P7 标量求解/接触点与流形池/基准、P8 capsule 射线、球/盒/胶囊 shape cast、overlapShape、XPBD 距离约束与通用凸体 GJK/EPA 后备已落地；`npm run check` 137/137；剩余仅可选性能微调与前沿后端扩展。
