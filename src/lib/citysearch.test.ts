import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCitySearchCache, searchCities, type CityFetcher } from './citysearch';

// Fixture captured verbatim 2026-11-29 via:
//   curl 'https://geocoding-api.open-meteo.com/v1/search?name=Valencia&count=6&language=en&format=json'
// Deliberately kept as raw, real API shape (extra fields like `id`,
// `elevation`, `population`, ... included) — toCityResult() in
// citysearch.ts must pick its four fields out of a real, noisy response,
// not a hand-trimmed one. Shows the multi-country disambiguation case the
// task brief calls out: a Valencia each in Spain, Venezuela, the United
// States, Ecuador and Colombia, plus a similarly-named different place
// ("NIA Valencia", Philippines).
const VALENCIA_FIXTURE = {
  results: [
    {
      id: 2509954,
      name: 'Valencia',
      latitude: 39.47391,
      longitude: -0.37966,
      elevation: 15.0,
      feature_code: 'PPLA',
      country_code: 'ES',
      admin1_id: 2593113,
      admin2_id: 2509951,
      admin3_id: 6362115,
      timezone: 'Europe/Madrid',
      population: 824340,
      postcodes: ['46012', '46014', '46016', '46017', '46018', '46019', '46020', '46024', '46025', '46026', '46070', '46080', '46116', '46002', '46009', '46022', '46006', '46008', '46071', '46007', '46011', '46021', '46023', '46005', '46015', '46003', '46004', '46013', '46001', '46010'],
      country_id: 2510769,
      country: 'Spain',
      admin1: 'Valencia',
      admin2: 'Valencia',
      admin3: 'Valencia',
    },
    {
      id: 3625549,
      name: 'Valencia',
      latitude: 10.16153,
      longitude: -68.00044,
      elevation: 547.0,
      feature_code: 'PPLA',
      country_code: 'VE',
      admin1_id: 3646751,
      admin2_id: 3625547,
      timezone: 'America/Caracas',
      population: 1619470,
      country_id: 3625428,
      country: 'Venezuela',
      admin1: 'Carabobo',
      admin2: 'Valencia Municipality',
    },
    {
      id: 5405288,
      name: 'Valencia',
      latitude: 34.44361,
      longitude: -118.60953,
      elevation: 310.0,
      feature_code: 'PPL',
      country_code: 'US',
      admin1_id: 5332921,
      admin2_id: 5368381,
      timezone: 'America/Los_Angeles',
      population: 148456,
      postcodes: ['91354', '91355', '91385'],
      country_id: 6252001,
      country: 'United States',
      admin1: 'California',
      admin2: 'Los Angeles',
    },
    {
      id: 1680116,
      name: 'NIA Valencia',
      latitude: 7.90639,
      longitude: 125.09417,
      elevation: 310.0,
      feature_code: 'PPL',
      country_code: 'PH',
      admin1_id: 7521295,
      admin2_id: 1723105,
      admin3_id: 1680119,
      timezone: 'Asia/Manila',
      population: 223620,
      country_id: 1694008,
      country: 'Philippines',
      admin1: 'Northern Mindanao',
      admin2: 'Province of Bukidnon',
      admin3: 'City of Valencia',
    },
    {
      id: 3650301,
      name: 'Valencia',
      latitude: -0.95312,
      longitude: -79.35513,
      elevation: 163.0,
      feature_code: 'PPLA2',
      country_code: 'EC',
      admin1_id: 3654592,
      admin2_id: 8471961,
      admin3_id: 10792756,
      timezone: 'America/Guayaquil',
      population: 18841,
      country_id: 3658394,
      country: 'Ecuador',
      admin1: 'Los Ríos',
      admin2: 'Valencia',
      admin3: 'Valencia',
    },
    {
      id: 3666326,
      name: 'Valencia',
      latitude: 8.25801,
      longitude: -76.14928,
      elevation: 62.0,
      feature_code: 'PPLA2',
      country_code: 'CO',
      admin1_id: 3685889,
      admin2_id: 3666330,
      timezone: 'America/Bogota',
      population: 10652,
      country_id: 3686110,
      country: 'Colombia',
      admin1: 'Departamento de Córdoba',
      admin2: 'Valencia',
    },
  ],
  generationtime_ms: 0.28455257,
};

// Fixture captured verbatim the same day for a query with no matches —
// the whole body, no `results` key at all (not `{"results":[]}`).
const EMPTY_FIXTURE = { generationtime_ms: 0.1399517 };

function fakeFetcher(body: unknown, ok = true, status = 200): CityFetcher {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? status : 500 }));
}

beforeEach(() => {
  clearCitySearchCache();
});

