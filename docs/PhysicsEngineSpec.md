# KCD 物理引擎架构规范（v1.1 物理战斗）

> 状态：架构基线 v1.0，2026-12-25 定稿；实现按 P0–P8 持续推进，当前进度见下方“实现进展”。
> 适用范围：`src/sim` 的确定性 3D 战斗物理内核，以及 `src/client` 的视觉物理层。
> 配套资料：[PhysicsReferences.md](./PhysicsReferences.md)（按主题整理的书籍、GDC 演讲、论文、开源源码与阅读顺序）。
> 实现进展（2026-12-25）：PvP `finisher` 受限击飞、P0–P2 刚体核心、P3 装备属性/存档 v3/胶囊控制器、P4 水平击退冲量模型、P5 可破坏物/弹道/障碍/弹体同步、P6 视觉物理、P7 基准与缓冲复用初版均已落地，见 [docs/physics/00-overview.md](./physics/00-overview.md)。P7 深度零分配与 P8 继续推进。

## 1. 目标与边界

### 1.1 v1.1 体验目标

v1.1 的主题是 **「物理战斗」**。它要解决 Demo v1.0 中“移动与击退只是改坐标”的问题，让以下行为由同一套物理规则自然产生：

- 武器、护甲、角色力量共同决定负重、移动惯性、有效质量与抗击退能力。
- 轻击、重击、破防、格挡、弹反产生不同的冲量与硬直结果。
- 重击与破防能把敌人击退、撞墙；PvE 可击飞并落地，PvP 以 `finisher` 规则允许破防与连段重击终结造成受限小击飞。
- 木箱、木桶、拒马可以被命中、被撞倒或被击碎，掉落实体固定，不使用随机。
- 弩箭等高速投射物不会穿过薄墙体或目标；沙袋、木桩等训练设施能展示冲量差异。
- 角色移动、闪避、突进不会穿模；圆形场地边界既是视觉边界，也是物理约束。
- 所有视觉碎片、披风、布娃娃只读取权威事件，绝不反写战斗结果。

### 1.2 能力目标（项目范围内）

本项目不需要成为通用物理中间件，但在“动作战斗 + 小型可破坏竞技场”这个范围内，能力目标是对标 Box2D v3 / Jolt / Rapier 的同类能力：

| 能力 | v1.1 目标 | 对标参考 |
| --- | --- | --- |
| 刚体动力学 | 静态、运动学、动态刚体；线速度、角速度、惯量张量 | Box2D v3、Jolt |
| 碰撞形状 | 球、胶囊、盒、平面、圆形场地墙；通用凸包作为后期后备 | Jolt、Rapier |
| 宽相 | 增量动态 AABB 树，支持重叠、射线与形状查询 | Box2D Dynamic BVH |
| 窄相 | 球/胶囊/盒解析接触；SAT + 面裁剪生成接触流形；GJK/EPA 后备 | Ericson、Dirk Gregorius |
| 接触求解 | 子步进软约束（Soft Step / TGS Soft）、warm starting、摩擦锥 | Box2D v3、Jolt SII |
| 连续碰撞 | 高速弩箭与高速击飞的扫掠 CCD；普通接触用推测接触 | Catto GDC 2013 |
| 角色控制 | 胶囊运动学控制器、贴地、滑墙、台阶/斜坡容差 | Box2D v3 mover、Jolt CharacterVirtual |
| 查询 | Raycast、SphereCast/CapsuleCast、Overlap | Jolt、Rapier |
| 关节 | 仅保留接口与视觉布娃娃所需的基础约束；玩法实体不需要完整关节套件 | Jolt、Rapier |
| 可破坏物 | 静态/动态道具、HP、固定掉落、碎片视觉事件 | 自研玩法层 |
| 确定性 | 固定步长、稳定排序、状态哈希、回放测试 | Jolt、Rapier、Box2D |
| 性能 | 典型战斗零热路径分配、单 tick 物理 < 1.5ms | Box2D v3 数据导向设计 |

明确不把下列通用引擎能力列为 v1.1 交付：载具、软体/布料/流体、大型地形（heightfield / trimesh 全场景）、大规模多线程岛并行、GPU 求解、完整关节编辑器和跨平台浮点逐位一致。它们保留扩展点，并在第 12 节安排为后续学习与前沿专题。

### 1.3 不变量

以下约束优先级高于任何局部优化：

1. **确定性权威**：相同初始状态、相同输入序列、相同 tick 数，得到逐位一致的状态。
2. **战斗时序不变**：物理只改变位置、速度、姿态与碰撞结果，不改变动作 `startup`、`hitTicks`、格挡/弹反窗口、体力消耗和伤害公式的时序语义。
3. **分层不破**：`src/sim/physics3d` 不依赖 DOM、Three.js、`localStorage`、网络和 `client/`；`src/core` 不依赖 `data/` 与 `sim/`。
4. **视觉不反写**：客户端碎片、布娃娃、披风只消费 `SimEvent` 与快照，不能修改 `CombatSim` 状态。
5. **热路径不分配**：稳态 tick 中不创建临时对象、数组或闭包；所有容量有上限并可复用。
6. **可解释**：每次击退/击飞都能追溯到装备重量、力量、动作冲量、有效质量、表面材质与求解器结果。

## 2. 架构总览

### 2.1 核心决策

1. **自研 TypeScript 确定性 3D 内核**，不引入 Rapier、Box2D、Jolt、PhysX 作为运行时依赖。原因是服务器（Node）与浏览器客户端需要共享同一份纯 TS 规则、保持现有 `sim/` 无依赖架构，并满足“可学习、可解释、能逐步扩展到前沿”的目标。
2. **权威物理与视觉物理分离**。战斗内核只模拟对玩法有影响的对象：角色胶囊、场地、可破坏物、弩箭、少量被击飞的动态体。视觉碎片、披风、布娃娃由独立的 `visualPhysics` 积分器在客户端运行。
3. **角色采用“运动学控制 + 受击切换动态体”的混合模型**。站立/移动/闪避期间由控制器决定位移，保证手感与动作时间轴；被重击、破防或击飞时切换为动态刚体，由冲量和重力接管，落地后回到受控状态。
4. **接触求解采用 Soft Step（子步进 + 软约束 + 两阶段 relax）**，对齐 Box2D v3 与 Jolt 的工程实践。XPBD 不作为刚体接触主求解器，但作为软体、布料、视觉链与未来前沿扩展的正式接口保留。
5. **玩法命中判定与物理分离**。近战命中仍由 `inHitShape` 的解析范围/弧度判定，保证公平与可测试；命中后生成“冲量请求”，交给物理系统结算击退、撞墙、击飞和道具破坏。
6. **装备重量与角色力量进入物理模型**。移动速度由负重与力量推导；击退由“攻击冲量 ÷ 有效质量”决定。具体公式见第 6.2 节，数值先按可读公式实现，再用测试校准。

### 2.2 模块与依赖

```text
core/                    纯数学与确定性工具
  vec3.ts                Vec3、点/向量/四元数旋转、AABB
  quat.ts                单位四元数、积分、旋转矩阵
  detMath.ts             确定性 sqrt/clamp/排序/哈希；禁止 Math.hypot/随机数

data/                    静态数据与 schema
  gear.ts                装备 weight（kg）与现有 mods
  combatTypes.ts         FighterConfig.strength、物理事件类型扩展
  destructibles.ts       DestructibleSpec、PropMaterialDef（新）

sim/                     确定性规则
  attributes.ts          重量/力量 → 负重、机动性、有效质量
  physics3d/
    types.ts             BodyId、ShapeDesc、ContactManifold、PhysicsWorldConfig
    broadphase.ts        增量动态 AABB 树与查询
    narrowphase.ts       解析形状测试、SAT 裁剪、GJK/EPA 后备
    solver.ts            接触约束、Soft Step、摩擦、warm starting
    islands.ts           连通分量、睡眠与唤醒
    world.ts             固定步进、步骤编排、事件缓冲
  combatPhysics.ts       战斗状态 <-> 物理世界适配；冲量请求；撞墙/落地事件
  destructibles.ts       可破坏物规则与固定掉落
  projectiles.ts         弩箭/投掷物的弹道与 CCD 命中
  visualPhysics.ts       纯积分器：Verlet 链、碎片、简化布娃娃（可单测）

client/                  编排与表现
  physicsFx.ts           消费物理事件，驱动粒子、碎片、尘土、音效
  physicsProps.ts        可破坏物与弩箭的 Three.js 对象池和插值
  physicsDebug.ts        ?debug=physics 线框、接触点、法线、冲量
```

模块规模继续遵守 [CodeStandards.md](./CodeStandards.md)：新文件目标 ≤ 400 行，超过 600 行必须拆分。`combatSim.ts` 只保留适配调用，不允许把物理实现继续堆进该文件；若接入后超出既有 legacy 预算，应把移动/冲量结算提取到 `combatPhysics.ts`。

### 2.3 每 tick 数据流

```text
输入命令（InputCommand）
        │
        ▼
combatSim：动作时间轴、命中窗、格挡/弹反、伤害/体力判定
        │  （在 hitTick 生成 HitResolution + ImpulseRequest）
        ▼
combatPhysics
  1. 同步角色胶囊、状态（地面/空中）、道具、弩箭到 PhysicsWorld
  2. 施加冲量请求（击退、格挡推离、破防击飞）
  3. PhysicsWorld.step(1/60)：4 个子步 × 240Hz
  4. 读取位置/速度/接触；生成物理事件
        │
        ├──> 回写 CombatantState（pos、y、knockback 状态、stun、倒地/落地 tick）
        └──> SimEvent：physics.impact / body.launched / body.landed /
                      prop.damaged / prop.destroyed
        ▼
CombatSnapshot + events
        │
        ├──> 服务器广播（在线）
        └──> client：插值渲染、视觉物理、粒子、音效、镜头
```

规则：物理事件在 `CombatWorld.step` 末尾统一按“事件类型优先级 + 实体 ID”排序后发出，避免顺序依赖；同一 tick 的命中、冲量、撞墙、落地都基于同一份子步状态，不读渲染帧时间。

### 2.4 在线与单机的权威模型

- 单机：同一进程内的 `CombatSim` 即权威，客户端只读快照。
- 在线：服务器运行同一套 `CombatSim + PhysicsWorld`，客户端发送输入，服务器广播快照与事件。v1.1 **不做客户端物理预测**；客户端只做位置插值与视觉物理。
- 回放：记录每 tick 的输入包与战斗初始化参数；回放必须产生相同状态哈希。物理随机性为零，任何视觉随机性由事件 ID 派生，不进入权威状态。

## 3. 坐标系、单位与确定性

### 3.1 坐标与单位

