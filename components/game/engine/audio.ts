import { getAudio, noise, playSample, tone } from '../../../utils/sound';

// Weapons, hits and explosions use recorded CC0 effects (Kenney) when they've loaded; everything
// else, and the fallback, is synthesized with the Web Audio API.

const bandNoise = (duration: number, volume: number, from: number, to: number, q = 1.2) => {
  const a = getAudio();
  if (!a) return;
  const t = a.ctx.currentTime;
  const src = a.ctx.createBufferSource();
  src.buffer = a.noise;
  const f = a.ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + duration);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + duration * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  src.connect(f); f.connect(g); g.connect(a.out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + duration);
};

export const gsfx = {
  laser: () => {
    if (playSample('laser', { volume: 0.22, jitter: 0.08 })) return;
    tone('sawtooth', 1500 + Math.random() * 250, 260, 0.09, 0.028);
    tone('square', 760, 190, 0.07, 0.016);
  },
  enemyShot: () => { if (!playSample('enemyLaser', { volume: 0.12, rate: 0.85, jitter: 0.1 })) tone('square', 320, 110, 0.16, 0.022); },
  explosion: (size = 1) => {
    if (!Number.isFinite(size)) size = 1;
    if (playSample('crunch', { volume: Math.min(0.7, 0.3 + size * 0.09), rate: Math.max(0.7, 1.15 - size * 0.08), reverb: 0.15 })) {
      if (size >= 1.5) playSample('deepBoom', { volume: Math.min(0.85, 0.25 + size * 0.12), rate: Math.max(0.6, 1.0 - size * 0.06), reverb: 0.25 });
      if (size >= 3) playSample('smash', { volume: Math.min(0.6, size * 0.1), rate: 0.85, duration: 2.5, reverb: 0.2 });
      return;
    }
    noise(0.3 + size * 0.22, Math.min(0.5, 0.22 + size * 0.09), 1500 + size * 500);
    tone('sine', 150 - Math.min(90, size * 22), 28, 0.35 + size * 0.14, Math.min(0.5, 0.25 + size * 0.07));
  },
  shieldHit: () => {
    if (playSample('shield', { volume: 0.22, rate: 1.4, duration: 0.35 })) return;
    tone('sine', 900, 240, 0.22, 0.12);
    bandNoise(0.2, 0.12, 3200, 900, 3);
  },
  hullHit: () => {
    if (playSample('impact', { volume: 0.5 })) { playSample('crunch', { volume: 0.2, rate: 1.4, duration: 0.4 }); return; }
    noise(0.5, 0.42, 800);
    tone('sawtooth', 160, 38, 0.45, 0.2);
  },
  missile: () => {
    if (playSample('thruster', { volume: 0.35, rate: 1.3, duration: 0.9 })) return;
    bandNoise(0.7, 0.2, 500, 3600, 0.8);
    tone('sawtooth', 110, 380, 0.5, 0.05);
  },
  lock: () => {
    tone('square', 1320, 1320, 0.05, 0.03);
    tone('square', 1760, 1760, 0.05, 0.03, 0.07);
  },
  roll: () => bandNoise(0.5, 0.2, 300, 2600, 1.5),
  boost: () => {
    bandNoise(0.8, 0.22, 200, 2400, 0.9);
    tone('sawtooth', 70, 220, 0.6, 0.06);
  },
  pickup: () => {
    [660, 880, 1320, 1760].forEach((f, i) => tone('sine', f, f, 0.16, 0.08, i * 0.06));
  },
  wave: () => {
    tone('triangle', 440, 440, 0.14, 0.08);
    tone('triangle', 660, 660, 0.14, 0.08, 0.13);
    tone('triangle', 880, 880, 0.3, 0.08, 0.26);
  },
  warning: () => {
    for (let i = 0; i < 3; i++) tone('sawtooth', 520, 400, 0.24, 0.07, i * 0.36);
  },
  charge: () => tone('sawtooth', 120, 900, 1.2, 0.05),
  beam: () => {
    noise(0.6, 0.4, 5000);
    tone('sawtooth', 90, 50, 0.6, 0.25);
  },
  gameOver: () => {
    tone('sawtooth', 300, 200, 0.4, 0.09, 0.3);
    tone('sawtooth', 200, 50, 1.1, 0.11, 0.7);
  },
  start: () => {
    tone('sine', 180, 1100, 0.7, 0.1);
    bandNoise(1.0, 0.2, 300, 5000, 0.7);
  },
  ui: () => tone('triangle', 520, 780, 0.08, 0.06),
  // An asteroid smashed: the film-style rock break from the portfolio, scaled by size (1 small .. 3 huge)
  rock: (size = 1.5) => { if (!playSample('rockHit', { volume: 0.35 + size * 0.12, rate: 1.1 - size * 0.12, jitter: 0.08 })) noise(0.4 + size * 0.2, 0.2, 700 + size * 200); if (size > 1.8) playSample('deepBoom', { volume: 0.25 + size * 0.08, rate: 0.95 - size * 0.06 }); },
  hitTick: () => tone('square', 2400, 1900, 0.025, 0.012),
  shard: () => tone('sine', 1500 + Math.random() * 500, 2400, 0.06, 0.025),
  powerup: () => {
    [523, 784, 1047, 1568].forEach((f, i) => tone('triangle', f, f * 1.01, 0.14, 0.07, i * 0.05));
    bandNoise(0.4, 0.08, 2000, 6000, 2);
  },
  nova: () => {
    noise(1.4, 0.55, 6000);
    tone('sine', 60, 28, 1.4, 0.5);
    tone('sawtooth', 900, 60, 1.0, 0.08);
    bandNoise(1.2, 0.3, 4000, 200, 0.6);
  },
  novaReady: () => {
    tone('triangle', 880, 880, 0.1, 0.06);
    tone('triangle', 1320, 1320, 0.18, 0.06, 0.09);
  },
  upgrade: () => {
    [392, 523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.22, 0.07, i * 0.07));
  },
  mineArm: () => tone('square', 1800, 1800, 0.05, 0.03),
  streak: () => {
    tone('sawtooth', 300, 900, 0.25, 0.05);
    tone('triangle', 600, 1800, 0.3, 0.05, 0.05);
  },
  // Inside the hyperspace tunnel: a rushing roar that rises in pitch, over a deep drive rumble
  hyperspace: (dur = 3) => {
    const a = getAudio();
    if (!a) return;
    const t = a.ctx.currentTime;
    const hold = (g: GainNode, peak: number) => {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.25);
      g.gain.setValueAtTime(peak, t + Math.max(0.3, dur - 0.45));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    };
    const src = a.ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    const f = a.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.6;
    f.frequency.setValueAtTime(380, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + dur);
    const g = a.ctx.createGain();
    hold(g, 0.3);
    src.connect(f); f.connect(g); g.connect(a.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
    const o = a.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(40, t);
    o.frequency.linearRampToValueAtTime(62, t + dur);
    const lp = a.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    const og = a.ctx.createGain();
    hold(og, 0.24);
    o.connect(lp); lp.connect(og); og.connect(a.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  },
  lancerCharge: () => tone('sine', 200, 1400, 0.9, 0.05),
  lancerFire: () => {
    bandNoise(0.35, 0.25, 6000, 800, 1);
    tone('sawtooth', 500, 90, 0.35, 0.12);
  },
};

