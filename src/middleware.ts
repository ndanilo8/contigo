import { defineMiddleware } from 'astro:middleware';
import { eq } from 'drizzle-orm';
import { getDb } from './db';
import { couple, partner } from './db/schema';
import { lookupSession, setSessionCookie, SESSION_COOKIE } from './lib/auth';
import { json } from './lib/http';
import { withLang } from './lib/i18n';

const STATIC_PREFIXES = ['/_astro/', '/favicon', '/logo', '/avatars/', '/weather/'];
// Any request path with a file extension (css/js/png/svg/...) is a static
// asset, not a route. The node adapter (standalone mode) serves these
// straight from disk before middleware ever runs, but we don't rely on
// that — this check is what actually keeps DB queries off the asset path.
const HAS_EXTENSION = /\.[^/]+$/;

function isStaticAsset(pathname: string): boolean {
  if (STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  return !pathname.startsWith('/api/') && HAS_EXTENSION.test(pathname);
}

// Always public, whenever the couple has finished setup.
const ALWAYS_PUBLIC_PREFIXES = ['/login', '/api/login'];
// Public ONLY while the partner table is empty (the setup wizard itself).
// Once setup is done, /setup (the page) redirects to '/' below, but
// /api/setup is deliberately NOT specially gated here — it falls through
// to the normal session check like any other /api/* route, so it's
// reachable by an authenticated partner. The Task 19 endpoint itself must
// reject (re-)running the wizard once partners already exist.
const SETUP_PREFIXES = ['/setup', '/api/setup'];

function startsWithAny(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // PERF: never touch the db for static assets.
  if (isStaticAsset(pathname)) {
    return next();
  }

  // Resolve client IP. The only ingress is a cloudflared tunnel, so
  // CF-Connecting-IP is trusted when present; clientAddress can throw in
  // some contexts (e.g. no adapter support), so guard it.
  const cfIp = context.request.headers.get('CF-Connecting-IP');
  let clientIp = '127.0.0.1';
  if (cfIp) {
    clientIp = cfIp;
  } else {
    try {
      clientIp = context.clientAddress;
    } catch {
      clientIp = '127.0.0.1';
    }
  }
  context.locals.clientIp = clientIp;

  const db = getDb();
  const partners = await db.select().from(partner);
  context.locals.partners = partners;
  context.locals.couple = (await db.select().from(couple).where(eq(couple.id, 1)))[0] ?? null;
  context.locals.partner = null;

  // Session resolution runs for every non-static request — including
  // ALWAYS_PUBLIC_PREFIXES paths like /login — so pages such as /login can
  // tell an already-authenticated visitor apart from a stranger (and
  // redirect them away) instead of just re-rendering the login form.
  // Guarded on partners.length: with no partner rows yet (pre-setup) no
  // session could legitimately exist — sessions are only ever created by a
  // successful login against an existing partner row — so there's nothing
  // to look up, and partners.find() below would trivially miss anyway.
  if (partners.length > 0) {
    const token = context.cookies.get(SESSION_COOKIE)?.value;
    const lookup = token ? await lookupSession(db, token, new Date()) : null;
    const authedPartner = lookup ? partners.find((p) => p.id === lookup.partnerId) ?? null : null;
    context.locals.partner = authedPartner;

    // lookupSession() slid the DB row's expiry forward, but the browser's
    // cookie maxAge was fixed at login (Task 7) and won't track that on its
    // own — re-issue the same token with a fresh maxAge so the cookie doesn't
    // die at the original ~180-day mark while the session itself stays alive.
    if (lookup?.renewed && authedPartner && token) {
      setSessionCookie(context.cookies, token);
    }
  }

  // Task 18 (i18n) / language-switch fix: the authenticated partner's
  // `lang` (or English pre-auth — Login/Wizard render English regardless,
  // see src/lib/i18n/index.ts's header comment), scoped to this request's
  // entire async call graph via `withLang()` BEFORE any page rendering
  // starts. This is what makes `t` (src/lib/i18n/index.ts) per-request
  // correct on the server: without it, two partners with different
  // languages hitting this same Node process could have one request's
  // rendering read the other's language.
  const lang = context.locals.partner?.lang ?? 'en';

  // The wizard hasn't run yet: everything except /setup, /api/setup (and
  // static assets, handled above) redirects there. This is re-checked on
  // every request (not cached) so the wizard completing takes effect
  // immediately for the very next request.
  if (partners.length === 0) {
    if (startsWithAny(pathname, SETUP_PREFIXES)) {
      return withLang(lang, next);
    }
    return context.redirect('/setup');
  }

  // Setup is done: the wizard page itself redirects away.
  if (startsWithAny(pathname, ['/setup'])) {
    return context.redirect('/');
  }

  if (startsWithAny(pathname, ALWAYS_PUBLIC_PREFIXES)) {
    return withLang(lang, next);
  }

  if (!context.locals.partner) {
    if (pathname.startsWith('/api/')) {
      return json({ error: 'unauthenticated' }, 401);
    }
    return context.redirect('/login');
  }

  return withLang(lang, next);
});