- 采用米-千克-秒（MKS）。长度 `m`、质量 `kg`、时间 `s`、力 `N`、冲量 `N·s`、角速度 `rad/s`。
- 坐标系与现有一致：`Y` 向上，`X/Z` 为地面平面；`Yaw = 0` 朝向 `+Z`，`forward = (sin(yaw), 0, cos(yaw))`。角色位置 `(x, z)` 仍存于 `CombatantState.pos`，新增 `y`（脚底高度，地面为 0）与 `vy`；动态道具使用完整 `Transform` 与四元数。
- 场景尺度：角色胶囊高约 `1.8m`，半径取 `Ruleset.bodyRadius`（默认与现有圆形碰撞一致）；道具尺寸 `0.4–2.5m`；场地半径沿用 `Ruleset.arenaRadius`。所有碰撞容差与 slop 以米定义，不写像素单位。
- 重力默认 `g = -9.81 m/s²`，放入 `PhysicsWorldConfig.gravity`，允许 PvE 与调试场景覆盖；不允许在积分器里硬编码。
- 时间：固定 tick `dt = 1/60 s`，每个 tick 固定 `substeps = 4`，子步 `h = 1/240 s`。禁止用渲染 delta 推进权威物理。

### 3.2 确定性等级

| 等级 | 保证 | v1.1 要求 |
| --- | --- | --- |
| D1 同实现逐位一致 | 同一构建、同一初始状态、同一输入序列，重复运行结果完全相同 | 必须 |
| D2 回放/状态哈希一致 | 记录输入后可重现每个 tick 的状态哈希 | 必须 |
| D3 跨 JS 引擎/平台一致 | Node 与浏览器、不同 CPU 浮点结果一致 | 不作为 v1.1 承诺；P8 专题 |

实现纪律（D1/D2）：

1. 所有物理循环用整数 tick 与固定种子，不读 `Date.now()`、`performance.now()`、`Math.random()`。
2. 容器遍历顺序固定：刚体、接触、候选对都用稳定 ID；宽相候选对按 `(minId, maxId)` 排序；事件按固定枚举顺序输出。
3. 新物理热路径只用 `+ - * /`、比较、`Math.sqrt` 和预计算查表；避免 `Math.hypot`、`Math.sin/cos/tan/atan2`、`Math.pow` 的运行时调用。角度来自动作数据时预计算单位向量，或使用四元数运算。
4. 每步结束可选计算 `stateHash`：将位置、速度、姿态按 `1e-5` 量化后用 FNV-1a 32 位混合；只用于测试和调试，不参与规则。
5. 浮点比较使用显式 epsilon（位置 `1e-6 m`、速度 `1e-6 m/s`、法线 `1e-6`），不依赖不同平台的 `toFixed` 行为。

