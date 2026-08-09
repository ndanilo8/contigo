// Forward city search for CityPicker.svelte — the shared component that
// replaces the setup wizard's and Profile's raw lat/lng + hand-typed IANA
// timezone inputs with a "type a city, pick from a dropdown" flow (owner
// ask: a bare city name doesn't say which country it is in, and typing
// coordinates and a handwritten timezone is weird UX). Backed by Open-Meteo's geocoding API — free, keyless, and already
// the app's weather provider (src/lib/weather.ts), so no new API key or
// vendor relationship. Mirrors that file's and src/lib/geo.ts's shape:
// a real fetch function, an injectable fetcher for tests, a 5s timeout,
// and [] on any failure — this is a best-effort autocomplete, never
// something a page render (or a keystroke) should throw over.
//
// Response shape verified 2026-08-09, and again 2026-11-29 via
//   curl 'https://geocoding-api.open-meteo.com/v1/search?name=Valencia&count=6&language=en&format=json'
// Two things that aren't obvious from the field names alone:
//   - `results` is ABSENT from the body entirely (not `[]`) when nothing
//     matches — `{"generationtime_ms":...}` is the whole response.
//   - each result's own fields are `latitude`/`longitude`/`timezone`, not
//     `lat`/`lng`/`tz` — this module's `CityResult` renames them to match
//     SafePartner's/the setup form's field names directly, so callers
//     never have to remember two different names for the same value.
//   - `admin1` (state/province/region, e.g. "Carabobo") is present
//     on some results and absent on others (a small country/territory may
//     have no admin1 at all) — normalized to `null` here rather than
//     `undefined` so CityPicker's "omit empty admin1" row-label logic has
//     one falsy shape to check, not two.
export interface CityResult {
  name: string;
  admin1: string | null;
  country: string | null;
  lat: number;
  lng: number;
  tz: string;
}

interface OpenMeteoResult {
  name?: unknown;
  admin1?: unknown;
  country?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  timezone?: unknown;
}

interface OpenMeteoResponse {
  results?: OpenMeteoResult[];
}

export type CityFetcher = (url: string, init?: RequestInit) => Promise<Response>;

const FETCH_TIMEOUT_MS = 5000;
// Below this, a query isn't worth a network round trip (Open-Meteo's own
// geocoder returns noise on single-character queries anyway) — CityPicker
// also gates its debounced fetch on this same floor client-side, but
// searchCities() enforces it independently so a direct API caller (or a
// future non-debounced caller) can't skip it.
const MIN_QUERY_LENGTH = 2;
const RESULT_COUNT = 6;

function toCityResult(r: OpenMeteoResult): CityResult | null {
  if (
    typeof r.name !== 'string' ||
    typeof r.latitude !== 'number' ||
    typeof r.longitude !== 'number' ||
    typeof r.timezone !== 'string'
  ) {
    return null;
  }
  return {
    name: r.name,
    admin1: typeof r.admin1 === 'string' && r.admin1 ? r.admin1 : null,
    country: typeof r.country === 'string' && r.country ? r.country : null,
    lat: r.latitude,
    lng: r.longitude,
    tz: r.timezone,
  };
}

/**
 * Single Open-Meteo geocoding call. Returns:
 * - a `CityResult[]` (possibly empty): a definitive answer — either real
 *   matches, or a confirmed "nothing matches this query" — safe to cache.
 * - `undefined`: the call itself failed (network error, timeout, non-200,
 *   unparseable body) — NOT safe to cache, since a retry later should get
 *   a real answer (mirrors src/lib/geo.ts's fetchPlace() distinction).
 */
async function fetchCities(query: string, lang: string, fetcher: CityFetcher): Promise<CityResult[] | undefined> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=${RESULT_COUNT}&language=${encodeURIComponent(lang)}&format=json`;

  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return undefined;

    const data = (await res.json()) as OpenMeteoResponse;
    if (!Array.isArray(data.results)) return []; // legitimate "no matches" — `results` key absent entirely
    return data.results.map(toCityResult).filter((c): c is CityResult => c !== null);
  } catch {
    return undefined;
  }
}

interface CacheEntry {
  results: CityResult[];
  fetchedAt: number;
}

// Module-level, in-memory, process-lifetime cache — same rationale as
// src/lib/weather.ts's and src/lib/geo.ts's (this app has exactly two
// users; no eviction/size policy is worth building). Keyed on the
// lowercased query + lang so "Valencia"/"valencia" and repeated keystrokes that
// settle back on an already-seen query share one entry.
const cache = new Map<string, CacheEntry>();

const TTL_MS = 10 * 60 * 1000; // fresh for 10 minutes

function cacheKey(query: string, lang: string): string {
  return `${query.toLowerCase()}::${lang}`;
}

/**
 * Searches Open-Meteo's geocoding API for `query` in `lang`, returning up
 * to 6 candidate cities. Returns `[]` for queries under 2 characters
 * (never sent to the network) and for any fetch failure — this is a
 * best-effort autocomplete; CityPicker.svelte just shows "no results" in
 * both cases rather than surfacing a network error mid-keystroke.
 * Results (including genuine empty ones) are cached in-memory per
 * (query, lang) for ~10 minutes. `fetcher` defaults to the global `fetch`;
 * tests inject a fake one so no real network call is made.
 */
export async function searchCities(query: string, lang: string, fetcher: CityFetcher = fetch): Promise<CityResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) return [];

  const key = cacheKey(trimmed, lang);
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.fetchedAt < TTL_MS) {
    return cached.results;
  }

  const results = await fetchCities(trimmed, lang, fetcher);
  if (results === undefined) return []; // failure — not cached, see fetchCities()

  cache.set(key, { results, fetchedAt: now });
  return results;
}

/** Test-only: wipes the module-level cache — mirrors weather.ts's
 *  clearWeatherCache()/geo.ts's clearGeoCache(). Production code never
 *  calls this. */
export function clearCitySearchCache(): void {
  cache.clear();
}
