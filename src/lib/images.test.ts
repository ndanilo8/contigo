import { afterEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  _resetHeicSupportCacheForTests,
  ACCEPTED_MIME,
  detectHeicSupport,
  HeicUnsupportedError,
  MAX_UPLOAD_BYTES,
  newImageKeys,
  processImage,
  TooLargeError,
  UnsupportedTypeError,
} from './images';

// All fixtures are generated in-process with sharp's `create` input (no
// files on disk, no network) so these tests stay fast and hermetic.
function makePng(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } })
    .png()
    .toBuffer();
}

function makeJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 100, b: 50 } } })
    .jpeg()
    .toBuffer();
}

function makeWebp(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 50, g: 150, b: 220 } } })
    .webp()
    .toBuffer();
}

describe('processImage', () => {
  it('processes a small png: correct dims, content type, and a webp thumb', async () => {
    const buf = await makePng(10, 8);
    const res = await processImage(buf, 'image/png');

    expect(res.origExt).toBe('png');
    expect(res.origContentType).toBe('image/png');
    expect(res.width).toBe(10);
    expect(res.height).toBe(8);

    const thumbMeta = await sharp(res.thumbBuffer).metadata();
    expect(thumbMeta.format).toBe('webp');
    // Smaller than the 640 cap to begin with: thumbnail must not be upscaled.
    expect(thumbMeta.width).toBe(10);
    expect(thumbMeta.height).toBe(8);
  });

  it('processes a jpeg and preserves the jpeg content type', async () => {
    const buf = await makeJpeg(40, 30);
    const res = await processImage(buf, 'image/jpeg');
    expect(res.origExt).toBe('jpg');
    expect(res.origContentType).toBe('image/jpeg');
    const origMeta = await sharp(res.origBuffer).metadata();
    expect(origMeta.format).toBe('jpeg');
  });

  it('processes a webp and preserves the webp content type', async () => {
    const buf = await makeWebp(40, 30);
    const res = await processImage(buf, 'image/webp');
    expect(res.origExt).toBe('webp');
    expect(res.origContentType).toBe('image/webp');
    const origMeta = await sharp(res.origBuffer).metadata();
    expect(origMeta.format).toBe('webp');
  });

  it('resizes a >640px original down to a 640-long-edge thumb, preserving aspect ratio', async () => {
    const buf = await makeJpeg(1000, 500);
    const res = await processImage(buf, 'image/jpeg');
    expect(res.width).toBe(1000);
    expect(res.height).toBe(500);

    const thumbMeta = await sharp(res.thumbBuffer).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(thumbMeta.width).toBe(640);
    expect(thumbMeta.height).toBe(320); // 1000x500 -> long edge 640 keeps 2:1 aspect
  });

  it('rejects an oversized buffer with TooLargeError', async () => {
    const big = Buffer.alloc(MAX_UPLOAD_BYTES + 1);
    await expect(processImage(big, 'image/jpeg')).rejects.toBeInstanceOf(TooLargeError);
  });

  it('rejects an unaccepted mime type with UnsupportedTypeError', async () => {
    const buf = await makePng(10, 8);
    await expect(processImage(buf, 'image/gif')).rejects.toBeInstanceOf(UnsupportedTypeError);
  });

  it('every ACCEPTED_MIME entry maps to a non-empty extension', () => {
    for (const [mime, ext] of Object.entries(ACCEPTED_MIME)) {
      expect(mime).toMatch(/^image\//);
      expect(ext.length).toBeGreaterThan(0);
    }
  });
});

// HEIC is exercised by flipping sharp's own capability table rather than by
// mocking detectHeicSupport() (an ESM live-binding spyOn wouldn't reliably
// intercept processImage()'s internal call to it) or by feeding a real HEIC
// file (this build always fails to decode real iPhone photos regardless —
// see the doc comment on detectHeicSupport() in images.ts — so a real
// fixture can't cleanly demonstrate the "supported" branch either). Mutating
// the table directly and resetting the memoized cache exercises exactly the
// branch processImage() actually takes.
describe('HEIC handling', () => {
  afterEach(() => {
    // sharp.format is a shared, mutable, process-wide singleton table --
    // restore it and clear the memoized result so no other test/file sees
    // a patched value.
    sharp.format.heif.input.buffer = true;
    _resetHeicSupportCacheForTests();
  });

  it('detectHeicSupport() reflects sharp.format.heif.input.buffer', () => {
    sharp.format.heif.input.buffer = true;
    _resetHeicSupportCacheForTests();
    expect(detectHeicSupport()).toBe(true);

    sharp.format.heif.input.buffer = false;
    _resetHeicSupportCacheForTests();
    expect(detectHeicSupport()).toBe(false);
  });

  it('rejects HEIC uploads with HeicUnsupportedError when the build lacks support', async () => {
    sharp.format.heif.input.buffer = false;
    _resetHeicSupportCacheForTests();

    const buf = await makePng(10, 8); // content is irrelevant: rejected before any decode attempt
    await expect(processImage(buf, 'image/heic')).rejects.toBeInstanceOf(HeicUnsupportedError);
  });

  it('folds a per-file HEIC decode failure into HeicUnsupportedError even when the build supports HEIC', async () => {
    // Build-level support is on, but the bytes aren't a real HEIC file (no
    // network/real fixture needed, and no real iPhone photo would cleanly
    // demonstrate this either -- see the module doc comment on
    // detectHeicSupport(): every real one decode-fails on this build too,
    // just via a different libheif error). What this test proves is the
    // try/catch in processImage()'s HEIC branch: a decode failure past the
    // detectHeicSupport() gate must still surface as HeicUnsupportedError,
    // not an unhandled/generic error.
    sharp.format.heif.input.buffer = true;
    _resetHeicSupportCacheForTests();

    const garbage = Buffer.from('not a real heic file, just garbage bytes');
    await expect(processImage(garbage, 'image/heic')).rejects.toBeInstanceOf(HeicUnsupportedError);
  });
});

describe('newImageKeys', () => {
  it('produces a matching uuid-based orig/thumb key pair with the right extensions', () => {
    const { key, thumbKey } = newImageKeys('jpg');
    expect(key).toMatch(/^orig\/[0-9a-f-]{36}\.jpg$/);
    expect(thumbKey).toMatch(/^thumb\/[0-9a-f-]{36}\.webp$/);
    // Same uuid links the pair together.
    expect(key.slice('orig/'.length, -'.jpg'.length)).toBe(thumbKey.slice('thumb/'.length, -'.webp'.length));
  });

  it('generates a fresh uuid each call', () => {
    const a = newImageKeys('jpg');
    const b = newImageKeys('jpg');
    expect(a.key).not.toBe(b.key);
  });
});
