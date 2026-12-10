// PERIHELION global leaderboard. Free to run: Netlify Functions + Netlify Blobs, both on Netlify's free plan.
//
//   GET  /api/scores?difficulty=all|cadet|pilot|ace&limit=20  -> { difficulty, entries: [...], updated }
//   POST /api/scores/start                                    -> { token, issuedAt, minSeconds, maxSeconds }
//   POST /api/scores  { token, name, score, difficulty, rank, time, kills, accuracy, ship }
//                                                             -> { place, difficulty, entry, entries }
//
// Netlify > Site configuration > Environment variables (scope: Functions):
//   SCORE_SECRET  recommended: a long random string (e.g. `openssl rand -hex 32`). It signs run tokens and salts
//                 the IP hashes used for rate limiting. Without it, a secret derived from the site and deploy IDs
//                 is used: it works, but every deploy changes it (runs in progress then can't be posted).
//
// Same-origin only: no CORS headers are sent. The rules live in lib/scores-core.mts (tested by
// scripts/test-scores.mjs); this file is the storage and HTTP side.
import { randomBytes } from 'node:crypto';
import { getStore, type Store } from '@netlify/blobs';
import {
  DEFAULT_LIMIT, DIFFICULTIES, MAX_BODY_BYTES, MAX_RUN_SECONDS, MIN_RUN_SECONDS, RATE_LIMIT, RATE_WINDOW_SECONDS, STORE_NAME,
  boardKey, checkRunTiming, checkSubmission, insertEntry, isExpiredKey, latestUpdate, nonceKey, parseBoard, parseDifficultyParam,
  parseLimit, rateKey, topEntries,
  type BoardDoc, type Difficulty, type Entry, type Invalid,
} from './lib/scores-core.mts';
import { hashClient, issueToken, readToken, resolveSecret } from './lib/scores-token.mts';

/** The parts of Netlify's Context this function reads. */
interface Ctx { ip?: string; site?: { id?: string }; deploy?: { id?: string } }

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });

const fail = (r: Invalid) => json({ error: r.error, ...(r.field ? { field: r.field } : {}) }, r.status);

// Strong consistency: a read sees every write that finished before it (the default, eventual, can lag ~60 s).
const scoresStore = () => getStore(STORE_NAME, { consistency: 'strong' });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const backoff = (attempt: number) => sleep(25 * 2 ** attempt + Math.random() * 50);

let warned = false;
function secretFor(context: Ctx): string | null {
  const s = resolveSecret(process.env, { siteId: context.site?.id, deployId: context.deploy?.id });
  if (s && s.source !== 'SCORE_SECRET' && !warned) {
    warned = true;
    console.warn(`[scores] SCORE_SECRET is not set; using a ${s.source === 'dev' ? 'local development' : 'per-deploy'} secret. Set SCORE_SECRET in Netlify's environment variables.`);
  }
  return s?.secret ?? null;
}

const clientIp = (req: Request, context: Ctx) =>
  context.ip || req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

async function readBoard(store: Store, d: Difficulty): Promise<{ doc: BoardDoc; etag: string | undefined; exists: boolean }> {
  const got = await store.getWithMetadata(boardKey(d), { type: 'json' });
  return { doc: parseBoard(got?.data), etag: got?.etag, exists: !!got };
}

// ---------------------------------------------------------------------------
// GET /api/scores
// ---------------------------------------------------------------------------
async function listScores(url: URL) {
  const filter = parseDifficultyParam(url.searchParams.get('difficulty'));
  if (!filter) return json({ error: `difficulty must be all, ${DIFFICULTIES.join(', ')}` }, 400);
  const limit = parseLimit(url.searchParams.get('limit'));
  if (limit === null) return json({ error: 'limit must be a number' }, 400);
  const store = scoresStore();
  const boards = await Promise.all((filter === 'all' ? [...DIFFICULTIES] : [filter]).map(d => readBoard(store, d)));
  return json(
    { difficulty: filter, entries: topEntries(boards.map(b => b.doc.entries), limit), updated: latestUpdate(boards.map(b => b.doc)) },
    200,
    // Short cache in browsers and on Netlify's CDN. Query parameters are part of Netlify's cache key for functions.
    { 'Cache-Control': 'public, max-age=15' },
  );
}

// ---------------------------------------------------------------------------
// POST /api/scores/start
// ---------------------------------------------------------------------------
function startRun(context: Ctx) {
  const secret = secretFor(context);
  if (!secret) return json({ error: 'Leaderboard is not configured' }, 503);
  const now = Date.now();
  return json({ token: issueToken(secret, now), issuedAt: new Date(now).toISOString(), minSeconds: MIN_RUN_SECONDS, maxSeconds: MAX_RUN_SECONDS });
}

