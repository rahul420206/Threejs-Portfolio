import { getAudio } from '../../../utils/sound';
import { VOICE_ID } from './story';

// Voice-overs: every line of dialogue is a recorded file in /voice (performed with the Chatterbox
// open-source TTS model in voices cloned from Kokoro; see public/voice/CREDITS.txt). In flight they play through a cockpit radio filter with a squelch click;
// in cutscenes the filter is lighter. level() drives the talking portraits.

const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<void>>();
let current: { src: AudioBufferSourceNode; analyser: AnalyserNode; gain: GainNode } | null = null;
let wave: Uint8Array | null = null;
const curves = new Map<number, Float32Array>();

const load = (id: string) => {
  const a = getAudio();
  if (!a || buffers.has(id) || loading.has(id)) return;
  loading.set(id, fetch(`/voice/${id}.m4a`)
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then(b => a.ctx.decodeAudioData(b))
    .then(buf => { buffers.set(id, buf); })
    .catch(() => { /* missing or undecodable: the subtitle still shows */ }));
};

// Soft clipping for the radio crunch
const driveCurve = (amount: number) => {
  const key = Math.round(amount * 10);
  let c = curves.get(key);
  if (!c) {
    const k = amount * 6;
    c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    curves.set(key, c);
  }
  return c;
};

// The click and hiss of a radio key-up
const squelch = (at: number, volume: number) => {
  const a = getAudio();
  if (!a) return;
  const src = a.ctx.createBufferSource();
  src.buffer = a.noise;
  const f = a.ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 2600;
  f.Q.value = 0.8;
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
  src.connect(f); f.connect(g); g.connect(a.out);
  src.start(at, Math.random());
  src.stop(at + 0.1);
};

export const voice = {
  preload() { for (const id of new Set(VOICE_ID.values())) load(id); },

  // Plays the recorded line for this text (radio 0 = clean, 1 = cockpit radio).
  // Returns how long it lasts in seconds, or 0 if there's no recording loaded.
  play(text: string, radio: number): number {
    const id = VOICE_ID.get(text);
    const a = getAudio();
    if (!id || !a) return 0;
    const buf = buffers.get(id);
    if (!buf) { load(id); return 0; }
    this.stop();
    const ctx = a.ctx;
    const t = ctx.currentTime + (radio > 0.5 ? 0.07 : 0.02);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90 + radio * 260;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 10000 - radio * 6600;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 1900;
    presence.Q.value = 0.9;
    presence.gain.value = 2 + radio * 4;
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(radio * 0.8) as Float32Array<ArrayBuffer>;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.15;
    const gain = ctx.createGain();
    gain.gain.value = 1.15;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(hp); hp.connect(lp); lp.connect(presence); presence.connect(drive); drive.connect(comp); comp.connect(gain);
    gain.connect(a.out);
    gain.connect(analyser);
    src.start(t);
    if (radio > 0.5) { squelch(t - 0.06, 0.05); squelch(t + buf.duration + 0.02, 0.035); }
    const entry = { src, analyser, gain };
    current = entry;
    src.onended = () => { if (current === entry) current = null; };
    return buf.duration + (radio > 0.5 ? 0.15 : 0.04);
  },

  stop() {
    if (!current) return;
    const c = current;
    current = null;
    try { c.gain.gain.setTargetAtTime(0, c.src.context.currentTime, 0.02); c.src.stop(c.src.context.currentTime + 0.08); } catch { /* already stopped */ }
  },

  // 0..1 loudness of the line being spoken (for lip sync)
  level(): number {
    if (!current) return 0;
    const an = current.analyser;
    if (!wave || wave.length !== an.fftSize) wave = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(wave as Uint8Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < wave.length; i++) { const v = (wave[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / wave.length) * 5);
  },
};
