// Place search for the memory "place" fields (PlaceInput.svelte) — type
// the name of a park, a beach, a café, a viewpoint, a town, and pick it
// from a dropdown instead of typing the whole thing by hand.
//
// Backed by Photon (photon.komoot.io), a search-as-you-type geocoder over
// OpenStreetMap: free and keyless like the app's other three lookups
// (Open-Meteo for weather and city search, Nominatim for reverse
// geocoding — and Nominatim's own usage policy rules it out for
// autocomplete, which is the gap Photon exists to fill). OSM carries
// named parks, beaches, monuments and venues, not only settlements, which
// is what src/lib/citysearch.ts's city-only source can't do.
//
// Same shape as that file: a real fetch function, an injectable fetcher
// for tests, a 5s timeout, a short in-memory cache, and [] on any failure
// — a suggestion list must never be something a keystroke throws over.
// The field it feeds stays free text; this only offers completions.
//
// Response shape verified 2026-11-29 via
//   curl 'https://photon.komoot.io/api/?q=parque+del+retiro&limit=3&lat=40.4&lon=-3.7'
// Worth knowing:
//   - GeoJSON: each feature's coordinates are [lng, lat].
//   - `lang` only accepts en/de/fr (anything else is a 400, not a
//     fallback). Without it, names come back in the local language — so
//     it is sent for English only, and Spanish/Portuguese get local names.
//   - `lat`/`lon` bias ranking toward a point without excluding anything.
//   - a settlement result has no `city` of its own (it IS the city);
//     house-number results have no `name` at all and are dropped here.

export interface PlaceResult {
  /** The place's own name, e.g. "Parque del Retiro". */
  name: string;
  /** Where it is, for telling same-named results apart in the dropdown:
   *  "Madrid · Comunidad de Madrid · España". May be empty. */
  detail: string;
  /** What goes into the place field when picked: "Parque del Retiro,
   *  Madrid" (or "Lisbon, Portugal" for a settlement) — the same
   *  "{thing}, {where}" shape reverse geocoding prefills. */
  label: string;
  lat: number;
  lng: number;
}

interface PhotonProperties {
  name?: unknown;
  city?: unknown;
  county?: unknown;
  state?: unknown;
  country?: unknown;
}

interface PhotonFeature {
  properties?: PhotonProperties;
  geometry?: { coordinates?: unknown };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

export type PlaceFetcher = (url: string, init?: RequestInit) => Promise<Response>;

const ENDPOINT = 'https://photon.komoot.io/api/';
const FETCH_TIMEOUT_MS = 5000;
const MIN_QUERY_LENGTH = 2;
const RESULT_COUNT = 6;
// Asked for more than is shown: the same beach or park is often mapped
// twice (an area and a point), and those collapse to one row.
const FETCH_COUNT = 10;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function toPlaceResult(f: PhotonFeature): PlaceResult | null {
  const name = str(f.properties?.name);
  const coords = f.geometry?.coordinates;
  if (!name || !Array.isArray(coords) || typeof coords[0] !== 'number' || typeof coords[1] !== 'number') return null;

  const p = f.properties!;
  const country = str(p.country);
  // The nearest enclosing place that isn't the result itself.
  const locality = [str(p.city), str(p.county), str(p.state)].find((v) => v && v !== name) ?? null;
  const state = str(p.state);

  const detailParts = [locality, state !== locality && state !== name ? state : null, country !== name ? country : null];
  const where = locality ?? (country !== name ? country : null);

  return {
    name,
    detail: detailParts.filter((v): v is string => !!v).join(' · '),
    label: where ? `${name}, ${where}` : name,
    lat: coords[1],
    lng: coords[0],
  };
}

export interface PlaceSearchOptions {
  /** UI language; only 'en' changes the request (see header comment). */
  lang?: string;
  /** Rank results near this point first (the user's own city). */
  near?: { lat: number; lng: number };
}

/** Single Photon call: a `PlaceResult[]` is a definitive answer (cacheable,
 *  even when empty); `undefined` means the call itself failed. */
async function fetchPlaces(query: string, opts: PlaceSearchOptions, fetcher: PlaceFetcher): Promise<PlaceResult[] | undefined> {
  const params = new URLSearchParams({ q: query, limit: String(FETCH_COUNT) });
  if (opts.lang === 'en') params.set('lang', 'en');
  if (opts.near) {
    params.set('lat', String(opts.near.lat));
    params.set('lon', String(opts.near.lng));
  }

  try {
    const res = await fetcher(`${ENDPOINT}?${params}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return undefined;
    const data = (await res.json()) as PhotonResponse;
    if (!Array.isArray(data.features)) return undefined;

    const seen = new Set<string>();
    const out: PlaceResult[] = [];
    for (const f of data.features) {
      const r = toPlaceResult(f);
      if (!r) continue;
      const key = `${r.label}\n${r.detail}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
      if (out.length === RESULT_COUNT) break;
    }
    return out;
  } catch {
    return undefined;
  }
}

interface CacheEntry {
  results: PlaceResult[];
  fetchedAt: number;
}

// Process-lifetime, two-user cache — same rationale as citysearch.ts's.
const cache = new Map<string, CacheEntry>();
const TTL_MS = 10 * 60 * 1000;

/** Up to 6 places matching `query`. `[]` for queries under 2 characters
 *  (never sent to the network) and for any failure. */
export async function searchPlaces(query: string, opts: PlaceSearchOptions = {}, fetcher: PlaceFetcher = fetch): Promise<PlaceResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) return [];

  const key = `${trimmed.toLowerCase()}::${opts.lang === 'en' ? 'en' : ''}::${opts.near ? `${opts.near.lat},${opts.near.lng}` : ''}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached.results;

  const results = await fetchPlaces(trimmed, opts, fetcher);
  if (results === undefined) return [];
  cache.set(key, { results, fetchedAt: Date.now() });
  return results;
}

/** Test seam: reset the module-level cache between cases. */
export function clearPlaceSearchCache(): void {
  cache.clear();
}
