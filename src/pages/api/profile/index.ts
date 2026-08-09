// Profile & preferences editing (Task 18, design #4b). Two independent,
// optional sections in one PATCH body — `partner` (the SESSION partner's
// own row only; there is no partnerId field to target the other partner
// with, which is what makes "can't edit your partner's profile" hold
// structurally rather than by a runtime check) and `couple` (togetherSince/
// nextReunion, editable by EITHER partner per the task brief — the
// milestones "change it in profile" note, src/components/home/
// MilestoneDetail.svelte, points here for togetherSince specifically).
// Both sections are partial: a caller sends only the field-group it just
// edited (Profile.svelte's inline row-edit UI, one group at a time), and
// this route only validates/writes the keys actually present — same
// "partial update, validate what's there" shape src/pages/api/milestones.ts
// already uses for its own PATCH.
//
// Validation mirrors src/pages/api/setup/index.ts's validators rather than
// importing them: that file's are tangled up with the two-partner "both at
// once, positional him/her" setup-only shape, and a profile edit is
// single-partner/partial — same small-deliberate-duplication trade-off
// this codebase already makes elsewhere (e.g. MilestoneDetail.svelte's own
// isValidCalendarDate note).
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { couple, partner } from '../../../db/schema';
import { zonedInstant } from '../../../lib/dates';
import { json } from '../../../lib/http';
import { toSafePartner, type SafeCouple } from '../../../lib/safe';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const LANGS = ['en', 'es', 'pt'] as const;
const GENDERS = ['m', 'f'] as const;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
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
    // eslint-disable-next-line no-new -- constructing is the check.
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const PATCH: APIRoute = async ({ request, locals }) => {
  const me = locals.partner;
  const currentCouple = locals.couple;
  if (!me || !currentCouple) return json({ error: 'unauthenticated' }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'malformed_json' }, 400);
  }
  if (!isPlainObject(body)) return json({ error: 'invalid_body' }, 400);

  const errors: Record<string, string> = {};
  const partnerPatch: Record<string, unknown> = {};
  const couplePatch: Record<string, unknown> = {};

  if (body.partner !== undefined) {
    if (!isPlainObject(body.partner)) {
      errors.partner = 'invalid_body';
    } else {
      const p = body.partner;
      if (p.name !== undefined) {
        const name = typeof p.name === 'string' ? p.name.trim() : '';
        if (!name) errors['partner.name'] = 'required';
        else partnerPatch.name = name;
      }
      if (p.birthday !== undefined) {
        if (typeof p.birthday !== 'string' || !isValidCalendarDate(p.birthday)) {
          errors['partner.birthday'] = 'invalid_date';
        } else {
          partnerPatch.birthday = p.birthday;
        }
      }
      if (p.city !== undefined) {
        const city = typeof p.city === 'string' ? p.city.trim() : '';
        if (!city) errors['partner.city'] = 'required';
        else partnerPatch.city = city;
      }
      if (p.lat !== undefined) {
        const lat = typeof p.lat === 'number' ? p.lat : NaN;
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors['partner.lat'] = 'invalid_range';
        else partnerPatch.lat = lat;
      }
      if (p.lng !== undefined) {
        const lng = typeof p.lng === 'number' ? p.lng : NaN;
        if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors['partner.lng'] = 'invalid_range';
        else partnerPatch.lng = lng;
      }
      if (p.tz !== undefined) {
        if (typeof p.tz !== 'string' || !isValidTz(p.tz)) errors['partner.tz'] = 'invalid_tz';
        else partnerPatch.tz = p.tz;
      }
      if (p.gender !== undefined) {
        if (typeof p.gender !== 'string' || !(GENDERS as readonly string[]).includes(p.gender)) {
          errors['partner.gender'] = 'invalid_enum';
        } else {
          partnerPatch.gender = p.gender;
        }
      }
      if (p.lang !== undefined) {
        if (typeof p.lang !== 'string' || !(LANGS as readonly string[]).includes(p.lang)) {
          errors['partner.lang'] = 'invalid_enum';
        } else {
          partnerPatch.lang = p.lang;
        }
      }
    }
  }

  if (body.couple !== undefined) {
    if (!isPlainObject(body.couple)) {
      errors.couple = 'invalid_body';
    } else {
      const c = body.couple;
      if (c.togetherSince !== undefined) {
        const ts = c.togetherSince;
        const date = isPlainObject(ts) && typeof ts.date === 'string' ? ts.date : '';
        const time = isPlainObject(ts) && typeof ts.time === 'string' ? ts.time : '';
        if (!isValidCalendarDate(date)) {
          errors['couple.togetherSince.date'] = 'invalid_date';
        } else if (!isValidTime(time)) {
          errors['couple.togetherSince.time'] = 'invalid_time';
        } else {
          const [y, m, d] = date.split('-').map(Number);
          const [hh, mm] = time.split(':').map(Number);
          const instant = zonedInstant(y, m, d, hh, mm, 0, currentCouple.anchorTz);
          if (instant.getTime() >= Date.now()) {
            errors['couple.togetherSince.date'] = 'not_past';
          } else {
            couplePatch.togetherSinceUtc = instant.toISOString();
            // Anniversary tracks togetherSince's own calendar date (MM-DD),
            // same derivation src/pages/api/setup/index.ts uses at create
            // time — this is the only other place that value is computed.
            couplePatch.anniversary = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          }
        }
      }
      if (c.nextReunion !== undefined) {
        if (c.nextReunion === null) {
          couplePatch.nextReunion = null;
        } else if (typeof c.nextReunion !== 'string' || !isValidCalendarDate(c.nextReunion)) {
          errors['couple.nextReunion'] = 'invalid_date';
        } else {
          couplePatch.nextReunion = c.nextReunion;
        }
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return json({ error: 'validation_failed', fields: errors }, 400);
  }

  const db = getDb();

  if (Object.keys(partnerPatch).length > 0) {
    await db.update(partner).set(partnerPatch).where(eq(partner.id, me.id));
  }
  if (Object.keys(couplePatch).length > 0) {
    await db.update(couple).set(couplePatch).where(eq(couple.id, currentCouple.id));
  }

  const [freshMe] = await db.select().from(partner).where(eq(partner.id, me.id));
  const [freshCouple] = await db.select().from(couple).where(eq(couple.id, currentCouple.id));
  const safeCouple: SafeCouple = {
    togetherSinceUtc: freshCouple.togetherSinceUtc,
    anchorTz: freshCouple.anchorTz,
    nextReunion: freshCouple.nextReunion,
    anniversary: freshCouple.anniversary,
  };

  return json({ me: toSafePartner(freshMe), couple: safeCouple }, 200);
};

// Any method other than PATCH.
export const ALL: APIRoute = async () => json({ error: 'method_not_allowed' }, 405, { Allow: 'PATCH' });
