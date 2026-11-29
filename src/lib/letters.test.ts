import { describe, expect, it } from 'vitest';
import { createTestDb } from '../db';
import { letter, partner } from '../db/schema';
import type { DB } from '../db';
import {
  createLetter,
  daysLeft,
  listLetters,
  openedTodayFlag,
  openLetter,
  rescheduleLetter,
  RescheduleError,
  serializeLetter,
  ValidationError,
} from './letters';

// Every test injects its own clock (`now`) rather than reading Date.now(),
// per the module's own no-ambient-time discipline (mirrors src/lib/auth.ts).

async function seedPartners(db: DB): Promise<{ himId: number; herId: number }> {
  const [him] = await db
    .insert(partner)
    .values({
      name: 'Noah',
      birthday: '1995-01-01',
      city: 'Lisbon',
      tz: 'Europe/Lisbon',
      lat: 38.722,
      lng: -9.139,
      gender: 'm',
      role: 'him',
      passphraseHash: 'x',
    })
    .returning();
  const [her] = await db
    .insert(partner)
    .values({
      name: 'Aria',
      birthday: '1996-01-01',
      city: 'Berlin',
      tz: 'Europe/Berlin',
      lat: 52.52,
      lng: 13.405,
      gender: 'f',
      role: 'her',
      passphraseHash: 'x',
    })
    .returning();
  return { himId: him.id, herId: her.id };
}

async function insertLetter(
  db: DB,
  fromPartner: number,
  overrides: Partial<{
    title: string;
    body: string;
    opensAt: string;
    sealedAt: string;
    openedAt: string | null;
    photos: { key: string; thumbKey: string }[];
  }> = {},
) {
  const [row] = await db
    .insert(letter)
    .values({
      title: overrides.title ?? 'a letter',
      body: overrides.body ?? 'words words words',
      opensAt: overrides.opensAt ?? '2026-01-01T00:00:00.000Z',
      sealedAt: overrides.sealedAt ?? '2025-01-01T00:00:00.000Z',
      fromPartner,
      photos: overrides.photos ?? [],
      openedAt: overrides.openedAt ?? null,
    })
    .returning();
  return row;
}

describe('daysLeft', () => {
  it('ceils the remaining ms to whole days', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    // Exactly 2 days away.
    expect(daysLeft('2026-01-03T00:00:00.000Z', now)).toBe(2);
    // 1 day + 1 second away -> ceils up to 2.
    expect(daysLeft('2026-01-02T00:00:01.000Z', now)).toBe(2);
    // 1 day exactly.
    expect(daysLeft('2026-01-02T00:00:00.000Z', now)).toBe(1);
  });

  it('never returns negative (clamped at 0 once opensAt has passed)', () => {
    const now = new Date('2026-01-05T00:00:00.000Z');
    expect(daysLeft('2026-01-01T00:00:00.000Z', now)).toBe(0);
  });
});

describe('serializeLetter', () => {
  it('sealed shape omits body and photos entirely (not just empty/undefined), but exposes a photo COUNT', () => {
    const now = new Date('2025-06-01T00:00:00.000Z');
    const row = { id: 1, title: 't', body: 'secret words', opensAt: '2025-07-01T00:00:00.000Z', sealedAt: '2025-01-01T00:00:00.000Z', fromPartner: 1, photos: [{ key: 'orig/x.jpg', thumbKey: 'thumb/x.webp' }], openedAt: null };
    const s = serializeLetter(row, now);
    expect(s.sealed).toBe(true);
    expect('body' in s).toBe(false);
    expect('photos' in s).toBe(false);
    expect('openedAt' in s).toBe(false);
    expect('photoCount' in s).toBe(true);
    expect(s).toMatchObject({ id: 1, title: 't', fromPartner: 1, sealedAt: '2025-01-01T00:00:00.000Z', opensAt: '2025-07-01T00:00:00.000Z', photoCount: 1 });
    expect(JSON.stringify(s)).not.toContain('secret words');
    // The count must not be a smuggled-in copy of the keys themselves.
    expect(JSON.stringify(s)).not.toContain('orig/x.jpg');
    expect(JSON.stringify(s)).not.toContain('thumb/x.webp');
  });

  it('sealed photoCount is 0 for a letter with no attachments', () => {
    const now = new Date('2025-06-01T00:00:00.000Z');
    const row = { id: 1, title: 't', body: 'b', opensAt: '2025-07-01T00:00:00.000Z', sealedAt: '2025-01-01T00:00:00.000Z', fromPartner: 1, photos: [], openedAt: null };
    const s = serializeLetter(row, now);
    expect(s.sealed).toBe(true);
    if (s.sealed) expect(s.photoCount).toBe(0);
  });

  it('unsealed shape includes body, photos, and openedAt', () => {
    const now = new Date('2025-07-02T00:00:00.000Z');
    const row = { id: 2, title: 't2', body: 'now readable', opensAt: '2025-07-01T00:00:00.000Z', sealedAt: '2025-01-01T00:00:00.000Z', fromPartner: 1, photos: [], openedAt: null };
    const s = serializeLetter(row, now);
    expect(s.sealed).toBe(false);
    if (!s.sealed) {
      expect(s.body).toBe('now readable');
      expect(s.photos).toEqual([]);
      expect(s.openedAt).toBeNull();
    }
  });

  it('boundary: now exactly equal to opensAt is treated as unsealed (not sealed)', () => {
    const opensAt = '2025-07-01T00:00:00.000Z';
    const now = new Date(opensAt);
    const row = { id: 3, title: 't3', body: 'b', opensAt, sealedAt: '2025-01-01T00:00:00.000Z', fromPartner: 1, photos: [], openedAt: null };
    const s = serializeLetter(row, now);
    expect(s.sealed).toBe(false);
  });
});

