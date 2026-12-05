import type { Difficulty, LeaderEntry, Rarity } from './upgrades';

export type Phase = 'title' | 'playing' | 'paused' | 'over';

export interface UpgradeCard { id: string; name: string; desc: string; level: number; max: number; rarity: Rarity; tag: string }

/** A jump gate on offer, left to right as they appear in space */
export interface RouteCard { kind: string; name: string; blurb: string; css: string; hard: boolean; upgrade: UpgradeCard | null }

/** "Upgrade acquired" card, shown briefly without stopping play */
export interface Toast extends UpgradeCard { key: number; source: string }

export interface Banner {
  id: number;
  title: string;
  sub?: string;
  tone: 'info' | 'warn' | 'good';
}

// Everything the React HUD needs. The 3D side never re-renders React directly:
// it patches this snapshot and the HUD subscribes to it.
export interface Snapshot {
  phase: Phase;
  ready: boolean;
  arriving: boolean;
  score: number;
  mult: number;
  wave: number;
  shield: number; // 0..100
  hull: number; // 0..100
  boost: number; // 0..100
  missiles: number;
  maxMissiles: number;
  rollReady: boolean;
  skills: string[];
  totalSkills: number;
  banner: Banner | null;
  boss: { name: string; hp: number } | null;
  kills: number;
  shots: number;
  hits: number;
  highScore: number;
  isNewHigh: boolean;
  damageTick: number;
  touch: boolean;
  shieldMax: number;
  hullMax: number;
  nova: number; // 0..100
  overdrive: number; // 0..1 remaining
  routes: RouteCard[] | null;
  routeFocus: number; // the gate the ship is lined up with
  routeName: string; // the current sector's route
  toast: Toast | null;
  upgrades: { id: string; name: string; level: number }[];
  difficulty: Difficulty;
  sectorName: string;
  bestCombo: number;
  rank: string;
  board: LeaderEntry[];
  boardPlace: number;
  pad: boolean;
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
