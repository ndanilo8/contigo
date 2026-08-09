// First-run setup wizard submission (Task 19, reveal-critical half). This
// is the ONLY way real data ever enters a deployed Contigo instance — there
// is no production seeding (src/db/seed-dev.ts is dev-only and refuses to
// run with NODE_ENV=production). The owner runs the wizard once, on his own
// device, and fills in BOTH partners' data himself (the app is never set up
// collaboratively — see src/components/setup/Wizard.svelte's header comment
// for the "sobre ti" / "about {her}" framing this implies).
//
// Self-guard: src/middleware.ts redirects '/' -> '/setup' while the partner
// table is empty and exempts /setup + /api/setup from the session check
// while that's true, but — per the comment on SETUP_PREFIXES in that file —
// it does NOT stop an *authenticated* partner from POSTing here again once
// setup is done (middleware only special-cases the pre-setup, unauthenticated
// case). This endpoint must independently refuse to run twice, which is why
// the very first thing it does, both outside and again inside the write
// transaction, is check whether any partner row already exists.
import type { APIRoute } from 'astro';
import { getDb } from '../../../db';
import { couple, milestone, partner } from '../../../db/schema';
import { hashPassphrase } from '../../../lib/auth';
import { zonedInstant } from '../../../lib/dates';
import { json } from '../../../lib/http';

type Gender = 'm' | 'f';

interface PartnerInput {
  name: string;
  birthday: string; // YYYY-MM-DD
  city: string;
  lat: number;
  lng: number;
  tz: string;
  gender: Gender;
  passphrase: string;
  avatarKey: string | null;
}

interface SetupBody {
  togetherSince: { date: string; time: string }; // wall clock in anchorTz
  anchorTz: string;
  nextReunion: string | null;
  partners: { him: PartnerInput; her: PartnerInput };
}

type FieldErrors = Record<string, string>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
// Mirrors the `avatars/` half of src/pages/api/img/[...key].ts's
// KEY_PATTERN (that file also allows `orig/`/`thumb/`, which have no
// business showing up here — only POST /api/setup/avatar ever mints a key
// this endpoint should accept, and it always mints one under `avatars/`).
// A client could otherwise hand this endpoint an arbitrary string that
// ends up stored as `partner.avatarKey` and later fed straight to the img
// proxy's GET handler.
const AVATAR_KEY_RE = /^avatars\/[A-Za-z0-9._-]+$/;

function isValidCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC silently rolls invalid components (e.g. day 31 of a 30-day
  // month) into the next month — round-tripping the parts back out is the
  // usual way to catch that without a calendar library.
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTime(s: string): boolean {
  if (!TIME_RE.test(s)) return false;
  const [hh, mm] = s.split(':').map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function isValidTz(tz: string): boolean {
  if (typeof tz !== 'string' || tz.length === 0) return false;
  try {
    // eslint-disable-next-line no-new -- constructing is the check; Intl
    // throws RangeError on an unresolvable IANA zone.
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Validates one partner's fields, writing any failures into `errors` under
 * `${prefix}.<field>` keys so the client can highlight the exact input.
 * Returns a normalized PartnerInput, or null if anything failed (callers
 * only trust the return value when `errors` gained no new keys for this
 * partner — checking the return isn't enough on its own since a partially
 * valid-shaped object with e.g. a bad tz still "returns" something).
 */
function validatePartner(raw: unknown, prefix: string, errors: FieldErrors): PartnerInput | null {
  if (!isPlainObject(raw)) {
    errors[prefix] = 'required';
    return null;
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) errors[`${prefix}.name`] = 'required';

  const birthday = typeof raw.birthday === 'string' ? raw.birthday : '';
  if (!isValidCalendarDate(birthday)) errors[`${prefix}.birthday`] = 'invalid_date';

  const city = typeof raw.city === 'string' ? raw.city.trim() : '';
  if (!city) errors[`${prefix}.city`] = 'required';

  const lat = typeof raw.lat === 'number' ? raw.lat : NaN;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors[`${prefix}.lat`] = 'invalid_range';

  const lng = typeof raw.lng === 'number' ? raw.lng : NaN;
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors[`${prefix}.lng`] = 'invalid_range';

  const tz = typeof raw.tz === 'string' ? raw.tz : '';
  if (!isValidTz(tz)) errors[`${prefix}.tz`] = 'invalid_tz';

  const gender = raw.gender === 'm' || raw.gender === 'f' ? raw.gender : null;
  if (!gender) errors[`${prefix}.gender`] = 'invalid_enum';

  const passphrase = typeof raw.passphrase === 'string' ? raw.passphrase : '';
  if (passphrase.length < 4) errors[`${prefix}.passphrase`] = 'too_short';

  let avatarKey: string | null = null;
  if (typeof raw.avatarKey === 'string' && raw.avatarKey.length > 0) {
    if (AVATAR_KEY_RE.test(raw.avatarKey)) {
      avatarKey = raw.avatarKey;
    } else {
      errors[`${prefix}.avatarKey`] = 'invalid_avatar';
    }
  }

  const hasErrorForThisPartner = Object.keys(errors).some((k) => k.startsWith(`${prefix}.`));
  if (hasErrorForThisPartner || !gender) return null;

  return { name, birthday, city, lat, lng, tz, gender, passphrase, avatarKey };
}

function validateBody(body: unknown): { errors: FieldErrors } | { value: SetupBody } {
  const errors: FieldErrors = {};

  if (!isPlainObject(body)) {
    return { errors: { _: 'invalid_body' } };
  }

  const togetherSinceRaw = body.togetherSince;
  const date = isPlainObject(togetherSinceRaw) && typeof togetherSinceRaw.date === 'string' ? togetherSinceRaw.date : '';
  const time = isPlainObject(togetherSinceRaw) && typeof togetherSinceRaw.time === 'string' ? togetherSinceRaw.time : '';
  if (!isValidCalendarDate(date)) errors['togetherSince.date'] = 'invalid_date';
  if (!isValidTime(time)) errors['togetherSince.time'] = 'invalid_time';

  const anchorTz = typeof body.anchorTz === 'string' ? body.anchorTz : '';
  if (!isValidTz(anchorTz)) errors.anchorTz = 'invalid_tz';

  let nextReunion: string | null = null;
  if (body.nextReunion !== null && body.nextReunion !== undefined && body.nextReunion !== '') {
    if (typeof body.nextReunion === 'string' && isValidCalendarDate(body.nextReunion)) {
      nextReunion = body.nextReunion;
    } else {
      errors.nextReunion = 'invalid_date';
    }
  }

  const partnersRaw = isPlainObject(body.partners) ? body.partners : {};
  const him = validatePartner(partnersRaw.him, 'partners.him', errors);
  const her = validatePartner(partnersRaw.her, 'partners.her', errors);

  // Structural invariant: role is assigned positionally (partners.him ->
  // 'him', partners.her -> 'her'), not read from client input, so "exactly
  // one him + one her" holds by construction — there is no third slot a
  // client payload could populate that would violate it. What still needs
  // a runtime check is the *passphrases*: identical passphrases would make
  // verifyPassphrase() (src/lib/auth.ts) unable to tell the partners apart
  // at login — it matches whichever row's hash verifies first, so a shared
  // phrase means one partner can never reliably log in as themselves.
  if (him && her && him.passphrase === her.passphrase) {
    errors['partners.her.passphrase'] = 'same_passphrase';
  }

  // Together-since must resolve to a real past instant. Computed here (not
  // just format-validated above) because "past" can only be checked once
  // we know the anchor tz well enough to convert wall-clock -> UTC, and
  // that conversion itself can't run until both pieces are already valid.
  let togetherSinceUtc: Date | null = null;
  if (isValidCalendarDate(date) && isValidTime(time) && isValidTz(anchorTz)) {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    togetherSinceUtc = zonedInstant(y, m, d, hh, mm, 0, anchorTz);
    if (togetherSinceUtc.getTime() >= Date.now()) {
      errors['togetherSince.date'] = 'not_past';
    }
  }

  if (Object.keys(errors).length > 0 || !him || !her || !togetherSinceUtc) {
    return { errors };
  }

  return { value: { togetherSince: { date, time }, anchorTz, nextReunion, partners: { him, her } } };
}

class AlreadySetupError extends Error {
  name = 'AlreadySetupError';
}

export const POST: APIRoute = async ({ request }) => {
  const db = getDb();

  const existing = await db.select().from(partner).limit(1);
  if (existing.length > 0) {
    return json({ error: 'already_setup' }, 409);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'malformed_json' }, 400);
  }

  const validated = validateBody(body);
  if ('errors' in validated) {
    return json({ error: 'validation_failed', fields: validated.errors }, 400);
  }
  const { togetherSince, anchorTz, nextReunion, partners } = validated.value;

  const [y, m, d] = togetherSince.date.split('-').map(Number);
  const [hh, mm] = togetherSince.time.split(':').map(Number);
  const togetherSinceUtc = zonedInstant(y, m, d, hh, mm, 0, anchorTz);
  const anniversary = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // argon2's hash() is async; better-sqlite3 transactions run their
  // callback synchronously (see db.transaction below), so both hashes must
  // be ready before the transaction opens.
  const [himHash, herHash] = await Promise.all([
    hashPassphrase(partners.him.passphrase),
    hashPassphrase(partners.her.passphrase),
  ]);

  try {
    db.transaction((tx) => {
      // Re-check inside the transaction: better-sqlite3 transactions are
      // exclusive (BEGIN IMMEDIATE-equivalent via drizzle), so this closes
      // the race between the pre-check above and this write — two
      // concurrent POST /api/setup requests can't both slip through.
      const raced = tx.select().from(partner).limit(1).all();
      if (raced.length > 0) throw new AlreadySetupError();

      tx.insert(couple)
        .values({
          id: 1,
          togetherSinceUtc: togetherSinceUtc.toISOString(),
          anchorTz,
          nextReunion,
          anniversary,
        })
        .run();

      tx.insert(partner)
        .values([
          {
            name: partners.him.name,
            birthday: partners.him.birthday,
            city: partners.him.city,
            tz: partners.him.tz,
            lat: partners.him.lat,
            lng: partners.him.lng,
            gender: partners.him.gender,
            role: 'him',
            passphraseHash: himHash,
            avatarKey: partners.him.avatarKey,
          },
          {
            name: partners.her.name,
            birthday: partners.her.birthday,
            city: partners.her.city,
            tz: partners.her.tz,
            lat: partners.her.lat,
            lng: partners.her.lng,
            gender: partners.her.gender,
            role: 'her',
            passphraseHash: herHash,
            avatarKey: partners.her.avatarKey,
          },
        ])
        .run();

      tx.insert(milestone)
        .values([
          { kind: 'together', date: togetherSince.date },
          { kind: 'engaged', date: null },
          { kind: 'married', date: null },
        ])
        .run();
    });
  } catch (err) {
    if (err instanceof AlreadySetupError) {
      return json({ error: 'already_setup' }, 409);
    }
    console.error('setup: transaction failed:', err);
    return json({ error: 'setup_failed' }, 500);
  }

  return json({ ok: true }, 201);
};

// Any method other than POST.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
