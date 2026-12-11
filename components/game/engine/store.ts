import type { Difficulty, LeaderEntry } from './upgrades';

export type Phase = 'title' | 'playing' | 'paused' | 'map' | 'cutscene' | 'hangar' | 'failed' | 'victory';
export type Speaker = 'HALE' | 'JUNO' | 'DAX' | 'VOSS';

export interface Banner { id: number; title: string; sub?: string; tone: 'info' | 'warn' | 'good' }
export interface Comms { id: number; speaker: Speaker; text: string }
export interface Objective { title: string; count?: string; progress?: number; timer?: number; bar?: { label: string; value: number; tone: 'good' | 'warn' | 'boss' }; bars?: { label: string; sub?: string; value: number; tone: 'good' | 'warn' | 'boss' }[] }
// Map contents, in metres from the player (x east, z north). A 'route' blip carries the target's path in `pts`.
export interface MapBlip { x: number; z: number; kind: 'player' | 'enemy' | 'ally' | 'station' | 'capital' | 'objective' | 'crystal' | 'voss' | 'belt' | 'target' | 'route' | 'mine'; heading?: number; r?: number; label?: string; color?: string; pts?: [number, number][] }
export interface PlayerShipInfo { id: string; name: string; role: string; blurb: string; stats: { speed: number; agility: number; armor: number; firepower: number } }
export interface RunResult { score: number; time: number; kills: number; accuracy: number; damage: number; skills: number; rank: string }

// Everything the React HUD needs. The engine patches this snapshot a few times a second;
// per-frame things (radar, target brackets, lead pip) are drawn by the engine on its own canvas.
export interface Snapshot {
  phase: Phase;
  ready: boolean;
  arriving: boolean;
  touch: boolean;
  pad: boolean;
  act: number;
  actTitle: string;
  objective: Objective | null;
  comms: Comms | null;
  banner: Banner | null;
  hull: number; // 0..100
  shield: number; // 0..100
  heat: number; // 0..100
  overheated: boolean;
  boost: number; // 0..100
  speed: number;
  throttle: number; // 0..1
  missiles: number;
  maxMissiles: number;
  flares: number;
  maxFlares: number;
  lock: 'none' | 'locking' | 'locked';
  incoming: boolean;
  jammed: boolean;
  repairing: boolean;
  warning: string | null;
  target: { name: string; hp: number; dist: number; hostile: boolean } | null;
  score: number;
  kills: number;
  skills: string[];
  totalSkills: number;
  difficulty: Difficulty;
  checkpoint: number; // act to continue from (0 = none)
  map: MapBlip[] | null;
  failReason: string;
  result: RunResult | null;
  board: LeaderEntry[];
  boardPlace: number;
  damageTick: number;
  cutscene: { speaker?: Speaker; text?: string; skippable: boolean } | null;
  location: string;
  route: { from: string; to: string } | null; // shown while jumping between locations
  hangarPrompt: boolean;
  shipId: string;
  padlock: boolean;
  mouseAim: boolean; // pointer locked: the mouse is the flight stick
  invertPitch: boolean;
  mouseSens: number; // 1..10 // pull back to dive (the default, as in GTA, is push forward to dive)
  chase: { range: number; danger: number } | null; // how far ahead the target is (0 close, 1 nearly lost)
  // Training at the start of Act I: which control to try now (the game slows down until you do)
  tutorial: { step: number; total: number; title: string; keys: string[]; hint: string } | null;
  // Act IV's race: your place, rings, distance to the gate, and the start countdown
  race: { place: 1 | 2; ring: number; rings: number; toGate: number; gap: number; countdown: number | null; burst: boolean } | null;
  dying: boolean;
  lockWarn: boolean; // an enemy is locking a missile on you
  lockHold: boolean; // you're holding the missile lock
  falling: boolean; // the lieutenants are pulling away
  hudFlash: { key: 'missiles' | 'flares' | 'boost' | 'guns'; at: number } | null; // a HUD row to blink // shot down: the wreck is breaking up (before the failure screen)
}

export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private state: T) {}

  get = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  set(patch: Partial<T>) {
    let changed = false;
    for (const k in patch) {
      if (patch[k] !== (this.state as any)[k]) { changed = true; break; }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }
}
