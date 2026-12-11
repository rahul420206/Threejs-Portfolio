import { useCallback } from 'react';

// One shared AudioContext for the whole app (browsers cap how many contexts a page may create, so
// never make one per sound), with a small mixing desk:
//
//   effects  -> sfx bus ----\
//   music    -> music bus -> duck --> master (volume, mute) -> safety limiter -> speakers
//   dialogue -> dialogue bus ---/            (getAudio().out, used by the voice player)
//
// The dialogue bus also feeds a side-chain envelope follower that ducks the music while anyone speaks,
// with no polling: it is an audio-rate control signal patched into the duck gain.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let duckManual: GainNode | null = null;
let duckAuto: GainNode | null = null;
let duckDepth: GainNode | null = null;
let dialog: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;

const MASTER_TRIM = 0.6; // the site's long-standing master level
const MUSIC_TRIM = 0.5; // music sits under effects and dialogue (files are mastered to about -16 LUFS)
const DUCK_DEPTH = 0.55; // dialogue pulls the music down by about 7 dB
// Chrome/Safari/Firefox add automatic make-up gain to a DynamicsCompressorNode; this undoes it so the
// limiter only ever turns peaks down (measured in headless Chrome for the settings below).
const LIMITER_MAKEUP_COMP = 0.8937;

// ---------------------------------------------------------------------------
// Volume settings (0..1 each), persisted, applied live
// ---------------------------------------------------------------------------
export type Volumes = { master: number; music: number; sfx: number };
const VOL_KEY = 'rm-perihelion-volume';
const DEFAULT_VOLUMES: Volumes = { master: 1, music: 1, sfx: 1 };
const clamp01 = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const readVolumes = (): Volumes => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(VOL_KEY) : null;
    const v = raw ? JSON.parse(raw) : {};
    return { master: clamp01(v.master, 1), music: clamp01(v.music, 1), sfx: clamp01(v.sfx, 1) };
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
};
let volumes: Volumes = readVolumes();
const listeners = new Set<(v: Volumes) => void>();
// Sliders are linear to the eye; loudness isn't. A square law gives an even-feeling taper.
const taper = (v: number) => v * v;

const applyVolumes = (smooth = 0.05) => {
  if (!ctx || !master || !sfxBus || !musicBus) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(muted ? 0 : MASTER_TRIM * taper(volumes.master), t, smooth);
  sfxBus.gain.setTargetAtTime(taper(volumes.sfx), t, smooth);
  musicBus.gain.setTargetAtTime(MUSIC_TRIM * taper(volumes.music), t, smooth);
};

export const getVolumes = (): Volumes => ({ ...volumes });
export const setVolumes = (v: Partial<Volumes>) => {
  volumes = { master: clamp01(v.master, volumes.master), music: clamp01(v.music, volumes.music), sfx: clamp01(v.sfx, volumes.sfx) };
  try { localStorage.setItem(VOL_KEY, JSON.stringify(volumes)); } catch { /* storage unavailable */ }
  applyVolumes();
  listeners.forEach(fn => fn(getVolumes()));
};
/** Subscribe to volume changes (for settings sliders); returns an unsubscribe function. */
export const onVolumesChange = (fn: (v: Volumes) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Music ducking by hand (cutscenes, the voice player). Automatic ducking under dialogue happens anyway. */
export const duckMusic = (on: boolean) => {
  if (!ctx || !duckManual || !duckDepth) return;
  const t = ctx.currentTime;
  duckManual.gain.setTargetAtTime(on ? 1 - DUCK_DEPTH : 1, t, on ? 0.12 : 0.45);
  // while ducked by hand, the side-chain stands down so the two never stack
  duckDepth.gain.setTargetAtTime(on ? 0 : DUCK_DEPTH, t, 0.1);
};

const buildGraph = (ac: AudioContext) => {
  master = ac.createGain();
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 1;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  const makeup = ac.createGain();
  makeup.gain.value = LIMITER_MAKEUP_COMP;
  master.connect(limiter).connect(makeup).connect(ac.destination);

  sfxBus = ac.createGain();
  sfxBus.connect(master);
  dialog = ac.createGain();
  dialog.connect(master);
  musicBus = ac.createGain();
  duckManual = ac.createGain();
  duckAuto = ac.createGain();
  musicBus.connect(duckManual).connect(duckAuto).connect(master);

  // Side-chain: |dialogue| -> 0.7 Hz low-pass (an envelope: ~0.2 s to duck, holds ~0.7 s through pauses) -> saturating map -> -depth into duckAuto.gain
  const rect = ac.createWaveShaper();
  const rc = new Float32Array(1025);
  for (let i = 0; i < rc.length; i++) rc[i] = Math.abs(i / 512 - 1);
  rect.curve = rc;
  const env = ac.createBiquadFilter();
  env.type = 'lowpass';
  env.frequency.value = 0.7;
  env.Q.value = 0.5;
  const shape = ac.createWaveShaper();
  const sc = new Float32Array(2049);
  for (let i = 0; i < sc.length; i++) { const x = i / 1024 - 1; sc[i] = -Math.min(1, Math.max(0, x * 60)); }
  shape.curve = sc;
  duckDepth = ac.createGain();
  duckDepth.gain.value = DUCK_DEPTH;
  dialog.connect(rect).connect(env).connect(shape).connect(duckDepth).connect(duckAuto.gain);
  applyVolumes(0.001);
};

const getCtx = () => {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: 'interactive' }) as AudioContext;
      buildGraph(ctx);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => { /* needs a gesture */ });
    return ctx;
  } catch {
    return null;
  }
};

