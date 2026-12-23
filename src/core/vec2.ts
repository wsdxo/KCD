export interface Vec2 {
  x: number;
  z: number;
}

export const vec2 = (x = 0, z = 0): Vec2 => ({ x, z });
export const copyVec2 = (v: Vec2): Vec2 => ({ x: v.x, z: v.z });
export const addVec2 = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const subVec2 = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scaleVec2 = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const dotVec2 = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;

export function lengthVec2(v: Vec2): number {
  return Math.hypot(v.x, v.z);
}

export function distanceVec2(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function normalizeVec2(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.z);
  if (len < 1e-9) return { x: 0, z: 0 };
  return { x: v.x / len, z: v.z / len };
}

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const easeOutQuad = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 2;

/** Yaw convention: forward = (sin(yaw), cos(yaw)) in (x, z). */
export function yawFromTo(from: Vec2, to: Vec2): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export function forwardFromYaw(yaw: number): Vec2 {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export function clampToArena(pos: Vec2, radius: number): void {
  const len = Math.hypot(pos.x, pos.z);
  if (len > radius && len > 1e-9) {
    const k = radius / len;
    pos.x *= k;
    pos.z *= k;
  }
}
