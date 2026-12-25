import type { RuntimeContent } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { UI } from './ui.ts';
import { esc } from './html.ts';
import {
  TIER_LABEL,
  UNLOCK_LABEL,
  WEAPON_FAMILY_LABEL,
  gearMeta,
} from '../data/gear.ts';
import { MAX_EQUIPPED_PERKS, PERKS, findPerk } from '../data/perks.ts';
import {
  armorDurabilityOf,
  armorMaxDurability,
  armorRepairCost,
  isGearUnlocked,
  isPerkUnlocked,
  masteryLevel,
  repairAllArmor,
  weaponFamily,
} from '../sim/progression.ts';
import { BANDAGE_MAX, BANDAGE_PRICE, buyBandage } from '../sim/economy.ts';

export function openArmory(
  ui: UI,
  progress: GameProgress,
  save: () => void,
  content: RuntimeContent,
  onChange?: () => void,
): void {
  const sortIds = (ids: string[], slot: 'weapon' | 'armor'): string[] =>
    ids
      .map((id, index) => ({ id, index, tier: gearMeta(id, slot).tier }))
      .sort((a, b) => a.tier - b.tier || a.index - b.index)
      .map((x) => x.id);
  const kitIds = sortIds(Object.keys(content.kits), 'weapon');
  const armorIds = sortIds(Object.keys(content.armors), 'armor');

  const curKitMeta = gearMeta(progress.player.kitId, 'weapon');
  const curArmorMeta = gearMeta(progress.player.armorId, 'armor');
  const curKitName = content.kits[progress.player.kitId]?.name ?? progress.player.kitId;
  const curArmorName = content.armors[progress.player.armorId]?.name ?? progress.player.armorId;
  const curArmorMax = armorMaxDurability(progress.player.armorId);
  const curArmorDur = armorDurabilityOf(progress, progress.player.armorId);
  const curDurText = curArmorMax > 0 ? ` · 耐久 ${curArmorDur}/${curArmorMax}` : ' · 无耐久损耗';
  const families = [...new Set(kitIds.map((id) => weaponFamily(id)))];
  const masteryText = families
    .map((family) => {
      const level = masteryLevel(progress.mastery[family] ?? 0);
      return `${WEAPON_FAMILY_LABEL[family]} Lv${level}`;
    })
    .join(' · ');

  const repairCost = armorRepairCost(progress, armorIds);
  const bandageFull = progress.bandages >= BANDAGE_MAX;
  const canBuyBandage = !bandageFull && progress.gold >= BANDAGE_PRICE;
  const equippedPerks = progress.perks.filter((id) => !!findPerk(id)).slice(0, MAX_EQUIPPED_PERKS);

  const kitButtons = kitIds
    .map((id) => {
      const k = content.kits[id]!;
      const meta = gearMeta(id, 'weapon');
      const unlocked = isGearUnlocked(meta.unlock, progress.flags);
      const equipped = progress.player.kitId === id;
      const mech = meta.mechanics.map((m) => `<span>· ${esc(m)}</span>`).join('');
      return `<button class="btn armory-btn ${equipped ? 'on' : ''} ${unlocked ? '' : 'locked'}" data-kit="${esc(id)}" ${unlocked ? '' : 'disabled'}>
        <div class="armory-head"><b>${esc(k.name)}</b><em class="gear-tier">${esc(TIER_LABEL[meta.tier])}</em></div>
        <div class="gear-role">${esc(meta.role)}</div>
        <span class="muted">${esc(meta.summary)}</span>
        ${mech ? `<div class="gear-mech">${mech}</div>` : ''}
        ${unlocked ? '' : `<div class="gear-lock">未解锁 · ${esc(UNLOCK_LABEL[meta.unlock])}</div>`}
      </button>`;
    })
    .join('');

  const armorButtons = armorIds
    .map((id) => {
      const a = content.armors[id]!;
      const meta = gearMeta(id, 'armor');
      const unlocked = isGearUnlocked(meta.unlock, progress.flags);
      const equipped = progress.player.armorId === id;
      const t = a.regions.torso;
      const maxDur = armorMaxDurability(id);
      const dur = armorDurabilityOf(progress, id);
      const durLine =
        maxDur > 0
          ? `<span class="armory-stat">耐久 ${dur} / ${maxDur}${dur <= 0 ? ' · 已损坏，防护失效' : dur / maxDur < 0.4 ? ' · 防护下降' : ''}</span>`
          : '';
      const mech = meta.mechanics.map((m) => `<span>· ${esc(m)}</span>`).join('');
      return `<button class="btn armory-btn ${equipped ? 'on' : ''} ${unlocked ? '' : 'locked'}" data-armor="${esc(id)}" ${unlocked ? '' : 'disabled'}>
        <div class="armory-head"><b>${esc(a.name)}</b><em class="gear-tier">${esc(TIER_LABEL[meta.tier])}</em></div>
        <div class="gear-role">${esc(meta.role)}</div>
        <span class="muted">${esc(meta.summary)}</span>
        <span class="armory-stat">躯干：斩 ${t.slash.toFixed(2)} / 刺 ${t.pierce.toFixed(2)} / 钝 ${t.blunt.toFixed(2)}</span>
        ${durLine}
        ${mech ? `<div class="gear-mech">${mech}</div>` : ''}
        ${unlocked ? '' : `<div class="gear-lock">未解锁 · ${esc(UNLOCK_LABEL[meta.unlock])}</div>`}
      </button>`;
    })
    .join('');

  const perkButtons = PERKS.map((perk) => {
    const unlocked = isPerkUnlocked(perk, progress);
    const equipped = equippedPerks.includes(perk.id);
    return `<button class="btn perk-btn ${equipped ? 'on' : ''}" data-perk="${esc(perk.id)}" ${unlocked ? '' : 'disabled'}>
      <div class="perk-head"><b>${esc(perk.name)}</b><em>${equipped ? '已启用' : unlocked ? '可启用' : '未解锁'}</em></div>
      <span class="muted">${esc(perk.summary)}</span>
      ${unlocked ? '' : `<div class="gear-lock">解锁：${esc(perk.unlockText)}</div>`}
    </button>`;
  }).join('');

  const body = ui.openModal(`
    <div class="kicker">ARMORY</div>
    <h2>军械架</h2>
    <p class="muted">当前装备：<b>${esc(curKitName)}</b>（${esc(TIER_LABEL[curKitMeta.tier])}） · <b>${esc(curArmorName)}</b>（${esc(TIER_LABEL[curArmorMeta.tier])}${esc(curDurText)}）</p>
    <p class="muted">金币 ${progress.gold} · 绷带 ${progress.bandages} · 武器熟练度 Lv2 起每级提供该系 PVE 伤害 +2.5%（Lv5 共 +10%）</p>
    <p class="muted">装备随主线推进解锁：T1 初装 → 清剿营地解锁 T2 → 修会盖印解锁 T3 → 进入鉴律场解锁 T4 七印毕业。武器决定流派与操作难度，护甲决定容错与机动。鉴律场在线决斗仍使用标准化装备。</p>
    <div class="armory-grid">
      <div class="armory-box"><h3>武器</h3><div class="muted" style="margin-bottom:8px">熟练度：${esc(masteryText)}</div>${kitButtons}</div>
      <div class="armory-box"><h3>护甲</h3>${armorButtons}</div>
    </div>
    <div class="armory-box" style="margin-top:12px">
      <h3>Perk 修习（已装备 ${equippedPerks.length} / ${MAX_EQUIPPED_PERKS}）</h3>
      <div class="perk-grid">${perkButtons}</div>
    </div>
    <div class="armory-box" style="margin-top:12px">
      <h3>装备维护</h3>
      <p class="muted">胜利后按承受伤害损耗当前护甲耐久；耐久低于 40% 开始降低防护，归零后防护失效并停用特殊词条。修理费用：每 10 点耐久 1 金币。军械架也出售绷带（${BANDAGE_PRICE} 金币 / 条，上限 ${BANDAGE_MAX} 条）。</p>
      <div class="action-row">
        <button class="btn" id="armor-repair" ${repairCost <= 0 ? 'disabled' : ''}>修理全部护甲（${repairCost} 金币）</button>
        <button class="btn" id="bandage-buy" ${canBuyBandage ? '' : 'disabled'}>${bandageFull ? `绷带已满（${BANDAGE_MAX}）` : `购买绷带（${BANDAGE_PRICE} 金币）`}</button>
      </div>
    </div>
    <div class="action-row"><button class="btn primary" id="armory-close">装备完毕</button></div>
  `);

  body.querySelectorAll<HTMLElement>('[data-kit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.kit;
      if (!id || !content.kits[id]) return;
      const meta = gearMeta(id, 'weapon');
      if (!isGearUnlocked(meta.unlock, progress.flags)) {
        ui.toast(`未解锁：${UNLOCK_LABEL[meta.unlock]}`);
        return;
      }
      progress.player.kitId = id;
      save();
      onChange?.();
      ui.toast(`已装备：${content.kits[id]!.name}`);
      openArmory(ui, progress, save, content, onChange);
    });
  });
  body.querySelectorAll<HTMLElement>('[data-armor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.armor;
      if (!id || !content.armors[id]) return;
      const meta = gearMeta(id, 'armor');
      if (!isGearUnlocked(meta.unlock, progress.flags)) {
        ui.toast(`未解锁：${UNLOCK_LABEL[meta.unlock]}`);
        return;
      }
      progress.player.armorId = id;
      save();
      onChange?.();
      ui.toast(`已更换护甲：${content.armors[id]!.name}`);
      openArmory(ui, progress, save, content, onChange);
    });
  });
  body.querySelectorAll<HTMLElement>('[data-perk]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.perk;
      const perk = id ? findPerk(id) : undefined;
      if (!id || !perk) return;
      if (!isPerkUnlocked(perk, progress)) {
        ui.toast(`未解锁：${perk.unlockText}`);
        return;
      }
      const idx = progress.perks.indexOf(id);
      if (idx >= 0) {
        progress.perks.splice(idx, 1);
        ui.toast(`已卸下：${perk.name}`);
      } else if (progress.perks.length >= MAX_EQUIPPED_PERKS) {
        ui.toast(`最多装备 ${MAX_EQUIPPED_PERKS} 个 Perk，请先卸下一个`);
        return;
      } else {
        progress.perks.push(id);
        ui.toast(`已启用：${perk.name}`);
      }
      save();
      onChange?.();
      openArmory(ui, progress, save, content, onChange);
    });
  });
  body.querySelector('#armor-repair')?.addEventListener('click', () => {
    const result = repairAllArmor(progress, armorIds);
    if (!result.ok) {
      ui.toast(`金币不足：修理需要 ${result.cost} 金币`);
      return;
    }
    save();
    onChange?.();
    ui.toast(`已修理全部护甲，花费 ${result.cost} 金币`);
    openArmory(ui, progress, save, content, onChange);
  });
  body.querySelector('#bandage-buy')?.addEventListener('click', () => {
    const result = buyBandage(progress);
    if (!result.ok) {
      ui.toast(
        result.reason === 'full'
          ? `绷带已达上限 ${BANDAGE_MAX} 条`
          : `金币不足：购买绷带需要 ${BANDAGE_PRICE} 金币`,
      );
      return;
    }
    save();
    onChange?.();
    ui.toast(`已购买绷带（剩余 ${progress.bandages} / ${BANDAGE_MAX}）`);
    openArmory(ui, progress, save, content, onChange);
  });
  body.querySelector('#armory-close')?.addEventListener('click', () => ui.closeModal());
}
