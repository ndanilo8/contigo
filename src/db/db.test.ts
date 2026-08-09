import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from './index';
import { partner, session } from './schema';

describe('createTestDb', () => {
  it('applies migrations and round-trips a partner row', async () => {
    const db = createTestDb();

    const inserted = await db
      .insert(partner)
      .values({
        id: 1,
        name: 'Alex',
        birthday: '1990-01-01',
        city: 'Lisbon',
        tz: 'Europe/Lisbon',
        lat: 38.7223,
        lng: -9.1393,
        gender: 'm',
        role: 'him',
        passphraseHash: 'hash',
      })
      .returning();

    const selected = await db.select().from(partner).where(eq(partner.id, 1));

    expect(selected).toEqual(inserted);
    expect(selected[0]).toMatchObject({
      id: 1,
      name: 'Alex',
      city: 'Lisbon',
      gender: 'm',
      role: 'him',
    });
  });

  it('enforces foreign key constraints', async () => {
    const db = createTestDb();

    await expect(
      db.insert(session).values({
        id: 'deadbeef',
        partnerId: 999, // no partner with this id exists
        createdAt: new Date().toISOString(),
        expiresAt: new Date().toISOString(),
      }),
    ).rejects.toThrow(/FOREIGN KEY constraint failed/);
  });
});
