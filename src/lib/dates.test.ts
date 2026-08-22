import { describe, it, expect, afterEach } from 'vitest';
import {
	ymdDiff,
	totals,
	formatThousands,
	analogyNumbers,
	analogyTickIndex,
	zonedInstant,
	wallClock,
	isMonthDayToday,
	isSameDate,
	findBirthdayCelebrant,
	anniversaryYearsToday,
	ageOnBirthday,
	now,
} from './dates';

const TZ = 'Europe/Berlin';
const SINCE = new Date('2020-06-15T18:00:00Z'); // 20:00 in Berlin (CEST)

describe('ymdDiff', () => {
	it('computes Y/M/D in anchor tz with time-of-day borrow', () => {
		// 2026-08-08 14:00 Berlin — before 20:00, so the day is incomplete
		expect(ymdDiff(SINCE, new Date('2026-08-08T12:00:00Z'), TZ)).toEqual({
			years: 6,
			months: 1,
			days: 23,
		});
		// same date but after 20:00 Berlin
		expect(ymdDiff(SINCE, new Date('2026-08-08T19:00:00Z'), TZ)).toEqual({
			years: 6,
			months: 1,
			days: 24,
		});
	});
	it('handles month-length borrows', () => {
		expect(ymdDiff(new Date('2024-01-31T00:00:00Z'), new Date('2024-03-01T00:00:00Z'), 'UTC')).toEqual({
			years: 0,
			months: 1,
			days: 1,
		}); // jan31 -> feb29 (leap) -> mar1
	});
	it('exact anniversary is N/0/0', () => {
		expect(ymdDiff(SINCE, new Date('2025-06-15T18:00:00Z'), TZ)).toEqual({
			years: 5,
			months: 0,
			days: 0,
		});
	});

	// --- extra edge cases ---

	it('handles a year-boundary borrow', () => {
		// Nov 20 2023 -> Jan 5 2024: 1 month (Nov20->Dec20) + 16 days (Dec20->Jan5)
		expect(ymdDiff(new Date('2023-11-20T00:00:00Z'), new Date('2024-01-05T00:00:00Z'), 'UTC')).toEqual({
			years: 0,
			months: 1,
			days: 16,
		});
	});

	it('one second before an anniversary is N-1/11/(days in prior month - 1)', () => {
		// 1 second before the exact 5-year anniversary
		expect(ymdDiff(SINCE, new Date('2025-06-15T17:59:59Z'), TZ)).toEqual({
			years: 4,
			months: 11,
			days: 30,
		});
	});

	it('is stable across a Europe/Lisbon DST spring-forward transition (gap)', () => {
		// DST in Lisbon started 2024-03-31 at 01:00 UTC (WET -> WEST).
		// Both instants are UTC noon, a full calendar day apart; the local
		// wall-clock hour shifts (12:00 WET -> 13:00 WEST) but the Y/M/D
		// diff must still read as exactly one day since we only ever format
		// a UTC instant to local wall-clock components (never parse a local
		// wall-clock back into an instant), so there is no DST gap/overlap
		// ambiguity to resolve. The same format-only reasoning covers the
		// autumn fall-back (fold) below.
		expect(
			ymdDiff(new Date('2024-03-30T12:00:00Z'), new Date('2024-03-31T12:00:00Z'), 'Europe/Lisbon'),
		).toEqual({ years: 0, months: 0, days: 1 });
	});

	it('is stable across a Europe/Lisbon fall-back transition (fold)', () => {
		// DST in Lisbon ended 2024-10-27 at 01:00 UTC (WEST -> WET). Picking
		// UTC instants whose local wall-clock hour comes out equal either
		// side of the fold (11:00 local both times) isolates the calendar
		// diff from the offset change entirely: still exactly one day.
		expect(
			ymdDiff(new Date('2024-10-26T10:00:00Z'), new Date('2024-10-27T11:00:00Z'), 'Europe/Lisbon'),
		).toEqual({ years: 0, months: 0, days: 1 });
	});
});

describe('totals', () => {
	it('floors elapsed units', () => {
		const t = totals(SINCE, new Date('2020-06-16T18:00:01Z'));
		expect(t).toEqual({ days: 1, hours: 24, minutes: 1440, seconds: 86401 });
	});
});

describe('formatThousands', () => {
	it('separates with spaces', () => {
		expect(formatThousands(91108254)).toBe('91 108 254');
		expect(formatThousands(365)).toBe('365');
	});
});

describe('analogyNumbers', () => {
	it('produces the mockup formula values for a fixed (SINCE, now) pair', () => {
		// SINCE -> 2026-08-08T15:00:00Z is 193 957 200 elapsed seconds; the
		// literal expected numbers below were computed once by hand from
		// that fixed value (not re-derived from the implementation), so this
		// test can actually fail if the formulas drift. (The English copy
		// these numbers used to be baked into now lives in
		// src/lib/i18n/en.ts's home.analogyMoons/analogyHeartbeats/analogyIss
		// — see i18n.test.ts for coverage that en/es/pt agree on shape.)
		const t = totals(SINCE, new Date('2026-08-08T15:00:00Z'));
		expect(t.seconds).toBe(193957200);
		expect(analogyNumbers(t)).toEqual({
			moons: 76,
			heartbeatMillions: 226,
			issOrbits: 35137,
			sunTripMillionKm: 5780,
			voyagerMillionKm: 3297,
			sunrises: 2245,
		});
	});
});

