// Photo upload (design §2/§6). Session-guarded by middleware like every
// other /api/* route — no DB writes happen here at all; later features
// (memories, letters, bucket proof, avatars) create their own DB rows that
// reference the keys this returns. Nothing is written to R2 for a file
// that fails validation, and the original is cleaned up if the matching
// thumbnail write fails (see the putObject cleanup below).
import type { APIRoute } from 'astro';
import { json } from '../../lib/http';
import {
  HeicUnsupportedError,
  MAX_UPLOAD_BYTES,
  newImageKeys,
  processImage,
  TooLargeError,
  UnsupportedTypeError,
} from '../../lib/images';
import { deleteObject, putObject } from '../../lib/r2';

export const POST: APIRoute = async ({ request }) => {
  // Fast-fail on the declared size before paying for `request.formData()`
  // to buffer the whole multipart body. Multipart framing only ever adds
  // overhead on top of the file's own bytes, so a declared Content-Length
  // already over the limit guarantees the file itself is too — no need to
  // read anything to know that. Chunked requests (no Content-Length) skip
  // this and fall through to the real check inside processImage() below.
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
    // The real, authoritative size/type check — the header check above is
    // only a fast-path, not a substitute for this.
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
    console.error('upload: processImage failed unexpectedly:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  const { key, thumbKey } = newImageKeys(processed.origExt);

  try {
    await putObject(key, processed.origBuffer, processed.origContentType);
  } catch (err) {
    console.error('upload: R2 putObject(orig) failed:', err);
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  try {
    await putObject(thumbKey, processed.thumbBuffer, 'image/webp');
  } catch (err) {
    console.error('upload: R2 putObject(thumb) failed:', err);
    // Don't leave an orphaned original with no matching thumbnail; a
    // best-effort delete, failures here don't change the response.
    await deleteObject(key).catch((cleanupErr) => {
      console.error('upload: cleanup deleteObject(orig) also failed:', cleanupErr);
    });
    return json({ error: 'upload_failed', retryable: true }, 502);
  }

  return json({ key, thumbKey, width: processed.width, height: processed.height }, 200);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
