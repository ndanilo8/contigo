// Pure image processing for uploads (design §2, §6): validation, HEIC->JPEG
// conversion, orientation baking, and thumbnail generation. No network/R2
// I/O lives here — src/pages/api/upload.ts calls processImage() then does
// the two putObject() calls itself — so this module is fully unit-testable
// (src/lib/images.test.ts) without touching a real bucket.
//
// Metadata stripping: every accepted format is re-encoded through sharp
// (never passed through as raw bytes), and `.rotate()` runs first on every
// path. `.rotate()` with no args auto-orients using the embedded EXIF
// Orientation tag and bakes it into the pixel data; sharp's output encoders
// then write a fresh, minimal metadata block (no Orientation tag needed
// anymore, and none of the original EXIF/GPS/etc. is carried over). This is
// intentional privacy hygiene, not an accident of the re-encode: the design
// doc has the *client* read EXIF (via exifr) before upload to prefill the
// taken-on date, precisely so the server can strip it afterwards. Always
// re-encoding (rather than only doing it for HEIC and passing PNG/WebP
// bytes through untouched) keeps that stripping guarantee uniform across
// every accepted format instead of a per-format special case.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Long edge of the generated thumbnail, per design §2/§6. */
const THUMB_MAX_EDGE = 640;

/** Accepted upload mime types -> the extension the ORIGINAL is stored
 *  under in R2. HEIC/HEIF both convert to JPEG (see module doc above and
 *  detectHeicSupport() below), hence `jpg` for both. */
export const ACCEPTED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'jpg',
  'image/heif': 'jpg',
};

const HEIC_MIME = new Set(['image/heic', 'image/heif']);

export class UnsupportedTypeError extends Error {
  name = 'UnsupportedTypeError';
}
export class TooLargeError extends Error {
  name = 'TooLargeError';
}
/** Thrown both when this server's sharp build has no HEIC decode support at
 *  all (detectHeicSupport() === false) AND when a specific HEIC file fails
 *  to decode even though the build generally supports the format — see the
 *  detectHeicSupport() doc comment for why the latter case exists and is
 *  folded into the same error rather than surfaced as a generic failure. */
export class HeicUnsupportedError extends Error {
  name = 'HeicUnsupportedError';
}

let heicSupportCache: boolean | undefined;

/**
 * Whether this server's sharp/libvips build can decode HEIC/HEIF input at
 * all, memoized after the first call. Checked via sharp's own format
 * capability table (`sharp.format.heif.input.buffer`) rather than a version
 * string, since libheif support is a libvips compile-time flag that varies
 * by platform/build, not by the sharp/vips version number.
 *
 * IMPORTANT caveat found while verifying this task against real photos:
 * this flag reports whether the HEIF *container* decoder is compiled in at
 * all, not whether every real-world HEIC file will actually decode. This
 * environment's libheif (1.23.1, via sharp 0.35.3/vips 8.18.3) enforces a
 * hardened default security limit on the number of item references in a
 * file's `iref` box (16); modern iPhone photos routinely embed more (e.g.
 * Live Photo / depth or portrait auxiliary images) and are rejected with
 * "Security limit exceeded" even though this flag is true. There is no
 * sharp/vips-exposed option to raise that libheif-internal limit today.
 * processImage() below treats that per-file decode failure the same as
 * build-level non-support (HeicUnsupportedError) since, either way, the
 * server cannot process that file and the client needs the same "can't use
 * this HEIC photo" message — see the try/catch around the HEIC branch.
 *
 * User-facing workaround for that case: iPhone Settings -> Camera ->
 * Formats -> "Most Compatible" makes the camera capture JPEG instead of
 * HEIC going forward (sidestepping this entirely), and most share flows
 * (Messages, AirDrop, many "share to web" pickers) already auto-convert
 * HEIC to JPEG on the way out, so re-sharing rather than sharing the
 * original camera roll file often works even without changing the setting.
 */
export function detectHeicSupport(): boolean {
  if (heicSupportCache === undefined) {
    heicSupportCache = sharp.format.heif.input.buffer;
  }
  return heicSupportCache;
}

/** Test-only: clears the memoized detectHeicSupport() result. Production
 *  code never needs this — the underlying sharp build capability can't
 *  change at runtime — but images.test.ts flips `sharp.format.heif.input`
 *  to exercise both branches and must reset the cache in between. */
