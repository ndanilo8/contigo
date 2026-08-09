import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearGeoCache, reverseGeocode, type GeoFetcher } from './geo';

beforeEach(() => {
  clearGeoCache();
});

// Real response bodies (curl'd once against the live Nominatim API, per the
// task's "realistic fixture from a real curl" requirement) for:
// https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=38.722&lon=-9.139&accept-language=en
const LISBON_FIXTURE = {
  place_id: 297384004,
  licence: 'Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright',
  osm_type: 'way',
  osm_id: 98125368,
  lat: '38.7220603',
  lon: '-9.1388915',
  category: 'building',
  type: 'house',
  place_rank: 30,
  importance: 8.149767299911524e-5,
  addresstype: 'building',
  name: 'Palácio do Mitelo',
  display_name: 'Palácio do Mitelo, 1, Largo do Mitelo, Pena, Arroios, Lisbon, 1150-227, Portugal',
  address: {
    building: 'Palácio do Mitelo',
    house_number: '1',
    road: 'Largo do Mitelo',
    neighbourhood: 'Pena',
    village: 'Arroios',
    city: 'Lisbon',
    county: 'Lisbon',
    'ISO3166-2-lvl6': 'PT-11',
    postcode: '1150-227',
    country: 'Portugal',
    country_code: 'pt',
  },
  boundingbox: ['38.7218717', '38.7222449', '-9.1390799', '-9.1383559'],
};

// https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=45.0&lon=7.0&accept-language=en
// — a remote mountain spot with no city/town/village/municipality in its
// address block, only a country (+ region-level fields this app ignores).
const RURAL_NO_CITY_FIXTURE = {
  place_id: 88328771,
  licence: 'Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright',
  osm_type: 'way',
  osm_id: 239337288,
  lat: '44.9941941',
  lon: '7.0004805',
  category: 'military',
  type: 'barracks',
  place_rank: 30,
  importance: 0.00006379262989237838,
  addresstype: 'military',
  name: "Ricovero n.7 colle dell'Albergian",
  display_name: "Ricovero n.7 colle dell'Albergian, Sentiero Bergerie Valloncrò-Monte Pelvo, Turin, Piedmont, Italy",
  address: {
    military: "Ricovero n.7 colle dell'Albergian",
    road: 'Sentiero Bergerie Valloncrò-Monte Pelvo',
    county: 'Turin',
    'ISO3166-2-lvl6': 'IT-TO',
    state: 'Piedmont',
    'ISO3166-2-lvl4': 'IT-21',
    country: 'Italy',
    country_code: 'it',
  },
  boundingbox: ['44.9940585', '44.9943296', '7.0003511', '7.0006098'],
};

// https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=0&lon=-140&accept-language=en
// — open ocean: a real 200 response with no `address` at all.
const UNRESOLVABLE_FIXTURE = { error: 'Unable to geocode' };

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe('reverseGeocode', () => {
  it('formats city + country from a real Nominatim fixture (Lisbon)', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(LISBON_FIXTURE));
    const place = await reverseGeocode(38.722, -9.139, 'en', fetcher);
    expect(place).toBe('Lisbon, Portugal');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = (fetcher as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toContain('nominatim.openstreetmap.org/reverse');
    expect(url).toContain('lat=38.722');
    expect(url).toContain('lon=-9.139');
    expect(url).toContain('accept-language=en');
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('contigo-app/1.0 (private couple app)');
  });

  it('falls back to town/village/municipality when `city` is absent', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(
      jsonResponse({ address: { town: 'Sintra', country: 'Portugal' } }),
    );
    expect(await reverseGeocode(38.8, -9.4, 'en', fetcher)).toBe('Sintra, Portugal');

    const fetcher2: GeoFetcher = vi.fn().mockResolvedValue(
      jsonResponse({ address: { village: 'Óbidos', country: 'Portugal' } }),
    );
    expect(await reverseGeocode(39.36, -9.16, 'en', fetcher2)).toBe('Óbidos, Portugal');

    const fetcher3: GeoFetcher = vi.fn().mockResolvedValue(
      jsonResponse({ address: { municipality: 'Some Municipality', country: 'Wherever' } }),
    );
    expect(await reverseGeocode(1, 1, 'en', fetcher3)).toBe('Some Municipality, Wherever');
  });

  it('returns country only when the address has no city-like field (real rural fixture)', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(RURAL_NO_CITY_FIXTURE));
    const place = await reverseGeocode(45.0, 7.0, 'en', fetcher);
    expect(place).toBe('Italy');
  });

  it('returns null when both city and country are missing (real unresolvable fixture)', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(UNRESOLVABLE_FIXTURE));
    const place = await reverseGeocode(0, -140, 'en', fetcher);
    expect(place).toBeNull();
  });

  it('returns null on a non-ok response, without caching the failure', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse({}, false));
    const place = await reverseGeocode(38.722, -9.139, 'en', fetcher);
    expect(place).toBeNull();
    // A second call for the same coords should retry the network, not
    // serve a cached failure.
    await reverseGeocode(38.722, -9.139, 'en', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('returns null when the fetch throws (network error / timeout), without caching', async () => {
    const fetcher: GeoFetcher = vi.fn().mockRejectedValue(new Error('boom'));
    const place = await reverseGeocode(38.722, -9.139, 'en', fetcher);
    expect(place).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('caches a successful result — a second call for the same rounded coords + lang does not refetch', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(LISBON_FIXTURE));
    const first = await reverseGeocode(38.7219, -9.1391, 'en', fetcher);
    const second = await reverseGeocode(38.72191, -9.13909, 'en', fetcher); // same rounded-to-3dp key
    expect(first).toBe('Lisbon, Portugal');
    expect(second).toBe('Lisbon, Portugal');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('caches a definitive null result too (a confirmed "nothing here" is not a failure)', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(UNRESOLVABLE_FIXTURE));
    await reverseGeocode(0, -140, 'en', fetcher);
    await reverseGeocode(0, -140, 'en', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keys the cache by language — the same coords in a different lang refetches', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(LISBON_FIXTURE));
    await reverseGeocode(38.722, -9.139, 'en', fetcher);
    await reverseGeocode(38.722, -9.139, 'pt', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keys the cache by rounded coordinates — a far-away point (different at 3dp) refetches', async () => {
    const fetcher: GeoFetcher = vi.fn().mockResolvedValue(jsonResponse(LISBON_FIXTURE));
    await reverseGeocode(38.722, -9.139, 'en', fetcher);
    await reverseGeocode(38.822, -9.139, 'en', fetcher); // ~11km away, different 3dp key
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
