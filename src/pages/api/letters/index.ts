// Letters list + compose (README §Interactions "Letters", design #5c/#5d).
// Session-guarded by middleware like every other /api/* route.
import type { APIRoute } from 'astro';
import { getDb } from '../../../db';
import type { LetterPhoto } from '../../../db/schema';
import { json } from '../../../lib/http';
import { createLetter, listLetters, ValidationError } from '../../../lib/letters';
import { now } from '../../../lib/dates';

export const GET: APIRoute = async () => {
  const db = getDb();
  const letters = await listLetters(db, now());
  return json(letters, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
  // locals.partner is guaranteed non-null here: middleware 401s any
  // unauthenticated /api/* request before this handler ever runs.
  const me = locals.partner!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'malformed_json' }, 400);
  }

  if (typeof body !== 'object' || body === null) {
    return json({ error: 'invalid_body' }, 400);
  }
  const b = body as Record<string, unknown>;

  if (typeof b.title !== 'string' || typeof b.body !== 'string' || typeof b.opens_at !== 'string') {
    return json({ error: 'invalid_body' }, 400);
  }

  const photosInput = b.photos;
  if (photosInput !== undefined && !Array.isArray(photosInput)) {
    return json({ error: 'invalid_body' }, 400);
  }

  const db = getDb();
  try {
    const row = await createLetter(
      db,
      {
        title: b.title,
        body: b.body,
        opensAt: b.opens_at,
        // The sender is ALWAYS the authenticated session's partner — any
        // client-supplied sender is ignored (README: "sender is ALWAYS the
        // authenticated user").
        fromPartner: me.id,
        // Cast, not a trust assumption: this is still unvalidated request
        // JSON at this point — createLetter() itself runtime-checks every
        // entry (isLetterPhoto()) and throws ValidationError('invalid_photos')
        // on anything malformed, caught below.
        photos: (photosInput ?? []) as LetterPhoto[],
      },
      now(),
    );
    return json({ id: row.id, title: row.title, opensAt: row.opensAt, sealedAt: row.sealedAt }, 201);
  } catch (err) {
    if (err instanceof ValidationError) {
      return json({ error: err.code }, 400);
    }
    console.error('POST /api/letters: createLetter failed unexpectedly:', err);
    return json({ error: 'internal_error' }, 500);
  }
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
