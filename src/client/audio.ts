/** Tiny procedural WebAudio layer. All sounds are synthesized, no asset files. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private ambientStarted = false;
  private lastPlay: Record<string, number> = {};
  enabled = true;
  volume = 0.55;

  unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  private osc(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, opts: { delay?: number; lp?: number; attack?: number } = {}): void {
    const c = this.ctx;
    const m = this.master;
    if (!c || !m) return;
    const t = c.currentTime + (opts.delay ?? 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const a = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (opts.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.lp;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(m);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, gain: number, type: BiquadFilterType, f0: number, f1: number, q = 1, delay = 0, attack = 0.003): void {
    const c = this.ctx;
    const m = this.master;
    if (!c || !m || !this.noiseBuf) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(m);
    s.start(t, Math.random() * 0.8);
    s.stop(t + dur + 0.05);
  }

  private throttle(key: string, ms: number): boolean {
    const now = performance.now();
    if (this.lastPlay[key] && now - this.lastPlay[key]! < ms) return false;
    this.lastPlay[key] = now;
    return true;
  }

  play(name: string, pitch = 1): void {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.master) return;
    switch (name) {
      case 'swing':
        if (!this.throttle('swing', 45)) return;
        this.noise(0.16, 0.35, 'bandpass', 1800 * pitch, 750 * pitch, 1.3);
        break;
      case 'swingHeavy':
        if (!this.throttle('swingHeavy', 70)) return;
        this.noise(0.3, 0.5, 'bandpass', 1100 * pitch, 380 * pitch, 1.1);
        this.osc('sawtooth', 170, 70, 0.22, 0.07, { lp: 1200 });
        break;
      case 'hit':
        if (!this.throttle('hit', 35)) return;
        this.osc('sine', 190 * pitch, 55, 0.16, 0.75);
        this.osc('triangle', 240, 90, 0.22, 0.25);
        this.noise(0.08, 0.45, 'highpass', 1800, 2200, 0.7);
        break;
      case 'heavyHit':
        if (!this.throttle('heavyHit', 45)) return;
        this.osc('sine', 130 * pitch, 42, 0.24, 0.95);
        this.noise(0.14, 0.55, 'lowpass', 2800, 300, 0.8);
        break;
      case 'block':
        if (!this.throttle('block', 35)) return;
        this.osc('triangle', 720 * pitch, 510, 0.16, 0.35);
        this.osc('square', 1450 * pitch, 950, 0.09, 0.14, { lp: 4200 });
        this.noise(0.07, 0.35, 'bandpass', 3600, 1700, 3);
        break;
      case 'parry':
        this.osc('triangle', 1320, 1320, 0.55, 0.32);
        this.osc('sine', 1980, 1980, 0.45, 0.22);
        this.osc('sine', 2640, 2640, 0.3, 0.12);
        this.noise(0.1, 0.4, 'bandpass', 5200, 2200, 3);
        break;
      case 'guardbreak':
        this.osc('sine', 150, 46, 0.36, 0.9);
        this.osc('square', 260, 80, 0.28, 0.18, { lp: 900 });
        this.noise(0.2, 0.55, 'lowpass', 1400, 180, 0.8);
        break;
      case 'dodge':
        if (!this.throttle('dodge', 80)) return;
        this.noise(0.2, 0.3, 'bandpass', 520, 2400, 0.9, 0, 0.015);
        break;
      case 'step':
        if (!this.throttle('step', 120)) return;
        this.noise(0.06, 0.075, 'lowpass', 650, 240, 1);
        break;
      case 'hurt':
        this.osc('sawtooth', 250, 80, 0.25, 0.25, { lp: 900 });
        this.noise(0.12, 0.35, 'bandpass', 1000, 400, 1.2);
        break;
      case 'death':
        this.osc('sine', 180, 42, 0.9, 0.55);
        this.noise(0.5, 0.3, 'lowpass', 900, 120, 0.7);
        break;
      case 'ui':
        if (!this.throttle('ui', 45)) return;
        this.osc('sine', 880, 990, 0.07, 0.09);
        break;
      case 'select':
        this.osc('triangle', 523, 523, 0.14, 0.12);
        this.osc('triangle', 784, 784, 0.22, 0.1, { delay: 0.07 });
        break;
      case 'chime':
        [523, 659, 784, 1046].forEach((f, i) => this.osc('sine', f, f, 0.9, 0.11, { delay: i * 0.08 }));
        break;
      case 'fail':
        this.osc('sawtooth', 220, 130, 0.35, 0.16, { lp: 700 });
        this.osc('sawtooth', 180, 100, 0.45, 0.14, { lp: 600, delay: 0.12 });
        break;
      case 'beacon':
        this.osc('sine', 392, 392, 0.8, 0.15);
        this.osc('sine', 587, 587, 0.8, 0.12, { delay: 0.12 });
        break;
      case 'quest':
        [392, 523, 659, 784].forEach((f, i) => this.osc('triangle', f, f, 0.7, 0.14, { delay: i * 0.1 }));
        break;
      case 'lore':
        this.noise(0.35, 0.14, 'bandpass', 1500, 900, 1.5, 0, 0.05);
        this.osc('sine', 440, 440, 0.5, 0.06, { delay: 0.12 });
        break;
      default:
        break;
    }
  }

  startAmbient(): void {
    if (this.ambientStarted || !this.ctx || !this.master || !this.noiseBuf) return;
    this.ambientStarted = true;
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 340;
    f.Q.value = 0.5;
    const g = c.createGain();
    g.gain.value = 0.055;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = c.createGain();
    lg.gain.value = 0.025;
    lfo.connect(lg);
    lg.connect(g.gain);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start();
    lfo.start();
    const drone = c.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 55;
    const dg = c.createGain();
    dg.gain.value = 0.025;
    drone.connect(dg);
    dg.connect(this.master);
    drone.start();
  }
}
