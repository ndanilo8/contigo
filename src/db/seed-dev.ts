// Dev-only fixture seed.
//
// Real production data enters the app exclusively through the setup wizard
// (a later task). This script exists purely so local development and manual
// testing don't have to run the wizard by hand every time the db is reset.
// It refuses to run in production and is idempotent (safe to re-run).
import { argon2id, hash } from 'argon2';
import { eq } from 'drizzle-orm';
import { getDb } from './index';
import { couple, milestone, partner } from './schema';

const HIM_PASSPHRASE = 'dev-him';
const HER_PASSPHRASE = 'dev-her';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('seed-dev: refusing to run with NODE_ENV=production.');
    process.exit(1);
  }

  const db = getDb();

  let existing;
  try {
    existing = db.select().from(couple).where(eq(couple.id, 1)).get();
  } catch (err) {
    if (err instanceof Error && /no such table/i.test(err.message)) {
      console.error(
        'seed-dev: database tables not found. Run `pnpm drizzle-kit migrate` first, then re-run `pnpm seed:dev`.',
      );
      process.exit(1);
    }
    throw err;
  }

  if (existing) {
    console.log('already seeded');
    process.exit(0);
  }

  const [himHash, herHash] = await Promise.all([
    hash(HIM_PASSPHRASE, { type: argon2id }),
    hash(HER_PASSPHRASE, { type: argon2id }),
  ]);

  // Run all three inserts as one transaction: a failure partway through
  // (e.g. after the couple insert) must not leave a half-seeded db that a
  // later run's idempotency check would mistake for "already seeded".
  db.transaction((tx) => {
    tx.insert(couple)
      .values({
        id: 1,
        togetherSinceUtc: '2020-06-15T18:00:00Z',
        anchorTz: 'Europe/Berlin',
        nextReunion: '2099-01-01',
        anniversary: '06-15',
      })
      .run();

    tx.insert(partner)
      .values([
        {
          id: 1,
          name: 'Noah',
          birthday: '1995-01-01', // placeholder
          city: 'Lisbon',
          tz: 'Europe/Lisbon',
          lat: 38.722,
          lng: -9.139,
          gender: 'm',
          role: 'him',
          passphraseHash: himHash,
          avatarKey: null,
        },
        {
          id: 2,
          name: 'Aria',
          birthday: '1996-01-01', // placeholder
          city: 'Berlin',
          tz: 'Europe/Berlin',
          lat: 52.52,
          lng: 13.405,
          gender: 'f',
          role: 'her',
          passphraseHash: herHash,
          avatarKey: null,
        },
      ])
      .run();

    tx.insert(milestone)
      .values([
        { kind: 'together', date: '2020-06-15' },
        { kind: 'engaged', date: null },
        { kind: 'married', date: null },
      ])
      .run();
  });

  console.log('Seeded dev fixtures:');
  console.log('  couple #1     together since 2020-06-15T18:00:00Z (anchor tz Europe/Berlin)');
  console.log('  partner #1    Noah (him) · Lisbon · Europe/Lisbon');
  console.log('  partner #2    Aria (her) · Berlin · Europe/Berlin');
  console.log('  milestones    together=2020-06-15, engaged=(unset), married=(unset)');
  console.log('');
  console.log(`  dev passphrase (him): ${HIM_PASSPHRASE}`);
  console.log(`  dev passphrase (her): ${HER_PASSPHRASE}`);
}

main().catch((err) => {
  console.error('seed-dev:', err);
  process.exit(1);
});
