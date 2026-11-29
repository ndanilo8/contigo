#!/usr/bin/env node
// Reset a partner's passphrase from the server's command line — the way
// back in when someone has forgotten theirs. The app itself can only
// CHANGE a passphrase (Profile → "your phrase"), and that asks for the
// current one; there is deliberately no "forgot?" link on the login page,
// because a login is nothing but the phrase (no email, no second factor)
// and anything reachable from the web would be a way around it.
//
// So the recovery path is: whoever can run a command on the machine that
// holds the database can set a new phrase. That is the same person who
// could open the SQLite file anyway.
//
//   Docker:      docker exec -it contigo node scripts/reset-passphrase.mjs
//   Bare metal:  node scripts/reset-passphrase.mjs        (from the app dir)
//
// It asks whose passphrase to reset and for the new one (typed twice, not
// echoed), then replaces that partner's stored hash. Nothing else about
// the partner changes, and existing logged-in devices stay logged in —
// the same as changing the phrase from the profile page.
//
// Plain .mjs on purpose, with only the two native modules the server
// already loads (better-sqlite3, argon2): the production image has no
// TypeScript runner, and this must work there. The hashing call and the
// two rules below are copies of src/lib/auth.ts hashPassphrase() and
// src/pages/api/profile/passphrase.ts — keep them in step.
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { argon2id, hash, verify } from 'argon2';

export const MIN_LENGTH = 4;

/** Same resolution as src/db/config.ts resolveDbPath(). */
export function dbPathFromEnv() {
  return process.env.DATABASE_PATH ?? './data/contigo.db';
}

/** @returns {{ id: number, name: string, role: string }[]} */
export function listPartners(dbPath) {
  const db = new Database(dbPath, { fileMustExist: true, readonly: true });
  try {
    return db.prepare('SELECT id, name, role FROM partner ORDER BY id').all();
  } finally {
    db.close();
  }
}

/**
 * Sets `partnerId`'s passphrase to `phrase`.
 *
 * Refuses a phrase shorter than MIN_LENGTH, and one that is currently the
 * OTHER partner's: login identifies who you are by the phrase alone, so
 * two partners sharing one would make one of them unable to log in as
 * themselves.
 *
 * Also clears the login rate-limit table: someone who forgot their phrase
 * has usually just used up their attempts, and would otherwise stay
 * locked out for the rest of the window even with the new phrase.
 *
 * @returns {Promise<{ ok: true, name: string } | { ok: false, error: 'no_such_partner' | 'too_short' | 'same_as_partner' }>}
 */
export async function resetPassphrase(dbPath, partnerId, phrase) {
  const db = new Database(dbPath, { fileMustExist: true });
  try {
    const partners = db.prepare('SELECT id, name, passphrase_hash AS hash FROM partner').all();
    const target = partners.find((p) => p.id === partnerId);
    if (!target) return { ok: false, error: 'no_such_partner' };
    if (phrase.length < MIN_LENGTH) return { ok: false, error: 'too_short' };

    for (const other of partners) {
      if (other.id === partnerId) continue;
      // A malformed stored hash makes verify() throw; that can't be a
      // match, and must not block resetting the partner next to it.
      if (await verify(other.hash, phrase).catch(() => false)) return { ok: false, error: 'same_as_partner' };
    }

    const newHash = await hash(phrase, { type: argon2id });
    db.transaction(() => {
      db.prepare('UPDATE partner SET passphrase_hash = ? WHERE id = ?').run(newHash, partnerId);
      db.prepare('DELETE FROM login_attempt').run();
    })();
    return { ok: true, name: target.name };
  } finally {
    db.close();
  }
}

const ERRORS = {
  no_such_partner: 'No such partner.',
  too_short: `Too short: a passphrase needs at least ${MIN_LENGTH} characters.`,
  same_as_partner: "That is your partner's passphrase. Each of you needs your own, pick a different one.",
};

async function main() {
  const dbPath = dbPathFromEnv();

  let partners;
  try {
    partners = listPartners(dbPath);
  } catch (err) {
    console.error(`Could not open the database at ${dbPath}: ${err.message}`);
    console.error('Run this where the app runs (inside its container, or from the app directory), or set DATABASE_PATH.');
    return 1;
  }
  if (partners.length === 0) {
    console.error('No partners yet: finish the setup wizard in the app first.');
    return 1;
  }

  // Typed characters are echoed by readline itself through its `output`
  // stream when attached to a terminal; routing that through a stream we
  // can switch off is what keeps the passphrase off the screen.
  let muted = false;
  const out = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stdout.write(chunk, encoding);
      done();
    },
  });
  const rl = readline.createInterface({ input: process.stdin, output: out, terminal: process.stdin.isTTY === true });
  // Pulled one at a time from the async iterator rather than rl.question():
  // with piped input all lines arrive at once, and question() drops any
  // line that lands while no question is pending.
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (prompt, hidden = false) => {
    process.stdout.write(prompt);
    muted = hidden;
    const { value, done } = await lines.next();
    muted = false;
    if (hidden) process.stdout.write('\n');
    if (done) throw new Error('input ended');
    return value;
  };

  try {
    console.log(`Database: ${dbPath}`);
    partners.forEach((p, i) => console.log(`  ${i + 1}) ${p.name} (${p.role})`));
    const choice = (await ask(`Reset whose passphrase? [1-${partners.length}]: `)).trim();
    const partner = partners[Number(choice) - 1];
    if (!/^\d+$/.test(choice) || !partner) {
      console.error('Not one of the listed numbers. Nothing was changed.');
      return 1;
    }

    const phrase = await ask(`New passphrase for ${partner.name}: `, true);
    const again = await ask('Again, to confirm: ', true);
    if (phrase !== again) {
      console.error('The two entries differ. Nothing was changed.');
      return 1;
    }

    const result = await resetPassphrase(dbPath, partner.id, phrase);
    if (!result.ok) {
      console.error(`${ERRORS[result.error]} Nothing was changed.`);
      return 1;
    }
    console.log(`Done. ${result.name} can log in with the new passphrase now.`);
    return 0;
  } catch (err) {
    console.error(`\nStopped (${err.message}). Nothing was changed.`);
    return 1;
  } finally {
    rl.close();
  }
}

// Only when run as a program, not when the test file imports the helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
