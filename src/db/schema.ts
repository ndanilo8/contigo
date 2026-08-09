import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

export const couple = sqliteTable('couple', {
  id: integer('id').primaryKey(),
  togetherSinceUtc: text('together_since_utc').notNull(), // ISO
  anchorTz: text('anchor_tz').notNull().default('Europe/Berlin'),
  nextReunion: text('next_reunion'), // YYYY-MM-DD
  anniversary: text('anniversary').notNull(), // MM-DD
});

export const partner = sqliteTable('partner', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  birthday: text('birthday').notNull(), // YYYY-MM-DD
  city: text('city').notNull(),
  tz: text('tz').notNull(),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
  gender: text('gender', { enum: ['m', 'f'] }).notNull(),
  role: text('role', { enum: ['him', 'her'] }).notNull(),
  passphraseHash: text('passphrase_hash').notNull(),
  avatarKey: text('avatar_key'),
  // Task 18 (i18n): per-partner UI language. Additive column, default 'en'
  // so every pre-migration row (both seeded partners) reads back as English
  // without a backfill step — matches the "English default" README stance.
  lang: text('lang', { enum: ['en', 'es', 'pt'] }).notNull().default('en'),
});

export const memory = sqliteTable('memory', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  r2Key: text('r2_key').notNull(),
  thumbKey: text('thumb_key').notNull(),
  takenOn: text('taken_on').notNull(), // YYYY-MM-DD
  place: text('place'),
  caption: text('caption'),
  addedBy: integer('added_by').notNull().references(() => partner.id),
  visitTag: text('visit_tag'),
  createdAt: text('created_at').notNull(),
  // GPS-place task: nullable, additive. Populated only when the source
  // photo carried an EXIF GPS tag (AddMemory.svelte / CheckOff.svelte read
  // it client-side and send it along); every pre-migration row, and every
  // future memory added from a GPS-less photo, reads back as NULL — the
  // maps link (MemoryDetail.svelte) falls back to geocoding `place` by text
  // search when these are absent. Real (float), not integer — same choice
  // as `partner.lat`/`partner.lng`.
  lat: real('lat'),
  lng: real('lng'),
});

// {key, thumbKey}, not a bare key[]: the letters UI (Task 13) needs a
// thumbnail to render in the compose attachment strip and the opened-letter
// view without a second lookup, mirroring how memory/bucket_item each keep
// an explicit *_key + *_thumb_key column pair rather than deriving one from
// the other. `photos` stays a single JSON text column (no migration needed
// for this shape change — SQLite has no schema-level array/object typing to
// alter, only the Drizzle `$type<...>()` annotation changes) instead of a
// separate table since letters never need to query *by* photo.
export interface LetterPhoto {
  key: string;
  thumbKey: string;
}

export const letter = sqliteTable('letter', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  opensAt: text('opens_at').notNull(), // ISO UTC
  sealedAt: text('sealed_at').notNull(),
  fromPartner: integer('from_partner').notNull().references(() => partner.id),
  photos: text('photos', { mode: 'json' }).$type<LetterPhoto[]>().notNull().default([]),
  openedAt: text('opened_at'),
});

export const bucketItem = sqliteTable('bucket_item', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  grp: text('grp', { enum: ['next-reunion', 'someday', 'done'] }).notNull(),
  addedBy: integer('added_by').notNull().references(() => partner.id),
  doneAt: text('done_at'),
  proofR2Key: text('proof_r2_key'),
  proofThumbKey: text('proof_thumb_key'),
});

export const song = sqliteTable('song', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  spotifyId: text('spotify_id').notNull(),
  spotifyType: text('spotify_type', { enum: ['track', 'playlist'] }).notNull(),
  title: text('title').notNull(),
  artist: text('artist').notNull().default(''),
  note: text('note').notNull().default(''),
  addedBy: integer('added_by').notNull().references(() => partner.id),
  addedOn: text('added_on').notNull(),
  isOurSong: integer('is_our_song', { mode: 'boolean' }).notNull().default(false),
  // Nullable, not `.default('')`: unlike `artist`/`note` (always a real,
  // meaningful empty string when absent), a missing thumbnail is a
  // genuinely different case the UI must render differently (a house
  // placeholder tile, not a broken/empty <img>) — see Songs.svelte's
  // `.row-icon`/`.our-song-icon` fallback. Existing pre-migration rows
  // read back as NULL here; no backfill runs for them (documented in
  // api/songs/index.ts's header comment).
  thumbnailUrl: text('thumbnail_url'),
});

export const milestone = sqliteTable('milestone', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ['together', 'engaged', 'married'] }).notNull().unique(),
  date: text('date'), // null = unlit -> "soon" pill
  photoR2Key: text('photo_r2_key'),
  caption: text('caption'),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(), // sha256(token) hex
  partnerId: integer('partner_id').notNull().references(() => partner.id),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const loginAttempt = sqliteTable('login_attempt', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ip: text('ip').notNull(),
  attemptedAt: text('attempted_at').notNull(),
});
