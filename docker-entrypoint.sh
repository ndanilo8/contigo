#!/bin/sh
# Contigo container entrypoint: apply pending drizzle migrations, then exec
# the real server process (replacing this shell, so it becomes PID 1 and
# receives signals directly — `exec`, not a plain call, matters here).
#
# Zero-ops by design: the owner never has to shell into the container or
# run a separate migrate command after a Portainer redeploy — every start
# reconciles the schema first. `drizzle-kit migrate` is itself a no-op
# (fast, safe) when there's nothing pending, so this is cheap on every
# restart, not just the first one.
set -e

DATABASE_PATH="${DATABASE_PATH:-/data/contigo.db}"

# Refuse a RELATIVE DATABASE_PATH outright. A relative path (e.g. the
# bare-metal .env.example's "./data/contigo.db" pasted into a Portainer
# stack) resolves against /app inside the container — the writable layer,
# NOT the /data volume — so the database silently works until the next
# image recreate deletes it. This exact mistake destroyed a production
# database on 2026-08-18; failing loudly at boot is the guard.
case "$DATABASE_PATH" in
  /*) ;;
  *)
    echo "[entrypoint] FATAL: DATABASE_PATH must be an ABSOLUTE path inside the container (got: $DATABASE_PATH)." >&2
    echo "[entrypoint]        In a Portainer/compose deploy either leave DATABASE_PATH unset (defaults to /data/contigo.db," >&2
    echo "[entrypoint]        on the persistent volume) or set it to an absolute path on a mounted volume." >&2
    echo "[entrypoint]        A relative path lives in the container's writable layer and is DESTROYED on every redeploy." >&2
    exit 1
    ;;
esac

DB_DIR=$(dirname "$DATABASE_PATH")
# No `|| true` here on purpose: `set -e` means a failure (e.g. /data
# mounted read-only, or owned by a uid this container doesn't run as)
# stops the script right here with a clear mkdir error, instead of
# surfacing later as a murky drizzle-kit "unable to open database file".
mkdir -p "$DB_DIR"

echo "[entrypoint] applying database migrations (DATABASE_PATH=$DATABASE_PATH)..."

# IMPORTANT: run from /app (this script's WORKDIR, set in the Dockerfile)
# with drizzle-kit's default config discovery (no --config override).
# drizzle.config.ts's `schema`/`out` paths are resolved by drizzle-kit
# relative to the process's CWD at call time, NOT relative to the config
# file's own location — verified by hand: pointing drizzle-kit at this
# same config file from a different CWD silently applies zero migrations
# (it looks for ./drizzle under the wrong directory) instead of erroring.
# Keeping CWD at /app, matching the repo-root-relative layout this image
# copies drizzle.config.ts/drizzle//src/db/{schema,config}.ts into, is
# what makes this reliable.
if [ -f node_modules/drizzle-kit/bin.cjs ]; then
  node node_modules/drizzle-kit/bin.cjs migrate
else
  # Defensive fallback only — the image is built with drizzle-kit already
  # in node_modules (see Dockerfile), so this path shouldn't normally run.
  # Requires the container to have outbound network access.
  echo "[entrypoint] drizzle-kit not found in node_modules, falling back to npx (needs network)..."
  npx --yes drizzle-kit migrate
fi

echo "[entrypoint] migrations applied. starting server..."

exec "$@"
