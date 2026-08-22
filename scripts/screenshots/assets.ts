import sharp from 'sharp';

// Rose and lavender from tokens.css, plus hand-picked tints.
export const PALETTE = ['#e98fb1', '#b49ae8', '#f3c9dd', '#8fb1e9', '#d9b4e8'];

// Dark, warm ink so initial/labels stay legible on the light gradients above.
const INK = '#2a1420';

// Minimal escaping for text interpolated into SVG markup.
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function gradient(i: number) {
  const a = PALETTE[i % PALETTE.length];
  // Skip a neighbour for contrast: pairing with i+2 (not i+1) keeps the two
  // stops visually distinct instead of near-adjacent palette tints.
  const b = PALETTE[(i + 2) % PALETTE.length];
  return `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
}

/**
 * 512×512 initial portrait.
 *
 * SVG text needs a system sans font to rasterize; on slim/minimal container
 * images (no fonts installed) sharp/libvips will render blank glyphs instead
 * of failing. Install `fonts-dejavu-core` (or equivalent) if avatars come out
 * with visible shapes but no initial.
 */
export async function avatarJpeg(initial: string, i: number): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs>${gradient(i)}</defs>
    <rect width="512" height="512" fill="url(#g)"/>
    <circle cx="256" cy="200" r="96" fill="rgba(255,255,255,0.55)"/>
    <ellipse cx="256" cy="430" rx="170" ry="120" fill="rgba(255,255,255,0.55)"/>
    <text x="256" y="236" font-family="sans-serif" font-size="110" font-weight="700" fill="${INK}" text-anchor="middle">${esc(initial)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

/** Gradient "photo" with a place label; carries no EXIF (date is set via API). */
export async function photoJpeg(
  label: string,
  i: number,
  orient: 'landscape' | 'portrait' = 'landscape',
): Promise<Buffer> {
  const [w, h] = orient === 'landscape' ? [1600, 1067] : [1067, 1600];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>${gradient(i)}</defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <circle cx="${w * 0.75}" cy="${h * 0.3}" r="${h * 0.12}" fill="rgba(255,255,255,0.35)"/>
    <text x="${w / 2}" y="${h * 0.55}" font-family="sans-serif" font-size="${h * 0.09}" font-weight="700" fill="${INK}" text-anchor="middle">${esc(label)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}
