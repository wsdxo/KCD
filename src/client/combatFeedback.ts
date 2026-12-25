import * as THREE from 'three';
import type { CombatantState, Lane, SimEvent } from '../data/combatTypes.ts';
import type { CombatSim } from '../sim/combatSim.ts';
import type { CombatFX } from './effects.ts';
import type { Sfx } from './audio.ts';
import type { UI, CombatantCardInfo } from './ui.ts';
import type { PostFX } from './postfx.ts';
import type { KnightModel } from './knight.ts';

export interface FeedbackCtx {
  ui: UI;
  fx: CombatFX;
  audio: Sfx;
  postfx: PostFX;
  sim: CombatSim;
  center: THREE.Vector3;
  camera: THREE.Camera;
  localId: string;
  models: Map<string, KnightModel>;
  shake?: (amount: number) => void;
}

export interface IncomingThreat {
  fromId: string;
  abilityId: string;
  category: 'attack' | 'guardBreak';
  lane: Lane;
  /** Light attacks are fast blades; heavy attacks are slow blades. */
  tempo: 'fast' | 'slow';
  ticks: number;
  /** Ticks before impact in which this defender can turn RMB/K into a parry. */
  parryWindow: number;
  /** 0 at attack start → 1 at the moment the pending hit lands. */
  progress: number;
  parryable: boolean;
  blockable: boolean;
}

/**
 * Inspect an attacker's current action and return the next pending hit window
 * (mirrors the timing logic used by the AI so the HUD warning is authoritative).
 */
export function getIncomingThreat(
  attacker: CombatantState | undefined,
  defender: CombatantState | undefined,
  sim: CombatSim,
): IncomingThreat | null {
  if (!attacker || !defender || !attacker.alive || !defender.alive) return null;
  const rt = attacker.currentAction;
  if (!rt || (rt.category !== 'attack' && rt.category !== 'guardBreak')) return null;
  const kit = sim.kits[attacker.kitId];
  if (!kit) return null;
  const ability = kit.abilities.find((a) => a.id === rt.abilityId);
  if (!ability) return null;
  const action = kit.actions.find((a) => a.id === ability.action);
  if (!action) return null;
  const effectiveAge = sim.state.tick - rt.startTick + rt.skipTicks;
  for (let i = rt.hitTicksResolved; i < action.hitTicks.length; i++) {
    const remaining = action.hitTicks[i]! - effectiveAge;
    if (remaining < 0) continue;
    const initial = Math.max(1, action.hitTicks[i]! - rt.skipTicks);
    return {
      fromId: attacker.id,
      abilityId: rt.abilityId,
      category: rt.category,
      lane: rt.lane,
      tempo: action.tags.includes('Action.Heavy') || action.category === 'guardBreak' ? 'slow' : 'fast',
      ticks: remaining,
      parryWindow: sim.parryDetectFor(defender),
      progress: Math.max(0, Math.min(1, 1 - remaining / initial)),
      parryable: !!action.guard?.parryable,
      blockable: !!action.guard?.blockable,
    };
  }
  return null;
}

export function pickIncomingThreat(
  attackers: readonly (CombatantState | undefined)[],
  defender: CombatantState | undefined,
  sim: CombatSim,
): IncomingThreat | null {
  let best: IncomingThreat | null = null;
  for (const a of attackers) {
    const t = getIncomingThreat(a, defender, sim);
    if (t && (!best || t.ticks < best.ticks)) best = t;
  }
  return best;
}

const STUN_LABEL: Record<string, string> = {
  block: '格挡硬直',
  feint: '佯攻收势',
  parryWhiff: '弹反落空',
  hit: '受击硬直',
  stagger: '失衡',
  guardBroken: '破防',
  parried: '被弹反',
  landed: '落地硬直',
};

