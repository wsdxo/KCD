# 附录 C 参考资料与阅读地图

本附录给出本书写作时参考的主要书籍、论文、GDC 演讲、开源引擎和文章，并说明它们与 KCD 各章的关系。更细的按主题阅读清单见仓库根目录下的 [PhysicsReferences.md](../PhysicsReferences.md)。

说明：链接指向出版社页面、DOI、作者主页或官方仓库；阅读时优先看一手资料，二手博客只用于辅助理解。开源引擎的许可证各不相同，学习算法后应使用本项目风格重新实现，不要整段复制第三方代码。

## C.1 写作结构参考：Millington 的《Game Physics Engine Development》

**Ian Millington, *Game Physics Engine Development: How to Build a Robust Commercial-Grade Physics Engine for Your Game*, 2nd ed., Morgan Kaufmann, 2010.**

- 出版社页面：<https://www.routledge.com/Game-Physics-Engine-Develpment-How-to-Build-a-Robust-Commercial-Grade/Millington/p/book/9780123819765>
- DOI：<https://doi.org/10.1201/b13170>
- 配套 Cyclone 源码：<https://github.com/idmillington/cyclone-physics>

这本书对本书影响最大的是**教学结构**，而不是具体算法：

1. 从粒子开始，让读者先理解位置、速度、加速度和力；
2. 加入质量集合体、弹簧、约束和简单接触；
3. 再引入旋转、惯量、四元数和刚体；
4. 然后讲碰撞检测管线、包围盒层次和接触生成；
5. 最后讲冲量碰撞、静置接触、摩擦、稳定性与优化；
6. 每章有总结、练习和项目，并讨论不同实现方案的优缺点。

Millington 的英文原版写得直接、口语化，强调“游戏物理追求看起来可信和运行稳定，而不是真正精确”。它也反复提醒读者：书里的方案只是众多方案之一，理解取舍比背公式更重要。本书借用这种“从简单到复杂、每章有算例和项目”的写法，但所有案例、公式推导、伪代码和源码映射都围绕 KCD 的 TypeScript 引擎重新组织。

### C.1.1 原书章节与本书对应

| Millington 第 2 版 | 主要主题 | 本书对应 |
| --- | --- | --- |
| 第 1 章 Introduction | 物理引擎的作用、实现方案、数学概览 | 第 0 章 |
| 第 2 章 The Mathematics of Particles | 向量、积分 | 第 1 章 |
| 第 3、4 章 Laws of Motion / Particle Physics Engine | 粒子、牛顿定律、弹道 | 第 2、3 章 |
| 第 5–8 章 Mass Aggregate Physics | 力、弹簧、约束、质量集合体引擎 | 第 6、7、13 章 |
| 第 9–11 章 Rigid-Body Physics | 旋转数学、刚体运动定律、刚体引擎 | 第 1、2、3 章 |
| 第 12、13 章 Collision Detection / Generating Contacts | 宽相、BVH、窄相、SAT、接触生成 | 第 4、5、14 章 |
| 第 14–16 章 Collision Resolution / Friction / Stability | 冲量、摩擦、静置接触、稳定性与优化 | 第 6、7、12 章 |
| 第 17 章 Putting It All Together | 整合引擎与限制 | 第 0、9、10、12 章 |
| 第 18–20 章 Further Topics / 2D / Appendices | 2D 物理、附录与扩展 | 第 8、9、11、13、14 章与附录 |

原书更偏“从零实现一个 C++ 引擎”，本书更偏“理解 KCD 当前 TypeScript 引擎并继续扩展”。两者可以配合读：先读本书第 1–7 章建立直觉，再对照原书第 2–16 章看 Cyclone 的实现选择。

## C.2 系统教材

### C.2.1 House & Keyser

**Donald H. House, John C. Keyser, *Foundations of Physically Based Modeling and Animation*, CRC Press, 2016.**

- DOI：<https://doi.org/10.1201/9781315373140>

特点：从物理建模、数值积分、刚体、碰撞、约束到铰接体，数学和伪代码平衡较好。适合作为本书第 1、2、3、6 章的深入教材。它的中文译本也可找到，但术语翻译不一定与代码一致，建议对照英文版阅读公式。

### C.2.2 Ericson

**Christer Ericson, *Real-Time Collision Detection*, Morgan Kaufmann, 2005.**

- DOI：<https://doi.org/10.1201/b14581>
- 作者站点：<https://realtimecollisiondetection.net/>

特点：碰撞检测的“字典”。球、胶囊、盒、凸包、最近点、SAT、GJK/EPA、BVH、空间划分、数值鲁棒性都有系统讲法。对应本书第 4、5、8、14 章。实现线段-线段最近点、OBB SAT、GJK 前，先对照这本书第 5、6、9 章，避免照抄网络博客里的错误公式。

