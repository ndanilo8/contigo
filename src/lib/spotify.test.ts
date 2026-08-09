import { describe, expect, it } from 'vitest';
import { parseSpotifyUrl, resolveEmbedMeta, resolveOEmbed } from './spotify';

describe('parseSpotifyUrl', () => {
  it('parses a plain track URL', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')).toEqual({
      type: 'track',
      id: '4uLU6hMCjMI75M1A2tKUQC',
    });
  });

  it('parses a plain playlist URL', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      type: 'playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
    });
  });

  it('strips query junk (si=, utm params) after the id', () => {
    expect(
      parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc123&utm_source=copy-link'),
    ).toEqual({ type: 'track', id: '4uLU6hMCjMI75M1A2tKUQC' });
  });

  it('handles an intl-prefixed path (e.g. intl-pt)', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/intl-pt/track/2plbrEY59IikOBgBGLjaoe?si=xyz')).toEqual({
      type: 'track',
      id: '2plbrEY59IikOBgBGLjaoe',
    });
  });

  it('handles an intl-prefixed playlist path', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/intl-br/playlist/37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      type: 'playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
    });
  });

  it('parses a spotify:track: URI', () => {
    expect(parseSpotifyUrl('spotify:track:4uLU6hMCjMI75M1A2tKUQC')).toEqual({
      type: 'track',
      id: '4uLU6hMCjMI75M1A2tKUQC',
    });
  });

  it('parses a spotify:playlist: URI', () => {
    expect(parseSpotifyUrl('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      type: 'playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
    });
  });

  it('is lenient about a missing scheme (pasted without https://)', () => {
    expect(parseSpotifyUrl('open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')).toEqual({
      type: 'track',
      id: '4uLU6hMCjMI75M1A2tKUQC',
    });
  });

  it('tolerates a trailing slash', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC/')).toEqual({
      type: 'track',
      id: '4uLU6hMCjMI75M1A2tKUQC',
    });
  });

  it('tolerates surrounding whitespace from a pasted link', () => {
    expect(parseSpotifyUrl('  https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC  ')).toEqual({
      type: 'track',
      id: '4uLU6hMCjMI75M1A2tKUQC',
    });
  });

  it('rejects an empty string', () => {
    expect(parseSpotifyUrl('')).toBeNull();
  });

  it('rejects a non-URL string', () => {
    expect(parseSpotifyUrl('not a url at all')).toBeNull();
  });

  it('rejects a non-Spotify host', () => {
    expect(parseSpotifyUrl('https://youtube.com/watch?v=xyz')).toBeNull();
  });

  it('rejects a Spotify album link (Spotify only, but track/playlist only)', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/album/2plbrEY59IikOBgBGLjaoe')).toBeNull();
  });

  it('rejects a Spotify artist link', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/artist/2plbrEY59IikOBgBGLjaoe')).toBeNull();
  });

  it('rejects a track URL with no id', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/track/')).toBeNull();
  });

  it('rejects a track/playlist path nested under an unexpected prefix', () => {
    expect(parseSpotifyUrl('https://open.spotify.com/user/someone/playlist/37i9dQZF1DXcBWIGoYBM5M')).toBeNull();
  });

  it('rejects a spotify: URI for an unsupported type', () => {
    expect(parseSpotifyUrl('spotify:album:2plbrEY59IikOBgBGLjaoe')).toBeNull();
  });

  it('rejects a Yandex Music link (Spotify only per README)', () => {
    expect(parseSpotifyUrl('https://music.yandex.ru/album/123/track/456')).toBeNull();
  });
});