export function combatantStatus(c: CombatantState, sim: CombatSim, isLocal = false): string {
  if (!c.alive) return '倒下';
  const tick = sim.state.tick;
  const parts: string[] = [];
  if (c.airborne) parts.push('击飞');
  if (c.stun) {
    const left = Math.max(0, c.stun.untilTick - tick);
    parts.push(`${STUN_LABEL[c.stun.kind] ?? c.stun.kind} ${left}t`);
  }
  if (tick < c.exhaustedUntilTick) parts.push(`力竭 ${c.exhaustedUntilTick - tick}t`);
  const bleed = c.effects.find((e) => e.id === 'bleed');
  if (bleed && bleed.stacks > 0) parts.push(`流血 ×${bleed.stacks}`);
  if (c.riposteUntilTick > tick) parts.push(`反击窗口 ${c.riposteUntilTick - tick}t`);
  if (!c.stun && c.currentAction) {
    const cat = c.currentAction.category;
    const label =
      cat === 'attack'
        ? c.kitId.includes('greatsword')
          ? '重剑劈砍'
          : c.kitId.includes('maceshield')
            ? '锤击'
            : c.kitId.includes('crossbow')
              ? '弩射'
              : c.kitId.includes('spear')
                ? '枪刺'
                : c.kitId.includes('axe')
                  ? '斧劈'
            : c.kitId.includes('riposte')
              ? '刺击'
              : '挥剑'
        : cat === 'parry'
          ? '弹反架势'
          : cat === 'guardBreak'
            ? '破防'
            : '闪避';
    parts.push(label);
  } else if (parts.length === 0 && isLocal) {
    parts.push('架势就绪');
  }
  return parts.slice(0, 2).join(' · ');
}

export function enemyCardInfo(
  c: CombatantState,
  sim: CombatSim,
  opts: { name: string; target?: boolean; hpText?: string; affix?: string; affixDesc?: string },
): CombatantCardInfo {
  return {
    id: c.id,
    name: opts.name,
    affix: opts.affix,
    affixDesc: opts.affixDesc,
    hp: c.hp,
    maxHp: c.maxHp,
    stamina: c.stamina,
    maxStamina: c.maxStamina,
    stance: c.stance,
    lane: c.currentAction?.lane ?? c.stance,
    target: opts.target,
    dead: !c.alive,
    status: combatantStatus(c, sim),
    hpText: opts.hpText,
  };
}

export function chestPos(c: CombatantState, center: THREE.Vector3, y = 1.25): THREE.Vector3 {
  return new THREE.Vector3(center.x + c.pos.x, center.y + y + c.y, center.z + c.pos.z);
}

export function headPos(c: CombatantState, center: THREE.Vector3): THREE.Vector3 {
  return chestPos(c, center, 2.15);
}