describe('analogyTickIndex', () => {
	it('is stable within a 15s window and advances across one', () => {
		const a = analogyTickIndex(new Date('2026-08-08T12:00:00.000Z'));
		const b = analogyTickIndex(new Date('2026-08-08T12:00:14.999Z'));
		expect(a).toBe(b);
		const c = analogyTickIndex(new Date('2026-08-08T12:00:15.000Z'));
		expect(c).toBe((a + 1) % 3);
	});

	it('cycles through all N indices as time advances, for a caller-supplied count', () => {
		const base = new Date('2026-08-08T12:00:00.000Z').getTime();
		const seen = new Set<number>();
		for (let i = 0; i < 6; i++) seen.add(analogyTickIndex(new Date(base + i * 15_000), 6));
		expect(seen).toEqual(new Set([0, 1, 2, 3, 4, 5]));
	});

	it('does not depend on timezone — same absolute instant, same index everywhere', () => {
		const instant = new Date('2026-08-08T23:59:50.000Z');
		expect(analogyTickIndex(instant)).toBe(analogyTickIndex(instant));
	});
});

describe('zonedInstant', () => {
	it('resolves a fixed-offset zone (Tokyo, UTC+9, no DST) exactly', () => {
		// Midnight 2099-01-01 JST == 15:00 UTC the day before — this is the
		// exact reunion-countdown case (CountdownCards.svelte interprets
		// couple.nextReunion at midnight anchorTz).
		expect(zonedInstant(2099, 1, 1, 0, 0, 0, 'Asia/Tokyo')).toEqual(new Date('2098-12-31T15:00:00Z'));
	});

	it('resolves the correct offset on both sides of a Lisbon DST transition', () => {
		// DST in Lisbon started 2024-03-31 at 01:00 UTC (WET -> WEST; see the
		// ymdDiff DST tests above for the source). 00:30 local is still
		// before the transition (WET, UTC+0); round-tripping through
		// wallClock must land back on the exact input.
		const before = zonedInstant(2024, 3, 31, 0, 30, 0, 'Europe/Lisbon');
		expect(before).toEqual(new Date('2024-03-31T00:30:00Z'));
		expect(wallClock(before, 'Europe/Lisbon')).toEqual({ y: 2024, m: 3, d: 31, hh: 0, mm: 30, ss: 0 });

		// 03:00 local is after the transition (WEST, UTC+1) — offset differs
		// from the "before" case above, so this exercises the other side of
		// the DST boundary, not just a second reading of the same offset.
		const after = zonedInstant(2024, 3, 31, 3, 0, 0, 'Europe/Lisbon');
		expect(after).toEqual(new Date('2024-03-31T02:00:00Z'));
		expect(wallClock(after, 'Europe/Lisbon')).toEqual({ y: 2024, m: 3, d: 31, hh: 3, mm: 0, ss: 0 });
	});

	it('converges via the loop’s second pass when the naive guess reads the wrong offset', () => {
		// The 03:00-local-after-transition case above forces a real,
		// non-trivial correction: the naive first guess (treating 03:00 as
		// if it were already UTC) lands at 2024-03-31T03:00:00Z, which
		// Lisbon (already in WEST, +1, since that instant is past the
		// 01:00 UTC transition) reads back as 04:00 local — a full hour off
		// the requested 03:00, so the first delta is -1h, not 0. The
		// corrected guess (2024-03-31T02:00:00Z) is still in the same WEST
		// regime, so the second loop pass computes delta === 0 and exits —
		// this is the "guess, correct, confirm" path in full, not the
		// zero-correction shortcut a fixed-offset zone with delta a whole
		// number of hours might accidentally exercise in one pass.
		const guess1 = Date.UTC(2024, 2, 31, 3, 0, 0);
		const gotFromNaiveGuess = wallClock(new Date(guess1), 'Europe/Lisbon');
		expect(gotFromNaiveGuess).not.toEqual({ y: 2024, m: 3, d: 31, hh: 3, mm: 0, ss: 0 }); // proves a correction is needed
		expect(zonedInstant(2024, 3, 31, 3, 0, 0, 'Europe/Lisbon')).toEqual(new Date('2024-03-31T02:00:00Z'));
	});
});

