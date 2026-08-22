// `pnpm screenshots` — produces the README assets in .github/readme/ from a
// real `astro dev` against a scratch DB + ephemeral MinIO (infra.ts) seeded
// with fictional demo data (seed-demo.ts). Every shot is a named function
// below; main() runs them in order and ALWAYS tears the environment down
// (finally + SIGINT/SIGTERM), because the detached astro child would
// otherwise outlive a Ctrl-C. The owner's data/contigo.db mtime is compared
// before/after the whole run as proof it was never touched.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import * as infra from './infra';
import { seedDemo, type DemoFacts } from './seed-demo';
import { PALETTE } from './assets';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = join(ROOT, '.github/readme');

const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 };

// Exact shape of GET /api/weather (src/lib/weather.ts WeatherInfo per
// partner, null when unknown). Stubbed so the shots never hit Open-Meteo
// and always show the same sunny Madrid / partly cloudy Rome.
const WEATHER = {
  him: { temp: 31, icon: 'clear-day' },
  her: { temp: 28, icon: 'partly-cloudy-day' },
};

// TabBar.svelte ITEMS order.
const TAB = { home: 0, memories: 1, letters: 2, bucket: 3, songs: 4 } as const;

const NAV_TIMEOUT = 60_000; // first dev-mode loads compile in Vite

const PNG_NAMES = ['hero', 'home-mobile', 'home-desktop', 'birthday', 'anniversary', 'letters', 'letter-compose',
  'memories', 'memory-detail', 'bucket', 'bucket-checkoff', 'songs', 'profile', 'setup', 'login'];

type PageFn = (page: Page) => Promise<void>;

async function withContext(
  browser: Browser,
  opts: Record<string, unknown>,
  fn: (page: Page, ctx: BrowserContext) => Promise<void>,
  cookie?: string,
  fixedNow?: string,
): Promise<void> {
  const ctx = await browser.newContext({ ...opts, baseURL: infra.BASE, colorScheme: 'dark' });
  if (cookie) {
    const [name, value] = cookie.split('=');
    await ctx.addCookies([{ name, value, url: infra.BASE }]);
  }
  // Astro's dev toolbar overlays the tab bar (intercepts clicks, shows in
  // shots); hide it client-side rather than touching the app config.
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'astro-dev-toolbar{display:none!important}';
      document.head.appendChild(style);
    });
  });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(NAV_TIMEOUT);
  page.setDefaultTimeout(30_000);
  await page.route('**/api/weather*', (r) => r.fulfill({ json: WEATHER }));
  // Install the fixed clock BEFORE any navigation: Celebration.svelte
  // re-reads the clock on hydration and would undo the server's fake mode.
  if (fixedNow) {
    await page.clock.install({ time: new Date(fixedNow) });
    await page.clock.setFixedTime(new Date(fixedNow));
  }
  try { await fn(page, ctx); } finally { await ctx.close(); }
}

const withPage = (browser: Browser, opts: Record<string, unknown>, fn: PageFn, cookie?: string, fixedNow?: string) =>
  withContext(browser, opts, (page) => fn(page), cookie, fixedNow);

const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
const settle = (page: Page, ms = 1500) => page.waitForTimeout(ms);

/** Navigate and wait for the home dashboard (counter + globe) to be drawn. */
async function gotoHome(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByText(/contigo desde/i).first().waitFor();
  await settle(page, 2000);
}

async function clickTab(page: Page, index: number): Promise<void> {
  await page.locator('nav.tabbar button.item').nth(index).click();
  await page.waitForLoadState('networkidle');
  await settle(page);
}

// ---------------------------------------------------------------- shots

async function shotSetup(browser: Browser): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await page.goto('/setup');
    await page.waitForLoadState('networkidle');
    // The wizard focuses its heading for screen readers; drop the ring.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await settle(page);
    await shot(page, 'setup');
  });
}

async function shotLogin(browser: Browser): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await page.goto('/login');
    await page.waitForLoadState('networkidle');
    await page.locator('input').first().waitFor();
    await settle(page);
    await shot(page, 'login');
  });
}

