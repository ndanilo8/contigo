import type { APIRoute } from 'astro';
import { and, asc, eq, gt } from 'drizzle-orm';
import type { DB } from '../../db';
import { getDb } from '../../db';
import { loginAttempt } from '../../db/schema';
import { json } from '../../lib/http';
import {
  attemptsLeft,
  clearFailures,
  createSession,
  isLimited,
  recordFailure,
  setSessionCookie,
  verifyPassphrase,
  WINDOW_MINUTES,
} from '../../lib/auth';
import { avatarUrlFor } from '../../lib/safe';

/**
 * Minutes (ceil'd, minimum 1) until the oldest attempt counted against `ip`
 * in the current rolling window ages out of it — i.e. how long the caller
 * must wait before isLimited() would flip back to false. Only meaningful
 * when the caller has already established `ip` is currently limited; falls
 * back to WINDOW_MINUTES if (unexpectedly) no counted attempt is found.
 */
async function retryAfterMinutes(db: DB, ip: string, now: Date): Promise<number> {
  const windowStart = new Date(now.getTime() - WINDOW_MINUTES * 60 * 1000);
  const [oldest] = await db
    .select()
    .from(loginAttempt)
    .where(and(eq(loginAttempt.ip, ip), gt(loginAttempt.attemptedAt, windowStart.toISOString())))
    .orderBy(asc(loginAttempt.attemptedAt))
    .limit(1);

  if (!oldest) return WINDOW_MINUTES;

  const freesAt = new Date(oldest.attemptedAt).getTime() + WINDOW_MINUTES * 60 * 1000;
  return Math.max(1, Math.ceil((freesAt - now.getTime()) / (60 * 1000)));
}

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    // Request body wasn't parseable JSON at all.
    return json({ error: 'malformed_json' }, 400);
  }

  if (typeof body !== 'object' || body === null || typeof (body as Record<string, unknown>).phrase !== 'string') {
    // Valid JSON, but not the `{phrase: string}` shape this route expects.
    return json({ error: 'invalid_body' }, 400);
  }
  const { phrase } = body as { phrase: string };

  const db = getDb();
  const ip = locals.clientIp;
  const now = new Date();

  if (await isLimited(db, ip, now)) {
    const retryAfterMin = await retryAfterMinutes(db, ip, now);
    return json({ error: 'rate_limited', retryAfterMin }, 429);
  }

  const matchedPartner = await verifyPassphrase(db, phrase);

  if (!matchedPartner) {
    await recordFailure(db, ip, now);
    const left = await attemptsLeft(db, ip, now);
    return json({ error: 'wrong_phrase', attemptsLeft: left }, 401);
  }

  await clearFailures(db, ip);
  const token = await createSession(db, matchedPartner.id, now);
  setSessionCookie(cookies, token);

  const avatarUrl = avatarUrlFor(matchedPartner);

  return json(
    {
      name: matchedPartner.name,
      gender: matchedPartner.gender,
      role: matchedPartner.role,
      avatarUrl,
    },
    200,
  );
};

// Any method other than POST (middleware already lets /api/login through
// unauthenticated for both).
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
