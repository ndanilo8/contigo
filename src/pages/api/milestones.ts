// Milestones — three fixed glow-circle stations (README §Interactions
// "Milestones", design #3c/#3d, #2b "HITOS"). Session-guarded by
// middleware like every other /api/* route. There's no createMilestone —
// the three `kind` rows are seeded once (src/db/seed-dev.ts /
// migrations), never inserted or deleted here; this route only reads them
// and PATCHes one at a time. No separate src/lib/milestones.ts: the only
// two operations (list, patch-one-by-kind) are a couple of Drizzle calls
// each, thin enough that a lib module would just be indirection.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db';
import { milestone } from '../../db/schema';
import { json } from '../../lib/http';
import { deleteObject } from '../../lib/r2';

type MilestoneKind = 'together' | 'engaged' | 'married';
const KIND_VALUES: MilestoneKind[] = ['together', 'engaged', 'married'];

/** The shape sent to the client: `photoR2Key` (the orig key — milestones
 *  have no separate thumb column, see PATCH below) becomes a `photoUrl`
 *  through the private image proxy, same as every other photo in the app
 *  (README: "nothing ever hands an R2 URL to the client"). */
interface MilestoneRow {
  kind: MilestoneKind;
  date: string | null;
  caption: string | null;
  photoUrl: string | null;
}

