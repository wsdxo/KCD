import { WEAPON_FAMILY_LABEL } from '../data/gear.ts';
import { interactableWorldPos } from '../data/world.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type { EncounterCarry, EncounterKind } from '../sim/pveEncounters.ts';
import {
  applyArmorWear,
  armorDurabilityOf,
  armorMaxDurability,
  gearPower,
  grantMastery,
  weaponFamily,
} from '../sim/progression.ts';
import { openDefeatModal, openVictoryRewardModal, openWaveClearedModal } from './encounterUI.ts';
import { clone } from './runtime.ts';
import type { GameProgress } from './save.ts';
import type { WorldEncounterHost } from './worldEncounterHost.ts';

export interface EncounterResultState {
  kind: EncounterKind;
  waveIndex: number;
  waveCount: number;
  armorId: string;
  kitId: string;
  carry: EncounterCarry | null;
  preCombatProgress: GameProgress | null;
}

export function placeOutsideCamp(host: WorldEncounterHost): void {
  const camp = host.campPoi;
  if (!camp) return;
  const dx = host.layout.playerStart.x - camp.pos.x;
  const dz = host.layout.playerStart.z - camp.pos.z;
  const l = Math.hypot(dx, dz) || 1;
  const pos = host.resolveCollision(
    { x: camp.pos.x + (dx / l) * 6.5, z: camp.pos.z + (dz / l) * 6.5 },
    0.55,
  );
  const facing = Math.atan2(camp.pos.x - pos.x, camp.pos.z - pos.z);
  host.settlePlayer(pos, facing);
}

/**
 * Applies settlement rules, progress changes, world placement and result modals.
 * Returns true while another wave remains; false after the encounter is fully closed.
 */
export function resolveEncounterResult(
  host: WorldEncounterHost,
  state: EncounterResultState,
  sim: CombatSim | null,
  result: 'win' | 'lose',
  startNextWave: (waveIndex: number, carry: EncounterCarry) => void,
): boolean {
  const { ui, progress, audio } = host;
  const p1 = sim?.getCombatant('p1');
  const waveDealt = p1?.stats.damageDealt ?? 0;
  const waveTaken = p1?.stats.damageTaken ?? 0;
  const waveKills = sim
    ? sim.state.combatants.filter((c) => c.team === 1 && !c.alive).length
    : 0;
  const p1Hp = p1?.hp ?? 0;
  const p1MaxHp = p1?.maxHp ?? 1;
  const p1Stamina = p1?.stamina ?? 0;
  const p1MaxStamina = p1?.maxStamina ?? 1;
  const totalDealt = (state.carry?.damageDealt ?? 0) + waveDealt;
  const totalTaken = (state.carry?.damageTaken ?? 0) + waveTaken;
  const totalKills = (state.carry?.kills ?? 0) + waveKills;
  const power =
    state.kind === 'camp' ? 1 : gearPower(host.resolvedKit(), host.resolvedArmor());

  if (result === 'win' && state.waveIndex < state.waveCount - 1) {
    const carry: EncounterCarry = {
      hp: Math.min(p1MaxHp, Math.round(p1Hp + p1MaxHp * 0.12)),
      stamina: Math.min(p1MaxStamina, Math.round(p1Stamina + p1MaxStamina * 0.15)),
      maxHp: p1MaxHp,
      maxStamina: p1MaxStamina,
      damageDealt: totalDealt,
      damageTaken: totalTaken,
      kills: totalKills,
      armorId: state.armorId,
      kitId: state.kitId,
    };
    host.getPlayerModel().setVisible(true);
    openWaveClearedModal(
      ui,
      { totalDealt, totalKills, bandages: progress.bandages },
      {
        onNext: () => {
          startNextWave(state.waveIndex + 1, carry);
          host.raw.requestLock();
        },
      },
    );
    return true;
  }

  const wasTrial = state.kind === 'trial';
  const wasPatrol = state.kind === 'patrol';
  if (result === 'win') {
    if (wasTrial) {
      progress.gold += 60;
      progress.bandages += 2;
      progress.stats.kills += totalKills;
      progress.stats.trialsWon += 1;
    } else if (wasPatrol) {
      progress.gold += 25;
      progress.bandages += 1;
      progress.stats.kills += totalKills;
    } else {
      const f = progress.flags;
      f.campCleared = true;
      f.token = true;
      host.syncQuestProgress();
      progress.gold += 45;
      progress.bandages += 2;
      progress.stats.kills += totalKills;
    }
    const mastery = grantMastery(progress, state.kitId, totalDealt, totalKills);
    applyArmorWear(progress, state.armorId, totalTaken);
    const masteryLine = `熟练度：${WEAPON_FAMILY_LABEL[weaponFamily(state.kitId)]} +${mastery.xp} XP → Lv${mastery.level}${mastery.leveled ? '（升级！）' : ''}`;
    const armorMax = armorMaxDurability(state.armorId);
    const armorNow = armorDurabilityOf(progress, state.armorId);
    const durLine =
      armorMax > 0
        ? `护甲耐久：${armorNow} / ${armorMax}${armorNow <= 0 ? '（已损坏，请回军械架修理）' : ''}`
        : '';
    if (wasPatrol) host.resetPatrolState(20);
    else placeOutsideCamp(host);
    const pose = host.getPlayerPose();
    host.settlePlayer(pose.pos, pose.facing);
    host.getPlayerModel().setVisible(true);
    host.resetCampIdleModels();
    host.applyCampVisibility();
    host.persistPosition(true);
    host.updateQuestHud();
    host.updatePlayerHud();
    host.setCameraFov(52);
    audio.play('quest');
    openVictoryRewardModal(
      ui,
      {
        kind: state.kind,
        gold: progress.gold,
        bandages: progress.bandages,
        trialsWon: progress.stats.trialsWon,
        power,
        masteryLine,
        durLine,
      },
      { onClose: () => ui.toast('点击画面可重新锁定鼠标') },
    );
  } else {
    if (state.preCombatProgress) {
      Object.assign(progress, clone(state.preCombatProgress));
    }
    if (wasPatrol) host.resetPatrolState(10);
    const village = host.findPoi('village');
    const fire = host.layout.interactables.find((i) => i.kind === 'fire');
    let spawn = { x: host.layout.playerStart.x, z: host.layout.playerStart.z };
    if (fire) {
      const wp = interactableWorldPos(host.layout, fire);
      const cx = village ? village.pos.x : wp.x;
      const cz = village ? village.pos.z : wp.z;
      const dx = wp.x - cx;
      const dz = wp.z - cz;
      const l = Math.hypot(dx, dz) || 1;
      spawn = { x: wp.x + (dx / l) * 1.9, z: wp.z + (dz / l) * 1.9 };
    }
    const pos = host.resolveCollision(spawn, 0.55);
    const center = village ? village.pos : spawn;
    const facing = Math.atan2(center.x - pos.x, center.z - pos.z);
    host.settlePlayer(pos, facing);
    host.resetCampIdleModels();
    host.applyCampVisibility();
    host.persistPosition(true);
    host.updateQuestHud();
    host.updatePlayerHud();
    host.setCameraFov(52);
    openDefeatModal(ui, state.kind, { onClose: () => ui.toast('点击画面可重新锁定鼠标') });
  }
  return false;
}
