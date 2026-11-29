// Fictional demo content for the README screenshots (scripts/screenshots/
// capture.ts). Everything goes through the app's own HTTP API against the
// already-running scratch server at BASE, so uploads, thumbnails and
// validation exercise the real code paths. Only two things have no API
// write path — songs (the route needs Spotify oEmbed) and an already
// *opened* letter — and those are inserted straight into the scratch DB.
//
// Nothing here reads `.env` or touches data/contigo.db: `dbPath` is the
// scratch file from infra.ts and the server's env already shadows R2_* with
// the ephemeral local store. As a belt-and-braces check, the first upload is
// HEAD-ed in that store's bucket before anything else is seeded.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/db/schema';
import { SESSION_COOKIE } from '../../src/lib/auth';
import { avatarJpeg, photoJpeg } from './assets';
import { BASE, objectExists } from './infra';

export type DemoFacts = {
  passphrase: string;
  /** `contigo_session=<value>` — ready for a `Cookie` header / Playwright. */
  cookie: string;
  /** CONTIGO_FAKE_NOW for the "her birthday" capture. */
  birthdayFakeNow: string;
  /** CONTIGO_FAKE_NOW for the anniversary capture. */
  anniversaryFakeNow: string;
  /** A next-reunion bucket item that is still open (for the check-off shot). */
  openBucketTitle: string;
};

const ANCHOR_TZ = 'Europe/Rome';
const TOGETHER_SINCE = '2022-08-21';
const ANNIVERSARY = TOGETHER_SINCE.slice(5);
const HIM_PASSPHRASE = 'amor-demo';
const DONE_BUCKET_TITLE = 'gelato tasting tour';

const DAY = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const iso = (d: Date) => d.toISOString();
// Calendar strings are derived in the anchor tz, not UTC: the app evaluates
// "today" (birthday/anniversary/flashback matches) in `anchorTz`, so a seed
// run near UTC midnight would otherwise be off by a day in Rome.
const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: ANCHOR_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const ymd = (d: Date) => ymdFmt.format(d);
const monthDay = (d: Date) => ymd(d).slice(5);

type Upload = { key: string; thumbKey: string; width: number; height: number };

/** Single HTTP entry point: sets Astro's CSRF `Origin`, the session cookie
 *  once logged in, and throws with status + body on any non-2xx. */
