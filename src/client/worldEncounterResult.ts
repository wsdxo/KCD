import { WEAPON_FAMILY_LABEL } from '../data/gear.ts';
import { interactableWorldPos } from '../data/world.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type { EncounterCarry, EncounterKind } from '../sim/pveEncounters.ts';
import {
  buildWaveCarry,
  encounterTotals,
  readEncounterWaveStats,
  restoreProgressSnapshot,
  settleEncounterVictory,
} from '../sim/pveSettlement.ts';
import { openDefeatModal, openVictoryRewardModal, openWaveClearedModal } from './encounterUI.ts';
import type { GameProgress } from './save.ts';
import type { WorldEncounterHost } from './worldEncounterHost.ts';

export interface EncounterResultState {
  kind: EncounterKind;
  waveIndex: number;
  waveCount: number;
  armorId: string;
  kitId: string;
  carry: EncounterCarry | null;
  eliteAffixes: number;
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
  const wave = readEncounterWaveStats(sim);
  const totals = encounterTotals(state.carry, wave);

  if (result === 'win' && state.waveIndex < state.waveCount - 1) {
    const carry = buildWaveCarry(state.carry, wave, state.armorId, state.kitId);
    host.getPlayerModel().setVisible(true);
    openWaveClearedModal(
      ui,
      { totalDealt: totals.damageDealt, totalKills: totals.kills, bandages: progress.bandages },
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
  const wasBounty = state.kind === 'bounty';
  if (result === 'win') {
    const settlement = settleEncounterVictory(progress, {
      kind: state.kind,
      kitId: state.kitId,
      armorId: state.armorId,
      resolvedKitId: host.resolvedKit(),
      resolvedArmorId: host.resolvedArmor(),
      eliteAffixes: state.eliteAffixes,
      totals,
    });
    if (!wasTrial && !wasPatrol && !wasBounty) host.syncQuestProgress();
    const masteryLine = `熟练度：${WEAPON_FAMILY_LABEL[settlement.mastery.family]} +${settlement.mastery.xp} XP → Lv${settlement.mastery.level}${settlement.mastery.leveled ? '（升级！）' : ''}`;
    const durLine =
      settlement.armorMax > 0
        ? `护甲耐久：${settlement.armorNow} / ${settlement.armorMax}${settlement.armorNow <= 0 ? '（已损坏，请回军械架修理）' : ''}`
        : '';
    if (wasPatrol) host.resetPatrolState(20);
    else if (!wasBounty) placeOutsideCamp(host);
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
        power: settlement.power,
        eliteGold: settlement.eliteGold,
        eliteAffixes: state.eliteAffixes,
        masteryLine,
        durLine,
      },
      { onClose: () => ui.toast('点击画面可重新锁定鼠标') },
    );
  } else {
    if (state.preCombatProgress) {
      restoreProgressSnapshot(progress, state.preCombatProgress);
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
