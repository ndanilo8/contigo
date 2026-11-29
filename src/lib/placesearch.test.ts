import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPlaceSearchCache, searchPlaces, type PlaceFetcher } from './placesearch';

// Trimmed from real responses captured 2026-11-29:
//   curl 'https://photon.komoot.io/api/?q=parque+del+retiro&limit=3&lat=40.4&lon=-3.7'
//   curl 'https://photon.komoot.io/api/?q=lisbon&limit=2&lang=en'
// Field set per feature left as Photon sends it (osm_*, type, extent, …)
// so the parser is exercised against the real, noisy shape.
const feature = (properties: Record<string, unknown>, coordinates: unknown = [-3.6832845, 40.414946]) => ({
  type: 'Feature',
  properties: { osm_type: 'R', osm_id: 1, osm_key: 'leisure', osm_value: 'park', type: 'other', countrycode: 'ES', ...properties },
  geometry: { type: 'Point', coordinates },
});

const RETIRO = {
  type: 'FeatureCollection',
  features: [
    feature({ name: 'Parque del Retiro', city: 'Madrid', state: 'Comunidad de Madrid', country: 'España', extent: [-3.68, 40.42, -3.67, 40.4] }),
    feature(
      { name: 'Parque del Retiro', city: 'Jerez de la Frontera', county: 'Campiña de Jerez', state: 'Andalucía', country: 'España' },
      [-6.1231215, 36.6807673],
    ),
    // Same park mapped a second time (area + point): must collapse.
    feature({ name: 'Parque del Retiro', city: 'Madrid', state: 'Comunidad de Madrid', country: 'España' }, [-3.6841, 40.4151]),
    // A house-number hit: no name at all.
    feature({ housenumber: '12', street: 'Calle de Alfonso XII', city: 'Madrid', country: 'España' }),
    // Malformed geometry.
    feature({ name: 'Broken', city: 'Madrid', country: 'España' }, ['x', 'y']),
  ],
};

const LISBON = {
  type: 'FeatureCollection',
  features: [
    feature({ osm_key: 'place', osm_value: 'city', type: 'city', name: 'Lisbon', county: 'Lisbon', country: 'Portugal' }, [-9.1365919, 38.7077507]),
  ],
};

const ok = (body: unknown): PlaceFetcher => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => clearPlaceSearchCache());

describe('searchPlaces', () => {
  it('maps a point of interest to "{name}, {city}" with [lng, lat] unswapped', async () => {
    const results = await searchPlaces('parque del retiro', {}, ok(RETIRO));
    expect(results[0]).toEqual({
      name: 'Parque del Retiro',
      detail: 'Madrid · Comunidad de Madrid · España',
      label: 'Parque del Retiro, Madrid',
      lat: 40.414946,
      lng: -3.6832845,
    });
  });

  it('keeps same-named places in different cities apart, and collapses true duplicates', async () => {
    const results = await searchPlaces('parque del retiro', {}, ok(RETIRO));
    expect(results.map((r) => r.label)).toEqual(['Parque del Retiro, Madrid', 'Parque del Retiro, Jerez de la Frontera']);
  });

  it('drops nameless and malformed features instead of failing the whole list', async () => {
    const results = await searchPlaces('parque del retiro', {}, ok(RETIRO));
    expect(results.every((r) => r.name === 'Parque del Retiro')).toBe(true);
  });

  it('labels a settlement "{city}, {country}" and never repeats its own name as its location', async () => {
    const [lisbon] = await searchPlaces('lisbon', { lang: 'en' }, ok(LISBON));
    expect(lisbon.label).toBe('Lisbon, Portugal');
    expect(lisbon.detail).toBe('Portugal');
  });

  it('sends lang only for English, and the bias point as lat/lon', async () => {
    const fetcher = ok(RETIRO);
    await searchPlaces('retiro', { lang: 'es', near: { lat: 40.4, lng: -3.7 } }, fetcher);
    await searchPlaces('retiro park', { lang: 'en' }, fetcher);
    const urls = (fetcher as ReturnType<typeof vi.fn>).mock.calls.map((c) => new URL(c[0] as string));
    expect(urls[0].searchParams.get('lang')).toBeNull();
    expect(urls[0].searchParams.get('lat')).toBe('40.4');
    expect(urls[0].searchParams.get('lon')).toBe('-3.7');
    expect(urls[1].searchParams.get('lang')).toBe('en');
    expect(urls[1].searchParams.get('lat')).toBeNull();
  });

  it('does not hit the network for queries under 2 characters', async () => {
    const fetcher = ok(RETIRO);
    expect(await searchPlaces(' r ', {}, fetcher)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns [] on a non-200, a thrown fetch, or an unexpected body — and does not cache the failure', async () => {
    expect(await searchPlaces('retiro', {}, vi.fn(async () => new Response('nope', { status: 400 })))).toEqual([]);
    expect(
      await searchPlaces(
        'retiro',
        {},
        vi.fn(async () => {
          throw new Error('offline');
        }),
      ),
    ).toEqual([]);
    expect(await searchPlaces('retiro', {}, ok({ message: 'unexpected' }))).toEqual([]);
    // A later, working call for the same query still reaches the network.
    const fetcher = ok(RETIRO);
    expect(await searchPlaces('retiro', {}, fetcher)).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('caches a definitive answer (including an empty one) per query', async () => {
    const fetcher = ok({ type: 'FeatureCollection', features: [] });
    expect(await searchPlaces('zzzqqq', {}, fetcher)).toEqual([]);
    expect(await searchPlaces('ZZZqqq', {}, fetcher)).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
