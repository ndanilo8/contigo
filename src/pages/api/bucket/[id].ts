// Single bucket item edit/delete (README §Interactions "Bucket list",
// design #6a). Session-guarded by middleware like every other /api/*
// route. See index.ts's header comment for why serializeBucketItem is
// duplicated here rather than shared from that file.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { bucketItem } from '../../../db/schema';
import { json } from '../../../lib/http';

type BucketItemRow = typeof bucketItem.$inferSelect;

function serializeBucketItem(row: BucketItemRow) {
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

/**
 * Edits title and/or moves an item between the two "not done yet" groups
 * (next-reunion <-> someday). `grp` here is deliberately narrower than the
 * column's own enum: 'done' is never a legal value through this route —
 * reaching it requires the proof photo + date the check-off flow demands
 * (POST .../done), and once an item IS done, its group can no longer be
 * changed through this route either (409 already_done) — a done item's
 * `doneAt`/proof keys are load-bearing for the memory row .../done created
 * alongside it (see that route's own comment), so silently un-doing it via
 * a bare grp PATCH would leave that pairing inconsistent. Editing just the
 * title of an already-done item (fixing a typo) is still allowed — only a
 * `grp` change is blocked.
 *
 * At least one recognized key must be present, or this 400s rather than
 * silently no-op-ing (mirrors src/pages/api/songs/[id].ts's PATCH).
 */
export const PATCH: APIRoute = async ({ params, request }) => {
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
  if (typeof body !== 'object' || body === null) {
    return json({ error: 'invalid_body' }, 400);
  }
  const b = body as Record<string, unknown>;

  const hasTitle = 'title' in b;
  const hasGrp = 'grp' in b;
  if (!hasTitle && !hasGrp) {
    return json({ error: 'invalid_body' }, 400);
  }
  if (hasTitle && (typeof b.title !== 'string' || !b.title.trim())) {
    return json({ error: 'invalid_title' }, 400);
  }
  if (hasGrp && b.grp !== 'next-reunion' && b.grp !== 'someday') {
    return json({ error: 'invalid_grp' }, 400);
  }

  const db = getDb();
  const [existing] = await db.select().from(bucketItem).where(eq(bucketItem.id, id));
  if (!existing) {
    return json({ error: 'not_found' }, 404);
  }
  if (hasGrp && existing.grp === 'done') {
    return json({ error: 'already_done' }, 409);
  }

  const updates: Partial<Pick<BucketItemRow, 'title' | 'grp'>> = {};
  if (hasTitle) updates.title = (b.title as string).trim();
  if (hasGrp) updates.grp = b.grp as 'next-reunion' | 'someday';

  const [row] = await db.update(bucketItem).set(updates).where(eq(bucketItem.id, id)).returning();

  return json(serializeBucketItem(row), 200);
};

/**
 * Deletes the bucket row only — never its R2 proof objects.
 *
 * A not-done item has no proof keys at all (nothing to delete). A DONE
 * item's proof photo was, at check-off time, ALSO inserted as its own
 * memory row referencing the same r2Key/thumbKey (POST .../done, in the
 * same transaction) — per the README, "done items keep photo and also
 * land in Memories". That memory row is a fully independent record from
 * this point on: deleting the bucket item is "remove this from the
 * bucket list", not "undo the memory it created". The simple ownership
 * rule this route follows: once an item is done, its photo belongs to the
 * memory, and only a memory delete (src/pages/api/memories/[id].ts, out of
 * this task's scope) ever calls deleteObject on those keys. Deleting the
 * R2 objects here would silently break that memory's photo.
 */
export const DELETE: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

  const db = getDb();
  const [row] = await db.select().from(bucketItem).where(eq(bucketItem.id, id));
  if (!row) {
    return json({ error: 'not_found' }, 404);
  }

  await db.delete(bucketItem).where(eq(bucketItem.id, id));

  return json({ ok: true }, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'PATCH, DELETE' });
