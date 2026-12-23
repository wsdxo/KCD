import type { CodexEntry, ConceptDef, LoreDoc } from './types.ts';

export const CONCEPTS: readonly ConceptDef[] = [
  {
    id: 'concept.org.logic_gates',
    domain: 'org',
    title: '逻辑门与组合逻辑',
    summary: '与、或、非、异或等基本门把布尔输入组合成确定的输出；多个门组成的无环组合逻辑就是一台“会算真假”的机器。',
    related: ['concept.org.clock'],
  },
  {
    id: 'concept.org.clock',
    domain: 'org',
    title: '时钟与状态',
    summary: '时钟节拍让电路按拍推进；组合逻辑决定“这一拍算什么”，触发器/寄存器保存“这一拍之后记住什么”。',
    related: ['concept.org.logic_gates', 'concept.os.scheduling'],
  },
  {
    id: 'concept.os.deadlock',
    domain: 'os',
    title: '死锁与等待图',
    summary: '多个执行者各持有一部分资源、又互相等待对方释放时，等待图出现环，系统进入死锁；打破环即可恢复推进。',
    related: ['concept.os.scheduling'],
  },
  {
    id: 'concept.os.scheduling',
    domain: 'os',
    title: '调度',
    summary: '有限的计算时间要在多个任务间分配；先来先服务、最短任务优先等策略，是在吞吐、等待时间与公平之间的取舍。',
    related: ['concept.os.deadlock'],
  },
  {
    id: 'concept.net.arq',
    domain: 'net',
    title: '可靠传输：确认与重传',
    summary: '丢包、迟到、重复是网络的常态；接收方回执确认、发送方超时重传、按序号去重，是可靠传输协议的三块基石。',
    related: ['concept.net.routing'],
  },
  {
    id: 'concept.net.routing',
    domain: 'net',
    title: '路由与最短路',
    summary: '把中继点看成图上的节点、链路代价看成边权，选择总代价最小的路径就是最短路问题；TTL 防止分组在环路里打转。',
    related: ['concept.dsa.graphs'],
  },
  {
    id: 'concept.dsa.graphs',
    domain: 'dsa',
    title: '图与最短路',
    summary: '图由顶点和边组成；广度优先搜索适合无权最短路，Dijkstra 等算法在非负边权图上逐步确定最短距离。',
    related: ['concept.net.routing', 'concept.os.deadlock'],
  },
  {
    id: 'concept.dsa.cache_lru',
    domain: 'dsa',
    title: '缓存与淘汰策略',
    summary: '缓存容量有限时，必须决定移出谁。LRU 淘汰“最久未使用”的数据，用哈希表 + 双向链表可以在 O(1) 时间完成访问与淘汰。',
  },
  {
    id: 'concept.ml.generalization',
    domain: 'ml',
    title: '特征、训练与泛化',
    summary: '模型从带标签的样本中学习特征与结果的关系；训练集表现好不代表学到了规律，还要看它能否在未见过的验证样本上泛化。',
  },
  {
    id: 'concept.rl.reward',
    domain: 'rl',
    title: '强化学习与奖励塑形',
    summary: '智能体通过状态—动作—奖励的反复试错学习策略；奖励设计会塑造行为，探索与利用的平衡决定它能否发现更好的路线。',
  },
  {
    id: 'concept.llm.context',
    domain: 'llm',
    title: '上下文窗口与幻觉',
    summary: '语言模型只“看见”当前上下文里的内容；上下文缺失或错误时，它仍可能生成通顺但无依据的答案。先检索可靠材料再生成，就是 RAG 的核心思路。',
  },
];

