export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic sqrt wrapper: negative roundoff clamps to zero. */
export function detSqrt(v: number): number {
  return v <= 0 ? 0 : Math.sqrt(v);
}

export function approxEqual(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

export function combinePairKey(a: number, b: number): number {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  return lo * 0x100000 + hi;
}

/** FNV-1a over quantized floats, used only for deterministic state checks. */
export function hashFloatArray(values: readonly number[], quantize = 1e-5): number {
  let h = 0x811c9dc5;
  for (const value of values) {
    const q = Math.round(value / quantize) | 0;
    h ^= q & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >>> 16) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >>> 24) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
