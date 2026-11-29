<p align="center"><img src=".github/readme/hero.png" alt="Contigo on mobile and desktop" width="100%"></p>

<h1 align="center">Contigo</h1>

<p align="center">
  <strong>con·ti·go</strong> &nbsp;<code>/konˈtiɡo/</code>&nbsp; <em>kon-TEE-go</em> &nbsp;·&nbsp; pronoun, Spanish and Portuguese<br>
  <strong>1.</strong> with you. &nbsp;<em>«Quiero estar contigo.»</em> I want to be with you.<br>
  <sub>From Latin <em>cum</em> + <em>tēcum</em>: “with” said twice, as if once were not enough.</sub>
</p>

<p align="center"><em>A private, self-hosted dashboard for two — the time you've shared, the distance between you, and the letters waiting to be opened.</em></p>

<p align="center">
  <img alt="Astro 7" src="https://img.shields.io/badge/Astro-7-BC52EE?logo=astro&logoColor=white">
  <img alt="Svelte 5" src="https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-WAL-003B57?logo=sqlite&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white">
  <img alt="PolyForm Noncommercial license" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-green">
</p>

Contigo is built for couples who live in different cities. It counts the time since you got together, draws the distance between you on a map, and keeps the things you make for each other: sealed letters, photo memories, a bucket list, and your songs. There is one shared space and two passphrases, one per partner. Everything runs on your own server, and photos never leave it without a valid session.

## Features

### Home dashboard

The counter since your first day, both cities on a map with the distance between them, local time and weather on each side, the next reunion, and the next anniversary.

<table>
  <tr>
    <td width="390"><img src=".github/readme/home-mobile.png" alt="Home on mobile: map, counter, reunion and anniversary cards, milestones" width="390"></td>
    <td valign="top"><img src=".github/readme/home-desktop.png" alt="Home on desktop: counter, milestones and weather in both cities, the map, and a memory showcase" width="100%"></td>
  </tr>
</table>

### Celebration modes

On a birthday or an anniversary the home screen changes for the day: a banner, confetti, and the number that matters, then back to normal tomorrow.

<table>
  <tr>
    <td width="390"><img src=".github/readme/birthday.png" alt="Birthday mode: it's Sofia's day, 30 today" width="390"></td>
    <td width="390"><img src=".github/readme/anniversary.png" alt="Anniversary mode: 4 years today" width="390"></td>
  </tr>
</table>

### Time-capsule letters

Write a letter, attach a photo if you like, choose the day it unlocks, and seal it. The body never leaves the server before then, not even for the person who wrote it.

<table>
  <tr>
    <td width="390"><img src=".github/readme/letters.png" alt="Letters list with sealed letters counting down and one opened letter" width="390"></td>
    <td width="390"><img src=".github/readme/letter-compose.png" alt="New letter form with title, body, photo, and unlock date presets" width="390"></td>
  </tr>
</table>

### Memories

Upload photos from your time together. The date comes from EXIF, the grid groups by month, and a "one day like today" card brings back what happened on this date in an earlier year.

<table>
  <tr>
    <td width="390"><img src=".github/readme/memories.png" alt="Memories grid grouped by month with a 'one day like today' flashback card" width="390"></td>
    <td width="390"><img src=".github/readme/memory-detail.png" alt="Memory detail with date, caption, place, and who added it" width="390"></td>
  </tr>
</table>

### Bucket list

Keep a list of things to do together, sorted by the next reunion or "someday". Checking one off asks for the date, the place, and a photo of the moment, and that photo becomes a memory.

<table>
  <tr>
    <td width="390"><img src=".github/readme/bucket.png" alt="Bucket list with next-reunion, someday, and done-together sections" width="390"></td>
    <td width="390"><img src=".github/readme/bucket-checkoff.png" alt="Check-off sheet asking for a photo, date, and place" width="390"></td>
  </tr>
</table>

### Songs

Paste a Spotify link, add a note about why it matters, and pin one as "our song".

<table>
  <tr>
    <td width="390"><img src=".github/readme/songs.png" alt="Songs list with a pinned 'our song' and notes on each track" width="390"></td>
  </tr>
</table>

### Profile & languages

Each partner sets their birthday, current city, pronouns, passphrase, and language (English, Spanish, or Portuguese); the shared anchor date, next reunion, and timezone live here too.

<table>
  <tr>
    <td width="390"><img src=".github/readme/profile.png" alt="Profile page with personal details, language picker, and shared dates" width="390"></td>
  </tr>
</table>

### First run: setup wizard

On the first visit a three-step wizard asks when it began, where, and who you both are; after that, each partner logs in with their own phrase and nothing else.

<table>
  <tr>
    <td width="390"><img src=".github/readme/setup.png" alt="Setup wizard step 1: together since, where, next reunion" width="390"></td>
    <td width="390"><img src=".github/readme/login.png" alt="Login screen with a single passphrase field" width="390"></td>
  </tr>
</table>

<sub>The people, places, dates, and photos in these screenshots are demo data (Alex in Madrid, Sofia in Rome). Nothing here is real.</sub>

