// Reverse geocoding for EXIF GPS -> a human place string ("City, Country"),
// via Nominatim (OpenStreetMap's free, keyless geocoder). Mirrors
// src/lib/weather.ts's shape: a real fetch function, an injectable fetcher
// for tests, and a module-level in-memory cache — but this cache never
// stores a *failure* (network error, timeout, non-200), only a *definitive*
// answer (including a legitimate "no address data here", e.g. mid-ocean
// coordinates) — see fetchPlace()'s doc comment for why that distinction
// matters here in a way weather.ts's simpler always-numeric result doesn't.
//
// Server-side only: reverseGeocode() sets a custom User-Agent header per
// Nominatim's usage policy (https://operations.osmfoundation.org/policies/nominatim/
// — "provide a valid HTTP Referer or User-Agent identifying the
// application"), which browsers refuse to let client-side fetch() set at
// all. src/pages/api/geocode.ts is the only caller in this app; the client
// (AddMemory.svelte, CheckOff.svelte) always goes through that endpoint,
// never calls Nominatim directly.
const USER_AGENT = 'contigo-app/1.0 (private couple app)';
const FETCH_TIMEOUT_MS = 5000;

interface NominatimAddress {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  country?: string;
}

interface NominatimReverseResponse {
  address?: NominatimAddress;
  // Present (with no `address`) for coordinates Nominatim can't resolve at
  // all, e.g. open ocean — still a 200, not an HTTP error.
  error?: string;
}

export type GeoFetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** `{city}, {country}` — city only if country is missing, country only if
 *  city is missing, `null` if both are missing. `city` here is the first
 *  of city/town/village/municipality Nominatim's address block provides,
 *  matching how OSM tags settlements of different sizes under different
 *  keys (a big city gets `city`, a small settlement often only `town` or
 *  `village`, an unincorporated area sometimes only `municipality`). */
function formatPlace(address: NominatimAddress | undefined): string | null {
  const city = address?.city || address?.town || address?.village || address?.municipality;
  const country = address?.country;
  if (city && country) return `${city}, ${country}`;
  if (city) return city;
  if (country) return country;
  return null;
}

/**
 * Single Nominatim reverse-geocode call. Returns:
 * - a `string` or `null`: a definitive result (a resolved place, or a
 *   confirmed "nothing here") — safe to cache indefinitely.
 * - `undefined`: the call itself failed (network error, timeout, non-200,
 *   unparseable body) — NOT safe to cache, since the underlying place
 *   obviously still exists and a retry later should get a real answer
 *   (mirrors weather.ts's getOrFetchWeather never caching a fetch failure).
 */
async function fetchPlace(lat: number, lng: number, lang: string, fetcher: GeoFetcher): Promise<string | null | undefined> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=${encodeURIComponent(lang)}`;

  try {
    const res = await fetcher(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return undefined;

    const data = (await res.json()) as NominatimReverseResponse;
    return formatPlace(data.address);
  } catch {
    return undefined;
  }
}

// Module-level, in-memory, process-lifetime cache — same rationale as
// weather.ts's cache (this app has exactly two users, so no eviction/size
// policy is worth building). Rounded to 3 decimal places (~110m) so a GPS
// tag's float noise, or two photos taken meters apart at the same spot,
// share one cache entry instead of each missing independently.
const cache = new Map<string, string | null>();

function cacheKey(lat: number, lng: number, lang: string): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)},${lang}`;
}

/**
 * Reverse-geocodes one coordinate to `"City, Country"` (or just one of the
 * two, or `null` — see formatPlace()). `fetcher` defaults to the global
 * `fetch`; tests inject a fake one so no real network call is made and the
 * cache/failure paths are deterministic.
 */
export async function reverseGeocode(lat: number, lng: number, lang: string, fetcher: GeoFetcher = fetch): Promise<string | null> {
  const key = cacheKey(lat, lng, lang);
  if (cache.has(key)) return cache.get(key)!;

  const result = await fetchPlace(lat, lng, lang, fetcher);
  if (result === undefined) return null; // failure — not cached, see fetchPlace()

  cache.set(key, result);
  return result;
}

/** Test-only: wipes the module-level cache — mirrors weather.ts's
 *  clearWeatherCache(). Production code never calls this. */
export function clearGeoCache(): void {
  cache.clear();
}
