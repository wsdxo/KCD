import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DSA_LIBRARY_PUZZLE,
  DSA_MAX_STEPS,
  HERB_FEATURES,
  HERB_SAMPLES,
  LLM_ORACLE_PUZZLE,
  ML_FORAGING_PUZZLE,
  ORACLE_PAGES,
  RL_PUPPET_PUZZLE,
  createDsaSearchState,
  dsaChoose,
  queryOracle,
  trainHerbClassifier,
  trainRlPuppet,
} from '../src/puzzles/sevenLaws.ts';

test('DSA library: binary search finds the banned book in 4 questions and wrong turns burn budget', () => {
  let state = createDsaSearchState();
  for (const choice of ['right', 'left', 'right', 'found'] as const) {
    state = dsaChoose(state, choice);
  }
  assert.equal(state.won, true);
  assert.equal(state.steps, DSA_MAX_STEPS);
  assert.equal(state.done, true);

  let failed = createDsaSearchState();
  for (let i = 0; i < DSA_MAX_STEPS; i++) failed = dsaChoose(failed, 'left');
  assert.equal(failed.done, true);
  assert.equal(failed.won, false);
});

test('ML foraging: meaningful features generalize, noisy features overfit the training set', () => {
  const good = trainHerbClassifier(HERB_SAMPLES, ['veins', 'smell']);
  assert.equal(good.trainAccuracy, 1);
  assert.equal(good.valAccuracy, 1);

  const all = trainHerbClassifier(
    HERB_SAMPLES,
    HERB_FEATURES.map((f) => f.key),
  );
  assert.equal(all.trainAccuracy, 1);
  assert.ok(all.valAccuracy < 1, 'all-feature model should degrade on validation');

  const noise = trainHerbClassifier(HERB_SAMPLES, ['night']);
  assert.equal(noise.trainAccuracy, 1);
  assert.equal(noise.valAccuracy, 0);
});

test('RL puppet: reward shaping learns the safe route; untrained policy fails', () => {
  const learned = trainRlPuppet();
  assert.equal(learned.goalReached, true);
  assert.equal(learned.hitTrap, false);
  assert.equal(learned.stepsFromStart, 6);
  assert.equal(learned.policy.length, 16);

  const untrained = trainRlPuppet({ episodes: 0 });
  assert.equal(untrained.goalReached, false);
  assert.equal(untrained.stepsFromStart, -1);
});

test('LLM oracle: grounded evidence, missing-evidence hallucination, and conflicting rumor', () => {
  const grounded = queryOracle(['oracle.ledger', 'oracle.watch']);
  assert.equal(grounded.grounded, true);
  assert.equal(grounded.conflict, false);
  assert.ok(grounded.answer.includes('流亡队长'));
  assert.deepEqual(grounded.citations, ['仓廪轮值账册', '守夜人证词']);

  const missing = queryOracle(['oracle.ledger']);
  assert.equal(missing.grounded, false);
  assert.equal(missing.conflict, false);
  assert.ok(missing.verdict.includes('幻觉'));

  const rumor = queryOracle(['oracle.ledger', 'oracle.watch', 'oracle.rumor']);
  assert.equal(rumor.grounded, false);
  assert.equal(rumor.conflict, true);
  assert.ok(rumor.answer.includes('祭司'));
  const capped = queryOracle(ORACLE_PAGES.map((p) => p.id));
  assert.equal(capped.conflict, true);
  assert.ok(capped.citations.length <= 3);
});

test('seven laws puzzle metadata keeps ids unique and provides three hints each', () => {
  const metas = [DSA_LIBRARY_PUZZLE, ML_FORAGING_PUZZLE, RL_PUPPET_PUZZLE, LLM_ORACLE_PUZZLE];
  assert.equal(new Set(metas.map((m) => m.id)).size, 4);
  for (const meta of metas) assert.equal(meta.hints.length, 3);
});