export const CODEX_ENTRIES: readonly CodexEntry[] = [
  {
    id: 'codex.org.gates',
    conceptId: 'concept.org.logic_gates',
    title: '原律残页 · 门与真值',
    body: '一个门电路接收若干 0/1 输入，输出确定的 0/1。把多个门串联成没有回路的网络，就得到组合逻辑；门电路是处理器“做判断”的最小积木。',
    diagramKey: 'diagram.logic_gates',
  },
  {
    id: 'codex.org.clock',
    conceptId: 'concept.org.clock',
    title: '原律残页 · 钟与拍',
    body: '组合逻辑算得快慢不一，时钟给全城统一的拍子：每一拍组合逻辑给出结果，寄存器在拍沿存下状态。钟楼若乱，整座城便无法同步。',
    diagramKey: 'diagram.clock_ticks',
  },
  {
    id: 'codex.os.deadlock',
    conceptId: 'concept.os.deadlock',
    title: '原律残页 · 等待之环',
    body: '把“谁等谁”画成有向图：若图中有环，且环上每个执行者都不肯释放手里的资源，就发生了死锁。解决方式包括：统一资源顺序、超时放弃、或撤销环上一个执行者。',
    diagramKey: 'diagram.wait_for_graph',
  },
  {
    id: 'codex.os.scheduling',
    conceptId: 'concept.os.scheduling',
    title: '原律残页 · 修士排班',
    body: '一个炉口一次只能烤一炉面包。先来先烤简单公平；先做耗时最短的活，平均等待时间更短，但长活可能被不断插队。没有放之四海皆准的策略，只有取舍。',
    diagramKey: 'diagram.schedule_timeline',
  },
  {
    id: 'codex.net.arq',
    conceptId: 'concept.net.arq',
    title: '原律残页 · 回执与重燃',
    body: '发送方发出消息后等待 ACK；若超时未收到，就重传。接收方按序号去重，避免重复消息被当成新消息。超时太短会制造无谓重传，太长则会错过时限。',
    diagramKey: 'diagram.arq_timeline',
  },
  {
    id: 'codex.net.routing',
    conceptId: 'concept.net.routing',
    title: '原律残页 · 商路与路由',
    body: '把驿站当节点、道路当边：代价最小的商路可用最短路算法求得。每封急信带一个最大跳数（TTL），防止在环路上无限转圈。',
  },
  {
    id: 'codex.dsa.graphs',
    conceptId: 'concept.dsa.graphs',
    title: '原律残页 · 图册',
    body: '目录是一张图：每一卷书指向另一卷。若指针形成环，就永远找不到尽头；若边有权，最短路算法能找到总代价最小的一条走法。',
  },
  {
    id: 'codex.dsa.cache_lru',
    conceptId: 'concept.dsa.cache_lru',
    title: '原律残页 · 案头二席',
    body: '案头只放得下两卷书。最久没被翻看的书先送回库房，新拿来的书放在最顺手处——这就是 LRU 缓存。',
  },
  {
    id: 'codex.ml.generalization',
    conceptId: 'concept.ml.generalization',
    title: '原律残页 · 归纳与验证',
    body: '只用少量样本学出的“规律”可能是巧合。把样本分成训练与验证两部分，观察它是否仍然准确，才能判断模型是在归纳，还是在死记。',
  },
  {
    id: 'codex.rl.reward',
    conceptId: 'concept.rl.reward',
    title: '原律残页 · 鞭与蜜',
    body: '奖励决定学什么。只奖“抓到兔子”会让机兽鲁莽；奖“按指令靠近再等待”才能塑造稳定行为。探索太少会卡在旧习惯里，探索太多则难以稳定。',
  },
  {
    id: 'codex.llm.context',
    conceptId: 'concept.llm.context',
    title: '原律残页 · 耳室七页',
    body: '神谕不会读完整座书库，它只读你放入耳室的几页。答非所问时，先检查放进去的材料是否正确；对流畅但无出处的回答要保持怀疑。',
  },
];

