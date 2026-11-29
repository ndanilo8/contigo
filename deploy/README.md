# Deploying Contigo to your home server

Two ways to run this in production. **Docker / Portainer is the primary,
recommended path** — it's the lower-maintenance option day to day (native
module builds happen once, in the image, not on every server; updates and
migrations are a Portainer redeploy, not a manual SSH session). Bare-metal
systemd is kept below as an alternative for anyone who'd rather not run
Docker on their home server.

Pick one section and follow it in order.

---

## Docker / Portainer (recommended)

Assumes: Portainer already running somewhere on your home network (any
host — a NAS, a mini PC, a VM), and a cloudflared tunnel already running
*separately* from this stack (its own container, or a host process, or
another Portainer stack) — this stack's job is only to put the Contigo
container on a Docker network that tunnel can reach, not to run the tunnel
itself. If you don't have cloudflared set up yet, see step 5 below and
"Alternative: bare-metal systemd" step 5 for how to create one (the tunnel
creation/auth steps are the same regardless of how the app itself is
deployed).

### 1. Create the shared network

cloudflared and the Contigo container need to share a Docker network so
the tunnel can reach the app by container/service name. If your existing
cloudflared setup doesn't already define one, create it:

```sh
docker network create cloudflare_tunnel
```

If cloudflared is *already* running (its own stack/container), it likely
already has a network you should reuse instead of creating a second one —
find its name with:

```sh
docker network ls
```

Whatever name you use, it must match the `cloudflared` network name in
`deploy/docker-compose.yml` (default: literally `cloudflared`) — either
rename your existing network to match, or override it at deploy time via
the `CLOUDFLARED_NETWORK` stack env var (step 3 below).

### 2. Portainer → Stacks → Add stack

In Portainer: **Stacks → Add stack**, then either:

- **Repository** (recommended — lets a redeploy pull the latest commit):
  set the repository URL to this repo, the **"Repository reference"**
  field (that's Portainer's exact label for the git ref — not just
  "branch") to `refs/heads/contigo-build`, and "Compose path" to
  `deploy/docker-compose.yml`. If this repo is private, Portainer also
  needs credentials for it — set those under the same "Repository"
  section (a PAT/deploy key) or the pull will fail with an auth error
  before it ever gets to building anything.
- **Web editor**: paste the contents of `deploy/docker-compose.yml`
  directly if you'd rather not connect a repository. (This mode can't
  pull updates on redeploy — see step 8.)

Don't deploy yet — set the environment variables first (next step).

### 3. Set environment variables

In the stack's **Environment variables** section (Portainer's UI, not a
file — never commit real credentials to the repo), set:

- `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` —
  your Cloudflare R2 credentials. The app boots fine without them; photo/
  avatar upload just 502s (`storage_unavailable`) until they're set (see
  `src/lib/r2.ts`), so it's safe to deploy first and add these once R2 is
  ready.
