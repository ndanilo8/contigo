// "Has my partner added anything since I last looked?" — the server half
// of the notification chime (src/lib/chime.ts is the browser half).
//
// The answer is four high-water marks: for each kind of thing a partner
// can add (letter, memory, bucket-list dream, song), the highest row id
// among the rows the OTHER partner created. Ids, not timestamps: every
// one of those tables is AUTOINCREMENT (ids only ever grow and are never
// reused, even after a delete), whereas they don't share a creation-time
// column — bucket_item has none at all, song only a calendar date — so
// ids are the one "newer than" signal all four have, with no schema
// change and no clock involved.
//
// What each client has already seen is the client's own business (it
// keeps the last marks it chimed for, per device); the server only ever
// reports the current marks.
import { max, ne } from 'drizzle-orm';
import type { DB } from '../db';
import { bucketItem, letter, memory, song } from '../db/schema';

export interface ActivityMarks {
	letters: number;
	memories: number;
	bucket: number;
	songs: number;
}

export const ACTIVITY_KINDS = ['letters', 'memories', 'bucket', 'songs'] as const satisfies readonly (keyof ActivityMarks)[];

/** Highest id per kind among rows NOT created by `partnerId` (0 when the
 *  other partner hasn't added any). A sealed letter counts like any other:
 *  the mark says one arrived, never what it says. */
export async function partnerActivity(db: DB, partnerId: number): Promise<ActivityMarks> {
	const [[l], [m], [b], [s]] = await Promise.all([
		db.select({ top: max(letter.id) }).from(letter).where(ne(letter.fromPartner, partnerId)),
		db.select({ top: max(memory.id) }).from(memory).where(ne(memory.addedBy, partnerId)),
		db.select({ top: max(bucketItem.id) }).from(bucketItem).where(ne(bucketItem.addedBy, partnerId)),
		db.select({ top: max(song.id) }).from(song).where(ne(song.addedBy, partnerId)),
	]);
	return { letters: l.top ?? 0, memories: m.top ?? 0, bucket: b.top ?? 0, songs: s.top ?? 0 };
}

/** True when any mark in `current` is past what was `seen`. A mark going
 *  DOWN (the partner deleted their newest item) is not news. */
export function hasNewActivity(seen: ActivityMarks, current: ActivityMarks): boolean {
	return ACTIVITY_KINDS.some((k) => current[k] > seen[k]);
}

/** The marks to remember after acknowledging `current`: never lower than
 *  what was already seen, so a delete followed by a new add still counts
 *  as new (its id is higher than anything before it). */
export function mergeMarks(seen: ActivityMarks, current: ActivityMarks): ActivityMarks {
	return {
		letters: Math.max(seen.letters, current.letters),
		memories: Math.max(seen.memories, current.memories),
		bucket: Math.max(seen.bucket, current.bucket),
		songs: Math.max(seen.songs, current.songs),
	};
}

/** Parses marks read back from storage; null for anything that isn't a
 *  complete set of non-negative integers (missing, corrupt, older shape). */
export function parseMarks(raw: unknown): ActivityMarks | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const r = raw as Record<string, unknown>;
	for (const k of ACTIVITY_KINDS) {
		if (typeof r[k] !== 'number' || !Number.isInteger(r[k]) || (r[k] as number) < 0) return null;
	}
	return { letters: r.letters as number, memories: r.memories as number, bucket: r.bucket as number, songs: r.songs as number };
}