describe('searchCities', () => {
  it('maps a real multi-country response to CityResult[], renaming fields', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    const results = await searchCities('Valencia', 'en', fetcher);

    expect(results).toHaveLength(6);
    expect(results[0]).toEqual({
      name: 'Valencia',
      admin1: 'Valencia',
      country: 'Spain',
      lat: 39.47391,
      lng: -0.37966,
      tz: 'Europe/Madrid',
    });
  });

  it('shows the disambiguation case: multiple "Valencia" entries across different countries', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    const results = await searchCities('Valencia', 'en', fetcher);

    const valencias = results.filter((r) => r.name === 'Valencia');
    expect(valencias.length).toBeGreaterThan(1);
    const countries = new Set(valencias.map((r) => r.country));
    expect(countries).toEqual(new Set(['Spain', 'Venezuela', 'United States', 'Ecuador', 'Colombia']));
  });

  it('requests the given language and result count', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('Valencia', 'pt', fetcher);
    const [url] = (fetcher as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toContain('name=Valencia');
    expect(url).toContain('language=pt');
    expect(url).toContain('count=6');
  });

  it('URL-encodes the query', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('São Paulo', 'en', fetcher);
    const [url] = (fetcher as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toContain(encodeURIComponent('São Paulo'));
  });

  it('returns [] and does not call the fetcher for queries under 2 characters', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    expect(await searchCities('', 'en', fetcher)).toEqual([]);
    expect(await searchCities('v', 'en', fetcher)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('trims whitespace before checking the length floor', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    expect(await searchCities('  v  ', 'en', fetcher)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns [] when the real "no matches" shape (no `results` key) comes back', async () => {
    const fetcher = fakeFetcher(EMPTY_FIXTURE);
    expect(await searchCities('xyzzyqqqnonexistent', 'en', fetcher)).toEqual([]);
  });

  it('returns [] on a non-ok response', async () => {
    const fetcher = fakeFetcher({}, false);
    expect(await searchCities('Valencia', 'en', fetcher)).toEqual([]);
  });

  it('returns [] when the fetcher throws (network error/timeout)', async () => {
    const fetcher: CityFetcher = vi.fn(async () => {
      throw new Error('network down');
    });
    expect(await searchCities('Valencia', 'en', fetcher)).toEqual([]);
  });

  it('returns [] when the response body is not valid JSON', async () => {
    const fetcher: CityFetcher = vi.fn(async () => new Response('not json', { status: 200 }));
    expect(await searchCities('Valencia', 'en', fetcher)).toEqual([]);
  });

  it('skips malformed individual results but keeps the well-formed ones', async () => {
    const mixed = {
      results: [
        { name: 'Valencia', latitude: 39.47391, longitude: -0.37966, timezone: 'Europe/Madrid', country: 'Spain' },
        { name: 'Missing coords', country: 'Nowhere' }, // no latitude/longitude/timezone -> dropped
        { latitude: 1, longitude: 1, timezone: 'UTC' }, // no name -> dropped
      ],
    };
    const fetcher = fakeFetcher(mixed);
    const results = await searchCities('Valencia', 'en', fetcher);
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe('Valencia');
  });

  it('normalizes a missing admin1/country to null rather than undefined', async () => {
    const noAdmin1 = {
      results: [{ name: 'SomeIsland', latitude: 1, longitude: 1, timezone: 'UTC' }],
    };
    const fetcher = fakeFetcher(noAdmin1);
    const results = await searchCities('SomeIsland', 'en', fetcher);
    expect(results[0].admin1).toBeNull();
    expect(results[0].country).toBeNull();
  });

  it('caches results per (query, lang) — a second call does not re-fetch', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('Valencia', 'en', fetcher);
    await searchCities('Valencia', 'en', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('cache is case-insensitive on the query', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('Valencia', 'en', fetcher);
    await searchCities('valencia', 'en', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('caches separately per language', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('Valencia', 'en', fetcher);
    await searchCities('Valencia', 'pt', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('caches a genuine empty result set (does not treat it as a failure to retry)', async () => {
    const fetcher = fakeFetcher(EMPTY_FIXTURE);
    await searchCities('xyzzyqqqnonexistent', 'en', fetcher);
    await searchCities('xyzzyqqqnonexistent', 'en', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does NOT cache a fetch failure — a later call retries the network', async () => {
    const failing = vi.fn(async () => new Response('', { status: 500 }));
    await searchCities('Valencia', 'en', failing);
    expect(failing).toHaveBeenCalledTimes(1);

    const succeeding = fakeFetcher(VALENCIA_FIXTURE);
    const results = await searchCities('Valencia', 'en', succeeding);
    expect(succeeding).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(6);
  });

  it('passes an AbortSignal (timeout) to the fetcher', async () => {
    const fetcher = fakeFetcher(VALENCIA_FIXTURE);
    await searchCities('Valencia', 'en', fetcher);
    const [, init] = (fetcher as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});
