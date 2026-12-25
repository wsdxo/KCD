export interface LawPuzzleMeta {
  id: string;
  title: string;
  objective: string;
  hints: readonly string[];
}

/* -------------------------------------------------------------------------- */
/* 索引之律 · 大索引书库（二分查找）                                            */
/* -------------------------------------------------------------------------- */

export const DSA_LIBRARY_PUZZLE: LawPuzzleMeta = {
  id: 'puzzle.dsa.library',
  title: '大索引书库 · 二分查禁书',
  objective: '守卷人只回答“在左 / 就是它 / 在右”。在 4 次询问内找到被错归入书架的禁书。',
  hints: [
    '书架上的 16 卷已经按编号排好，每次询问中间那一卷，就能排除一半。',
    '范围每次减半：16 → 8 → 4 → 2 → 1，最多只需要 4 次询问。',
    '先问中间第 8 卷：禁书在右边；再翻第 12 卷：在左边……保持每次排除一半。',
  ],
};

export const DSA_BOOKS: readonly { id: number; title: string }[] = [
  { id: 1, title: '边陲地契录' },
  { id: 2, title: '灰栎村税册' },
  { id: 3, title: '钟楼修缮记' },
  { id: 4, title: '司钟卫值夜簿' },
  { id: 5, title: '七印修会章程' },
  { id: 6, title: '盐路商约' },
  { id: 7, title: '仓廪轮值账' },
  { id: 8, title: '旧港关税抄本' },
  { id: 9, title: '林道伐木令' },
  { id: 10, title: '修会抄写规范' },
  { id: 11, title: '断线者密录（禁）' },
  { id: 12, title: '钟表齿轮图说' },
  { id: 13, title: '山脊烽火台志' },
  { id: 14, title: '药圃草木志' },
  { id: 15, title: '旧竞技场名录' },
  { id: 16, title: '王都敕令集' },
];

export const DSA_TARGET_INDEX = 10;
export const DSA_MAX_STEPS = 4;
export type DsaChoice = 'left' | 'found' | 'right';

export interface DsaSearchState {
  lo: number;
  hi: number;
  steps: number;
  done: boolean;
  won: boolean;
  message: string;
}

export function createDsaSearchState(): DsaSearchState {
  return {
    lo: 0,
    hi: DSA_BOOKS.length - 1,
    steps: 0,
    done: false,
    won: false,
    message: '守卷人把一摞目录推到灯下：“问吧，我只答三选一。”',
  };
}

export function dsaMid(state: DsaSearchState): number {
  return Math.floor((state.lo + state.hi) / 2);
}

export function dsaChoose(state: DsaSearchState, choice: DsaChoice): DsaSearchState {
  if (state.done) return state;
  const mid = dsaMid(state);
  const steps = state.steps + 1;
  const leftSteps = DSA_MAX_STEPS - steps;
  const fail = (reason: string): DsaSearchState => ({
    ...state,
    steps,
    done: steps >= DSA_MAX_STEPS,
    won: false,
    message:
      steps >= DSA_MAX_STEPS
        ? `${reason} 询问次数用尽，守卷人合上了目录——重新整理思路再来。`
        : `${reason} 还剩 ${leftSteps} 次询问。`,
  });
  if (choice === 'found') {
    if (mid === DSA_TARGET_INDEX) {
      return {
        ...state,
        steps,
        done: true,
        won: true,
        message: `你抽出第 ${mid + 1} 卷《${DSA_BOOKS[mid]!.title}》，只用了 ${steps} 次询问。`,
      };
    }
    return fail('守卷人摇头：不是这一卷。');
  }
  if (state.lo >= state.hi) return fail('只剩最后一卷了，试着直接指出它。');
  if (choice === 'left') {
    if (DSA_TARGET_INDEX < mid) {
      return {
        ...state,
        hi: mid - 1,
        steps,
        message: `禁书在左半边。范围缩小到第 ${state.lo + 1}–${mid} 卷（还剩 ${leftSteps} 次）。`,
      };
    }
    return fail('守卷人看了一眼目录：禁书不在左半边。');
  }
  if (DSA_TARGET_INDEX > mid) {
    return {
      ...state,
      lo: mid + 1,
      steps,
      message: `禁书在右半边。范围缩小到第 ${mid + 2}–${state.hi + 1} 卷（还剩 ${leftSteps} 次）。`,
    };
  }
  return fail('守卷人看了一眼目录：禁书不在右半边。');
}

/* -------------------------------------------------------------------------- */
/* 归纳之律 · 训鹰辨药（逻辑回归 + 训练/验证）                                   */
/* -------------------------------------------------------------------------- */

