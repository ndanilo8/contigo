#!/usr/bin/env node
// Generates every raster brand asset (favicon-32, app icons, apple-touch-icon,
// og.png) from src/assets/brand/logo.png. Idempotent — re-run any time the logo
// changes; run via `pnpm brand:gen`. Outputs are committed (see Task 21 in
// docs/plans/2026-08-08-contigo-app.md), so this script is dev tooling, not
// something that needs to run at build/deploy time.
//
// og.png's "CONTIGO" wordmark is rendered by headless Chromium (Playwright),
// not sharp — sharp's text() (libvips -> Pango/fontconfig) can load Manrope's
// woff2 by file path fine, but ad-hoc `FcConfigAppFontAddFile` registration
// only exposes ~2 weight buckets from the variable font, not true 800, and
// silently substitutes a fallback face for anything it can't match — which
// is exactly what happened the first time around (the checked-in wordmark
// came out as an unrelated slab-serif, not Manrope). A real browser resolves
// `@font-face { font-weight: 200 800 }` + `font-weight: 800` correctly, and
// matches the header wordmark's actual CSS (Header.svelte's `.wordmark`:
// Manrope Variable, weight 800, `letter-spacing: 0.22em`, `--color-text`
// #f3e9f1) instead of approximating it.
//
// Playwright isn't a project dependency (nothing else in the app needs a
// browser) — it's resolved from wherever it happens to be installed:
// PLAYWRIGHT_DIR (a directory to resolve the `playwright` package from) if
// set, then normal resolution from this repo, then a scan of
// node_modules/.pnpm for a hoisted `playwright@*` package. If none of that
// finds it (or the launch fails for any reason, e.g. no Chromium binary
// downloaded), og.png generation falls back to the sharp/Pango renderer
// below — worse typography, but the script still produces *something*
// rather than hard-failing.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const LOGO_PNG = path.join(ROOT, 'src/assets/brand/logo.png');
const PUBLIC = path.join(ROOT, 'public');
const ICONS_DIR = path.join(PUBLIC, 'icons');

// Brand tokens (kept in sync with src/styles/tokens.css by hand — this
// script has no reason to parse CSS for four hex values).
const COLOR_BG = '#1c1420'; // --color-bg
const COLOR_BG_PAGE = '#120d16'; // --color-bg-page
const COLOR_ROSE = '#e98fb1'; // --color-rose
const COLOR_LAVENDER = '#b49ae8'; // --color-lavender
const COLOR_WORDMARK = '#f3e9f1'; // --color-text — matches Header.svelte's .wordmark exactly

const MANROPE_FONTFILE = path.join(
  ROOT,
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'
);

async function logoBuffer() {
  return sharp(LOGO_PNG).toBuffer();
}

/** Transparent square, logo contain-fit centered. Used for the 32px favicon. */
async function makeTransparentIcon(size) {
  return sharp(await logoBuffer())
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/**
 * Solid-background square, logo contain-fit at ~70% of the canvas, centered.
 * The padding keeps the mark inside the "safe zone" that maskable-icon
 * consumers (Android adaptive icons, PWA installs) crop to.
 */
async function makePaddedIcon(size, bg = COLOR_BG) {
  const inner = Math.round(size * 0.7);
  const logo = await sharp(await logoBuffer())
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: bg } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toBuffer();
}

/** Soft radial rose/lavender glow, rasterized then blurred, sized to the canvas. */
async function makeGlow(width, height) {
  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="rose" cx="18%" cy="12%" r="45%">
          <stop offset="0%" stop-color="${COLOR_ROSE}" stop-opacity="0.32" />
          <stop offset="100%" stop-color="${COLOR_ROSE}" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="lav" cx="84%" cy="90%" r="45%">
          <stop offset="0%" stop-color="${COLOR_LAVENDER}" stop-opacity="0.28" />
          <stop offset="100%" stop-color="${COLOR_LAVENDER}" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#rose)" />
      <rect width="${width}" height="${height}" fill="url(#lav)" />
    </svg>
  `;
  return sharp(Buffer.from(svg)).blur(90).png().toBuffer();
}

/** Pango-markup text rendered via Manrope, loaded straight from the woff2 file. */
async function makeWordmark({ text, weight = 'Bold', size = 36, letterSpacing = 3000 }) {
  const markup = `<span font_desc="Manrope ${weight} ${size}" foreground="${COLOR_WORDMARK}" letter_spacing="${letterSpacing}">${text}</span>`;
  return sharp({
    text: { text: markup, fontfile: MANROPE_FONTFILE, rgba: true, dpi: 300 },
  })
    .png()
    .toBuffer();
}

/** Locates an installed `playwright` package without it being a project dependency. */
function resolvePlaywrightEntry() {
  const req = createRequire(import.meta.url);
  const searchDirs = [process.env.PLAYWRIGHT_DIR, ROOT].filter(Boolean);
  for (const dir of searchDirs) {
    try {
      return req.resolve('playwright', { paths: [dir] });
    } catch {
      // try the next candidate
    }
  }
  // Fall back to scanning pnpm's flat store directly — playwright can be
  // present there (a transitive/dev install elsewhere in the workspace)
  // without being hoisted to a resolvable node_modules/playwright.
  try {
    const pnpmDir = path.join(ROOT, 'node_modules/.pnpm');
    const entry = readdirSync(pnpmDir).find((d) => d.startsWith('playwright@'));
    if (entry) {
      const candidate = path.join(pnpmDir, entry, 'node_modules/playwright/index.js');
      return req.resolve(candidate);
    }
  } catch {
    // no pnpm store, or nothing matched — give up below
  }
  return null;
}

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const OG_LOGO_HEIGHT = 200;
const OG_LOGO_TOP = Math.round(OG_HEIGHT * 0.4 - OG_LOGO_HEIGHT / 2);
const OG_WORDMARK_TOP = OG_LOGO_TOP + OG_LOGO_HEIGHT + 40;

function ogHtml({ logoBase64, fontBase64 }) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'Manrope Variable';
    font-style: normal;
    font-weight: 200 800;
    src: url(data:font/woff2;base64,${fontBase64}) format('woff2-variations');
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${OG_WIDTH}px; height: ${OG_HEIGHT}px; overflow: hidden; }
  .canvas {
    position: relative;
    width: ${OG_WIDTH}px;
    height: ${OG_HEIGHT}px;
    background:
      radial-gradient(ellipse 640px 640px at 18% 12%, rgba(233, 143, 177, 0.32) 0%, rgba(233, 143, 177, 0.10) 35%, rgba(233, 143, 177, 0) 72%),
      radial-gradient(ellipse 640px 640px at 84% 92%, rgba(180, 154, 232, 0.28) 0%, rgba(180, 154, 232, 0.09) 35%, rgba(180, 154, 232, 0) 72%),
      ${COLOR_BG_PAGE};
  }
  .logo {
    position: absolute;
    top: ${OG_LOGO_TOP}px;
    left: 50%;
    transform: translateX(-50%);
    height: ${OG_LOGO_HEIGHT}px;
    width: auto;
  }
  .wordmark {
    position: absolute;
    top: ${OG_WORDMARK_TOP}px;
    left: 0;
    width: 100%;
    text-align: center;
    font-family: 'Manrope Variable', sans-serif;
    font-weight: 800;
    font-size: 54px;
    letter-spacing: 0.22em;
    /* letter-spacing only trails the last glyph, so a plain centered block
       reads as shifted left by ~half a letter's worth of tracking — nudge
       right to compensate and land visually centered. */
    padding-left: 0.22em;
    color: ${COLOR_WORDMARK};
  }
</style>
</head>
<body>
  <div class="canvas">
    <img class="logo" src="data:image/png;base64,${logoBase64}" alt="" />
    <div class="wordmark">CONTIGO</div>
  </div>
</body>
</html>`;
}

