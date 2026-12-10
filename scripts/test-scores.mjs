// Tests for the PERIHELION global leaderboard (netlify/functions/scores.mts).
//   npm run test:scores        (or: node scripts/test-scores.mjs)
// Needs Node 22.18+ / 23.6+ (runs the .mts sources directly with Node's built-in type stripping).
// Part 1 tests the pure rules. Part 2 runs the real function handler in-process against the local Blobs server
// that ships with @netlify/blobs (files in a temp folder): no Netlify account, login or network needed.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BOARD_SIZE, MAX_RUN_SECONDS, MIN_RUN_SECONDS, RATE_LIMIT, SCORE_CAP,
  checkName, checkRunTiming, checkSubmission, insertEntry, isBlockedName, isExpiredKey, nonceKey, parseBoard,
  parseDifficultyParam, parseLimit, rateKey, topEntries, latestUpdate, hourBucket,
} from '../netlify/functions/lib/scores-core.mts';
import { hashClient, issueToken, readToken, resolveSecret } from '../netlify/functions/lib/scores-token.mts';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (err) { failures.push(name); console.log(`  FAIL ${name}\n       ${err?.message?.split('\n').join('\n       ')}`); }
}

const run = (over = {}) => ({ name: 'Nova', score: 42_000, difficulty: 'pilot', rank: 'A', time: 600, kills: 80, accuracy: 54, ship: 'striker', ...over });
let seq = 0;
const entry = (over = {}) => ({ ...run(), id: `e${++seq}`, date: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(), ...over });

console.log('\nPart 1: rules');

