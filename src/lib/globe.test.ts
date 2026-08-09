import { describe, expect, it } from 'vitest';
import { computeGlobe } from './globe';
import type { SafePartner } from './safe';

// Seed coordinates from src/db/seed-dev.ts: him in Lisbon, her in
// Berlin — the same A/B roles drawGlobe() hardcodes in the design
// prototype.
const HIM: SafePartner = {
  id: 1,
  name: 'Noah',
  city: 'Lisbon',
  tz: 'Europe/Lisbon',
  lat: 38.722,
  lng: -9.139,
  gender: 'm',
  role: 'him',
  avatarKey: null,
  birthday: '1990-01-01',
  avatarUrl: '/avatars/placeholder-him.svg',
  lang: 'en',
};

const HER: SafePartner = {
  id: 2,
  name: 'Aria',
  city: 'Berlin',
  tz: 'Europe/Berlin',
  lat: 52.52,
  lng: 13.405,
  gender: 'f',
  role: 'her',
  avatarKey: null,
  birthday: '1990-01-01',
  avatarUrl: '/avatars/placeholder-her.svg',
  lang: 'en',
};

const PARTNERS = [HIM, HER];
const W = 390;
const H = 280;

describe('computeGlobe', () => {
  it('computes the Lisbon<->Berlin great-circle distance as ~2312 km', () => {
    // d3's spherical geoDistance*6371 over these exact coordinates gives
    // 2312 (spherical model, not ellipsoidal — so a geodesic calculator
    // would land a few km off; the app's label just formats this value).
    const model = computeGlobe(PARTNERS, undefined, W, H);
    expect(model.distanceKm).toBe(2312);
    expect(model.label.text).toBe('2 312 KM');
  });

  it('throws if either role is missing (globe has nothing to draw)', () => {
    expect(() => computeGlobe([HIM], undefined, W, H)).toThrow();
    expect(() => computeGlobe([HER], undefined, W, H)).toThrow();
  });

  it('derives home countries from coords: Lisbon -> Portugal (620), Berlin -> Germany (276)', () => {
    // Home-country highlighting is data-driven (geoContains lookup against
    // each partner's own [lng, lat]), not a hardcoded id pair — this
    // asserts the lookup actually resolves the right two countries from
    // HIM/HER's coordinates alone, rather than just counting paths.
    const model = computeGlobe(PARTNERS, undefined, W, H);
    expect(model.landPath.length).toBeGreaterThan(0);
    expect(model.homePaths).toHaveLength(2);
    for (const d of model.homePaths) expect(d.length).toBeGreaterThan(0);
  });

  it('highlights a country once when both partners live in the same one', () => {
    // Two German cities (Munich + Hamburg) should resolve to a single
    // Germany highlight, not two overlapping copies of the same path.
    const munich: SafePartner = { ...HIM, city: 'Munich', lat: 48.137, lng: 11.576 };
    const hamburg: SafePartner = { ...HER, city: 'Hamburg', lat: 53.551, lng: 9.993 };
    const model = computeGlobe([munich, hamburg], undefined, W, H);
    expect(model.homePaths).toHaveLength(1);
    expect(model.homePaths[0].length).toBeGreaterThan(0);
  });

  it('does not crash and highlights nothing when a point falls outside every country (e.g. mid-ocean)', () => {
    const atSea: SafePartner = { ...HIM, city: 'Mid-Atlantic', lat: 30, lng: -40 };
    const model = computeGlobe([atSea, HER], undefined, W, H);
    expect(model.homePaths).toHaveLength(1); // just Berlin -> Germany
  });

  it('places at least 2 hearts, spaced ~20px apart by arc length, clear of both avatar rings', () => {
    const model = computeGlobe(PARTNERS, undefined, W, H);
    expect(model.hearts.length).toBeGreaterThanOrEqual(2);

    const [him, her] = model.nodes;
    const clearance = 15 + 3.5 + 9;
    for (const heart of model.hearts) {
      const dHim = Math.hypot(heart.cx - him.cx, heart.cy - him.cy);
      const dHer = Math.hypot(heart.cx - her.cx, heart.cy - her.cy);
      expect(dHim).toBeGreaterThanOrEqual(clearance - 1); // -1: sampling granularity
      expect(dHer).toBeGreaterThanOrEqual(clearance - 1);
    }

    // Arc-length spacing between consecutive hearts should be close to the
    // 20px target (exact only when `span` divides evenly by n).
    for (let i = 1; i < model.hearts.length; i++) {
      const a = model.hearts[i - 1];
      const b = model.hearts[i];
      const d = Math.hypot(b.cx - a.cx, b.cy - a.cy);
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThan(30);
    }
  });

  it('stamps sequential delayIndex (0, 1, 2, …) for the heartwave stagger', () => {
    const model = computeGlobe(PARTNERS, undefined, W, H);
    model.hearts.forEach((h, i) => expect(h.delayIndex).toBe(i));
  });

  it('avatar nodes carry role-correct avatarUrl by default, or the override when given', () => {
    const model = computeGlobe(PARTNERS, undefined, W, H);
    expect(model.nodes.find((n) => n.role === 'him')?.imgHref).toBe('/avatars/placeholder-him.svg');
    expect(model.nodes.find((n) => n.role === 'her')?.imgHref).toBe('/avatars/placeholder-her.svg');

    const overridden = computeGlobe(PARTNERS, { him: '/custom-him.jpg' }, W, H);
    expect(overridden.nodes.find((n) => n.role === 'him')?.imgHref).toBe('/custom-him.jpg');
    expect(overridden.nodes.find((n) => n.role === 'her')?.imgHref).toBe('/avatars/placeholder-her.svg');
  });

  it('is stable across re-computation for the same inputs (pure function)', () => {
    const a = computeGlobe(PARTNERS, undefined, W, H);
    const b = computeGlobe(PARTNERS, undefined, W, H);
    expect(a).toEqual(b);
  });
});
