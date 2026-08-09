// Single memory edit/delete (README §Interactions "Memories", design #5b).
// Session-guarded by middleware like every other /api/* route. See
// index.ts's header comment for why isValidYmd/serializeMemory are
// duplicated here rather than shared from a lib module.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { memory } from '../../../db/schema';
import { json } from '../../../lib/http';
import { deleteObject } from '../../../lib/r2';

type MemoryRow = typeof memory.$inferSelect;

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
function isValidYmd(s: string): boolean {
  if (!YMD_PATTERN.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function serializeMemory(row: MemoryRow) {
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

/**
 * Edits place/caption/visitTag/takenOn (design #5b's detail view — not in
 * the mockup as a distinct screen, but the task brief calls for editable
 * fields there). Partial: only keys present in the body are updated: a
 * present `null` clears that field, an absent key leaves it untouched. At
 * least one recognized key must be present, or this 400s rather than
 * silently no-op-ing.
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

  const updates: Partial<Pick<MemoryRow, 'place' | 'caption' | 'visitTag' | 'takenOn'>> = {};

  if ('takenOn' in b) {
    if (typeof b.takenOn !== 'string' || !isValidYmd(b.takenOn)) {
      return json({ error: 'invalid_taken_on' }, 400);
    }
    updates.takenOn = b.takenOn;
  }
  if ('place' in b) {
    if (b.place !== null && typeof b.place !== 'string') {
      return json({ error: 'invalid_place' }, 400);
    }
    updates.place = typeof b.place === 'string' && b.place.trim() ? b.place.trim() : null;
  }
  if ('caption' in b) {
    if (b.caption !== null && typeof b.caption !== 'string') {
      return json({ error: 'invalid_caption' }, 400);
    }
    updates.caption = typeof b.caption === 'string' && b.caption.trim() ? b.caption.trim() : null;
  }
  if ('visitTag' in b) {
    if (b.visitTag !== null && typeof b.visitTag !== 'string') {
      return json({ error: 'invalid_visit_tag' }, 400);
    }
    updates.visitTag = typeof b.visitTag === 'string' && b.visitTag.trim() ? b.visitTag.trim() : null;
  }

  if (Object.keys(updates).length === 0) {
    return json({ error: 'invalid_body' }, 400);
  }

  const db = getDb();
  const [row] = await db.update(memory).set(updates).where(eq(memory.id, id)).returning();
  if (!row) {
    return json({ error: 'not_found' }, 404);
  }

  return json(serializeMemory(row), 200);
};

/**
 * Deletes the row AND its R2 objects (orig + thumb) — memories own their
 * photos outright (contrast letters, where Compose.svelte's own TODO notes
 * an uploaded-then-abandoned photo is deliberately left as future cleanup
 * scope; a memory's photo has exactly one owner: the memory row itself, so
 * there's no "still referenced elsewhere" case to worry about).
 */
export const DELETE: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

  const db = getDb();
  const [row] = await db.select().from(memory).where(eq(memory.id, id));
  if (!row) {
    return json({ error: 'not_found' }, 404);
  }

  await db.delete(memory).where(eq(memory.id, id));

  // Best-effort: the DB row (source of truth for "does this memory still
  // exist") is already gone, so an R2 failure here doesn't fail the
  // request — it'd just leave an orphaned object, logged for follow-up.
  await Promise.all([
    deleteObject(row.r2Key).catch((err) => console.error('DELETE /api/memories: deleteObject(orig) failed:', err)),
    deleteObject(row.thumbKey).catch((err) => console.error('DELETE /api/memories: deleteObject(thumb) failed:', err)),
  ]);

  return json({ ok: true }, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'PATCH, DELETE' });
