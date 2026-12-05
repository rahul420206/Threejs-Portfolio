// Roguelite upgrades. Nothing ever pauses the game to hand them out:
//  - after each sector, jump gates offer the next route, each carrying a visible upgrade
//    (Hades-style door rewards, flown through Star Fox-style)
//  - elites and bosses drop upgrade cores that apply the moment you fly into them (Risk of Rain-style)

export interface Stats {
  maxShield: number;
  maxHull: number;
  shieldRegen: number; // per second, after a short delay
  hullRegen: number; // per second
  fireRate: number; // multiplier on shots per second
  damage: number; // per bolt
  spread: number; // extra pairs of angled bolts
  pierce: number; // targets a bolt passes through
  maxMissiles: number;
  missileReload: number; // seconds per missile
  magnet: number; // pickup pull radius multiplier
  wingmen: number;
  novaRate: number; // multiplier on nova charge
  boostDrain: number; // energy per second
  rollCooldown: number;
}

export const baseStats = (): Stats => ({
  maxShield: 100,
  maxHull: 100,
  shieldRegen: 16,
  hullRegen: 0,
  fireRate: 1,
  damage: 1,
  spread: 0,
  pierce: 0,
  maxMissiles: 4,
  missileReload: 2.8,
  magnet: 1,
  wingmen: 0,
  novaRate: 1,
  boostDrain: 0.28,
  rollCooldown: 1.3,
});

export type Rarity = 'common' | 'rare' | 'epic';

export interface UpgradeDef {
  id: string;
  name: string;
  desc: string;
  max: number;
  rarity: Rarity;
  tag: 'weapon' | 'defense' | 'utility';
  apply: (s: Stats) => void;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'rapid', name: 'Rapid Cycler', desc: '+20% fire rate', max: 3, rarity: 'common', tag: 'weapon', apply: s => { s.fireRate *= 1.2; } },
  { id: 'plasma', name: 'Plasma Rounds', desc: '+35% bolt damage', max: 3, rarity: 'common', tag: 'weapon', apply: s => { s.damage *= 1.35; } },
  { id: 'spread', name: 'Spread Cannons', desc: '+2 angled bolts per volley', max: 2, rarity: 'rare', tag: 'weapon', apply: s => { s.spread += 1; } },
  { id: 'pierce', name: 'Phase Bolts', desc: 'Bolts punch through +1 target', max: 2, rarity: 'rare', tag: 'weapon', apply: s => { s.pierce += 1; } },
  { id: 'racks', name: 'Missile Racks', desc: '+2 missile capacity', max: 2, rarity: 'common', tag: 'weapon', apply: s => { s.maxMissiles += 2; } },
  { id: 'reload', name: 'Auto-Loader', desc: 'Missiles reload 35% faster', max: 2, rarity: 'common', tag: 'weapon', apply: s => { s.missileReload *= 0.65; } },
  { id: 'wingman', name: 'Wingman Drone', desc: 'An escort drone fires at the nearest enemy', max: 2, rarity: 'epic', tag: 'weapon', apply: s => { s.wingmen += 1; } },
  { id: 'capacitor', name: 'Shield Capacitor', desc: '+30 max shield, faster recharge', max: 3, rarity: 'common', tag: 'defense', apply: s => { s.maxShield += 30; s.shieldRegen *= 1.25; } },
  { id: 'plating', name: 'Reinforced Hull', desc: '+30 max hull, fully repaired', max: 3, rarity: 'common', tag: 'defense', apply: s => { s.maxHull += 30; } },
  { id: 'nanites', name: 'Nanite Swarm', desc: 'Hull slowly repairs itself', max: 2, rarity: 'rare', tag: 'defense', apply: s => { s.hullRegen += 1.2; } },
  { id: 'gyro', name: 'Gyro Thrusters', desc: 'Barrel roll recharges 40% faster', max: 2, rarity: 'common', tag: 'defense', apply: s => { s.rollCooldown *= 0.6; } },
  { id: 'magnet', name: 'Tractor Field', desc: 'Pull loot in from much further away', max: 2, rarity: 'common', tag: 'utility', apply: s => { s.magnet *= 1.7; } },
  { id: 'nova', name: 'Nova Core', desc: 'NOVA charges 40% faster', max: 2, rarity: 'rare', tag: 'utility', apply: s => { s.novaRate *= 1.4; } },
  { id: 'afterburner', name: 'Afterburner', desc: 'Boost drains 40% slower', max: 2, rarity: 'common', tag: 'utility', apply: s => { s.boostDrain *= 0.6; } },
];