- `PUBLIC_SITE_URL` — `https://contigo.<your-domain>`, no trailing slash.
  Used only to build the absolute `og:image` URL for link previews.
  **Set this before your first deploy, not after**: unlike the R2_* vars
  above, this one is baked into the build (`deploy/docker-compose.yml`
  passes it as a Docker build arg, not a runtime env var — see that
  file's comment), so a plain container restart won't pick up a later
  change. If you do need to change it, edit the stack's env var and use
  Portainer's **Pull and redeploy** (step 8) — that rebuilds the image,
  which is exactly what picks up the new value.
- `DATABASE_PATH` — **leave this UNSET in Portainer.** It defaults to
  `/data/contigo.db`, which lives on the stack's persistent
  `contigo-data` volume. In particular do NOT paste the bare-metal
  `.env.example` value (`./data/contigo.db`) here: a relative path
  resolves against `/app` inside the container — the writable layer, not
  the volume — so the database silently works until the next redeploy
  recreates the container and **deletes it** (this happened; the
  entrypoint now refuses to start on a relative path). If you must move
  it, use an absolute path on a mounted volume and update the volume
  mount to match.
- `CLOUDFLARED_NETWORK` — optional; only needed if your existing
  cloudflared network isn't literally named `cloudflared` (step 1).

### 4. Deploy

Click **Deploy the stack**. Portainer builds the image from this repo's
`Dockerfile` (multi-stage: installs deps, runs `astro build`, produces a
slim runtime image) and starts the `contigo` container.

Migrations run automatically on every container start — there's no
separate migrate command to remember. Check the container's logs for:

```
[entrypoint] applying database migrations (DATABASE_PATH=/data/contigo.db)...
[entrypoint] migrations applied. starting server...
```

The first deploy creates the sqlite file inside the `contigo-data` volume
from scratch (empty, unseeded) and applies every migration to it. It does
**not** seed any data — real data (both partners' names, passphrases, the
anchor date, etc.) is entered once, live, through the setup wizard on
first visit (step 6).

### 5. Cloudflare Zero Trust: public hostname

**You (the owner) do this part** — it's the Zero Trust dashboard, not
anything in this repo:

Zero Trust dashboard → **Networks → Tunnels** → your tunnel → **Public
Hostname** → Add a public hostname:

- Subdomain/domain: `contigo.<your-domain>` (must match `PUBLIC_SITE_URL`
  from step 3)
- Service: `http://contigo:4321`

("contigo" here is the compose service name from `deploy/docker-compose.yml`,
resolved over the shared `cloudflared` network from step 1 by Docker's
embedded DNS — no published port on the container is needed for this to
work.)

If you'd rather run cloudflared *inside* this stack instead of separately,
`deploy/docker-compose.yml` has a commented-out `cloudflared` service
(needs a `TUNNEL_TOKEN` env var from the Zero Trust dashboard) — only use
one or the other, not both, for the same hostname.

### 6. First run

Visit `https://contigo.<your-domain>`. The partner table is empty, so the
setup wizard appears automatically (middleware redirects `/` → `/setup`
while unset). Fill in both partners' names, passphrases, avatars, and the
together-since date. Submitting it redirects you into the app.

Log in with the passphrase you just set, and compose + seal your first
letter to make sure the full write path (DB + R2 if you attach a photo)
works end to end in production, not just in this deploy's local checks.

### 7. Smoke checklist

- [ ] Login from your phone over the tunnel (not local wifi)
- [ ] Dashboard loads: globe renders, weather chips show real data for
      both partners' cities
- [ ] Photo upload works — via a letter compose attachment (there's no
      standalone "memories" upload yet; attaching a photo to a letter is
      the current path that exercises `/api/upload`)
- [ ] Compose and seal a letter
- [ ] Log in as the other partner on a second device (different
      passphrase, same domain) and confirm they see their own view
- [ ] Portainer shows the container's healthcheck as healthy (Containers →
      contigo → Health)

### 8. Ops

**Update:** in Portainer, **Stacks → contigo → Pull and redeploy** (if
deployed from a repository) — this pulls the latest commit, rebuilds the
image, and restarts the container. Migrations run automatically on the
new container's start (step 4), so there's no separate migrate step to
remember, unlike the systemd path.

**Logs:** Portainer → **Containers → contigo → Logs**, or from a shell
with access to the Docker host:

```sh
docker logs -f contigo
```

**Backups:** the sqlite file (inside the `contigo-data` volume) and
whatever's in the R2 bucket are the entire dataset. Use sqlite's online
backup API against the live file (safe with WAL mode, unlike copying the
raw file) via a throwaway container that mounts the same volume:

```sh
docker run --rm \
  -v contigo-data:/data \
  -v "$(pwd)/backups:/backups" \
  keinos/sqlite3 \
  sqlite3 /data/contigo.db ".backup /backups/contigo-$(date +%Y%m%d).db"
```

(Any image with the `sqlite3` CLI works — `keinos/sqlite3` above is just a
small, maintained one; swap for whatever you already trust.) Schedule this
with cron on the Docker host, same idea as the systemd path's nightly job.
R2 itself is already durable/replicated on Cloudflare's side; this backup
is about protecting against local mistakes (bad migration, accidental
delete), not R2 durability.