// Mobile Safari (and Chrome's autoplay policy) only start audio inside a user gesture: on the first
// touch/click/key, resume the context and play one silent sample, then stop listening.
if (typeof window !== 'undefined') {
  const evts = ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'keydown'] as const;
  const unlock = () => {
    const ac = getCtx();
    if (!ac) return;
    try {
      const s = ac.createBufferSource();
      s.buffer = ac.createBuffer(1, 1, ac.sampleRate);
      s.connect(ac.destination);
      s.start(0);
    } catch { /* ignore */ }
    const done = () => { if (ac.state === 'running') evts.forEach(e => window.removeEventListener(e, unlock, true)); };
    if (ac.state === 'running') done(); else ac.resume().then(done, () => { /* next gesture */ });
  };
  evts.forEach(e => window.addEventListener(e, unlock, { capture: true, passive: true }));
}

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
  if (!ac || !sfxBus || muted) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain);
  gain.connect(sfxBus);
  osc.start(t);
  osc.stop(t + duration);
};

// Filtered white noise burst — the body of every explosion
export const noise = (duration: number, volume: number, cutoff: number) => {
  const ac = getCtx();
  if (!ac || !sfxBus || muted) return;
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
  gain.connect(sfxBus);
  src.start(t);
  src.stop(t + duration);
};

// Band-passed noise whose centre frequency sweeps: wind rush, engines spooling up or down
export const sweep = (duration: number, volume: number, from: number, to: number, q = 0.8, delay = 0) => {
  const ac = getCtx();
  if (!ac || !sfxBus || muted) return;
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
  gain.connect(sfxBus);
  src.start(t);
  src.stop(t + duration + 0.05);
};

