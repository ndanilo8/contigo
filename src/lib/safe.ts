// The "safe" (client-shippable) shapes derived from the full `Partner`/
// `Couple` db rows, plus the shell's tab-id union. Single source of truth
// so every route/component that needs to hand a partner or couple to the
// client — or needs to know the five section ids — imports from here
// instead of re-deriving its own copy (this is exactly the passphraseHash
// exclusion boundary: nothing outside this file should reconstruct
// SafePartner by hand).
import type { Partner } from './auth';

export type Gender = 'm' | 'f';
export type Role = 'him' | 'her';
/** Task 18: per-partner UI language — see src/lib/i18n/index.ts. */
export type Lang = 'en' | 'es' | 'pt';

/** The five swipeable/tabbed sections, in canonical order. */
export type TabId = 'home' | 'memories' | 'letters' | 'bucket' | 'songs';

export interface SafePartner {
  id: number;
  name: string;
  city: string;
  tz: string;
  lat: number;
  lng: number;
  gender: Gender;
  role: Role;
  avatarKey: string | null;
  birthday: string;
  avatarUrl: string;
  lang: Lang;
}

export interface SafeCouple {
  togetherSinceUtc: string;
  anchorTz: string;
  nextReunion: string | null;
  anniversary: string;
}

/** `avatarKey` -> the R2-backed image route, or the static setup-time default. */
export function avatarUrlFor(p: Partner): string {
  return p.avatarKey ? `/api/img/${p.avatarKey}` : `/avatars/placeholder-${p.role}.svg`;
}

/** Strips a `Partner` db row down to the fields safe to send to the client
 *  (never `passphraseHash`), and adds the derived `avatarUrl`. */
export function toSafePartner(p: Partner): SafePartner {
  return {
    id: p.id,
    name: p.name,
    city: p.city,
    tz: p.tz,
    lat: p.lat,
    lng: p.lng,
    gender: p.gender,
    role: p.role,
    avatarKey: p.avatarKey,
    birthday: p.birthday,
    avatarUrl: avatarUrlFor(p),
    lang: p.lang,
  };
}
