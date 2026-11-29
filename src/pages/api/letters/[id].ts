// Single letter read (README §Interactions "Letters", design #10b unseal).
// The server-enforced sealing boundary lives in src/lib/letters.ts's
// openLetter() — this route only translates its null/hit outcomes into the
// right HTTP status, and is the one place a 403 `sealed` can come from
// (never a body, not even an error-path leak of one).
//
// PATCH moves a sealed letter's opening date (rescheduleLetter() — sender
// only, still sealed, new date in the future). Its response is the same
// sealed shape the list returns, so it can't carry a body either.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { letter } from '../../../db/schema';
import { json } from '../../../lib/http';
import { openLetter, rescheduleLetter, RescheduleError, serializeLetter, ValidationError } from '../../../lib/letters';
import { now as nowFn } from '../../../lib/dates';

export const GET: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

  const db = getDb();
  const now = nowFn();

  // openLetter() returns null both for "no such letter" and "still sealed"
  // — distinguish them here with one extra existence-only check so a
  // sealed letter gets 403 `sealed` (not a body-shaped 404 that would leak
  // "this id exists" vs "it doesn't" inconsistently either way, but mainly
  // so the client can tell "sealed" apart from "gone" and react correctly:
  // shake + "sealed means sealed" vs. just not found).
  const opened = await openLetter(db, id, now);
  if (opened) {
    return json(opened, 200);
  }

  const [row] = await db.select({ opensAt: letter.opensAt }).from(letter).where(eq(letter.id, id));
  if (!row) {
    return json({ error: 'not_found' }, 404);
  }
  // openLetter() already re-checked opensAt internally; reaching here with
  // an existing row and no `opened` result means it's still sealed.
  return json({ error: 'sealed' }, 403);
};

const RESCHEDULE_STATUS: Record<RescheduleError['code'], number> = {
  not_found: 404,
  not_sender: 403,
  already_open: 409,
};

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  // locals.partner is guaranteed non-null here: middleware 401s any
  // unauthenticated /api/* request before this handler ever runs.
  const me = locals.partner!;

  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'malformed_json' }, 400);
  }
  if (typeof body !== 'object' || body === null || typeof (body as Record<string, unknown>).opens_at !== 'string') {
    return json({ error: 'invalid_body' }, 400);
  }

  const now = nowFn();
  try {
    const row = await rescheduleLetter(getDb(), id, me.id, (body as { opens_at: string }).opens_at, now);
    return json(serializeLetter(row, now), 200);
  } catch (err) {
    if (err instanceof RescheduleError) {
      return json({ error: err.code }, RESCHEDULE_STATUS[err.code]);
    }
    if (err instanceof ValidationError) {
      return json({ error: err.code }, 400);
    }
    console.error(`PATCH /api/letters/${id}: rescheduleLetter failed unexpectedly:`, err);
    return json({ error: 'internal_error' }, 500);
  }
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, PATCH' });