function toMilestoneRow(row: typeof milestone.$inferSelect): MilestoneRow {
  return {
    kind: row.kind,
    date: row.date,
    caption: row.caption,
    photoUrl: row.photoR2Key ? `/api/img/${row.photoR2Key}` : null,
  };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Rejects strings that merely match the YYYY-MM-DD shape but aren't a
 *  real calendar date (e.g. 2023-02-30) — `Date.UTC` silently rolls those
 *  over into the next month, so the round-trip catches it. */
function isValidCalendarDate(s: string): boolean {
  if (!DATE_PATTERN.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Uploads (src/pages/api/upload.ts) always hand back an `orig/<uuid>.<ext>`
// key — milestones store that key directly (the schema has only
// `photo_r2_key`, no companion thumb column), so this is deliberately
// narrower than the image proxy's own KEY_PATTERN (which also accepts
// `thumb/`/`avatars/` for other callers).
const PHOTO_KEY_PATTERN = /^orig\/[A-Za-z0-9._-]+$/;

/** The inverse of `newImageKeys()` (src/lib/images.ts): every upload mints
 *  an `orig/<uuid>.<ext>` + `thumb/<uuid>.webp` pair sharing one uuid, and
 *  milestones only ever store the orig half (no thumb column on this
 *  table). To clean up a thumb that's about to become unreferenced, this
 *  re-derives its key from the orig key alone rather than needing a
 *  second stored column. Returns null for anything not shaped like an
 *  orig key (defensive; PHOTO_KEY_PATTERN already guarantees the shape
 *  for values that reach here). */
function deriveThumbKey(origKey: string): string | null {
  const m = /^orig\/(.+)\.[^./]+$/.exec(origKey);
  return m ? `thumb/${m[1]}.webp` : null;
}

export const GET: APIRoute = async () => {
  const db = getDb();
  const rows = await db.select().from(milestone);
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  // Fixed, deliberate order (together -> engaged -> married) regardless of
  // insertion/id order in the db, so the client never has to re-sort.
  const ordered = KIND_VALUES.map((k) => byKind.get(k))
    .filter((r): r is (typeof rows)[number] => !!r)
    .map(toMilestoneRow);
  return json(ordered, 200);
};

export const PATCH: APIRoute = async ({ request }) => {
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

  if (typeof b.kind !== 'string' || !KIND_VALUES.includes(b.kind as MilestoneKind)) {
    return json({ error: 'invalid_kind' }, 400);
  }
  const kind = b.kind as MilestoneKind;

  const updates: Partial<typeof milestone.$inferInsert> = {};

  // Setting a date is what "lights" a station (README: unlit = no date);
  // sending a *different* date on an already-lit row is the UI's "edit
  // date" affordance (MilestoneDetail.svelte) — both go through this same
  // branch. What's deliberately absent is any path back to null: `typeof
  // b.date !== 'string'` rejects an explicit `date: null` the same as any
  // other non-string, so this PATCH can set or change a date but never
  // clear one. That's intentional (owner feedback: un-lighting a
  // milestone isn't a flow we want), not an oversight — if a future
  // caller genuinely needs to un-light one, this is the one line that'd
  // need to relax, still gated behind its own explicit `null` check like
  // `photoKey` already does below.
  if ('date' in b) {
    if (typeof b.date !== 'string' || !isValidCalendarDate(b.date)) {
      return json({ error: 'invalid_date' }, 400);
    }
    // Milestones commemorate things that happened — a future date makes no
    // sense and the UI already caps its picker at today. The server is the
    // authority, so enforce it here too (UTC date-string comparison is
    // sufficient at day granularity; a legit "today" in any tz is never
    // more than one calendar day ahead of UTC, so allow tomorrow-UTC).
    const todayUtc = new Date().toISOString().slice(0, 10);
    const maxAllowed = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    if (b.date > maxAllowed) {
      return json({ error: 'future_date', todayUtc }, 400);
    }
    updates.date = b.date;
  }

  // Caption ("words", #3d) can be cleared: an explicit `null` or an
  // empty/whitespace-only string both store as `null` (the detail modal's
  // "no words yet" placeholder), matching how a person would actually
  // clear a text field vs. leaving a stray "" in the db.
  if ('caption' in b) {
    if (b.caption !== null && typeof b.caption !== 'string') {
      return json({ error: 'invalid_caption' }, 400);
    }
    const trimmed = typeof b.caption === 'string' ? b.caption.trim() : '';
    updates.caption = trimmed.length > 0 ? trimmed : null;
  }

  // photoKey: explicit `null` clears the photo (the UI's "change photo"
  // flow never sends null itself, but this is how any caller — e.g. test
  // cleanup — can detach one). A string must be an `orig/...` key from
  // POST /api/upload.
  if ('photoKey' in b) {
    if (b.photoKey !== null && (typeof b.photoKey !== 'string' || !PHOTO_KEY_PATTERN.test(b.photoKey))) {
      return json({ error: 'invalid_photo_key' }, 400);
    }
    updates.photoR2Key = b.photoKey as string | null;
  }

  if (Object.keys(updates).length === 0) {
    return json({ error: 'invalid_body' }, 400);
  }

  const db = getDb();

  // Only read when a photoKey change is actually in play — this is the
  // one field whose PATCH has an R2 side effect, so it's the only case
  // that needs the row's *previous* state (an UPDATE...RETURNING only
  // ever hands back the new one).
  let previousPhotoKey: string | null = null;
  if ('photoKey' in b) {
    const [existing] = await db.select({ photoR2Key: milestone.photoR2Key }).from(milestone).where(eq(milestone.kind, kind));
    previousPhotoKey = existing?.photoR2Key ?? null;
  }

  const [row] = await db.update(milestone).set(updates).where(eq(milestone.kind, kind)).returning();
  if (!row) {
    // Defensive only: the three kind rows are seeded once and never
    // deleted, so this shouldn't be reachable outside a broken/empty db.
    return json({ error: 'not_found' }, 404);
  }

  // Best-effort orphan cleanup (mirrors DELETE /api/memories/[id]'s
  // deleteObject().catch(console.error) pattern) — the db row is already
  // committed, so an R2 failure here doesn't fail the request, only logs
  // for follow-up. A photoKey change always makes TWO objects orphaned,
  // not one: the replaced photo's orig + its derived thumb, AND the
  // brand-new upload's own thumb (POST /api/upload always mints an
  // orig+thumb pair, but milestones never store/reference the thumb half
  // at all — see deriveThumbKey() above — so every single photoKey set,
  // first-time or replacement, strands a thumb unless swept here).
  if ('photoKey' in b && updates.photoR2Key !== previousPhotoKey) {
    const orphaned: string[] = [];
    if (previousPhotoKey) {
      orphaned.push(previousPhotoKey);
      const oldThumb = deriveThumbKey(previousPhotoKey);
      if (oldThumb) orphaned.push(oldThumb);
    }
    if (updates.photoR2Key) {
      const newThumb = deriveThumbKey(updates.photoR2Key);
      if (newThumb) orphaned.push(newThumb);
    }
    await Promise.all(
      orphaned.map((key) =>
        deleteObject(key).catch((err) => console.error('PATCH /api/milestones: deleteObject failed:', key, err)),
      ),
    );
  }

  return json(toMilestoneRow(row), 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, PATCH' });
