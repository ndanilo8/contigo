// Environment for `pnpm screenshots` (scripts/screenshots/capture.ts): an
// ephemeral RustFS container standing in for R2, a scratch SQLite DB with
// migrations applied, and an `astro dev` process whose env SHADOWS the
// owner's real `.env` (R2_* via astro:env's process.env fallback,
// DATABASE_PATH via src/db/config.ts). Nothing here reads `.env` values or
// touches data/contigo.db — migrate() asserts the latter.
//
// Cleanup contract: callers MUST run stopServer/stopStore/cleanupDir in a
// `finally` and on SIGINT/SIGTERM — the detached astro child does not
// receive the terminal's Ctrl-C, so an unhandled exit leaves it (and the
// storage container) running.
//
// The local S3 store is RustFS (github.com/rustfs/rustfs, Apache-2.0). It
// was MinIO until MinIO withdrew its public Docker images; everything
// outside startStore() only speaks S3, so swapping the server again means
// changing that one function. Names here say "store", not the product.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { S3Client, CreateBucketCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

export const PORT = 4399;
export const BASE = `http://127.0.0.1:${PORT}`;
export const STORE_PORT = 9399;
export const STORE_NAME = 'contigo-screenshots-s3';
export const BUCKET = 'contigo-demo';
// Pinned, not `latest`: a demo/screenshot run should not change behaviour
// because the storage server shipped a release that morning.
const STORE_IMAGE = 'rustfs/rustfs:1.0.7';
const STORE_USER = 'contigo';
const STORE_PASS = 'contigo-demo-secret';
// The app's S3 client is hardcoded to region 'auto' (what Cloudflare R2
// expects — src/lib/r2.ts) and this file's own client mirrors it. RustFS
// checks the region a bucket is created in against its own, so it has to
// be told to be 'auto' too; without this CreateBucket fails with
// InvalidLocationConstraint.
const STORE_REGION = 'auto';

/** Repo root — every child process runs from here regardless of the caller's cwd. */
const ROOT = resolve(import.meta.dirname, '../..');

export function scratchDir(): string {
  return mkdtempSync(join(tmpdir(), 'contigo-shots-'));
}

export function startStore(): void {
  try { execFileSync('docker', ['rm', '-f', STORE_NAME], { stdio: 'ignore' }); } catch {}
  // No volume: objects live in the container's own filesystem and vanish
  // with it (`--rm`), which is exactly the lifetime a demo run wants.
  execFileSync('docker', ['run', '-d', '--rm', '--name', STORE_NAME,
    '-p', `127.0.0.1:${STORE_PORT}:9000`,
    '-e', `RUSTFS_ACCESS_KEY=${STORE_USER}`, '-e', `RUSTFS_SECRET_KEY=${STORE_PASS}`,
    '-e', `RUSTFS_REGION=${STORE_REGION}`,
    STORE_IMAGE], { stdio: 'inherit' });
}

export function stopStore(): void {
  try { execFileSync('docker', ['rm', '-f', STORE_NAME], { stdio: 'ignore' }); } catch {}
}

export function storeClient(): S3Client {
  return new S3Client({
    endpoint: `http://127.0.0.1:${STORE_PORT}`, region: STORE_REGION, forcePathStyle: true,
    credentials: { accessKeyId: STORE_USER, secretAccessKey: STORE_PASS },
  });
}

