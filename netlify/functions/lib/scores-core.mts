// PERIHELION global leaderboard: the rules, shared by the Netlify Function (netlify/functions/scores.mts)
// and the browser (components/game/leaderboardClient.ts, for inline name checks).
// No imports and no Node or browser APIs, so it runs anywhere and is unit-tested by scripts/test-scores.mjs.
// (Netlify only treats netlify/functions/lib/index.* or lib/lib.* as a function, so this file isn't one.)

export const DIFFICULTIES = ['cadet', 'pilot', 'ace'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type BoardFilter = Difficulty | 'all';
export const RANKS = ['S', 'A', 'B', 'C', 'D'] as const;
export type RankLetter = (typeof RANKS)[number];

// ---------------------------------------------------------------------------
// Anti-cheat and limits. A hobby game: these catch casual tampering, not a determined attacker.
// ---------------------------------------------------------------------------
/** The run token must be at least this old when the score is posted (a full campaign takes several minutes). */
export const MIN_RUN_SECONDS = 150;
/** ...and at most this old (also how long a used token's nonce is remembered). */
export const MAX_RUN_SECONDS = 3 * 60 * 60;
/** The in-game run time may exceed the server-measured token age by this much (latency, clock drift). */
export const CLOCK_SLACK_SECONDS = 60;
export const SCORE_CAP = 250_000;
export const MAX_POINTS_PER_SECOND = 2_500;
export const MAX_KILLS = 5_000;
/** Entries kept per difficulty. */
export const BOARD_SIZE = 100;
export const DEFAULT_LIMIT = 20;
/** Submissions per client IP hash per fixed one-hour window. */
export const RATE_LIMIT = 5;
export const RATE_WINDOW_SECONDS = 60 * 60;
export const NAME_MIN = 2;
export const NAME_MAX = 16;
/** Longest accepted POST body, in characters (names are Latin-1, so characters ~ bytes). */
export const MAX_BODY_BYTES = 2_048;

// ---------------------------------------------------------------------------
// Pilot names
// ---------------------------------------------------------------------------
// Letters (A-Z plus Latin-1 accented letters), digits, space and - _ .
const NAME_CHARS = /^[A-Za-z0-9À-ÖØ-öø-ÿ ._-]+$/;
const HAS_ALNUM = /[A-Za-z0-9À-ÖØ-öø-ÿ]/;

// Substring match on a normalised form (lower case, accents and separators stripped, leetspeak undone).
// Kept to words long or specific enough not to block ordinary names: no "ass", "tit", "cum", "cock", "pedo",
// "rapist", which would catch "Assassin", "Titan", "Document", "Cockpit", "Torpedo", "Therapist".
const BLOCKED = [
  'fuck', 'fck', 'fvck', 'phuck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'fagot', 'bitch', 'whore',
  'slut', 'nazi', 'hitler', 'kike', 'retard', 'twat', 'wank', 'dildo', 'pussy', 'penis', 'vagina', 'porn',
  'asshole', 'arsehole', 'bastard', 'bollock', 'tranny', 'spastic', 'cocksuck', 'dickhead', 'motherf',
  'jizz', 'blowjob', 'handjob', 'kkk', 'paedo', 'molest',
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', '$': 's', '!': 'i', '|': 'l' };

/** Lower case, accents removed, leetspeak undone, everything but a-z dropped. */
export function normaliseForFilter(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[0-9@$!|]/g, c => LEET[c] ?? c)
    .replace(/[^a-z]/g, '');
}

export function isBlockedName(raw: string): boolean {
  const plain = normaliseForFilter(raw);
  const squeezed = plain.replace(/(.)\1+/g, '$1'); // "fuuuck" -> "fuck"
  return BLOCKED.some(w => plain.includes(w) || squeezed.includes(w));
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** Trims, collapses inner whitespace and checks a pilot name. The name is kept as typed otherwise. */
export function checkName(raw: unknown): NameCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'Enter a pilot name' };
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, error: 'Enter a pilot name' };
  if (name.length < NAME_MIN) return { ok: false, error: `Name must be at least ${NAME_MIN} characters` };
  if (name.length > NAME_MAX) return { ok: false, error: `Name must be ${NAME_MAX} characters or fewer` };
  if (!NAME_CHARS.test(name)) return { ok: false, error: 'Use letters, digits, spaces and - _ . only' };
  if (!HAS_ALNUM.test(name)) return { ok: false, error: 'Name needs at least one letter or digit' };
  if (isBlockedName(name)) return { ok: false, error: 'Please choose a different name' };
  return { ok: true, name };
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------
export interface Submission {
  name: string;
  score: number;
  difficulty: Difficulty;
  rank: RankLetter;
  time: number; // seconds of play, as the game measured it
  kills: number;
  accuracy: number; // 0-100
  ship: string;
}

