// Run tokens and client hashing for the PERIHELION leaderboard (server only: uses node:crypto).
// A run token is `base64url(JSON { v, iat, n }).base64url(HMAC-SHA-256)`: the server can tell when the run
// started without storing anything until the score comes back, and each token's nonce works only once.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const mac = (secret: string, purpose: string, data: string) => createHmac('sha256', secret).update(`${purpose}:${data}`).digest('base64url');

export function issueToken(secret: string, now = Date.now(), nonce = randomBytes(12).toString('base64url')): string {
  const payload = Buffer.from(JSON.stringify({ v: 1, iat: now, n: nonce })).toString('base64url');
  return `${payload}.${mac(secret, 'run-token', payload)}`;
}

export type TokenCheck = { ok: true; issuedAt: number; nonce: string } | { ok: false; error: string };

export function readToken(token: unknown, secret: string): TokenCheck {
  const fail: TokenCheck = { ok: false, error: 'Invalid run token' };
  if (typeof token !== 'string' || !token) return { ok: false, error: 'Missing run token' };
  if (token.length > 256) return fail;
  const m = /^([A-Za-z0-9_-]{8,200})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return fail;
  const expected = Buffer.from(mac(secret, 'run-token', m[1]));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return fail;
  let p: { v?: unknown; iat?: unknown; n?: unknown };
  try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { return fail; }
  if (p?.v !== 1 || typeof p.iat !== 'number' || !Number.isSafeInteger(p.iat) || typeof p.n !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(p.n)) return fail;
  return { ok: true, issuedAt: p.iat, nonce: p.n };
}

/** A salted (keyed) SHA-256 of the client IP, for rate limiting. The raw IP is never stored. */
export function hashClient(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(`client-ip:${ip}`).digest('hex').slice(0, 32);
}

export type SecretSource = 'SCORE_SECRET' | 'deploy' | 'dev';

/**
 * SCORE_SECRET (recommended: a long random string in Netlify's environment variables). Without it, a secret
 * derived from the site and deploy IDs: it works, but those IDs aren't truly secret, and every deploy
 * changes it, which voids runs in progress during a deploy.
 */
export function resolveSecret(env: Record<string, string | undefined>, ids: { siteId?: string; deployId?: string } = {}): { secret: string; source: SecretSource } | null {
  const explicit = env.SCORE_SECRET?.trim();
  if (explicit) return { secret: explicit, source: 'SCORE_SECRET' };
  const site = env.SITE_ID || ids.siteId || '';
  const deploy = env.DEPLOY_ID || ids.deployId || '';
  if (site || deploy) return { secret: createHash('sha256').update(`perihelion-leaderboard:${site}:${deploy}`).digest('hex'), source: 'deploy' };
  if (env.NETLIFY_DEV === 'true' || env.NETLIFY_LOCAL === 'true') return { secret: 'perihelion-local-dev-only', source: 'dev' };
  return null;
}