/** Preferred og.png renderer: real Manrope, real @font-face weight/tracking, via headless Chromium. */
async function makeOgImageChromium() {
  const entry = resolvePlaywrightEntry();
  if (!entry) return null;

  // playwright's entry point is CJS; cjs-module-lexer doesn't always detect
  // `chromium` as a static named export, so fall back to `.default.chromium`.
  const playwrightModule = await import(pathToFileURL(entry).href);
  const chromium = playwrightModule.chromium ?? playwrightModule.default.chromium;
  const logoBase64 = readFileSync(LOGO_PNG).toString('base64');
  const fontBase64 = readFileSync(MANROPE_FONTFILE).toString('base64');
  const html = ogHtml({ logoBase64, fontBase64 });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: OG_WIDTH, height: OG_HEIGHT },
      deviceScaleFactor: 1,
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ type: 'png' });
  } finally {
    await browser.close();
  }
}

/** Fallback og.png renderer (sharp + Pango) — used only if Chromium is unavailable. */
async function makeOgImageSharp() {
  const width = 1200;
  const height = 630;

  const glow = await makeGlow(width, height);

  const logoHeight = 200;
  const logo = await sharp(await logoBuffer())
    .resize({ height: logoHeight, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  const logoMeta = await sharp(logo).metadata();
  const logoWidth = logoMeta.width ?? logoHeight;

  const wordmark = await makeWordmark({ text: 'CONTIGO' });
  const wordmarkMeta = await sharp(wordmark).metadata();
  const wordmarkWidth = wordmarkMeta.width ?? 0;

  // Logo centered around ~40% height; wordmark sits below with breathing room.
  const logoTop = Math.round(height * 0.4 - logoHeight / 2);
  const logoLeft = Math.round((width - logoWidth) / 2);
  const wordmarkTop = logoTop + logoHeight + 44;
  const wordmarkLeft = Math.round((width - wordmarkWidth) / 2);

  return sharp({ create: { width, height, channels: 4, background: COLOR_BG_PAGE } })
    .composite([
      { input: glow, left: 0, top: 0, blend: 'over' },
      { input: logo, left: logoLeft, top: logoTop },
      { input: wordmark, left: wordmarkLeft, top: wordmarkTop },
    ])
    .png()
    .toBuffer();
}

async function makeOgImage() {
  try {
    const buffer = await makeOgImageChromium();
    if (buffer) {
      console.log('  [og.png] rendered via headless Chromium (true Manrope 800, 0.22em tracking)');
      return buffer;
    }
    console.log('  [og.png] Playwright not found — falling back to sharp/Pango renderer');
  } catch (err) {
    console.warn(`  [og.png] Chromium render failed (${err.message}) — falling back to sharp/Pango renderer`);
  }
  return makeOgImageSharp();
}

async function emit(relPath, buffer) {
  const fullPath = path.join(PUBLIC, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
  const meta = await sharp(buffer).metadata();
  console.log(`  ${relPath}  (${meta.width}x${meta.height}, ${buffer.length} bytes)`);
}

async function main() {
  await mkdir(ICONS_DIR, { recursive: true });

  console.log('Generating brand assets from src/assets/brand/logo.png...');

  await emit('favicon-32.png', await makeTransparentIcon(32));
  await emit('icons/icon-192.png', await makePaddedIcon(192));
  await emit('icons/icon-512.png', await makePaddedIcon(512));
  await emit('apple-touch-icon.png', await makePaddedIcon(180));
  await emit('og.png', await makeOgImage());

  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