**Forgot a passphrase:** the app can only *change* a passphrase (Profile →
your phrase), and that asks for the current one. There is no "forgot?"
link on purpose: a login is nothing but the phrase, so any reset reachable
from the web would be a way around it. Recovery is done on the server
instead, by whoever can run a command in the container:

```sh
docker exec -it contigo node scripts/reset-passphrase.mjs
```

(or Portainer → **Containers → contigo → Console**, connect with `/bin/sh`,
and run `node scripts/reset-passphrase.mjs` there). It lists both partners,
asks whose passphrase to reset and for the new one twice (what you type is
not shown), and replaces that partner's stored hash. Nothing else changes:
devices that are already logged in stay logged in, and the other partner's
passphrase is untouched. It also clears the login lockout, since a
forgotten phrase usually means the attempts were just used up. The new
passphrase needs at least 4 characters and can't be the same as the other
partner's.

---

## Alternative: bare-metal systemd

A runbook for doing this once, tonight, without Docker. Follow the steps
in order.

Assumes: a Linux box on your home network running systemd (Fedora/dnf
commands are given where relevant — swap for your distro's if different),
zsh as your shell, and `fnm` (or `nvm`) managing your Node install, same as
your dev machine.

---

### 1. Server prereqs

On the server:

```sh
node -v      # must be >= 22.12.0 (package.json "engines")
pnpm -v      # install via corepack if missing: corepack enable
git --version
```

Get the code onto the server and build it **on the server**, not locally +
rsync. This matters: `sharp`, `better-sqlite3`, and `argon2` are native
modules with platform-specific binaries — a `node_modules` built on your
laptop will not reliably run on the server (different OS/arch/libc), even
if both are Linux x86_64.

`/opt` is root-owned on a stock Fedora install, so `git clone` into it will
fail with a permission error unless you claim the directory first:

```sh
sudo mkdir -p /opt/contigo
sudo chown "$USER" /opt/contigo

git clone <your-repo-url> /opt/contigo   # or your preferred path
cd /opt/contigo
pnpm install --prod=false   # devDependencies are needed too: the build step
                             # itself (astro build) is a devDependency
pnpm build
```

Confirm it worked:

```sh
test -f dist/server/entry.mjs && echo OK
```

### 2. `.env` on the server

```sh
cp .env.example .env
```

Edit `.env` and set:

- `DATABASE_PATH` — **use an absolute path**, e.g.
  `/opt/contigo/data/contigo.db`. Don't leave this relative. `resolveDbPath()`
  (`src/db/config.ts`) resolves a relative `DATABASE_PATH` against the
  process's current working directory, which for the systemd service means
  whatever `WorkingDirectory=` is set to in `deploy/contigo.service` — if
  that ever drifts (a future edit, a different invocation, `drizzle-kit`
  run from a different directory) a relative path silently resolves
  somewhere else. An absolute path has no such failure mode; it's not
  strictly required (WorkingDirectory being correct is enough) but it's a
  five-second edit that removes a whole class of "why is my data
  somewhere else" bugs. **Recommended.**
- `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` —
  your Cloudflare R2 credentials. These are read at request time via
  `astro:env`'s `getSecret()` (see `src/lib/r2.ts`'s header comment), so
  they take effect on process start with no rebuild needed if you rotate
  them later.
- `PUBLIC_SITE_URL` — `https://<your-domain>`, no trailing slash. Used only
  to build the absolute `og:image` URL for link previews when you share a
  link; the app works without it but previews will show `localhost`.

**Never commit `.env`.** It's already gitignored.

### 3. Create the database

`data/` is gitignored, so it doesn't exist yet on a fresh clone, and
`drizzle-kit migrate` does not create it for you — create it first or the
migrate command fails outright:

```sh
mkdir -p /opt/contigo/data   # match DATABASE_PATH's directory from step 2
pnpm drizzle-kit migrate
```

This creates the sqlite file at `DATABASE_PATH` and applies all migrations.
It does **not** seed any data — `seed:dev` is a dev-only script and must
NOT be run in production. Real data (both partners' names, passphrases,
the anchor date, etc.) is entered once, live, through the setup wizard on
first visit (step 6).

