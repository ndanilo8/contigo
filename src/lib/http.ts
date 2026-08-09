// Tiny shared response helper for API routes and middleware, so every JSON
// error/success body in the app is built the same way (status + a real
// Content-Type header) instead of each call site re-typing `new
// Response(JSON.stringify(...))`.

/**
 * Builds a JSON `Response`. `extraHeaders` merges in on top of the
 * Content-Type default (e.g. `Allow` on a 405).
 */
export function json(body: unknown, status: number, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}
