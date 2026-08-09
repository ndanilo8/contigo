// Logout (Task 18, design #4b "sign out"). Deletes the DB-side session row
// and clears the cookie — mirrors src/pages/api/login.ts's own session
// handling (setSessionCookie there is this route's inverse). No body, no
// partner-scoping needed beyond "whatever session cookie this request
// carries": deleteSession() is a no-op if the token is already
// unknown/expired, so a double-submit or a stale cookie both degrade
// harmlessly into "already logged out" rather than an error.
import type { APIRoute } from 'astro';
import { getDb } from '../../db';
import { deleteSession, SESSION_COOKIE } from '../../lib/auth';
import { json } from '../../lib/http';

export const POST: APIRoute = async ({ cookies }) => {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    await deleteSession(getDb(), token);
  }
  // path must match the cookie's own (see setSessionCookie in
  // src/lib/auth.ts) or the browser won't recognize it as the same cookie
  // to delete.
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return json({ ok: true }, 200);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
