// Browser client for the PERIHELION global leaderboard (netlify/functions/scores.mts, served at /api/scores).
// Every call degrades gracefully: when the function isn't there (plain `npm run dev` has no Netlify runtime, so
// /api/* answers with a 404 or the SPA's index.html), on network errors and after a 6 s timeout, calls resolve
// to `null` / `{ offline: true }` instead of throwing, and the UI falls back to this device's local board.
import { NAME_MAX, NAME_MIN, checkName, type BoardFilter, type Difficulty, type PublicEntry } from '../../netlify/functions/lib/scores-core.mts';
import { loadBoard } from './engine/upgrades';

export { NAME_MAX, NAME_MIN, checkName };
export type { BoardFilter, Difficulty };
export type GlobalEntry = PublicEntry;

const API = '/api/scores';
const TIMEOUT_MS = 6000;
const PILOT_KEY = 'rm-perihelion-pilot';

/** What the game knows at the end of a run (the Victory screen's `result` plus difficulty and ship). */
export interface RunForBoard {
  score: number;
  difficulty: Difficulty;
  rank: string;
  time: number; // seconds
  kills: number;
  accuracy: number; // 0-100
  ship: string; // ship id, e.g. 'striker'
}

export type TopResult =
  | { offline: false; entries: GlobalEntry[]; updated: string | null }
  | { offline: true; error: string };

export type SubmitOk = { place: number | null; difficulty: Difficulty; entry: Omit<GlobalEntry, 'place'> & { place: number | null }; entries: GlobalEntry[] };
export type SubmitError = { error: string; field?: string; status?: number; offline?: true };
export type SubmitResult = SubmitOk | SubmitError;

export const isSubmitError = (r: SubmitResult): r is SubmitError => 'error' in r;

// Once the API has answered "not here" (404 / HTML), don't keep asking for the rest of the session.
let missing = false;

type CallResult = { ok: true; status: number; data: Record<string, unknown> } | { ok: false; offline: true; error: string };

async function call(path: string, init: RequestInit = {}): Promise<CallResult> {
  if (missing) return { ok: false, offline: true, error: 'Global leaderboard is not available on this server' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      signal: ctrl.signal,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    if (res.status === 404 || (!isJson && res.ok)) {
      missing = true; // no function here: a dev server's 404 or its SPA fallback page
      return { ok: false, offline: true, error: 'Global leaderboard is not available on this server' };
    }
    if (!isJson) return { ok: false, offline: true, error: `The leaderboard is unavailable (${res.status})` };
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') return { ok: false, offline: true, error: 'Unexpected answer from the leaderboard' };
    return { ok: true, status: res.status, data };
  } catch (err) {
    const timedOut = (err as Error)?.name === 'AbortError';
    return { ok: false, offline: true, error: timedOut ? 'The leaderboard took too long to answer' : 'Could not reach the leaderboard' };
  } finally {
    clearTimeout(timer);
  }
}

const errorOf = (data: Record<string, unknown>, fallback: string) => (typeof data.error === 'string' && data.error) || fallback;

/**
 * Asks the server for a signed run token. Call it when a campaign starts (don't await it before starting the
 * game) and keep the token for the end of the run. Resolves to null when the leaderboard is unavailable.
 */
export async function startRun(): Promise<string | null> {
  const r = await call(`${API}/start`, { method: 'POST', body: '{}' });
  return r.ok && r.status === 200 && typeof r.data.token === 'string' ? r.data.token : null;
}

/** Posts a finished run. Never throws. `field: 'name'` errors belong next to the name input. */
export async function submitScore(token: string | null | undefined, entry: RunForBoard & { name: string }): Promise<SubmitResult> {
  const name = checkName(entry.name);
  if (name.ok === false) return { error: name.error, field: 'name' };
  if (!token) return { error: 'This run can’t be posted: only full campaigns started while the board is online are ranked', offline: true };
  const r = await call(API, {
    method: 'POST',
    body: JSON.stringify({
      token,
      name: name.name,
      score: Math.round(entry.score),
      difficulty: entry.difficulty,
      rank: entry.rank,
      time: Math.round(entry.time),
      kills: Math.round(entry.kills),
      accuracy: Math.round(entry.accuracy),
      ship: entry.ship,
    }),
  });
  if (r.ok === false) return { error: r.error, offline: true };
  if (r.status === 200 || r.status === 201) {
    const d = r.data as unknown as SubmitOk;
    return { place: typeof d.place === 'number' ? d.place : null, difficulty: d.difficulty, entry: d.entry, entries: Array.isArray(d.entries) ? d.entries : [] };
  }
  return { error: errorOf(r.data, `The leaderboard answered ${r.status}`), status: r.status, ...(typeof r.data.field === 'string' ? { field: r.data.field } : {}) };
}

/** Top scores, best first. `fresh` skips the 15 s browser/CDN cache (e.g. right after posting a score). */
export async function fetchTop(difficulty: BoardFilter = 'all', limit = 20, opts: { fresh?: boolean } = {}): Promise<TopResult> {
  const q = new URLSearchParams({ difficulty, limit: String(limit) });
  if (opts.fresh) q.set('fresh', String(Date.now()));
  const r = await call(`${API}?${q}`);
  if (r.ok === false) return { offline: true, error: r.error };
  if (r.status !== 200 || !Array.isArray(r.data.entries)) return { offline: true, error: errorOf(r.data, `The leaderboard answered ${r.status}`) };
  return { offline: false, entries: r.data.entries as GlobalEntry[], updated: typeof r.data.updated === 'string' ? r.data.updated : null };
}

// ---------------------------------------------------------------------------
// Local fallback and the remembered pilot name
// ---------------------------------------------------------------------------
/** A row the board UI can show, global or local. */
export interface BoardRow {
  key: string;
  place: number;
  name: string;
  score: number;
  difficulty: Difficulty;
  rank: string;
  time?: number;
  ship?: string;
  date?: string;
  local?: boolean;
}

export const toRow = (e: GlobalEntry): BoardRow => ({
  key: e.id, place: e.place, name: e.name, score: e.score, difficulty: e.difficulty, rank: e.rank, time: e.time, ship: e.ship, date: e.date,
});

/** This device's best runs (the local top 5 the game already keeps), in board-row form. */
export function localTop(difficulty: BoardFilter = 'all', limit = 20): BoardRow[] {
  return loadBoard()
    .filter(e => difficulty === 'all' || e.difficulty === difficulty)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((e, i) => ({ key: `local-${i}-${e.date}`, place: i + 1, name: loadPilotName() || 'You', score: e.score, difficulty: e.difficulty, rank: e.rank, date: e.date, local: true }));
}

export function loadPilotName(): string {
  try { return localStorage.getItem(PILOT_KEY) || ''; } catch { return ''; }
}

export function savePilotName(name: string) {
  try { localStorage.setItem(PILOT_KEY, name); } catch { /* storage unavailable */ }
}