export type Invalid = { ok: false; status: number; error: string; field?: string };
export type Checked<T> = ({ ok: true } & T) | Invalid;

const bad = (error: string, field?: string, status = 400): Invalid => ({ ok: false, status, error, ...(field ? { field } : {}) });
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

export const isDifficulty = (v: unknown): v is Difficulty => typeof v === 'string' && (DIFFICULTIES as readonly string[]).includes(v);

/** Validates the body of POST /api/scores (everything except the token). */
export function checkSubmission(body: unknown): Checked<{ value: Submission }> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('Send a JSON object');
  const b = body as Record<string, unknown>;

  const name = checkName(b.name);
  if (name.ok === false) return bad(name.error, 'name');

  const score = num(b.score);
  if (!Number.isInteger(score) || score < 1) return bad('Score must be a positive whole number', 'score');
  if (score > SCORE_CAP) return bad('Score is above what the game can award', 'score', 422);

  if (!isDifficulty(b.difficulty)) return bad(`Difficulty must be one of ${DIFFICULTIES.join(', ')}`, 'difficulty');

  const rank = typeof b.rank === 'string' ? b.rank.toUpperCase() : '';
  if (!(RANKS as readonly string[]).includes(rank)) return bad(`Rank must be one of ${RANKS.join(', ')}`, 'rank');

  const time = Math.round(num(b.time));
  if (!(time >= 1 && time <= MAX_RUN_SECONDS)) return bad('Run time must be between 1 second and 3 hours', 'time');

  const kills = num(b.kills ?? 0);
  if (!Number.isInteger(kills) || kills < 0 || kills > MAX_KILLS) return bad('Kills must be a whole number', 'kills');

  const accuracy = Math.round(num(b.accuracy ?? 0));
  if (!(accuracy >= 0 && accuracy <= 100)) return bad('Accuracy must be 0-100', 'accuracy');

  const ship = b.ship === undefined || b.ship === null || b.ship === '' ? 'unknown' : b.ship;
  if (typeof ship !== 'string' || !/^[a-z][a-z0-9-]{0,23}$/i.test(ship) || isBlockedName(ship)) return bad('Unknown ship', 'ship');

  if (score / Math.max(time, 1) > MAX_POINTS_PER_SECOND) return bad('Score is implausibly high for the run time', 'score', 422);

  return {
    ok: true,
    value: { name: name.name, score, difficulty: b.difficulty, rank: rank as RankLetter, time, kills, accuracy, ship: ship.toLowerCase() },
  };
}

/**
 * Checks how long the run took, from the server's point of view.
 * `issuedAt` and `now` are epoch milliseconds; `claimedTime` is the game's own run time in seconds.
 */