export async function waitForStoreAndCreateBucket(): Promise<void> {
  const s3 = storeClient();
  for (let i = 0; i < 60; i++) {
    try { await s3.send(new CreateBucketCommand({ Bucket: BUCKET })); return; }
    catch (e: unknown) {
      if (e instanceof Error && e.name === 'BucketAlreadyOwnedByYou') return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('local S3 store (RustFS) did not come up');
}

/** True when `key` exists in the demo bucket — used to assert the app is really writing to the local store, not the owner's R2. */
export async function objectExists(key: string): Promise<boolean> {
  try { await storeClient().send(new HeadObjectCommand({ Bucket: BUCKET, Key: key })); return true; }
  catch { return false; }
}

/** Env for the app process. Process env wins over .env for astro:env secrets. */
export function appEnv(dbPath: string, fakeNow?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    DATABASE_PATH: dbPath,
    R2_ENDPOINT: `http://127.0.0.1:${STORE_PORT}`,
    R2_BUCKET: BUCKET,
    R2_ACCESS_KEY_ID: STORE_USER,
    R2_SECRET_ACCESS_KEY: STORE_PASS,
    R2_FORCE_PATH_STYLE: '1',
    PUBLIC_SITE_URL: BASE,
    // Astro 7 daemonises `astro dev` when it detects an AI-agent shell
    // (CLAUDECODE etc., via am-i-vibing) and then exits the parent, which
    // breaks our spawn-and-wait model. Its own background child uses this
    // var to mean "run in the foreground"; setting it skips the detection.
    ASTRO_DEV_BACKGROUND: '1',
  };
  if (fakeNow) env.CONTIGO_FAKE_NOW = fakeNow; else delete env.CONTIGO_FAKE_NOW;
  return env;
}

const REAL_DB = join(ROOT, 'data/contigo.db');

/** mtime of the owner's real data/contigo.db, or null if it doesn't exist.
 *  capture.ts compares this before/after the whole run to prove the real DB
 *  was never touched. */
export function realDbMtime(): number | null {
  return existsSync(REAL_DB) ? statSync(REAL_DB).mtimeMs : null;
}

export function migrate(dbPath: string): void {
  const before = realDbMtime();
  execFileSync('pnpm', ['exec', 'drizzle-kit', 'migrate'], { cwd: ROOT, env: appEnv(dbPath), stdio: 'inherit' });
  // The scratch-exists check is the real assertion: drizzle-kit honoured our
  // DATABASE_PATH, so it cannot also have migrated the real DB. The mtime
  // comparison is belt-and-braces on top of that.
  if (!existsSync(dbPath)) throw new Error(`scratch db not created at ${dbPath}`);
  if (before !== realDbMtime()) throw new Error('REFUSING: data/contigo.db was touched by migrate');
}

async function portAnswers(): Promise<boolean> {
  try { await fetch(`${BASE}/login`, { redirect: 'manual' }); return true; } catch { return false; }
}

export async function startServer(dbPath: string, fakeNow?: string): Promise<ChildProcess> {
  // Spawn the astro binary directly (no `pnpm exec` wrapper) in its own
  // process group so stopServer() can kill the whole tree, not just a shim.
  // `--ignore-lock`: don't write/consult .astro's dev lock file, so this
  // never conflicts with (or is stopped by) the owner's own `astro dev`.
  if (await portAnswers()) throw new Error(`port ${PORT} already in use`);
  const child = spawn(join(ROOT, 'node_modules/.bin/astro'),
    ['dev', '--port', String(PORT), '--host', '127.0.0.1', '--ignore-lock'],
    { cwd: ROOT, env: appEnv(dbPath, fakeNow), stdio: ['ignore', 'inherit', 'inherit'], detached: true });
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) {
      throw new Error(`astro dev exited with code ${child.exitCode} before becoming ready`);
    }
    try { const r = await fetch(`${BASE}/login`, { redirect: 'manual' }); if (r.status < 500) return child; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  await stopServer(child);
  throw new Error('astro dev did not come up within 60s');
}

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  try { if (child.pid) process.kill(-child.pid, signal); else child.kill(signal); }
  catch { try { child.kill(signal); } catch {} }
}

export async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  killTree(child, 'SIGTERM');
  await new Promise<void>((res) => {
    if (child.exitCode !== null || child.signalCode !== null) { res(); return; }
    const t = setTimeout(() => { killTree(child, 'SIGKILL'); res(); }, 5000);
    child.once('exit', () => { clearTimeout(t); res(); });
  });
}

export function cleanupDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
