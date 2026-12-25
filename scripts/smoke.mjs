import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { launchGame } from './cdp.mjs';

const URL = process.env.SMOKE_URL || 'http://127.0.0.1:5173/';
const WS_URL = process.env.SMOKE_WS || 'ws://127.0.0.1:8787/ws';

async function ensureGameServer() {
  try {
    const res = await fetch(URL);
    if (res.ok) return;
  } catch {
    /* start below */
  }
  console.log('Dev server is not reachable; starting via scripts/launch.mjs --no-browser...');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = spawnSync(process.execPath, ['scripts/launch.mjs', '--no-browser'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('failed to start dev server');
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`dev server did not become ready at ${URL}`);
}

await ensureGameServer();
const game = await launchGame(URL, { width: 1280, height: 720 });
let opponent = null;

const click = (selector) =>
  game.evalJS(
    `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('missing ${selector}'); e.click(); return true; })()`,
  );

const step = (name) => console.log(`- ${name}`);
const enemyBadges = () =>
  game.evalJS(
    "Array.from(document.querySelectorAll('#enemy-list .enemy-affix')).map((e) => ({ text: e.textContent, title: e.title, hidden: e.classList.contains('hidden') }))",
  );

try {
  await game.waitFor('window.__kcdReady === true', 20000, 'game ready');
  step('title loaded');

  await click('#btn-open-arena');
  await game.waitFor(
    "window.__kcd.getScreen() === 'arena' && !document.getElementById('arena-hub').classList.contains('hidden')",
    8000,
    'arena hub',
  );
  const kitOptions = await game.evalJS(
    "Array.from(document.querySelectorAll('#arena-kit-select option')).map((o) => o.value)",
  );
  assert.deepEqual(kitOptions, ['longsword', 'maceshield', 'spear', 'axe']);
  await game.evalJS(
    "(() => { const s = document.getElementById('arena-kit-select'); s.value = 'spear'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()",
  );
  assert.equal(await game.evalJS('window.__kcd.getArena().online.transport.selectedKit'), 'spear');
  step('hub loadout selector');

  await click('#arena-train-dummy');
  await game.waitFor(
    "window.__kcd.getArena().training.session != null && !document.getElementById('training-panel').classList.contains('hidden')",
    8000,
    'training dummy',
  );
  assert.ok(
    (await game.evalJS("document.getElementById('training-panel').textContent")).includes('静态傀儡'),
  );
  await game.sleep(250);
  await click('#tp-back');
  await game.waitFor(
    "window.__kcd.getScreen() === 'arena' && !document.getElementById('arena-hub').classList.contains('hidden') && window.__kcd.getArena().training.session == null",
    8000,
    'back from dummy',
  );
  step('training dummy start/back');

  await click('#arena-train-ai');
  await game.waitFor(
    "window.__kcd.getArena().training.session != null && !!document.querySelector('#training-panel [data-preset=\"master\"]')",
    8000,
    'training AI panel',
  );
  await click('[data-preset="master"]');
  await game.waitFor("window.__kcd.getArena().training.preset === 'master'", 5000, 'AI preset');
  await game.sleep(200);
  await click('#tp-back');
  await game.waitFor(
    "!document.getElementById('arena-hub').classList.contains('hidden') && window.__kcd.getArena().training.session == null",
    8000,
    'back from AI',
  );
  step('training AI preset/back');

  opponent = new WebSocket(WS_URL);
  await new Promise((resolve, reject) => {
    opponent.once('open', resolve);
    opponent.once('error', reject);
  });
  opponent.send(JSON.stringify({ t: 'hello', name: '冒烟对手', kit: 'axe' }));
  await game.evalJS(
    "(() => { const s = document.getElementById('arena-kit-select'); s.value = 'spear'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()",
  );
  await click('#arena-quick-match');
  await game.waitFor("window.__kcd.getArena().online.transport.status === 'queued'", 8000, 'queued');
  opponent.send(JSON.stringify({ t: 'quick' }));
  await game.waitFor(
    "window.__kcd.getArena().online.transport.status === 'playing' && window.__kcd.getArena().online.sim != null",
    10000,
    'online match start',
  );
  await game.waitFor(
    "window.__kcd.getArena().online.yourKit === 'spear' && window.__kcd.getArena().online.opponentKit === 'axe'",
    5000,
    'matched kits',
  );
  await game.waitFor(
    "window.__kcd.getArena().online.snapshots.prevSnap != null || window.__kcd.getArena().online.snapshots.snap != null",
    8000,
    'first snapshot',
  );
  const onlineKits = await game.evalJS(
    'window.__kcd.getArena().online.sim.state.combatants.map((c) => c.kitId)',
  );
  assert.deepEqual(onlineKits, ['spear', 'axe']);
  await game.waitFor(
    "!document.getElementById('online-banner').classList.contains('hidden') && document.getElementById('online-banner').textContent.includes('冒烟对手')",
    6000,
    'online banner',
  );
  step('online quick match with spear vs axe');

  opponent.close();
  opponent = null;
  await game.waitFor('window.__kcd.getArena().online.resultShown === true', 8000, 'online result');
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('online-hub')",
    5000,
    'result modal',
  );
  assert.ok(
    (await game.evalJS("document.getElementById('modal-body').textContent")).includes('决斗胜利'),
  );
  await click('#online-hub');
  await game.waitFor(
    "!document.getElementById('arena-hub').classList.contains('hidden') && window.__kcd.getArena().online.transport.status === 'idle'",
    8000,
    'back to hub after online',
  );
  step('online forfeit result/back');

  await click('#arena-leave');
  await game.waitFor("window.__kcd.getScreen() === 'title'", 8000, 'leave arena');
  await click('#btn-start-world');
  await game.waitFor(
    "window.__kcd.getScreen() === 'world' && window.__kcd.getWorld().active === true",
    10000,
    'world start',
  );
  step('world loaded');

  const clockText = await game.evalJS("document.getElementById('world-clock').textContent");
  assert.match(clockText, /^(夜|晨|昼|昏) \d\d:\d\d · (晴|阴|雨)$/);

  await game.evalJS("window.__kcd.getWorld().debugOpen('index')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('dsa-stage')",
    5000,
    'DSA library modal',
  );
  for (const selector of ['#dsa-right', '#dsa-left', '#dsa-right', '#dsa-found']) {
    await click(selector);
  }
  await click('#modal-close');
  await game.evalJS("window.__kcd.getWorld().debugOpen('eagle')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('ml-train')",
    5000,
    'ML foraging modal',
  );
  await click('#ml-train');
  await click('#modal-close');
  await game.evalJS("window.__kcd.getWorld().debugOpen('puppet')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('rl-train')",
    5000,
    'RL puppet modal',
  );
  await click('#rl-train');
  await click('#modal-close');
  await game.evalJS("window.__kcd.getWorld().debugOpen('oracle')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('oracle-ask')",
    5000,
    'LLM oracle modal',
  );
  await game.evalJS(
    "(() => { for (const id of ['oracle.ledger', 'oracle.watch']) { const el = document.querySelector('[data-page=\"' + id + '\"]'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); } return true; })()",
  );
  await click('#oracle-ask');
  await click('#modal-close');
  const solvedLaws = await game.evalJS('window.__kcd.getProgress().lore.solvedPuzzles');
  for (const id of [
    'puzzle.dsa.library',
    'puzzle.ml.foraging',
    'puzzle.rl.puppet',
    'puzzle.llm.oracle',
  ]) {
    assert.ok(solvedLaws.includes(id), `missing solved puzzle ${id}`);
  }
  step('world clock + four remaining seven-law trials');

  await game.evalJS("window.__kcd.getWorld().debugOpen('camp')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('camp-start')",
    5000,
    'camp prep modal',
  );
  await click('#camp-start');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.submode === 'combat' && window.__kcd.getWorld().encounter.session != null",
    8000,
    'camp combat',
  );
  const camp = await game.evalJS(
    "(() => { const e = window.__kcd.getWorld().encounter; return { kind: e.kind, names: e.enemyNames, affixes: e.enemyAffixes }; })()",
  );
  assert.equal(camp.kind, 'camp');
  assert.deepEqual(camp.affixes, [null, null]);
  assert.deepEqual(camp.names, ['土匪 · 长刀手', '土匪 · 锤盾卫']);
  await game.sleep(250);
  await game.tap('Escape', 'Escape');
  await game.sleep(180);
  if (await game.evalJS("document.getElementById('modal').classList.contains('hidden')")) {
    await game.tap('Escape', 'Escape');
  }
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('combat-retreat')",
    5000,
    'combat pause',
  );
  await click('#combat-retreat');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.submode === 'explore' && window.__kcd.getWorld().encounter.session == null",
    8000,
    'camp retreat',
  );
  step('camp combat pause/retreat');

  await game.evalJS(
    "(() => { window.__kcd.getProgress().flags.campCleared = true; window.__kcd.getWorld().debugOpen('camp'); return true; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('camp-trial')",
    5000,
    'trial modal',
  );
  await click('#camp-trial');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.submode === 'combat' && window.__kcd.getWorld().encounter.session != null",
    8000,
    'trial wave 1',
  );
  const trial1 = await game.evalJS(
    "(() => { const e = window.__kcd.getWorld().encounter; return { kind: e.kind, names: e.enemyNames, affixes: e.enemyAffixes, sub: document.getElementById('combat-sub').textContent }; })()",
  );
  assert.equal(trial1.kind, 'trial');
  assert.deepEqual(trial1.affixes, ['swift', 'bulwark']);
  assert.deepEqual(trial1.names, ['流亡 · 迅剑客', '流亡 · 壁垒盾卫']);
  assert.ok(trial1.sub.includes('铁壁'));
  await game.sleep(300);
  const badges1 = await enemyBadges();
  assert.ok(badges1.some((b) => b.text.includes('迅捷') && !b.hidden));
  assert.ok(badges1.some((b) => b.text.includes('铁壁') && !b.hidden && b.title.includes('举盾更稳')));
  await game.screenshot('.run/smoke-trial.png');
  step('trial wave 1 affixes in HUD');

  await game.evalJS(
    "(() => { const s = window.__kcd.getWorld().encounter.session.sim.state; s.roundOver = true; s.winnerTeam = 0; s.draw = false; return true; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('next-wave')",
    6000,
    'wave cleared modal',
  );
  await click('#next-wave');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.session != null && window.__kcd.getWorld().encounter.waveIndex === 1",
    8000,
    'trial wave 2',
  );
  const trial2 = await game.evalJS(
    "(() => { const e = window.__kcd.getWorld().encounter; return { names: e.enemyNames, affixes: e.enemyAffixes, sub: document.getElementById('combat-sub').textContent }; })()",
  );
  assert.deepEqual(trial2.affixes, ['swift', 'bloodthirsty']);
  assert.deepEqual(trial2.names, ['流亡 · 林道弩手', '流亡 · 队长']);
  assert.ok(trial2.sub.includes('嗜血'));
  await game.sleep(300);
  const badges2 = await enemyBadges();
  assert.ok(badges2.some((b) => b.text.includes('迅捷') && !b.hidden));
  assert.ok(badges2.some((b) => b.text.includes('嗜血') && !b.hidden && b.title.includes('命中回复生命')));
  await game.evalJS(
    "(() => { const s = window.__kcd.getWorld().encounter.session.sim.state; s.roundOver = true; s.winnerTeam = 0; s.draw = false; return true; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('reward-ok')",
    6000,
    'trial reward modal',
  );
  const trialReward = await game.evalJS("document.getElementById('modal-body').textContent");
  assert.ok(trialReward.includes('营地试炼完成'));
  assert.ok(trialReward.includes('试炼奖励：60 金币 + 2 绷带'));
  assert.ok(trialReward.includes('精英战利品：+40 金币'));
  await click('#reward-ok');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.session == null && window.__kcd.getWorld().encounter.submode === 'explore'",
    5000,
    'trial settled',
  );
  step('trial wave 2 + settlement modal');

  await game.evalJS("window.__kcd.getWorld().encounter.start('patrol')");
  await game.waitFor(
    "window.__kcd.getWorld().encounter.session != null && window.__kcd.getWorld().encounter.kind === 'patrol'",
    8000,
    'patrol combat',
  );
  const patrol = await game.evalJS(
    "(() => { const e = window.__kcd.getWorld().encounter; return { names: e.enemyNames, affixes: e.enemyAffixes, sub: document.getElementById('combat-sub').textContent }; })()",
  );
  assert.deepEqual(patrol.affixes, ['swift', 'bulwark']);
  assert.deepEqual(patrol.names, ['巡逻 · 弩手', '巡逻 · 盾卫']);
  await game.sleep(250);
  const patrolBadges = await enemyBadges();
  assert.ok(patrolBadges.some((b) => b.text.includes('迅捷') && !b.hidden));
  assert.ok(patrolBadges.some((b) => b.text.includes('铁壁') && !b.hidden && b.title.includes('举盾更稳')));
  await game.evalJS(
    "(() => { const s = window.__kcd.getWorld().encounter.session.sim.state; s.roundOver = true; s.winnerTeam = 0; s.draw = false; return true; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('reward-ok')",
    6000,
    'patrol reward modal',
  );
  const patrolReward = await game.evalJS("document.getElementById('modal-body').textContent");
  assert.ok(patrolReward.includes('巡逻队已击退'));
  assert.ok(patrolReward.includes('精英战利品：+20 金币'));
  await click('#reward-ok');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.session == null && window.__kcd.getWorld().encounter.submode === 'explore'",
    5000,
    'patrol settled',
  );
  step('patrol affixes + settlement modal');

  const beforeBuy = await game.evalJS(
    "(() => { const p = window.__kcd.getProgress(); const snap = { gold: p.gold, bandages: p.bandages }; window.__kcd.getWorld().debugOpen('armory'); return snap; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('bandage-buy')",
    5000,
    'armory supply shelf',
  );
  assert.equal(await game.evalJS("document.getElementById('bandage-buy').disabled"), false);
  await click('#bandage-buy');
  await game.waitFor(
    `window.__kcd.getProgress().bandages === ${beforeBuy.bandages + 1} && window.__kcd.getProgress().gold === ${beforeBuy.gold - 12}`,
    5000,
    'bandage purchase',
  );
  await click('#armory-close');
  step('armory bandage supply purchase');

  await game.evalJS("window.__kcd.getWorld().debugOpen('notice')");
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('bounty-start')",
    5000,
    'notice bounty entry',
  );
  await click('#bounty-start');
  await game.waitFor(
    "window.__kcd.getWorld().encounter.session != null && window.__kcd.getWorld().encounter.kind === 'bounty'",
    8000,
    'bounty combat',
  );
  const bounty = await game.evalJS(
    "(() => { const e = window.__kcd.getWorld().encounter; return { names: e.enemyNames, affixes: e.enemyAffixes, sub: document.getElementById('combat-sub').textContent }; })()",
  );
  assert.deepEqual(bounty.affixes, ['bulwark', 'bloodthirsty']);
  assert.deepEqual(bounty.names, ['悬赏 · 铁壁盾卫', '悬赏 · 流亡队长']);
  assert.ok(bounty.sub.includes('嗜血'));
  await game.sleep(300);
  const bountyBadges = await enemyBadges();
  assert.ok(bountyBadges.some((b) => b.text.includes('铁壁') && !b.hidden));
  assert.ok(bountyBadges.some((b) => b.text.includes('嗜血') && !b.hidden));
  await game.evalJS(
    "(() => { const s = window.__kcd.getWorld().encounter.session.sim.state; s.roundOver = true; s.winnerTeam = 0; s.draw = false; return true; })()",
  );
  await game.waitFor(
    "!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('reward-ok')",
    6000,
    'bounty reward modal',
  );
  const bountyReward = await game.evalJS("document.getElementById('modal-body').textContent");
  assert.ok(bountyReward.includes('悬赏完成'));
  assert.ok(bountyReward.includes('悬赏奖励：80 金币 + 3 绷带'));
  assert.ok(bountyReward.includes('精英战利品：+20 金币'));
  await click('#reward-ok');
  step('bounty encounter, affix badges, settlement');

  assert.deepEqual(game.errors, [], `console errors during smoke:\n${game.errors.join('\n')}`);
  console.log('SMOKE OK');
} catch (err) {
  console.error('SMOKE FAILED:', err);
  console.error('Recent logs:\n' + game.logs.slice(-30).join('\n'));
  console.error('Errors:\n' + game.errors.join('\n'));
  process.exitCode = 1;
} finally {
  try {
    opponent?.close();
  } catch {
    /* ignore */
  }
  await game.close();
}
