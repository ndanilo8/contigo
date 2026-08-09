// Live weather for both partners' cities, via Open-Meteo (no API key) +
// Meteocons icon names. design_handoff_contigo/README.md §Interactions
// "Weather": Meteocons animated SVGs in palette-tinted scene cards; the
// comparison line ("It's N° warmer where he is.") is computed by the UI
// from the two temps this module returns.
//
// Icon names returned here are exactly the vendored file basenames in
// public/weather/*.svg (no extension, no path) — the API route and the
// UI both just do `/weather/${icon}.svg`.
import type { Role } from './safe';

export interface WeatherInfo {
  temp: number;
  icon: string;
}

interface CurrentWeather {
  temp: number;
  code: number;
  isDay: boolean;
}

/**
 * WMO weather_code (Open-Meteo's `current.weather_code`) -> a vendored
 * Meteocons icon name. Only codes Open-Meteo's `current` block actually
 * emits are handled; anything unrecognized falls back to the generic
 * "cloudy" icon rather than guessing.
 *
 * Freezing drizzle/rain (56, 57, 66, 67) are checked *before* the general
 * drizzle/rain ranges so they resolve to "sleet" instead of being caught
 * by the wider 51-57 / 61-67 bands.
 */
export function wmoToIcon(code: number, isDay: boolean): string {
  const suffix = isDay ? 'day' : 'night';

  if (code === 0) return `clear-${suffix}`;
  if (code === 1 || code === 2) return `partly-cloudy-${suffix}`;
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code === 56 || code === 57 || code === 66 || code === 67) return 'sleet';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code >= 61 && code <= 67) return 'rain';
  if (code === 80 || code === 81 || code === 82) return 'rain';
  if (code === 71 || code === 73 || code === 75 || code === 77 || code === 85 || code === 86) return 'snow';
  if (code >= 95 && code <= 99) return `thunderstorms-${suffix}`;

  return 'cloudy';
}

const FETCH_TIMEOUT_MS = 5000;

/**
 * Open-Meteo's current-conditions endpoint for one coordinate. Returns
 * null on any failure (network error, timeout, non-200, unexpected
 * shape) — this is a best-effort enhancement, never something a page
 * render should fail over.
 */
export async function fetchWeather(lat: number, lng: number): Promise<CurrentWeather | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,is_day`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    const current = (data as { current?: unknown } | null)?.current as
      | { temperature_2m?: unknown; weather_code?: unknown; is_day?: unknown }
      | undefined;

    if (
      !current ||
      typeof current.temperature_2m !== 'number' ||
      typeof current.weather_code !== 'number' ||
      typeof current.is_day !== 'number'
    ) {
      return null;
    }

    return {
      temp: current.temperature_2m,
      code: current.weather_code,
      isDay: current.is_day === 1,
    };
  } catch {
    return null;
  }
}

interface CacheEntry {
  temp: number;
  icon: string;
  fetchedAt: number;
}

// Module-level, in-memory, process-lifetime cache. Fine for this app's
// scale (exactly two coordinates ever looked up) and avoids hitting
// Open-Meteo on every dashboard render. In-flight request de-duplication
// (coalescing concurrent misses for the same key into one fetch) is
// deliberately skipped: there are only ever two users hitting two fixed
// coordinates against a free, keyless API, so the worst case is an
// occasional duplicate request, not a stampede worth guarding against.
const cache = new Map<string, CacheEntry>();

const TTL_MS = 15 * 60 * 1000; // fresh for 15 minutes
// A failed re-fetch still serves the last good value rather than going
// straight to city-only — but not forever: past this age, stale data is
// worse than admitting there's no data.
const STALE_MAX_MS = 2 * 60 * 60 * 1000; // 2 hours

function cacheKey(lat: number, lng: number): string {
  // Rounded so trivial float differences (or a future profile edit that
  // nudges a coordinate by a hair) don't fragment the cache.
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

export type WeatherFetcher = (lat: number, lng: number) => Promise<CurrentWeather | null>;

/**
 * The cache/TTL/stale-serving decision for a single coordinate, with the
 * network call and the clock both injected — this is the seam the unit
 * tests drive directly (a fake fetcher + an explicit `now`) without ever
 * touching the network or a real timer. `getWeatherCached` below is the
 * only caller that uses the real fetchWeather + Date.now.
 */
export async function getOrFetchWeather(
  lat: number,
  lng: number,
  now: number,
  fetcher: WeatherFetcher,
): Promise<WeatherInfo | null> {
  const key = cacheKey(lat, lng);
  const cached = cache.get(key);

  if (cached && now - cached.fetchedAt < TTL_MS) {
    return { temp: cached.temp, icon: cached.icon };
  }

  const fresh = await fetcher(lat, lng);
  if (fresh) {
    const entry: CacheEntry = {
      temp: Math.round(fresh.temp),
      icon: wmoToIcon(fresh.code, fresh.isDay),
      fetchedAt: now,
    };
    cache.set(key, entry);
    return { temp: entry.temp, icon: entry.icon };
  }

  // Fetch failed. Serve the last good value if it isn't too old; a fetch
  // failure should never regress a card from "24°, sunny" straight to
  // city-only while the underlying weather almost certainly hasn't
  // changed in the last few minutes.
  if (cached && now - cached.fetchedAt < STALE_MAX_MS) {
    return { temp: cached.temp, icon: cached.icon };
  }

  return null;
}

/**
 * Public entry point: resolves weather for both partners, keyed by role.
 * Always returns both keys (null for a role with no data) so callers
 * never need an `in` check.
 */
export async function getWeatherCached(
  partners: { role: Role; lat: number; lng: number }[],
): Promise<Record<Role, WeatherInfo | null>> {
  const result: Record<Role, WeatherInfo | null> = { him: null, her: null };

  await Promise.all(
    partners.map(async (p) => {
      result[p.role] = await getOrFetchWeather(p.lat, p.lng, Date.now(), fetchWeather);
    }),
  );

  return result;
}

/**
 * Test-only: wipes the module-level cache. Production code never calls
 * this (the cache is meant to outlive the process, not be reset) — it
 * exists purely so weather.test.ts can start each test from a clean
 * slate instead of relying on every test using unique coordinates for
 * isolation.
 */
export function clearWeatherCache(): void {
  cache.clear();
}
