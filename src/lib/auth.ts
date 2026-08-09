// Passphrase auth, sliding-expiry sessions, and IP rate limiting.
//
// No module-level mutable state: every function takes the drizzle `DB`
// instance as a parameter, and every function whose behavior depends on the
// current time takes a `now: Date` parameter so tests can inject it. Session
// tokens are random and stored only as their sha256 hash — the raw token
// never touches the database, so a leaked db file/backup can't be replayed
// into a live session.
import { randomBytes, createHash } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { argon2id, hash, verify } from 'argon2';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { DB } from '../db';
import { loginAttempt, partner, session } from '../db/schema';

export type Partner = typeof partner.$inferSelect;

export const SESSION_TTL_DAYS = 180;
export const SESSION_COOKIE = 'contigo_session';

export const MAX_ATTEMPTS = 5;
export const WINDOW_MINUTES = 15;

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Verifies `phrase` against both partners' passphrase hashes and returns the
 * matching partner row, or null if neither matches. Always checks both rows
 * sequentially (never short-circuits) so response timing doesn't leak which
 * partner's phrase is closer to correct. A malformed/foreign hash format
 * (argon2.verify throws on it) is treated as a non-match rather than an
 * error, since it's not the caller's fault — but it's logged so a corrupt
 * passphraseHash column is still diagnosable instead of silently failing
 * every login forever.
 */
export async function verifyPassphrase(db: DB, phrase: string): Promise<Partner | null> {
  const partners = await db.select().from(partner);
  let match: Partner | null = null;

  for (const row of partners) {
    let ok: boolean;
    try {
      ok = await verify(row.passphraseHash, phrase);
    } catch (err) {
      console.warn(`verifyPassphrase: argon2.verify failed for partner ${row.id} (malformed hash?):`, err);
      ok = false;
    }
    if (ok) match = row;
  }

  return match;
}

/**
 * Hashes a passphrase for storage in `partner.passphraseHash` — the write
 * side of `verifyPassphrase`. argon2id, matching the type used everywhere
 * else a passphrase hash is minted (src/db/seed-dev.ts, auth.test.ts's own
 * fixtures) so every hash in the db is produced the same way. Only caller
 * today is the setup wizard (src/pages/api/setup/index.ts), which hashes
 * both partners' passphrases before opening the single db.transaction that
 * writes them — argon2's hash() is async and better-sqlite3 transactions
 * are synchronous, so the hashing must happen first.
 */
export async function hashPassphrase(phrase: string): Promise<string> {
  return hash(phrase, { type: argon2id });
}

/**
 * Creates a session for `partnerId` and returns the raw token (to be set as
 * the session cookie by the caller). Only sha256(token) is persisted.
 */
export async function createSession(db: DB, partnerId: number, now: Date): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = addDays(now, SESSION_TTL_DAYS);

  await db.insert(session).values({
    id: sha256Hex(token),
    partnerId,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  });

  return token;
}

/**
 * Sets the session cookie with the canonical options — httpOnly, secure,
 * sameSite 'lax', path '/', maxAge SESSION_TTL_DAYS. This is the single
 * source of truth for those options: the initial login (api/login.ts) and
 * the sliding-expiry renewal re-set (middleware.ts) both call this instead
 * of each independently re-typing the same option bag, so a future logout
 * path (a third site that needs to agree on `path`/`sameSite` to clear the
 * right cookie) has exactly one place to match.
 */
export function setSessionCookie(cookies: AstroCookies, token: string): void {
  cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export interface SessionLookup {
  partnerId: number;
  /** Whether this call renewed (wrote a new) expiresAt — see note below. */
  renewed: boolean;
}

/**
 * Looks up a raw session token. Returns null if the token is unknown or its
 * session has expired (deleting the expired row when encountered). On a
 * hit, returns the session's partnerId — callers resolve the partner row
 * themselves (middleware already has both partner rows loaded via
 * `locals.partners`, so this avoids a second, redundant query here).
 *
 * The DB-side expiry slides forward on each hit (sliding expiration), but
 * the write is throttled: it only actually happens when doing so would
 * extend expiresAt by more than one day, i.e. the stored expiry is earlier
 * than `now + (SESSION_TTL_DAYS - 1)` days. This drops the UPDATE on nearly
 * every request while still keeping an actively-used session alive
 * indefinitely. `renewed` tells the caller whether the write happened.
 *
 * IMPORTANT for callers: this only slides the DB row's expiry. The
 * browser's session cookie has its own maxAge, set once when the cookie is
 * issued, and does NOT automatically track this. Whenever `renewed` is
 * true, the caller MUST re-set the session cookie (same token, fresh
 * maxAge = SESSION_TTL_DAYS) — see src/middleware.ts's cookie re-set below
 * — or the browser will drop the cookie at the original ~180-day mark
 * regardless of how long the DB row stays alive. Task 7's login endpoint
 * must set the initial cookie with maxAge = SESSION_TTL_DAYS too.
 */
export async function lookupSession(db: DB, token: string, now: Date): Promise<SessionLookup | null> {
  const id = sha256Hex(token);
  const [row] = await db.select().from(session).where(eq(session.id, id));
  if (!row) return null;

  if (new Date(row.expiresAt) <= now) {
    await db.delete(session).where(eq(session.id, id));
    return null;
  }

  const renewThreshold = addDays(now, SESSION_TTL_DAYS - 1);
  let renewed = false;
  if (new Date(row.expiresAt) < renewThreshold) {
    const newExpiresAt = addDays(now, SESSION_TTL_DAYS);
    await db.update(session).set({ expiresAt: newExpiresAt.toISOString() }).where(eq(session.id, id));
    renewed = true;
  }

  return { partnerId: row.partnerId, renewed };
}

/** Deletes the session for a raw token (logout). */
export async function deleteSession(db: DB, token: string): Promise<void> {
  await db.delete(session).where(eq(session.id, sha256Hex(token)));
}

/** Records a failed login attempt from `ip` at `now`. */
export async function recordFailure(db: DB, ip: string, now: Date): Promise<void> {
  await db.insert(loginAttempt).values({ ip, attemptedAt: now.toISOString() });
}

/**
 * Number of login attempts `ip` has left in the current rolling
 * WINDOW_MINUTES window (floored at 0). Opportunistically prunes attempt
 * rows older than the window while it's here.
 */
export async function attemptsLeft(db: DB, ip: string, now: Date): Promise<number> {
  const windowStart = new Date(now.getTime() - WINDOW_MINUTES * 60 * 1000);

  await db.delete(loginAttempt).where(lte(loginAttempt.attemptedAt, windowStart.toISOString()));

  const recent = await db
    .select()
    .from(loginAttempt)
    .where(and(eq(loginAttempt.ip, ip), gt(loginAttempt.attemptedAt, windowStart.toISOString())));

  return Math.max(0, MAX_ATTEMPTS - recent.length);
}

/** Whether `ip` has exhausted its attempts for the current window. */
export async function isLimited(db: DB, ip: string, now: Date): Promise<boolean> {
  return (await attemptsLeft(db, ip, now)) === 0;
}

/** Clears recorded failures for `ip` (called after a successful login). */
export async function clearFailures(db: DB, ip: string): Promise<void> {
  await db.delete(loginAttempt).where(eq(loginAttempt.ip, ip));
}
