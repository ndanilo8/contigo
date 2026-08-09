import type { APIRoute } from 'astro';
import { getWeatherCached } from '../../lib/weather';
import { json } from '../../lib/http';

// Session-protected automatically: middleware (src/middleware.ts) redirects
// unauthenticated /api/* requests to a 401 before this ever runs.
export const GET: APIRoute = async ({ locals }) => {
  const weather = await getWeatherCached(locals.partners);
  return json(weather, 200);
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