export function handleCombatEvent(ev: SimEvent, ctx: FeedbackCtx): void {
  const { sim, center, ui, camera, fx, audio, postfx, localId, models } = ctx;
  const actor = 'actor' in ev ? sim.getCombatant(ev.actor) : undefined;
  const attacker = 'attacker' in ev ? sim.getCombatant(ev.attacker) : undefined;
  const defender = 'defender' in ev ? sim.getCombatant(ev.defender) : undefined;

  switch (ev.type) {
    case 'action.started': {
      const kit = actor ? sim.kits[actor.kitId] : undefined;
      const ab = kit?.abilities.find((a) => a.id === ev.abilityId);
      if (ev.abilityId.includes('dodge')) {
        audio.play('dodge', 1);
        if (actor) fx.dodge(chestPos(actor, center, 0.25));
      } else if (ev.abilityId.includes('guard_break')) {
        audio.play('swingHeavy', 0.8);
      } else if (ab?.input === 'heavy') {
        audio.play('swingHeavy', actor?.id === localId ? 1.05 : 0.92);
      } else {
        audio.play('swing', actor?.id === localId ? 1.05 : 0.94);
      }
      break;
    }
    case 'feint': {
      if (actor) ui.floatText(headPos(actor, center), camera, '佯攻', 'block');
      audio.play('swing', 0.7);
      break;
    }
    case 'parry.whiff': {
      if (actor) ui.floatText(headPos(actor, center), camera, '弹反落空', 'block');
      audio.play('block', 0.7);
      break;
    }
    case 'action.resolved': {
      if (!defender || !attacker) break;
      const hp = chestPos(defender, center, 1.3);
      const head = headPos(defender, center);
      const strong = ev.outcome === 'hit' && ev.rawDamage >= 20;
      const hitLocal = defender.id === localId;
      const attackerLocal = attacker.id === localId;
      switch (ev.outcome) {
        case 'hit':
        case 'guardBrokenHit': {
          fx.hit(hp, strong || ev.outcome === 'guardBrokenHit');
          audio.play(strong || ev.outcome === 'guardBrokenHit' ? 'heavyHit' : 'hit', 0.95 + Math.random() * 0.1);
          const text = ev.bleedApplied ? `${ev.damage} · 流血` : `${ev.damage}`;
          ui.floatText(
            head,
            camera,
            text,
            hitLocal ? 'hurt' : ev.outcome === 'guardBrokenHit' || strong ? 'heavy' : ev.rawDamage >= 24 ? 'crit' : '',
          );
          models.get(defender.id)?.hitFlash(1);
          if (hitLocal) {
            postfx.flash([0.75, 0.08, 0.06], 0.22);
            postfx.u.uDamage.value = Math.min(0.85, postfx.u.uDamage.value + 0.42);
            ctx.shake?.(strong ? 0.42 : 0.26);
            audio.play('hurt', 1);
          } else if (attackerLocal) {
            ctx.shake?.(strong ? 0.22 : 0.12);
          }
          if (ev.outcome === 'guardBrokenHit') {
            fx.guardBreak(hp);
            ui.floatText(head, camera, '破防', 'parry');
          }
          break;
        }
        case 'blocked': {
          fx.block(hp);
          audio.play('block', 0.95 + Math.random() * 0.1);
          ui.floatText(head, camera, '格挡', 'block');
          ctx.shake?.(0.08);
          break;
        }
        case 'parried': {
          fx.parry(hp);
          audio.play('parry', 1);
          ui.floatText(head, camera, '弹反！', 'parry');
          postfx.flash([1.0, 0.78, 0.35], 0.2);
          ctx.shake?.(0.24);
          break;
        }
        case 'guardBroken': {
          fx.guardBreak(hp);
          audio.play('guardbreak', 1);
          ui.floatText(head, camera, '破防！', 'parry');
          ctx.shake?.(0.26);
          break;
        }
        case 'stagger': {
          fx.guardBreak(hp);
          audio.play('guardbreak', 0.78);
          ui.floatText(head, camera, '失衡', 'block');
          break;
        }
        case 'evaded': {
          fx.dodge(chestPos(defender, center, 0.2));
          audio.play('dodge', 1.15);
          ui.floatText(head, camera, '闪避', 'block');
          break;
        }
        case 'gbClash': {
          fx.guardBreak(hp);
          audio.play('guardbreak', 0.9);
          ui.floatText(head, camera, '破防相抵', 'parry');
          ctx.shake?.(0.3);
          break;
        }
      }
      break;
    }
    case 'bleed.tick': {
      if (!actor) break;
      ui.floatText(headPos(actor, center), camera, `-${ev.damage} 流血`, actor.id === localId ? 'hurt' : 'heavy');
      audio.play('hurt', 0.8);
      if (actor.id === localId) {
        postfx.u.uDamage.value = Math.min(0.85, postfx.u.uDamage.value + 0.2);
        postfx.flash([0.6, 0.06, 0.05], 0.12);
      }
      break;
    }
    case 'death': {
      audio.play('death', 0.95);
      if (actor) {
        models.get(actor.id)?.hitFlash(1.2);
        ui.floatText(headPos(actor, center), camera, '倒下', 'block');
      }
      break;
    }
    case 'body.launched': {
      if (actor) {
        ui.floatText(chestPos(actor, center, 1.7), camera, '击飞！', 'heavy');
      }
      ctx.shake?.(0.18);
      break;
    }
    case 'body.landed': {
      const point = new THREE.Vector3(center.x + ev.x, center.y + 0.25, center.z + ev.z);
      fx.hit(point, false);
      ui.floatText(
        new THREE.Vector3(point.x, point.y + 1.05, point.z),
        camera,
        '落地',
        'block',
      );
      audio.play('heavyHit', 0.55);
      ctx.shake?.(0.14);
      break;
    }
    case 'prop.damaged': {
      const p = new THREE.Vector3(center.x + ev.x, center.y + 0.95, center.z + ev.z);
      fx.hit(p, ev.damage >= 30);
      ui.floatText(
        new THREE.Vector3(p.x, p.y + 0.9, p.z),
        camera,
        `${ev.damage}`,
        ev.damage >= 30 ? 'heavy' : '',
      );
      audio.play('hit', 0.72);
      break;
    }
    case 'prop.destroyed': {
      const p = new THREE.Vector3(center.x + ev.x, center.y + 0.95, center.z + ev.z);
      fx.propBurst(new THREE.Vector3(center.x + ev.x, 0.75, center.z + ev.z), ev.kind, ev.visualSeed);
      ui.floatText(new THREE.Vector3(p.x, p.y + 1.1, p.z), camera, '破坏！', 'parry');
      audio.play('guardbreak', 0.7);
      ctx.shake?.(0.18);
      break;
    }
    case 'round.over':
      break;
  }
}
