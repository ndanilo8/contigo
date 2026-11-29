// Time-capsule letters (README §Interactions "Letters", §State "letter" —
// the emotional core feature AND correctness-critical: a sealed letter's
// body/photos must NEVER reach the client before `opensAt` passes). Every
// exported function that cares about "now" takes it as a parameter (no
// `Date.now()`/ambient time reads anywhere in this module), mirroring
// src/lib/auth.ts's discipline, so the server-enforced sealing boundary is
// exhaustively testable without waiting on a real clock.
import { eq } from 'drizzle-orm';
import type { DB } from '../db';
import { letter, type LetterPhoto } from '../db/schema';
import { wallClock } from './dates';

export type LetterRow = typeof letter.$inferSelect;

/** The shape sent to the client for a still-sealed letter. Deliberately has
 *  NO `body`/`photos`/`openedAt` keys at all (not just `undefined` values —
 *  see serializeLetter()'s object-literal construction below) so a sealed
 *  letter's words can never leak via a stray `JSON.stringify` of a richer
 *  object, a client-side type error, or a future field added carelessly to
 *  a shared base type. */
export interface SealedLetter {
  id: number;
  title: string;
  fromPartner: number;
  sealedAt: string;
  opensAt: string;
  /** Whole days remaining until opensAt — see daysLeft(). */
  daysLeft: number;
  /** How many photos are attached — a COUNT only, never the keys (design
   *  #5c: sealed rows show "· N photo(s) inside"). Safe to expose on an
   *  otherwise-sealed letter because a count carries none of the photo's
   *  content, unlike `photos` (the actual R2 keys), which stays entirely
   *  absent from this shape. */
  photoCount: number;
  sealed: true;
}

/** The shape sent once `opensAt` has passed: everything. */
export interface UnsealedLetter {
  id: number;
  title: string;
  fromPartner: number;
  sealedAt: string;
  opensAt: string;
  body: string;
  photos: LetterPhoto[];
  openedAt: string | null;
  sealed: false;
}

export type SerializedLetter = SealedLetter | UnsealedLetter;

/**
 * Whole days remaining until `opensAt`, ceil'd (1 second left still reads
 * as "1 day left", matching the mockups' "opens in 22d 09h 41m" -> a
 * same-day countdown never shows "0 days"). Clamped at 0 once `opensAt` has
 * passed instead of going negative — callers only ever show this for
 * still-sealed letters, but the clamp keeps the function total.
 *
 * Pure UTC-millisecond math, deliberately anchor-tz-agnostic: the countdown
 * ring (design #5c/#10a) is a relative "how much of the wait is left"
 * indicator, not a wall-clock calendar-date difference (contrast
 * src/lib/dates.ts's ymdDiff, which IS tz-aware for the "years/months/days
 * together" display) — a plain ms delta is the correct and simpler tool
 * here, not a shortcut.
 */
export function daysLeft(opensAt: string, now: Date): number {
  const ms = new Date(opensAt).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/**
 * The single place a `letter` row turns into a client-safe shape. `now <
 * opensAt` (strict) is sealed; `now === opensAt` or later is unsealed — the
 * moment `opensAt` arrives, the letter is readable, per README "sealed
 * letters ... body never sent to client until unlock time".
 */
export function serializeLetter(row: LetterRow, now: Date): SerializedLetter {
  if (now.getTime() < new Date(row.opensAt).getTime()) {
    return {
      id: row.id,
      title: row.title,
      fromPartner: row.fromPartner,
      sealedAt: row.sealedAt,
      opensAt: row.opensAt,
      daysLeft: daysLeft(row.opensAt, now),
      photoCount: row.photos.length,
      sealed: true,
    };
  }
  return {
    id: row.id,
    title: row.title,
    fromPartner: row.fromPartner,
    sealedAt: row.sealedAt,
    opensAt: row.opensAt,
    body: row.body,
    photos: row.photos,
    openedAt: row.openedAt,
    sealed: false,
  };
}

/**
 * Every letter, serialized against `now` and sorted per design #5c: sealed
 * letters first (soonest `opensAt` first — the one about to unlock leads),
 * then unsealed letters (most recently unlocked first, `opensAt` desc).
 */
export async function listLetters(db: DB, now: Date): Promise<SerializedLetter[]> {
  const rows = await db.select().from(letter);
  const serialized = rows.map((row) => serializeLetter(row, now));

  const sealed = serialized.filter((l): l is SealedLetter => l.sealed);
  const unsealed = serialized.filter((l): l is UnsealedLetter => !l.sealed);

  sealed.sort((a, b) => new Date(a.opensAt).getTime() - new Date(b.opensAt).getTime());
  unsealed.sort((a, b) => new Date(b.opensAt).getTime() - new Date(a.opensAt).getTime());

  return [...sealed, ...unsealed];
}

/**
 * Fetches one letter for reading. Returns null for a missing id AND for a
 * still-sealed one — the server-side refusal at the heart of this feature:
 * there is no code path in this function that can return a sealed letter's
 * body, no matter what the caller asks for. On the first successful read
 * (openedAt was null), stamps `openedAt = now` — a second/subsequent open
 * is a no-op on that column (keeps the original "first read" timestamp),
 * per README's opened-letter list showing when it was first read, not last.
 */
export async function openLetter(db: DB, id: number, now: Date): Promise<UnsealedLetter | null> {
  const [row] = await db.select().from(letter).where(eq(letter.id, id));
  if (!row) return null;
  if (now.getTime() < new Date(row.opensAt).getTime()) return null; // still sealed: refuse

  if (!row.openedAt) {
    const openedAt = now.toISOString();
    await db.update(letter).set({ openedAt }).where(eq(letter.id, id));
    row.openedAt = openedAt;
  }

  return serializeLetter(row, now) as UnsealedLetter;
}

/** Thrown by createLetter() for any validation failure; `code` is a stable
 *  machine-readable reason the API route maps straight into a 400 body
 *  (mirrors src/lib/images.ts's named-error-class pattern). */
export class ValidationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
  }
}

