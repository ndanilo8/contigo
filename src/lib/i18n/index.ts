// Task 18 — i18n entry point. Deliberately NOT a full i18n library (no
// ICU, no lazy-loaded chunks, no reactive store): the whole app is two
// people and three static dictionaries, and language only ever changes via
// a profile save followed by a full page reload (src/components/Profile.svelte)
// — so there is no scenario where the UI needs to re-render into a new
// language without a fresh navigation. Given that, each top-level
// `client:load` island (Shell, Profile) sets the "current language" once,
// synchronously, at the very top of its own `<script>`, before its own
// template (or any child component's template) first evaluates `t`. Login
// and Wizard deliberately never call `setLang()` (no partner/session
// exists yet to read a preference from) and render from the English
// dictionary, matching the "English default" pre-auth behavior.
//
// `t` is exported as a `Proxy`, not a plain object reference: this file
// used to export `t` as a reassignable `let` binding, which is a live ES
// module binding on the CLIENT (one page load = one browser tab = one
// user, so a single module-level variable is safe there) but is UNSAFE on
// the SERVER — `astro dev`/the built server is one long-running Node
// process handling every request, so a plain module-level `let` is
// effectively global mutable state SHARED across every in-flight request.
// Two partners with different `lang`s hitting the same process
// concurrently (or even just two requests whose async work happens to
// interleave — Astro's rendering pipeline is not a single synchronous
// call) could each read the OTHER partner's language. The fix keeps the
// exact same call-site ergonomics (`t.section.key` reads everywhere, one
// `setLang()` call per island) while making the underlying "current
// dictionary" per-REQUEST on the server and per-PAGE-LOAD on the client:
//   - server: Node's `AsyncLocalStorage` gives each request's async call
//     graph its own isolated store, set once per request in
//     src/middleware.ts (from the authenticated partner's `lang`, before
//     any rendering starts) — see `withLang()` below. `setLang()` calls
//     inside Shell.svelte/Profile.svelte's SSR pass are then a redundant,
//     harmless reinforcement of what middleware already set.
//   - client: an ordinary module-level variable, exactly as before — one
//     browser tab is never shared across users, so there's no request
//     concurrency concern to guard against here.
// The `Proxy` resolves `t.whatever` against the CURRENT dictionary on
// every property access (never a snapshot captured once), so it stays
// correct even through a reference captured earlier, e.g.
// `const ref = t; /* ...later... */ ref.nav.home` — see i18n.test.ts.
// (This does NOT cover destructuring `const { nav } = t` at capture time —
// there is none in the codebase; grep for `{ *t *}`/`= t\.` if adding one.)
// Type-only import: erased entirely by the compiler (never emitted as a
// runtime `import`), so referencing it here is safe even in the browser
// bundle build below, which must NOT contain a real import of
// 'node:async_hooks' — see `serverStore`'s initialization.
import type { AsyncLocalStorage as AsyncLocalStorageType } from 'node:async_hooks';
import type { Lang } from '../safe';
import { en, type Dict } from './en';
import { es } from './es';
import { pt } from './pt';

export type { Dict } from './en';
export type { Lang } from '../safe';

const dicts: Record<Lang, Dict> = { en, es, pt };

/** The dictionary for `lang`, falling back to English for an unrecognized
 *  value (defensive only — `Lang` is a closed union everywhere it's typed,
 *  but this also guards a raw/legacy db value at the DB->client boundary). */
export function getDict(lang: Lang): Dict {
  return dicts[lang] ?? en;
}

// Only ever constructed server-side (see the header comment): a fresh
// AsyncLocalStorage per Node process, not per request — `.run()`/
// `.enterWith()` are what scope a *value* in it to one request. The
// `import.meta.env.SSR` guard (a compile-time constant Vite/Astro replaces
// with a literal `true`/`false`) is load-bearing, not just an optimization
// — a *static* `import { AsyncLocalStorage } from 'node:async_hooks'` at
// the top of this file would throw as soon as the browser bundle
// evaluated this module at all (Vite externalizes Node builtins for the
// client and the stub throws on access), even though `serverStore` is
// never read on the client. The dynamic `import()` below, gated behind a
// branch Vite can prove is always false in the client build, is dead-code
// eliminated instead of ever reaching the browser.
let serverStore: AsyncLocalStorageType<Dict> | undefined;
if (import.meta.env.SSR) {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  serverStore = new AsyncLocalStorage<Dict>();
}

// Client-only "current dictionary" — safe as plain module state because a
// browser tab is never shared across users/requests (see header comment).
let clientDict: Dict = en;

function currentDict(): Dict {
  if (serverStore) return serverStore.getStore() ?? en;
  return clientDict;
}

/** The current dictionary — see the file header comment for why this is a
 *  `Proxy` rather than a plain object/binding. Components import this
 *  directly, e.g. `t.letters.title` or `t.home.analogyMoons({ n: '36' })`. */
export const t: Dict = new Proxy({} as Dict, {
  get(_target, prop, receiver) {
    return Reflect.get(currentDict(), prop, receiver);
  },
  has(_target, prop) {
    return Reflect.has(currentDict(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(currentDict());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(currentDict(), prop);
  },
}) as Dict;

/** Points `t` at `lang`'s dictionary for the rest of this request
 *  (server) or this page load (client). Call this ONCE, synchronously, at
 *  the top of a top-level island's `<script>` (Shell.svelte,
 *  Profile.svelte) — never from inside a leaf component, and never
 *  reactively (`$effect`), since nothing in this app re-renders into a new
 *  language without a full page reload.
 *
 *  On the server this is a deliberately redundant safety net: `withLang()`
 *  (called from src/middleware.ts, once per request) already scopes the
 *  correct dictionary before any component renders. Calling `setLang()`
 *  again here with the same partner's `lang` re-enters the same value; it
 *  only matters for code paths that render outside the normal
 *  middleware -> page flow (e.g. a test). */
export function setLang(lang: Lang): void {
  const dict = getDict(lang);
  if (serverStore) {
    serverStore.enterWith(dict);
  } else {
    clientDict = dict;
  }
}

/** Server-only: runs `fn` with `t` resolving to `lang`'s dictionary for
 *  `fn`'s entire (possibly async) call graph — the per-request isolation
 *  boundary described in the file header comment. Called once per request
 *  from src/middleware.ts, wrapping `next()`, before any page/component
 *  rendering starts. A no-op passthrough on the client (there is no
 *  per-request concept there; `setLang()` alone is enough). */
export function withLang<T>(lang: Lang, fn: () => T): T {
  if (!serverStore) return fn();
  return serverStore.run(getDict(lang), fn);
}

/** Native display names for the language picker (Profile.svelte, design
 *  #4b/#3g) — deliberately NOT translated per language: a language picker
 *  conventionally lists each option in its own language regardless of the
 *  UI's current one ("English" / "Español" / "Português" always, in that
 *  spelling), so this lives here once rather than as a triplicated dict
 *  key in en/es/pt. */
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English',
  es: 'Español',
  pt: 'Português',
};

export const LANGUAGES: Lang[] = ['en', 'es', 'pt'];