### 4. systemd service

```sh
sudo cp deploy/contigo.service /etc/systemd/system/contigo.service
sudo $EDITOR /etc/systemd/system/contigo.service   # edit the copied file directly
```

(Don't use `systemctl edit` here — a drop-in override for `ExecStart=`
needs the empty-reset idiom (`ExecStart=` on its own line before the real
one) to work, which is an extra footgun for no benefit when you can just
edit the unit file directly.)

Edit the four placeholder lines at the top of the `[Service]` block:

- `User=` — the Linux user that owns `/opt/contigo` and should run the
  process. Don't run this as root. If you don't already have a dedicated
  user, `sudo useradd -r -m -d /opt/contigo contigo` works, then
  `chown -R contigo:contigo /opt/contigo`.
- `WorkingDirectory=` — the repo root on the server (`/opt/contigo` if you
  followed step 1 as written).
- `ExecStart=` — needs node's **real, absolute** path, not a shell shim.
  If you're using fnm, `which node` inside your interactive shell prints a
  path under `~/.local/share/fnm/fnm_multishells/<pid>/bin/node` —
  that's a per-shell-session symlink target that won't exist for systemd.
  Resolve the real path instead:

  ```sh
  readlink -f "$(which node)"
  # or, more durably (survives node version upgrades since fnm keeps this
  # symlink updated to whatever `fnm default` points at):
  echo "$FNM_DIR/aliases/default/bin/node"
  ```

  Use whichever path that prints in `ExecStart=`, e.g.
  `ExecStart=/home/contigo/.local/share/fnm/aliases/default/bin/node --env-file=.env ./dist/server/entry.mjs`.
  (If you're not using fnm/nvm and node was installed system-wide via dnf,
  `/usr/bin/node` — the file's current placeholder — is probably already
  correct; check with `which node` as root/the service user.)
- `Environment=` — `PORT=4321` is this repo's convention; change it if
  something else on the box already uses that port. `HOST=127.0.0.1` is
  intentional — cloudflared (step 5) is the only thing that should reach
  this process, so it must not listen on a public interface.

The unit also sets `ReadWritePaths=/opt/contigo/data` under the hardening
section — update this if your `WorkingDirectory` or data directory differs
from the default.

Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now contigo.service
sudo systemctl status contigo.service      # should say "active (running)"
journalctl -u contigo.service -f           # tail logs; Ctrl-C to stop
```

If systemd refuses to start the unit with a permission error and everything
above looks right, SELinux may be the cause (Fedora ships it enforcing by
default). Check with:

```sh
sudo ausearch -m avc -ts recent
```

Sanity check locally on the server (before touching cloudflared):

```sh
curl -o /dev/null -s -w "%{http_code}\n" http://127.0.0.1:4321/login   # expect 200
```

If you haven't run through the setup wizard yet (step 6), you'll actually
get a `302` here instead — with an empty partner table, middleware
redirects everything, `/login` included, to `/setup`. That's correct at
this stage; you can check `/setup` itself for the real `200`:

```sh
curl -o /dev/null -s -w "%{http_code}\n" http://127.0.0.1:4321/setup    # expect 200 pre-wizard
```

`/login` will start returning its own `200` once the wizard has been
completed and at least one partner row exists.

### 5. cloudflared tunnel

Install (Fedora): `cloudflared` is not in Fedora's stock repos, so a plain
`dnf install cloudflared` fails. Install the rpm directly from Cloudflare's
GitHub releases instead:

```sh
sudo dnf install -y https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-x86_64.rpm
```

(Alternative, if you'd rather track updates via `dnf upgrade`: add
Cloudflare's package repo — see
https://pkg.cloudflare.com/index.html — then `sudo dnf install -y
cloudflared`.)

**You (the owner) do the next parts — they're interactive (browser
auth):**

```sh
cloudflared tunnel login
# opens a browser, authenticate with your Cloudflare account, pick the
# domain (zone) you'll use for Contigo.

