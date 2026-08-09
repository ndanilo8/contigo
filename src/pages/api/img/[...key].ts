// Private image proxy (design §2/§6): the ONLY way any client ever sees a
// photo. Session-guarding is not this file's job — src/middleware.ts 401s
// every unauthenticated /api/* request before this handler ever runs (this
// path is deliberately absent from its STATIC_PREFIXES/ALWAYS_PUBLIC_PREFIXES
// lists) — this file only has to validate the key shape and stream the
// object.
import type { APIRoute } from 'astro';
import { getObject } from '../../../lib/r2';
import { json } from '../../../lib/http';

// `orig/`, `thumb/`, and `avatars/` (the last for Task 19's avatar uploads)
// followed by a filename of "safe" characters only. No `/`, so this can't
// escape the matched prefix. The allowed charset does permit a `.`-only
// segment (e.g. `orig/..`), but that's harmless here: R2/S3 keys are flat,
// opaque strings with no filesystem-style path resolution, so `orig/..` is
// just the literal (nonexistent) key "orig/.." -- getObject() 404s on it
// like any other unknown key, it can't step outside the bucket's key
// namespace. Anything failing this pattern is a 404, not a 400, so the
// proxy doesn't even confirm a key's shape was "close".
const KEY_PATTERN = /^(orig|thumb|avatars)\/[A-Za-z0-9._-]+$/;

export const GET: APIRoute = async ({ params }) => {
  // Astro's [...key] rest param joins segments with '/' already (e.g.
  // orig/<uuid>.jpg comes through as a single string, not an array).
  const key = params.key ?? '';

  if (!KEY_PATTERN.test(key)) {
    return json({ error: 'not_found' }, 404);
  }

  const object = await getObject(key);
  if (!object) {
    return json({ error: 'not_found' }, 404);
  }

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': object.contentType ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=31536000, immutable',
      ...(object.contentLength !== undefined ? { 'Content-Length': String(object.contentLength) } : {}),
    },
  });
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
