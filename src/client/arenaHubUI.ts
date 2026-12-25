import type { UI } from './ui.ts';
import { isOnlineKitId, type OnlineKitId } from '../online/protocol.ts';

export interface ArenaHubActions {
  onTrainDummy: () => void;
  onTrainAi: () => void;
  onQuickMatch: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeave: () => void;
  onKitChange: (kit: OnlineKitId) => void;
}

export function bindArenaHubControls(ui: UI, actions: ArenaHubActions): void {
  ui.arenaTrainDummy.addEventListener('click', actions.onTrainDummy);
  ui.arenaTrainAi.addEventListener('click', actions.onTrainAi);
  ui.arenaQuickMatch.addEventListener('click', actions.onQuickMatch);
  ui.arenaCreateRoom.addEventListener('click', actions.onCreateRoom);
  const join = (): void => {
    const code = ui.arenaRoomCode.value.trim().toUpperCase();
    if (code.length < 4) {
      ui.setHubStatus('请输入 4 位房间码。');
      ui.arenaRoomCode.focus();
      return;
    }
    actions.onJoinRoom(code);
  };
  ui.arenaJoinRoom.addEventListener('click', join);
  ui.arenaRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });
  ui.arenaLeave.addEventListener('click', actions.onLeave);
  ui.arenaKitSelect.addEventListener('change', () => {
    if (isOnlineKitId(ui.arenaKitSelect.value)) actions.onKitChange(ui.arenaKitSelect.value);
  });
}

/** Clears overlays and combat HUD when entering/returning to the arena hub. */
export function clearArenaHud(ui: UI): void {
  ui.closeModal(true);
  ui.hideTrainingPanel();
  ui.setHudMode('none');
  ui.setRound(null);
  ui.clearCombatants();
  ui.hidePrompt();
  ui.setOnlineBanner(null);
}
