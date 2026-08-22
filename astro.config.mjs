// @ts-check
import { defineConfig, envField } from 'astro/config';

import node from '@astrojs/node';
import svelte from '@astrojs/svelte';

// Behind the cloudflared tunnel, HTTPS terminates at Cloudflare and the
// app receives plain http with `X-Forwarded-Proto: https`. Astro only
// trusts forwarded headers for hosts in `security.allowedDomains` — with
// the default empty list it derives an http:// origin, and the built-in
// CSRF check then 403s every browser POST ("Cross-site POST form
// submissions are forbidden", found live on first tunnel deploy). Derive
// the allowed domain from PUBLIC_SITE_URL (a build-time value — see the
// Dockerfile's ARG plumbing) so the repo stays deployment-agnostic; local
// dev keeps the empty list and is unaffected (no proxy, no forwarded
// headers).
const siteUrl = process.env.PUBLIC_SITE_URL;
const allowedDomains = [];
if (siteUrl && !siteUrl.includes('localhost')) {
  try {
    const u = new URL(siteUrl);
    allowedDomains.push({ hostname: u.hostname, protocol: u.protocol.replace(':', '') });
  } catch {
    // Malformed PUBLIC_SITE_URL: leave the list empty rather than failing
    // the build — og:image will be wrong too, which is the visible symptom.
  }
}

// https://astro.build/config
export default defineConfig({
  output: 'server',

  security: {
    allowedDomains,
  },

  adapter: node({
    mode: 'standalone'
  }),

  integrations: [svelte()],

  // AddMemory.svelte lazy-loads `exifr` via a bare dynamic `import('exifr')`
  // (only paid for when someone actually opens the add-memory sheet and
  // picks a photo). Vite's dep optimizer discovers that specifier lazily,
  // on first hit, rather than at the initial crawl that runs for
  // statically-imported deps — under multiple `astro dev` instances
  // sharing one `node_modules/.vite` cache, that lazy discovery can lose a
  // race (a stale/mid-rewrite cache entry) and 504 the request, which
  // AddMemory.svelte's try/catch treats as "no EXIF" and silently skips
  // the taken-on date prefill instead of erroring loudly. Listing it here
  // forces Vite to pre-bundle `exifr` at server start instead of on
  // first-request discovery, so the chunk is already in the cache by the
  // time the dynamic import fires.
  vite: {
    optimizeDeps: {
      include: ['exifr'],
    },
  },

  // R2 credentials, read at RUNTIME (see src/lib/r2.ts's header comment for
  // why this — not `import.meta.env` — is required for secrets: values
  // declared here with access: 'secret' are resolved from `process.env` at
  // call time in the running server process, never inlined as literals
  // into the build output).
  //
  // `optional: true` (Task 19 fix): these were required fields, which
  // means Astro's own env validation throws EnvInvalidVariables — a 500 on
  // EVERY route, not just the ones that touch R2 — the moment any one of
  // them is unset. That breaks the setup wizard's documented dev-resilience
  // path (src/pages/api/setup/avatar.ts: "R2 not configured -> 502
  // storage_unavailable, avatar skippable") before the wizard's own code
  // ever runs, since GET /setup itself 500s first. r2.ts's requireEnv()
  // already does the actual presence check at call time (only when a route
  // actually touches R2), so schema-level `optional: true` here just lets
  // routes that DON'T need R2 (including the wizard's page load) boot
  // without it.
  env: {
    schema: {
      R2_ENDPOINT: envField.string({ context: 'server', access: 'secret', optional: true }),
      R2_BUCKET: envField.string({ context: 'server', access: 'secret', optional: true }),
      R2_ACCESS_KEY_ID: envField.string({ context: 'server', access: 'secret', optional: true }),
      R2_SECRET_ACCESS_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      R2_FORCE_PATH_STYLE: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Public (not secret) but only ever read server-side, to build the
      // absolute og:image URL in Base.astro — link unfurls need an absolute
      // URL, and the real domain is only known at deploy time. `context:
      // 'server'` (rather than 'client') keeps it out of the client bundle
      // since nothing in the browser needs it; the default lets `astro
      // build` succeed with no .env present at all (e.g. CI, a fresh
      // checkout) and is itself a harmless, non-identifying value.
      PUBLIC_SITE_URL: envField.string({
        context: 'server',
        access: 'public',
        optional: true,
        default: 'http://localhost:4321',
      }),
    },
  },
});