async function shotHome(browser: Browser, cookie: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await shot(page, 'home-mobile');
  }, cookie);
  await withPage(browser, DESKTOP, async (page) => {
    await gotoHome(page);
    await shot(page, 'home-desktop');
  }, cookie);
}

async function shotMemories(browser: Browser, cookie: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await clickTab(page, TAB.memories);
    await page.locator('button.tile').first().waitFor();
    await settle(page);
    await shot(page, 'memories');
    await page.locator('button.tile').first().click();
    await page.waitForLoadState('networkidle');
    await settle(page);
    await shot(page, 'memory-detail');
  }, cookie);
}

async function shotLetters(browser: Browser, cookie: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await clickTab(page, TAB.letters);
    await shot(page, 'letters');
    const link = page.locator('button.new-link');
    if (await link.count()) await link.first().click();
    else await page.locator('button.fab').first().click();
    await settle(page);
    await shot(page, 'letter-compose');
  }, cookie);
}

async function shotBucket(browser: Browser, cookie: string, openTitle: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await clickTab(page, TAB.bucket);
    await shot(page, 'bucket');
    await page.locator('button.row--open', { hasText: openTitle }).first().click();
    await settle(page);
    await shot(page, 'bucket-checkoff');
    await page.keyboard.press('Escape');
  }, cookie);
}

async function shotSongs(browser: Browser, cookie: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await clickTab(page, TAB.songs);
    await shot(page, 'songs');
  }, cookie);
}

async function shotProfile(browser: Browser, cookie: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await page.goto('/profile');
    await page.waitForLoadState('networkidle');
    await settle(page);
    await shot(page, 'profile');
  }, cookie);
}

async function shotCelebration(browser: Browser, cookie: string, fixedNow: string, name: string): Promise<void> {
  await withPage(browser, MOBILE, async (page) => {
    await gotoHome(page);
    await shot(page, name);
  }, cookie, fixedNow);
}

async function recordDemoGif(browser: Browser, cookie: string, dir: string): Promise<void> {
  let videoPath: string | undefined;
  await withContext(browser, { ...MOBILE, recordVideo: { dir, size: { width: 390, height: 844 } } }, async (page) => {
    await gotoHome(page);
    await page.waitForTimeout(2500);
    await page.locator('nav.tabbar button.item').nth(TAB.letters).click();
    await page.waitForTimeout(2000);
    await page.locator('nav.tabbar button.item').nth(TAB.memories).click();
    await page.waitForTimeout(2000);
    videoPath = await page.video()?.path();
  }, cookie);
  if (!videoPath) throw new Error('no video recorded');

  const gif = join(OUT, 'demo.gif');
  const pal = join(dir, 'pal.png');
  const MAX = 3 * 1024 * 1024;
  for (const fps of [15, 12, 10]) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', videoPath,
      '-vf', `fps=${fps},scale=390:-1:flags=lanczos,palettegen`, pal], { stdio: 'inherit' });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', videoPath, '-i', pal,
      '-lavfi', `fps=${fps},scale=390:-1:flags=lanczos[x];[x][1:v]paletteuse`, gif], { stdio: 'inherit' });
    const size = statSync(gif).size;
    console.log(`demo.gif @ ${fps} fps: ${(size / 1024).toFixed(0)} KB`);
    if (size <= MAX) return;
  }
  throw new Error('demo.gif exceeds 3 MB even at 10 fps');
}

