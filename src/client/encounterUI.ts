import type { UI } from './ui.ts';

export type EncounterResultKind = 'camp' | 'trial' | 'patrol' | 'bounty';

export interface CampTrialView {
  kitName: string;
  kitTier: number;
  armorName: string;
  armorTier: number;
  power: number;
  trialsWon: number;
}

export interface WaveClearedView {
  totalDealt: number;
  totalKills: number;
  bandages: number;
}

export interface VictoryRewardView {
  kind: EncounterResultKind;
  gold: number;
  bandages: number;
  trialsWon: number;
  power: number;
  eliteGold?: number;
  eliteAffixes?: number;
  masteryLine: string;
  durLine: string;
}

export function openCampPrepModal(
  ui: UI,
  actions: { onStart: () => void; onTraining: () => void },
): void {
  ui.setThreatWarning(null);
  const body = ui.openModal(`
    <div class="kicker">BANDIT CAMP</div>
    <h2>林地土匪营地</h2>
    <p>两名土匪守卫盘踞在营火旁，但只有一人会主动进攻。来袭时屏幕下方会显示大箭头、倒计时条、快刀 / 慢刀标记与敌人头顶标记。</p>
    <div class="notice-grid">
      <div class="notice-item">
        <b>战斗节奏</b>
        <span>你 160 HP / 140 体力；敌人 70 / 80 HP。快刀（轻击）约 0.55–0.60 秒，慢刀（重击）约 0.77–0.87 秒；同一时间只有一人主动进攻，且两人不会在对方出招中途换手。</span>
      </div>
      <div class="notice-item">
        <b>读招与反击</b>
        <span>看到来袭箭头后按 1 / 2 / 3 切到同方向架势即可自动格挡；倒计时 ≤ 8 tick 时可右键 / K 弹反，破防来袭按空格闪避或抢先攻击。敌人会少量格挡、破防与连招。</span>
      </div>
    </div>
    <p class="muted">PVE 采用固定单档强度：怪物数值保持在可读区间内；后续装备成长后可继续提高敌人数值，但不会压缩读招时间。清剿营地后会开放营地试炼，按你当前装备档位调整敌人数值。</p>
    <p class="muted">战斗中按 Esc 释放鼠标，再按一次 Esc 可暂停并选择「撤退到营地外」，不会丢失已有进度。</p>
    <div class="action-row">
      <button class="btn primary" id="camp-start">进入战斗</button>
      <button class="btn" id="camp-training">先去鉴律场训练场</button>
      <button class="btn ghost" id="camp-cancel">离开，准备一下</button>
    </div>
  `);
  body.querySelector('#camp-start')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onStart();
  });
  body.querySelector('#camp-training')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onTraining();
  });
  body.querySelector('#camp-cancel')?.addEventListener('click', () => ui.closeModal());
}

export function openCampTrialModal(
  ui: UI,
  view: CampTrialView,
  actions: { onTrial: () => void },
): void {
  const body = ui.openModal(`
    <div class="kicker">BANDIT CAMP · TRIAL</div>
    <h2>林地土匪营地</h2>
    <p>营火只剩下余烬。营地现在开放为两波试炼：第一波是迅剑客与壁垒盾卫，第二波是林道弩手与流亡队长（半血进入二阶段）。所有敌人按你当前装备平均档位提高生命、体力和伤害，但出招前摇、弹反与闪避窗口保持不变。</p>
    <p class="muted">当前装备：${view.kitName}（T${view.kitTier}） · ${view.armorName}（T${view.armorTier}） · 平均档位 T${view.power.toFixed(1)} · 已通过试炼 ${view.trialsWon} 次</p>
    <div class="action-row">
      <button class="btn primary" id="camp-trial">进入试炼（+60 金币）</button>
      <button class="btn" id="camp-ok">离开营地</button>
    </div>
  `);
  body.querySelector('#camp-ok')?.addEventListener('click', () => ui.closeModal());
  body.querySelector('#camp-trial')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onTrial();
  });
}

export function openCombatPauseModal(
  ui: UI,
  patrol: boolean,
  actions: { onRetreat: () => void; onQuit: () => void },
): void {
  ui.setThreatWarning(null);
  const retreatLabel = patrol ? '脱离巡逻队' : '撤退到营地外';
  const body = ui.openModal(`
    <div class="kicker">PAUSED · COMBAT</div>
    <h2>战斗暂停</h2>
    <p>战斗已暂停，不会继续掉血。你可以继续战斗，或${retreatLabel}（不会丢失进度）。</p>
    <p class="muted">关闭本面板或按 Esc 也会继续战斗。撤退后可以重新整备并再次挑战。</p>
    <div class="action-row">
      <button class="btn primary" id="combat-resume">继续战斗</button>
      <button class="btn" id="combat-retreat">${retreatLabel}</button>
      <button class="btn" id="combat-quit">保存并退出游戏</button>
    </div>
  `);
  body.querySelector('#combat-resume')?.addEventListener('click', () => ui.closeModal());
  body.querySelector('#combat-retreat')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onRetreat();
  });
  body.querySelector('#combat-quit')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onQuit();
  });
}

