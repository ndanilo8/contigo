// Photo memories timeline (README §Interactions "Memories", design #5a/#5b).
// Session-guarded by middleware like every other /api/* route.
//
// Unlike letters (src/lib/letters.ts) or images (src/lib/images.ts), this
// feature's validation/query logic stays INLINE in the two route files
// under src/pages/api/memories/ rather than living in a shared src/lib
// module — Task 14's file scope is deliberately limited to
// src/pages/api/memories/* and src/components/memories/*, so the small
// amount of duplication between this file and [id].ts (isValidYmd,
// serializeMemory) is a scope trade-off, not an oversight.
import type { APIRoute } from 'astro';
import { desc } from 'drizzle-orm';
import { getDb } from '../../../db';
import { memory } from '../../../db/schema';
import { json } from '../../../lib/http';

export type MemoryRow = typeof memory.$inferSelect;

/** `YYYY-MM-DD` AND a real calendar date (rejects e.g. `2026-02-30`, which
 *  `/^\d{4}-\d{2}-\d{2}$/` alone would let through). `takenOn` is a plain
 *  wall-clock calendar date (like `partner.birthday`/`couple.anniversary`),
 *  never an instant — no timezone is involved in validating it. */
const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export function isValidYmd(s: string): boolean {
  if (!YMD_PATTERN.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Mirrors src/pages/api/img/[...key].ts's KEY_PATTERN, narrowed to the one
// prefix each field is allowed to reference: a memory's `r2Key` must look
// like an original upload's key, its `thumbKey` like that upload's
// thumbnail — neither may point at the other's prefix or at `avatars/`.
// This is a SHAPE check only, not an ownership/existence check: it
// confirms the string matches orig/... or thumb/..., not that the key was
// actually produced by this memory's own upload, or even by this feature
// at all — e.g. a key copied from a letter's photo (also under orig/ or
// thumb/, and letters' own isLetterPhoto() in src/lib/letters.ts checks
// even less: just that key/thumbKey are strings) would pass here. That
// cross-feature reference isn't prevented; it's accepted under this app's
// trusted two-partner threat model (see src/lib/r2.ts's module doc) —
// both partners are already fully authenticated by the time either route
// runs, so no adversarial actor is being defended against, only malformed
// input.
const ORIG_KEY_PATTERN = /^orig\/[A-Za-z0-9._-]+$/;
const THUMB_KEY_PATTERN = /^thumb\/[A-Za-z0-9._-]+$/;

/** The shape sent to the client: never a bare R2 key (photos are private —
 *  see src/lib/r2.ts's module doc), always the img-proxy URL, matching how
 *  letters' `LetterPhoto` and every other photo reference in this app work. */
export function serializeMemory(row: MemoryRow) {
  return {
    id: row.id,
    thumbUrl: `/api/img/${row.thumbKey}`,
    origUrl: `/api/img/${row.r2Key}`,
    takenOn: row.takenOn,
    place: row.place,
    caption: row.caption,
    addedBy: row.addedBy,
    visitTag: row.visitTag,
    createdAt: row.createdAt,
    lat: row.lat,
    lng: row.lng,
  };
}

/** `-90..90` / `-180..180` — the same range check `/api/geocode.ts` applies
 *  to its own query params, reused here so a memory row can never store an
 *  out-of-range coordinate regardless of which route wrote it. */
function isValidLat(n: number): boolean {
  return Number.isFinite(n) && n >= -90 && n <= 90;
}
function isValidLng(n: number): boolean {
  return Number.isFinite(n) && n >= -180 && n <= 180;
}

export const GET: APIRoute = async () => {
  const db = getDb();
  // Newest taken-on first (createdAt as a tiebreak for same-day entries);
  // the client (Memories.svelte) re-groups this by month itself, but a
  // sensible default order keeps the raw list useful on its own.
  const rows = await db.select().from(memory).orderBy(desc(memory.takenOn), desc(memory.createdAt));
  return json(rows.map(serializeMemory), 200);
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

  if (typeof b.key !== 'string' || !ORIG_KEY_PATTERN.test(b.key)) {
    return json({ error: 'invalid_key' }, 400);
  }
  if (typeof b.thumbKey !== 'string' || !THUMB_KEY_PATTERN.test(b.thumbKey)) {
    return json({ error: 'invalid_thumb_key' }, 400);
  }
  if (typeof b.takenOn !== 'string' || !isValidYmd(b.takenOn)) {
    return json({ error: 'invalid_taken_on' }, 400);
  }

  if (b.place !== undefined && b.place !== null && typeof b.place !== 'string') {
    return json({ error: 'invalid_place' }, 400);
  }
  if (b.caption !== undefined && b.caption !== null && typeof b.caption !== 'string') {
    return json({ error: 'invalid_caption' }, 400);
  }
  if (b.visitTag !== undefined && b.visitTag !== null && typeof b.visitTag !== 'string') {
    return json({ error: 'invalid_visit_tag' }, 400);
  }

  // GPS-place task: optional, from the client's EXIF read. Both-or-neither
  // — a lone lat or lng is a malformed pair, not a partial coordinate, so
  // it's rejected rather than silently dropped or stored half-null.
  let lat: number | null = null;
  let lng: number | null = null;
  const hasLat = b.lat !== undefined && b.lat !== null;
  const hasLng = b.lng !== undefined && b.lng !== null;
  if (hasLat !== hasLng) {
    return json({ error: hasLat ? 'invalid_lng' : 'invalid_lat' }, 400);
  }
  if (hasLat && hasLng) {
    if (typeof b.lat !== 'number' || !isValidLat(b.lat)) {
      return json({ error: 'invalid_lat' }, 400);
    }
    if (typeof b.lng !== 'number' || !isValidLng(b.lng)) {
      return json({ error: 'invalid_lng' }, 400);
    }
    lat = b.lat;
    lng = b.lng;
  }

  const place = typeof b.place === 'string' && b.place.trim() ? b.place.trim() : null;
  const caption = typeof b.caption === 'string' && b.caption.trim() ? b.caption.trim() : null;
  const visitTag = typeof b.visitTag === 'string' && b.visitTag.trim() ? b.visitTag.trim() : null;

  const db = getDb();
  const [row] = await db
    .insert(memory)
    .values({
      r2Key: b.key,
      thumbKey: b.thumbKey,
      takenOn: b.takenOn,
      place,
      caption,
      // The adder is ALWAYS the authenticated session's partner — mirrors
      // src/pages/api/letters/index.ts's `fromPartner` never trusting a
      // client-supplied value.
      addedBy: me.id,
      visitTag,
      createdAt: new Date().toISOString(),
      lat,
      lng,
    })
    .returning();

  return json(serializeMemory(row), 201);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
