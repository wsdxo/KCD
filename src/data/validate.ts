import type { ArmorProfile, WeaponKitDef } from './combatTypes.ts';

const REQUIRED_REGIONS = ['head', 'torso', 'arms', 'legs'] as const;
const REQUIRED_TYPES = ['slash', 'pierce', 'blunt'] as const;

export function validateContent(
  kits: Record<string, WeaponKitDef>,
  armors: Record<string, ArmorProfile>,
): string[] {
  const errors: string[] = [];

  for (const [key, armor] of Object.entries(armors)) {
    if (armor.id !== key) errors.push(`armor '${key}': id mismatch '${armor.id}'`);
    for (const region of REQUIRED_REGIONS) {
      const values = armor.regions?.[region];
      if (!values) {
        errors.push(`armor '${key}': missing region '${region}'`);
        continue;
      }
      for (const type of REQUIRED_TYPES) {
        const v = values[type];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
          errors.push(`armor '${key}': invalid ${region}.${type}`);
        }
      }
    }
  }

  for (const [key, kit] of Object.entries(kits)) {
    const p = `kit '${key}'`;
    if (kit.id !== key) errors.push(`${p}: id mismatch '${kit.id}'`);

    const actionIds = new Set<string>();
    for (const action of kit.actions) {
      if (actionIds.has(action.id)) errors.push(`${p}: duplicate action '${action.id}'`);
      actionIds.add(action.id);

      const total = action.startup + action.active + action.recovery;
      if (total <= 0) errors.push(`${p}/${action.id}: non-positive total ticks`);
      if (action.startup < 0 || action.active < 0 || action.recovery < 0) {
        errors.push(`${p}/${action.id}: negative phase length`);
      }
      if (action.category === 'dodge') {
        if (action.hitTicks.length > 0) errors.push(`${p}/${action.id}: dodge must not have hitTicks`);
        if (!action.dodge) errors.push(`${p}/${action.id}: dodge missing dodge config`);
        if (!action.windows.iframes) errors.push(`${p}/${action.id}: dodge missing iframes`);
      } else {
        if (action.hitTicks.length === 0) errors.push(`${p}/${action.id}: missing hitTicks`);
        for (const ht of action.hitTicks) {
          if (ht < action.startup || ht >= action.startup + action.active) {
            errors.push(`${p}/${action.id}: hitTick ${ht} outside active window`);
          }
        }
        if (!action.guard) errors.push(`${p}/${action.id}: missing guard config`);
        if (!action.hitShape) errors.push(`${p}/${action.id}: missing hitShape`);
      }
      if (action.category === 'guardBreak' && !action.guardBreak) {
        errors.push(`${p}/${action.id}: guardBreak missing guardBreak payload`);
      }
      if (action.category === 'attack' && !action.damage) {
        errors.push(`${p}/${action.id}: attack missing damage`);
      }

      const w = action.windows;
      const checkWindow = (name: string, range: readonly [number, number] | undefined, allowEndAtTotal = false) => {
        if (!range) return;
        if (range[0] < 0 || range[1] < range[0]) errors.push(`${p}/${action.id}: invalid ${name} window`);
        const maxAge = allowEndAtTotal ? total : total - 1;
        if (range[1] > maxAge) errors.push(`${p}/${action.id}: ${name} window exceeds action length`);
      };
      checkWindow('chain', w.chain);
      checkWindow('feint', w.feint);
      checkWindow('armor', w.armor);
      checkWindow('iframes', w.iframes, true);
      if (w.dodgeCancel != null && (w.dodgeCancel < 0 || w.dodgeCancel >= total)) {
        errors.push(`${p}/${action.id}: invalid dodgeCancel`);
      }
      if (w.guardOpen != null && (w.guardOpen < 0 || w.guardOpen >= total)) {
        errors.push(`${p}/${action.id}: invalid guardOpen`);
      }
      if (w.feint && action.category === 'attack' && action.hitTicks.length > 0) {
        if (w.feint[1] >= action.hitTicks[0]!) {
          errors.push(`${p}/${action.id}: feint window should end before first hit tick`);
        }
      }
    }

    const abilityIds = new Set<string>();
    for (const ability of kit.abilities) {
      if (abilityIds.has(ability.id)) errors.push(`${p}: duplicate ability '${ability.id}'`);
      abilityIds.add(ability.id);
      if (!actionIds.has(ability.action)) errors.push(`${p}/${ability.id}: unknown action '${ability.action}'`);
      if (ability.cost < 0) errors.push(`${p}/${ability.id}: negative cost`);
      if (ability.cooldownTicks < 0) errors.push(`${p}/${ability.id}: negative cooldown`);
    }

    for (const chain of kit.chains) {
      if (!abilityIds.has(chain.from)) errors.push(`${p}: chain from unknown ability '${chain.from}'`);
      if (!abilityIds.has(chain.to)) {
        errors.push(`${p}: chain to unknown ability '${chain.to}'`);
        continue;
      }
      const targetAbility = kit.abilities.find((a) => a.id === chain.to)!;
      const targetAction = kit.actions.find((a) => a.id === targetAbility.action);
      if (chain.startupBonus < 0) errors.push(`${p}: chain startupBonus must be >= 0`);
      if (targetAction && targetAction.hitTicks.length > 0) {
        const firstHit = targetAction.hitTicks[0]!;
        if (chain.startupBonus >= firstHit) {
          errors.push(`${p}: chain startupBonus ${chain.startupBonus} skips first hit for '${chain.to}'`);
        }
      }
      if (chain.damageMul <= 0) errors.push(`${p}: chain damageMul must be > 0`);
    }

    for (const lane of ['left', 'right'] as const) {
      if (!kit.abilities.some((a) => a.input === 'light' && (a.allowedLanes === 'any' || a.allowedLanes.includes(lane)))) {
        errors.push(`${p}: missing light-side ability for ${lane}`);
      }
      if (!kit.abilities.some((a) => a.input === 'heavy' && (a.allowedLanes === 'any' || a.allowedLanes.includes(lane)))) {
        errors.push(`${p}: missing heavy-side ability for ${lane}`);
      }
    }
    if (!kit.abilities.some((a) => a.input === 'light' && (a.allowedLanes === 'any' || a.allowedLanes.includes('top')))) {
      errors.push(`${p}: missing light-top ability`);
    }
    if (!kit.abilities.some((a) => a.input === 'heavy' && (a.allowedLanes === 'any' || a.allowedLanes.includes('top')))) {
      errors.push(`${p}: missing heavy-top ability`);
    }
    if (!kit.abilities.some((a) => a.input === 'guardBreak')) errors.push(`${p}: missing guardBreak ability`);
    if (!kit.abilities.some((a) => a.input === 'dodge')) errors.push(`${p}: missing dodge ability`);

    const parry = kit.parry;
    if (parry.detectPreTicks < 0 || parry.stateTicks <= 0 || parry.recoveryTicks < 0) {
      errors.push(`${p}: invalid parry timings`);
    }
  }

  return errors;
}
