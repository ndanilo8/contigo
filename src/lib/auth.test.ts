import { createHash } from 'node:crypto';
import { argon2id, hash } from 'argon2';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type DB } from '../db';
import { partner, session, loginAttempt } from '../db/schema';
import {
  attemptsLeft,
  clearFailures,
  createSession,
  deleteSession,
  hashPassphrase,
  isLimited,
  lookupSession,
  recordFailure,
  verifyPassphrase,
  MAX_ATTEMPTS,
  SESSION_TTL_DAYS,
  WINDOW_MINUTES,
} from './auth';

const HIM_PASSPHRASE = 'phrase-him';
const HER_PASSPHRASE = 'phrase-her';

let himHash: string;
let herHash: string;

beforeAll(async () => {
  [himHash, herHash] = await Promise.all([
    hash(HIM_PASSPHRASE, { type: argon2id }),
    hash(HER_PASSPHRASE, { type: argon2id }),
  ]);
});

async function seedPartners(db: DB) {
  await db.insert(partner).values([
    {
      id: 1,
      name: 'Noah',
      birthday: '1995-01-01',
      city: 'Lisbon',
      tz: 'Europe/Lisbon',
      lat: 38.722,
      lng: -9.139,
      gender: 'm',
      role: 'him',
      passphraseHash: himHash,
    },
    {
      id: 2,
      name: 'Aria',
      birthday: '1996-01-01',
      city: 'Berlin',
      tz: 'Europe/Berlin',
      lat: 52.52,
      lng: 13.405,
      gender: 'f',
      role: 'her',
      passphraseHash: herHash,
    },
  ]);
}

describe('verifyPassphrase', () => {
  it('returns the matching partner for the correct phrase (him)', async () => {
    const db = createTestDb();
    await seedPartners(db);

    const result = await verifyPassphrase(db, HIM_PASSPHRASE);
    expect(result?.role).toBe('him');
    expect(result?.id).toBe(1);
  });

  it('returns the matching partner for the correct phrase (her)', async () => {
    const db = createTestDb();
    await seedPartners(db);

    const result = await verifyPassphrase(db, HER_PASSPHRASE);
    expect(result?.role).toBe('her');
    expect(result?.id).toBe(2);
  });

  it('returns null for a wrong phrase', async () => {
    const db = createTestDb();
    await seedPartners(db);

    expect(await verifyPassphrase(db, 'nope')).toBeNull();
  });

  it('returns null for an empty string', async () => {
    const db = createTestDb();
    await seedPartners(db);

    expect(await verifyPassphrase(db, '')).toBeNull();
  });
});

describe('hashPassphrase', () => {
  it('produces a hash that verifyPassphrase accepts for the same phrase (Task 19: setup wizard)', async () => {
    const db = createTestDb();
    const freshHash = await hashPassphrase('a-brand-new-phrase');

    await db.insert(partner).values({
      id: 1,
      name: 'Noah',
      birthday: '1995-01-01',
      city: 'Lisbon',
      tz: 'Europe/Lisbon',
      lat: 38.722,
      lng: -9.139,
      gender: 'm',
      role: 'him',
      passphraseHash: freshHash,
    });

    const result = await verifyPassphrase(db, 'a-brand-new-phrase');
    expect(result?.id).toBe(1);
    expect(await verifyPassphrase(db, 'wrong-phrase')).toBeNull();
  });
});

