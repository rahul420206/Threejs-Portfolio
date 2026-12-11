import { duckMusic, getAudio } from '../../../utils/sound';

// The score: cinematic tracks by Scott Buckley (CC-BY 4.0, see public/music/CREDITS.txt), cut into
// seamless loops. Each loop file is periodic around its loop points (a short pre-roll and post-roll
// copied from the other end of the loop), so it wraps without a click even if a browser's AAC decoder
// shifts the audio by a few milliseconds.
//
// Nothing is downloaded until a track is asked for (play or prefetch); while one plays, the next likely
// ones are fetched in the background. Only a few decoded tracks are kept in memory (a 100 s stereo track
// is ~35 MB of PCM); the compressed files stay cached so re-decoding is quick.

export type TrackId = 'menu' | 'hangar' | 'chase' | 'battle' | 'race' | 'boss' | 'victory' | 'defeat';

type TrackDef = {
  file: string;
  /** loop points in seconds; absent = one-shot stinger */
  loop?: [number, number];
  /** expected length in seconds, to detect decoder priming offsets */
  duration: number;
  /** trim on top of the files' loudness matching */
  gain: number;
  /** tracks worth fetching while this one plays */
  next: TrackId[];
};

const TRACKS: Record<TrackId, TrackDef> = {
  // "Last and First Light": floaty, Prometheus-like space ambience
  menu: { file: 'menu', loop: [0.5, 98.116667], duration: 98.616667, gain: 1, next: ['hangar', 'chase'] },
  // "Machina": glitchy 80s sci-fi electronic ambience
  hangar: { file: 'hangar', loop: [0.5, 83.697846], duration: 84.197846, gain: 1, next: ['chase', 'menu'] },
  // "Simulacra": high-octane hybrid orchestral chase
  chase: { file: 'chase', loop: [0.5, 87.097982], duration: 87.597982, gain: 1, next: ['battle', 'boss'] },
  // "Terminus": driving heroic action, orchestra + drums + choir
  battle: { file: 'battle', loop: [0.5, 101.5461], duration: 102.0461, gain: 1, next: ['chase', 'boss', 'victory'] },
  // "Legacy": arpeggiated synths + brass, a Tron-style race
  race: { file: 'race', loop: [0.5, 92.138254], duration: 92.638254, gain: 1, next: ['victory', 'chase'] },
  // "Goliath": percussive synths, brass and choir for the big fights
  boss: { file: 'boss', loop: [0.5, 103.166757], duration: 103.666757, gain: 1, next: ['victory', 'defeat'] },
  // the heroic final bars of "The Endurance"
  victory: { file: 'victory', duration: 15.2, gain: 1, next: ['menu'] },
  // the dark brass chord that opens "The Fall"
  defeat: { file: 'defeat', duration: 9.1, gain: 0.95, next: ['menu'] },
};

const URL_OF = (id: TrackId) => `/music/${TRACKS[id].file}.m4a`;
const MAX_DECODED = 3;

// --- loading -------------------------------------------------------------------------------------
const bytes = new Map<TrackId, Promise<ArrayBuffer | null>>();
const buffers = new Map<TrackId, AudioBuffer>();
const decoding = new Map<TrackId, Promise<AudioBuffer | null>>();
const lru: TrackId[] = [];

const fetchBytes = (id: TrackId) => {
  let p = bytes.get(id);
  if (!p) {
    p = fetch(URL_OF(id))
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .catch(() => { bytes.delete(id); return null; });
    bytes.set(id, p);
  }
  return p;
};

const touch = (id: TrackId, keep: Set<TrackId>) => {
  const i = lru.indexOf(id);
  if (i >= 0) lru.splice(i, 1);
  lru.push(id);
  // evict the least recently used decoded tracks that aren't playing
  for (let k = 0; buffers.size > MAX_DECODED && k < lru.length; ) {
    const old = lru[k];
    if (keep.has(old) || old === id) { k++; continue; }
    buffers.delete(old);
    lru.splice(k, 1);
  }
};

const decode = (id: TrackId, keep: Set<TrackId>): Promise<AudioBuffer | null> => {
  const have = buffers.get(id);
  if (have) { touch(id, keep); return Promise.resolve(have); }
  let p = decoding.get(id);
  if (!p) {
    p = fetchBytes(id).then(data => {
      const a = getAudio();
      if (!data || !a) return null;
      // decodeAudioData detaches its input: hand it a copy so the compressed bytes stay cached
      return a.ctx.decodeAudioData(data.slice(0)).catch(() => null);
    }).then(buf => {
      decoding.delete(id);
      if (buf) { buffers.set(id, buf); touch(id, keep); }
      return buf;
    });
    decoding.set(id, p);
  }
  return p;
};

// --- playback ------------------------------------------------------------------------------------
type Voice = {
  id: TrackId;
  src: AudioBufferSourceNode;
  gain: GainNode;
  // the fade in progress, so a new fade can start from wherever this one has got to
  f0: number; f1: number; t0: number; dur: number;
};

const level = (v: Voice, t: number) => {
  if (t <= v.t0) return v.f0;
  if (t >= v.t0 + v.dur) return v.f1;
  return powerCurve(v.f0, v.f1, (t - v.t0) / v.dur);
};
// Equal-power: the *power* follows a smooth S-curve, so a crossfade between two unrelated tracks keeps
// a constant loudness (fade-in = sin, fade-out = cos).
const powerCurve = (from: number, to: number, p: number) => {
  const s = (1 - Math.cos(Math.PI * p)) / 2;
  return Math.sqrt(Math.max(0, from * from + (to * to - from * from) * s));
};

/** Schedule an equal-power fade. Clears all earlier automation (no overlapping-curve errors, works
 *  without cancelAndHoldAtTime) and starts from the level the previous fade had reached. */