const WEIGHT: Record<Rarity, number> = { common: 10, rare: 5, epic: 2 };

export function rollChoices(levels: Record<string, number>, count = 3): UpgradeDef[] {
  const pool = UPGRADES.filter(u => (levels[u.id] ?? 0) < u.max);
  const picks: UpgradeDef[] = [];
  while (picks.length < count && pool.length) {
    const total = pool.reduce((s, u) => s + WEIGHT[u.rarity], 0);
    let r = Math.random() * total;
    const i = pool.findIndex(u => (r -= WEIGHT[u.rarity]) <= 0);
    picks.push(pool.splice(Math.max(0, i), 1)[0]);
  }
  return picks;
}

const pickWeighted = <T,>(pool: T[], weight: (t: T) => number) => {
  const total = pool.reduce((s, u) => s + weight(u), 0);
  let r = Math.random() * total;
  const i = pool.findIndex(u => (r -= weight(u)) <= 0);
  return Math.max(0, i);
};

/** One upgrade that isn't maxed out (or null when everything is). `bias` shifts the rarity odds. */
export function rollUpgrade(levels: Record<string, number>, exclude: string[] = [], bias: 'common' | 'any' | 'rare' = 'any'): UpgradeDef | null {
  const pool = UPGRADES.filter(u => (levels[u.id] ?? 0) < u.max && !exclude.includes(u.id));
  if (!pool.length) return null;
  const w: Record<typeof bias, Record<Rarity, number>> = {
    common: { common: 12, rare: 3, epic: 0.5 },
    any: WEIGHT,
    rare: { common: 3, rare: 7, epic: 5 },
  };
  return pool[pickWeighted(pool, u => w[bias][u.rarity])];
}

// ---------------------------------------------------------------------------
// Routes: what the next sector will be. Harder routes pay better (marked with a skull).
// ---------------------------------------------------------------------------
export type RouteKind = 'assault' | 'storm' | 'minefield' | 'elite' | 'salvage' | 'boss';

export const ROUTES: Record<RouteKind, { name: string; blurb: string; color: [number, number, number]; css: string; hard?: boolean; bias: 'common' | 'any' | 'rare' }> = {
  assault: { name: 'Assault', blurb: 'Fighter wings and hunters', color: [0.5, 2.6, 5], css: '#67e8f9', bias: 'any' },
  storm: { name: 'Asteroid Storm', blurb: 'Dense rock field, rich in loot', color: [4.5, 2.4, 0.6], css: '#fbbf24', bias: 'any' },
  minefield: { name: 'Mine Nebula', blurb: 'Mines and Lancer snipers', color: [5, 0.9, 0.9], css: '#f87171', bias: 'rare' },
  elite: { name: 'Elite Hunt', blurb: 'Elites drop upgrade cores', color: [3.4, 1, 6], css: '#c084fc', hard: true, bias: 'rare' },
  salvage: { name: 'Salvage Run', blurb: 'Light resistance, repairs', color: [0.6, 3.6, 1.4], css: '#4ade80', bias: 'common' },
  boss: { name: 'Dreadnought', blurb: 'Capital ship. Cores on kill', color: [6, 1, 0.6], css: '#fb7185', hard: true, bias: 'any' },
};

export interface RouteOption { kind: RouteKind; upgrade: UpgradeDef | null }