async function composeHero(): Promise<void> {
  const W = 2400, H = 1400;
  const [c0, c1, c2] = [PALETTE[1], PALETTE[0], PALETTE[3]];
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${c0}"/><stop offset="0.5" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.8" cy="0.15" r="0.6">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect width="100%" height="100%" fill="url(#glow)"/>
  </svg>`);

  const desktop = await sharp(join(OUT, 'home-desktop.png')).resize({ width: 1500 }).png().toBuffer();
  const dMeta = await sharp(desktop).metadata();
  const desktopRounded = await rounded(desktop, dMeta.width!, dMeta.height!, 28);

  const mobile = await sharp(join(OUT, 'home-mobile.png')).resize({ width: 560 }).png().toBuffer();
  const mMeta = await sharp(mobile).metadata();
  const mobileRounded = await rounded(mobile, mMeta.width!, mMeta.height!, 64);

  const dx = 80, dy = 80;
  const mx = W - 80 - mMeta.width!, my = H - 80 - mMeta.height!;

  await sharp(bg)
    .composite([
      { input: await shadow(dMeta.width!, dMeta.height!, 28), left: dx - 60, top: dy - 30 },
      { input: desktopRounded, left: dx, top: dy },
      { input: await shadow(mMeta.width!, mMeta.height!, 64), left: mx - 60, top: my - 30 },
      { input: mobileRounded, left: mx, top: my },
    ])
    .png({ compressionLevel: 9 })
    .toFile(join(OUT, 'hero.png'));
}

/** Clip `png` to a rounded rectangle via an SVG alpha mask. */
async function rounded(png: Buffer, w: number, h: number, r: number): Promise<Buffer> {
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);
  return sharp(png).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
}

/** Soft black blob, blurred, slightly larger than the image (offset by the caller). */
async function shadow(w: number, h: number, r: number): Promise<Buffer> {
  const pad = 60;
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w + pad * 2}" height="${h + pad * 2}"><rect x="${pad}" y="${pad + 30}" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#000" fill-opacity="0.45"/></svg>`);
  return sharp(svg).blur(30).png().toBuffer();
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const realBefore = infra.realDbMtime();
  mkdirSync(OUT, { recursive: true });
  const dir = infra.scratchDir();
  const db = join(dir, 'demo.db');

  let server: ChildProcess | null = null;
  let browser: Browser | null = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try { await browser?.close(); } catch {}
    if (server) await infra.stopServer(server);
    infra.stopMinio();
    infra.cleanupDir(dir);
  };
  const onSignal = (sig: NodeJS.Signals) => {
    console.error(`\n${sig} — cleaning up`);
    cleanup().finally(() => process.exit(130));
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  try {
    infra.startMinio();
    await infra.waitForMinioAndCreateBucket();
    infra.migrate(db);
    server = await infra.startServer(db);
    browser = await chromium.launch();

    await shotSetup(browser);

    const facts: DemoFacts = await seedDemo(db, new Date());
    const { cookie } = facts;

    await shotLogin(browser);
    await shotHome(browser, cookie);
    await shotMemories(browser, cookie);
    await shotLetters(browser, cookie);
    await shotBucket(browser, cookie, facts.openBucketTitle);
    await shotSongs(browser, cookie);
    await shotProfile(browser, cookie);
    await recordDemoGif(browser, cookie, dir);

    // Celebration modes: restart the server with the fake clock, and freeze
    // the browser clock to the same instant (see src/lib/dates.ts now()).
    await infra.stopServer(server);
    server = await infra.startServer(db, facts.birthdayFakeNow);
    await shotCelebration(browser, cookie, facts.birthdayFakeNow, 'birthday');
    await infra.stopServer(server);
    server = await infra.startServer(db, facts.anniversaryFakeNow);
    await shotCelebration(browser, cookie, facts.anniversaryFakeNow, 'anniversary');

    await composeHero();
  } finally {
    await cleanup();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }

  if (realBefore !== infra.realDbMtime()) throw new Error('REFUSING: data/contigo.db changed during the run');

  const files = [...PNG_NAMES.map((n) => `${n}.png`), 'demo.gif'];
  const missing = files.filter((f) => !existsSync(join(OUT, f)));
  if (missing.length) throw new Error(`missing outputs: ${missing.join(', ')}`);
  for (const f of files) {
    console.log(`${f.padEnd(22)} ${(statSync(join(OUT, f)).size / 1024).toFixed(0).padStart(6)} KB`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