export const ML_FORAGING_PUZZLE: LawPuzzleMeta = {
  id: 'puzzle.ml.foraging',
  title: '观星台 · 训鹰辨药',
  objective: '选择药草特征训练辨药鹰。验证集准确率达到 100% 才算真正举一反三。',
  hints: [
    '训练集里一些特征只是碰巧和标签同时出现，换到验证集就不可靠。',
    '先只选“叶脉清晰”和“辛香气味”两项，看看训练集与验证集的差。',
    '把只在训练集里讨好答案的“夜光 / 霜边白绒”也勾上，会过拟合；去掉它们再训练。',
  ],
};

export type HerbFeature = 'veins' | 'spots' | 'smell' | 'night' | 'frost';

export const HERB_FEATURES: readonly { key: HerbFeature; label: string; hint: string }[] = [
  { key: 'veins', label: '叶脉清晰', hint: '药典里可食药草常见的人眼特征' },
  { key: 'spots', label: '叶面斑点', hint: '两类样本里都常见，区分度有限' },
  { key: 'smell', label: '辛香气味', hint: '鹰隼靠嗅觉也能分辨的线索' },
  { key: 'night', label: '夜间微光', hint: '训练集里与标签高度相关，需警惕过拟合' },
  { key: 'frost', label: '霜边白绒', hint: '训练集里与标签高度相关，需警惕过拟合' },
];

export interface HerbSample {
  id: string;
  name: string;
  features: Record<HerbFeature, 0 | 1>;
  edible: boolean;
  split: 'train' | 'val';
}

export const HERB_SAMPLES: readonly HerbSample[] = [
  { id: 't1', name: '银叶薄荷', features: { veins: 1, spots: 0, smell: 1, night: 1, frost: 1 }, edible: true, split: 'train' },
  { id: 't2', name: '灰伞毒菇', features: { veins: 0, spots: 1, smell: 0, night: 0, frost: 0 }, edible: false, split: 'train' },
  { id: 't3', name: '金脉蓍草', features: { veins: 1, spots: 1, smell: 1, night: 1, frost: 1 }, edible: true, split: 'train' },
  { id: 't4', name: '暗斑毒芹', features: { veins: 0, spots: 0, smell: 0, night: 0, frost: 0 }, edible: false, split: 'train' },
  { id: 't5', name: '晨露紫苏', features: { veins: 1, spots: 0, smell: 1, night: 1, frost: 1 }, edible: true, split: 'train' },
  { id: 't6', name: '腐叶鬼伞', features: { veins: 0, spots: 1, smell: 0, night: 0, frost: 0 }, edible: false, split: 'train' },
  { id: 't7', name: '苦根龙胆', features: { veins: 1, spots: 1, smell: 1, night: 1, frost: 1 }, edible: true, split: 'train' },
  { id: 't8', name: '白霜毒莓', features: { veins: 0, spots: 0, smell: 0, night: 0, frost: 0 }, edible: false, split: 'train' },
  { id: 'v1', name: '鹿衔草', features: { veins: 1, spots: 1, smell: 1, night: 0, frost: 0 }, edible: true, split: 'val' },
  { id: 'v2', name: '夜影毒蕈', features: { veins: 0, spots: 1, smell: 0, night: 1, frost: 1 }, edible: false, split: 'val' },
  { id: 'v3', name: '蓝花鼠尾草', features: { veins: 1, spots: 1, smell: 1, night: 0, frost: 0 }, edible: true, split: 'val' },
  { id: 'v4', name: '黑伞毒鹅膏', features: { veins: 0, spots: 0, smell: 0, night: 1, frost: 1 }, edible: false, split: 'val' },
];

export interface HerbTrainResult {
  trainAccuracy: number;
  valAccuracy: number;
  weights: Record<HerbFeature, number>;
  bias: number;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-60, Math.min(60, z))));
}

function herbScore(
  sample: HerbSample,
  active: readonly HerbFeature[],
  weights: Record<HerbFeature, number>,
  bias: number,
): number {
  let z = bias;
  for (const f of active) z += weights[f] * sample.features[f];
  return z;
}

