import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from '../src/db/schema';
import { hashPassphrase, verifyPassphrase } from '../src/lib/auth';
// Plain .mjs on purpose: it has to run in the production image, which has no TS runner.
import { listPartners, resetPassphrase } from './reset-passphrase.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPT = join(ROOT, 'scripts/reset-passphrase.mjs');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A real, migrated SQLite FILE (the script opens a path, not a handle)
 *  holding two partners with known passphrases and one failed login. */
async function seededDb(): Promise<{ path: string; himId: number; herId: number }> {
  const dir = mkdtempSync(join(tmpdir(), 'contigo-reset-'));
  dirs.push(dir);
  const path = join(dir, 'test.db');
  const sqlite = new Database(path);
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: join(ROOT, 'drizzle') });
  const base = { birthday: '1995-01-01', tz: 'Europe/Lisbon', lat: 0, lng: 0 };
  const [him] = await db
    .insert(schema.partner)
    .values({ ...base, name: 'Noah', city: 'Lisbon', gender: 'm', role: 'him', passphraseHash: await hashPassphrase('old-him-phrase') })
    .returning();
  const [her] = await db
    .insert(schema.partner)
    .values({ ...base, name: 'Aria', city: 'Berlin', gender: 'f', role: 'her', passphraseHash: await hashPassphrase('old-her-phrase') })
    .returning();
  await db.insert(schema.loginAttempt).values({ ip: '203.0.113.9', attemptedAt: new Date().toISOString() });
  sqlite.close();
  return { path, himId: him.id, herId: her.id };
}

/** Who the APP's own login check says a phrase belongs to. */
async function whoLogsIn(path: string, phrase: string): Promise<string | null> {
  const sqlite = new Database(path);
  try {
    return (await verifyPassphrase(drizzle(sqlite, { schema }), phrase))?.name ?? null;
  } finally {
    sqlite.close();
  }
}

const attempts = (path: string): number => {
  const sqlite = new Database(path);
  try {
    return (sqlite.prepare('SELECT count(*) AS n FROM login_attempt').get() as { n: number }).n;
  } finally {
    sqlite.close();
  }
};

describe('resetPassphrase', () => {
  it("replaces one partner's passphrase: the new one logs in, the old one doesn't, the other partner is untouched", async () => {
    const { path, himId } = await seededDb();
    expect(await resetPassphrase(path, himId, 'brand-new-phrase')).toEqual({ ok: true, name: 'Noah' });

    expect(await whoLogsIn(path, 'brand-new-phrase')).toBe('Noah');
    expect(await whoLogsIn(path, 'old-him-phrase')).toBeNull();
    expect(await whoLogsIn(path, 'old-her-phrase')).toBe('Aria');
  });

  it('clears the login rate-limit table so a locked-out partner can use the new phrase straight away', async () => {
    const { path, herId } = await seededDb();
    expect(attempts(path)).toBe(1);
    await resetPassphrase(path, herId, 'brand-new-phrase');
    expect(attempts(path)).toBe(0);
  });

  it("refuses a phrase that is the other partner's (login tells partners apart by phrase alone)", async () => {
    const { path, himId } = await seededDb();
    expect(await resetPassphrase(path, himId, 'old-her-phrase')).toEqual({ ok: false, error: 'same_as_partner' });
    expect(await whoLogsIn(path, 'old-him-phrase')).toBe('Noah');
    expect(await whoLogsIn(path, 'old-her-phrase')).toBe('Aria');
  });

  it('allows resetting to your own current phrase, refuses a too-short one and an unknown partner — changing nothing', async () => {
    const { path, himId } = await seededDb();
    expect(await resetPassphrase(path, himId, 'old-him-phrase')).toEqual({ ok: true, name: 'Noah' });
    expect(await resetPassphrase(path, himId, 'abc')).toEqual({ ok: false, error: 'too_short' });
    expect(await resetPassphrase(path, 999, 'whatever-phrase')).toEqual({ ok: false, error: 'no_such_partner' });
    expect(await whoLogsIn(path, 'old-him-phrase')).toBe('Noah');
  });

  it('does not create a database when pointed at a path that has none', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'contigo-reset-'));
    dirs.push(dir);
    const missing = join(dir, 'nope.db');
    await expect(resetPassphrase(missing, 1, 'whatever-phrase')).rejects.toThrow();
    expect(() => listPartners(missing)).toThrow();
    expect(() => new Database(missing, { fileMustExist: true })).toThrow();
  });
});

describe('reset-passphrase.mjs as a command', () => {
  const run = (path: string, input: string) =>
    spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, input, encoding: 'utf8', env: { ...process.env, DATABASE_PATH: path } });

  it('lists the partners, takes a choice and the phrase twice, and resets it', async () => {
    const { path } = await seededDb();
    const r = run(path, '2\nnew-her-phrase\nnew-her-phrase\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('1) Noah (him)');
    expect(r.stdout).toContain('2) Aria (her)');
    expect(r.stdout).toContain('Aria can log in with the new passphrase now');
    // The phrase itself is never printed back.
    expect(r.stdout + r.stderr).not.toContain('new-her-phrase');
    expect(await whoLogsIn(path, 'new-her-phrase')).toBe('Aria');
    expect(await whoLogsIn(path, 'old-her-phrase')).toBeNull();
  });

  it.each([
    ['the two entries differ', '1\nnew-phrase-one\nnew-phrase-two\n', 'differ'],
    ['the choice is not a listed partner', '7\n', 'Not one of the listed numbers'],
    ['the phrase is too short', '1\nabc\nabc\n', 'Too short'],
    ['input ends early', '1\nnew-phrase-one\n', 'Stopped'],
  ])('exits non-zero and changes nothing when %s', async (_name, input, message) => {
    const { path } = await seededDb();
    const r = run(path, input);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(message);
    expect(r.stderr).toContain('Nothing was changed');
    expect(await whoLogsIn(path, 'old-him-phrase')).toBe('Noah');
    expect(attempts(path)).toBe(1);
  });

  it('explains itself when there is no database at DATABASE_PATH', () => {
    const r = run('/nonexistent/dir/contigo.db', '');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Could not open the database');
  });
});
