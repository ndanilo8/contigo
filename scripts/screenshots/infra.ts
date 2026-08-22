// Environment for `pnpm screenshots` (scripts/screenshots/capture.ts): an
// ephemeral MinIO container standing in for R2, a scratch SQLite DB with
// migrations applied, and an `astro dev` process whose env SHADOWS the
// owner's real `.env` (R2_* via astro:env's process.env fallback,
// DATABASE_PATH via src/db/config.ts). Nothing here reads `.env` values or
// touches data/contigo.db — migrate() asserts the latter.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { S3Client, CreateBucketCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

export const PORT = 4399;
export const BASE = `http://127.0.0.1:${PORT}`;
export const MINIO_PORT = 9399;
export const MINIO_NAME = 'contigo-screenshots-minio';
export const BUCKET = 'contigo-demo';
const MINIO_USER = 'contigo';
const MINIO_PASS = 'contigo-demo-secret';

/** Repo root — every child process runs from here regardless of the caller's cwd. */
const ROOT = resolve(import.meta.dirname, '../..');

export function scratchDir(): string {
  return mkdtempSync(join(tmpdir(), 'contigo-shots-'));
}

export function startMinio(): void {
  try { execFileSync('docker', ['rm', '-f', MINIO_NAME], { stdio: 'ignore' }); } catch {}
  execFileSync('docker', ['run', '-d', '--rm', '--name', MINIO_NAME,
    '-p', `127.0.0.1:${MINIO_PORT}:9000`,
    '-e', `MINIO_ROOT_USER=${MINIO_USER}`, '-e', `MINIO_ROOT_PASSWORD=${MINIO_PASS}`,
    'minio/minio', 'server', '/data'], { stdio: 'inherit' });
}

export function stopMinio(): void {
  try { execFileSync('docker', ['rm', '-f', MINIO_NAME], { stdio: 'ignore' }); } catch {}
}

export function minioClient(): S3Client {
  return new S3Client({
    endpoint: `http://127.0.0.1:${MINIO_PORT}`, region: 'auto', forcePathStyle: true,
    credentials: { accessKeyId: MINIO_USER, secretAccessKey: MINIO_PASS },
  });
}

export async function waitForMinioAndCreateBucket(): Promise<void> {
  const s3 = minioClient();
  for (let i = 0; i < 60; i++) {
    try { await s3.send(new CreateBucketCommand({ Bucket: BUCKET })); return; }
    catch (e: any) {
      if (e?.name === 'BucketAlreadyOwnedByYou') return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('MinIO did not come up');
}

/** True when `key` exists in the demo bucket — used to assert the app is really writing to MinIO, not the owner's R2. */
export async function objectExists(key: string): Promise<boolean> {
  try { await minioClient().send(new HeadObjectCommand({ Bucket: BUCKET, Key: key })); return true; }
  catch { return false; }
}

/** Env for the app process. Process env wins over .env for astro:env secrets. */
export function appEnv(dbPath: string, fakeNow?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    DATABASE_PATH: dbPath,
    R2_ENDPOINT: `http://127.0.0.1:${MINIO_PORT}`,
    R2_BUCKET: BUCKET,
    R2_ACCESS_KEY_ID: MINIO_USER,
    R2_SECRET_ACCESS_KEY: MINIO_PASS,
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

export function migrate(dbPath: string): void {
  const realDb = join(ROOT, 'data/contigo.db');
  const before = existsSync(realDb) ? statSync(realDb).mtimeMs : null;
  execFileSync('pnpm', ['exec', 'drizzle-kit', 'migrate'], { cwd: ROOT, env: appEnv(dbPath), stdio: 'inherit' });
  if (!existsSync(dbPath)) throw new Error(`scratch db not created at ${dbPath}`);
  const after = existsSync(realDb) ? statSync(realDb).mtimeMs : null;
  if (before !== after) throw new Error('REFUSING: data/contigo.db was touched by migrate');
}

export async function startServer(dbPath: string, fakeNow?: string): Promise<ChildProcess> {
  // Spawn the astro binary directly (no `pnpm exec` wrapper) in its own
  // process group so stopServer() can kill the whole tree, not just a shim.
  // `--ignore-lock`: don't write/consult .astro's dev lock file, so this
  // never conflicts with (or is stopped by) the owner's own `astro dev`.
  const child = spawn(join(ROOT, 'node_modules/.bin/astro'),
    ['dev', '--port', String(PORT), '--host', '127.0.0.1', '--ignore-lock'],
    { cwd: ROOT, env: appEnv(dbPath, fakeNow), stdio: ['ignore', 'inherit', 'inherit'], detached: true });
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) break;
    try { const r = await fetch(`${BASE}/login`, { redirect: 'manual' }); if (r.status < 500) return child; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  await stopServer(child);
  throw new Error('astro dev did not come up');
}

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  try { if (child.pid) process.kill(-child.pid, signal); else child.kill(signal); }
  catch { try { child.kill(signal); } catch {} }
}

export async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  killTree(child, 'SIGTERM');
  await new Promise<void>((res) => {
    const t = setTimeout(() => { killTree(child, 'SIGKILL'); res(); }, 5000);
    child.once('exit', () => { clearTimeout(t); res(); });
  });
}

export function cleanupDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
