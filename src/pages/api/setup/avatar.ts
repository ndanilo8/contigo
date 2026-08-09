// Avatar upload for the setup wizard (Task 19). Mirrors src/pages/api/upload.ts
// (same processImage() -> putObject() shape) but deliberately simpler:
// avatars are small and never shown at thumbnail size anywhere in the app
// (avatarUrlFor() in src/lib/safe.ts always points straight at the
// processed original), so there's no second thumbnail write here — just
// one `avatars/<uuid>.<ext>` object. That key falls under the img proxy's
// existing `avatars/` prefix (src/pages/api/img/[...key].ts's KEY_PATTERN
// already allows it), so nothing else needs to change to serve it back.
//
// Self-guard: same reasoning as src/pages/api/setup/index.ts — middleware
// only exempts /api/setup from the session check while the partner table
// is empty, it doesn't stop an authenticated partner from hitting this
// route again afterwards, so this endpoint independently 409s once setup
// is done.
import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { getDb } from '../../../db';
import { partner } from '../../../db/schema';
import {
  HeicUnsupportedError,
  MAX_UPLOAD_BYTES,
  processImage,
  TooLargeError,
  UnsupportedTypeError,
} from '../../../lib/images';
import { json } from '../../../lib/http';
import { putObject } from '../../../lib/r2';

/** True when `err` is r2.ts's requireEnv() throwing over a missing R2_*
 *  var — i.e. the server genuinely has no storage configured, as opposed
 *  to R2 being configured but unreachable/erroring. The wizard treats only
 *  the former as skippable (avatars are optional; storage being merely
 *  down is still worth a retry). */
function isStorageUnconfigured(err: unknown): boolean {
  return err instanceof Error && /^r2: missing required env var/.test(err.message);
}

export const POST: APIRoute = async ({ request }) => {
  const db = getDb();

  const existing = await db.select().from(partner).limit(1);
  if (existing.length > 0) {
    return json({ error: 'already_setup' }, 409);
  }

  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
    return json({ error: 'too_large', retryable: false }, 400);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'invalid_body', retryable: false }, 400);
  }

  const file = form.get('photo');
  if (!(file instanceof File)) {
    return json({ error: 'invalid_body', retryable: false }, 400);
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  let processed;
  try {
    processed = await processImage(buffer, file.type);
  } catch (err) {
    if (err instanceof TooLargeError) {
      return json({ error: 'too_large', retryable: false }, 400);
    }
    if (err instanceof UnsupportedTypeError) {
      return json({ error: 'unsupported_type', retryable: false }, 400);
    }
    if (err instanceof HeicUnsupportedError) {
      return json({ error: 'heic_unsupported', retryable: false }, 400);
    }
    console.error('setup/avatar: processImage failed unexpectedly:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  const key = `avatars/${randomUUID()}.${processed.origExt}`;

  try {
    await putObject(key, processed.origBuffer, processed.origContentType);
  } catch (err) {
    if (isStorageUnconfigured(err)) {
      // Dev-resilience path (see the module doc comment): in production
      // the owner will have R2 configured before ever running the wizard,
      // but locally it's common not to. The wizard treats this as
      // skippable — avatarKey stays null and the role-based fallback
      // image (/avatars/placeholder-him.svg or placeholder-her.svg) is used instead.
      console.warn('setup/avatar: R2 not configured, avatar upload skippable:', err);
      return json({ error: 'storage_unavailable', retryable: true }, 502);
    }
    console.error('setup/avatar: R2 putObject failed:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  return json({ key }, 200);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
