import { useCallback } from 'react';

// Synthesized sounds (no audio assets). One shared AudioContext for the whole app —
// browsers cap how many contexts a page may create, so never make one per sound.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;

const getCtx = () => {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC() as AudioContext;
      master = ctx.createGain();
      master.gain.value = 0.6;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch {
    return null;
  }
};

const getNoise = (ac: AudioContext) => {
  if (!noiseBuffer) {
    noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
};

// A single oscillator "blip" with a frequency sweep and an exponential fade
export const tone = (
  type: OscillatorType,
  from: number,
  to: number,
  duration: number,
  volume: number,
  delay = 0
) => {
  const ac = getCtx();
  if (!ac || !master || muted) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start(t);
  osc.stop(t + duration);
};

// Filtered white noise burst — the body of every explosion
export const noise = (duration: number, volume: number, cutoff: number) => {
  const ac = getCtx();
  if (!ac || !master || muted) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = getNoise(ac);
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, t);
  filter.frequency.exponentialRampToValueAtTime(80, t + duration);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start(t);
  src.stop(t + duration);
};

// Band-passed noise whose centre frequency sweeps: wind rush, engines spooling up or down
export const sweep = (duration: number, volume: number, from: number, to: number, q = 0.8, delay = 0) => {
  const ac = getCtx();
  if (!ac || !master || muted) return;
  const t = ac.currentTime + delay;
  const src = ac.createBufferSource();
  src.buffer = getNoise(ac);
  src.loop = true;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + duration);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + duration * 0.7);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start(t);
  src.stop(t + duration + 0.05);
};

// ---------------------------------------------------------------------------
// Recorded effects: Kenney "Sci-fi Sounds" (CC0), AAC in public/sounds. They load after the first
// click or key press (browsers only allow audio after a gesture anyway); until then, or if a file
// can't be decoded, callers fall back to the synthesized versions.
// ---------------------------------------------------------------------------
const SAMPLE_FILES = {
  laser: ['laserSmall_000', 'laserSmall_001', 'laserSmall_002'],
  laserHeavy: ['laserLarge_000'],
  enemyLaser: ['laserRetro_000', 'laserRetro_001'],
  crunch: ['explosionCrunch_000', 'explosionCrunch_001', 'explosionCrunch_002', 'explosionCrunch_003'],
  boom: ['lowFrequency_explosion_000', 'lowFrequency_explosion_001'],
  impact: ['impactMetal_000', 'impactMetal_001'],
  shield: ['forceField_000'],
  thruster: ['thrusterFire_000'],
} as const;
export type SampleName = keyof typeof SAMPLE_FILES;
const buffers: Partial<Record<SampleName, AudioBuffer[]>> = {};
let samplesRequested = false;

export const loadSamples = () => {
  if (samplesRequested) return;
  const ac = getCtx();
  if (!ac) return;
  samplesRequested = true;
  (Object.keys(SAMPLE_FILES) as SampleName[]).forEach(name => {
    SAMPLE_FILES[name].forEach(file => {
      fetch(`/sounds/${file}.m4a`)
        .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then(data => ac.decodeAudioData(data))
        .then(buf => { (buffers[name] ??= []).push(buf); })
        .catch(() => { /* keep the synth fallback */ });
    });
  });
};
if (typeof window !== 'undefined') {
  const kick = () => { loadSamples(); window.removeEventListener('pointerdown', kick); window.removeEventListener('keydown', kick); };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
}

/** Plays a recorded effect (random variant, slight pitch variation). Returns false if it isn't loaded. */
export const playSample = (name: SampleName, opts: { volume?: number; rate?: number; jitter?: number; duration?: number; delay?: number } = {}) => {
  const ac = getCtx();
  const list = buffers[name];
  if (!ac || !master || !list?.length) return false;
  if (muted) return true;
  const { volume = 0.5, rate = 1, jitter = 0.06, duration, delay = 0 } = opts;
  const t = ac.currentTime + delay;
  const src = ac.createBufferSource();
  src.buffer = list[Math.floor(Math.random() * list.length)];
  src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  const g = ac.createGain();
  g.gain.setValueAtTime(volume, t);
  if (duration) {
    g.gain.setValueAtTime(volume, t + duration * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  }
  src.connect(g);
  g.connect(master);
  src.start(t);
  if (duration) src.stop(t + duration + 0.05);
  return true;
};

export const sfx = {
  hover: () => tone('sine', 400, 600, 0.1, 0.05),
  click: () => tone('triangle', 300, 100, 0.15, 0.1),
  laser: () => tone('square', 1400 + Math.random() * 200, 140, 0.12, 0.05),
  // size: 1 (small) .. 3 (big) — bigger rocks boom lower and longer
  explosion: (size = 2) => {
    if (playSample('crunch', { volume: 0.5 + size * 0.08, rate: 1.15 - size * 0.1 })) {
      playSample('boom', { volume: 0.25 + size * 0.1, rate: 1.2 - size * 0.12 });
      return;
    }
    noise(0.25 + size * 0.15, 0.35, 1800 + size * 400);
    tone('sine', 140 - size * 20, 30, 0.3 + size * 0.1, 0.4);
  },
  hit: () => {
    noise(0.6, 0.5, 900);
    tone('sawtooth', 180, 40, 0.5, 0.2);
  },
  collect: () => {
    tone('sine', 660, 660, 0.12, 0.12);
    tone('sine', 880, 880, 0.12, 0.12, 0.08);
    tone('sine', 1320, 1320, 0.25, 0.12, 0.16);
  },
  wave: () => {
    tone('triangle', 440, 440, 0.15, 0.1);
    tone('triangle', 660, 660, 0.3, 0.1, 0.15);
  },
  gameOver: () => {
    tone('sawtooth', 400, 300, 0.3, 0.1);
    tone('sawtooth', 300, 200, 0.3, 0.1, 0.3);
    tone('sawtooth', 200, 60, 0.8, 0.12, 0.6);
  },
  start: () => {
    tone('sine', 200, 1200, 0.6, 0.12);
    noise(0.8, 0.15, 3000);
  },
  // Hyperspace: spool up, break through (boom), spool down
  warpOut: () => {
    sweep(0.65, 0.16, 220, 3400, 0.9);
    tone('sine', 70, 240, 0.6, 0.07);
  },
  warpBoom: () => {
    tone('sine', 120, 26, 1.0, 0.32);
    noise(0.8, 0.22, 2600);
  },
  warpIn: () => {
    sweep(1.0, 0.11, 3000, 180, 0.8);
  },
};

export const setMuted = (value: boolean) => {
  muted = value;
  // Also silences anything that is already playing (engine hum, music)
  if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 0.6, ctx.currentTime, 0.03);
};
export const isMuted = () => muted;

// Shared context + output bus, for anything that needs more than a one-shot blip
export const getAudio = () => {
  const ac = getCtx();
  return ac && master ? { ctx: ac, out: master, noise: getNoise(ac) } : null;
};

// Kept for existing components
export const useSound = () => {
  const playHover = useCallback(() => sfx.hover(), []);
  const playClick = useCallback(() => sfx.click(), []);
  return { playHover, playClick };
};