await test('names are trimmed, inner spaces collapsed, case kept', () => {
  assert.deepEqual(checkName('   Star   Lord  '), { ok: true, name: 'Star Lord' });
  assert.deepEqual(checkName('x_Wing-2.0'), { ok: true, name: 'x_Wing-2.0' });
  assert.deepEqual(checkName('José'), { ok: true, name: 'José' });
});
await test('name length, characters and type', () => {
  assert.equal(checkName('a').ok, false);
  assert.equal(checkName('  a  ').ok, false);
  assert.equal(checkName('abcdefghijklmnopq').ok, false); // 17
  assert.equal(checkName('abcdefghijklmnop').ok, true); // 16
  assert.equal(checkName('<script>').ok, false);
  assert.equal(checkName('emoji 🚀').ok, false);
  assert.equal(checkName('...').ok, false);
  assert.equal(checkName('ＡＢＣ').ok, false); // full-width
  assert.equal(checkName(42).ok, false);
  assert.equal(checkName(undefined).ok, false);
});
await test('profanity filter: catches disguised words', () => {
  for (const n of ['fuck', 'FuCk3r', 'f.u.c.k', 'f u c k', 'sh1t', 'b!tch', 'fuuuuck', 'Hitler88', 'n1gg3r', 'a$$hole']) assert.equal(isBlockedName(n), true, n);
  assert.equal(checkName('xX_sh1t_Xx').ok, false);
});
await test('profanity filter: leaves ordinary names alone', () => {
  for (const n of ['Cockpit Ace', 'Titan', 'Assassin', 'Torpedo', 'Therapist', 'Dick Grayson', 'Class Act', 'Document', 'Grape', 'Hancock', 'Nova', 'Kael Voss']) assert.equal(isBlockedName(n), false, n);
});
await test('valid submission is normalised', () => {
  const r = checkSubmission({ ...run(), name: '  Ace  Pilot ', rank: 's', ship: 'Phantom', time: 600.4, accuracy: 54.6 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { name: 'Ace Pilot', score: 42_000, difficulty: 'pilot', rank: 'S', time: 600, kills: 80, accuracy: 55, ship: 'phantom' });
  assert.equal(checkSubmission({ ...run(), ship: undefined }).value.ship, 'unknown');
});
await test('submission field errors (400) name the field', () => {
  const cases = [
    [{ name: 'x' }, 'name'], [{ score: -5 }, 'score'], [{ score: 1.5 }, 'score'], [{ score: '100' }, 'score'],
    [{ difficulty: 'easy' }, 'difficulty'], [{ rank: 'Z' }, 'rank'], [{ time: 0 }, 'time'], [{ time: MAX_RUN_SECONDS + 1 }, 'time'],
    [{ kills: -1 }, 'kills'], [{ accuracy: 101 }, 'accuracy'], [{ ship: '../../etc' }, 'ship'],
  ];
  for (const [over, field] of cases) {
    const r = checkSubmission(run(over));
    assert.equal(r.ok, false, JSON.stringify(over));
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.equal(r.field, field, JSON.stringify(over));
  }
  assert.equal(checkSubmission(null).ok, false);
  assert.equal(checkSubmission([1]).ok, false);
});
await test('implausible scores are 422', () => {
  assert.equal(checkSubmission(run({ score: SCORE_CAP + 1 })).status, 422);
  assert.equal(checkSubmission(run({ score: 200_000, time: 60 })).status, 422); // 3333 pts/s
  assert.equal(checkSubmission(run({ score: 150_000, time: 60 })).ok, true); // 2500 pts/s is the limit
});
await test('run timing: minimum, maximum, clock check', () => {
  const now = Date.now();
  assert.equal(checkRunTiming(now - (MIN_RUN_SECONDS - 1) * 1000, now, 100).status, 422);
  assert.equal(checkRunTiming(now - (MIN_RUN_SECONDS + 1) * 1000, now, 140).ok, true);
  assert.equal(checkRunTiming(now - (MAX_RUN_SECONDS + 1) * 1000, now, 600).status, 403);
  assert.equal(checkRunTiming(now - 300_000, now, 300 + 61).status, 422); // claims more play time than the token's age
  assert.equal(checkRunTiming(now - 300_000, now, 300 + 59).ok, true);
  assert.equal(checkRunTiming(now + 120_000, now, 10).status, 403);
});
await test('ranking: score desc, then faster time, then earlier date', () => {
  const a = entry({ score: 100 }), b = entry({ score: 300 }), c = entry({ score: 300, time: 500 }), d = entry({ score: 300, time: 500 });
  let list = [];
  for (const e of [a, b, c, d]) list = insertEntry(list, e).entries;
  assert.deepEqual(list.map(e => e.id), [c.id, d.id, b.id, a.id]);
});
await test('board keeps the top 100; place is 1-based or null', () => {
  let list = [];
  for (let i = 0; i < BOARD_SIZE; i++) list = insertEntry(list, entry({ score: 1000 + i })).entries;
  assert.equal(list.length, BOARD_SIZE);
  const low = insertEntry(list, entry({ score: 999 }));
  assert.equal(low.place, null);
  assert.equal(low.entries, list);
  const top = insertEntry(list, entry({ score: 5000 }));
  assert.equal(top.place, 1);
  assert.equal(top.entries.length, BOARD_SIZE);
  assert.equal(top.entries.at(-1).score, 1001);
  const mid = insertEntry(list, entry({ score: 1050, time: 1 }));
  assert.equal(mid.place, 50); // ties with the existing 1050 (place 50) and wins on time
});
await test('ALL view merges boards and numbers them', () => {
  const merged = topEntries([[entry({ score: 5, difficulty: 'cadet' })], [entry({ score: 9, difficulty: 'ace' }), entry({ score: 1, difficulty: 'ace' })]], 2);
  assert.deepEqual(merged.map(e => [e.place, e.score]), [[1, 9], [2, 5]]);
  assert.equal(latestUpdate([{ updated: '2026-01-02T00:00:00.000Z' }, { updated: null }, { updated: '2026-03-01T00:00:00.000Z' }]), '2026-03-01T00:00:00.000Z');
});
await test('stored boards are read defensively', () => {
  assert.deepEqual(parseBoard(null), { v: 1, entries: [], updated: null });
  const good = entry({ score: 10 });
  assert.deepEqual(parseBoard({ entries: [{ junk: 1 }, good, 'x'], updated: 'u' }).entries, [good]);
});
await test('query parameters', () => {
  assert.equal(parseDifficultyParam(null), 'all');
  assert.equal(parseDifficultyParam('ACE'), 'ace');
  assert.equal(parseDifficultyParam('hard'), null);
  assert.equal(parseLimit(null), 20);
  assert.equal(parseLimit('5'), 5);
  assert.equal(parseLimit('999'), BOARD_SIZE);
  assert.equal(parseLimit('0'), 1);
  assert.equal(parseLimit('ten'), null);
});
await test('rate and nonce keys expire by name', () => {
  const now = Date.now();
  assert.equal(isExpiredKey(rateKey('abc', now), now), false);
  assert.equal(isExpiredKey(rateKey('abc', now - 3_600_000), now), true);
  const issued = now - 1000;
  assert.equal(isExpiredKey(nonceKey('n'.repeat(16), issued), now), false);
  assert.equal(isExpiredKey(nonceKey('n'.repeat(16), issued), issued + MAX_RUN_SECONDS * 1000 + 1000), false); // still kept just after expiry
  assert.equal(isExpiredKey(nonceKey('n'.repeat(16), issued), issued + (MAX_RUN_SECONDS + 2 * 3600) * 1000 + 1000), true);
  assert.equal(isExpiredKey('board/ace', now), false);
  assert.ok(hourBucket(now) > 0);
});
await test('run tokens: round trip, tampering, wrong secret', () => {
  const t = issueToken('secret-1', 1_700_000_000_000);
  const r = readToken(t, 'secret-1');
  assert.equal(r.ok, true);
  assert.equal(r.issuedAt, 1_700_000_000_000);
  assert.match(r.nonce, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(readToken(t, 'secret-2').ok, false);
  const [p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ v: 1, iat: 1, n: r.nonce })).toString('base64url');
  assert.equal(readToken(`${forged}.${s}`, 'secret-1').ok, false);
  assert.equal(readToken(`${p}.${s.slice(0, -1)}A`, 'secret-1').ok, s.endsWith('A'));
  for (const bad of [undefined, '', 'abc', 'a.b', `${p}.${s}.x`, 'x'.repeat(300)]) assert.equal(readToken(bad, 'secret-1').ok, false);
});
await test('client hash is salted and never contains the IP', () => {
  const h = hashClient('203.0.113.9', 's1');
  assert.match(h, /^[0-9a-f]{32}$/);
  assert.equal(h, hashClient('203.0.113.9', 's1'));
  assert.notEqual(h, hashClient('203.0.113.9', 's2'));
  assert.ok(!h.includes('203'));
});
await test('secret: SCORE_SECRET, else per-deploy, else dev only', () => {
  assert.deepEqual(resolveSecret({ SCORE_SECRET: ' abc ' }, { siteId: 's' }), { secret: 'abc', source: 'SCORE_SECRET' });
  const d1 = resolveSecret({}, { siteId: 's', deployId: 'd1' }), d2 = resolveSecret({}, { siteId: 's', deployId: 'd2' });
  assert.equal(d1.source, 'deploy');
  assert.notEqual(d1.secret, d2.secret);
  assert.equal(resolveSecret({ NETLIFY_DEV: 'true' }).source, 'dev');
  assert.equal(resolveSecret({}), null);
});

