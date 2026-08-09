// Reverse-geocodes a GPS coordinate to a "City, Country" string, for the
// AddMemory/CheckOff EXIF-GPS place prefill. Session-protected automatically
// (src/middleware.ts redirects/401s unauthenticated /api/* requests before
// this ever runs) — the "requesting partner's lang" the task brief asks for
// is exactly `locals.partner!.lang` this guard guarantees is set.
import type { APIRoute } from 'astro';
import { reverseGeocode } from '../../lib/geo';
import { json } from '../../lib/http';

export const GET: APIRoute = async ({ url, locals }) => {
  const latParam = url.searchParams.get('lat');
  const lngParam = url.searchParams.get('lng');

  const lat = latParam !== null ? Number(latParam) : NaN;
  const lng = lngParam !== null ? Number(lngParam) : NaN;

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return json({ error: 'invalid_lat' }, 400);
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return json({ error: 'invalid_lng' }, 400);
  }

  // locals.partner is guaranteed non-null here: middleware 401s any
  // unauthenticated /api/* request before this handler ever runs.
  const lang = locals.partner!.lang;

  const place = await reverseGeocode(lat, lng, lang);
  return json({ place }, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
