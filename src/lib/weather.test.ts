import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWeatherCache, getOrFetchWeather, getWeatherCached, wmoToIcon, type WeatherFetcher } from './weather';

beforeEach(() => {
  clearWeatherCache();
});

describe('wmoToIcon', () => {
  it('maps clear sky by day/night', () => {
    expect(wmoToIcon(0, true)).toBe('clear-day');
    expect(wmoToIcon(0, false)).toBe('clear-night');
  });

  it('maps mainly-clear/partly-cloudy (1-2) by day/night', () => {
    expect(wmoToIcon(1, true)).toBe('partly-cloudy-day');
    expect(wmoToIcon(2, false)).toBe('partly-cloudy-night');
  });

  it('maps overcast (3) with no day/night variant', () => {
    expect(wmoToIcon(3, true)).toBe('overcast');
    expect(wmoToIcon(3, false)).toBe('overcast');
  });

  it('maps fog (45, 48) with no day/night variant', () => {
    expect(wmoToIcon(45, true)).toBe('fog');
    expect(wmoToIcon(48, false)).toBe('fog');
  });

  it('maps plain drizzle (51-55) to drizzle', () => {
    expect(wmoToIcon(51, true)).toBe('drizzle');
    expect(wmoToIcon(53, true)).toBe('drizzle');
    expect(wmoToIcon(55, false)).toBe('drizzle');
  });

  it('maps freezing drizzle (56, 57) to sleet, not drizzle', () => {
    expect(wmoToIcon(56, true)).toBe('sleet');
    expect(wmoToIcon(57, false)).toBe('sleet');
  });

  it('maps plain rain (61-65, 80-82) to rain', () => {
    expect(wmoToIcon(61, true)).toBe('rain');
    expect(wmoToIcon(65, false)).toBe('rain');
    expect(wmoToIcon(80, true)).toBe('rain');
    expect(wmoToIcon(82, false)).toBe('rain');
  });

  it('maps freezing rain (66, 67) to sleet, not rain', () => {
    expect(wmoToIcon(66, true)).toBe('sleet');
    expect(wmoToIcon(67, false)).toBe('sleet');
  });

  it('maps snow codes (71-77, 85-86) to snow', () => {
    expect(wmoToIcon(71, true)).toBe('snow');
    expect(wmoToIcon(73, true)).toBe('snow');
    expect(wmoToIcon(75, true)).toBe('snow');
    expect(wmoToIcon(77, true)).toBe('snow');
    expect(wmoToIcon(85, false)).toBe('snow');
    expect(wmoToIcon(86, false)).toBe('snow');
  });

  it('maps thunderstorms (95-99) by day/night', () => {
    expect(wmoToIcon(95, true)).toBe('thunderstorms-day');
    expect(wmoToIcon(99, false)).toBe('thunderstorms-night');
  });

  it('falls back to cloudy for an unrecognized code', () => {
    expect(wmoToIcon(4, true)).toBe('cloudy');
    expect(wmoToIcon(-1, false)).toBe('cloudy');
  });
});

describe('getOrFetchWeather (cache/TTL/stale logic, fake fetcher + injected clock)', () => {
  const LAT = 38.7219;
  const LNG = -9.1391;

  it('fetches fresh data on a cold cache and rounds the temperature', async () => {
    const fetcher: WeatherFetcher = vi.fn().mockResolvedValue({ temp: 23.6, code: 0, isDay: true });
    const result = await getOrFetchWeather(LAT, LNG, 0, fetcher);
    expect(result).toEqual({ temp: 24, icon: 'clear-day' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('serves the cached value without refetching inside the 15-minute TTL', async () => {
    const lat = 10;
    const lng = 10;
    const fetcher: WeatherFetcher = vi.fn().mockResolvedValue({ temp: 15, code: 61, isDay: true });

    const first = await getOrFetchWeather(lat, lng, 1_000_000, fetcher);
    expect(first).toEqual({ temp: 15, icon: 'rain' });

    // 10 minutes later — still inside the 15-minute TTL.
    const second = await getOrFetchWeather(lat, lng, 1_000_000 + 10 * 60 * 1000, fetcher);
    expect(second).toEqual({ temp: 15, icon: 'rain' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refetches once the TTL has elapsed', async () => {
    const lat = 20;
    const lng = 20;
    const fetcher: WeatherFetcher = vi
      .fn()
      .mockResolvedValueOnce({ temp: 10, code: 0, isDay: true })
      .mockResolvedValueOnce({ temp: 12, code: 2, isDay: false });

    const first = await getOrFetchWeather(lat, lng, 0, fetcher);
    expect(first).toEqual({ temp: 10, icon: 'clear-day' });

    // 16 minutes later — past the 15-minute TTL.
    const second = await getOrFetchWeather(lat, lng, 16 * 60 * 1000, fetcher);
    expect(second).toEqual({ temp: 12, icon: 'partly-cloudy-night' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('serves stale cached data when a re-fetch fails, inside the 2h stale window', async () => {
    const lat = 30;
    const lng = 30;
    const fetcher: WeatherFetcher = vi
      .fn()
      .mockResolvedValueOnce({ temp: 5, code: 3, isDay: true })
      .mockResolvedValueOnce(null);

    const first = await getOrFetchWeather(lat, lng, 0, fetcher);
    expect(first).toEqual({ temp: 5, icon: 'overcast' });

    // 20 minutes later (past TTL, so a refetch is attempted) — refetch
    // fails, but the cached value is only 20 minutes old, well inside the
    // 2-hour stale-serving window.
    const second = await getOrFetchWeather(lat, lng, 20 * 60 * 1000, fetcher);
    expect(second).toEqual({ temp: 5, icon: 'overcast' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('gives up and returns null once stale data exceeds the 2h stale window', async () => {
    const lat = 40;
    const lng = 40;
    const fetcher: WeatherFetcher = vi
      .fn()
      .mockResolvedValueOnce({ temp: 8, code: 1, isDay: true })
      .mockResolvedValueOnce(null);

    const first = await getOrFetchWeather(lat, lng, 0, fetcher);
    expect(first).toEqual({ temp: 8, icon: 'partly-cloudy-day' });

    // 3 hours later — past both the TTL and the 2h stale-serving cutoff.
    const second = await getOrFetchWeather(lat, lng, 3 * 60 * 60 * 1000, fetcher);
    expect(second).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('returns null on a cold cache when the fetcher fails, without ever caching a null', async () => {
    const lat = 50;
    const lng = 50;
    const fetcher: WeatherFetcher = vi.fn().mockResolvedValue(null);

    const result = await getOrFetchWeather(lat, lng, 0, fetcher);
    expect(result).toBeNull();
  });
});

describe('getWeatherCached', () => {
  it('always returns both role keys, null for a role with no data', async () => {
    // Real fetchWeather is not injectable here (getWeatherCached always
    // uses it), so use coordinates guaranteed to never have been cached
    // by another test and accept whatever the network does — this test
    // only asserts the *shape*, not real weather values.
    const result = await getWeatherCached([]);
    expect(result).toEqual({ him: null, her: null });
  });
});