### C.2.3 Baraff & Witkin

**David Baraff, Andrew Witkin, *Physically Based Modeling*（SIGGRAPH 课程笔记）**

- Rigid Body Simulation I：<https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf>
- 课程材料索引可搜索 “Baraff Witkin Physically Based Modeling”。

特点：从微分方程、粒子、刚体、约束到碰撞力学，推导严谨。适合在读完本书第 2、3、6 章后，想弄清“为什么公式长这样”的读者。

### C.2.4 其他书籍

- **David H. Eberly, *Game Physics***：几何距离、碰撞、数值方法，和 Ericson 互补；作者站点 <https://www.geometrictools.com/>。
- **David M. Bourg, Bryan Bywalec, *Physics for Game Developers*, 2nd ed.**：面向游戏案例的入门读物，粒子、弹道和基础刚体适合热身。
- **Ian Millington, *Game Physics Engine Development***：见 C.1，是本书写作结构的主要参考。

## C.3 GDC 演讲与课程

### C.3.1 Erin Catto / Box2D 系列

官方汇总页：<https://box2d.org/publications/>

| 资料 | 链接 | 对应章节 |
| --- | --- | --- |
| GDC 2005, *Iterative Dynamics with Temporal Coherence* | <https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf> | 第 6 章 |
| GDC 2006, *Sequential Impulses* | <https://github.com/erincatto/box2d-lite/blob/master/docs/GDC2006_Catto_Erin_PhysicsTutorial.pdf> | 第 6、7 章 |
| GDC 2007, *Contact Manifolds* | 见公开资料页 | 第 5 章 |
| GDC 2009, *Modeling and Solving Constraints* | <https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf> | 第 6、7 章 |
| GDC 2010, *Computing Distance using GJK* | 见公开资料页 | 第 14 章 |
| GDC 2011, *Soft Constraints* | <https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf> | 第 6、7 章 |
| GDC 2013, *Continuous Collision* | 见公开资料页 | 第 8 章 |
| GDC 2019, *Dynamic Bounding Volume Hierarchies* | <https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf> | 第 4 章 |
| Blog 2024, *Solver2D* | <https://box2d.org/posts/2024/02/solver2d/> | 第 6、7、13 章 |

### C.3.2 Jolt 与其他行业分享

- **Jorrit Rouwe, GDC 2022, *Architecting Jolt Physics for 'Horizon Forbidden West'***：<https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon>。对应第 12 章的性能、内存、并行和确定性。
- **GDC 2013 Physics for Game Programmers**：包含 Catto 的连续碰撞、Dirk Gregorius 的 SAT、Gino van den Bergen 的碰撞检测讲座。对应第 5、8、14 章。

## C.4 论文与技术报告

### C.4.1 PBD / XPBD

- **Macklin, Müller, Chentanez (2016), *XPBD: Position-Based Simulation of Compliant Constrained Dynamics***：<https://doi.org/10.1145/2994258.2994272>。本书第 13 章的直接来源。
- **Müller, Macklin, Chentanez, Jeschke, Kim (2020), *Detailed Rigid Body Simulation with Extended Position Based Dynamics***：<https://matthias-research.github.io/pages/publications/PBDBodies.pdf>。把 XPBD 扩展到刚体接触、关节和软体。
- **Bender, Müller, Macklin (2017), *A Survey on Position Based Dynamics***：Eurographics Tutorials，适合系统了解 PBD/XPBD 家族。
- **Giles, Diaz, Yuksel (2025), *Augmented Vertex Block Descent (AVBD)***：<https://doi.org/10.1145/3731195>，项目页 <https://graphics.cs.utah.edu/research/projects/avbd/>。前沿探索，适合了解 GPU 大规模约束求解的取舍。
- **Giles & Andrews (2024), *Adaptive Sub-stepping for Constrained Rigid Body Simulations***：<https://doi.org/10.1145/3677388.3696331>。对应第 3、7 章的子步话题。

### C.4.2 碰撞检测与冲量法

- **Gino van den Bergen**, GJK/EPA 与连续碰撞相关论文：可从 Ericson 参考文献和 Box2D Publications 追溯。
- **Brian Mirtich**, *Impulse-Based Dynamic Simulation* 与 *Fast Contact Force Computation for Nonpenetrating Rigid Bodies*：理解冲量法和接触力计算的另一条路线。
- **Erwin Coumans**, *Continuous Collision Detection and Physics*（2005）：Bullet 中的 CCD 与保守推进。
- **Christer Ericson**, *Numerical Robustness*（GDC 2007）：平面/轴容差、共面、退化处理。

## C.5 开源引擎与源码