describe('sessions', () => {
  it('round-trips: createSession then lookupSession returns the right partnerId', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00Z');

    const token = await createSession(db, 2, now);
    const found = await lookupSession(db, token, now);

    expect(found?.partnerId).toBe(2);
  });

  it('stores sha256(token), never the raw token', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00Z');

    const token = await createSession(db, 1, now);
    const rows = await db.select().from(session);

    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe(token);
    expect(rows[0].id).toBe(createHash('sha256').update(token).digest('hex'));
  });

  it('returns null and deletes the row once expired', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00Z');
    const token = await createSession(db, 1, now);

    const past = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000 + 1000);
    expect(await lookupSession(db, token, past)).toBeNull();

    const rows = await db.select().from(session);
    expect(rows).toHaveLength(0);
  });

  it('renews expiry (and reports renewed:true) on a lookup far from expiry', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const day0 = new Date('2026-01-01T00:00:00Z');
    const token = await createSession(db, 1, day0);

    const day100 = new Date(day0.getTime() + 100 * 24 * 60 * 60 * 1000);
    const found = await lookupSession(db, token, day100);
    expect(found).toEqual({ partnerId: 1, renewed: true });

    const [row] = await db.select().from(session).where(eq(session.id, createHash('sha256').update(token).digest('hex')));
    const expectedExpiry = new Date(day100.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    expect(row?.expiresAt).toBe(expectedExpiry.toISOString());
  });

  it('does NOT renew (renewed:false, no write) on a lookup shortly after a renewal', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const day0 = new Date('2026-01-01T00:00:00Z');
    const token = await createSession(db, 1, day0);
    const id = createHash('sha256').update(token).digest('hex');

    const day100 = new Date(day0.getTime() + 100 * 24 * 60 * 60 * 1000);
    await lookupSession(db, token, day100); // renews, expiresAt -> day100 + 180d
    const [afterFirst] = await db.select().from(session).where(eq(session.id, id));

    const oneMinuteLater = new Date(day100.getTime() + 60 * 1000);
    const second = await lookupSession(db, token, oneMinuteLater);
    expect(second).toEqual({ partnerId: 1, renewed: false });

    const [afterSecond] = await db.select().from(session).where(eq(session.id, id));
    // No write happened: expiresAt is unchanged from the first renewal (NOT
    // recomputed from oneMinuteLater, which would also produce a value very
    // close to the first but isn't the point being tested — the row itself
    // must be untouched).
    expect(afterSecond.expiresAt).toBe(afterFirst.expiresAt);
  });

  it('lookupSession returns null for an unknown token', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00Z');

    expect(await lookupSession(db, 'deadbeef', now)).toBeNull();
  });

  it('deleteSession invalidates the token', async () => {
    const db = createTestDb();
    await seedPartners(db);
    const now = new Date('2026-01-01T00:00:00Z');
    const token = await createSession(db, 1, now);

    await deleteSession(db, token);

    expect(await lookupSession(db, token, now)).toBeNull();
  });
});

describe('rate limiting', () => {
  it('a fresh ip has all attempts and is not limited', async () => {
    const db = createTestDb();
    const now = new Date('2026-01-01T00:00:00Z');

    expect(await attemptsLeft(db, '1.2.3.4', now)).toBe(MAX_ATTEMPTS);
    expect(await isLimited(db, '1.2.3.4', now)).toBe(false);
  });

  it('after MAX_ATTEMPTS failures, attemptsLeft is 0 and the ip is limited', async () => {
    const db = createTestDb();
    const now = new Date('2026-01-01T00:00:00Z');
    const ip = '1.2.3.4';

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailure(db, ip, now);
    }

    expect(await attemptsLeft(db, ip, now)).toBe(0);
    expect(await isLimited(db, ip, now)).toBe(true);
  });

  it('does not floor below zero past the max', async () => {
    const db = createTestDb();
    const now = new Date('2026-01-01T00:00:00Z');
    const ip = '1.2.3.4';

    for (let i = 0; i < MAX_ATTEMPTS + 3; i++) {
      await recordFailure(db, ip, now);
    }

    expect(await attemptsLeft(db, ip, now)).toBe(0);
  });

  it('failures older than the window do not count', async () => {
    const db = createTestDb();
    const ip = '1.2.3.4';
    const t0 = new Date('2026-01-01T00:00:00Z');

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailure(db, ip, t0);
    }

    const later = new Date(t0.getTime() + (WINDOW_MINUTES + 1) * 60 * 1000); // just outside the window
    expect(await attemptsLeft(db, ip, later)).toBe(MAX_ATTEMPTS);
    expect(await isLimited(db, ip, later)).toBe(false);
  });

  it('clearFailures resets the count for an ip', async () => {
    const db = createTestDb();
    const ip = '1.2.3.4';
    const now = new Date('2026-01-01T00:00:00Z');

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailure(db, ip, now);
    }
    expect(await isLimited(db, ip, now)).toBe(true);

    await clearFailures(db, ip);

    expect(await attemptsLeft(db, ip, now)).toBe(MAX_ATTEMPTS);
    expect(await isLimited(db, ip, now)).toBe(false);
  });

  it('tracks different ips independently', async () => {
    const db = createTestDb();
    const now = new Date('2026-01-01T00:00:00Z');

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailure(db, '1.1.1.1', now);
    }

    expect(await isLimited(db, '1.1.1.1', now)).toBe(true);
    expect(await isLimited(db, '2.2.2.2', now)).toBe(false);
    expect(await attemptsLeft(db, '2.2.2.2', now)).toBe(MAX_ATTEMPTS);
  });

  it('prunes rows older than the window opportunistically', async () => {
    const db = createTestDb();
    const ip = '1.2.3.4';
    const t0 = new Date('2026-01-01T00:00:00Z');

    await recordFailure(db, ip, t0);
    const later = new Date(t0.getTime() + (WINDOW_MINUTES + 5) * 60 * 1000); // outside window
    await attemptsLeft(db, ip, later); // triggers opportunistic prune

    const rows = await db.select().from(loginAttempt);
    expect(rows).toHaveLength(0);
  });
});