// The opening asteroid: a huge boulder tumbling out of deep space, straight at you.
//  - mass: a deep, slightly beating bass drone that is there from the start and grows with the rock's
//    size on screen, its pitch creeping up as it closes in
//  - the whoosh: a soft, low rush of noise that swells in the last few metres
//  - the pass: a heavy "whoomph" with the pitch dropping away behind you, the way films do it
// (No crackly "grinding" layer: its tiny filtered clicks came out sounding like chirping.)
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
export const flyby = () => {
  const ac = getCtx();
  if (!ac || !sfxBus) return null;
  const t0 = ac.currentTime;
  const out = ac.createGain();
  out.gain.value = 1;
  const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
  if (pan) out.connect(pan).connect(sfxBus); else out.connect(sfxBus);
  const rv = getReverb(ac);
  if (rv) { const send = ac.createGain(); send.gain.value = 0.35; out.connect(send); send.connect(rv); }

  // Mass: two detuned saws and a sine an octave down, through a lowpass that opens as it nears
  const massLp = ac.createBiquadFilter();
  massLp.type = 'lowpass';
  massLp.Q.value = 0.9;
  massLp.frequency.value = 90;
  const mass = ac.createGain();
  mass.gain.value = 0;
  massLp.connect(mass).connect(out);
  const oscs = [['sawtooth', 1], ['sawtooth', 1.007], ['sine', 0.5]].map(([type, mul]) => {
    const o = ac.createOscillator();
    o.type = type as OscillatorType;
    o.frequency.value = 34 * (mul as number);
    const g = ac.createGain();
    g.gain.value = type === 'sine' ? 1.0 : 0.35;
    o.connect(g).connect(massLp);
    o.start(t0);
    return { o, mul: mul as number };
  });

  // Weight: deep brown-noise roar
  const roar = ac.createBufferSource();
  roar.buffer = getBrown(ac);
  roar.loop = true;
  const roarLp = ac.createBiquadFilter();
  roarLp.type = 'lowpass';
  roarLp.frequency.value = 160;
  const roarG = ac.createGain();
  roarG.gain.value = 0;
  roar.connect(roarLp).connect(roarG).connect(out);
  roar.start(t0, Math.random() * 2);

  const sources: AudioScheduledSourceNode[] = [...oscs.map(x => x.o), roar];
  let done = false;
  return {
    /** dist: how far away it is; closing: speed towards the camera; x: -1 (left) .. 1 (right) */
    update(dist: number, closing: number, x: number) {
      if (done) return;
      const t = ac.currentTime;
      const size = Math.min(1, 4 / Math.max(0.5, dist)); // how big it looks
      const near = 1 / (1 + (dist / 3.5) ** 2); // the last few metres
      const rush = Math.min(1, Math.max(0, closing) / 12);
      mass.gain.setTargetAtTime(0.05 + 0.3 * Math.pow(size, 0.8), t, 0.12);
      massLp.frequency.setTargetAtTime(90 + 330 * size + 200 * near, t, 0.12);
      for (const { o, mul } of oscs) o.frequency.setTargetAtTime((34 + 12 * size + 6 * near * rush) * mul, t, 0.2);
      roarG.gain.setTargetAtTime(0.5 * near * (0.6 + 0.4 * rush), t, 0.08);
      roarLp.frequency.setTargetAtTime(160 + 500 * near, t, 0.08);
      pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, x)), t, 0.05);
    },
    /** It went past (thump: the big pass-by "whoomph"), or was destroyed: the sound falls away */
    pass(fade = 0.9, thump = fade > 0.6) {
      if (done) return;
      done = true;
      const t = ac.currentTime;
      for (const { o, mul } of oscs) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(24 * mul, t + fade); }
      massLp.frequency.setTargetAtTime(70, t, fade / 3);
      roarLp.frequency.setTargetAtTime(90, t, fade / 3);
      out.gain.setTargetAtTime(0, t + (thump ? 0.15 : 0), fade / 4);
      if (thump) {
        // The pass-by: a low swept thump and a dark rush falling away behind you
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(95, t);
        o.frequency.exponentialRampToValueAtTime(26, t + 0.9);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
        o.connect(g).connect(pan ?? sfxBus);
        if (rv) g.connect(rv);
        o.start(t);
        o.stop(t + 1.05);
        sweep(1.0, 0.16, 700, 90, 0.7);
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
  if (reverb || !sfxBus) return reverb;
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
  wet.connect(sfxBus);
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
  if (!ac || !sfxBus || (!list?.length && !opts.buffer)) return false;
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
  g.connect(sfxBus);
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
  applyVolumes(0.03);
};
export const isMuted = () => muted;

// Shared context + buses, for anything that needs more than a one-shot blip.
// `out` is the dialogue bus (the voice player uses it); effects go to `sfx`, music to `music`.
export const getAudio = () => {
  const ac = getCtx();
  return ac && dialog && sfxBus && musicBus
    ? { ctx: ac, out: dialog, sfx: sfxBus, music: musicBus, noise: getNoise(ac), reverb: getReverb(ac) }
    : null;
};

// Fetch + decode an audio file once (cached). Resolves to null if it's missing or undecodable.
const fileCache = new Map<string, Promise<AudioBuffer | null>>();
const decoded = new Map<string, AudioBuffer>();
export const loadBuffer = (url: string): Promise<AudioBuffer | null> => {
  let p = fileCache.get(url);
  if (!p) {
    const ac = getCtx();
    if (!ac) return Promise.resolve(null);
    p = fetch(url)
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then(data => ac.decodeAudioData(data))
      .then(buf => { decoded.set(url, buf); return buf; })
      .catch(() => { fileCache.delete(url); return null; });
    fileCache.set(url, p);
  }
  return p;
};
/** The decoded buffer if it has finished loading, else null (never waits). */
export const getBuffer = (url: string) => decoded.get(url) ?? null;

// Kept for existing components
export const useSound = () => {
  const playHover = useCallback(() => sfx.hover(), []);
  const playClick = useCallback(() => sfx.click(), []);
  return { playHover, playClick };
};
