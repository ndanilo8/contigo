// Single letter read (README §Interactions "Letters", design #10b unseal).
// The server-enforced sealing boundary lives in src/lib/letters.ts's
// openLetter() — this route only translates its null/hit outcomes into the
// right HTTP status, and is the one place a 403 `sealed` can come from
// (never a body, not even an error-path leak of one).
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { letter } from '../../../db/schema';
import { json } from '../../../lib/http';
import { openLetter } from '../../../lib/letters';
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

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
