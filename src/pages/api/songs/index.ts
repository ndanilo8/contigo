// Annotated Spotify song list (README §Interactions "Songs", design #6c
// list / #6d add-song). Session-guarded by middleware like every other
// /api/* route.
//
// POST is deliberately two modes, both through the same handler (mirrors
// no other route in this app, but is the natural shape of #6d's flow:
// "paste a link" resolves to a preview FIRST, and only a second, distinct
// submit turns that preview into a saved row):
//   - {url} alone            -> resolve mode: parse + resolveEmbedMeta
//                                (falling back to oEmbed), return a
//                                PREVIEW. No row is created.
//   - {url, title, ...}      -> create mode: title present (even if it's
//                                just the resolved title echoed back
//                                unedited) means "save this", not "look
//                                this up again".
// This keeps the client from re-running the network round trip a second
// time once the user has already seen and (possibly) corrected the
// preview, while still validating the url server-side in BOTH modes —
// resolve mode never persists anything unvalidated, and create mode never
// trusts a client-supplied spotifyId/spotifyType, only the raw url.
//
// `export`ed here but NOT imported by [id].ts — that file duplicates its
// own small serializeSong, mirroring src/pages/api/memories/[id].ts's
// documented trade-off (this task's file scope is src/pages/api/songs/*
// as a whole, so the duplication is between these two route files, not
// across a task boundary).
import type { APIRoute } from 'astro';
import { desc } from 'drizzle-orm';
import { getDb } from '../../../db';
import { song } from '../../../db/schema';
import { json } from '../../../lib/http';
import { parseSpotifyUrl, resolveEmbedMeta, resolveOEmbed } from '../../../lib/spotify';
import { wallClock } from '../../../lib/dates';

export type SongRow = typeof song.$inferSelect;

/** The shape sent to the client for a saved song — every column, since
 *  (unlike letters) nothing here is ever access-controlled by unlock time. */
export function serializeSong(row: SongRow) {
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
    // Nullable — rows created before the thumbnail_url migration (and any
    // row whose resolve genuinely found no image) read back as null; the
    // client renders a house placeholder for those (Songs.svelte's
    // `.row-icon`/`.our-song-icon` fallback), no backfill runs for them.
    thumbnailUrl: row.thumbnailUrl,
  };
}

export const GET: APIRoute = async () => {
  const db = getDb();
  // Most recently added first (addedOn desc, id as a same-day tiebreak) —
  // the client (Songs.svelte) doesn't re-sort; this is the list order.
  const rows = await db.select().from(song).orderBy(desc(song.addedOn), desc(song.id));
  return json(rows.map(serializeSong), 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
  // locals.partner/locals.couple are guaranteed non-null here: middleware
  // 401s any unauthenticated /api/* request before this handler ever runs,
  // and a session can't exist before setup (which creates both) has run.
  const me = locals.partner!;
  const anchorTz = locals.couple!.anchorTz;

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

  if (typeof b.url !== 'string' || !b.url.trim()) {
    return json({ error: 'invalid_url' }, 400);
  }

  const parsed = parseSpotifyUrl(b.url);
  if (!parsed) {
    return json({ error: 'invalid_url' }, 400);
  }

  // {url} alone (no `title` key at all) -> resolve mode: look it up and
  // hand back a preview, don't touch the db. `title` present is what
  // distinguishes "create" from "resolve", even when its value happens to
  // just be the resolved title echoed back — see this file's header
  // comment.
  if (!('title' in b)) {
    // resolveEmbedMeta() (scrapes the embed page's __NEXT_DATA__) is tried
    // FIRST because it's the only source with an artist name at all;
    // resolveOEmbed() (the public oEmbed endpoint) is the fallback when
    // that fails for any reason — title + thumbnail only, no artist, but
    // still enough to preview/save from (README/#6d spec: a resolve
    // failure must not block adding the song).
    const embedMeta = await resolveEmbedMeta(parsed.type, parsed.id);
    if (embedMeta) {
      return json(
        { type: parsed.type, id: parsed.id, title: embedMeta.title, artist: embedMeta.artist, thumbnailUrl: embedMeta.thumbnailUrl },
        200,
      );
    }

    const oembed = await resolveOEmbed(b.url);
    if (!oembed) {
      // 502, not 400: the URL itself is valid, Spotify just didn't answer
      // either lookup (timeout/network/non-2xx/shape change) — retryable,
      // unlike a genuinely malformed url.
      return json({ error: 'resolve_failed' }, 502);
    }
    return json(
      { type: parsed.type, id: parsed.id, title: oembed.title, artist: '', thumbnailUrl: oembed.thumbnailUrl },
      200,
    );
  }

  // Create mode.
  if (typeof b.title !== 'string' || !b.title.trim()) {
    return json({ error: 'invalid_title' }, 400);
  }
  if (b.artist !== undefined && typeof b.artist !== 'string') {
    return json({ error: 'invalid_artist' }, 400);
  }
  if (b.note !== undefined && typeof b.note !== 'string') {
    return json({ error: 'invalid_note' }, 400);
  }
  if (b.thumbnailUrl !== undefined && b.thumbnailUrl !== null && typeof b.thumbnailUrl !== 'string') {
    return json({ error: 'invalid_thumbnail_url' }, 400);
  }

  const db = getDb();
  const w = wallClock(new Date(), anchorTz);
  const addedOn = `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;

  const [row] = await db
    .insert(song)
    .values({
      spotifyId: parsed.id,
      spotifyType: parsed.type,
      title: b.title.trim(),
      // Optional: not every resolve finds an artist (a bare oEmbed
      // fallback, or a playlist with no named author), so this is
      // whatever the preview resolved (possibly further hand-edited by
      // the user) — an empty string is a legitimate "left blank", not an
      // error.
      artist: typeof b.artist === 'string' ? b.artist.trim() : '',
      note: typeof b.note === 'string' ? b.note.trim() : '',
      // The client always sends back exactly the preview's own
      // `thumbnailUrl` (edited fields aside, that value isn't user-
      // editable) — captured here at create time since a later resolve of
      // the same url isn't guaranteed to return the same thing (Spotify's
      // own image CDN URLs can rotate).
      thumbnailUrl: typeof b.thumbnailUrl === 'string' && b.thumbnailUrl.trim() ? b.thumbnailUrl.trim() : null,
      // The adder is ALWAYS the authenticated session's partner — mirrors
      // src/pages/api/letters/index.ts's `fromPartner` never trusting a
      // client-supplied value.
      addedBy: me.id,
      addedOn,
      isOurSong: false,
    })
    .returning();

  return json(serializeSong(row), 201);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