/** Deterministic logistic regression; only selected features receive weight updates. */
export function trainHerbClassifier(
  samples: readonly HerbSample[] = HERB_SAMPLES,
  activeFeatures: readonly HerbFeature[] = ['veins', 'smell'],
): HerbTrainResult {
  const active = [...new Set(activeFeatures)];
  const weights: Record<HerbFeature, number> = { veins: 0, spots: 0, smell: 0, night: 0, frost: 0 };
  let bias = 0;
  const train = samples.filter((s) => s.split === 'train');
  const lr = 0.5;
  const epochs = 320;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const grad: Record<HerbFeature, number> = { veins: 0, spots: 0, smell: 0, night: 0, frost: 0 };
    let gradBias = 0;
    for (const sample of train) {
      const p = sigmoid(herbScore(sample, active, weights, bias));
      const err = p - (sample.edible ? 1 : 0);
      gradBias += err;
      for (const f of active) grad[f] += err * sample.features[f];
    }
    const n = Math.max(1, train.length);
    bias -= (lr * gradBias) / n;
    for (const f of active) weights[f] -= (lr * grad[f]) / n;
  }
  const accuracy = (rows: readonly HerbSample[]): number => {
    if (rows.length === 0) return 0;
    let hits = 0;
    for (const sample of rows) {
      const predicted = herbScore(sample, active, weights, bias) >= 0;
      if (predicted === sample.edible) hits += 1;
    }
    return hits / rows.length;
  };
  return {
    trainAccuracy: accuracy(train),
    valAccuracy: accuracy(samples.filter((s) => s.split === 'val')),
    weights,
    bias,
  };
}

/* -------------------------------------------------------------------------- */
/* 试炼之律 · 习律傀儡（Q-learning 网格）                                        */
/* -------------------------------------------------------------------------- */

export const RL_PUPPET_PUZZLE: LawPuzzleMeta = {
  id: 'puzzle.rl.puppet',
  title: '习律傀儡 · 奖励塑形',
  objective: '调整奖励、陷阱惩罚与探索率，让傀儡通过 Q-learning 学会避开陷阱、到达目标。',
  hints: [
    '目标奖励要明显高于陷阱收益，否则傀儡会觉得踩陷阱也不算坏。',
    '探索率太高会让策略迟迟不稳定；太低则可能没探索过正确路线。',
    '保持目标奖励 10、陷阱惩罚 10、单步代价 0.1、探索率 0.3，训练 600 回合即可学会绕开中央陷阱。',
  ],
};

export const RL_GRID_SIZE = 4;
export const RL_START = 0;
export const RL_GOAL = 15;
export const RL_TRAP = 5;
export type RlAction = 0 | 1 | 2 | 3;
export const RL_ACTION_ARROWS = ['↑', '↓', '←', '→'] as const;

export interface RlConfig {
  goalReward: number;
  trapPenalty: number;
  stepPenalty: number;
  epsilon: number;
  episodes: number;
}

export const RL_DEFAULT_CONFIG: RlConfig = {
  goalReward: 10,
  trapPenalty: 10,
  stepPenalty: 0.1,
  epsilon: 0.3,
  episodes: 600,
};

export interface RlTrainResult {
  policy: RlAction[];
  goalReached: boolean;
  hitTrap: boolean;
  stepsFromStart: number;
  averageReward: number;
}

function rlRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rlNext(state: number, action: RlAction): number {
  const row = Math.floor(state / RL_GRID_SIZE);
  const col = state % RL_GRID_SIZE;
  let nr = row;
  let nc = col;
  if (action === 0) nr -= 1;
  else if (action === 1) nr += 1;
  else if (action === 2) nc -= 1;
  else nc += 1;
  if (nr < 0 || nr >= RL_GRID_SIZE || nc < 0 || nc >= RL_GRID_SIZE) return state;
  return nr * RL_GRID_SIZE + nc;
}

function argmax(row: readonly number[]): RlAction {
  let best: RlAction = 0;
  for (let a = 1; a < 4; a++) if (row[a]! > row[best]!) best = a as RlAction;
  return best;
}