export function openWaveClearedModal(
  ui: UI,
  view: WaveClearedView,
  actions: { onNext: () => void },
): void {
  const body = ui.openModal(`
    <div class="kicker">WAVE CLEARED</div>
    <h2>第一波已击退</h2>
    <p>你保留了当前生命与体力，并获得短暂喘息。林道弩手与流亡队长正在逼近。</p>
    <div class="notice-grid">
      <div class="notice-item"><b>下一波：弩手 + 队长</b><span>队长生命降至一半后进入二阶段：狂暴连击并摆脱进攻令牌；弩手会保持距离射击。</span></div>
      <div class="notice-item"><b>累计输出：${view.totalDealt}</b><span>已击败敌人 ${view.totalKills} · 护甲耐久将在整场试炼结束后结算</span></div>
    </div>
    <p class="muted">进入第二波后按 H 可使用绷带恢复 35% 最大生命并止血（当前持有 ${view.bandages} 条）。</p>
    <div class="action-row"><button class="btn primary" id="next-wave">迎战第二波</button></div>
  `);
  body.querySelector('#next-wave')?.addEventListener('click', () => {
    ui.closeModal(true);
    actions.onNext();
  });
}

export function openVictoryRewardModal(
  ui: UI,
  view: VictoryRewardView,
  actions: { onClose: () => void },
): void {
  const eliteNotice =
    view.eliteGold && view.eliteGold > 0
      ? `<div class="notice-item done"><b>精英战利品：+${view.eliteGold} 金币</b><span>击败 ${view.eliteAffixes ?? 0} 个带词缀的精英敌人，额外金币已计入。</span></div>`
      : '';
  const html =
    view.kind === 'trial'
      ? `
    <div class="kicker">TRIAL COMPLETE</div>
    <h2>营地试炼完成</h2>
    <p>两波流亡守卫全部倒下，连狂暴的队长也倒在了营火旁。</p>
    <div class="notice-grid">
      <div class="notice-item done"><b>试炼奖励：60 金币 + 2 绷带</b><span>当前金币：${view.gold} · 绷带：${view.bandages} · 已通过试炼 ${view.trialsWon} 次</span></div>
      <div class="notice-item"><b>动态强度：装备平均 T${view.power.toFixed(1)}</b><span>敌人生命/体力/伤害随装备提高，所有出招前摇与读招窗口保持不变。</span></div>
      ${eliteNotice}
      <div class="notice-item"><b>${view.masteryLine}</b><span>${view.durLine || '当前护甲无耐久损耗'}</span></div>
    </div>
    <p class="muted">可以继续更换武器/护甲后再挑战；T4 七印装备需要先进入旧竞技场（鉴律场）解锁。</p>
    <div class="action-row"><button class="btn primary" id="reward-ok">离开试炼</button></div>
  `
      : view.kind === 'bounty'
        ? `
    <div class="kicker">BOUNTY COMPLETE</div>
    <h2>悬赏完成</h2>
    <p>流亡队长的旗帜倒下，铁壁盾卫的阵线也随之崩解。你从队长身上取下悬赏凭证。</p>
    <div class="notice-grid">
      <div class="notice-item done"><b>悬赏奖励：80 金币 + 3 绷带</b><span>当前金币：${view.gold} · 绷带：${view.bandages}</span></div>
      ${eliteNotice}
      <div class="notice-item"><b>${view.masteryLine}</b><span>${view.durLine || '当前护甲无耐久损耗'}</span></div>
    </div>
    <p class="muted">悬赏可在灰栎村告示板反复接取；每次胜利都会消耗护甲耐久并提升熟练度。</p>
    <div class="action-row"><button class="btn primary" id="reward-ok">领取悬赏</button></div>
  `
      : view.kind === 'patrol'
        ? `
    <div class="kicker">PATROL DEFEATED</div>
    <h2>巡逻队已击退</h2>
    <p>林道重新安静下来。巡逻队的弩手与盾卫倒下，你从他们身上搜出补给。</p>
    <div class="notice-grid">
      <div class="notice-item done"><b>战利品：25 金币 + 1 绷带</b><span>当前金币：${view.gold} · 绷带：${view.bandages}</span></div>
      ${eliteNotice}
      <div class="notice-item"><b>${view.masteryLine}</b><span>${view.durLine || '当前护甲无耐久损耗'}</span></div>
    </div>
    <p class="muted">林道巡逻队过一段时间会重新出现，可反复获取金币、绷带与熟练度。</p>
    <div class="action-row"><button class="btn primary" id="reward-ok">继续探索</button></div>
  `
        : `
    <div class="kicker">VICTORY · BANDIT CAMP CLEARED</div>
    <h2>营地已清剿</h2>
    <p>最后一名守卫倒下，营火在空地上噼啪作响。你从领头的锤盾卫怀中找到一枚刻着钟形纹章的铜牌——<b>鉴律令</b>。</p>
    <div class="notice-grid">
      <div class="notice-item done"><b>获得：鉴律令</b><span>司钟卫承认的比武凭证。与修会盖印一起，可开启旧竞技场（鉴律场）。</span></div>
      <div class="notice-item"><b>战利品：45 金币 + 2 绷带</b><span>当前金币：${view.gold} · 绷带：${view.bandages}</span></div>
      ${eliteNotice}
      <div class="notice-item done"><b>新装备解锁（T2 精良）</b><span>决斗刺剑 · 壁垒锤盾 · 裂甲战斧 · 锁甲 · 迅影轻装。返回灰栎村军械架即可查看并装备。</span></div>
      <div class="notice-item"><b>${view.masteryLine}</b><span>${view.durLine || '当前护甲无耐久损耗'}</span></div>
    </div>
    <p class="muted">下一步：前往东北方「废弃修道院 · 七锁回廊」取得修会盖印。清剿后营地会开放两波试炼，可按当前装备强度再次挑战；按 M 可打开地图快行。</p>
    <div class="action-row"><button class="btn primary" id="reward-ok">继续探索</button></div>
  `;
  const body = ui.openModal(html);
  body.querySelector('#reward-ok')?.addEventListener('click', () => {
    ui.closeModal();
    actions.onClose();
  });
}