describe('listLetters', () => {
  it('sorts sealed first by soonest opensAt, then unsealed by opensAt desc', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00.000Z');

    // Sealed letters (opensAt in the future), out of order on purpose.
    await insertLetter(db, himId, { title: 'sealed-far', opensAt: '2026-03-01T00:00:00.000Z' });
    await insertLetter(db, himId, { title: 'sealed-near', opensAt: '2026-01-15T00:00:00.000Z' });
    // Unsealed letters (opensAt in the past), out of order on purpose.
    await insertLetter(db, himId, { title: 'unsealed-old', opensAt: '2025-01-01T00:00:00.000Z' });
    await insertLetter(db, himId, { title: 'unsealed-recent', opensAt: '2025-12-01T00:00:00.000Z' });

    const list = await listLetters(db, now);
    expect(list.map((l) => l.title)).toEqual(['sealed-near', 'sealed-far', 'unsealed-recent', 'unsealed-old']);
    expect(list.slice(0, 2).every((l) => l.sealed)).toBe(true);
    expect(list.slice(2).every((l) => !l.sealed)).toBe(true);
  });

  it('returns an empty array when there are no letters', async () => {
    const db = createTestDb();
    expect(await listLetters(db, new Date())).toEqual([]);
  });
});

describe('openLetter', () => {
  it('returns null for a missing id', async () => {
    const db = createTestDb();
    expect(await openLetter(db, 999, new Date())).toBeNull();
  });

  it('refuses (returns null) while sealed — the server never hands out a sealed body', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z', body: 'never leak this' });

    const result = await openLetter(db, row.id, new Date('2025-12-31T23:59:59.000Z'));
    expect(result).toBeNull();
  });

  it('sets openedAt exactly once — a second open keeps the first timestamp', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z', body: 'hello' });

    const firstOpenAt = new Date('2026-01-02T00:00:00.000Z');
    const first = await openLetter(db, row.id, firstOpenAt);
    expect(first?.openedAt).toBe(firstOpenAt.toISOString());
    expect(first?.body).toBe('hello');

    const secondOpenAt = new Date('2026-01-05T00:00:00.000Z');
    const second = await openLetter(db, row.id, secondOpenAt);
    expect(second?.openedAt).toBe(firstOpenAt.toISOString());
  });

  it('is unsealed exactly at opensAt (boundary) and returns the full body', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const opensAt = '2026-01-01T00:00:00.000Z';
    const row = await insertLetter(db, himId, { opensAt, body: 'on time' });

    const result = await openLetter(db, row.id, new Date(opensAt));
    expect(result?.body).toBe('on time');
  });
});

describe('createLetter', () => {
  it('creates a letter, stamping sealedAt = now', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00.000Z');

    const row = await createLetter(
      db,
      {
        title: 'for your birthday',
        body: 'mi amor...',
        opensAt: '2026-02-01T00:00:00.000Z',
        fromPartner: himId,
        photos: [{ key: 'orig/a.jpg', thumbKey: 'thumb/a.webp' }],
      },
      now,
    );

    expect(row.sealedAt).toBe(now.toISOString());
    expect(row.title).toBe('for your birthday');
    expect(row.fromPartner).toBe(himId);
    expect(row.photos).toEqual([{ key: 'orig/a.jpg', thumbKey: 'thumb/a.webp' }]);
    expect(row.openedAt).toBeNull();
  });

  it('rejects an empty/whitespace-only title', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await expect(
      createLetter(db, { title: '  ', body: 'b', opensAt: '2026-02-01T00:00:00.000Z', fromPartner: himId, photos: [] }, new Date('2026-01-01T00:00:00.000Z')),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects an empty/whitespace-only body', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await expect(
      createLetter(db, { title: 't', body: '   ', opensAt: '2026-02-01T00:00:00.000Z', fromPartner: himId, photos: [] }, new Date('2026-01-01T00:00:00.000Z')),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects an opensAt that is not in the future (past)', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await expect(
      createLetter(db, { title: 't', body: 'b', opensAt: '2025-01-01T00:00:00.000Z', fromPartner: himId, photos: [] }, new Date('2026-01-01T00:00:00.000Z')),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects an opensAt exactly equal to now (must be strictly future)', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00.000Z');
    await expect(
      createLetter(db, { title: 't', body: 'b', opensAt: now.toISOString(), fromPartner: himId, photos: [] }, now),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects a malformed opensAt', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await expect(
      createLetter(db, { title: 't', body: 'b', opensAt: 'not-a-date', fromPartner: himId, photos: [] }, new Date('2026-01-01T00:00:00.000Z')),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects malformed photos entries', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await expect(
      createLetter(
        db,
        // @ts-expect-error deliberately malformed for the test
        { title: 't', body: 'b', opensAt: '2026-02-01T00:00:00.000Z', fromPartner: himId, photos: ['just-a-string'] },
        new Date('2026-01-01T00:00:00.000Z'),
      ),
    ).rejects.toThrow(ValidationError);
  });
});