export interface NewLetterInput {
  title: string;
  body: string;
  /** ISO datetime string; must be strictly after `now`. */
  opensAt: string;
  /** Always the authenticated session's partner id — the API route is the
   *  only caller and must never forward a client-supplied sender (README:
   *  "sender is ALWAYS the authenticated user"). */
  fromPartner: number;
  photos: LetterPhoto[];
}

function isLetterPhoto(value: unknown): value is LetterPhoto {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as LetterPhoto).key === 'string' &&
    typeof (value as LetterPhoto).thumbKey === 'string'
  );
}

/**
 * Validates and inserts a new letter, sealed as of `now`. Validation order
 * (title -> body -> opensAt -> photos) is arbitrary but fixed, so tests and
 * the API route can rely on which error fires first for a multiply-invalid
 * input.
 */
export async function createLetter(db: DB, input: NewLetterInput, now: Date): Promise<LetterRow> {
  const title = input.title?.trim();
  if (!title) {
    throw new ValidationError('invalid_title', 'title is required');
  }

  const body = input.body?.trim();
  if (!body) {
    throw new ValidationError('invalid_body', 'body is required');
  }

  const opensAtMs = new Date(input.opensAt).getTime();
  if (Number.isNaN(opensAtMs)) {
    throw new ValidationError('invalid_opens_at', 'opens_at must be a valid ISO datetime');
  }
  if (opensAtMs <= now.getTime()) {
    throw new ValidationError('invalid_opens_at', 'opens_at must be in the future');
  }

  const photos = input.photos ?? [];
  if (!Array.isArray(photos) || !photos.every(isLetterPhoto)) {
    throw new ValidationError('invalid_photos', 'photos must be an array of {key, thumbKey}');
  }

  const [row] = await db
    .insert(letter)
    .values({
      title,
      body,
      opensAt: new Date(opensAtMs).toISOString(),
      sealedAt: now.toISOString(),
      fromPartner: input.fromPartner,
      photos,
    })
    .returning();

  return row;
}

/** Thrown by rescheduleLetter() when the letter itself rules the change
 *  out (as opposed to ValidationError, which is about the new date). */
export class RescheduleError extends Error {
  code: 'not_found' | 'not_sender' | 'already_open';
  constructor(code: RescheduleError['code']) {
    super(code);
    this.name = 'RescheduleError';
    this.code = code;
  }
}

/**
 * Moves a still-sealed letter's `opensAt` to another future instant. The
 * letter stays sealed throughout — this only ever changes the day it
 * unlocks, so it can't be used to read anything early:
 *
 *  - only the partner who wrote it may move it (`partnerId` is always the
 *    authenticated session's id, never client-supplied — same rule as
 *    createLetter()'s `fromPartner`). The recipient must not be able to
 *    pull a letter addressed to them forward;
 *  - a letter whose `opensAt` has already passed is open for good and
 *    can't be re-sealed by pushing the date out again;
 *  - the new date must be strictly after `now`, exactly as at compose
 *    time, so "move it to a minute ago" is not an unlock either.
 *
 * `sealedAt` is deliberately left alone: it records when the letter was
 * written, and the list's countdown ring measures progress from it.
 */
export async function rescheduleLetter(db: DB, id: number, partnerId: number, opensAt: string, now: Date): Promise<LetterRow> {
  const [row] = await db.select().from(letter).where(eq(letter.id, id));
  if (!row) throw new RescheduleError('not_found');
  if (row.fromPartner !== partnerId) throw new RescheduleError('not_sender');
  if (now.getTime() >= new Date(row.opensAt).getTime()) throw new RescheduleError('already_open');

  const opensAtMs = new Date(opensAt).getTime();
  if (Number.isNaN(opensAtMs)) {
    throw new ValidationError('invalid_opens_at', 'opens_at must be a valid ISO datetime');
  }
  if (opensAtMs <= now.getTime()) {
    throw new ValidationError('invalid_opens_at', 'opens_at must be in the future');
  }

  const [updated] = await db
    .update(letter)
    .set({ opensAt: new Date(opensAtMs).toISOString() })
    .where(eq(letter.id, id))
    .returning();
  return updated;
}

/**
 * Whether any letter's `openedAt` falls on today's calendar date in
 * `anchorTz` — drives the dashboard's "a letter opened today" card (design
 * #2b). Wall-clock comparison (via src/lib/dates.ts's wallClock), not a UTC
 * date-string slice: an `openedAt` a few hours either side of UTC midnight
 * can be a different calendar day in the anchor tz than in UTC.
 */
export async function openedTodayFlag(db: DB, now: Date, anchorTz: string): Promise<boolean> {
  const rows = await db.select().from(letter);
  const today = wallClock(now, anchorTz);

  return rows.some((row) => {
    if (!row.openedAt) return false;
    const opened = wallClock(new Date(row.openedAt), anchorTz);
    return opened.y === today.y && opened.m === today.m && opened.d === today.d;
  });
}
