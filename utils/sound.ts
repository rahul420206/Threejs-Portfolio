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

// The opening asteroid: a huge boulder tumbling out of deep space, straight at you. Built to match
// what you see rather than a generic whoosh (there's no air in space, so no wind):
//  - mass: a deep, slightly beating bass drone that is there from the start and grows with the rock's
//    size on screen, its pitch creeping up as it closes in
//  - grinding: a crackle of crumbling stone that swells and fades as the rock tumbles end over end
//  - weight: a low roar in the last few metres
//  - the pass: a heavy "whoomph" with the pitch dropping away behind you, the way films do it
// All of it is panned with the rock and sent to the site's reverb for scale.
let brownBuf: AudioBuffer | null = null;
const getBrown = (ac: AudioContext) => {
  if (brownBuf) return brownBuf;
  brownBuf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
  const d = brownBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  return brownBuf;
};
let crackleBuf: AudioBuffer | null = null;
const getCrackle = (ac: AudioContext) => {
  if (crackleBuf) return crackleBuf;
  // Sparse little grains of noise, each a few milliseconds long: stone grinding and crumbling
  const sr = ac.sampleRate;
  crackleBuf = ac.createBuffer(1, sr * 3, sr);
  const d = crackleBuf.getChannelData(0);
  const grains = 3 * 650;
  for (let g = 0; g < grains; g++) {
    const at = Math.floor(Math.random() * (d.length - sr * 0.01));
    const len = Math.floor(sr * (0.002 + Math.random() * 0.006));
    const amp = 0.3 + 0.7 * Math.pow(Math.random(), 2);
    for (let i = 0; i < len; i++) d[at + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (len * 0.3));
  }
  let ss = 0;
  for (let i = 0; i < d.length; i++) ss += d[i] * d[i];
  const k = 0.3 / Math.sqrt(ss / d.length); // a steady level, whatever the grains came out as
  for (let i = 0; i < d.length; i++) d[i] *= k;
  return crackleBuf;
};

export const flyby = () => {
  const ac = getCtx();
  if (!ac || !master) return null;
  const t0 = ac.currentTime;
  const out = ac.createGain();
  out.gain.value = 1;
  const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
  if (pan) out.connect(pan).connect(master); else out.connect(master);
  const rv = getReverb(ac);
  if (rv) { const send = ac.createGain(); send.gain.value = 0.35; out.connect(send); send.connect(rv); }

  // Mass: two detuned saws and a sine an octave down, through a lowpass that opens as it nears
  const massLp = ac.createBiquadFilter();
  massLp.type = 'lowpass';
  massLp.Q.value = 1.6;
  massLp.frequency.value = 360;
  const mass = ac.createGain();
  mass.gain.value = 0;
  massLp.connect(mass).connect(out);
  const oscs = [['sawtooth', 1], ['sawtooth', 1.007], ['sine', 0.5]].map(([type, mul]) => {
    const o = ac.createOscillator();
    o.type = type as OscillatorType;
    o.frequency.value = 55 * (mul as number);
    const g = ac.createGain();
    g.gain.value = type === 'sine' ? 0.45 : 0.4;
    o.connect(g).connect(massLp);
    o.start(t0);
    return { o, mul: mul as number };
  });

  // Grinding: the crackle, band-passed, swelling with the tumble
  const grit = ac.createBufferSource();
  grit.buffer = getCrackle(ac);
  grit.loop = true;
  const gritBp = ac.createBiquadFilter();
  gritBp.type = 'bandpass';
  gritBp.Q.value = 0.5;
  gritBp.frequency.value = 500;
  const gritG = ac.createGain();
  gritG.gain.value = 0;
  grit.connect(gritBp).connect(gritG).connect(out);
  grit.start(t0, Math.random() * 2);

  // Weight: deep brown-noise roar
  const roar = ac.createBufferSource();
  roar.buffer = getBrown(ac);
  roar.loop = true;
  const roarLp = ac.createBiquadFilter();
  roarLp.type = 'lowpass';
  roarLp.frequency.value = 300;
  const roarG = ac.createGain();
  roarG.gain.value = 0;
  roar.connect(roarLp).connect(roarG).connect(out);
  roar.start(t0, Math.random() * 2);

  const sources: AudioScheduledSourceNode[] = [...oscs.map(x => x.o), grit, roar];
  let done = false;
  return {
    /** dist: how far away it is; closing: speed towards the camera; x: -1 (left) .. 1 (right);
     *  tumble: the rock's rotation (radians), so the grinding swells as it turns over */
    update(dist: number, closing: number, x: number, tumble = 0) {
      if (done) return;
      const t = ac.currentTime;
      const size = Math.min(1, 4 / Math.max(0.5, dist)); // how big it looks
      const near = 1 / (1 + (dist / 3.5) ** 2); // the last few metres
      const rush = Math.min(1, Math.max(0, closing) / 12);
      const roll = 0.55 + 0.45 * Math.abs(Math.sin(tumble));
      mass.gain.setTargetAtTime(0.06 + 0.26 * Math.pow(size, 0.8), t, 0.12);
      massLp.frequency.setTargetAtTime(360 + 800 * size + 400 * near, t, 0.12);
      for (const { o, mul } of oscs) o.frequency.setTargetAtTime((55 + 14 * size + 8 * near * rush) * mul, t, 0.2);
      gritG.gain.setTargetAtTime((0.32 + 0.9 * Math.pow(size, 1.1)) * roll, t, 0.08);
      gritBp.frequency.setTargetAtTime(500 + 1300 * size, t, 0.1);
      roarG.gain.setTargetAtTime(0.04 * size + 0.45 * near * (0.6 + 0.4 * rush), t, 0.08);
      roarLp.frequency.setTargetAtTime(300 + 1200 * near, t, 0.08);
      pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, x)), t, 0.05);
    },
    /** It went past (thump: the big pass-by "whoomph"), or was destroyed: the sound falls away */
    pass(fade = 0.9, thump = fade > 0.6) {
      if (done) return;
      done = true;
      const t = ac.currentTime;
      for (const { o, mul } of oscs) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(36 * mul, t + fade); }
      massLp.frequency.setTargetAtTime(70, t, fade / 3);
      roarLp.frequency.setTargetAtTime(90, t, fade / 3);
      out.gain.setTargetAtTime(0, t + (thump ? 0.15 : 0), fade / 4);
      if (thump) {
        // The pass-by: a low swept thump and a dark rush falling away behind you
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(130, t);
        o.frequency.exponentialRampToValueAtTime(38, t + 0.9);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
        o.connect(g).connect(pan ?? master);
        if (rv) g.connect(rv);
        o.start(t);
        o.stop(t + 1.05);
        sweep(1.1, 0.22, 1400, 160, 0.7);
      }
      for (const s of sources) s.stop(t + fade + 0.6);
    },
  };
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
  smash: ['asteroid_smash'],
  deepBoom: ['boom_deep_1', 'boom_deep_2'],
  rockHit: ['impactMining_000', 'impactMining_001', 'impactMining_002', 'impactMining_003'],
  thud: ['impactPunch_heavy_000', 'impactPunch_heavy_001'],
  pebble: ['footstep_concrete_000', 'footstep_concrete_002'],
} as const;
// Optional override: put your own public/sounds/asteroid-break.mp3 (e.g. from Pixabay) and it's used for shattered asteroids
const CUSTOM_ROCK = 'asteroid-break.mp3';
let customRock: AudioBuffer | null = null;
export type SampleName = keyof typeof SAMPLE_FILES;