## A quick tour

<p align="center"><img src=".github/readme/demo.gif" alt="Short walkthrough of Contigo on mobile" width="390"></p>

## Run your own

The supported setup is Docker behind a Cloudflare tunnel on a home server. No ports are opened.

1. Create the Docker network your cloudflared container already uses, or make one: `docker network create cloudflare_tunnel` (override the name with the `CLOUDFLARED_NETWORK` stack variable).
2. In Portainer, add a stack from this repository with compose path `deploy/docker-compose.yml`. Without Portainer: `docker compose -f deploy/docker-compose.yml up -d`.
3. Set the environment variables below in the stack settings (not in a committed file).
4. Point the tunnel at the `contigo` service, open your URL, and walk through the setup wizard.

| Variable | Required | What |
| --- | --- | --- |
| `DATABASE_PATH` | Bare-metal only | Path to the SQLite file. Leave unset in Docker; the container uses `/data/contigo.db` on the persistent volume, and the entrypoint refuses relative paths. |
| `R2_ENDPOINT` | For photos | S3 endpoint of your Cloudflare R2 account. |
| `R2_BUCKET` | For photos | Bucket name (default `contigo`). |
| `R2_ACCESS_KEY_ID` | For photos | R2 access key. |
| `R2_SECRET_ACCESS_KEY` | For photos | R2 secret key. |
| `R2_FORCE_PATH_STYLE` | No | Bare-metal / `pnpm screenshots` only: `1` makes the S3 client use path-style URLs for a local store such as RustFS. Not forwarded by the compose file; leave unset for real R2. |
| `PUBLIC_SITE_URL` | Yes | The origin you deploy at, no trailing slash. Used only to build the absolute `og:image` URL for link previews. Set it before the first build. |

The app starts without R2 credentials; photo upload is simply unavailable until they are set.

**Privacy.** Everything is on your server: the database is one SQLite file, photos sit in your own R2 bucket, and the browser never sees a bucket URL. Every image is served through `/api/img`, which checks the session first. Letters are sealed server-side; the text is not sent to the client until the unlock date. There is no analytics, no third-party auth, and no account anywhere but yours.

The full guide, including the tunnel setup, updates, backups, and a bare-metal systemd alternative, is in [`deploy/README.md`](deploy/README.md).

## How it's built

Stack:

- Astro 7 in SSR mode with the Node adapter; pages and JSON endpoints under `src/pages/api/*`.
- Svelte 5 islands for the interactive parts.
- Drizzle ORM on better-sqlite3; a single SQLite file in WAL mode.
- Cloudflare R2 through the S3 API for originals and thumbnails; `sharp` makes a 640px WebP thumbnail at upload.
- Manrope via Fontsource; no third-party scripts on the page. The only external embed is Spotify's player iframe, loaded when you tap a song.

Architecture:

- One shared "us" space with exactly two partners. Login is a passphrase per partner (argon2id), with 180-day sessions stored hashed.
- Images are private: `GET /api/img/{key}` checks the session, streams from R2, and sets a long immutable cache header. Keys are random UUIDs and never reused.
- Letters store `opens_at`; the API strips the body until that moment.
- Memory dates come from EXIF (`exifr`) with a manual fallback. The "one day like today" card matches month and day across years.
- The map is a `d3-geo` projection of `world-atlas` TopoJSON, rendered as SVG.
- Weather comes from Open-Meteo; song metadata from Spotify's oEmbed endpoint. Neither needs an API key.
- i18n in EN, ES, and PT, including gender agreement in ES and PT.

Local development:

```sh
pnpm install
mkdir -p data && pnpm drizzle-kit migrate && pnpm seed:dev   # placeholder partners in ./data/contigo.db
pnpm dev          # http://localhost:4321
pnpm test         # vitest
pnpm screenshots  # regenerates .github/readme/* (needs Docker, ffmpeg, and Playwright Chromium)
```

## Roadmap

- Monthly "X months together" celebration mode.

## Why I built this

<!-- owner: edit me -->
We are in a long-distance relationship, and the tools we had for staying close were a chat app and a shared calendar. I wanted something warmer: a place that counts the time since we started, knows where each of us is today, and holds the things we make for each other. I built it as a surprise gift and self-host it so the photos and letters stay with us. The source is public in case it is useful to another couple in the same situation.

## License & credits

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, change and share Contigo for any noncommercial purpose, such as running it for yourselves, as long as the copyright notice travels with it. Commercial use is not permitted.

Third-party pieces keep their own licenses and terms:

- [Meteocons](https://github.com/basmilius/weather-icons) weather icons (MIT)
- [world-atlas](https://github.com/topojson/world-atlas) TopoJSON map data
- [Open-Meteo](https://open-meteo.com/) weather API
- [Photon](https://photon.komoot.io/) and [Nominatim](https://nominatim.org/) place lookups, built on data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- [Spotify oEmbed](https://developer.spotify.com/documentation/embeds/reference/oembed) for song metadata
- [Manrope](https://github.com/sharanda/manrope) typeface (OFL)
