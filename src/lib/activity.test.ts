import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../db';
import type { DB } from '../db';
import { bucketItem, letter, memory, partner, song } from '../db/schema';
import { hasNewActivity, mergeMarks, parseMarks, partnerActivity } from './activity';

const ZERO = { letters: 0, memories: 0, bucket: 0, songs: 0 };

async function seedPartners(db: DB): Promise<{ himId: number; herId: number }> {
	const base = { birthday: '1995-01-01', tz: 'Europe/Lisbon', lat: 0, lng: 0, passphraseHash: 'x' };
	const [him] = await db.insert(partner).values({ ...base, name: 'Noah', city: 'Lisbon', gender: 'm', role: 'him' }).returning();
	const [her] = await db.insert(partner).values({ ...base, name: 'Aria', city: 'Berlin', gender: 'f', role: 'her' }).returning();
	return { himId: him.id, herId: her.id };
}

const addLetter = (db: DB, from: number) =>
	db.insert(letter).values({ title: 't', body: 'b', opensAt: '2030-01-01T00:00:00.000Z', sealedAt: '2026-01-01T00:00:00.000Z', fromPartner: from }).returning();
const addMemory = (db: DB, by: number) =>
	db.insert(memory).values({ r2Key: 'k', thumbKey: 't', takenOn: '2026-01-01', addedBy: by, createdAt: '2026-01-01T00:00:00.000Z' }).returning();
const addBucket = (db: DB, by: number) => db.insert(bucketItem).values({ title: 'dream', grp: 'someday', addedBy: by }).returning();
const addSong = (db: DB, by: number) =>
	db.insert(song).values({ spotifyId: 'x', spotifyType: 'track', title: 's', addedBy: by, addedOn: '2026-01-01' }).returning();

describe('partnerActivity', () => {
	it('is all zeros when nothing exists', async () => {
		const db = createTestDb();
		const { himId } = await seedPartners(db);
		expect(await partnerActivity(db, himId)).toEqual(ZERO);
	});

	it("reports the other partner's newest id per kind and ignores my own", async () => {
		const db = createTestDb();
		const { himId, herId } = await seedPartners(db);
		await addLetter(db, himId);
		const [herLetter] = await addLetter(db, herId);
		await addLetter(db, himId); // mine, newer — must not count for me
		const [herMemory] = await addMemory(db, herId);
		await addBucket(db, himId);
		const [herSong] = await addSong(db, herId);

		expect(await partnerActivity(db, himId)).toEqual({ letters: herLetter.id, memories: herMemory.id, bucket: 0, songs: herSong.id });
	});

	it('is symmetric: each partner sees only the other', async () => {
		const db = createTestDb();
		const { himId, herId } = await seedPartners(db);
		const [hisDream] = await addBucket(db, himId);
		const [herDream] = await addBucket(db, herId);
		expect((await partnerActivity(db, himId)).bucket).toBe(herDream.id);
		expect((await partnerActivity(db, herId)).bucket).toBe(hisDream.id);
	});

	it('a delete lowers the mark, and the next add still lands above everything seen before', async () => {
		const db = createTestDb();
		const { himId, herId } = await seedPartners(db);
		await addBucket(db, herId);
		const [second] = await addBucket(db, herId);
		const seen = await partnerActivity(db, himId);
		expect(seen.bucket).toBe(second.id);

		await db.delete(bucketItem).where(eq(bucketItem.id, second.id));
		const afterDelete = await partnerActivity(db, himId);
		expect(hasNewActivity(seen, afterDelete)).toBe(false);

		await addBucket(db, herId);
		const afterAdd = await partnerActivity(db, himId);
		expect(hasNewActivity(mergeMarks(seen, afterDelete), afterAdd)).toBe(true);
	});
});

describe('hasNewActivity / mergeMarks', () => {
	it('is false for identical marks and true when any single kind advances', () => {
		const seen = { letters: 3, memories: 9, bucket: 5, songs: 4 };
		expect(hasNewActivity(seen, { ...seen })).toBe(false);
		for (const k of ['letters', 'memories', 'bucket', 'songs'] as const) {
			expect(hasNewActivity(seen, { ...seen, [k]: seen[k] + 1 })).toBe(true);
		}
	});

	it('mergeMarks never moves a mark backwards', () => {
		expect(mergeMarks({ letters: 3, memories: 9, bucket: 5, songs: 4 }, { letters: 4, memories: 2, bucket: 5, songs: 0 })).toEqual({
			letters: 4,
			memories: 9,
			bucket: 5,
			songs: 4,
		});
	});
});

describe('parseMarks', () => {
	it('accepts a complete set and rejects anything else', () => {
		expect(parseMarks({ letters: 1, memories: 2, bucket: 3, songs: 4 })).toEqual({ letters: 1, memories: 2, bucket: 3, songs: 4 });
		expect(parseMarks(null)).toBeNull();
		expect(parseMarks('x')).toBeNull();
		expect(parseMarks({ letters: 1, memories: 2, bucket: 3 })).toBeNull();
		expect(parseMarks({ letters: 1, memories: 2, bucket: 3, songs: '4' })).toBeNull();
		expect(parseMarks({ letters: -1, memories: 2, bucket: 3, songs: 4 })).toBeNull();
		expect(parseMarks({ letters: 1.5, memories: 2, bucket: 3, songs: 4 })).toBeNull();
	});
});