// A small generated room reverb, so effects ring out and fade instead of stopping dead
let reverb: ConvolverNode | null = null;
const getReverb = (ac: AudioContext) => {
  if (reverb || !master) return reverb;
  const len = Math.floor(ac.sampleRate * 2.2);
  const ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  reverb = ac.createConvolver();
  reverb.buffer = ir;
  const wet = ac.createGain();
  wet.gain.value = 0.55;
  reverb.connect(wet);
  wet.connect(master);
  return reverb;
};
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
  fetch(`/sounds/${CUSTOM_ROCK}`)
    .then(r => (r.ok && (r.headers.get('content-type') || '').includes('audio') ? r.arrayBuffer() : Promise.reject(new Error('none'))))
    .then(data => ac.decodeAudioData(data))
    .then(buf => { customRock = buf; })
    .catch(() => { /* no custom sound: use the layered one */ });
};
if (typeof window !== 'undefined') {
  const kick = () => { loadSamples(); window.removeEventListener('pointerdown', kick); window.removeEventListener('keydown', kick); };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
}

/** Plays a recorded effect (random variant, slight pitch variation). Returns false if it isn't loaded. */
export const playSample = (name: SampleName, opts: { volume?: number; rate?: number; jitter?: number; duration?: number; delay?: number; reverb?: number; buffer?: AudioBuffer } = {}) => {
  const ac = getCtx();
  const list = buffers[name];
  if (!ac || !master || (!list?.length && !opts.buffer)) return false;
  if (muted) return true;
  const { volume = 0.5, rate = 1, jitter = 0.06, duration, delay = 0 } = opts;
  const t = ac.currentTime + delay;
  const src = ac.createBufferSource();
  src.buffer = opts.buffer ?? list![Math.floor(Math.random() * list!.length)];
  src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  const g = ac.createGain();
  g.gain.setValueAtTime(volume, t);
  if (duration) {
    g.gain.setValueAtTime(volume, t + duration * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  }
  src.connect(g);
  g.connect(master);
  if (opts.reverb) {
    const rv = getReverb(ac);
    if (rv) { const send = ac.createGain(); send.gain.value = opts.reverb; g.connect(send); send.connect(rv); }
  }
  src.start(t);
  if (duration) src.stop(t + duration + 0.05);
  return true;
};

// Smashing an asteroid, film-style: a recorded rock explosion with its avalanche of debris
// (Blender Foundation, CC-BY), a deep boom underneath (dklon, CC-BY) and a sub-bass drop you feel
const rockBreak = (size = 2) => {
  if (customRock) { playSample('rockHit', { buffer: customRock, volume: 0.8, jitter: 0.04, reverb: 0.2 }); return true; }
  if (!playSample('smash', { volume: 0.7 + size * 0.05, rate: 1.04 - size * 0.04, jitter: 0.05, reverb: 0.15 })) return false;
  playSample('deepBoom', { volume: 0.45 + size * 0.08, rate: 0.9 - size * 0.05, jitter: 0.04, reverb: 0.25 });
  tone('sine', 72, 26, 1.3 + size * 0.2, 0.22 + size * 0.04);
  return true;
};

export const sfx = {
  hover: () => tone('sine', 400, 600, 0.1, 0.05),
  click: () => tone('triangle', 300, 100, 0.15, 0.1),
  laser: () => tone('square', 1400 + Math.random() * 200, 140, 0.12, 0.05),
  rockBreak: (size = 2) => {
    if (rockBreak(size)) return;
    noise(0.5 + size * 0.15, 0.18, 900 + size * 200);
    tone('sine', 110 - size * 15, 32, 0.5 + size * 0.1, 0.22);
  },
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