// ---------------------------------------------------------------------------
console.log('\nPart 2: the function against a local Netlify Blobs server');

const { BlobsServer } = await import('@netlify/blobs/server');
const { getStore, setEnvironmentContext } = await import('@netlify/blobs');
const dir = await mkdtemp(join(tmpdir(), 'perihelion-blobs-'));
const blobsToken = 'local-test-token';
const server = new BlobsServer({ directory: dir, token: blobsToken });
const { port: blobsPort } = await server.start();
// The local Blobs server checks If-Match / If-None-Match and then writes with awaits in between, so two
// conditional writes racing each other can both "win" locally. Production Netlify Blobs documents them as atomic
// ("if a concurrent write to the same key wins the race, the operation will return with modified: false").
// This proxy runs PUTs one at a time to give the local server those documented semantics.
let putChain = Promise.resolve();
const proxy = http.createServer((req, res) => {
  const forward = () => new Promise(done => {
    const up = http.request({ host: '127.0.0.1', port: blobsPort, path: req.url, method: req.method, headers: req.headers }, upRes => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
      upRes.on('end', done);
    });
    up.on('error', () => { res.writeHead(502); res.end(); done(); });
    req.pipe(up);
  });
  if (req.method === 'PUT') putChain = putChain.then(forward);
  else forward();
});
await new Promise(r => proxy.listen(0, '127.0.0.1', r));
const port = proxy.address().port;
setEnvironmentContext({ edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}`, siteID: 'test-site', token: blobsToken });
const SECRET = 'test-secret-for-scores';
process.env.SCORE_SECRET = SECRET;
const { default: handler, config } = await import('../netlify/functions/scores.mts');
const store = getStore('perihelion-leaderboard', { consistency: 'strong' });

const BASE = 'http://localhost:8888';
let ipSeq = 0;
const newIp = () => `198.51.100.${++ipSeq}`;
async function call(method, path, body, ip = '192.0.2.1') {
  const res = await handler(new Request(BASE + path, { method, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) }), { ip, site: { id: 'test-site' }, deploy: { id: 'd1' } });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, headers: res.headers };
}
const oldToken = (secondsAgo = 900) => // a run that started 15 min ago (run() claims 10 min of play)
  issueToken(SECRET, Date.now() - secondsAgo * 1000);

try {
  await test('config routes /api/scores and /api/scores/start', () => {
    assert.deepEqual(config.path, ['/api/scores', '/api/scores/start']);
  });
  await test('GET on an empty board', async () => {
    const r = await call('GET', '/api/scores');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { difficulty: 'all', entries: [], updated: null });
    assert.equal(r.headers.get('cache-control'), 'public, max-age=15');
    assert.equal(r.headers.get('access-control-allow-origin'), null);
  });
  await test('POST /api/scores/start issues a valid token', async () => {
    const r = await call('POST', '/api/scores/start', {});
    assert.equal(r.status, 200);
    assert.equal(readToken(r.data.token, SECRET).ok, true);
    assert.equal(r.data.minSeconds, MIN_RUN_SECONDS);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
  await test('a fresh token is too young to post (422)', async () => {
    const { data } = await call('POST', '/api/scores/start', {});
    const r = await call('POST', '/api/scores', { token: data.token, ...run() }, newIp());
    assert.equal(r.status, 422);
    assert.match(r.data.error, /too short/);
  });
  let firstId;
  await test('a valid run is stored and placed (201)', async () => {
    const r = await call('POST', '/api/scores', { token: oldToken(), ...run({ name: '  Nova  Prime ' }) }, newIp());
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.place, 1);
    assert.equal(r.data.entry.name, 'Nova Prime');
    assert.equal(r.data.entries.length, 1);
    assert.ok(r.data.entry.id && r.data.entry.date);
    firstId = r.data.entry.id;
    const g = await call('GET', '/api/scores?difficulty=pilot');
    assert.deepEqual(g.data.entries.map(e => [e.place, e.name, e.score, e.rank, e.time, e.ship]), [[1, 'Nova Prime', 42_000, 'A', 600, 'striker']]);
    assert.ok(g.data.updated);
  });
  await test('the same run token cannot be used twice (409)', async () => {
    const token = oldToken();
    assert.equal((await call('POST', '/api/scores', { token, ...run({ score: 1000 }) }, newIp())).status, 201);
    const again = await call('POST', '/api/scores', { token, ...run({ score: 99_000 }) }, newIp());
    assert.equal(again.status, 409);
  });
  await test('tampered, foreign and expired tokens are rejected (403)', async () => {
    const t = oldToken();
    assert.equal((await call('POST', '/api/scores', { token: t.slice(0, -2) + 'xx', ...run() }, newIp())).status, 403);
    assert.equal((await call('POST', '/api/scores', { token: issueToken('other-secret', Date.now() - 300_000), ...run() }, newIp())).status, 403);
    assert.equal((await call('POST', '/api/scores', { token: oldToken(MAX_RUN_SECONDS + 10), ...run() }, newIp())).status, 403);
    assert.equal((await call('POST', '/api/scores', { ...run() }, newIp())).status, 403);
  });
  await test('bad input: JSON, name, field errors, oversize body', async () => {
    assert.equal((await call('POST', '/api/scores', '{not json', newIp())).status, 400);
    const n = await call('POST', '/api/scores', { token: oldToken(), ...run({ name: 'sh1t pilot' }) }, newIp());
    assert.equal(n.status, 400);
    assert.equal(n.data.field, 'name');
    assert.equal((await call('POST', '/api/scores', { token: oldToken(), ...run({ difficulty: 'nightmare' }) }, newIp())).status, 400);
    assert.equal((await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 240_000, time: 30 }) }, newIp())).status, 422);
    assert.equal((await call('POST', '/api/scores', JSON.stringify({ pad: 'x'.repeat(3000) }), newIp())).status, 413);
  });
  await test('routing and methods', async () => {
    assert.equal((await call('GET', '/api/scores/start')).status, 405);
    assert.equal((await call('DELETE', '/api/scores')).status, 405);
    assert.equal((await call('GET', '/api/scores?difficulty=hard')).status, 400);
    assert.equal((await call('GET', '/api/scores?limit=lots')).status, 400);
  });
  await test(`rate limit: ${RATE_LIMIT} per hour per client, then 429 with Retry-After`, async () => {
    const ip = newIp();
    for (let i = 0; i < RATE_LIMIT; i++) assert.equal((await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 500 + i, difficulty: 'cadet' }) }, ip)).status, 201);
    const r = await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 900, difficulty: 'cadet' }) }, ip);
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) > 0);
    assert.equal((await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 901, difficulty: 'cadet' }) }, newIp())).status, 201); // others unaffected
    const keys = (await store.list({ prefix: 'rate/' })).blobs.map(b => b.key);
    assert.ok(keys.length > 0 && keys.every(k => !k.includes(ip)), 'raw IPs must not appear in keys');
  });
  await test('16 simultaneous submissions to one board all land (conditional writes + retry)', async () => {
    const results = await Promise.all(Array.from({ length: 16 }, (_, i) =>
      call('POST', '/api/scores', { token: oldToken(), ...run({ name: `Racer ${i}`, score: 10_000 + i, difficulty: 'ace' }) }, newIp())));
    assert.deepEqual(results.map(r => r.status), Array(16).fill(201), JSON.stringify(results.filter(r => r.status !== 201).map(r => r.data)));
    const g = await call('GET', '/api/scores?difficulty=ace&limit=100');
    assert.equal(g.data.entries.length, 16);
    assert.deepEqual(g.data.entries.map(e => e.score), Array.from({ length: 16 }, (_, i) => 10_015 - i));
    assert.ok(results.every(r => r.data.place >= 1 && r.data.place <= 16));
  });
  await test('ALL merges difficulties; limit applies', async () => {
    const g = await call('GET', '/api/scores?difficulty=all&limit=3');
    assert.equal(g.data.entries.length, 3);
    assert.deepEqual(g.data.entries.map(e => e.place), [1, 2, 3]);
    assert.equal(g.data.entries[0].id, firstId); // 42,000 on pilot beats everything on ace
  });
  await test('a score below a full board is accepted but not placed (200, place null)', async () => {
    const full = Array.from({ length: BOARD_SIZE }, (_, i) => entry({ score: 50_000 + i, difficulty: 'cadet' }));
    await store.setJSON('board/cadet', { v: 1, entries: full, updated: new Date().toISOString() });
    const r = await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 100, difficulty: 'cadet' }) }, newIp());
    assert.equal(r.status, 200);
    assert.equal(r.data.place, null);
    assert.equal(r.data.entries.length, 20);
    const g = await call('GET', '/api/scores?difficulty=cadet&limit=100');
    assert.equal(g.data.entries.length, BOARD_SIZE);
  });
  await test('expired rate windows and used tokens are swept', async () => {
    await store.set('rate/1/deadbeef', '{"count":1}');
    await store.set('used/1/abcdefghijklmnop', 'x');
    assert.equal((await call('POST', '/api/scores', { token: oldToken(), ...run({ score: 7 }) }, newIp())).status, 201);
    const keys = [...(await store.list({ prefix: 'rate/' })).blobs, ...(await store.list({ prefix: 'used/' })).blobs].map(b => b.key);
    assert.ok(!keys.includes('rate/1/deadbeef') && !keys.includes('used/1/abcdefghijklmnop'));
    assert.ok(keys.some(k => k.startsWith('used/')), 'current tokens are kept');
  });
  await test('storage failure answers 503 JSON, not a crash', async () => {
    setEnvironmentContext({}); // as if Blobs weren't configured
    const log = console.error;
    console.error = () => {};
    try {
    const r = await call('GET', '/api/scores');
    assert.equal(r.status, 503);
    assert.ok(r.data.error);
    } finally { console.error = log; }
    setEnvironmentContext({ edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}`, siteID: 'test-site', token: blobsToken });
  });
} finally {
  await new Promise(r => proxy.close(r));
  await server.stop();
  await rm(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log(failures.map(f => `  - ${f}`).join('\n')); process.exit(1); }
