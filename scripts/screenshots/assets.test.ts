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
    expect(meta.width).toBeGreaterThan(meta.height!);
  });
});