// ---------------------------------------------------------------------------
// Engine hum + a small generative soundtrack
// ---------------------------------------------------------------------------
const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// A minor progression, one chord per bar: Am, F, C, G
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const ARP = [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 2, 1, 0, 2];

export class Soundtrack {
  private bus: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private delay: DelayNode | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private stepLen = 60 / 104 / 4;
  intensity = 0; // 0 = cruising, 1 = combat

  start() {
    const a = getAudio();
    if (!a || this.bus) return;
    const { ctx } = a;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.0001;
    this.bus.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1.5);
    this.bus.connect(a.out);

    // Engine: a low saw through a filter that opens up with speed
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 48;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 160;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.07;
    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.bus);
    this.engineOsc.start();

    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = this.stepLen * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    this.delay.connect(fb); fb.connect(this.delay);
    this.delay.connect(wet); wet.connect(this.bus);

    this.nextTime = ctx.currentTime + 0.1;
    this.step = 0;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  setEngine(throttle: number) {
    const a = getAudio();
    if (!a || !this.engineOsc || !this.engineFilter) return;
    const t = a.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(46 + throttle * 44, t, 0.12);
    this.engineFilter.frequency.setTargetAtTime(150 + throttle * 700, t, 0.12);
  }

  private voice(type: OscillatorType, freq: number, t: number, dur: number, vol: number, cutoff: number, toDelay = false, attack = 0.005) {
    const a = getAudio();
    if (!a || !this.bus) return;
    const o = a.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = a.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.bus);
    if (toDelay && this.delay) g.connect(this.delay);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private drum(t: number, kind: 'kick' | 'hat') {
    const a = getAudio();
    if (!a || !this.bus) return;
    if (kind === 'kick') {
      const o = a.ctx.createOscillator();
      const g = a.ctx.createGain();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.24);
    } else {
      const s = a.ctx.createBufferSource();
      s.buffer = a.noise;
      const f = a.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 7000;
      const g = a.ctx.createGain();
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      s.connect(f); f.connect(g); g.connect(this.bus);
      s.start(t, Math.random() * 0.5); s.stop(t + 0.06);
    }
  }

  private schedule() {
    const a = getAudio();
    if (!a || a.ctx.state !== 'running') return;
    // If the tab was in the background, skip ahead rather than playing a burst of late notes
    if (this.nextTime < a.ctx.currentTime - 0.2) this.nextTime = a.ctx.currentTime + 0.05;
    while (this.nextTime < a.ctx.currentTime + 0.15) {
      const t = this.nextTime;
      const s = this.step % 16;
      const chord = CHORDS[Math.floor(this.step / 16) % CHORDS.length];
      const hot = this.intensity > 0.5;

      if (s === 0) {
        // Pad
        chord.forEach((n, i) => {
          this.voice('sawtooth', NOTE(n) * (i === 1 ? 1.004 : 0.997), t, this.stepLen * 16, 0.028, 900, false, 0.6);
        });
      }
      // Bass
      if (s % 4 === 0 || (hot && s % 2 === 0)) {
        this.voice('sawtooth', NOTE(chord[0] - 24), t, this.stepLen * 1.8, 0.15, hot ? 520 : 300);
      }
      // Arpeggio
      if (hot || s % 2 === 0) {
        const n = chord[ARP[s]] + (s >= 8 ? 12 : 0) + 12;
        this.voice('triangle', NOTE(n), t, this.stepLen * 1.6, hot ? 0.07 : 0.045, 2600, true);
      }
      if (hot) {
        if (s % 4 === 0) this.drum(t, 'kick');
        if (s % 2 === 1) this.drum(t, 'hat');
      } else if (s % 8 === 0) {
        this.drum(t, 'kick');
      }

      this.step++;
      this.nextTime += this.stepLen;
    }
  }

  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    const a = getAudio();
    const bus = this.bus;
    this.bus = null;
    if (a && bus) {
      bus.gain.cancelScheduledValues(a.ctx.currentTime);
      bus.gain.setTargetAtTime(0.0001, a.ctx.currentTime, 0.15);
      const osc = this.engineOsc;
      window.setTimeout(() => {
        try { osc?.stop(); } catch { /* already stopped */ }
        bus.disconnect();
      }, 900);
    }
    this.engineOsc = null;
  }
}
