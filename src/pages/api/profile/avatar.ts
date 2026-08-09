// Profile avatar upload (Task 18, design #4b "change photo"). Mirrors
// src/pages/api/setup/avatar.ts's processImage() -> putObject() shape
// (single `avatars/<uuid>.<ext>` object, no thumbnail — avatarUrlFor() in
// src/lib/safe.ts always points straight at the processed original) but is
// session-guarded instead of pre-setup-guarded: this route only ever
// writes the SESSION partner's own row, never an id from the request body,
// so there's no equivalent of that route's "which partner slot" ambiguity
// to resolve. A new route rather than teaching setup/avatar.ts a second
// mode: that route's whole self-guard (409 once any partner exists) is the
// opposite of what this one needs, and AvatarPicker.svelte's `endpoint`
// prop is what lets both routes share that one component.
import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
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
import { avatarUrlFor } from '../../../lib/safe';

export const POST: APIRoute = async ({ request, locals }) => {
  const me = locals.partner;
  if (!me) return json({ error: 'unauthenticated' }, 401);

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
    console.error('profile/avatar: processImage failed unexpectedly:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  const key = `avatars/${randomUUID()}.${processed.origExt}`;

  const db = getDb();
  try {
    await putObject(key, processed.origBuffer, processed.origContentType);
  } catch (err) {
    console.error('profile/avatar: R2 putObject failed:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  await db.update(partner).set({ avatarKey: key }).where(eq(partner.id, me.id));

  const [updated] = await db.select().from(partner).where(eq(partner.id, me.id));
  return json({ key, avatarUrl: avatarUrlFor(updated) }, 200);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