describe('resolveOEmbed', () => {
  function fakeFetcherOk(body: unknown): typeof fetch {
    return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
  }

  it('resolves title + thumbnailUrl from a successful oEmbed response', async () => {
    const fetcher = fakeFetcherOk({ title: 'Ordinary', thumbnail_url: 'https://i.scdn.co/image/abc' });
    const result = await resolveOEmbed('https://open.spotify.com/track/xyz', fetcher);
    expect(result).toEqual({ title: 'Ordinary', thumbnailUrl: 'https://i.scdn.co/image/abc' });
  });

  it('calls the oEmbed endpoint with the url properly encoded', async () => {
    let calledUrl: string | undefined;
    const fetcher = (async (input: RequestInfo | URL) => {
      calledUrl = String(input);
      return new Response(JSON.stringify({ title: 't', thumbnail_url: 'u' }), { status: 200 });
    }) as unknown as typeof fetch;

    await resolveOEmbed('https://open.spotify.com/track/xyz?si=abc', fetcher);
    expect(calledUrl).toBe(
      'https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/xyz?si=abc'),
    );
  });

  it('returns null on a non-ok response', async () => {
    const fetcher = (async () => new Response('not found', { status: 404 })) as unknown as typeof fetch;
    expect(await resolveOEmbed('https://open.spotify.com/track/xyz', fetcher)) .toBeNull();
  });

  it('returns null when the fetcher throws (network error)', async () => {
    const fetcher = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await resolveOEmbed('https://open.spotify.com/track/xyz', fetcher)).toBeNull();
  });

  it('returns null on malformed JSON', async () => {
    const fetcher = (async () => new Response('not json', { status: 200 })) as unknown as typeof fetch;
    expect(await resolveOEmbed('https://open.spotify.com/track/xyz', fetcher)).toBeNull();
  });

  it('returns null when the response is missing title/thumbnail_url', async () => {
    const fetcher = fakeFetcherOk({ title: 'Ordinary' }); // no thumbnail_url
    expect(await resolveOEmbed('https://open.spotify.com/track/xyz', fetcher)).toBeNull();
  });
});

