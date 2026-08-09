// City search for CityPicker.svelte, used by BOTH the first-run setup
// wizard (pre-auth, no session/partner exists yet) and Profile's
// post-setup location editor (session-guarded). Mounted at
// /api/setup/citysearch — not /api/citysearch — specifically so
// src/middleware.ts's existing SETUP_PREFIXES exemption covers both cases
// for free, with no separate exemption list to add or maintain:
//   - pre-setup (partner table empty): middleware's SETUP_PREFIXES check
//     matches any '/api/setup' or '/api/setup/...' path and lets it
//     through unauthenticated — see middleware.ts's "Public ONLY while
//     the partner table is empty" comment. Wizard.svelte hits this route
//     directly under that exemption, same as POST /api/setup and POST
//     /api/setup/avatar already do.
//   - post-setup (partner table non-empty): middleware's own comment on
//     SETUP_PREFIXES is explicit that '/api/setup' is deliberately NOT
//     specially gated once partners exist — it "falls through to the
//     normal session check like any other /api/* route", 401-ing an
//     unauthenticated request and populating `locals.partner` for an
//     authenticated one. Profile.svelte's CityPicker hits this exact
//     same route after login and gets that guard automatically.
// This endpoint does not need (and deliberately has no) additional
// AlreadySetupError-style self-guard like POST /api/setup and POST
// /api/setup/avatar have: this is a read-only, non-mutating search, so
// running it again after setup is harmless — there's no "wizard replayed
// after the fact" risk to close off, unlike those two writes.
import type { APIRoute } from 'astro';
import { searchCities } from '../../../lib/citysearch';
import { json } from '../../../lib/http';
import type { Lang } from '../../../lib/safe';

const LANGS: readonly Lang[] = ['en', 'es', 'pt'];
// Mirrors src/pages/api/setup/index.ts's/profile/index.ts's general
// "cap absurd input, don't bother with a dedicated error code for it"
// approach — a city name has no legitimate reason to be this long, so
// this just truncates rather than 400ing.
const MAX_QUERY_LENGTH = 64;

/** The requesting partner's own `lang` once authenticated; falls back to
 *  the `lang` query param (default 'en') pre-auth, since there's no
 *  partner/session yet for Wizard.svelte to read a preference from — same
 *  "English default" reasoning Login.svelte/Wizard.svelte use elsewhere
 *  (see src/lib/i18n/index.ts's header comment). */
function resolveLang(requestedLang: string | null, partnerLang: Lang | undefined): Lang {
  if (partnerLang) return partnerLang;
  if (requestedLang && (LANGS as readonly string[]).includes(requestedLang)) return requestedLang as Lang;
  return 'en';
}

export const GET: APIRoute = async ({ url, locals }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH);
  const lang = resolveLang(url.searchParams.get('lang'), locals.partner?.lang);

  const results = await searchCities(q, lang);
  return json({ results }, 200);
};

// Any method other than GET.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
