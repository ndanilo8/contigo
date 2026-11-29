# syntax=docker/dockerfile:1
#
# Contigo — multi-stage Docker build for the Portainer/docker-compose
# deploy path. See deploy/README.md's "Docker / Portainer" section for the
# full runbook (network setup, env vars, Cloudflare tunnel hostname, etc).

# ---------------------------------------------------------------------------
# Stage 1: build
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app

# Pin the same pnpm version this repo's lockfile was generated with, so
# `--frozen-lockfile` below never fights a resolver/lockfile-format
# mismatch. Bump this alongside a real `pnpm -v` upgrade on your dev
# machine, not independently.
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate

# Lockfile + manifest first, so `pnpm install` is only re-run (and this
# layer only invalidated) when dependencies actually change.
# pnpm-workspace.yaml travels with them: it carries the `allowBuilds`
# allowlist referenced below, not workspace package globs (this is a
# single-project repo).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# better-sqlite3, argon2, and sharp are native modules, but all three ship
# prebuilt linux-x64 (glibc) binaries that this bookworm-slim base matches
# exactly, so `pnpm install` resolves them without a C++ toolchain —
# verified directly: this repo's node_modules already carries
# linux-x64-glibc .node prebuilds for all three, nothing here needs to
# compile from source. Their install/build scripts get to run at all
# because pnpm-workspace.yaml's `allowBuilds` block (committed to the
# repo, not a local machine setting) allow-lists exactly these packages —
# the same gate a human running `pnpm install` for the first time goes
# through, just satisfied non-interactively here.
#
# In practice (first real container build, 2026-08) better-sqlite3 DID
# fall back to a node-gyp source build inside the container — the local
# node_modules prebuild observation didn't transfer to the image's Node
# ABI — so the C++ toolchain is installed unconditionally. Build-stage
# only; the runtime stage stays slim.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
RUN pnpm install --frozen-lockfile

COPY . .

# PUBLIC_SITE_URL is declared in astro.config.mjs with `access: 'public'`
# (not 'secret'), which Astro's vite-plugin-env statically INLINES at
# build time (Vite replaces `import.meta.env.PUBLIC_SITE_URL`/astro:env's
# public accessor with the literal value read here) — unlike the R2_*
# secrets (`access: 'secret'`), which resolve from `process.env` live in
# the running process and so can be set/changed at container start with
# no rebuild. That means PUBLIC_SITE_URL can NOT be supplied as a plain
# runtime environment variable the way R2_* are: it must be present as a
# build ARG so it's baked into this stage's `pnpm build` output. See
# deploy/docker-compose.yml's `build.args` and deploy/README.md for how
# this gets threaded through from a Portainer stack env var.
ARG PUBLIC_SITE_URL
ENV PUBLIC_SITE_URL=$PUBLIC_SITE_URL
RUN pnpm build

# ---------------------------------------------------------------------------
# Stage 2: runtime
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4321 \
    DATABASE_PATH=/data/contigo.db

EXPOSE 4321

# node_modules is copied WHOLE from the build stage (devDependencies
# included), not prod-pruned. Deliberate: drizzle-kit is a devDependency
# but has to be present at container *start* to run migrations (see
# docker-entrypoint.sh) — producing a prod-only tree here and then
# re-adding just drizzle-kit to it means either a second
# network-dependent `pnpm install` in this stage or manually copying one
# package out of pnpm's content-addressed store (fragile: its own nested
# deps live in .pnpm/, not alongside it). Reusing the exact tree pnpm
# already resolved and verified in stage 1 costs some disk — acceptable
# for a single-instance homelab deploy, not a fleet — but has zero
# re-resolution risk and nothing to keep in sync by hand.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json

# Migration inputs. drizzle-kit's `migrate` command needs all four of
# these at container start — checked by actually running it, not
# assumed: drizzle.config.ts's `schema`/`out` fields are resolved by
# drizzle-kit relative to the process's CWD at call time (NOT relative to
# the config file's own location), so this stage's WORKDIR (/app) has to
# mirror the same relative layout as the repo root for the entrypoint's
# default-config-discovery `drizzle-kit migrate` (no --config override) to
# find the right files. See docker-entrypoint.sh's comment for the
# reasoning trail.
COPY drizzle ./drizzle
COPY drizzle.config.ts ./drizzle.config.ts
COPY src/db/schema.ts ./src/db/schema.ts
COPY src/db/config.ts ./src/db/config.ts

# Forgotten-passphrase recovery, run by hand with `docker exec` — see
# deploy/README.md "Forgot a passphrase".
COPY scripts/reset-passphrase.mjs ./scripts/reset-passphrase.mjs
COPY docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x ./docker-entrypoint.sh \
    && mkdir -p /data \
    && chown -R node:node /app /data

# `node` is the non-root user node:22-bookworm-slim already ships with
# (uid 1000) — no separate useradd needed.
USER node

VOLUME ["/data"]

# No curl/wget installed (keeps the runtime image lean) — Node 22 has a
# native global `fetch`, so a one-liner covers the login page check
# without adding a package. Any status under 500 counts healthy: /login
# is 200 once setup is done, or a 302 to /setup before it — both mean the
# server is actually serving requests, which is what this checks for.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4321)+'/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "./dist/server/entry.mjs"]
