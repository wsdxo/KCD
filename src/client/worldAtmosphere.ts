import * as THREE from 'three';
import { clockText, worldClockVisual, type WorldClockVisual } from '../sim/worldClock.ts';
import type { WorldSceneHandle } from './scenes.ts';
import type { UI } from './ui.ts';

interface SkyUniforms {
  uTop: { value: THREE.Color };
  uMid: { value: THREE.Color };
  uHor: { value: THREE.Color };
  uBelow: { value: THREE.Color };
  uSunCol: { value: THREE.Vector3 };
  uCloud: { value: THREE.Color };
  uCloudAmt: { value: number };
}

const lastClockText = new WeakMap<UI, string>();

export function applyWorldClock(world: WorldSceneHandle, ui: UI, minutes: number): void {
  applyWorldAtmosphere(world, worldClockVisual(minutes));
  const text = clockText(minutes);
  if (lastClockText.get(ui) === text) return;
  lastClockText.set(ui, text);
  ui.setWorldClock(text);
}

export function applyWorldAtmosphere(world: WorldSceneHandle, visual: WorldClockVisual): void {
  world.sun.color.setHex(visual.sunColor);
  world.sun.intensity = visual.sunIntensity;
  world.hemi.intensity = visual.hemiIntensity;
  const fog = world.scene.fog;
  if (fog instanceof THREE.FogExp2) {
    fog.color.setHex(visual.fog);
    fog.density = visual.fogDensity;
  }
  const uniforms = (world.sky.userData as { u?: SkyUniforms }).u;
  if (!uniforms) return;
  uniforms.uTop.value.setHex(visual.top);
  uniforms.uMid.value.setHex(visual.mid);
  uniforms.uHor.value.setHex(visual.horizon);
  uniforms.uBelow.value.setHex(visual.below);
  uniforms.uCloud.value.setHex(visual.cloudColor);
  uniforms.uCloudAmt.value = visual.cloudAmount;
  uniforms.uSunCol.value.set(
    world.sun.color.r * 2.4,
    world.sun.color.g * 2.4,
    world.sun.color.b * 2.4,
  );
}
