// Single song edit/pin/delete (README §Interactions "Songs", design #6c
// "our song" pinned card). Session-guarded by middleware like every other
// /api/* route. See index.ts's header comment for why serializeSong is
// duplicated here rather than shared from that file (mirrors
// src/pages/api/memories/[id].ts's own documented trade-off).
import type { APIRoute } from 'astro';
import { eq, ne } from 'drizzle-orm';
import { getDb } from '../../../db';
import { song } from '../../../db/schema';
import { json } from '../../../lib/http';

type SongRow = typeof song.$inferSelect;

function serializeSong(row: SongRow) {
  return {
    id: row.id,
    spotifyId: row.spotifyId,
    spotifyType: row.spotifyType,
    title: row.title,
    artist: row.artist,
    note: row.note,
    addedBy: row.addedBy,
    addedOn: row.addedOn,
    isOurSong: row.isOurSong,
    thumbnailUrl: row.thumbnailUrl,
  };
}

/**
 * Edits a song's note, and/or pins/unpins it as "our song". `isOurSong:
 * true` is transactional: it clears every OTHER row's flag first so at
 * most one song is ever pinned at once (design #6c shows exactly one
 * pinned card) — mirrors src/pages/api/setup/index.ts's use of
 * db.transaction for its own multi-row invariant. `isOurSong: false` just
 * unpins this row alone (no other row needs touching for that direction).
 * At least one recognized key must be present, or this 400s rather than
 * silently no-op-ing (mirrors src/pages/api/memories/[id].ts's PATCH).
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

  const hasNote = 'note' in b;
  const hasPin = 'isOurSong' in b;
  if (!hasNote && !hasPin) {
    return json({ error: 'invalid_body' }, 400);
  }
  if (hasNote && typeof b.note !== 'string') {
    return json({ error: 'invalid_note' }, 400);
  }
  if (hasPin && typeof b.isOurSong !== 'boolean') {
    return json({ error: 'invalid_is_our_song' }, 400);
  }

  const db = getDb();

  const row = db.transaction((tx) => {
    const existing = tx.select().from(song).where(eq(song.id, id)).all()[0];
    if (!existing) return undefined;

    if (hasPin && b.isOurSong === true) {
      // Clear every other row's flag first so this insert can never leave
      // two rows pinned at once, even momentarily within the transaction.
      tx.update(song).set({ isOurSong: false }).where(ne(song.id, id)).run();
    }

    const updates: Partial<{ note: string; isOurSong: boolean }> = {};
    if (hasNote) updates.note = (b.note as string).trim();
    if (hasPin) updates.isOurSong = b.isOurSong as boolean;

    tx.update(song).set(updates).where(eq(song.id, id)).run();
    return tx.select().from(song).where(eq(song.id, id)).all()[0];
  });

  if (!row) {
    return json({ error: 'not_found' }, 404);
  }

  return json(serializeSong(row), 200);
};

export const DELETE: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return json({ error: 'not_found' }, 404);
  }

  const db = getDb();
  const [row] = await db.select().from(song).where(eq(song.id, id));
  if (!row) {
    return json({ error: 'not_found' }, 404);
  }

  await db.delete(song).where(eq(song.id, id));

  return json({ ok: true }, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'PATCH, DELETE' });
