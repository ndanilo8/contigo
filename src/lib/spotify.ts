// Spotify-only link parsing + oEmbed resolution (README §Interactions
// "Songs" — design table row "Spotify only (no Yandex)"; design #6d "paste
// a link" -> resolved preview). Two independent pieces:
//
//   - parseSpotifyUrl(): pure, offline URL/URI parsing into {type, id} —
//     no network, so it's also what src/pages/api/songs/index.ts uses to
//     re-derive spotifyId/spotifyType at CREATE time, not just at preview
//     time (the resolved oEmbed preview is not trusted as the source of
//     truth for those two columns; the URL is).
//   - resolveOEmbed(): the one network call, via Spotify's public,
//     unauthenticated oEmbed endpoint (https://open.spotify.com/oembed) —
//     no API key/OAuth needed, matching this app's other keyless
//     integrations (src/lib/weather.ts's Open-Meteo call).

export type SpotifyType = 'track' | 'playlist';

export interface ParsedSpotifyUrl {
  type: SpotifyType;
  id: string;
}

// Spotify's base62 ids are always 22 chars in practice, but the exact
// length isn't a documented guarantee — matching on the base62 alphabet
// alone (no fixed {22}) is the more robust bet.
const ID_CHARS = '[A-Za-z0-9]+';

// open.spotify.com/{track|playlist}/{id}, optionally behind an intl-XX
// locale prefix (e.g. /intl-pt/track/..., seen on shared links from
// non-English Spotify clients) and with a trailing slash. Query string
// (?si=..., ?utm_source=..., ...) is handled separately via URL parsing,
// never part of this pattern.
const PATH_PATTERN = new RegExp(`^/(?:intl-[a-z]{2}/)?(track|playlist)/(${ID_CHARS})/?$`);

// spotify:track:{id} / spotify:playlist:{id} URI form (what "share -> copy
// Spotify URI" produces, distinct from the open.spotify.com web link).
const URI_PATTERN = new RegExp(`^spotify:(track|playlist):(${ID_CHARS})$`);

/**
 * Parses a pasted Spotify link or URI into {type, id}, or null if it isn't
 * one — anything that isn't open.spotify.com/{track,playlist}/{id} (with
 * optional intl-prefix and query junk) or a spotify:{track,playlist}:{id}
 * URI is rejected, including other Spotify content types (album, artist,
 * user, show, episode) and any non-Spotify host (e.g. Yandex Music —
 * README: "Spotify only (no Yandex)"). Pure and offline: no network call.
 */
export function parseSpotifyUrl(url: string): ParsedSpotifyUrl | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  const uriMatch = trimmed.match(URI_PATTERN);
  if (uriMatch) {
    return { type: uriMatch[1] as SpotifyType, id: uriMatch[2] };
  }

  // Lenient about a missing scheme (a link pasted without "https://" still
  // parses as a valid Spotify URL) — try as-is first, then retry with an
  // assumed https:// so a bare "not a url at all" still correctly fails
  // both attempts rather than being coerced into something that parses.
  let parsed: URL | null = null;
  for (const candidate of [trimmed, `https://${trimmed}`]) {
    try {
      parsed = new URL(candidate);
      break;
    } catch {
      // try the next candidate
    }
  }
  if (!parsed) return null;

  if (parsed.hostname !== 'open.spotify.com') return null;

  const pathMatch = parsed.pathname.match(PATH_PATTERN);
  if (!pathMatch) return null;

  return { type: pathMatch[1] as SpotifyType, id: pathMatch[2] };
}

export interface SpotifyOEmbedResult {
  title: string;
  thumbnailUrl: string;
}

/** Matches the global `fetch` signature so the real `fetch` is a valid
 *  default and a test's fake needs no adapter beyond matching this shape
 *  (mirrors src/lib/weather.ts's injectable-fetcher pattern, generalized
 *  to raw fetch rather than a domain-shaped wrapper since resolveOEmbed
 *  has exactly one call site's worth of fetch logic to fake). */
export type Fetcher = typeof fetch;

const OEMBED_TIMEOUT_MS = 5000;

/**
 * Resolves a Spotify track/playlist URL's title + thumbnail via Spotify's
 * public oEmbed endpoint (no auth). Returns null on ANY failure — timeout,
 * network error, non-2xx, malformed/incomplete JSON — this is a
 * best-effort lookup, never something that should throw into a route
 * handler. Notably, Spotify's oEmbed response has no artist field (only
 * `title`/`thumbnail_url` among the fields this app cares about), which is
 * why the API/UI layers treat artist as a manually-entered field rather
 * than something resolved automatically.
 */
export async function resolveOEmbed(url: string, fetcher: Fetcher = fetch): Promise<SpotifyOEmbedResult | null> {
  try {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
    const res = await fetcher(oembedUrl, { signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS) });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    const title = (data as { title?: unknown } | null)?.title;
    const thumbnailUrl = (data as { thumbnail_url?: unknown } | null)?.thumbnail_url;
    if (typeof title !== 'string' || typeof thumbnailUrl !== 'string') return null;

    return { title, thumbnailUrl };
  } catch {
    return null;
  }
}

export interface SpotifyEmbedMeta {
  title: string;
  /** Track: artist name(s) joined with ", ". Playlist: owner/creator name
   *  if the embed page exposes one, else "" (e.g. Spotify's own editorial
   *  playlists carry no named author). Never null — an absent artist is a
   *  legitimate empty string, same convention as the `song.artist` column
   *  (`.notNull().default('')`). */
  artist: string;
  thumbnailUrl: string | null;
}

