// Change-your-own-passphrase (Task 18, design #4b "your phrase · change").
// Requires the CURRENT passphrase (re-authentication, not just a session
// cookie, before rotating the credential that IS the login) and a new one
// that's both >=4 chars (matches the setup wizard's own `too_short` floor,
// src/pages/api/setup/index.ts) and different from the OTHER partner's
// current phrase (same reasoning as that route's own same_passphrase
// check: identical phrases make verifyPassphrase() unable to tell the two
// partners apart at login).
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { partner } from '../../../db/schema';
import { hashPassphrase, verifyPassphrase } from '../../../lib/auth';
import { json } from '../../../lib/http';

interface Body {
  current: string;
  next: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export const POST: APIRoute = async ({ request, locals }) => {
  const me = locals.partner;
  if (!me) return json({ error: 'unauthenticated' }, 401);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'malformed_json' }, 400);
  }
  if (!isPlainObject(raw) || typeof raw.current !== 'string' || typeof raw.next !== 'string') {
    return json({ error: 'invalid_body' }, 400);
  }
  const { current, next }: Body = { current: raw.current, next: raw.next };

  const db = getDb();

  // Re-verify the CURRENT phrase against the SESSION partner specifically
  // — verifyPassphrase() checks both partners' hashes (it has to, to
  // resolve who's logging in at /login), but here a phrase that happens to
  // match the OTHER partner's current phrase must NOT be accepted as "my
  // current phrase" just because *some* row verified; compare the returned
  // row's id back against `me.id`.
  const matched = await verifyPassphrase(db, current);
  if (!matched || matched.id !== me.id) {
    return json({ error: 'wrong_current' }, 400);
  }

  if (next.length < 4) {
    return json({ error: 'too_short' }, 400);
  }

  // Must differ from the OTHER partner's CURRENT phrase (not from your own
  // old one — replaying your existing phrase as its own "new" value is
  // harmless and not worth rejecting).
  const otherMatch = await verifyPassphrase(db, next);
  if (otherMatch && otherMatch.id !== me.id) {
    return json({ error: 'same_as_partner' }, 400);
  }

  const newHash = await hashPassphrase(next);
  await db.update(partner).set({ passphraseHash: newHash }).where(eq(partner.id, me.id));

  return json({ ok: true }, 200);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