describe('resolveEmbedMeta', () => {
  // Fixtures are trimmed real responses: verified live on 2026-08-09 via
  // `curl https://open.spotify.com/embed/track/63d68gEzFUoLo86eIbQOfL` and
  // the playlist equivalent, then reduced to the fields this parser
  // actually reads (dropping the session/access-token block, trackList,
  // and other entity fields resolveEmbedMeta() never touches) — same
  // shape Spotify's Next.js embed page actually ships in its
  // `__NEXT_DATA__` hydration payload, not an invented one.
  function embedHtml(entity: unknown): string {
    const nextData = JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } });
    return `<!DOCTYPE html><html><head><title>Spotify Embed</title></head><body><div id="main"></div><script id="__NEXT_DATA__" type="application/json">${nextData}</script></body></html>`;
  }

  const TRACK_ENTITY = {
    type: 'track',
    name: 'Niks',
    title: 'Niks',
    uri: 'spotify:track:63d68gEzFUoLo86eIbQOfL',
    id: '63d68gEzFUoLo86eIbQOfL',
    artists: [{ name: 'Hef', uri: 'spotify:artist:7ge3QfYPMTjDbMoVLuuIuJ' }],
    visualIdentity: {
      image: [
        { url: 'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e021b2c0ebc3b2c626bcd2f1ede', maxHeight: 300, maxWidth: 300 },
        { url: 'https://image-cdn-fa.spotifycdn.com/image/ab67616d000048511b2c0ebc3b2c626bcd2f1ede', maxHeight: 64, maxWidth: 64 },
        { url: 'https://image-cdn-fa.spotifycdn.com/image/ab67616d0000b2731b2c0ebc3b2c626bcd2f1ede', maxHeight: 640, maxWidth: 640 },
      ],
    },
  };

  const PLAYLIST_ENTITY = {
    type: 'playlist',
    name: 'Today’s Top Hits',
    title: 'Today’s Top Hits',
    uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M',
    id: '37i9dQZF1DXcBWIGoYBM5M',
    subtitle: 'Spotify',
    authors: null,
    coverArt: {
      sources: [{ height: null, width: null, url: 'https://i.scdn.co/image/ab67706f0000000203a1c9a9b13b66075f00728d' }],
    },
  };

  function fakeFetcherHtml(html: string, status = 200): typeof fetch {
    return (async () => new Response(html, { status })) as unknown as typeof fetch;
  }

  it('resolves a track: title, single joined artist, largest visualIdentity image', async () => {
    const fetcher = fakeFetcherHtml(embedHtml(TRACK_ENTITY));
    const result = await resolveEmbedMeta('track', '63d68gEzFUoLo86eIbQOfL', fetcher);
    expect(result).toEqual({
      title: 'Niks',
      artist: 'Hef',
      thumbnailUrl: 'https://image-cdn-fa.spotifycdn.com/image/ab67616d0000b2731b2c0ebc3b2c626bcd2f1ede',
    });
  });

  it('joins multiple track artists with ", "', async () => {
    const entity = { ...TRACK_ENTITY, artists: [{ name: 'Lady Gaga' }, { name: 'Bruno Mars' }] };
    const fetcher = fakeFetcherHtml(embedHtml(entity));
    const result = await resolveEmbedMeta('track', 'xyz', fetcher);
    expect(result?.artist).toBe('Lady Gaga, Bruno Mars');
  });

  it('resolves a playlist with null authors: falls back to subtitle as the creator credit', async () => {
    const fetcher = fakeFetcherHtml(embedHtml(PLAYLIST_ENTITY));
    const result = await resolveEmbedMeta('playlist', '37i9dQZF1DXcBWIGoYBM5M', fetcher);
    expect(result).toEqual({
      title: 'Today’s Top Hits',
      artist: 'Spotify',
      thumbnailUrl: 'https://i.scdn.co/image/ab67706f0000000203a1c9a9b13b66075f00728d',
    });
  });

  it('prefers named authors over subtitle when the playlist has them', async () => {
    const entity = { ...PLAYLIST_ENTITY, authors: [{ name: 'Aria' }, { name: 'Noah' }] };
    const fetcher = fakeFetcherHtml(embedHtml(entity));
    const result = await resolveEmbedMeta('playlist', 'xyz', fetcher);
    expect(result?.artist).toBe('Aria, Noah');
  });

  it('returns empty artist for a playlist with neither authors nor subtitle', async () => {
    const entity = { ...PLAYLIST_ENTITY, authors: null, subtitle: undefined };
    const fetcher = fakeFetcherHtml(embedHtml(entity));
    const result = await resolveEmbedMeta('playlist', 'xyz', fetcher);
    expect(result?.artist).toBe('');
  });

  it('fetches the embed page URL for the given type/id', async () => {
    let calledUrl: string | undefined;
    const fetcher = (async (input: RequestInfo | URL) => {
      calledUrl = String(input);
      return new Response(embedHtml(TRACK_ENTITY), { status: 200 });
    }) as unknown as typeof fetch;

    await resolveEmbedMeta('track', 'abc123', fetcher);
    expect(calledUrl).toBe('https://open.spotify.com/embed/track/abc123');
  });

  it('returns null on a non-ok response', async () => {
    const fetcher = fakeFetcherHtml('whatever', 404);
    expect(await resolveEmbedMeta('track', 'xyz', fetcher)).toBeNull();
  });

  it('returns null when the page has no __NEXT_DATA__ script tag', async () => {
    const fetcher = fakeFetcherHtml('<html><body>nope</body></html>');
    expect(await resolveEmbedMeta('track', 'xyz', fetcher)).toBeNull();
  });

  it('returns null when __NEXT_DATA__ contains malformed JSON', async () => {
    const fetcher = fakeFetcherHtml(
      '<script id="__NEXT_DATA__" type="application/json">{not json</script>',
    );
    expect(await resolveEmbedMeta('track', 'xyz', fetcher)).toBeNull();
  });

  it('returns null when the entity/title is missing from the payload', async () => {
    const fetcher = fakeFetcherHtml(embedHtml({ type: 'track' })); // no name/title
    expect(await resolveEmbedMeta('track', 'xyz', fetcher)).toBeNull();
  });

  it('returns null when the fetcher throws (network error)', async () => {
    const fetcher = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await resolveEmbedMeta('track', 'xyz', fetcher)).toBeNull();
  });
});
