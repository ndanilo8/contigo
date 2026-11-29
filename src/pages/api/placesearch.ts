// Place autocomplete for the memory "place" fields (PlaceInput.svelte),
// proxied through the server like the app's other lookups so the browser
// never talks to the geocoder directly. Session-guarded by middleware.
import type { APIRoute } from 'astro';
import { json } from '../../lib/http';
import { searchPlaces } from '../../lib/placesearch';

const MAX_QUERY_LENGTH = 80;

export const GET: APIRoute = async ({ url, locals }) => {
  // locals.partner is guaranteed non-null here: middleware 401s any
  // unauthenticated /api/* request before this handler ever runs.
  const me = locals.partner!;
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH);

  // Rank places around the partner's own city first ("the park" is almost
  // always the one nearby). Rounded to one decimal (~11 km): plenty for a
  // ranking hint, and it keeps their exact coordinates off the wire.
  const near = { lat: Math.round(me.lat * 10) / 10, lng: Math.round(me.lng * 10) / 10 };

  return json({ results: await searchPlaces(q, { lang: me.lang, near }) }, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