export function checkRunTiming(issuedAt: number, now: number, claimedTime: number): Checked<{ elapsed: number }> {
  const elapsed = (now - issuedAt) / 1000;
  if (elapsed < -30) return bad('Run token is not valid yet', 'token', 403);
  if (elapsed > MAX_RUN_SECONDS) return bad('Run token expired (runs are capped at 3 hours)', 'token', 403);
  if (elapsed < MIN_RUN_SECONDS) return bad(`Run too short to count: a campaign takes at least ${MIN_RUN_SECONDS} seconds`, 'time', 422);
  if (claimedTime > elapsed + CLOCK_SLACK_SECONDS) return bad('Run time does not match when the run started', 'time', 422);
  return { ok: true, elapsed };
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------
export interface Entry extends Submission {
  id: string;
  date: string; // ISO, set by the server
}

/** An entry as the API returns it: `place` is its 1-based position in the list being returned. */
export interface PublicEntry extends Entry {
  place: number;
}

export interface BoardDoc {
  v: 1;
  entries: Entry[];
  updated: string | null;
}

/** Higher score first; ties go to the faster run, then to whoever got there first. */
export function compareEntries(a: Entry, b: Entry): number {
  return b.score - a.score || a.time - b.time || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const isEntry = (e: unknown): e is Entry => {
  if (!e || typeof e !== 'object') return false;
  const x = e as Record<string, unknown>;
  return typeof x.id === 'string' && typeof x.name === 'string' && typeof x.score === 'number' && isDifficulty(x.difficulty)
    && typeof x.rank === 'string' && typeof x.time === 'number' && typeof x.ship === 'string' && typeof x.date === 'string';
};

/** Reads a stored board defensively: anything malformed is dropped, the rest is re-sorted and trimmed. */
export function parseBoard(data: unknown): BoardDoc {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const entries = (Array.isArray(d.entries) ? d.entries : []).filter(isEntry).sort(compareEntries).slice(0, BOARD_SIZE);
  return { v: 1, entries, updated: typeof d.updated === 'string' ? d.updated : null };
}

/** Adds an entry to a sorted board. `place` is its 1-based position, or null if it didn't make the cut. */
export function insertEntry(entries: Entry[], entry: Entry, size = BOARD_SIZE): { entries: Entry[]; place: number | null } {
  const next = [...entries, entry].sort(compareEntries).slice(0, size);
  const i = next.indexOf(entry);
  return { entries: i === -1 ? entries : next, place: i === -1 ? null : i + 1 };
}

/** Merges per-difficulty boards (for the ALL tab) and numbers the result. */
export function topEntries(boards: Entry[][], limit: number): PublicEntry[] {
  return boards.flat().sort(compareEntries).slice(0, limit).map((e, i) => ({ ...e, place: i + 1 }));
}

export function latestUpdate(docs: BoardDoc[]): string | null {
  return docs.reduce<string | null>((m, d) => (d.updated && (!m || d.updated > m) ? d.updated : m), null);
}

export function parseDifficultyParam(raw: string | null): BoardFilter | null {
  const v = (raw ?? 'all').trim().toLowerCase() || 'all';
  return v === 'all' || isDifficulty(v) ? v : null;
}

/** null when `limit` isn't a number; otherwise clamped to 1..BOARD_SIZE. */
export function parseLimit(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.min(BOARD_SIZE, Math.max(1, Math.floor(n)));
}

// ---------------------------------------------------------------------------
// Storage keys (Netlify Blobs, one site-wide store)
// ---------------------------------------------------------------------------
export const STORE_NAME = 'perihelion-leaderboard';
export const boardKey = (d: Difficulty) => `board/${d}`;
/** Hour bucket an epoch-ms time falls in. Used to expire rate-limit and nonce keys by name alone. */
export const hourBucket = (ms: number) => Math.floor(ms / 3_600_000);
/** Fixed-window rate-limit counter for one hashed client. */
export const rateKey = (ipHash: string, nowMs: number) => `rate/${hourBucket(nowMs)}/${ipHash}`;
/** A used run token, filed under the hour it stops being valid so old ones can be swept by key. */
export const nonceKey = (nonce: string, issuedAtMs: number) => `used/${hourBucket(issuedAtMs + MAX_RUN_SECONDS * 1000) + 1}/${nonce}`;

/** Keys that can be deleted: rate windows before the current hour, nonces whose tokens have expired. */
export function isExpiredKey(key: string, nowMs: number): boolean {
  const m = /^(rate|used)\/(\d+)\//.exec(key);
  if (!m) return false;
  return Number(m[2]) < hourBucket(nowMs);
}