describe('rescheduleLetter', () => {
  const NOW = new Date('2025-06-01T00:00:00.000Z');

  it('lets the sender move a sealed letter later, keeping sealedAt and the body untouched', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z', body: 'secret' });

    const updated = await rescheduleLetter(db, row.id, himId, '2026-03-15T00:00:00.000Z', NOW);
    expect(updated.opensAt).toBe('2026-03-15T00:00:00.000Z');
    expect(updated.sealedAt).toBe(row.sealedAt);
    expect(updated.body).toBe('secret');
    expect(updated.openedAt).toBeNull();
  });

  it('lets the sender move a sealed letter earlier, as long as it is still in the future', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z' });

    const updated = await rescheduleLetter(db, row.id, himId, '2025-06-02T00:00:00.000Z', NOW);
    expect(updated.opensAt).toBe('2025-06-02T00:00:00.000Z');
    // Still sealed right now — moving the date is never itself an unlock.
    expect(serializeLetter(updated, NOW).sealed).toBe(true);
  });

  it('refuses the recipient: only the partner who wrote it can move it', async () => {
    const db = createTestDb();
    const { himId, herId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z' });

    await expect(rescheduleLetter(db, row.id, herId, '2025-06-02T00:00:00.000Z', NOW)).rejects.toMatchObject({
      name: 'RescheduleError',
      code: 'not_sender',
    });
    const [after] = await listLetters(db, NOW);
    expect(after.opensAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('refuses a letter that has already opened (no re-sealing), including exactly at opensAt', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2025-06-01T00:00:00.000Z' });

    await expect(rescheduleLetter(db, row.id, himId, '2027-01-01T00:00:00.000Z', NOW)).rejects.toMatchObject({
      code: 'already_open',
    });
  });

  it('rejects a new date that is past, exactly now, or malformed', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const row = await insertLetter(db, himId, { opensAt: '2026-01-01T00:00:00.000Z' });

    for (const bad of ['2025-05-31T00:00:00.000Z', NOW.toISOString(), 'not-a-date']) {
      const err = await rescheduleLetter(db, row.id, himId, bad, NOW).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.code).toBe('invalid_opens_at');
    }
    const [after] = await listLetters(db, NOW);
    expect(after.opensAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('reports a missing id as not_found', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    const err = await rescheduleLetter(db, 999, himId, '2026-01-01T00:00:00.000Z', NOW).catch((e) => e);
    expect(err).toBeInstanceOf(RescheduleError);
    expect(err.code).toBe('not_found');
  });
});

describe('openedTodayFlag', () => {
  it('is true when a letter was opened today in the anchor tz', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    // Opened at 13:00 Berlin time on 2026-01-01 (12:00 UTC).
    await insertLetter(db, himId, { opensAt: '2025-01-01T00:00:00.000Z', openedAt: '2026-01-01T12:00:00.000Z' });

    // "Now" is a few hours later, still 2026-01-01 in Berlin.
    const now = new Date('2026-01-01T13:00:00.000Z');
    expect(await openedTodayFlag(db, now, 'Europe/Berlin')).toBe(true);
  });

  it('is false when the only opened letter was opened on a different day', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await insertLetter(db, himId, { opensAt: '2025-01-01T00:00:00.000Z', openedAt: '2025-12-31T20:00:00.000Z' });

    const now = new Date('2026-01-01T12:00:00.000Z');
    expect(await openedTodayFlag(db, now, 'Europe/Berlin')).toBe(false);
  });

  it('is false when no letters have been opened at all', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    await insertLetter(db, himId, { opensAt: '2025-01-01T00:00:00.000Z', openedAt: null });

    expect(await openedTodayFlag(db, new Date('2026-01-01T12:00:00.000Z'), 'Europe/Berlin')).toBe(false);
  });

  it('respects the anchor tz boundary, not UTC midnight', async () => {
    const db = createTestDb();
    const { himId } = await seedPartners(db);
    // 2026-01-01 23:30 Berlin (CET, UTC+1) = 2026-01-01 22:30 UTC.
    await insertLetter(db, himId, { opensAt: '2025-01-01T00:00:00.000Z', openedAt: '2026-01-01T22:30:00.000Z' });

    // "Now" is 2026-01-01 23:30 UTC = 2026-01-02 00:30 Berlin: a new Berlin
    // calendar day, even though it's still 2026-01-01 in UTC.
    const now = new Date('2026-01-01T23:30:00.000Z');
    expect(await openedTodayFlag(db, now, 'Europe/Berlin')).toBe(false);
  });
});
