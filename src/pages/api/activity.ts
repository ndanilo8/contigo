// The partner-activity high-water marks for the notification chime (see
// src/lib/activity.ts for what they are, src/lib/chime.ts for the polling
// client). Session-guarded by middleware like every other /api/* route;
// the marks are always relative to the authenticated partner.
import type { APIRoute } from 'astro';
import { getDb } from '../../db';
import { partnerActivity } from '../../lib/activity';
import { json } from '../../lib/http';

export const GET: APIRoute = async ({ locals }) => {
  // locals.partner is guaranteed non-null here: middleware 401s any
  // unauthenticated /api/* request before this handler ever runs.
  return json(await partnerActivity(getDb(), locals.partner!.id), 200, { 'Cache-Control': 'no-store' });
};

export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
