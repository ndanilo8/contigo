export const DEFAULT_DB_PATH = './data/contigo.db';

/**
 * Resolves the sqlite file path from DATABASE_PATH, falling back to the
 * default.
 *
 * `process.env` here is REQUIRED, not a style choice: `drizzle-kit`
 * (migrations, `drizzle-kit studio`, etc.) runs as a plain Node/tsx
 * process outside Vite entirely, so `import.meta.env`/`astro:env` don't
 * exist for it to read — `process.env` (populated by the shell, a
 * systemd `EnvironmentFile=`, or `node --env-file=`) is the only channel
 * that reaches both drizzle-kit and the running app.
 *
 * Dev-runtime footgun this implies: under `astro dev`/the built server,
 * `DATABASE_PATH` in `.env` is seen by drizzle-kit (which loads `.env`
 * itself) but NOT by this function at request time, the same gap that
 * made src/lib/r2.ts move its secrets to `astro:env` (see that file's
 * header comment) — `.env`'s vars land in `import.meta.env`, not
 * `process.env`, unless something else exports them at the OS level.
 * This is silently safe *today* only because `.env`'s `DATABASE_PATH` is
 * empty, so both drizzle-kit and this function already agree on
 * DEFAULT_DB_PATH by coincidence, not because the read path actually
 * works. If a deploy ever sets a non-default `DATABASE_PATH`, it MUST be
 * exported as a real OS-level env var (not left as an unexported `.env`
 * line) for this function to see it — `.env` alone is not enough here,
 * unlike the R2 secrets, which astro:env now resolves regardless of where
 * `.env` gets loaded from.
 */
export function resolveDbPath(): string {
  return process.env.DATABASE_PATH ?? DEFAULT_DB_PATH;
}