// ---------------------------------------------------------------------------
// POST /api/scores
// ---------------------------------------------------------------------------
/** Fixed-window counter per hashed client, updated with conditional writes so parallel requests can't both slip in. */
async function takeRateSlot(store: Store, client: string, now: number): Promise<'ok' | 'limited' | 'busy'> {
  const key = rateKey(client, now);
  for (let attempt = 0; attempt < 6; attempt++) {
    const got = await store.getWithMetadata(key, { type: 'json' });
    const count = Number(got?.data?.count) || 0;
    if (count >= RATE_LIMIT) return 'limited';
    const res = got
      ? await store.setJSON(key, { count: count + 1 }, got.etag ? { onlyIfMatch: got.etag } : {})
      : await store.setJSON(key, { count: 1 }, { onlyIfNew: true });
    if (res.modified) return 'ok';
    await backoff(attempt);
  }
  return 'busy';
}

/** Read-modify-write of one difficulty's top list, retried when another submission wrote first (ETag mismatch). */
async function insertWithRetry(store: Store, entry: Entry, now: number): Promise<{ place: number | null; entries: Entry[] } | null> {
  const key = boardKey(entry.difficulty);
  for (let attempt = 0; attempt < 8; attempt++) {
    const { doc, etag, exists } = await readBoard(store, entry.difficulty);
    const ins = insertEntry(doc.entries, entry);
    if (ins.place === null) return { place: null, entries: doc.entries };
    const next: BoardDoc = { v: 1, entries: ins.entries, updated: new Date(now).toISOString() };
    const res = exists
      ? await store.setJSON(key, next, etag ? { onlyIfMatch: etag } : {})
      : await store.setJSON(key, next, { onlyIfNew: true });
    if (res.modified) return { place: ins.place, entries: ins.entries };
    await backoff(attempt);
  }
  return null;
}

/** Deletes rate-limit windows and used-token records that can no longer matter. Best effort. */
async function sweep(store: Store, now: number) {
  const stale: string[] = [];
  for (const prefix of ['rate/', 'used/']) {
    const { blobs } = await store.list({ prefix });
    for (const b of blobs) if (isExpiredKey(b.key, now)) stale.push(b.key);
  }
  await Promise.all(stale.slice(0, 200).map(k => store.delete(k)));
}

async function submit(req: Request, context: Ctx) {
  const secret = secretFor(context);
  if (!secret) return json({ error: 'Leaderboard is not configured' }, 503);

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'Request too large' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return json({ error: 'Send a JSON body' }, 400); }

  const sub = checkSubmission(body);
  if (sub.ok === false) return fail(sub);
  const token = readToken(body?.token, secret);
  if (token.ok === false) return json({ error: token.error, field: 'token' }, 403);
  const now = Date.now();
  const timing = checkRunTiming(token.issuedAt, now, sub.value.time);
  if (timing.ok === false) return fail(timing);

  const store = scoresStore();
  const slot = await takeRateSlot(store, hashClient(clientIp(req, context), secret), now);
  if (slot === 'limited') {
    const retryAfter = RATE_WINDOW_SECONDS - Math.floor(now / 1000) % RATE_WINDOW_SECONDS;
    return json({ error: `Too many scores from your network. Try again in ${Math.ceil(retryAfter / 60)} min.` }, 429, { 'Retry-After': String(retryAfter) });
  }
  if (slot === 'busy') return json({ error: 'The leaderboard is busy. Please try again.' }, 503, { 'Retry-After': '2' });

  // One score per run token: the create-only write fails if this nonce was already used.
  const usedKey = nonceKey(token.nonce, token.issuedAt);
  const claimed = await store.set(usedKey, new Date(now).toISOString(), { onlyIfNew: true });
  if (!claimed.modified) return json({ error: 'This run has already been submitted', field: 'token' }, 409);

  const entry: Entry = { id: randomBytes(6).toString('base64url'), ...sub.value, date: new Date(now).toISOString() };
  let result: Awaited<ReturnType<typeof insertWithRetry>>;
  try {
    result = await insertWithRetry(store, entry, now);
  } catch (err) {
    await store.delete(usedKey).catch(() => {}); // let the player try again with the same run
    throw err;
  }
  if (!result) {
    await store.delete(usedKey).catch(() => {});
    return json({ error: 'The leaderboard is busy. Please try again.' }, 503, { 'Retry-After': '2' });
  }

  await sweep(store, now).catch(err => console.warn('[scores] sweep failed', err));

  return json(
    {
      place: result.place,
      difficulty: entry.difficulty,
      entry: { ...entry, place: result.place },
      entries: result.entries.slice(0, DEFAULT_LIMIT).map((e, i) => ({ ...e, place: i + 1 })),
    },
    result.place ? 201 : 200,
  );
}

// ---------------------------------------------------------------------------
export default async (req: Request, context: Ctx = {}) => {
  const url = new URL(req.url);
  const isStart = url.pathname.replace(/\/+$/, '').endsWith('/start');
  try {
    if (isStart) {
      if (req.method !== 'POST') return json({ error: 'Use POST to start a run' }, 405, { Allow: 'POST' });
      return startRun(context);
    }
    if (req.method === 'GET' || req.method === 'HEAD') return await listScores(url);
    if (req.method === 'POST') return await submit(req, context);
    return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
  } catch (err) {
    console.error('[scores]', err);
    return json({ error: 'Leaderboard storage is unavailable right now' }, 503);
  }
};

export const config = { path: ['/api/scores', '/api/scores/start'] };
