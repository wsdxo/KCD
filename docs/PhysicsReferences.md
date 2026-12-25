# 物理引擎参考资料与阅读地图

> 配套文档：[PhysicsEngineSpec.md](./PhysicsEngineSpec.md)、[物理引擎教程总目录](./physics/README.md)。
> 用途：为 `docs/physics/` 各章节与实现阶段（P0–P8）提供可直接核对的一手资料；教程的写法参考 Ian Millington《Game Physics Engine Development》英文第 2 版的渐进式结构，详见 [附录 C](./physics/17-references.md)。
> 原则：优先官方源码、作者原文、GDC 官方页面与 DOI；中文文章只作辅助理解，不替代一手资料。

## 1. 先看什么：按角色的最短路径

| 你的目标 | 先读 | 再读 |
| --- | --- | --- |
| 完全没写过物理引擎 | [Millington 第 2–17 章](https://www.elsevier.com/books/game-physics-engine-development/millington/978-0-12-381976-5)、[Baraff & Witkin 课程笔记](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf) | [House & Keyser](https://doi.org/10.1201/9781315373140)、[Ericson 第 3/4/5 章](https://doi.org/10.1201/b14581) |
| 实现碰撞与接触 | [GDC 2005 Iterative Dynamics](https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf)、[GDC 2009 Modeling and Solving Constraints](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf) | [Box2D-Lite](https://github.com/erincatto/box2d-lite)、[Allen Chou 约束系列](https://allenchou.net/2013/12/game-physics-constraints-sequential-impulse) |
| 做稳定的现代求解器 | [Catto Solver2D](https://box2d.org/posts/2024/02/solver2d/)、[Soft Constraints GDC 2011](https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf) | [Box2D v3 源码](https://github.com/erincatto/box2d)、[Jolt Physics](https://github.com/jrouwe/JoltPhysics)、[Jolt 架构文档](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) |
| 做 3D 角色与工程化 | [Jolt GDC 2022](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon)、[Box3D](https://github.com/erincatto/box3d) | [Jolt 源码](https://github.com/jrouwe/JoltPhysics)、[Rapier](https://github.com/dimforge/rapier) |
| 做确定性联网/回放 | [Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)、[Jolt 架构文档](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) | [Box2D v3](https://github.com/erincatto/box2d)、[Jolt Determinism 讨论与实际项目经验](https://github.com/jrouwe/JoltPhysics) |
| 了解前沿与下一代求解器 | [XPBD 2016](https://doi.org/10.1145/2994258.2994272)、[Rigid Body XPBD 2020](https://matthias-research.github.io/pages/publications/PBDBodies.pdf) | [AVBD 2025](https://doi.org/10.1145/3731195)、[AVBD 项目页](https://graphics.cs.utah.edu/research/projects/avbd/) |

## 2. 书籍

### 2.1 入门与完整实现

- **Ian Millington, *Game Physics Engine Development*, 2nd ed., Morgan Kaufmann, 2010** — [出版社页面](https://www.elsevier.com/books/game-physics-engine-development/millington/978-0-12-381976-5)
  - 适合从零实现：粒子 → 质量集合 → 刚体 → 碰撞检测 → 接触物理 → 稳定性与优化。
  - 对应本项目：`docs/physics/01–07` 的基础直觉；Cyclone 源码结构可用于对照“引擎对象如何组织”。
  - 注意：数学推导较浅，现代软约束/子步内容需补读 GDC 与 Box2D v3。

- **Donald H. House & John C. Keyser, *Foundations of Physically Based Modeling and Animation*, CRC Press, 2016** — [DOI](https://doi.org/10.1201/9781315373140)
  - 特点：从物理建模到数值积分、刚体、碰撞与约束、铰接体，数学与伪代码平衡好，配有中文译本《基于物理的建模与动画》。
  - 对应本项目：`02` 刚体与惯量、`03` 数值积分、`06` 约束、`10` 视觉物理；适合没有物理基础的读者作为主教材。

### 2.2 碰撞检测与几何

- **Christer Ericson, *Real-Time Collision Detection*, Morgan Kaufmann, 2005** — [DOI](https://doi.org/10.1201/b14581) / [作者站点](https://realtimecollisiondetection.net)
  - 碰撞检测的“字典”：球/胶囊/盒/凸包、最近点、SAT、GJK/EPA、BVH、空间划分、数值鲁棒性。
  - 对应本项目：`05-narrowphase.md`、`04-broadphase.md`、`08-ccd-queries.md`。实现最近点、线段-线段、OBB SAT 前先对照第 5/6/9 章，避免照抄网络博客中的错误公式。

### 2.3 物理建模经典讲义

- **David Baraff & Andrew Witkin, *Physically Based Modeling*（SIGGRAPH 1997/2001 课程笔记）** — [Rigid Body Simulation I（PDF）](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf)
  - 覆盖微分方程、粒子、刚体、约束、碰撞力学；推导严谨，是理解“为什么公式长这样”的源头材料。
  - 对应本项目：`02-rigid-body-dynamics.md`、`03-integration-determinism.md`。

### 2.4 其他可查阅

- **David H. Eberly, *Game Physics***（Geometric Tools）—— 适合查几何距离、碰撞与数值方法；与 Ericson 互补。作者站点：<https://www.geometrictools.com/>。
- **David M. Bourg & Bryan Bywalec, *Physics for Game Developers*, 2nd ed.** —— 面向游戏案例的入门读物；粒子/弹道/基础刚体部分适合快速热身，深度不如 House & Keyser。

## 3. GDC 演讲与课程

### 3.1 Erin Catto / Box2D 系列（必读）

官方汇总页：[Box2D Publications](https://box2d.org/publications/)（包含每场演讲的幻灯片、论文、视频与源码链接）。

| 年份/标题 | 直接链接 | 本项目对应内容 |
| --- | --- | --- |
| GDC 2005, *Iterative Dynamics with Temporal Coherence* | [PDF](https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf) | 约束、顺序冲量、时间相干性；`06` |
| GDC 2006, *Sequential Impulses* | [Box2D-Lite 教程 PDF](https://github.com/erincatto/box2d-lite/blob/master/docs/GDC2006_Catto_Erin_PhysicsTutorial.pdf) | 最小可运行求解器、接触/摩擦实现；`06–07`、P2 |
| GDC 2007, *Contact Manifolds* | 见 [Publications](https://box2d.org/publications/) | 接触点裁剪与流形；`05`、P1 |
| GDC 2009, *Modeling and Solving Constraints* | [PDF](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf) | Jacobian、约束类型、软约束基础；`06` |
| GDC 2010, *Computing Distance using GJK* | 见 [Publications](https://box2d.org/publications/) | GJK 单纯形与支撑映射；`05`、P8 |
| GDC 2011, *Soft Constraints* | [PDF](https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf) | ODE 的 CFM/ERP 与频率/阻尼比推导；`06–07` |
| GDC 2013, *Continuous Collision* | 见 [Publications](https://box2d.org/publications/) / [GDC 2013 录像归档](https://archive.org/details/GDC2013Catto) | 扫掠、TOI、保守推进与推测接触；`08`、P5 |
| GDC 2014, *Understanding Constraints* | 见 [Publications](https://box2d.org/publications/) | 从约束视角统一接触、关节、角色求解；`06`、`09` |
| GDC 2019, *Dynamic Bounding Volume Hierarchies* | [PDF](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf) | 动态 AABB 树插入/旋转/查询；`04`、P1 |
| Blog 2024, *Solver2D* | [文章](https://box2d.org/posts/2024/02/solver2d/) | NGS、Soft Constraints、TGS Soft/Soft Step 的演化；`06` |

补充：Catto 的 [Box2D 官网](https://box2d.org/)、[Box2D GitHub](https://github.com/erincatto/box2d)、[Box2D-Lite GitHub](https://github.com/erincatto/box2d-lite)、2026 年发布的 [Box3D](https://github.com/erincatto/box3d)。Box3D 把 Box2D v3 的 C API、子步求解、CCD、图着色、数据导向设计扩展到 3D，是“如何组织现代 C 物理引擎”的最新参考，但项目仍年轻，适合读架构与源码，不建议作为本项目的运行时依赖。

### 3.2 其他重要 GDC / 行业分享

- **Jorrit Rouwe, GDC 2022, *Architecting Jolt Physics for 'Horizon Forbidden West'*** — [GDC Vault](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon) / [演讲资料页](http://jrouwe.nl/architectingjolt)
  - 重点：物理系统如何与多线程游戏对象更新协作、流式加载、批量创建/删除体、碰撞查询并行、内存与确定性设计。
  - 对应本项目：`11-performance-data-oriented.md`、P7；不必照搬多线程，但要学习“不要无谓唤醒、批处理、稳定 ID”的工程原则。

- **GDC 2013, *Physics for Game Programmers* 物理教程** — [Catto 连续碰撞录像（Internet Archive）](https://archive.org/details/GDC2013Catto)
  - 同场还有 Dirk Gregorius 的 *The Separating Axis Test*、Gino van den Bergen 的碰撞检测讲座；完整目录见 GDC Vault 的 [Physics for Game Programmers](https://gdcvault.com/play/1017643/contactUs)。
  - 对应本项目：`05-narrowphase.md`（SAT/裁剪）。

- **Dirk Gregorius, GDC 2013/2014 物理教程（SAT、接触点生成）** — Valve 的演讲存档入口可从 [演讲索引](https://gdcvault.com/play/1017643/contactUs) 与 GDC 2013/2014 物理教程查找；社区整理的路径见 [Gamedev 讨论](https://gamedev.net/forums/topic/713660-collision-points-detection)。
  - 核心：参考面/入射面、裁剪、4 点流形；对应 `05-narrowphase.md`。

## 4. 开源项目与源码阅读地图

> 许可提示：Box2D/Box3D 为 MIT，Jolt 为 MIT，Rapier 为 Apache-2.0，Bullet 为 zlib（部分目录有其他许可），qu3e 为 zlib。学习算法后必须用本项目风格重新实现，不整段复制第三方源码。

| 项目 | 链接 | 阅读重点 | 对应本项目 |
| --- | --- | --- | --- |
| **Box2D v3** | <https://github.com/erincatto/box2d> | 数据导向 C 结构、动态 AABB 树、Soft Step、接触流形、CCD、sleep、跨平台确定性 | 首选总参考；`04–08`、P1–P2 |
| **Box2D-Lite** | <https://github.com/erincatto/box2d-lite> | 最小顺序冲量实现（约 1000 行）：Arbiter、Clip、Collide、solver | 第一次实现求解器时逐行对照；P2 教学基线 |
| **Solver2D** | <https://github.com/erincatto/solver2d> | NGS / Soft Constraints / TGS / XPBD 并列实验平台 | 比较求解器写法的实验场；P8 |
| **Box3D** | <https://github.com/erincatto/box3d> | Box2D v3 的 3D 版本：凸包、胶囊、网格、复合形状、soft step、CCD、图着色 | 3D 形状与数据布局的最新参考；P8 |
| **Jolt Physics** | <https://github.com/jrouwe/JoltPhysics> / [架构文档](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) | BodyID + 序列号、锁接口、岛并行、接触约束、CCD、CharacterVirtual、确定性宏 | 3D 工程架构与 API 设计；`09`、`11`、P7–P8 |
| **Rapier** | <https://github.com/dimforge/rapier> / [确定性文档](https://rapier.rs/docs/user_guides/rust/determinism/) | 跨平台确定性条件、SIMD/并行与 determinism feature 的冲突、快照/序列化 | `03`、P7；确定性等级 D3 研究 |
| **Bullet Physics** | <https://github.com/bulletphysics/bullet3> | GJK/EPA、接触缓存、连续碰撞、约束求解的经典实现 | 作为通用 3D 对照；查 GJK/EPA 与旧式 SI 实现 |
| **qu3e** | <https://github.com/RandyGaul/qu3e> | 轻量 3D 刚体引擎：盒体、顺序冲量、场景/体/接触组织 | 小型 3D 教学实现；P1–P2 对照 |
| **Avian Physics** | <https://github.com/Jondolf/avian> / [0.1 发布说明](https://joonaa.dev/blog/06/avian-0-1) | 从 XPBD 切换到 TGS Soft 的现代 Rust 实现、CCD、碰撞管线重构 | 理解“为什么刚体接触选 TGS Soft”；P2/P8 |

### 4.1 建议源码阅读顺序

1. **Box2D-Lite**：`Arbiter`、`World::Step`、`Joint`、`Collide` —— 看清顺序冲量的最小闭环。
2. **Box2D v3**：`body` → `broad_phase` / `dynamic_tree` → `contact` / `manifold` → `contact_solver` → `solver` → `island` → `physics_world`。
3. **Jolt**：先读 `Docs/Architecture.md`，再看 `PhysicsSystem` 主循环、`ContactConstraintManager`、`CharacterVirtual`、`BodyInterface` 的并发访问语义。
4. **Rapier**：读确定性文档 + `dynamics/solver` 的并行/批处理接口，了解 feature 开关如何影响浮点结果。
5. **Box3D**：只挑 3D 凸包/网格/角色/CCD 相关模块，与 Box2D v3 对照。

## 5. 论文与技术报告

### 5.1 基于位置的动力学与前沿求解器

- **Macklin, Müller, Chentanez (2016), *XPBD: Position-Based Simulation of Compliant Constrained Dynamics*** — [DOI](https://doi.org/10.1145/2994258.2994272) / [作者博客说明](https://blog.mmacklin.com/2016/09/15/xpbd/)
  - 贡献：柔度 `α` + 拉格朗日乘子，使约束刚度不随迭代次数/步长变化；提供约束力估计。
  - 对应本项目：`12-frontier.md`；视觉布料/链条与 P8 `SolverBackend`。

- **Müller, Macklin, Chentanez, Jeschke, Kim (2020), *Detailed Rigid Body Simulation with Extended Position Based Dynamics*** — [PDF](https://matthias-research.github.io/pages/publications/PBDBodies.pdf) / [DOI](https://doi.org/10.1111/cgf.14105)
  - 贡献：把 XPBD 扩展到刚体接触、关节、软体交互，始终使用最新约束方向，抗高速旋转与高冲击。
  - 对应本项目：P8 刚体 XPBD 实验与高级布娃娃/软体。

- **Chen, Ma, Fedkiw, Teran (2023), *Primal Extended Position Based Dynamics for Hyperelasticity*** — [DOI](https://doi.org/10.1145/3623264.3624437)
  - 贡献：指出 XPBD 对非线性超弹性收敛的局限并给出改进；适合作为“前沿也有边界”的案例。

- **Giles, Diaz, Yuksel (2025), *Augmented Vertex Block Descent (AVBD)*** — [DOI](https://doi.org/10.1145/3731195) / [项目页](https://graphics.cs.utah.edu/research/projects/avbd/)
  - 贡献：增广拉格朗日 + 块坐标下降，少迭代下处理硬约束、高刚度比、堆叠摩擦与软体；GPU 实现面向大规模场景（论文报告百万级物体）。
  - 对应本项目：P8 调研；不进入 v1.1 运行时。注意官方数据来自 GPU 并行实现，不能直接推导为 CPU 小场景优于 Soft Step。

- **Giles & Andrews (2024), *Adaptive Sub-stepping for Constrained Rigid Body Simulations*** — [DOI](https://doi.org/10.1145/3677388.3696331)
  - 贡献：按约束误差自适应选择子步，对理解“固定 4 子步 vs 自适应子步”的取舍有帮助。

- **Tobin & Rucker (2026), *Orientation in Extended Position-Based Dynamics: Application to Rigid Bodies and Cosserat Rods*** — [arXiv](https://arxiv.org/abs/2608.23606)
  - 贡献：用 Lie 理论处理 SO(3) 旋转约束，改进刚体 XPBD 动态一致性；非常新，适合作为旋转流形与前沿阅读，不并入 v1.1。

- **Bender, Müller, Macklin (2017), *A Survey on Position Based Dynamics***（Eurographics Tutorials）
  - 适合系统了解 PBD/XPBD 家族、约束投影与稳定性；可按标题检索最新版。对应 `12-frontier.md`。

### 5.2 碰撞检测与距离查询

- **Ericson, *Real-Time Collision Detection*** — 见第 2.2 节；GJK/EPA、SAT、最近点、BVH 的标准参考。
- **Gino van den Bergen, *Proximity Queries and Penetration Depth Computation on 3D Game Objects***（GDC 2001）与 **Ray Casting against General Convex Objects with Application to Continuous Collision Detection** —— 通过 [Real-Time Collision Detection 参考文献](https://realtimecollisiondetection.net) 与 [Box2D Publications](https://box2d.org/publications/) 查找；GJK/EPA 与连续 GJK 的原始来源。
- **Brian Mirtich, *Impulse-Based Dynamic Simulation*** 与 **Fast Contact Force Computation for Nonpenetrating Rigid Bodies**（SIGGRAPH 1994）—— 通过 [Ericson 参考文献](https://realtimecollisiondetection.net) 或学术数据库检索；理解冲量法与接触力计算的另一条路线。

### 5.3 连续碰撞与数值方法

- **Erin Catto, GDC 2013, *Continuous Collision*** — 见第 3.1 节；游戏工程中保守推进、扫掠与推测接触的最佳综述。
- **Erwin Coumans, *Continuous Collision Detection and Physics***（2005）—— 可在 Bullet 论文/文档中检索；讨论保守推进、角运动与 TOI。
- **Christer Ericson, *Numerical Robustness***（GDC 2007）—— 通过 [作者站点](https://realtimecollisiondetection.net) 与书籍第 11 章；对应平面/轴容差、共面、退化处理。
- **Glenn Fiedler, *Fix Your Timestep!*** — <https://gafferongames.com/post/fix_your_timestep/>；解释固定步长累加器，对应 `03` 与客户端插值（注意权威物理只接受固定 tick）。

## 6. 文章与教程（辅助理解）

- **Allen Chou, *Game Physics: Resolution – Constraints & Sequential Impulse*** — <https://allenchou.net/2013/12/game-physics-constraints-sequential-impulse>
  - 用矩阵/Jacobian 语言把 SI 讲清楚，适合读完 Catto GDC 2009 后加深理解。
- **Randy Gaul, qu3e 与物理系列文章** — <https://github.com/RandyGaul/qu3e>
  - 轻量 3D 源码，适合看“教学级引擎如何组织盒体与接触”。
- **Erik Onarheim, *Understanding Collision Constraint Solvers*** — <https://www.erikonarheim.com/posts/understanding-collision-constraint-solvers>
  - 对累积冲量夹紧与求解顺序的直观解释；注意其代码片段是教学简化，不能替代 Box2D 的流形/热启动细节。
- **Catto, *Solver2D*** — <https://box2d.org/posts/2024/02/solver2d/>
  - 把 NGS、软约束、子步求解并列比较；对理解为什么 Box2D v3 选择 Soft Step 极有帮助。
- **Rapier 官方博客，*Announcing the Rapier physics engine*** — <https://dimforge.com/blog/2020/08/25/announcing-the-rapier-physics-engine/>
  - 看性能、并行与确定性功能的工程取舍。

## 7. 实现主题 → 首选资料映射

| 实现主题 | 先读（一手） | 对照源码/文章 | 本项目文档 |
| --- | --- | --- | --- |
| 向量/四元数/旋转 | [House & Keyser 第 1/9 章](https://doi.org/10.1201/9781315373140)、[Baraff notesd1](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf) | `core/vec3.ts`、`core/quat.ts` 自写测试 | `01-math.md` |
| 半隐式欧拉与稳定性 | [Baraff & Witkin](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf)、[Millington 第 3/10/11 章](https://www.elsevier.com/books/game-physics-engine-development/millington/978-0-12-381976-5) | Jolt `MotionProperties`、Box2D `body.c` | `02`、`03` |
| 动态 AABB 树 | [Catto GDC 2019 PDF](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf) | Box2D `dynamic_tree.c` / `broad_phase.c`；Jolt `BroadPhase` | `04-broadphase.md` |
| 胶囊/盒接触与流形 | [Ericson 第 5 章](https://doi.org/10.1201/b14581)、[Catto GDC 2007](https://box2d.org/publications/) | Box2D `manifold.c`、`collide_*.c`；Jolt `Collision/Collide*.cpp` | `05-narrowphase.md` |
| 顺序冲量与软约束 | [GDC 2005](https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf)、[GDC 2009](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf)、[GDC 2011](https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf) | Box2D-Lite `Arbiter.cpp`；Box2D v3 `contact_solver.c`；Jolt `ContactConstraintManager` | `06`、`07` |
| 摩擦/堆叠/睡眠 | [GDC 2009](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf)、[Solver2D](https://box2d.org/posts/2024/02/solver2d/) | Box2D v3 `island.c`；Jolt `IslandBuilder` | `07` |
| 连续碰撞/投射物 | [Catto GDC 2013](https://box2d.org/publications/)、[Ericson 第 5/9 章](https://doi.org/10.1201/b14581) | Box2D `distance.c` / CCD；Jolt `Physics/CCD` | `08-ccd-queries.md` |
| 胶囊角色控制器 | [Catto GDC 2014](https://box2d.org/publications/)、[Jolt 架构文档](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) | Box2D v3 `mover.c`；Jolt `CharacterVirtual` | `09-character-controller.md` |
| 确定性/回放 | [Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)、[Jolt 架构文档](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) | Box2D v3 确定性说明；Rapier `enhanced-determinism` | `03`、P7 |
| 性能/数据导向 | [Jolt GDC 2022](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon)、[Jolt 架构](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0) | Box2D v3 数据布局；Jolt `BodyManager`、`IslandBuilder` | `11-performance-data-oriented.md` |
| 软体/布料/布娃娃 | [XPBD 2016](https://doi.org/10.1145/2994258.2994272)、[Rigid XPBD 2020](https://matthias-research.github.io/pages/publications/PBDBodies.pdf) | Solver2D XPBD；Avian；Jolt soft bodies/ragdoll | `10`、`12` |
| 最前沿 | [AVBD 2025](https://doi.org/10.1145/3731195)、[Li-group XPBD 2026](https://arxiv.org/abs/2608.23606) | [AVBD 项目页](https://graphics.cs.utah.edu/research/projects/avbd/)、[WebGPU AVBD 实验](https://github.com/HoppCX/avbd-sandbox/) | `12-frontier.md` |

## 8. 阅读纪律

1. **先读问题与假设，再读公式与代码**：每篇资料先确认它解决 2D 还是 3D、速度级还是位置级、静态体还是动态体、刚体还是软体。
2. **每读一个算法，写一个最小测试**：例如读完线段-线段最近点，立即写退化/平行/端点/垂直四类测试，再写实现。
3. **不混用不同约定的公式**：法线方向（A→B 还是 B→A）、接触穿透正负号、四元数乘法顺序、行/列向量约定必须与项目类型注释一致。
4. **以本项目约束裁剪**：Box2D/Jolt 的多线程、SIMD、mesh/heightfield、关节套件不照搬；只取当前阶段需要的机制，并在 `docs/physics/` 记录“为何不采用”。
5. **记录版本与日期**：前沿论文与开源库会更新，`docs/physics/12-frontier.md` 引用时写明版本/日期；v1.1 的默认路径不受新论文影响。
