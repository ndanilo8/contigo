// Bucket list — dreams grouped next-reunion / someday / done-together
// (README §Interactions "Bucket list", design #6a list / #9a desktop).
// Session-guarded by middleware like every other /api/* route.
//
// Unlike letters (src/lib/letters.ts) or images (src/lib/images.ts), this
// feature's validation/query logic stays INLINE in the two route files
// under src/pages/api/bucket/* rather than living in a shared src/lib
// module — this task's file scope is deliberately limited to
// src/pages/api/bucket/* and src/components/bucket/*, so the small amount
// of duplication between this file, [id].ts, and [id]/done.ts
// (serializeBucketItem, the orig/thumb key patterns) mirrors
// src/pages/api/memories/[id].ts's own documented scope trade-off.
import type { APIRoute } from 'astro';
import { asc } from 'drizzle-orm';
import { getDb } from '../../../db';
import { bucketItem } from '../../../db/schema';
import { json } from '../../../lib/http';

export type BucketItemRow = typeof bucketItem.$inferSelect;

/** The shape sent to the client — never a bare R2 key (photos are
 *  private — see src/lib/r2.ts's module doc), always the img-proxy URL,
 *  matching how memory/letter photos are serialized elsewhere. Both proof
 *  fields are null until the item is checked off (POST .../done). */
export function serializeBucketItem(row: BucketItemRow) {
  return {
    id: row.id,
    title: row.title,
    grp: row.grp,
    addedBy: row.addedBy,
    doneAt: row.doneAt,
    proofThumbUrl: row.proofThumbKey ? `/api/img/${row.proofThumbKey}` : null,
    proofOrigUrl: row.proofR2Key ? `/api/img/${row.proofR2Key}` : null,
  };
}

export const GET: APIRoute = async () => {
  const db = getDb();
  // Stable creation order (id asc) — Bucket.svelte partitions this into
  // the three #6a groups itself and re-sorts the done group by doneAt
  // (most recently completed first); the raw list order here just needs
  // to be deterministic, not display-ready.
  const rows = await db.select().from(bucketItem).orderBy(asc(bucketItem.id));
  return json(rows.map(serializeBucketItem), 200);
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

  if (typeof b.title !== 'string' || !b.title.trim()) {
    return json({ error: 'invalid_title' }, 400);
  }
  // A new item can only ever be created into one of the two "not done yet"
  // groups — 'done' is reached exclusively through POST .../done, which
  // also requires the proof photo + date the check-off flow (#6b) demands.
  if (b.grp !== 'next-reunion' && b.grp !== 'someday') {
    return json({ error: 'invalid_grp' }, 400);
  }

  const db = getDb();
  const [row] = await db
    .insert(bucketItem)
    .values({
      title: b.title.trim(),
      grp: b.grp,
      // The adder is ALWAYS the authenticated session's partner — mirrors
      // src/pages/api/letters/index.ts's `fromPartner` never trusting a
      // client-supplied value.
      addedBy: me.id,
      doneAt: null,
      proofR2Key: null,
      proofThumbKey: null,
    })
    .returning();

  return json(serializeBucketItem(row), 201);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