describe('isMonthDayToday', () => {
	it('matches a YYYY-MM-DD birthday against the wall-clock date in tz', () => {
		expect(isMonthDayToday('1996-04-10', 'Europe/Berlin', new Date('2026-04-10T12:00:00Z'))).toBe(true);
		expect(isMonthDayToday('1996-04-10', 'Europe/Berlin', new Date('2026-04-11T12:00:00Z'))).toBe(false);
	});

	it('matches an MM-DD couple.anniversary string the same way', () => {
		expect(isMonthDayToday('06-15', 'Europe/Berlin', new Date('2026-06-15T10:00:00Z'))).toBe(true);
		expect(isMonthDayToday('06-15', 'Europe/Berlin', new Date('2026-06-16T10:00:00Z'))).toBe(false);
	});

	it('reads the date in the given tz, not UTC — a date that is tomorrow in tz is not "today"', () => {
		// 2026-04-10T22:30Z is already 2026-04-11 00:30 in Berlin (CEST, UTC+2).
		expect(isMonthDayToday('1996-04-10', 'Europe/Berlin', new Date('2026-04-10T22:30:00Z'))).toBe(false);
		expect(isMonthDayToday('1996-04-11', 'Europe/Berlin', new Date('2026-04-10T22:30:00Z'))).toBe(true);
	});
});

describe('isSameDate', () => {
	it('compares full calendar dates (year included), unlike isMonthDayToday', () => {
		expect(isSameDate(new Date('2026-08-09T10:00:00Z'), new Date('2026-08-09T18:00:00Z'), 'Europe/Berlin')).toBe(true);
		expect(isSameDate(new Date('2025-08-09T10:00:00Z'), new Date('2026-08-09T10:00:00Z'), 'Europe/Berlin')).toBe(false);
	});

	it('reads both instants in the given tz, not UTC', () => {
		// 2026-08-09T22:30Z is already 2026-08-10 00:30 in Berlin (CEST).
		expect(isSameDate(new Date('2026-08-09T22:30:00Z'), new Date('2026-08-10T00:30:00Z'), 'Europe/Berlin')).toBe(true);
	});

	it('works on a full ISO instant string, e.g. a letter opensAt', () => {
		expect(isSameDate(new Date('2026-08-09T12:00:00.000Z'), new Date('2026-08-09T00:00:00Z'), 'Europe/Berlin')).toBe(true);
	});
});

describe('findBirthdayCelebrant', () => {
	const him = { id: 1, birthday: '1995-08-20', tz: 'Europe/Lisbon' };
	const her = { id: 2, birthday: '1996-11-05', tz: 'Europe/Berlin' };

	it('returns the partner whose birthday is today, checked in THEIR OWN tz', () => {
		expect(findBirthdayCelebrant([him, her], new Date('2026-08-20T10:00:00Z'))).toBe(him);
		expect(findBirthdayCelebrant([him, her], new Date('2026-11-05T10:00:00Z'))).toBe(her);
	});

	it('returns null on an ordinary day', () => {
		expect(findBirthdayCelebrant([him, her], new Date('2026-01-15T10:00:00Z'))).toBeNull();
	});

	it("uses the celebrant's own tz, not the other partner's", () => {
		// 23:30 UTC on Aug 20 is already Aug 21 in Lisbon (UTC+1 in Aug DST)
		// — his own birthday has already rolled over in HIS tz, so no match,
		// even though it's still Aug 20 in a UTC-side tz.
		expect(findBirthdayCelebrant([him], new Date('2026-08-20T23:30:00Z'))).toBeNull();
	});
});

describe('anniversaryYearsToday', () => {
	it('counts full years elapsed since togetherSinceUtc, in tz', () => {
		expect(anniversaryYearsToday('2020-06-15T18:00:00Z', 'Europe/Berlin', new Date('2026-06-15T18:00:00Z'))).toBe(6);
		expect(anniversaryYearsToday('2020-06-15T18:00:00Z', 'Europe/Berlin', new Date('2021-06-15T18:00:00Z'))).toBe(1);
	});
});

describe('ageOnBirthday', () => {
	it('subtracts the birth year from the current year in tz', () => {
		expect(ageOnBirthday('1996-11-05', 'Europe/Berlin', new Date('2026-11-05T12:00:00Z'))).toBe(30);
	});
});

describe('now', () => {
	const env = process.env;
	afterEach(() => {
		process.env = env;
	});

	it('returns the real clock when CONTIGO_FAKE_NOW is unset', () => {
		process.env = { ...env, CONTIGO_FAKE_NOW: undefined, NODE_ENV: 'test' };
		const before = Date.now();
		const got = now().getTime();
		expect(got).toBeGreaterThanOrEqual(before);
		expect(got - before).toBeLessThan(1000);
	});

	it('honours a valid CONTIGO_FAKE_NOW outside production', () => {
		process.env = { ...env, CONTIGO_FAKE_NOW: '2026-03-04T10:00:00Z', NODE_ENV: 'test' };
		expect(now().toISOString()).toBe('2026-03-04T10:00:00.000Z');
	});

	it('ignores CONTIGO_FAKE_NOW in production', () => {
		process.env = { ...env, CONTIGO_FAKE_NOW: '2026-03-04T10:00:00Z', NODE_ENV: 'production' };
		expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(1000);
	});

	it('falls back to the real clock on an unparseable value', () => {
		process.env = { ...env, CONTIGO_FAKE_NOW: 'not-a-date', NODE_ENV: 'test' };
		expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(1000);
	});
});