const fade = (v: Voice, to: number, dur: number, t: number) => {
  const from = level(v, t);
  const g = v.gain.gain;
  g.cancelScheduledValues(0);
  g.setValueAtTime(from, t);
  const steps = Math.max(2, Math.round(dur * 24));
  for (let i = 1; i <= steps; i++) g.linearRampToValueAtTime(powerCurve(from, to, i / steps), t + (dur * i) / steps);
  Object.assign(v, { f0: from, f1: to, t0: t, dur });
};

export type PlayOptions = {
  /** crossfade length in seconds (default 2; stingers cut in faster) */
  fade?: number;
  /** stingers only: the track to go back to when it ends */
  then?: TrackId;
  /** start this many seconds into the track */
  offset?: number;
};

export class MusicDirector {
  private voices: Voice[] = [];
  private out: GainNode | null = null;
  private muffler: BiquadFilterNode | null = null;
  private want: TrackId | null = null;
  private wantOpts: PlayOptions = {};
  private prefetchTimer: number | null = null;

  /** The track playing (or about to), null when silent. */
  get current(): TrackId | null { return this.want; }

  private bus() {
    const a = getAudio();
    if (!a) return null;
    if (!this.out) {
      this.out = a.ctx.createGain();
      this.muffler = a.ctx.createBiquadFilter();
      this.muffler.type = 'lowpass';
      this.muffler.frequency.value = 22000;
      this.muffler.Q.value = 0.5;
      this.out.connect(this.muffler).connect(a.music);
    }
    return { ctx: a.ctx, out: this.out };
  }

  private playing() { return new Set(this.voices.map(v => v.id)); }

  /** Crossfade to a track (looping), or play a stinger ('victory' / 'defeat') once over a quick fade-out.
   *  Calling it again with the track already playing does nothing, so it is safe to call every frame. */
  play(id: TrackId, opts: PlayOptions = {}) {
    if (this.want === id && (this.voices.some(v => v.id === id) || decoding.has(id))) return;
    this.want = id;
    this.wantOpts = opts;
    decode(id, this.playing()).then(buf => {
      if (!buf || this.want !== id) return; // superseded while loading
      if (this.voices.some(v => v.id === id && v.f1 > 0)) return;
      this.start(id, buf, opts);
    });
  }

  private start(id: TrackId, buf: AudioBuffer, opts: PlayOptions) {
    const b = this.bus();
    if (!b) return;
    const def = TRACKS[id];
    const stinger = !def.loop;
    const t = b.ctx.currentTime + 0.03;
    const xf = Math.max(0.05, opts.fade ?? (stinger ? 0.8 : 2));

    // whatever is playing fades out (stingers cut it quicker) and is then released
    for (const v of this.voices) {
      fade(v, 0, stinger ? Math.min(xf, 1) : xf, t);
      try { v.src.stop(t + xf + 0.1); } catch { /* already stopped */ }
    }

    const src = b.ctx.createBufferSource();
    src.buffer = buf;
    if (def.loop) {
      // If the decoder left encoder priming at the start, the file is longer than expected: shift
      const shift = buf.duration - def.duration;
      const off = shift > 0.004 && shift < 0.12 ? shift : 0;
      src.loop = true;
      src.loopStart = def.loop[0] + off;
      src.loopEnd = Math.min(buf.duration, def.loop[1] + off);
    }
    const gain = b.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(b.out);
    const v: Voice = { id, src, gain, f0: 0, f1: 0, t0: t, dur: 0 };
    fade(v, def.gain, stinger ? 0.05 : xf, t);
    src.start(t, Math.max(0, Math.min(opts.offset ?? 0, buf.duration - 1)));
    this.voices.push(v);
    src.onended = () => {
      try { src.disconnect(); gain.disconnect(); } catch { /* already */ }
      this.voices = this.voices.filter(x => x !== v);
      if (stinger && this.want === id) {
        this.want = null;
        if (opts.then) this.play(opts.then, { fade: 2.5 });
      }
    };
    this.schedulePrefetch(def.next);
  }

  /** Fade everything out. */
  stop(fadeOut = 1.5) {
    this.want = null;
    const a = getAudio();
    if (!a) return;
    const t = a.ctx.currentTime;
    for (const v of this.voices) {
      fade(v, 0, Math.max(0.05, fadeOut), t);
      try { v.src.stop(t + fadeOut + 0.1); } catch { /* already stopped */ }
    }
  }

  /** Download (and, memory permitting, decode) tracks ahead of time. */
  prefetch(...ids: TrackId[]) {
    for (const id of ids) {
      if (buffers.size < MAX_DECODED) decode(id, this.playing());
      else fetchBytes(id);
    }
  }

  private schedulePrefetch(next: TrackId[]) {
    if (this.prefetchTimer !== null) window.clearTimeout(this.prefetchTimer);
    // give the track that just started the bandwidth first
    this.prefetchTimer = window.setTimeout(() => { this.prefetchTimer = null; next.forEach(id => fetchBytes(id)); }, 4000);
  }

  /** Dip the music under dialogue by hand (it also ducks automatically whenever a voice plays). */
  duck(on: boolean) { duckMusic(on); }

  /** Muffle the score (pause menus, the map, underwater-style moments): 0 = clear .. 1 = heavily muffled. */
  muffle(amount: number) {
    const b = this.bus();
    if (!b || !this.muffler) return;
    const a = Math.min(1, Math.max(0, amount));
    this.muffler.frequency.setTargetAtTime(22000 * Math.pow(600 / 22000, a), b.ctx.currentTime, 0.12);
  }
}

/** The game's one music director. */
export const music = new MusicDirector();
export { duckMusic };