export function rollRoutes(nextWave: number, levels: Record<string, number>): RouteOption[] {
  let kinds: RouteKind[];
  if (nextWave % 4 === 0) kinds = ['boss', 'boss'];
  else {
    const pool: RouteKind[] = ['assault', 'storm', 'minefield', 'elite', 'salvage'];
    const weight: Record<RouteKind, number> = { assault: 4, storm: 3, minefield: 3, elite: 2.5, salvage: 2, boss: 0 };
    kinds = [];
    while (kinds.length < 3) kinds.push(pool.splice(pickWeighted(pool, k => weight[k]), 1)[0]);
  }
  const taken: string[] = [];
  return kinds.map(kind => {
    const upgrade = rollUpgrade(levels, taken, ROUTES[kind].bias);
    if (upgrade) taken.push(upgrade.id);
    return { kind, upgrade };
  });
}

export function computeStats(levels: Record<string, number>): Stats {
  const s = baseStats();
  for (const u of UPGRADES) for (let i = 0; i < (levels[u.id] ?? 0); i++) u.apply(s);
  return s;
}

// ---------------------------------------------------------------------------
// Difficulty
// ---------------------------------------------------------------------------
export type Difficulty = 'cadet' | 'pilot' | 'ace';

export const DIFFICULTY: Record<Difficulty, { label: string; hp: number; dmg: number; fire: number; score: number; blurb: string }> = {
  cadet: { label: 'Cadet', hp: 0.75, dmg: 0.6, fire: 0.75, score: 0.75, blurb: 'Forgiving. Learn the ropes.' },
  pilot: { label: 'Pilot', hp: 1, dmg: 1, fire: 1, score: 1, blurb: 'The intended experience.' },
  ace: { label: 'Ace', hp: 1.35, dmg: 1.4, fire: 1.3, score: 1.6, blurb: 'Brutal. Big score multiplier.' },
};

// ---------------------------------------------------------------------------
// Sectors: each has a name and its own colour grade
// ---------------------------------------------------------------------------
export const SECTORS: { name: string; grade: [number, number, number] }[] = [
  { name: 'Outer Belt', grade: [1, 1, 1] },
  { name: 'Violet Drift', grade: [1.06, 0.9, 1.18] },
  { name: 'Ember Reach', grade: [1.2, 0.96, 0.78] },
  { name: 'Dreadnought Lair', grade: [1.12, 0.86, 0.9] },
  { name: 'Cobalt Rift', grade: [0.84, 1.0, 1.22] },
  { name: 'Halo Shoals', grade: [0.95, 1.12, 1.02] },
  { name: 'Ash Corridor', grade: [1.1, 1.02, 0.86] },
  { name: 'The Maw', grade: [1.18, 0.82, 0.96] },
];

export const sectorInfo = (wave: number) => SECTORS[(wave - 1) % SECTORS.length];

// ---------------------------------------------------------------------------
// Rank and leaderboard
// ---------------------------------------------------------------------------
export function rankFor(wave: number, accuracy: number, skills: number, bestCombo: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  const pts = wave * 9 + accuracy * 0.25 + skills * 1.2 + Math.min(40, bestCombo) * 0.5;
  if (pts >= 95) return 'S';
  if (pts >= 70) return 'A';
  if (pts >= 45) return 'B';
  if (pts >= 25) return 'C';
  return 'D';
}

export interface LeaderEntry { score: number; wave: number; difficulty: Difficulty; rank: string; date: string }
const BOARD_KEY = 'rm-perihelion-board';

export function loadBoard(): LeaderEntry[] {
  try { return JSON.parse(localStorage.getItem(BOARD_KEY) || '[]'); } catch { return []; }
}

// Returns the updated board and the index of the new entry (-1 if it didn't place)
export function submitScore(entry: LeaderEntry): { board: LeaderEntry[]; place: number } {
  const board = [...loadBoard(), entry].sort((a, b) => b.score - a.score).slice(0, 5);
  const place = board.indexOf(entry);
  try { localStorage.setItem(BOARD_KEY, JSON.stringify(board)); } catch { /* storage unavailable */ }
  return { board, place };
}