const EMBED_PAGE_TIMEOUT_MS = 5000;

// Spotify's embed page (https://open.spotify.com/embed/{type}/{id}) is a
// Next.js app; the track/playlist name, artist(s), and cover art it
// hydrates with all ship inline as this script tag's JSON rather than via
// a separate fetchable API — parsing it is the only public, keyless way
// this app found to get an artist name at all (resolveOEmbed()'s oEmbed
// endpoint has none, per that function's own doc comment).
const NEXT_DATA_PATTERN = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;

interface RawImage {
  url?: unknown;
  maxWidth?: unknown;
}

interface RawCoverSource {
  url?: unknown;
  width?: unknown;
  height?: unknown;
}

/** Track thumbnails (`entity.visualIdentity.image`): several sizes, pick
 *  the largest by `maxWidth` (observed live: 300/64/640, unsorted). */
function bestImageUrl(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  let best: RawImage | null = null;
  for (const raw of images) {
    if (!raw || typeof raw !== 'object') continue;
    const img = raw as RawImage;
    if (typeof img.url !== 'string') continue;
    const width = typeof img.maxWidth === 'number' ? img.maxWidth : 0;
    const bestWidth = typeof best?.maxWidth === 'number' ? best.maxWidth : -1;
    if (!best || width > bestWidth) best = img;
  }
  return typeof best?.url === 'string' ? best.url : null;
}

/** Playlist cover art (`entity.coverArt.sources`): pick the largest by
 *  width*height (observed live: a single source with null width/height —
 *  the area-based comparison degrades to "first one with a url" there,
 *  which is exactly the fallback wanted). */
function bestCoverArtUrl(sources: unknown): string | null {
  if (!Array.isArray(sources)) return null;
  let best: RawCoverSource | null = null;
  let bestArea = -1;
  for (const raw of sources) {
    if (!raw || typeof raw !== 'object') continue;
    const src = raw as RawCoverSource;
    if (typeof src.url !== 'string') continue;
    const area = (typeof src.width === 'number' ? src.width : 0) * (typeof src.height === 'number' ? src.height : 0);
    if (!best || area > bestArea) {
      best = src;
      bestArea = area;
    }
  }
  return typeof best?.url === 'string' ? best.url : null;
}

/** `[{name: string}, ...]` (track artists / playlist authors) -> names
 *  joined with ", ", skipping any malformed entries. Also tolerates a bare
 *  string array, since the exact shape of a populated `entity.authors` was
 *  never observed live (Spotify's own editorial playlists carry `null`
 *  there) — this degrades gracefully either way instead of assuming one
 *  specific shape. */
function namesFrom(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return value
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
        return (item as { name: string }).name;
      }
      return null;
    })
    .filter((name): name is string => !!name && name.trim().length > 0)
    .join(', ');
}

/**
 * Resolves title + artist(s) + thumbnail by fetching Spotify's embed page
 * and parsing its `__NEXT_DATA__` hydration payload. This scrapes an
 * implementation detail of Spotify's embed frontend, not a documented API
 * — it fails closed (null) on ANY shape mismatch (missing script tag,
 * malformed JSON, missing entity/title) rather than throwing, so a
 * Spotify frontend redeploy that changes this shape just degrades the app
 * back to oEmbed-only (title + thumbnail, no artist) — see
 * src/pages/api/songs/index.ts's resolve handler, which already falls
 * back to resolveOEmbed() when this returns null.
 */
export async function resolveEmbedMeta(
  type: SpotifyType,
  id: string,
  fetcher: Fetcher = fetch,
): Promise<SpotifyEmbedMeta | null> {
  try {
    const res = await fetcher(`https://open.spotify.com/embed/${type}/${id}`, {
      signal: AbortSignal.timeout(EMBED_PAGE_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const html = await res.text();
    const match = html.match(NEXT_DATA_PATTERN);
    if (!match) return null;

    let payload: unknown;
    try {
      payload = JSON.parse(match[1]);
    } catch {
      return null;
    }

    const entity = (
      payload as { props?: { pageProps?: { state?: { data?: { entity?: unknown } } } } }
    )?.props?.pageProps?.state?.data?.entity;
    if (!entity || typeof entity !== 'object') return null;
    const e = entity as Record<string, unknown>;

    const title = typeof e.name === 'string' ? e.name : typeof e.title === 'string' ? e.title : null;
    if (!title) return null;

    if (type === 'track') {
      const artist = namesFrom(e.artists);
      const visualIdentity = e.visualIdentity as { image?: unknown } | undefined;
      return { title, artist, thumbnailUrl: bestImageUrl(visualIdentity?.image) };
    }

    // Playlist: prefer named authors when the embed page exposes any; else
    // fall back to `subtitle`, the credit line the embed's own header
    // shows (e.g. "Spotify" for its editorial playlists).
    const authorNames = namesFrom(e.authors);
    const artist = authorNames || (typeof e.subtitle === 'string' ? e.subtitle : '');
    const coverArt = e.coverArt as { sources?: unknown } | undefined;
    return { title, artist, thumbnailUrl: bestCoverArtUrl(coverArt?.sources) };
  } catch {
    return null;
  }
}