参考：[Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)、[Jolt Physics Architecture](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0)、[Box2D v3](https://github.com/erincatto/box2d)。

## 4. 数学与算法基础

本节给出架构选择所需的公式与证明，完整教学推导将按第 12 节写入 `docs/physics/`。

### 4.1 刚体状态与积分

动态刚体状态为位置 `x`、线速度 `v`、姿态 `q`（单位四元数）、角速度 `ω`（世界系）、质量 `m`、体惯量 `I_body` 及其世界逆 `I⁻¹ = R I_body⁻¹ Rᵀ`。

半隐式欧拉（symplectic Euler）：

```text
v ← v + h * (g + F_ext / m)
x ← x + h * v
ω ← ω + h * I⁻¹ * (τ_ext - ω × (I * ω))
q ← normalize(q + (h/2) * quat(0, ω) * q)
```

证明要点：先更新速度再更新位置使一阶系统具有辛结构，长期能量误差有界；显式欧拉在同一 `h` 下会注入能量。对战斗中的抛物线与自由落体，离散递推有闭式：

```text
v_n = v_0 + n * h * g
x_n = x_0 + n * h * v_0 + g * h² * n(n+1)/2
```

测试可用该闭式精确检查垂直运动与击飞轨迹。参考 Baraff & Witkin 课程笔记、House & Keyser 第 7/9 章、Millington 第 9–11 章（见 [PhysicsReferences.md](./PhysicsReferences.md)）。

角色在地面受控阶段不积分角速度，姿态由 `facing` 决定；只有道具、被击飞的动态体和视觉布娃娃使用完整旋转。这样既保留 3D 物理能力，又把数值误差限制在不影响战斗判定的自由度上。

### 4.2 接触法向冲量

设接触点处 A、B 的质心到接触点向量为 `r_A`、`r_B`，接触法线 `n` 由 A 指向 B。接触点相对速度：

```text
v_rel = (v_B + ω_B × r_B) - (v_A + ω_A × r_A)
v_n   = dot(v_rel, n)          # < 0 表示正在接近
```

沿 `n` 施加大小 `λ_n` 的冲量（A 受 `-λ_n n`，B 受 `+λ_n n`）后，法向相对速度满足：

```text
v_n' = v_n + K_n * λ_n
K_n  = 1/m_A + 1/m_B
       + dot(n, cross(I_A⁻¹ * cross(r_A, n), r_A))
       + dot(n, cross(I_B⁻¹ * cross(r_B, n), r_B))
```

`K_n` 是沿法线的广义逆质量。令目标 `v_n' = -e * v_n`（`e ∈ [0,1]` 为恢复系数，且 `|v_n|` 低于阈值时取 `e=0`），得：

```text
λ_n = -(1 + e) * v_n / K_n
```

证明：把上式的 `λ_n` 代入 `v_n' = v_n + K_n λ_n` 即得 `-e v_n`；A、B 的线动量变化为 `∓λ_n n`，总和为零，因此动量严格守恒；接触点处角动量的冲量矩也同样等大反向，总角动量守恒。对 `e=1` 的理想单点碰撞，动能变化可写成 `(1/2) K_n λ_n² + v_n λ_n`，代入后为零；对 `e∈[0,1)` 剩余能量耗散，不产生能量。Box2D/Jolt 的推导见 Catto GDC 2005/2006/2009 与 Allen Chou 的序列冲量文章。

约束是单边的：接触只能推，不能拉，因此实际冲量必须满足 `λ_n ≥ 0`。求解器累积冲量并按 `λ_n_total = max(0, λ_n_old + Δλ_n)` 夹紧，再把差值 `Δλ_n = λ_n_total - λ_n_old` 施加到速度上；这样单次迭代的超调不会永久污染结果，后续迭代可以回收过大的推力。

实现注意：

- 接触点速度必须包含角速度项，否则旋转道具会“粘住”。
- 接触点与法线用双精度 `number`；法线必须单位化；重合/退化法线用上一帧法线或确定性轴作为后备。
- 低质量道具与高有效质量角色同场时，避免把角色当无限质量；角色有效质量由第 6.2 节给出，防止质量比极端导致抖动。
- `e` 按材质与相对法向速度阈值计算；站立/推挤时 `e=0`，避免静置微弹。

### 4.3 摩擦

法向求解后取切平面正交基 `(t1, t2)`，切向相对速度为 `v_t = v_rel - v_n n`。切向冲量可两个方向顺序求解，也可合并为向量：

```text
K_t1 = 1/m_A + 1/m_B
       + dot(t1, cross(I_A⁻¹ * cross(r_A, t1), r_A))
       + dot(t1, cross(I_B⁻¹ * cross(r_B, t1), r_B))
Δλ_t1 = -dot(v_rel, t1) / K_t1
```

库仑摩擦锥为 `||λ_t|| ≤ μ * λ_n_total`。PGS 中采用投影：

```text
λ_t_candidate = λ_t_old + Δλ_t
λ_t_total = clampToDisk(λ_t_candidate, μ * λ_n_total)
Δλ_t = λ_t_total - λ_t_old
```

对单轴分量的写法要使用“累积冲量夹紧”，不能把每次增量直接夹到 `±μλ_n`，否则多轮迭代会收敛到错误摩擦。静摩擦与动摩擦在 v1.1 先合并为单一 `μ`，通过 `frictionCombine = sqrt(μ_A * μ_B)` 组合；需要时可加入 `μ_s`/`μ_k` 并仅在相对滑移速度低于阈值时取 `μ_s`。

证明要点：`clampToDisk` 是欧氏范数下的最近点投影，落在库仑摩擦锥内；摩擦冲量垂直于法线，不改变法向速度，因而不破坏上一阶段的非穿透约束。参考 Catto GDC 2009、Box2D `b2SolveContact`、Jolt `ContactConstraint`。

### 4.4 序列冲量与 Soft Step

接触、摩擦和关节共同构成速度约束线性互补问题 `A λ + b ≥ 0, λ ≥ 0, λᵀ(Aλ+b)=0`。游戏引擎不直接求精确解，而是逐个约束做投影高斯-赛德尔（PGS，游戏界称 Sequential Impulses）：

```text
for iteration in 0..velocityIterations:
  for each constraint c in stable order:
    compute Δλ from current relative velocity
    clamp accumulated impulse to feasible set
    apply Δλ to both bodies
```

每次迭代把当前约束拉回可行域，但对其他约束的破坏在后续迭代中修正。`b` 中若含位置误差修正项（Baumgarte bias 或软约束 bias），修正会改变速度并可能注入能量；Soft Step 将碰撞做成带频率/阻尼比的软约束，并配合子步进与 relax pass 消除多余速度。

对 1D 软接触，设穿透量为 `C ≥ 0`（分离时 `C=0`），期望频率 `f`、阻尼比 `ζ`、角频率 `ω=2πf`，在子步 `h` 上构成弹簧-阻尼模型：

```text
k = m_eff * ω²
c = 2 * ζ * m_eff * ω
```

隐式阻尼离散后，单点质量的法向冲量为：

```text
λ = -(h * ω² * C + 2 * ζ * h * ω * v_n) / (K_n * (1 + 2 * ζ * h * ω))
```

它等价于 Box2D soft constraint 的 `bias + softness` 形式：高频 `f` 使接触更硬，高阻尼 `ζ` 吸收碰撞能量，`h` 越小（子步越多）显式误差越小。Box2D v3 采用固定子步进（推荐 4 子步）与每子步一次软约束求解 + 一次 relax，避免堆叠误差累积；Jolt 则采用多迭代序列冲量 + warm starting。v1.1 选择前者作为主求解器，原因是小场景下固定工作量、堆叠稳定、接触无弹性抖动，且无需逐约束收敛判断。参考：[Catto, Solver2D](https://box2d.org/posts/2024/02/solver2d/)、[Catto, Soft Constraints GDC 2011](https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf)、[Jolt Architecture](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0)。

Soft Step 每子步顺序：

```text
1. 应用重力、外部力、阻尼，积分速度
2. 对上一子步的接触/关节应用 warm start 冲量
3. 求解一次全部接触（法向软约束 + 摩擦）
4. 用新速度积分位置/姿态
5. relax：不加位置 bias，只求解一次接触，使分离速度归零
6. 保存累积冲量，供下一子步/下一 tick warm start
```

### 4.5 XPBD 与取舍

XPBD（Extended Position Based Dynamics）用约束柔度 `α` 和拉格朗日乘子 `λ` 让刚度不随迭代次数和步长漂移：

```text
α_tilde = α / h²
Δλ = (-C(x) - α_tilde * λ) / (Σ_j w_j * ||∇C_j||² + α_tilde)
Δx_j = w_j * ∇C_j * Δλ
λ ← λ + Δλ
```

令 `α=0` 退化为刚性 PBD 投影；`α>0` 时收敛解等价于柔度弹簧。证明思路：XPBD 是对隐式欧拉 KKT 系统做一次高斯-赛德尔线性化，`λ` 记录同一步内已累积的约束力，故最终位置误差与 `α` 成正比，而不再与 sweep 次数成反比。参考：[Macklin et al., XPBD 2016](https://doi.org/10.1145/2994258.2994272)、[Müller et al., Rigid Body XPBD 2020](https://matthias-research.github.io/pages/publications/PBDBodies.pdf)。

选型结论：

- **主接触求解器：Soft Step**。速度层级冲量便于表达恢复系数、摩擦、挡板与击退；子步软约束在堆叠与静置上稳定；与现有“每 tick 固定动作”的时序模型一致。
- **XPBD 保留给软体与链式结构**：披风、旗绳、布娃娃、未来史莱姆/布料；也作为 P8 实验求解器，通过 `SolverBackend` 接口与主求解器隔离。
- 不允许在同一战斗世界混用两套求解器写同一刚体；视觉物理可以用 XPBD/Verlet，但不得反写权威状态。

### 4.6 形状、窄相与接触流形

v1.1 支持的碰撞形状：

| 形状 | 参数 | 典型用途 | 首选算法 |
| --- | --- | --- | --- |
| Sphere | 半径 | 弩箭弹头、投掷物、调试 | 解析球-球/球-平面/球-胶囊 |
| Capsule | 两端半径与半高 | 角色、木桩、弩箭扫掠 | 胶囊-胶囊/胶囊-盒/胶囊-平面 |
| Box (OBB) | 半长向量、局部变换 | 木箱、木桶近似、墙体、台阶 | OBB-OBB SAT + 面裁剪；对胶囊用局部空间简化 |
| Plane / HalfSpace | 法线、偏移 | 地面、平台 | 解析 |
| ConvexHull | 顶点、面（后备） | 复杂道具、未来通用形状 | GJK 距离 + EPA 穿透；或 SAT 后备 |
| ArenaWall | 圆柱内壁 | 圆形竞技场 | 解析最近点 + 法向，等价于凸面片 |

接触流形约定：每个 manifold 保存 `normal`（由 A 指向 B）、最多 4 个接触点（位置、穿透深度、特征 ID、warm-start 累积冲量）。特征 ID 由“面/边/顶点索引 + 形状实例 ID”组成，用于跨帧匹配；匹配不到就清零旧冲量，避免错误的 warm start。

Capsule-Capsule 最近点（Ericson, Real-Time Collision Detection §5.1.9）：两条线段 `P1(s)=A1+s·d1`、`P2(t)=A2+t·d2`，`s,t∈[0,1]`。先求无约束最近参数再夹紧并重新投影；若线段平行或长度退化，用端点-线段最近点作为后备。碰撞条件为 `dist < r1+r2`，法线取 `(P2-P1)/dist`，退化时取上一帧法线或 `(0,1,0)` 的正交方向，保证确定性。

OBB-OBB：15 条候选分离轴（3 个 A 轴、3 个 B 轴、9 个叉积轴）；带 epsilon 的轴优先规则避免近平行抖动；取最小穿透轴为参考面，选择另一形状最反向的面为入射面，把入射面按参考面的 4 条侧面裁剪，保留位于参考面内侧的点形成最多 4 点流形。退化轴直接跳过，不做归一化除零。参考：[Erin Catto, Contact Manifolds GDC 2007](https://box2d.org/publications/)、Dirk Gregorius GDC 2013《The Separating Axis Test》。

通用凸体后备：GJK 在 Minkowski 差 `A ⊖ B` 上迭代单纯形判断原点是否在内部并求最近距离；相交后 EPA 扩展多面体求最小穿透向量。仅当解析路径不存在时进入，并设置最大迭代数（GJK 24、EPA 32），超限按“无接触/上一帧流形”确定性回退。参考：[Real-Time Collision Detection](https://doi.org/10.1201/b14581)、van den Bergen 的 GJK/EPA 工作与 Box2D/Jolt 源码。

### 4.7 连续碰撞检测（CCD）

离散检测在高速下会隧穿。策略分两层：

1. **推测接触（Speculative Contact）**：对常规动态体，在宽相后若间隔 `gap` 且 `gap < h * (-v_n) + margin`，提前建立接触约束，允许其在本子步内以不超过 `gap/h` 的接近速度停在表面，避免先穿透再推出。
2. **扫掠 TOI**：仅对 `ccd=true` 的弩箭、高速击飞体和设置 `isBullet` 的道具开启。对匀速平移体使用保守推进（Conservative Advancement）：每步用 GJK/解析距离求 `gap`，以法向接近速度上界 `closing` 推进 `Δt = gap / closing`，上限 12 次迭代或 `t ≥ 1` 视为未命中。若带旋转，可退化为“端点姿态 + 包围球扫掠”保守上界，避免复杂连续旋转求根。

保守推进的终止性证明：每次推进量为当前距离除以接近速度上界；对所有不穿透的轨迹，即使形状沿最不利方向运动，也不会在 `Δt` 之前接触，因此不会漏检；每次迭代 `t` 严格增加，直至进入容差或达到上界。

命中后把刚体移动到 `t` 对应位置，按接触法线求解冲量，剩余时间 `1-t` 继续；同一子步最多处理 2 次 TOI 事件，超过则停止并保留在安全位置。弩箭使用“杆-胶囊”/“点-盒”扫掠，禁用穿模：每 tick 结束后以线段 `prevPos → nextPos` 对所有静态体和角色胶囊做精确 segment cast，取最小 `t`。参考：[Catto GDC 2013 Continuous Collision](https://box2d.org/publications/)、[Box2D 文档](https://box2d.org/documentation/)、Jolt `Physics/CCD`。

### 4.8 岛、睡眠与唤醒

通过接触边把动态体与角色连成连通分量（岛）。只有 `awake` 岛的约束进入求解；连续 `sleepTicks` 内最大线速度 < `0.01 m/s`、角速度 < `0.01 rad/s` 时进入睡眠。睡眠体保留速度为零、位置不变，跳过宽相更新与求解。

- 刚体被施加冲量、被新接触命中、所在位置被角色推动、或玩家靠近时唤醒；唤醒沿岛扩散。
- 静态体不加入岛；运动学角色不传播唤醒，只有实际冲量与接触才唤醒。
- 睡眠判定在子步外按 tick 做，参数固定，避免帧率差异。
- 默认 `maxBodies = 128`、`maxManifolds = 256`、`maxContacts = 1024`，超限时拒绝生成并记录 debug counter，不静默扩容。

参考 Jolt 的“创建/删除体不自动唤醒邻居”经验：避免场景加载或道具切换造成整岛抖动；在 `combatPhysics` 中显式唤醒受影响的岛。

## 5. 核心求解器、宽相与参数

### 5.1 求解器对比与选择

| 方案 | 稳定性 | 摩擦/恢复表达 | 堆叠静置 | 工作量 | 学习与调试成本 | 本项目结论 |
| --- | --- | --- | --- | --- | --- | --- |
| SI / PGS（Box2D v2、Jolt） | 好，依赖迭代数与 warm start | 冲量层直观 | 好，但高速/小质量比需调参 | 迭代次数 × 约束数 | 中 | 作为 P8 对照实现与测试基准 |
| NGS（非线性 Gauss-Seidel） | 中 | 需额外设计 | 中 | 低 | 低 | 不采用 |
| TGS Soft / Soft Step（Box2D v3） | 很好，子步内约束方向实时更新 | 冲量层直观，带频率/阻尼 | 很好，软接触无明显抖动 | 固定 4 子步 × 2 pass | 中 | **v1.1 主求解器** |
| XPBD（Müller 2020 刚体版） | 很好，大质量比与旋转稳定 | 位置约束表达，恢复系数需额外处理 | 好 | 迭代 × 约束数 | 中高 | 保留给软体、链、P8 实验 |
| AVBD（Giles 2025） | 大规模并行、少迭代收敛 | 增广拉格朗日，参数少 | 很好 | GPU/并行收益大，CPU 小场景优势有限 | 高 | 前沿观察项，不作 v1.1 依赖 |

结论：**Soft Step 负责所有动态刚体、角色动态体、可破坏物和弩箭与场景的接触**。它的固定子步让每 tick 的工作可预测，软接触避免静置抖动，warm starting 负责跨 tick 承载堆叠重量；这正好匹配“少数角色 + 少量道具”的战斗场景。若未来需要大量碎片、软体或 GPU 批处理，则通过 `SolverBackend` 切换 XPBD/AVBD，不重写窄相与玩法层。

### 5.2 每 tick 物理流水线

`PhysicsWorld.step(dt)` 必须是纯函数式推进：只读写世界内部状态，事件写入预分配缓冲。固定流程：

```text
1. 同步阶段（由 combatPhysics 完成）
   - 写入角色胶囊目标位置/模式、道具变换、投射物状态
   - 唤醒受影响岛；处理上一 tick 的删除/生成队列
2. 宽相更新
   - 对移动体计算 fat AABB，更新动态树；新体批量插入
   - 输出候选对（按 pair key 排序）
3. 窄相
   - 复用/生成接触流形；缓存特征匹配；初始化/清除 warm-start 冲量
   - 标记推测接触（speculative）
4. 岛构建与睡眠判定
   - 仅 awake 岛进入求解
5. 4 个子步（h = dt / 4）
   a. 外部力：重力、线性/角阻尼
   b. 速度积分
   c. warm start：应用接触累积冲量
   d. 软接触求解（法向 + 摩擦）
   e. 位置/姿态积分
   f. relax pass（无 bias，仅消除残余接近速度）
6. CCD 后处理（仅子弹/高速体；最多 2 次 TOI）
7. 事件提交
   - 接触开始/结束、impact、prop.damaged、body.launched/landed
   - 排序后写入 SimEvent 缓冲
8. 状态哈希（调试/测试开关）
```

### 5.3 宽相：增量动态 AABB 树

采用 Box2D 风格的动态 AABB 树（Dynamic BVH）：

- 每个代理保存“紧 AABB”和按位移膨胀的“fat AABB”；只有紧 AABB 离开 fat AABB 时才更新树，减少更新。
- 静态场景体一次插入；动态体使用自由链表回收节点；树旋转采用 SAH 成本最小化或 Box2D 的平衡启发式。
- 查询接口：`overlapAabb`、`rayCast`、`shapeCast`（宽相先给候选，窄相精算）。
- 所有遍历使用显式栈数组（预分配 64 项），不使用递归，避免栈溢出和临时数组分配。
- 候选对排序：`pairKey = (minId << 32) | maxId`（用两个 32 位整数或安全的 number 组合），同一 tick 内按 `pairKey` 升序去重。
- 过滤：静态-静态、同 `collisionGroup` 且不相交、已销毁/睡眠代理在宽相直接跳过。角色-角色碰撞仍会生成接触，用于身体推挤与防重叠；是否产生伤害由战斗层决定。

小场景（活跃体 ≤ 8）可直接 brute-force 候选，但输出顺序必须与 BVH 一致；该优化由 `broadphaseMode: 'auto' | 'tree' | 'brute'` 控制，默认 `auto`，测试覆盖三种模式结果等价（集合相同、排序一致）。

参考：[Catto GDC 2019 Dynamic BVH](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf)、[Box2D 源码 `src/broad_phase.c`](https://github.com/erincatto/box2d)、Jolt `BroadPhaseLayer` / `DynamicTree`、[Real-Time Collision Detection 第 6/7 章](https://doi.org/10.1201/b14581)。

### 5.4 接触生成与求解顺序

接触求解顺序固定为：法向约束 → 摩擦 t1 → 摩擦 t2；多个接触点按流形内固定顺序。不同子步之间不改变顺序。对堆叠或推箱子场景，允许在 P7 引入按约束图着色分组，但必须保证“同一颜色内无共享体、颜色间按固定顺序”，且结果与单线程顺序在同一确定性约定下可复现；v1.1 默认串行，不引入 Worker。

每个接触点的求解状态（预分配在 `ContactPoint` 内）：

```text
normalImpulse       # 累积法向冲量（warm start 用）
tangentImpulse1
tangentImpulse2
maxNormalImpulse    # 调试/断裂用（由求解器汇总）
featureId           # 跨帧匹配
separation          # 当前间隔，负值为穿透（米）
wasTouching         # 触发接触开始/结束事件
```

强制约束：求解器循环内不调用 `array.push`、不创建闭包、不访问字符串键对象；接触点数固定数组。

### 5.5 初始参数表（可调，测试校准）

| 参数 | 初值 | 说明 |
| --- | --- | --- |
| `dt` | `1/60 s` | 固定 tick |
| `substeps` | `4` | 子步 `h = 1/240 s` |
| `gravity` | `(0, -9.81, 0)` | 地面 `y=0` |
| `contactFrequencyHz` | `30` | Box2D v3 的起始经验值；不超过 `1/(8h)` |
| `contactDampingRatio` | `10` | 重阻尼，接触无明显回弹 |
| `restitutionThreshold` | `0.8 m/s` | 低于此相对法向速度时 `e=0` |
| `penetrationSlop` | `0.005 m` | 允许的微小穿透，避免抖动 |
| `solverIterations` | `4` | 每个子步软接触与 relax 的迭代次数（P7 重新校准） |
| `speculativeMargin` | `0` | 当前未启用推测接触，P5 再调 |
| `linearDamping` | `0.05 /s` | 道具/动态体空气阻尼 |
| `angularDamping` | `0.2 /s` | 抑制道具无意义旋转 |
| `maxLinearSpeed` | `40 m/s` | 防止极端冲量数值爆炸 |
| `maxAngularSpeed` | `20 rad/s` | 同上 |
| `sleepLinearThreshold` | `0.05 m/s` | 睡眠速度阈值（Box2D 同类经验值） |
| `sleepAngularThreshold` | `0.05 rad/s` | 睡眠角速度阈值 |
| `sleepTicks` | `30` | 连续静止 0.5 秒入睡 |
| `ccdMaxIterations` | `12` | 保守推进上限 |
| `maxBodies / maxManifolds / maxContacts` | `128 / 256 / 1024` | 固定容量池 |

上述参数集中放在 `DEFAULT_PHYSICS_CONFIG`，不允许在算法中散落魔法数。调参必须通过基准场景和测试记录，不凭手感直接改。

## 6. 战斗物理模型

### 6.1 角色状态机

角色在物理层面只有两种主要运动模式，战斗动作（出招、格挡、硬直）仍由 `combatSim` 管理：

```text
                冲量 / 破防或连段重击终结击飞
  ┌──────────┐ ───────────────────────────────► ┌──────────┐
  │ grounded │                                   │ launched │
  │ 运动学控制│ ◄─────────────────────────────── │ 动态刚体  │
  └──────────┘      落地且 vy≈0，落地硬直结束      └──────────┘
```

| 状态 | 积分方式 | 碰撞处理 | 说明 |
| --- | --- | --- | --- |
| `grounded` | 运动学胶囊，输入方向 × 当前速度 × `dt` | 迭代 shape cast + 滑墙（最多 3 次），不允许穿墙/穿道具 | 保留现有动作衔接与手感；可以推动轻道具或推开其他角色 |
| `launched` | 动态胶囊，冲量初始化 `v`，重力与阻尼积分 | 与地面、墙体、可破坏物、其他动态体接触 | PvE `full` 由重击/破防进入；PvP `finisher` 由破防或连段重击终结进入；`off` 关闭 |
| `recovering` | 落地后由 `combatSim.stun` 控制，仍为 `grounded` 位置约束 | 同 `grounded` | 落地硬直、起身无敌帧沿用战斗状态 |

运动学控制器每 tick：

1. 计算期望位移 `Δ = dir * moveSpeed * mobility * dt`。
2. 若位移长度 < epsilon，执行一次原地 overlap 修正（防止被推入墙体）。
3. 否则执行胶囊 shape cast，命中则移动到安全接触点并记录法线；把剩余位移投影到接触平面，最多重复 3 次。
4. 地面吸附：向下短距离探测（`groundSnap = 0.08m`），若下一 tick 仍在地面则 `y=0`；不把斜坡/台阶扩展进 v1.1，台阶高度大于 `0.25m` 视为墙。
5. 与动态道具重叠时，把角色视为高有效质量的运动学体，向道具施加位置修正/冲量；不把道具的反作用力施加给角色（保证操作手感）。

`warp`（突进）和 `dodge`（闪避）的位移也走同一 shape cast；若目标路径被墙或道具挡住，停在接触点而非穿模。位移仍按原 `easeOutQuad` 与动作 tick 驱动，物理只负责“可达位置”。PvP 中 `warp` 的最大距离不能因重量变化而增加，避免平衡漂移；重量只影响 `moveSpeed` 与受击位移。

### 6.2 重量、力量与有效质量

新增数据：

- `GearMeta.weight: number`（kg），所有武器/护甲必须填写；缺失时加载校验失败，不默认为 0。
- `FighterConfig.strength?: number`（默认 `10`）；存档 v3 增加 `attributes.strength`，v2 迁移时补 `10`。
- `RulesetDef` 增加可选物理配置（缺省用 `DEFAULT_PHYSICS_CONFIG` 与公式常量），不破坏现有规则集。

推导公式（v1.1 初版，所有系数集中定义并可调）：

```text
loadoutWeight       = weaponWeight + armorWeight                  # kg
carryCapacity       = 4 + strength * 0.8                          # kg
encumbrance         = max(0, loadoutWeight - carryCapacity)
mobility            = clamp(1 - encumbrance * 0.035, 0.62, 1.0) * gearMoveSpeedMul
moveSpeed           = ruleset.moveSpeed * mobility
effectiveMass       = 70 + armorWeight * 2.2 + strength * 0.8     # kg
attackWeightFactor  = 1 + weaponWeight * 0.08 + strength * 0.02
```

设计解释：

- `strength = 10` 时容量 12kg。轻甲 + 单手剑约 7–9kg，不超重；重甲 + 重武器约 18–22kg，进入超重，移动速度降到约 0.62–0.8。
- 速度不再由 `gearMoveSpeedMul` 直接“拍脑袋”相乘，而是负重与力量的派生结果；护甲/武器的既有 `moveSpeedMul` 作为手感修正并入 `mobility`。
- `effectiveMass` 代表角色整体被推动时的惯性，而不是真实人体质量；它同时受护甲与力量影响，保证“重甲抗击退”和“高力量稳下盘”。
- `gearMoveSpeedMul` 在 `combatSim` 现有数值合并之后读取；不改变 `startup`、`hitTicks`、格挡/弹反窗口、跑步动作时长。

击退冲量换算：

```text
KNOCKBACK_SCALE = 450        # (N·s) / 旧版 knockback 单位，含滑行/阻尼校准
impulseMag      = action.knockback * KNOCKBACK_SCALE * attackWeightFactor
deltaV          = impulseMag / effectiveMass
```

用旧数据校准的预期量级：`knockback = 0.25` 的轻击命中轻甲角色约产生 `1.0–1.4 m/s` 的水平速度，滑行约 `0.15–0.30m`；`knockback = 0.6` 的重击约 `2.5–3.8 m/s`，滑行约 `0.5–0.9m`，撞墙会明显截断。数值必须用测试断言区间，而不是精确值；最终系数以训练场对比表为准。

格挡与弹反：

| 结果 | 冲量处理 |
| --- | --- |
| 普通命中 | 完整 `impulseMag`，方向为攻击者朝向的 XZ 投影；满足规则时改为击飞初速度 |
| 被格挡 | 防守者获得 `blockPushback * 220 * attackWeightFactor` 的推离冲量；攻击者不后退（沿用现有语义） |
| 弹反 | 防守者不受位移；攻击者进入 `parried` 硬直，可附加短促后仰 |
| 破防 | 防守者取消当前动作，获得 `action.knockback + guardBreak.pushback` 的冲量；PvE 且 `launch` 标记时附加垂直冲量 |

垂直击飞（PvE 默认 `full`，PvP 默认 `finisher`）：

```text
launchVy = launchFactor * impulseMag / effectiveMass    # launchFactor 约 0.9–1.2
```

默认重力下 `launchVy = 5 m/s` 时最高约 `1.27m`、滞空约 `1.02s`；`finisher` 的 `launchVy` 限制在 `2.5–3.3 m/s`，最高约 `0.32–0.55m`、滞空约 `0.5–0.7s`，水平速度限制在 `1.2–2.2 m/s`。为保证战斗节奏，`launchVector` 的垂直分量上限 `6.5 m/s`，水平分量上限 `8 m/s`；`airborne` 期间再次受击仍结算伤害，但不会再次击飞；落地后 `finisher` 24 tick / `full` 30 tick 内免疫再次击飞，避免无限连与无限浮空。

### 6.3 命中判定与物理的职责边界

1. `combatSim` 在动作的 `hitTicks` 用解析形状判断命中（`inHitShape` 的距离与弧度），按现有优先级得到 `Outcome` 和伤害/体力结果。
2. 只有物理相关结果才生成 `ImpulseRequest`：`hit`、`guardBrokenHit`、`blocked`、`guardBroken`、`stagger`；`parried` 只产生硬直，默认无位移。
3. `combatPhysics` 在同一个 tick 的物理步进前应用冲量；被格挡/弹反/无敌帧（dodge iframes）不改变已确定的伤害结果，但无敌帧期间不再叠加新的冲量请求。
4. 若目标在物理步进中撞墙/撞道具，生成 `body.impact`；v1.1 只影响表现与落地硬直，不额外扣血，避免出现不可读的二次伤害。可在后续用规则开关加入“撞墙伤害”。
5. 空中受击：近战命中需同时满足水平形状判定与垂直区间重叠（双方胶囊/高度带按 `0.15m` 放宽）；地面角色 `y=0` 时与原 2D 判定完全等价，确保既有 113 项测试不变。

这样做的原因：命中公平性不应随浮点推进、道具阻挡或帧率变化而摇摆；物理负责“命中之后如何运动”。如果未来引入武器实体扫掠（如长柄武器），仍建议先在 `combatSim` 保持解析形状，避免物理接触顺序决定伤害。

### 6.4 撞墙、倒地与落地硬直

- 圆形场地边界用动态胶囊/球与圆柱内壁的解析接触约束，而不是事后 `clampToArena`。这样高速击退会真实地沿墙滑动，并在法向速度较大时触发撞击感。
- 撞墙条件：`normalSpeedBefore = -dot(v, n)`；若 `normalSpeedBefore > 4.5 m/s`，生成 `body.impact` 并记录 `impactSpeed`；墙面法向速度按 `e=0.15` 反弹，切向速度乘 `0.85` 的摩擦衰减。
- 落地：动态体脚底 `y <= 0` 且法向速度向下；若 `|vy| <= 0.6 m/s`，直接吸附地面并进入 `grounded`；否则按地面恢复系数 `e=0.05` 回弹一次，回弹后若速度仍小则归零。`body.landed` 携带 `impactSpeed`、`position`、`landingStunTicks`。
- 落地硬直（PvE）：`landingStunTicks = clamp(round(impactSpeed * 3), 6, 18)`；仅当 `impactSpeed > 3 m/s` 才施加，避免普通击退造成长时间失控。落地硬直期间角色不能输入新动作，沿用 `combatSim` 的 stun 优先级；落地后的 `stun` 不覆盖已有的 `guardBroken` 更长时间，取 `max(untilTick)`。
- PvP：`pvpLaunch = 'finisher'`（默认）时，只有**破防**（`guardBroken` / `guardBrokenHit`）或**连段重击终结**（`Action.Heavy` 且本次动作由链式衔接进入，或显式带 `Action.Finisher` 标签）触发垂直击飞；垂直初速 `2.5–3.3 m/s`、水平速度 `1.2–2.2 m/s`，空中不能出招/格挡/弹反，落地施加 8 tick 短硬直并给予 24 tick 再次击飞免疫。`pvpLaunch = 'off'` 时完全保持地面 2D 行为；`full` 保留给 PvE 与非竞技模式。场地边界只做反弹与减速，不做场外坠落。
- 当前首版实现（2026-12-25）：`src/sim/combatPhysics.ts` 已落地 `finisher`/`full`/`off`、半隐式弹道、圆形场地墙反弹、空中禁止动作、8/10 tick 落地硬直与 24/30 tick 再次击飞免疫；`body.launched`/`body.landed` 已接入在线快照、协议与客户端表现。6.3 的垂直区间命中、`body.impact` 事件、地面微回弹，以及可破坏物、弩箭和完整刚体求解属于后续 P4–P5。

### 6.5 可破坏物

数据放在 `src/data/destructibles.ts`，由遭遇定义注入，不在运行时随机生成：

```ts
export type PropKind = 'crate' | 'barrel' | 'barricade' | 'trainingDummy';

export interface DestructibleSpec {
  id: string;
  kind: PropKind;
  pos: Vec3;
  yaw: number;
  shape: 'box' | 'capsule';
  halfExtents?: Vec3;       // box
  radius?: number;          // capsule/cylinder 近似
  height?: number;
  body: 'static' | 'dynamic';
  hp: number;
  mass: number;             // dynamic 时使用；static 也用于冲量反馈
  material: 'wood' | 'iron' | 'straw';
  fixedLoot: readonly { itemId: string; count: number }[];
  canChain: boolean;
  visualSeed: number;       // 仅用于客户端碎片外形，不进入权威模拟
}
```

规则：

1. 道具 HP、质量、材料摩擦/恢复系数、破坏阈值不随词缀或随机数改变；固定掉落物按 `fixedLoot` 顺序生成，掉落位置由道具中心 + 固定偏移表决定，若被占用则用确定性螺旋偏移。
2. 静态木箱/拒马在受击时读取冲量大小并化为伤害 `damage = impactImpulse * material.damagePerImpulse`；被击飞的动态道具撞到道具时同样结算，`prop.damaged` 记录来源、冲量与剩余 HP。
3. HP ≤ 0 时生成 `prop.destroyed`，权威世界立即移除其碰撞体与物理体；视觉碎片由 `client/physicsFx.ts` 生成，不参与后续权威碰撞。若 `canChain`，按固定顺序对半径 `1.5m` 内的道具施加衰减冲量；链式反应深度上限 2，避免级联爆炸和不确定性。
4. 训练场放置 1 个木箱、1 个木桶、1 个训练木桩，用于展示轻/重击与重量差异；在线镜厅默认空场地，不生成可破坏物。
5. 接入点：`pveEncounters.ts` 增加可选 `props`；`pveEncounterBuilder.ts` 构造时注入；`CombatSimOptions` 增加 `props?: DestructibleSpec[]`；`pveSettlement.ts` 通过事件收集掉落，不直接读客户端状态。

### 6.6 弩箭与投射物

`src/sim/projectiles.ts` 负责所有权威投射物，容量上限 32，使用固定数组池：

```ts
export interface ProjectileState {
  id: string;
  ownerId: string;
  kind: 'bolt' | 'thrown';
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  radius: number;
  gravityScale: number;
  damage: number;
  impulse: number;
  alive: boolean;
  ageTicks: number;
}
```

每个子步：

1. `prevPos = pos`；按重力与线性阻尼积分 `vel`、`pos`。
2. 对线段 `prevPos → pos` 做静态场景、可破坏物、角色胶囊的 segment cast，取最小 `t`。
3. 命中角色则生成 `ProjectileHit`，伤害/破甲沿用 `combatSim` 现有伤害管线；命中道具则生成道具伤害；命中场景则生成 `physics.impact` 或钉入表现。
4. 命中后 `alive=false`，剩余时间不处理；同 tick 多个命中按 `t` 升序、id 升序处理。
5. 弩箭速度超过 `15 m/s` 必须走扫掠，不允许只做点测试；`thrown` 重物可以速度较低但同样用扫掠兼容。

参考：[Catto GDC 2013](https://box2d.org/publications/)、[Gino van den Bergen 连续 GJK](https://box2d.org/publications/)、[Ericson 第 5 章](https://doi.org/10.1201/b14581)。

### 6.7 探索层与模式差异

- 探索模式（`worldMode.resolveCollision`）在 v1.1 保持现有简化圆形静态碰撞，不接入完整物理世界，避免把开放世界所有建筑转成物理体。探索与战斗的接口仍沿用 `resolveCollision(pos, clearance)`，后续 P8 可用胶囊控制器替换。
- PvE：完整 3D 击飞、落地硬直、可破坏物、弩箭；训练场与营地使用相同物理配置。
- PvP 在线：使用 `finisher` 受限击飞（可由规则集切到 `off`）、禁用可破坏物（默认），并保留水平击退与沿墙滑动；服务器仍是唯一权威，客户端只做位置/高度插值与视觉反馈。
- 编辑器：v1.1 仅允许在遭遇定义中编辑 `props` 放置与类型；物理参数用全局配置，不开放逐道具任意数值以免破坏平衡与确定性。

## 7. 视觉物理层

视觉物理的职责是让破坏和布料“看起来有物理”，但不能影响权威结果。

### 7.1 数据流

```text
SimEvent(prop.destroyed) ──► visualPhysics.spawnFragments(seed = hash(event.id))
SimEvent(body.launched)   ──► 视觉布娃娃/受击摆动（可选）
SimEvent(body.landed)     ──► 尘土、镜头震动、音效
SimEvent(physics.impact)  ──► 火花/木屑、音效
```

所有视觉随机数必须由 `visualSeed` 与事件序号派生（如 mulberry32），不能用 `Math.random()`；这样录屏回放与调试可复现，但不进入服务器协议。

### 7.2 三类视觉对象

1. **碎片**：木箱/木桶破坏时生成 10–18 个简化盒体/三角片（低画质 5–8 个）。采用简单弹道 + 地面碰撞 + 寿命淡出；不与权威世界互撞，只与地面/静态平面做解析碰撞。对象池固定容量 `192`，循环覆盖最旧碎片。
2. **Verlet 链**：披风、旗绳、弩箭尾羽、受害者衣物摆动。每根链固定 2–16 节点，固定 `1/60` 或渲染插值步长；用距离约束迭代 2 次。Verlet 只读取角色/挂点位置。
3. **简化布娃娃**：角色死亡时可用 6–8 个胶囊/盒体 + 距离/角度约束表现倒地，物理参数固定质量比；默认用现有程序化倒地动画，布娃娃作为 `?feature=ragdoll` 或 P8 的展示项，避免分散 v1.1 重点。

### 7.3 低画质与降级

- `?q=low`：碎片数量减半、关闭次级碎片与布料模拟（保留静态披风姿态）、关闭接触阴影粒子。
- 碎片寿命最长 2.5 秒；屏幕外或超过池容量立即回收。
- 视觉物理步长累加器与渲染帧解耦：渲染 30/60/144fps 时碎片轨迹不因帧率改变；掉帧时最多补 2 步，超过则丢弃时间。
- 所有视觉对象使用 Three.js 共享几何与材质缓存，不逐对象创建材质。

## 8. 数据结构与接口草案

以下为**接口草案**，实现时可按规范拆文件，但字段语义与边界不应随意改变。

### 8.1 基础数学与物理类型

```ts
export interface Vec3 { x: number; y: number; z: number; }
export interface Quat { x: number; y: number; z: number; w: number; }

export type BodyType = 'static' | 'kinematic' | 'dynamic';
export type ShapeKind = 'sphere' | 'capsule' | 'box' | 'plane' | 'convexHull';

export interface ShapeDesc {
  kind: ShapeKind;
  radius?: number;
  halfHeight?: number;
  halfExtents?: Vec3;
  normal?: Vec3;
  offset?: number;
  points?: readonly Vec3[];
}

export interface RigidBodyDesc {
  id: string;
  type: BodyType;
  position: Vec3;
  rotation: Quat;
  shape: ShapeDesc;
  mass?: number;            // kg；dynamic 未给时由形状/密度计算
  friction: number;
  restitution: number;
  linearDamping?: number;
  angularDamping?: number;
  ccd?: boolean;
  collisionGroup?: number;
  collisionMask?: number;
  lockRotation?: boolean;
  canSleep?: boolean;
}
```

### 8.2 世界配置与步进结果

```ts
export interface PhysicsWorldConfig {
  gravity: Vec3;
  substepCount: number;
  contactFrequencyHz: number;
  contactDampingRatio: number;
  restitutionThreshold: number;
  penetrationSlop: number;
  maxBodies: number;
  maxManifolds: number;
  maxContacts: number;
  enableCcd: boolean;
  seed: number;              // 仅用于调试/不参与决定论物理
}

export interface PhysicsStepResult {
  tick: number;
  hash?: number;
  events: PhysicsEvent[];
  stats: PhysicsStats;       // broadphasePairs、manifolds、contacts、solveMs
}

export interface PhysicsStats {
  awakeBodies: number;
  sleepingBodies: number;
  broadphasePairs: number;
  manifolds: number;
  contacts: number;
  ccdTests: number;
  ccdHits: number;
  solverSubsteps: number;
}
```

`PhysicsEvent` 与 `SimEvent` 的关系：`PhysicsWorld` 产出通用物理事件，`combatPhysics` 将其转换成玩法事件后并入 `SimEvent`，避免物理层依赖战斗类型。

```ts
export type PhysicsEvent =
  | { type: 'contact.begin'; a: string; b: string; normal: Vec3; impulse: number }
  | { type: 'contact.end'; a: string; b: string }
  | { type: 'body.impact'; bodyId: string; surfaceId: string; normalSpeed: number; point: Vec3 }
  | { type: 'body.launched'; bodyId: string; impulse: Vec3; sourceId: string }
  | { type: 'body.landed'; bodyId: string; impactSpeed: number; point: Vec3 }
  | { type: 'prop.damaged'; propId: string; sourceId: string; impulse: number; hpAfter: number }
  | { type: 'prop.destroyed'; propId: string; sourceId: string; point: Vec3 }
  | { type: 'projectile.hit'; projectileId: string; targetId: string; point: Vec3; normal: Vec3 };
```

战斗侧建议扩展：

```ts
export interface ImpulseRequest {
  targetId: string;
  sourceId: string;
  horizontalDir: Vec3;       // 已归一化或在物理层归一化
  magnitude: number;         // N·s
  vertical: number;          // m/s，pvp 强制 0
  reason: 'hit' | 'blocked' | 'guardBreak' | 'parried' | 'prop';
  tick: number;
}

export interface CombatantPhysicsState {
  id: string;
  pos: Vec3;                 // pos.y 为脚底高度
  vy: number;
  locomotion: 'grounded' | 'launched';
  headline?: string;
  lastLaunchedTick?: number;
  lastLandedTick?: number;
}
```

### 8.3 身体与接触内部表示（性能约束）

实现时热数据用结构数组/`Float64Array` 或固定对象池，不在每 tick 建 `new Vec3()`：

```text
Bodies (SoA in TypedArray or pooled flat array)
  positionX/Y/Z, velocityX/Y/Z, quatX/Y/Z/W, angularX/Y/Z
  invMass, invInertiaXX/XY/XZ/YY/YZ/ZZ
  flags(awake|ccd|static|kinematic|sleeping)

ContactManifold (pooled)
  bodyA, bodyB, normal, pointCount (0..4), points[4], featureKey

ContactPoint (struct-of-arrays or pooled)
  position, separation, normalImpulse, tangentImpulseX/Y, featureId
```

外部 API 可使用对象，内部 solver 必须避免对象分配；`getBody(id)` 等查询只在同步阶段调用，不进入子步循环。

## 9. 性能优化方案

### 9.1 性能预算

目标机器：中端笔记本（4 核 CPU，集成显卡）与 Node 24 服务器进程。基线场景为“8 个角色 + 12 个动态/静态道具 + 4 支弩箭”。

| 项目 | 预算 | 测量方式 |
| --- | --- | --- |
| 权威物理每 tick（宽相+窄相+求解+事件） | 典型 < 0.6ms，最坏 < 1.5ms | 预热 1000 tick 后取 10000 tick p95 |
| 单次 `PhysicsWorld.step` 热路径分配 | 0 个新对象/数组（关闭调试后） | Node `--trace-gc` 与自建计数 |
| 视觉物理每帧 | < 2ms（低画质 < 0.8ms） | Chrome Performance 面板 + 帧内计时 |
| 状态内存 | 物理世界 < 2MB，视觉对象池 < 4MB | 启动后堆快照 |
| 构建体积增量 | 压缩后 < 40KB | `npm run build` 对比 |
| 战斗回归 | 既有测试与 smoke 全绿 | `npm run check`、`npm run smoke` |

性能不是“以后优化”的附加项：P0–P2 就要建立基准脚本与零分配约束，P7 做集中压测。参考 Jolt 的工程优先级：先消除不必要的分配、唤醒和树更新，再考虑并行与 SIMD。

### 9.2 数据导向与内存布局

1. **对象池 + 稳定整数句柄**：`BodyId = { index, generation }`（或打包成 number）。删除体时 `generation++`，防止悬空引用；外部只通过句柄访问，内部数组连续存储。
2. **热/冷数据分离**：体位置、速度、质量、逆惯量、标志位放在连续数组；调试名字、字符串 id、展示信息放冷表，求解循环不查字符串。
3. **接触与流形池**：按 `maxManifolds/maxContacts` 预分配；每 tick 复用，不 `new`。`ContactPoint` 用固定 4 元素数组，接触特征匹配不创建 Map。
4. **Scratch 缓冲复用**：宽相候选对、岛栈、排序索引、事件输出都用模块级/世界级预分配数组，`count` 清零而不是重新分配。
5. **避免闭包与迭代器**：热路径用下标 `for` 循环；`for...of`、`.map/.filter/.sort` 留给同步阶段与测试。排序用预分配索引数组的插入排序/堆排序（候选对通常很少）。
6. **局部缓存**：一次接触求解把 A/B 的 `invMass`、逆惯量、`r` 向量提到局部变量，减少数组间接访问；这与 Jolt/Box2D 的 contact solver 写法一致。

### 9.3 宽相与窄相优化

- 动态树更新采用“fat AABB + 仅越界时更新”；静止/睡眠体不更新。静态树部分永不重建。
- 早退测试：AABB 相交后先比较 `collisionGroup/mask`，再做窄相；球-球先比较平方距离，不开根号。
- 解析形状优先：角色-角色用胶囊-胶囊，角色-墙用胶囊-盒/平面，球-胶囊/球-盒直接公式；只有真正需要时才进 GJK。
- 接触流形跨帧缓存，避免每 tick 从零生成全部 4 点；命中特征不变时保留 warm-start 冲量与法线，减少堆叠收敛时间。
- 窄相输出按 `pairKey` 排序后求解，保证缓存访问局部性与确定性；未来可做按静态/动态分桶。
- 对静止接触使用 sleeping 加速：睡眠岛不进入宽相/窄相/求解，只保留位置供查询。

### 9.4 求解器优化

- 固定 4 子步、每子步 2 个 pass，避免动态收敛循环；工作量 = 接触数 × 8，可预测且适合 60Hz。
- Warm starting 让静置堆叠在较少迭代下达到稳定；每个子步的累积冲量按 `1/substeps` 缩放后继承，防止冲量被重复放大。
- 摩擦用两个切线方向顺序求解；对近似无旋转的盒/胶囊可跳过角项（当 `invInertia == 0` 或锁旋转标志时走标量快速路径）。
- 接触点少于 4 时用 `pointCount` 紧凑循环；不要把 4 个空点送入求解。
- 若出现大量相同质量静态接触（地面/墙），可缓存 `K_n` 的静态部分；动态-动态仍实时计算。
- 不使用隐式求解或每步矩阵分解；Soft Step 的局部更新天然无全局矩阵。

### 9.5 确定性约束下的并行、SIMD 与 WASM

v1.1 明确不启用线程并行：

- 权威世界规模小，60Hz 单 tick 预算低于 1.5ms；Worker 调度与结构化克隆的成本大于收益。
- 浏览器 `Atomics`/SharedArrayBuffer 需要跨源隔离配置，且容易引入时序不确定性；在线权威仍在 Node 服务器。
- 公开资料中，Box2D v3 用图着色把同色岛并行、SIMD 批量求解；Jolt 用 island 并行与 SIMD；Rapier 的跨平台确定性模式会禁用 SIMD 加速（SIMD 改变浮点归约顺序）。这说明“性能模式”和“确定性模式”必须分开。

后续 P7/P8 可做两件受控实验：

1. **WASM 后端**：用 C/Rust 实现同一 `SolverBackend` 的热点，通过固定导出接口与 JS 端共享二进制缓冲；必须通过同一确定性回放测试，且保留纯 TS 后端作为默认与参考。收益主要是窄相/求解，代价是构建复杂度和调试难度。
2. **图着色批处理**：只在同色约束互不共享刚体时并行；颜色内累加顺序、颜色间顺序固定。仅当基准显示提交物理时间显著下降才启用，默认关闭。

前沿观察（不在 v1.1 实现）：

- **AVBD**（Giles et al., SIGGRAPH 2025）：增广拉格朗日 + 块坐标下降，在 GPU 上以很少迭代处理大规模刚体/软体/摩擦堆叠；CPU 小场景尚未证明优于 Soft Step，列入 P8 研究与未来高密度场景。
- **GPU compute**：适合大量碎片、布料、粒子与成千上万刚体；WebGPU 可用但浏览器兼容与读回延迟高，先用于纯视觉物理实验。
- **Li-group / on-manifold XPBD**：2026 年出现把旋转约束放到 SO(3) 流形上的 XPBD 工作，适合布娃娃与 Cosserat 杆学习；不进入战斗权威内核。

参考：[Jolt GDC 2022](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon)、[Box2D v3](https://github.com/erincatto/box2d)、[Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)、[AVBD](https://doi.org/10.1145/3731195)。

### 9.6 调试与剖析工具

内建 `?debug=physics` 与 Node 基准脚本，至少包含：

- 线框绘制：AABB、胶囊/盒、接触点与法线、warm-start 冲量长度、睡眠状态、当前岛颜色。
- 每 tick 计数：候选对、流形、接触点、CCD 测试/命中、唤醒体、分配计数（测试模式用计数器钩子）。
- 分段计时：sync、broadphase、narrowphase、islands、solve、ccd、events，写入环形缓冲；只在 `debug` 模式收集，避免默认热路径开销。
- 单步/暂停/回放：固定 tick 前进、单 tick 回退（记录状态快照）、输入回放。
- 基准脚本：`npm run bench:physics`（P2 后加入，不进入 `npm run check` 的默认耗时）。

## 10. 测试与验收

### 10.1 测试分层

| 层级 | 内容 | 目标 |
| --- | --- | --- |
| 数学单测 | Vec3/四元数/旋转/AABB/最近点/投影/夹紧 | 闭式值与属性测试；无 NaN |
| 窄相单测 | 球-球、球-盒、胶囊-胶囊、胶囊-盒、盒-盒、平面、退化情形 | 穿透深度、法线方向、接触点位置满足解析解 |
| 求解器单测 | 1D 弹性/非弹性碰撞、动量守恒、摩擦、静置、堆叠、软约束 | 与解析解/能量界/动量守恒一致 |
| 角色与玩法 | 移动、闪避、warp、重量/力量表、击退距离区间、撞墙、落地 | 动作时序不变；PvE/PvP 模式差异正确 |
| 道具与投射物 | 破坏阈值、固定掉落、链式上限、弩箭高速不穿墙 | 事件幂等；确定性顺序 |
| 确定性 | 同种子/输入重复运行 hash 一致；回放一致；不同 tick 率只改变渲染 | D1/D2 100% 通过 |
| 架构测试 | `physics3d` 无 DOM/client；无 `Math.random/Date.now/Math.hypot`；新文件行数 | 静态检查通过 |
| 性能基准 | 场景 p95、零分配、内存与构建体积 | 满足 9.1 预算 |
| 端到端 | `npm run check` + `npm run smoke`；训练场物理演示 | 不回归既有流程 |

### 10.2 关键数值验收场景

1. **自由落体**：球从 `y=10` 静止下落 1 秒，比较离散闭式 `x_n` 误差 < `1e-9`；落地后不穿地。
2. **一维碰撞**：质量 `1/2`、速度 `2/-1`、`e=1`，交换速度；`e=0` 后共同速度 `0`；总动量误差 < `1e-9`。
3. **摩擦滑行**：物块初速 `v0`，`μ=0.5`，停在 `v0²/(2μg)` 附近；无横向漂移；静止后不抖。
4. **堆叠稳定性**：4 个箱子叠放 10 秒，顶层水平漂移 < `0.002m`，最大穿透 < `0.006m`，无自发倒地。
5. **胶囊穿墙**：以 `30 m/s` 指向 `0.1m` 厚墙，开启 CCD 后 100% 不穿过；关闭 CCD 时测试仅用于对照。
6. **角色推挤**：两角色相向移动，胶囊不重叠超过 slop，不互相穿过，不产生 NaN。
7. **击飞轨迹**：PvE `full` 重击/破防与 PvP `finisher` 破防/连段重击终结的 `launchVy`、滞空与落地 tick 符合运动学闭式；`off` 模式 `y` 始终为 0；落地后免疫窗口内不能再次击飞。
8. **重量/力量**：固定武器、护甲、力量表格验证 `mobility`、`effectiveMass` 单调性；超重减速，重甲抗击退，高力量稳下盘。
9. **可破坏物**：同一 `DestructibleSpec` 用相同冲量序列得到相同 HP 与掉落；`visualSeed` 不影响权威结果。
10. **确定性回放**：记录 600 tick 双人战斗输入，回放 hash 完全一致；连续运行两次逐位一致。
11. **零分配**：预热后 1000 tick，`allocations === 0`，事件缓冲长度不增长。
12. **性能**：8 角色 + 12 道具 + 4 弩箭 10000 tick，`solveMs` p95 < 1.5ms；完整 `PhysicsWorld.step` p95 < 1.5ms（同一机器基线需记录）。

### 10.3 验收门禁

每个阶段合并前至少满足：

- `npm run check` 全绿（typecheck + 现有测试 + 构建）。
- 新增测试覆盖本阶段闭式解/性质与失败回退。
- 无新增 `any`、无跨层依赖、无热路径分配。
- 性能基准不超过上一阶段基线的 1.25 倍，除非在阶段文档中记录原因和后续优化项。
- 对应 `docs/physics/NN-*.md` 已完成（见第 12 节）。

## 11. 分阶段实现顺序

顺序原则：先纯数学与几何（可完全单测），再物理核心（离线场景验证），再接入角色与战斗（保持现有玩法），最后道具、投射物、视觉与性能。每一阶段都可独立合并，不要求一次完成全部物理功能。

| 阶段 | 目标 | 主要文件 | 验收出口 |
| --- | --- | --- | --- |
| **P0 数学与规则地基** | Vec3/Quat/AABB、确定性数学工具、重量-力量-有效质量纯函数、存档 v3 迁移草案（不接线） | `src/core/vec3.ts`、`quat.ts`、`detMath.ts`、`src/sim/attributes.ts`、`tests/physicsMath.test.ts`、`tests/attributes.test.ts` | 数学闭式/属性测试通过；`attributes` 表驱动测试；不改现有战斗行为 |
| **P1 几何与查询** | 形状定义、解析窄相（球/胶囊/盒/平面）、OBB SAT+裁剪、Dynamic AABB Tree、raycast/shapeCast/overlap；先独立于世界运行 | `src/sim/physics3d/{types,narrowphase,broadphase}.ts`、`tests/physicsGeometry.test.ts` | 解析接触与查询测试通过；退化法线/穿透有确定性结果；基准显示候选对远少于全对 |
| **P2 刚体与求解核心** | 动态/静态体、质量属性、Soft Step 求解器、warm start、摩擦、睡眠、事件缓冲、调试线框数据；离线 demo/测试场景 | `src/sim/physics3d/{world,solver,islands}.ts`、`tests/physicsSolver.test.ts` | 自由落体、碰撞、摩擦、堆叠、睡眠、CCD 基础测试通过；1000 tick 零分配；无游戏接线 |
| **P3 角色控制与重量接入** | 胶囊运动学控制器、贴地/滑墙、dodge/warp 防穿墙、moveSpeed 由 mobility 派生、有效质量控制角色推挤；保持动作时间轴不变 | `src/sim/combatPhysics.ts`（初版）、`src/sim/combatSim.ts`（最小改动）、`src/sim/worldMode.ts`（仅接口预留） | 既有测试全绿；移动/闪避/突进不穿墙；重量表产生预期速度差异；PvP 默认 `finisher` 仅破防/连段重击终结产生受限击飞 |
| **P4 战斗冲量与击飞** | `ImpulseRequest`、命中/格挡/破防冲量、PvE `full` 击飞、PvP `finisher` 受限击飞、落地硬直与击飞免疫、撞墙/落地事件、快照字段 | `combatPhysics.ts`、`combatSim.ts`、`combatTypes.ts`、`pveSettlement.ts`、测试 | PvE 重击/破防可击飞并落地；PvP 仅 finisher 触发且可 `off` 关闭；旧伤害与时机不变；回放 hash 一致 |
| **P5 可破坏物与投射物** | `DestructibleSpec`、材料/HP/固定掉落、链式上限、训练场布置、遭遇构建器注入、弩箭扫掠 CCD | `src/data/destructibles.ts`、`src/sim/destructibles.ts`、`projectiles.ts`、`pveEncounters.ts`、`pveEncounterBuilder.ts` | 木箱/木桶/拒马可被击碎并固定掉落；弩箭 30m/s 不穿墙；在线默认空场；smoke 覆盖训练场破坏 |
| **P6 视觉物理与客户端** | 事件驱动碎片、Verlet 链、对象池、低画质降级、Three.js 接线、`?debug=physics`、音效/尘土/镜头反馈 | `src/sim/visualPhysics.ts`、`src/client/physicsFx.ts`、`physicsProps.ts`、`physicsDebug.ts` | 视觉不反写权威；低画质/高画质可切换；视觉 60fps 达预算；回放/重放视觉可复现（同 seed） |
| **P7 性能与确定性硬化** | 基准脚本、状态哈希、回放测试、GC/分配审计、接触缓存与静态快速路径、索引排序、构建体积检查 | 各物理模块、`scripts/bench-physics.mjs`、tests | 满足第 9.1 预算；10k tick 确定性回放通过；无热路径分配；性能记录归档 |
| **P8 前沿与通用化实验** | 通用凸包 GJK/EPA 后备、基础关节/布娃娃、XPBD `SolverBackend`、WASM/图着色实验、跨平台确定性研究、AVBD/GPU 调研 | `physics3d/gjk.ts`、`solverBackends/`、调研文档 | 不破坏默认路径；每项实验有独立开关、基准与结论；决定是否进入后续版本 |

当前完成状态（2026-12-25）：P0 的数学与确定性工具、P1 的宽相/窄相/射线查询、P2 的刚体世界/接触求解/摩擦/睡眠/状态哈希已落地；P3 已接入 `attributes.ts`、装备重量、移动机动性、击飞有效质量缩放与存档 v3（`docs/physics/00–07`、`09` 已编写）。CCD、GJK/EPA、capsule-box、角色场景碰撞、零分配优化与完整战斗接线分别留在后续阶段。

关键依赖解释：

- P0 的 `attributes` 是纯函数，可以先于物理世界存在，便于用表格审视数值。
- P1 的窄相测试不依赖求解器，防止“物理不稳定”掩盖几何 bug。
- P2 不接游戏，允许用 Node 测试快速迭代；只有 P3 开始接入 `CombatSim`，并把每次改动限制在适配层。
- P4 才引入击飞，因为需要 P2 的求解器与 P3 的角色状态机；P5 再引入可破坏物，因为需要稳定的接触冲量与事件系统。
- P6 放最后做视觉反馈，避免在权威物理未稳时被画面问题干扰调试。

## 12. 实现文档计划（持续更新）

目标：让没有物理引擎基础的人，按章节从“向量与速度”学到“软约束、XPBD、AVBD 与 GPU 求解”的前沿，并能把每一章对应到本项目具体代码。每完成一个阶段，必须同步完成对应章节；文档不是事后补写。

### 12.1 章节列表

| 文档 | 内容 | 对应阶段 |
| --- | --- | --- |
| `docs/physics/00-overview.md` | 学习路线、坐标系/单位、术语表、如何读源码、如何跑测试与基准 | P0 |
| `docs/physics/01-math.md` | 向量、矩阵、四元数、旋转、坐标变换、AABB、最近点、投影、叉积与叉积矩阵 | P0 |
| `docs/physics/02-rigid-body-dynamics.md` | 牛顿-欧拉方程、质心、惯量张量、力矩、角动量、半隐式欧拉与离散闭式 | P0–P2 |
| `docs/physics/03-integration-determinism.md` | 时间步、子步、累加器、稳定性、辛积分、浮点误差、确定性等级与状态哈希 | P0–P2/P7 |
| `docs/physics/04-broadphase.md` | 包围盒、AABB 树、fat AABB、插入/旋转/删除、查询与候选对排序 | P1 |
| `docs/physics/05-narrowphase.md` | 球/胶囊/盒/平面解析碰撞、SAT、面裁剪与流形、GJK/EPA、退化与容差 | P1/P8 |
| `docs/physics/06-solver-sequential-impulses.md` | 约束、Jacobian、有效质量推导、PGS、累积冲量夹紧、warm starting、Soft Step 推导 | P2 |
| `docs/physics/07-friction-stacking-sleep.md` | 库仑摩擦、摩擦锥投影、静置/堆叠、软约束频率/阻尼、island、睡眠/唤醒 | P2 |
| `docs/physics/08-ccd-queries.md` | 推测接触、保守推进 TOI、扫掠线段、射线/形状查询、弩箭防隧穿 | P1/P2/P5 |
| `docs/physics/09-character-controller.md` | 胶囊控制器、shape cast 滑动、地面吸附、运动学 vs 动态切换、重量/力量模型 | P3–P4 |
| `docs/physics/10-destruction-projectiles.md` | 可破坏物数据、固定掉落、链式上限、投射物 CCD、事件驱动视觉物理 | P5–P6 |
| `docs/physics/11-performance-data-oriented.md` | SoA/池、零分配、缓存、图着色、SIMD/WASM/Worker 取舍、基准方法 | P7 |
| `docs/physics/12-frontier.md` | XPBD、刚体 XPBD、AVBD、GPU 物理、可微/学习型物理；何时不该用前沿方法 | P8 |
| `docs/physics/13-formulas-glossary.md` | 全部公式速查、符号表、单位表、参数表、常见错误清单 | 持续 |

截至 2026-12-25，`docs/physics/00-overview.md` 至 `07-friction-stacking-sleep.md` 已随 P0–P2 实现完成；后续章节随对应阶段补写。

### 12.2 每章的统一模板

每篇实现文档必须包含以下小节，缺一不可：

1. **本章解决什么问题**：一个具体场景（如“箱子为什么能叠住”），以及读者应具备的前置章节。
2. **直觉与几何图**：先用图和日常类比解释，再上公式；图用 ASCII 或 Mermaid，不依赖外部图片。
3. **数学定义与推导**：符号表、量纲检查、从牛顿定律/约束方程推到算法公式；关键结论给出“证明/理由”，不贴无解释的公式。
4. **算法伪代码**：循环边界、容差、退化分支、复杂度；与项目函数一一对应。
5. **代码映射**：文件路径、函数名、输入输出、状态归属、依赖方向；每段代码对应的文档小节。
6. **参数与调参**：单位、默认值、允许范围、对玩法的影响、如何用测试校准。
7. **验证与数值实验**：闭式解测试、守恒量/能量测试、失败回放、性能数据；记录基准机器与命令。
8. **常见坑**：至少 3 条真实错误模式（如法线方向反、累积冲量误夹紧、warm start 未匹配、`Math.hypot` 平台差异）。
9. **参考资料与延伸阅读**：在一手资料旁标注“对应本文章节”，避免只给链接。
10. **练习**：2–3 个由浅入深的小改动（如把恢复系数从 0 改到 1、把 4 子步改成 1 子步观察堆叠差异）。

### 12.3 初学者学习路径

**第一阶段：能看懂并跑通（00–03）**

1. 读 `00`，了解 MKS、Y 轴向上、60Hz 与子步概念；运行现有测试。
2. 读 `01–02`，手算一个自由落体与一次球-球碰撞，对照 `vec3/quat` 与积分函数。
3. 读 `03`，理解为什么先更新速度再更新位置，为什么物理不能直接用 `requestAnimationFrame` 的 `delta`。

**第二阶段：碰撞与约束（04–08）**

4. 读 `04`，画出 AABB 树查询过程；用 `?debug=physics` 观察候选对。
5. 读 `05`，先只实现球-球/胶囊-胶囊解析解，再理解 SAT 裁剪与 GJK/EPA。
6. 读 `06–07`，从单点法向冲量推到多点摩擦与 Soft Step；用堆叠测试观察 warm start 与 slop 的作用。
7. 读 `08`，比较“离散检测为什么穿墙”和“扫掠为什么能防隧穿”。

**第三阶段：玩法与工程（09–11）**

8. 读 `09`，理解“外观上是角色、底层是胶囊”，以及重量/力量如何作用于冲量。
9. 读 `10`，把事件流从 `CombatSim` 追到客户端碎片。
10. 读 `11`，用基准脚本看分配、缓存与并行取舍；亲手做一个从零分配开始的小优化。

**第四阶段：前沿（12）**

11. 读 `12`，比较 SI、Soft Step、XPBD、AVBD 的适用边界；阅读原始论文并复现一个小实验（如 1D 软约束 vs XPBD 的刚度-迭代关系）。

### 12.4 代码中的资料索引标记

实现时在复杂函数上方使用稳定标记，便于直接跳转资料：

```ts
// [P-06] Sequential impulses: docs/physics/06-solver-sequential-impulses.md#推导
// 对应参考：Catto GDC 2009; Allen Chou 2013
```

`[P-xx]` 与 `PhysicsReferences.md` 中的编号保持一致；新增算法必须先补参考条目和章节说明，再写代码。

## 13. 风险、开放问题与决策记录

### 13.1 主要风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| JS 浮点与数学函数导致跨平台不一致 | 回放/不同浏览器结果不同 | v1.1 只承诺 D1/D2；物理热路径禁用 `Math.hypot/sin/cos`；在线服务器权威；P7/P8 研究确定性数学层 |
| 物理改动破坏既有战斗手感 | 既有测试/玩家体验回归 | P3/P4 保持动作时序；旧 2D 路径在 `y=0` 下完全等价；行为变化全部有测试断言区间 |
| 装备重量数值失衡 | 重甲/轻甲选择退化 | 公式集中参数化，用训练场对比与表格测试；只改系数不改公式；保留 PvE/PvP 模式独立上限 |
| 模块膨胀与 `combatSim.ts` 继续变大 | 维护困难，违反代码规范 | 新物理全部放 `physics3d/` 与适配层；`combatSim` 只做调用；行数门禁检查 |
| 视觉物理消耗帧预算或反写状态 | 掉帧/作弊/回放不一致 | 纯事件驱动、对象池、低画质档；`sim/` 不 import Three；视觉随机由事件 seed 派生 |
| 过早并行/引入 WASM 增加复杂度 | 小场景更慢、调试困难 | v1.1 串行 TS；P8 才做受控实验，默认保持纯 TS 后端与同一测试集 |
| 物理接触决定命中结果导致不公平 | 手感随机、PvP 争议 | 命中判定留在解析 `combatSim`，物理只处理命中后的运动与破坏 |
| 未来加入软体/布料破坏现有接口 | 大重构 | 第 5 节保留 `SolverBackend` 与 XPBD 接口；`ShapeDesc` 可扩展但核心窄相不依赖具体软体实现 |

### 13.2 待实现时确认的开放问题

1. 装备重量逐件数值（需要为现有每把武器/每套护甲填表并做强弱对比）。
2. 显式 `Action.Finisher` 动作清单（v1.1 先用破防 + 连段重击；后续可给特定武器终结技打标签）。
3. 训练场可破坏物摆放与固定掉落是否接入现有奖励，避免影响经济曲线。
4. 武器动作是否只做解析命中，还是未来长柄武器加入“扫掠胶囊”；v1.1 默认保持解析命中。
5. 在线快照是否需要发送 `y/vy`（答案是必须；从 P4 起协议版本升级，旧房间拒绝或按版本隔离）。

### 13.3 决策记录

| 编号 | 决策 | 理由 |
| --- | --- | --- |
| D-01 | 自研 TS 内核，不用外部物理库运行时 | 保持 `sim/` 纯 TS、服务端复用、可学习与可裁剪 |
| D-02 | 主求解器选 Soft Step，XPBD 留接口 | 小场景稳定性、固定工作量、冲量层玩法表达直接 |
| D-03 | 命中判定留在 `combatSim` 解析几何 | 公平、可测、与动作时间轴一致 |
| D-04 | 角色地面运动学 + 受击动态体 | 操作手感与真实击飞兼得 |
| D-05 | 装备重量 + 力量推导机动性与有效质量 | 让装备选择有物理后果，且不破坏动作时序 |
| D-06 | 视觉物理完全事件驱动、单向数据流 | 防止视觉误差影响权威、便于回放与降级 |
| D-07 | PvP 默认 `finisher` 受限击飞（破防/连段重击终结），可切 `off`；默认空场 | 保留物理反馈，同时用短滞空、落地短硬直与再次击飞免疫避免无限连 |
| D-08 | v1.1 串行 4 子步，不做 Worker/SIMD | 场景小、延迟敏感、确定性优先 |
| D-09 | 热路径固定容量池 + 零分配 | 避免 GC 卡顿，接近 Jolt/Box2D 的工程标准 |
| D-10 | 先文档后实现，按 P0–P8 渐进合入 | 每阶段可验证、可回退，学习者能按章节跟读 |

## 14. 参考阅读入口

完整分类、每本书/演讲/论文“对应本项目哪一部分”的说明见 [PhysicsReferences.md](./PhysicsReferences.md)。实现时最常用的直接入口：

- **总览与资料索引**：[Box2D Publications](https://box2d.org/publications/)（Catto 2005–2019 全部 GDC 教程）、[Jolt Physics Architecture](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0)、[Rapier Determinism](https://rapier.rs/docs/user_guides/rust/determinism/)。
- **顺序冲量与约束**：[GDC 2005 Iterative Dynamics](https://box2d.org/files/ErinCatto_IterativeDynamics_GDC2005.pdf)、[GDC 2009 Modeling and Solving Constraints](https://box2d.org/files/ErinCatto_ModelingAndSolvingConstraints_GDC2009.pdf)、[Allen Chou: Constraints & Sequential Impulse](https://allenchou.net/2013/12/game-physics-constraints-sequential-impulse)。
- **Soft Step / Soft Constraints**：[Catto, Solver2D (2024)](https://box2d.org/posts/2024/02/solver2d/)、[GDC 2011 Soft Constraints](https://box2d.org/files/ErinCatto_SoftConstraints_GDC2011.pdf)、[Box2D v3 源码](https://github.com/erincatto/box2d)。
- **碰撞几何**：[Ericson, Real-Time Collision Detection](https://doi.org/10.1201/b14581)、[Catto GDC 2019 Dynamic BVH](https://box2d.org/files/ErinCatto_DynamicBVH_Full.pdf)、[Box2D-Lite](https://github.com/erincatto/box2d-lite)。
- **3D 工程架构**：[Jolt Physics](https://github.com/jrouwe/JoltPhysics)、[Jolt GDC 2022](https://gdcvault.com/play/1027560/Architecting-Jolt-Physics-for-Horizon)、[Box3D（2026，Catto 的 3D 后继）](https://github.com/erincatto/box3d)。
- **XPBD 与前沿**：[XPBD 2016](https://doi.org/10.1145/2994258.2994272)、[Rigid Body XPBD 2020](https://matthias-research.github.io/pages/publications/PBDBodies.pdf)、[AVBD 2025](https://doi.org/10.1145/3731195)。
- **课程与书籍**：[Millington, Game Physics Engine Development](https://www.elsevier.com/books/game-physics-engine-development/millington/978-0-12-381976-5)、[House & Keyser, Foundations of Physically Based Modeling and Animation](https://doi.org/10.1201/9781315373140)、[Baraff & Witkin, Physically Based Modeling](https://www-2.cs.cmu.edu/~baraff/sigcourse/notesd1.pdf)。
