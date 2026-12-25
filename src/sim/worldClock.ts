export type Weather = 'clear' | 'overcast' | 'rain';

export interface WorldClockVisual {
  top: number;
  mid: number;
  horizon: number;
  below: number;
  fog: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiIntensity: number;
  cloudColor: number;
  cloudAmount: number;
}

export const DAY_MINUTES = 1440;
export const DEFAULT_CLOCK_MINUTES = 16 * 60 + 30;
export const GAME_MINUTES_PER_SECOND = 4;
export const WEATHER_LABEL: Record<Weather, string> = {
  clear: '晴',
  overcast: '阴',
  rain: '雨',
};

interface Keyframe extends WorldClockVisual {
  hour: number;
}

const KEYFRAMES: readonly Keyframe[] = [
  {
    hour: 0,
    top: 0x0a1024,
    mid: 0x121a30,
    horizon: 0x1c2940,
    below: 0x080b14,
    fog: 0x101827,
    fogDensity: 0.0095,
    sunColor: 0x6f86c9,
    sunIntensity: 0.35,
    hemiIntensity: 0.55,
    cloudColor: 0x1b2438,
    cloudAmount: 0.25,
  },
  {
    hour: 5.5,
    top: 0x273a63,
    mid: 0x8a6a78,
    horizon: 0xe09a6a,
    below: 0x302c2a,
    fog: 0xa08478,
    fogDensity: 0.0082,
    sunColor: 0xffb684,
    sunIntensity: 1.6,
    hemiIntensity: 0.95,
    cloudColor: 0xb08d86,
    cloudAmount: 0.5,
  },
  {
    hour: 9,
    top: 0x3f6da6,
    mid: 0x8ba3bd,
    horizon: 0xe8c39a,
    below: 0x5b5a52,
    fog: 0xa9b0b2,
    fogDensity: 0.0066,
    sunColor: 0xfff0d0,
    sunIntensity: 2.7,
    hemiIntensity: 1.35,
    cloudColor: 0xcfd3d8,
    cloudAmount: 0.45,
  },
  {
    hour: 16.5,
    top: 0x324562,
    mid: 0x8d7a86,
    horizon: 0xe8ad76,
    below: 0x544b44,
    fog: 0xb39a86,
    fogDensity: 0.0072,
    sunColor: 0xffc78f,
    sunIntensity: 2.2,
    hemiIntensity: 1.15,
    cloudColor: 0xb5948d,
    cloudAmount: 0.55,
  },
  {
    hour: 19.5,
    top: 0x1b2742,
    mid: 0x4a4058,
    horizon: 0x9b6154,
    below: 0x211d1f,
    fog: 0x5c4b50,
    fogDensity: 0.0085,
    sunColor: 0xd8895f,
    sunIntensity: 1.0,
    hemiIntensity: 0.78,
    cloudColor: 0x5f4a55,
    cloudAmount: 0.4,
  },
  {
    hour: 22,
    top: 0x0a1024,
    mid: 0x121a30,
    horizon: 0x1c2940,
    below: 0x080b14,
    fog: 0x101827,
    fogDensity: 0.0095,
    sunColor: 0x6f86c9,
    sunIntensity: 0.35,
    hemiIntensity: 0.55,
    cloudColor: 0x1b2438,
    cloudAmount: 0.25,
  },
];

function mixColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}

function mixNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizeMinutes(minutes: number): number {
  return ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

export function advanceWorldClock(
  minutes: number,
  dtSeconds: number,
  rate = GAME_MINUTES_PER_SECOND,
): number {
  return normalizeMinutes(minutes + Math.max(0, dtSeconds) * rate);
}

export function clockPeriod(minutes: number): 'night' | 'dawn' | 'day' | 'dusk' {
  const h = normalizeMinutes(minutes) / 60;
  if (h < 5 || h >= 21) return 'night';
  if (h < 8) return 'dawn';
  if (h < 17) return 'day';
  return 'dusk';
}

export function weatherAt(minutes: number): Weather {
  const m = normalizeMinutes(minutes);
  const day = Math.floor(minutes / DAY_MINUTES);
  const block = Math.floor(m / 240);
  const cycle: readonly Weather[] = ['clear', 'clear', 'overcast', 'clear', 'rain'];
  return cycle[(((day * 2 + block) % cycle.length) + cycle.length) % cycle.length]!;
}

export function clockText(minutes: number): string {
  const m = normalizeMinutes(minutes);
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(Math.floor(m % 60)).padStart(2, '0');
  const period = { night: '夜', dawn: '晨', day: '昼', dusk: '昏' }[clockPeriod(m)];
  return `${period} ${hh}:${mm} · ${WEATHER_LABEL[weatherAt(minutes)]}`;
}

export function worldClockVisual(minutes: number): WorldClockVisual {
  const h = normalizeMinutes(minutes) / 60;
  let a = KEYFRAMES[0]!;
  let b = KEYFRAMES[0]!;
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    const lo = KEYFRAMES[i]!;
    const hi = KEYFRAMES[i + 1]!;
    if (h >= lo.hour && h <= hi.hour) {
      a = lo;
      b = hi;
      break;
    }
  }
  const span = b.hour - a.hour || 1;
  const t = Math.max(0, Math.min(1, (h - a.hour) / span));
  const base: WorldClockVisual = {
    top: mixColor(a.top, b.top, t),
    mid: mixColor(a.mid, b.mid, t),
    horizon: mixColor(a.horizon, b.horizon, t),
    below: mixColor(a.below, b.below, t),
    fog: mixColor(a.fog, b.fog, t),
    fogDensity: mixNumber(a.fogDensity, b.fogDensity, t),
    sunColor: mixColor(a.sunColor, b.sunColor, t),
    sunIntensity: mixNumber(a.sunIntensity, b.sunIntensity, t),
    hemiIntensity: mixNumber(a.hemiIntensity, b.hemiIntensity, t),
    cloudColor: mixColor(a.cloudColor, b.cloudColor, t),
    cloudAmount: mixNumber(a.cloudAmount, b.cloudAmount, t),
  };
  const weather = weatherAt(minutes);
  if (weather === 'clear') return base;
  if (weather === 'overcast') {
    return {
      ...base,
      fog: mixColor(base.fog, 0x8b9099, 0.35),
      fogDensity: base.fogDensity + 0.0012,
      sunIntensity: base.sunIntensity * 0.72,
      hemiIntensity: base.hemiIntensity * 0.9,
      cloudColor: mixColor(base.cloudColor, 0x8a8f98, 0.55),
      cloudAmount: Math.min(1, base.cloudAmount + 0.35),
    };
  }
  return {
    ...base,
    fog: mixColor(base.fog, 0x4f5966, 0.5),
    fogDensity: base.fogDensity + 0.003,
    sunIntensity: base.sunIntensity * 0.5,
    hemiIntensity: base.hemiIntensity * 0.78,
    cloudColor: mixColor(base.cloudColor, 0x59616e, 0.7),
    cloudAmount: 1,
  };
}