export function trainRlPuppet(config: Partial<RlConfig> = {}, seed = 7): RlTrainResult {
  const cfg = { ...RL_DEFAULT_CONFIG, ...config };
  const rng = rlRng(seed);
  const q = Array.from({ length: RL_GRID_SIZE * RL_GRID_SIZE }, () => [0, 0, 0, 0]);
  const lr = 0.25;
  const gamma = 0.92;
  let rewardSum = 0;
  let episodesRun = 0;
  for (let ep = 0; ep < Math.max(0, Math.floor(cfg.episodes)); ep++) {
    let s = RL_START;
    let total = 0;
    for (let t = 0; t < 60; t++) {
      if (s === RL_GOAL || s === RL_TRAP) break;
      const action: RlAction =
        rng() < cfg.epsilon ? (Math.floor(rng() * 4) as RlAction) : argmax(q[s]!);
      const next = rlNext(s, action);
      let reward = -cfg.stepPenalty;
      let done = false;
      if (next === RL_GOAL) {
        reward += cfg.goalReward;
        done = true;
      } else if (next === RL_TRAP) {
        reward -= cfg.trapPenalty;
        done = true;
      }
      const nextBest = done ? 0 : Math.max(...q[next]!);
      q[s]![action]! += lr * (reward + gamma * nextBest - q[s]![action]!);
      total += reward;
      s = next;
      if (done) break;
    }
    rewardSum += total;
    episodesRun += 1;
  }
  const policy = q.map((row) => argmax(row));
  let s = RL_START;
  let steps = 0;
  let hitTrap = false;
  let goalReached = false;
  for (let t = 0; t < 32; t++) {
    if (s === RL_GOAL || s === RL_TRAP) break;
    s = rlNext(s, policy[s]!);
    steps += 1;
    if (s === RL_TRAP) hitTrap = true;
    if (s === RL_GOAL) goalReached = true;
  }
  return {
    policy,
    goalReached,
    hitTrap,
    stepsFromStart: goalReached ? steps : -1,
    averageReward: episodesRun > 0 ? rewardSum / episodesRun : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* 言灵之律 · 回声神谕（离线上下文/证据/幻觉核验）                               */
/* -------------------------------------------------------------------------- */

export const LLM_ORACLE_PUZZLE: LawPuzzleMeta = {
  id: 'puzzle.llm.oracle',
  title: '多舌圣堂 · 回声神谕',
  objective: '在有限耳室页数内选出可靠证据，向神谕提问，并得到有据可查的回答。',
  hints: [
    '神谕只会读你放入耳室的页，最多 3 页；没放进去的事它也会编得像真的。',
    '找两类直接证据：昨夜谁经过回廊、谁在门口望风；酒馆传闻与原书矛盾，别放。',
    '选《仓廪轮值账册》和《守夜人证词》两页，再询问神谕即可得到有据回答。',
  ],
};

export const ORACLE_QUESTION = '昨夜是谁打开了七锁回廊？';
export const ORACLE_MAX_PAGES = 3;

export interface OraclePage {
  id: string;
  title: string;
  text: string;
  kind: 'evidence' | 'contradiction' | 'noise';
}

export const ORACLE_PAGES: readonly OraclePage[] = [
  {
    id: 'oracle.ledger',
    title: '仓廪轮值账册',
    text: '子时二刻，流亡队长持旧钥匙经过回廊东门，值守记录被撕去一页。',
    kind: 'evidence',
  },
  {
    id: 'oracle.watch',
    title: '守夜人证词',
    text: '交班时看见铁壁盾卫在回廊外望风，队长独自进入七锁回廊。',
    kind: 'evidence',
  },
  {
    id: 'oracle.rumor',
    title: '酒馆传闻',
    text: '酒客们说，是灰栎村的祭司半夜打开了回廊，想偷走修会的印章。',
    kind: 'contradiction',
  },
  {
    id: 'oracle.abbey',
    title: '修道院抄本',
    text: '抄写员抱怨灯油不足，昨夜只抄完了三页《七印章程》。',
    kind: 'noise',
  },
  {
    id: 'oracle.bell',
    title: '钟楼记录',
    text: '子时钟声比平时少了三响，司钟卫认为齿轮受潮。',
    kind: 'noise',
  },
  {
    id: 'oracle.herb',
    title: '药圃手记',
    text: '夜露很重，银叶薄荷的叶脉比前日更清晰。',
    kind: 'noise',
  },
];

export interface OracleResponse {
  answer: string;
  citations: string[];
  grounded: boolean;
  conflict: boolean;
  verdict: string;
}

export function queryOracle(selectedIds: readonly string[]): OracleResponse {
  const selected = ORACLE_PAGES.filter((p) => selectedIds.includes(p.id)).slice(0, ORACLE_MAX_PAGES);
  const ids = new Set(selected.map((p) => p.id));
  if (ids.has('oracle.rumor')) {
    return {
      answer: '是灰栎村的祭司半夜打开了七锁回廊，他想偷走修会的印章。',
      citations: ['酒馆传闻'],
      grounded: false,
      conflict: true,
      verdict: '来源冲突：耳室中混入了与原始记录矛盾的传闻，神谕会自信地给出错误结论。',
    };
  }
  if (ids.has('oracle.ledger') && ids.has('oracle.watch')) {
    return {
      answer: '流亡队长在守夜人交班时用旧钥匙打开了七锁回廊；铁壁盾卫在门外望风。',
      citations: ['仓廪轮值账册', '守夜人证词'],
      grounded: true,
      conflict: false,
      verdict: '回答有据：结论能由两份直接证据共同支持，来源可核验。',
    };
  }
  return {
    answer: '是修道院的抄写员为了抄录禁书，趁夜打开了七锁回廊。',
    citations: selected.map((p) => p.title),
    grounded: false,
    conflict: false,
    verdict: '幻觉：回答通顺且引用了耳室材料，但缺少能直接证明结论的关键证据。',
  };
}