| 项目 | 链接 | 阅读重点 | 对应章节 |
| --- | --- | --- | --- |
| Cyclone | <https://github.com/idmillington/cyclone-physics> | Millington 原书配套 C++ 引擎，粒子/刚体/碰撞/接触 | 第 1–7、14 章 |
| Box2D v3 | <https://github.com/erincatto/box2d> | 动态 AABB 树、Soft Step、接触、CCD、睡眠、数据导向 | 第 4–8、12 章 |
| Box2D-Lite | <https://github.com/erincatto/box2d-lite> | 最小顺序冲量实现，Arbiter/Clip/Collide/solver | 第 5–7 章 |
| Box3D | <https://github.com/erincatto/box3d> | Box2D v3 的 3D 版本：凸包、胶囊、Soft Step、CCD | 第 4–8、14 章 |
| Jolt Physics | <https://github.com/jrouwe/JoltPhysics> | 3D 工程架构、并行岛、接触约束、CharacterVirtual、确定性 | 第 4–9、12 章 |
| Rapier | <https://github.com/dimforge/rapier> | 跨平台确定性、并行、快照/序列化 | 第 3、12 章 |
| Bullet | <https://github.com/bulletphysics/bullet3> | GJK/EPA、接触缓存、旧式 SI、CCD | 第 5、8、14 章 |
| qu3e | <https://github.com/RandyGaul/qu3e> | 轻量 3D 刚体引擎，盒体与顺序冲量 | 第 4–7 章 |

阅读第三方源码时，建议先看最小实现（Box2D-Lite、Cyclone、qu3e），再看完整引擎（Box2D v3、Jolt）。每读一个模块，问三个问题：

1. 它的输入输出是什么？
2. 它用什么数据结构保存跨帧状态？
3. 它如何避免退化、抖动和不确定顺序？

## C.6 文章与教程

- **Glenn Fiedler, *Fix Your Timestep!***：<https://gafferongames.com/post/fix_your_timestep/>。固定步长、累加器和渲染插值的经典解释，对应第 3 章。
- **Allen Chou, *Game Physics: Resolution – Constraints & Sequential Impulse***：<https://allenchou.net/2013/12/game-physics-constraints-sequential-impulse/>。用矩阵/Jacobian 语言讲顺序冲量，适合读完第 6 章后加深。
- **Randy Gaul, qu3e 与物理系列文章**：<https://github.com/RandyGaul/qu3e>。轻量 3D 引擎的组织方式。
- **Box2D Solver2D**：<https://box2d.org/posts/2024/02/solver2d/>。NGS、Soft Constraints、TGS Soft、XPBD 的并列比较，对应第 6、7、13 章。
- **Rapier Determinism 文档**：<https://rapier.rs/docs/user_guides/rust/determinism/>。跨平台确定性条件与并行/确定性冲突，对应第 3 章。

## C.7 按目标的阅读路线

**想从零写一个最小引擎**：

1. 本书第 1、2、3 章；
2. Millington 第 2–8 章 + Cyclone 源码；
3. Box2D-Lite 的 `Arbiter`、`Collide`、`World::Step`；
4. 本书第 4–7 章；
5. 自己实现一个 2D 或 3D 小场景。

**想深入碰撞检测**：

1. Ericson 第 3–9 章；
2. 本书第 4、5、14 章；
3. Catto GDC 2007/2019、Dirk Gregorius SAT 讲座；
4. Box2D v3 的 `dynamic_tree`、`manifold`、`collide_*`；
5. Jolt 的 `Collision/Collide*.cpp` 与 `BroadPhase`。

**想做稳定求解器**：

1. 本书第 6、7 章；
2. Catto GDC 2005/2009/2011 与 Solver2D；
3. Box2D v3 `contact_solver`、`solver`、`island`；
4. Jolt `ContactConstraintManager`；
5. 用四箱堆叠做自己的稳定性基准。

**想做角色与玩法**：

1. 本书第 8、9、10 章；
2. Catto GDC 2014、Jolt CharacterVirtual；
3. 对比“运动学控制器”和“动态胶囊”的取舍；
4. 用事件驱动方式把权威物理和视觉物理分开。

**想研究前沿与软体**：

1. 本书第 11、13 章；
2. XPBD 2016、Rigid Body XPBD 2020、PBD Survey；
3. Solver2D 的 XPBD 实验；
4. AVBD 2025、自适应子步论文；
5. 思考这些方法在 CPU 小场景、GPU 大场景和跨平台确定性下的适用边界。

## C.8 引用与版权说明

本书的正文、例题、伪代码和源码映射是围绕 KCD 当前代码原创整理的。Millington 原书只作为教学结构和写作风格参考，正文没有逐句翻译或大段复制原书内容。Cyclone、Box2D、Jolt、Rapier、Bullet 等开源项目分别遵循各自许可证；阅读源码时请保留版权声明，不要把第三方实现整段复制进本项目。