function makeApi() {
  let cookie: string | null = null;
  async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<{ data: T; res: Response }> {
    const headers = new Headers(init.headers);
    headers.set('Origin', BASE);
    if (cookie) headers.set('Cookie', cookie);
    const res = await fetch(`${BASE}${path}`, { ...init, headers, redirect: 'manual' });
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status}: ${text}`);
    return { data: (text ? JSON.parse(text) : null) as T, res };
  }
  const json = <T = unknown>(method: string, path: string, body: unknown) =>
    api<T>(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const upload = async <T = unknown>(path: string, jpeg: Buffer, name: string) => {
    const form = new FormData();
    form.append('photo', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), name);
    return api<T>(path, { method: 'POST', body: form });
  };
  return { api, json, upload, setCookie: (c: string) => { cookie = c; } };
}

export async function seedDemo(dbPath: string, now: Date): Promise<DemoFacts> {
  const { api, json, upload, setCookie } = makeApi();

  // --- Couple + partners (setup wizard) ------------------------------------
  let sofiaMonthDay = monthDay(addDays(now, 1));
  if (sofiaMonthDay === ANNIVERSARY) sofiaMonthDay = monthDay(addDays(now, 2));

  const { data: alexAvatar } = await upload<{ key: string }>('/api/setup/avatar', await avatarJpeg('A', 0), 'alex.jpg');
  const { data: sofiaAvatar } = await upload<{ key: string }>('/api/setup/avatar', await avatarJpeg('S', 1), 'sofia.jpg');

  await json('POST', '/api/setup', {
    anchorTz: ANCHOR_TZ,
    togetherSince: { date: TOGETHER_SINCE, time: '20:30' },
    nextReunion: ymd(addDays(now, 21)),
    partners: {
      him: {
        name: 'Alex', birthday: '1995-02-14', city: 'Madrid', lat: 40.4168, lng: -3.7038,
        tz: 'Europe/Madrid', gender: 'm', passphrase: HIM_PASSPHRASE, avatarKey: alexAvatar.key,
      },
      her: {
        name: 'Sofia', birthday: `1996-${sofiaMonthDay}`, city: 'Rome', lat: 41.9028, lng: 12.4964,
        tz: 'Europe/Rome', gender: 'f', passphrase: 'demo-amore', avatarKey: sofiaAvatar.key,
      },
    },
  });

  // --- Login as Alex --------------------------------------------------------
  const { res: loginRes } = await json('POST', '/api/login', { phrase: HIM_PASSPHRASE });
  const setCookie_ = loginRes.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!setCookie_) throw new Error(`login did not set ${SESSION_COOKIE}`);
  const cookie = setCookie_.split(';', 1)[0];
  setCookie(cookie);

  // --- Memories -------------------------------------------------------------
  let photoIndex = 0;
  const uploadPhoto = async (label: string, orient: 'landscape' | 'portrait' = 'landscape'): Promise<Upload> => {
    const i = photoIndex++;
    const { data } = await upload<Upload>('/api/upload', await photoJpeg(label, i, orient), `${label.toLowerCase()}-${i}.jpg`);
    if (i === 0 && !(await objectExists(data.key))) {
      throw new Error('REFUSING: uploads are not landing in the local S3 store');
    }
    return data;
  };

  // Flashback: same month-day in 2023. Runs any day except 29 Feb (2023 has no such date).
  const flashback = `2023-${monthDay(now)}`;
  const memories: Array<{ place: string; daysAgo: number | null; caption: string; visitTag?: string; orient?: 'portrait' }> = [
    { place: 'Madrid', daysAgo: 4, caption: 'the sunset from the rooftop', visitTag: 'madrid · july' },
    { place: 'Roma', daysAgo: 12, caption: 'gelato by the fountain', visitTag: 'roma · may', orient: 'portrait' },
    { place: 'Lisboa', daysAgo: 25, caption: 'tram 28, finally' },
    { place: 'Sevilla', daysAgo: 38, caption: 'orange trees everywhere', orient: 'portrait' },
    { place: 'Firenze', daysAgo: 51, caption: 'the long walk up to the piazzale' },
    { place: 'Bilbao', daysAgo: 64, caption: 'two glasses, one river', visitTag: 'madrid · july' },
    { place: 'Barcelona', daysAgo: 80, caption: 'lost in the gothic quarter', orient: 'portrait' },
    { place: 'Napoli', daysAgo: null, caption: 'our very first pizza together' }, // flashback: same day, 2023
  ];
  for (const mem of memories) {
    const photo = await uploadPhoto(mem.place, mem.orient);
    await json('POST', '/api/memories', {
      key: photo.key,
      thumbKey: photo.thumbKey,
      takenOn: mem.daysAgo === null ? flashback : ymd(addDays(now, -mem.daysAgo)),
      place: mem.place,
      caption: mem.caption,
      visitTag: mem.visitTag,
    });
  }

  // --- Letters (2 sealed via API) ------------------------------------------
  const letterPhoto = await uploadPhoto('Roma', 'portrait');
  await json('POST', '/api/letters', {
    title: 'for when you land',
    body: 'Read this in the taxi. I counted the days so you would not have to — they are all behind us now. Look up: I am the one waving too much.',
    opens_at: iso(addDays(now, 12)),
    photos: [{ key: letterPhoto.key, thumbKey: letterPhoto.thumbKey }],
  });
  await json('POST', '/api/letters', {
    title: 'open on a grey day',
    body: 'If you are reading this the sky is doing that thing again. Put the kettle on, play our song, and remember Bilbao: it rained the whole time and it was still the best weekend.',
    opens_at: iso(addDays(now, 40)),
  });

  // --- Bucket list ------------------------------------------------------------
  const openBucketTitle = 'cook carbonara together';
  const bucket: Array<{ title: string; grp: 'next-reunion' | 'someday' }> = [
    { title: 'see the Alhambra at night', grp: 'next-reunion' },
    { title: openBucketTitle, grp: 'next-reunion' },
    { title: 'northern lights', grp: 'someday' },
    { title: 'road-trip the Amalfi coast', grp: 'someday' },
    { title: DONE_BUCKET_TITLE, grp: 'next-reunion' },
  ];
  let doneId: number | null = null;
  for (const item of bucket) {
    const { data } = await json<{ id: number }>('POST', '/api/bucket', item);
    if (item.title === DONE_BUCKET_TITLE) doneId = data.id;
  }
  if (doneId === null) throw new Error('bucket item to check off was not created');
  const proof = await uploadPhoto('Gelato');
  await json('POST', `/api/bucket/${doneId}/done`, {
    key: proof.key,
    thumbKey: proof.thumbKey,
    doneOn: ymd(addDays(now, -10)),
    place: 'Roma',
  });

  // --- Milestone --------------------------------------------------------------
  const milestonePhoto = await uploadPhoto('Madrid');
  await json('PATCH', '/api/milestones', {
    kind: 'together',
    date: TOGETHER_SINCE,
    photoKey: milestonePhoto.key,
    caption: 'the night it started',
  });

  // --- Direct DB writes: songs + one already-opened letter ---------------------
  const sqlite = new Database(dbPath);
  let songCount = 0;
  try {
    sqlite.pragma('foreign_keys = ON');
    const db = drizzle(sqlite, { schema });
    const [him] = db.select().from(schema.partner).where(eq(schema.partner.role, 'him')).all();
    const [her] = db.select().from(schema.partner).where(eq(schema.partner.role, 'her')).all();
    if (!him || !her) throw new Error('partners missing after setup');

    db.insert(schema.letter).values({
      title: 'three months in',
      body: 'Three months of video calls at odd hours and I still get nervous before every one. Thank you for being patient with the time zones and with me.',
      opensAt: iso(addDays(now, -5)),
      sealedAt: iso(addDays(now, -30)),
      fromPartner: her.id,
      photos: [],
      openedAt: iso(addDays(now, -3)),
    }).run();

    const songs = [
      // Synthetic 22-char ids — deliberately NOT real Spotify tracks, so an embed can never show a different real song than the label.
      { spotifyId: 'demo0000000000000000a1', title: 'Slow Mornings', artist: 'The Balconies', note: 'the one from the kitchen in Madrid', isOurSong: true, addedBy: him.id, daysAgo: 300 },
      { spotifyId: 'demo0000000000000000b2', title: 'Calle de la Luna', artist: 'Marea Baja', note: 'for the walk home from the metro', isOurSong: false, addedBy: her.id, daysAgo: 90 },
      { spotifyId: 'demo0000000000000000c3', title: 'Two Time Zones', artist: 'Lina Ferro', note: 'she sent this at 2am', isOurSong: false, addedBy: him.id, daysAgo: 33 },
      { spotifyId: 'demo0000000000000000d4', title: 'Aperitivo Hour', artist: 'Giardino Club', note: 'terrace season starts now', isOurSong: false, addedBy: her.id, daysAgo: 6 },
    ];
    songCount = songs.length;
    db.insert(schema.song).values(songs.map((s) => ({
      spotifyId: s.spotifyId,
      spotifyType: 'track' as const,
      title: s.title,
      artist: s.artist,
      note: s.note,
      addedBy: s.addedBy,
      addedOn: ymd(addDays(now, -s.daysAgo)),
      isOurSong: s.isOurSong,
      thumbnailUrl: null,
    }))).run();
  } finally {
    sqlite.close();
  }

  // Sanity: the session still works after the direct writes and the server
  // sees exactly the rows inserted.
  const { data: songRows } = await api<unknown[]>('/api/songs');
  if (!Array.isArray(songRows) || songRows.length !== songCount) {
    throw new Error(`expected ${songCount} songs via /api/songs, got ${Array.isArray(songRows) ? songRows.length : 'non-array'}`);
  }

  const year = now.getUTCFullYear();
  return {
    passphrase: HIM_PASSPHRASE,
    cookie,
    birthdayFakeNow: `${year}-${sofiaMonthDay}T12:00:00Z`,
    // 21:00Z is after the 20:30 Europe/Rome togetherSince time, so the
    // counter reads "N years 0 months 0 days" under the "N years today" banner.
    anniversaryFakeNow: `${year}-${ANNIVERSARY}T21:00:00Z`,
    openBucketTitle,
  };
}