cloudflared tunnel create contigo
# prints a tunnel UUID and writes ~/.cloudflared/<uuid>.json — note the UUID.
```

Config file:

```sh
cp deploy/cloudflared-config.example.yml ~/.cloudflared/config.yml
```

Edit `~/.cloudflared/config.yml`: replace `<TUNNEL_UUID>` (both places) and
`contigo.example.com` with your real subdomain — it must match the host
part of `PUBLIC_SITE_URL` from step 2.

```sh
cloudflared tunnel route dns contigo <your-subdomain>
# e.g. cloudflared tunnel route dns contigo contigo.yourdomain.com

sudo cloudflared --config /home/<you>/.cloudflared/config.yml service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared
```

(`sudo cloudflared service install` with no `--config` looks for the
config under **root's** home, not yours — `sudo` resets `$HOME` on
Fedora, so it won't find `~/.cloudflared/config.yml` where you actually
put it. Pass the full path explicitly, with your real username in place
of `<you>`.)

Verify from your phone (on cellular, not home wifi, to make sure it's
actually going over the tunnel and not just resolving locally): open
`https://<your-domain>` — you should see the Contigo login/setup page.

### 6. First run

Visit `https://<your-domain>`. The partner table is empty, so the setup
wizard appears automatically (middleware redirects `/` → `/setup` while
unset). Fill in both partners' names, passphrases, avatars, and the
together-since date. Submitting it redirects you into the app.

Log in with the passphrase you just set, and compose + seal your first
letter to make sure the full write path (DB + R2 if you attach a photo)
works end to end in production, not just in this deploy's local checks.

### 7. Smoke checklist

- [ ] Login from your phone over the tunnel (not local wifi)
- [ ] Dashboard loads: globe renders, weather chips show real data for
      both partners' cities
- [ ] Photo upload works — via a letter compose attachment (there's no
      standalone "memories" upload yet; attaching a photo to a letter is
      the current path that exercises `/api/upload`)
- [ ] Compose and seal a letter
- [ ] Log in as the other partner on a second device (different
      passphrase, same domain) and confirm they see their own view

### 8. Ops appendix

**Logs:**

```sh
journalctl -u contigo.service -f
journalctl -u cloudflared -f
```

**Restart:**

```sh
sudo systemctl restart contigo.service
```

**Update:**

```sh
cd /opt/contigo
git pull
pnpm install --prod=false
pnpm build
pnpm drizzle-kit migrate
sudo systemctl restart contigo.service
```

Don't skip the migrate step: migrations are applied out-of-band by design
(`src/db/index.ts` never runs them at request time), so a future pull that
adds a schema change would otherwise boot the new code against the old,
unmigrated database.

**Forgot a passphrase:** same tool as the Docker path (see "Forgot a
passphrase" in its Ops section for what it does), run from the app
directory as the user that owns the database file:

```sh
cd /opt/contigo
node scripts/reset-passphrase.mjs
```

It reads `DATABASE_PATH` from the environment and otherwise uses
`./data/contigo.db`, the same default as the app — so if your `.env` sets
a different path, pass it along: `DATABASE_PATH=/path/to/contigo.db node
scripts/reset-passphrase.mjs`.

**Backups** (optional, worth setting up after the reveal, not urgent
tonight): the sqlite file and whatever's in the R2 bucket are the entire
dataset. A nightly cron using sqlite's online backup API (safe to run
against a live WAL-mode db, unlike just `cp`).

The `sqlite3` CLI isn't installed by default on Fedora — install it, and
create the backups directory, before wiring up the cron:

```sh
sudo dnf install -y sqlite
mkdir -p /opt/contigo/backups
```

```sh
# crontab -e (as the contigo user), e.g. daily at 3am:
0 3 * * * sqlite3 /opt/contigo/data/contigo.db ".backup /opt/contigo/backups/contigo-$(date +\%Y\%m\%d).db"
```

R2 itself is already durable/replicated on Cloudflare's side; the backup
above is about protecting against local mistakes (bad migration, accidental
delete), not R2 durability.
