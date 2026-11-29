// Thin wrapper around Cloudflare R2's S3-compatible API. Photos/avatars are
// PRIVATE — nothing here (or anywhere else in the app) ever hands an R2 URL
// to the client; every read goes through the session-checked
// `GET /api/img/{key}` proxy (src/pages/api/img/[...key].ts), which streams
// the bytes this module fetches.
//
// Env access: R2_ENDPOINT/R2_BUCKET/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY are
// read via `astro:env/server`'s `getSecret()`, declared as `context: 'server',
// access: 'secret'` fields in astro.config.mjs's `env.schema`. This is NOT
// the same as `import.meta.env` (an earlier version of this file used that,
// and before that, `process.env` — see git history) — both of those get
// STATICALLY INLINED: Vite's env plugin replaces `import.meta.env.KEY`
// with the literal value read from `.env` at `astro build` time, so it
// ends up baked as a string literal in dist/server/entry.mjs. That means
// the secret ships inside the build artifact, a runtime `--env-file`/
// `EnvironmentFile=` override is silently ignored (the baked value wins),
// and rotating the key requires a full rebuild, not just a restart.
// `astro:env`'s secret fields are different by design: per Astro's own
// vite-plugin-env, they compile to `_internalGetSecret(key)`, which falls
// back to reading `process.env[key]` live (astro/env/runtime.js's
// `getEnv`) — resolved in the running process, in both `astro dev` and the
// built/run server, so a deploy-time env change (new key, no rebuild) just
// works on the next process restart. `getSecret()` (used here, matching
// this module's existing lazy-singleton shape) is the same mechanism minus
// astro:env's own schema validation, since requireEnv() below already does
// that with our own clearer error message.
import { getSecret } from 'astro:env/server';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

function requireEnv(name: string): string {
  const value = getSecret(name);
  if (!value) {
    throw new Error(`r2: missing required env var ${name}`);
  }
  return value;
}

let client: S3Client | undefined;

/** Lazy singleton: the client (and its env validation) is only constructed
 *  on first actual use, so importing this module has no side effects and
 *  a missing var only breaks the request that needed R2, not app boot. */
function getClient(): S3Client {
  if (!client) {
    client = new S3Client({
      endpoint: requireEnv('R2_ENDPOINT'),
      region: 'auto',
      // Opt-in path-style addressing (bucket in the path, not the host).
      // Needed for local S3-compatible stores like RustFS, whose
      // `bucket.localhost` virtual hosts don't resolve in Node. Never set
      // for real R2.
      forcePathStyle: getSecret('R2_FORCE_PATH_STYLE') === '1',
      credentials: {
        accessKeyId: requireEnv('R2_ACCESS_KEY_ID'),
        secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY'),
      },
    });
  }
  return client;
}

function bucketName(): string {
  return requireEnv('R2_BUCKET');
}

/** Uploads `body` to `key`, overwriting anything already there. Callers use
 *  fresh content-addressed (uuid-based) keys, so overwrites never happen in
 *  practice, but PutObject is naturally idempotent if one ever did. */
export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await getClient().send(
    new PutObjectCommand({
      Bucket: bucketName(),
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export interface R2Object {
  /** Web-standard stream (via the SDK's `transformToWebStream()`), ready to
   *  hand straight to a `Response` body without buffering the object. */
  body: ReadableStream<Uint8Array>;
  contentType?: string;
  contentLength?: number;
}

/** Fetches `key`, or null if it doesn't exist (NoSuchKey / 404) — any other
 *  failure (network, auth, ...) rethrows so the caller can tell "not found"
 *  apart from "R2 is unreachable". */
export async function getObject(key: string): Promise<R2Object | null> {
  try {
    const res = await getClient().send(new GetObjectCommand({ Bucket: bucketName(), Key: key }));
    if (!res.Body) return null;
    return {
      body: res.Body.transformToWebStream(),
      contentType: res.ContentType,
      contentLength: res.ContentLength,
    };
  } catch (err) {
    if (isNoSuchKey(err)) return null;
    throw err;
  }
}

function isNoSuchKey(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return name === 'NoSuchKey' || status === 404;
}

/** Deletes `key`. Needed for cleanup paths (e.g. replacing an avatar,
 *  removing a memory's photo) added by later tasks; trivial today. R2/S3
 *  DeleteObject is a no-op success on an already-missing key. */
export async function deleteObject(key: string): Promise<void> {
  await getClient().send(new DeleteObjectCommand({ Bucket: bucketName(), Key: key }));
}