export function _resetHeicSupportCacheForTests(): void {
  heicSupportCache = undefined;
}

export interface ProcessedImage {
  origBuffer: Buffer;
  /** Extension the original is stored under, e.g. `orig/<uuid>.${origExt}`. */
  origExt: string;
  origContentType: string;
  /** Always webp — `thumb/<uuid>.webp`. */
  thumbBuffer: Buffer;
  /** Final (post-orientation-bake) pixel dimensions of the original. */
  width: number;
  height: number;
}

/**
 * Validates and processes an uploaded image buffer. Pure — does no R2 I/O;
 * the caller (src/pages/api/upload.ts) generates the uuid-based keys and
 * writes both buffers to R2 itself, only after this resolves successfully
 * (so nothing is ever written to R2 for a file that fails validation, and
 * nothing is written to the DB by this endpoint at all — later tasks own
 * that).
 *
 * Throws `TooLargeError` / `UnsupportedTypeError` for validation failures
 * (-> 400 in the endpoint) and `HeicUnsupportedError` for both HEIC-support
 * cases described on detectHeicSupport() (-> 400 `heic_unsupported`, not
 * retryable — decoding the exact same bytes again cannot succeed). Any
 * other thrown error (a genuine sharp/processing fault on a non-HEIC image)
 * is left to propagate as-is; the endpoint maps that to 502 `upload_failed`
 * retryable, per design §6.
 */
export async function processImage(buffer: Buffer, mime: string): Promise<ProcessedImage> {
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new TooLargeError(`upload of ${buffer.byteLength} bytes exceeds the ${MAX_UPLOAD_BYTES}-byte limit`);
  }

  const ext = ACCEPTED_MIME[mime];
  if (!ext) {
    throw new UnsupportedTypeError(`unsupported upload mime type: ${mime}`);
  }

  const isHeic = HEIC_MIME.has(mime);
  if (isHeic && !detectHeicSupport()) {
    throw new HeicUnsupportedError('HEIC/HEIF is not supported on this server build');
  }

  let origBuffer: Buffer;
  let width: number;
  let height: number;
  let origContentType: string;

  try {
    // `.rotate()` (no args) auto-bakes EXIF orientation and is the first
    // step on every path — see the module doc comment for why every format
    // is re-encoded rather than only HEIC.
    const pipeline = sharp(buffer).rotate();

    if (isHeic) {
      origContentType = 'image/jpeg';
      ({ data: origBuffer, width, height } = await encode(pipeline.jpeg({ quality: 82 })));
    } else if (mime === 'image/png') {
      origContentType = 'image/png';
      ({ data: origBuffer, width, height } = await encode(pipeline.png()));
    } else if (mime === 'image/webp') {
      origContentType = 'image/webp';
      ({ data: origBuffer, width, height } = await encode(pipeline.webp({ quality: 90 })));
    } else {
      origContentType = 'image/jpeg';
      ({ data: origBuffer, width, height } = await encode(pipeline.jpeg({ quality: 90, mozjpeg: true })));
    }
  } catch (err) {
    if (isHeic) {
      // See detectHeicSupport()'s doc comment: a per-file decode failure
      // (e.g. libheif's iref security limit rejecting a real iPhone photo)
      // is folded into the same "HEIC unsupported" error as build-level
      // non-support, since the client-facing outcome is identical.
      throw new HeicUnsupportedError(`could not decode HEIC/HEIF image: ${(err as Error).message}`);
    }
    throw err;
  }

  const thumbBuffer = await sharp(origBuffer)
    .resize(THUMB_MAX_EDGE, THUMB_MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();

  return { origBuffer, origExt: ext, origContentType, thumbBuffer, width, height };
}

async function encode(pipeline: ReturnType<typeof sharp>): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Fresh uuid-based `orig/`/`thumb/` key pair for one upload (design §2:
 *  keys are content-addressed by uuid and never reused). Kept separate
 *  from processImage() so the latter stays pure/random-free and easy to
 *  test; the endpoint calls this once it has a successfully processed
 *  image ready to write. */
export function newImageKeys(origExt: string): { key: string; thumbKey: string } {
  const id = randomUUID();
  return { key: `orig/${id}.${origExt}`, thumbKey: `thumb/${id}.webp` };
}