export function openDefeatModal(
  ui: UI,
  kind: EncounterResultKind,
  actions: { onClose: () => void },
): void {
  const html =
    kind === 'trial'
      ? `
    <div class="kicker">TRIAL FAILED</div>
    <h2>试炼中止</h2>
    <p>视野被盐雾与血色吞没……试炼不消耗金币与已解锁装备。</p>
    <p class="muted">你在边陲的进度已保留，并回到村口锚点。可先去军械架调整武器或护甲，再回营地再次挑战试炼。</p>
    <div class="action-row"><button class="btn primary" id="respawn-ok">在篝火旁醒来</button></div>
  `
      : kind === 'bounty'
        ? `
    <div class="kicker">BOUNTY FAILED</div>
    <h2>悬赏失败</h2>
    <p>流亡队长的斧刃压过了你。悬赏凭证仍留在告示板上，失败不扣除金币或补给。</p>
    <p class="muted">你在边陲的进度已保留，并回到村口锚点。调整装备、补充绷带后，可回告示板再次接取悬赏。</p>
    <div class="action-row"><button class="btn primary" id="respawn-ok">在篝火旁醒来</button></div>
  `
      : kind === 'patrol'
        ? `
    <div class="kicker">DEFEATED</div>
    <h2>巡逻队击退了你</h2>
    <p>视野被盐雾与血色吞没。下一次睁眼时，灰栎村篝火的暖意正烘着你的手背。</p>
    <p class="muted">你在边陲的进度已保留；可先去军械架调整装备、修理护甲或选择 Perk，再回林道挑战巡逻队。</p>
    <div class="action-row"><button class="btn primary" id="respawn-ok">在篝火旁醒来</button></div>
  `
        : `
    <div class="kicker">DEFEATED</div>
    <h2>你倒下了</h2>
    <p>视野被盐雾与血色吞没。下一次睁眼时，灰栎村篝火的暖意正烘着你的手背。</p>
    <p class="muted">你在边陲的进度已保留，并回到村口锚点。土匪营地尚未清剿；可先去军械架调整武器或护甲，再回来挑战。</p>
    <div class="action-row"><button class="btn primary" id="respawn-ok">在篝火旁醒来</button></div>
  `;
  const body = ui.openModal(html);
  body.querySelector('#respawn-ok')?.addEventListener('click', () => {
    ui.closeModal();
    actions.onClose();
  });
}
