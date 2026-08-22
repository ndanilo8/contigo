import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { avatarJpeg, photoJpeg } from './assets';

describe('demo assets', () => {
  it('renders an avatar as a square JPEG', async () => {
    const buf = await avatarJpeg('A', 0);
    const meta = await sharp(buf).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
  });
  it('renders a photo with the requested orientation', async () => {
    const meta = await sharp(await photoJpeg('Madrid', 2, 'landscape')).metadata();
    expect(meta.width).toBeGreaterThan(meta.height ?? 0);
  });
  it('renders a portrait photo taller than it is wide', async () => {
    const meta = await sharp(await photoJpeg('x', 0, 'portrait')).metadata();
    expect(meta.height ?? 0).toBeGreaterThan(meta.width ?? 0);
  });
  it('renders different buffers for an initial vs. blank text', async () => {
    const withInitial = await avatarJpeg('A', 0);
    const blank = await avatarJpeg('', 0);
    expect(Buffer.compare(withInitial, blank)).not.toBe(0);
  });
});