export const LORE_DOCS: readonly LoreDoc[] = [
  {
    id: 'lore.clockwork_workshop',
    title: '钟楼地窖的接线手记',
    source: '司钟卫 · 抄录自无名匠人',
    body: '「异或」只在两路不同时燃；「与」须两路皆燃；「非」则把燃者熄之。地窖旧闸自去岁起再不启，我试了八次，唯有一法让启灯长明——倘若你懂这几枚铜片的脾气，便不必像我一般耗到白头。',
    conceptIds: ['concept.org.logic_gates', 'concept.org.clock'],
    unlockCodex: ['codex.org.gates', 'codex.org.clock'],
    relatedPuzzleId: 'puzzle.org.clockwork_lock',
  },
  {
    id: 'lore.seven_locks',
    title: '七印回廊的规矩',
    source: '七印修会 · 院规抄本',
    body: '掌钥者甲持东门之钥，却要等乙的印章；乙又等丙的灯油；丙等丁的旧账；丁偏又等甲的钥匙。抄写员戊与己各攥一半火漆，也互不相让。守灯人庚排在戊后面，只等一盏灯油。众人皆守规矩，门却百年不开。老院长只说：若无人肯先松手，便先断那根最不该绕回去的线。',
    conceptIds: ['concept.os.deadlock', 'concept.os.scheduling'],
    unlockCodex: ['codex.os.deadlock', 'codex.os.scheduling'],
    relatedPuzzleId: 'puzzle.os.seven_locks',
  },
  {
    id: 'lore.beacon_laws',
    title: '烽火十二律',
    source: '边军烽燧令 · 残卷',
    body: '无回火则不换讯；三息无应，则重燃旧讯；旧讯重至，验其号，同号者弃之；新讯过急而敌台应接不暇者，减其窗。讯不可轻弃，亦不可空燃，三十息内三讯不至者，烽长受罚。',
    conceptIds: ['concept.net.arq'],
    unlockCodex: ['codex.net.arq'],
    relatedPuzzleId: 'puzzle.net.beacon_protocol',
  },
  {
    id: 'lore.granary_notes',
    title: '仓廪手记 · 卷三',
    source: '边陲仓吏 · 手记',
    body: '库中仅余二席，麦、盐、铁、柴依次入库。管事不看出身，只问哪一袋最久无人取用；最旧者先出，新入者居首。如此一年，寻常取用十有七八不必开深处库门。',
    conceptIds: ['concept.dsa.cache_lru'],
    unlockCodex: ['codex.dsa.cache_lru'],
  },
  {
    id: 'lore.echo_oracle',
    title: '多舌圣像的耳朵',
    source: '七印修会 · 秘仪注疏',
    body: '圣像只读你放入耳室的七页纸；页外之事，它亦会言之凿凿，然多半是伪。故问者先择其卷，再核其源；若放入伪证，勿怪圣像以伪答之。',
    conceptIds: ['concept.llm.context'],
    unlockCodex: ['codex.llm.context'],
  },
];

export function validateLore(
  concepts: readonly ConceptDef[],
  docs: readonly LoreDoc[],
  codex: readonly CodexEntry[],
  knownPuzzleIds?: ReadonlySet<string>,
): string[] {
  const errors: string[] = [];
  const conceptIds = new Set(concepts.map((c) => c.id));
  const codexIds = new Set(codex.map((c) => c.id));
  const docIds = new Set<string>();
  for (const c of concepts) {
    for (const r of c.related ?? []) {
      if (!conceptIds.has(r)) errors.push(`concept '${c.id}': unknown related '${r}'`);
    }
  }
  for (const e of codex) {
    if (!conceptIds.has(e.conceptId)) errors.push(`codex '${e.id}': unknown concept '${e.conceptId}'`);
  }
  for (const d of docs) {
    if (docIds.has(d.id)) errors.push(`lore '${d.id}': duplicate id`);
    docIds.add(d.id);
    for (const c of d.conceptIds) {
      if (!conceptIds.has(c)) errors.push(`lore '${d.id}': unknown concept '${c}'`);
    }
    for (const c of d.unlockCodex ?? []) {
      if (!codexIds.has(c)) errors.push(`lore '${d.id}': unknown codex '${c}'`);
    }
    if (d.relatedPuzzleId && knownPuzzleIds && !knownPuzzleIds.has(d.relatedPuzzleId)) {
      errors.push(`lore '${d.id}': unknown puzzle '${d.relatedPuzzleId}'`);
    }
  }
  return errors;
}
