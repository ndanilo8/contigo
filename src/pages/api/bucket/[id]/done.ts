// Check-off flow (README §Interactions "Bucket list", design #6b): proof
// photo + EXIF-prefilled date -> the item moves into the done-together
// group AND, per the README ("done items keep photo and also land in
// Memories"), a memory row is created alongside it in the SAME
// transaction — the two rows share the exact photo (same r2Key/thumbKey),
// so either both writes land or neither does; a bucket item marked done
// with no corresponding memory (or vice versa) would be a data
// inconsistency the rest of the app has no way to detect or repair.
//
// Session-guarded by middleware like every other /api/* route. The
// orig/thumb key-shape patterns and isValidYmd below are duplicated from
// src/pages/api/memories/index.ts rather than shared from a src/lib
// module — see ../index.ts's header comment for why this feature keeps its
// validation inline.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../../db';
import { bucketItem, memory } from '../../../../db/schema';
import { json } from '../../../../lib/http';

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

// Mirrors src/pages/api/img/[...key].ts's KEY_PATTERN, narrowed to the one
// prefix each field is allowed to reference — see
// src/pages/api/memories/index.ts's own copy of this pair for the full
// "shape check only, not an ownership check" rationale (same trusted
// two-partner threat model applies here).
const ORIG_KEY_PATTERN = /^orig\/[A-Za-z0-9._-]+$/;
const THUMB_KEY_PATTERN = /^thumb\/[A-Za-z0-9._-]+$/;

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
function isValidYmd(s: string): boolean {
  if (!YMD_PATTERN.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// GPS-place task: mirrors src/pages/api/memories/index.ts's own copy of
// this pair — see that file for the range rationale.
function isValidLat(n: number): boolean {
  return Number.isFinite(n) && n >= -90 && n <= 90;
}
function isValidLng(n: number): boolean {
  return Number.isFinite(n) && n >= -180 && n <= 180;
}

export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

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
  if (typeof b.doneOn !== 'string' || !isValidYmd(b.doneOn)) {
    return json({ error: 'invalid_done_on' }, 400);
  }

  // GPS-place task: optional, additive — CheckOff.svelte sends these when
  // the proof photo carried an EXIF GPS tag (and `place`, its geocoded
  // text). Same both-or-neither coordinate validation as
  // src/pages/api/memories/index.ts's POST.
  if (b.place !== undefined && b.place !== null && typeof b.place !== 'string') {
    return json({ error: 'invalid_place' }, 400);
  }
  const place = typeof b.place === 'string' && b.place.trim() ? b.place.trim() : null;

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

  const db = getDb();
  const nowIso = new Date().toISOString();

  // db.transaction's callback runs synchronously (better-sqlite3), so both
  // writes commit or roll back together — mirrors
  // src/pages/api/songs/[id].ts's PATCH use of the same transaction shape
  // for its own multi-statement invariant.
  const result = db.transaction((tx) => {
    const existing = tx.select().from(bucketItem).where(eq(bucketItem.id, id)).all()[0];
    if (!existing) {
      return { error: 'not_found' as const };
    }
    if (existing.grp === 'done') {
      // Idempotency guard: checking off an already-done item again would
      // both overwrite its original proof/date AND insert a second,
      // duplicate memory row for the same accomplishment.
      return { error: 'already_done' as const };
    }

    tx.update(bucketItem)
      .set({
        grp: 'done',
        doneAt: b.doneOn as string,
        proofR2Key: b.key as string,
        proofThumbKey: b.thumbKey as string,
      })
      .where(eq(bucketItem.id, id))
      .run();

    tx.insert(memory)
      .values({
        r2Key: b.key as string,
        thumbKey: b.thumbKey as string,
        takenOn: b.doneOn as string,
        // GPS-place task: place/lat/lng come from the proof photo's EXIF
        // GPS tag when present (CheckOff.svelte), else stay null exactly
        // as before this task.
        place,
        // The item's own title doubles as the memory's caption — the
        // README's "done items ... also land in Memories" gives this
        // photo no separate caption of its own to draw from.
        caption: existing.title,
        addedBy: me.id,
        visitTag: null,
        createdAt: nowIso,
        lat,
        lng,
      })
      .run();

    const updated = tx.select().from(bucketItem).where(eq(bucketItem.id, id)).all()[0];
    return { row: updated };
  });

  if ('error' in result) {
    return json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
  }

  return json(serializeBucketItem(result.row), 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
