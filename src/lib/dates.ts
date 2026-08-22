// Pure Intl + Date calendar math. No date libraries — this runs both
// server-side and in the browser (dashboard counter ticks every second).

// wallClock runs at 1Hz per on-screen counter (browser tick), so the
// formatter — whose options are constant per tz — is cached rather than
// reconstructed on every call.
const formatterCache = new Map<string, Intl.DateTimeFormat>();
function formatterFor(tz: string) {
	let f = formatterCache.get(tz);
	if (!f) {
		f = new Intl.DateTimeFormat('en-CA', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hour12: false,
		});
		formatterCache.set(tz, f);
	}
	return f;
}

export function wallClock(date: Date, tz: string) {
	const parts = formatterFor(tz).formatToParts(date);
	const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
	// hour12:false can yield "24" at local midnight in some ICU builds
	// (h24 cycle instead of h23); normalize back into 0-23.
	return { y: get('year'), m: get('month'), d: get('day'), hh: get('hour') % 24, mm: get('minute'), ss: get('second') };
}

/**
 * The inverse of `wallClock`: the UTC instant at which the wall clock in
 * `tz` reads (y, m, d, hh, mm, ss). There is no closed-form formula for
 * "local time -> instant" without a tz database baked in (which this file
 * deliberately avoids), so this solves it by guess-and-correct: format a
 * guess, measure how far its wall clock is from the target, and shift the
 * guess by exactly that gap.
 *
 * One correction is exact whenever the tz's UTC offset is identical at the
 * guess and at the target (true for the whole month either side of any
 * date this app computes with, for both of the anchor tz's real-world
 * cases — real-world DST shifts like Berlin's or Lisbon's are only ~1h,
 * far smaller than the day-scale gap the first guess starts
 * with). The loop runs a second pass purely to *confirm* delta === 0 and
 * exit; it would also silently correct a second time if the first
 * correction happened to land in a different offset regime than the
 * initial guess (e.g. a target within ~1h of a DST transition), though no
 * caller here is close enough to a transition for that path to matter.
 */
export function zonedInstant(y: number, m: number, d: number, hh: number, mm: number, ss: number, tz: string): Date {
	const wanted = Date.UTC(y, m - 1, d, hh, mm, ss);
	let guess = wanted;
	for (let i = 0; i < 2; i++) {
		const w = wallClock(new Date(guess), tz);
		const got = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm, w.ss);
		const delta = wanted - got;
		if (delta === 0) break;
		guess += delta;
	}
	return new Date(guess);
}

// Lowercase 3-letter month abbreviations — English default until Task 18
// (i18n) replaces call sites with a localized formatter. Single home so
// CounterCard's "18 sep 2023" and CountdownCards' "aug 18, 2026" / "sep 18"
// don't each keep their own copy.
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Number of days in calendar month m (1-12) of year y. */
function daysInMonth(y: number, m: number) {
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Add `deltaMonths` whole months to (y, m, d), clamping the day to the
 * target month's length (e.g. Jan 31 + 1 month -> Feb 28/29, not Mar).
 */
function addMonthsClamped(y: number, m: number, d: number, deltaMonths: number) {
	const total = y * 12 + (m - 1) + deltaMonths;
	const ny = Math.floor(total / 12);
	const nm = total - ny * 12 + 1; // 1-12
	return { y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) };
}

/** Y/M/D difference between two instants, read in wall-clock components of `tz`. */
export function ymdDiff(from: Date, to: Date, tz: string) {
	const a = wallClock(from, tz);
	const b = wallClock(to, tz);
	const aT = a.hh * 3600 + a.mm * 60 + a.ss;
	const bT = b.hh * 3600 + b.mm * 60 + b.ss;

	// Find the largest whole-month offset from `a` whose clamped calendar
	// date does not exceed `b`'s calendar date (end-of-month clamping is
	// what makes "Jan 31 + 1 month" land on Feb 28/29 rather than overshoot
	// into March).
	let totalMonths = (b.y - a.y) * 12 + (b.m - a.m);
	let cand = addMonthsClamped(a.y, a.m, a.d, totalMonths);
	const cmp = (c: { y: number; m: number; d: number }) => c.y - b.y || c.m - b.m || c.d - b.d;
	while (cmp(cand) > 0) {
		totalMonths -= 1;
		cand = addMonthsClamped(a.y, a.m, a.d, totalMonths);
	}

	let days = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(cand.y, cand.m - 1, cand.d)) / 86_400_000);
	// `to`'s time-of-day is earlier than `from`'s, so the final day hasn't
	// fully elapsed yet (e.g. same calendar date but before the anchor's
	// hour:minute:second) — borrow one day for that incomplete day. If that
	// pushes days negative (the calendar dates were adjacent, e.g. an exact
	// day earlier in the month), re-borrow one more month from `cand` and
	// reapply the same "-1" for the still-incomplete day against the new,
	// earlier `cand`. The initial `while` above only ever backs off by at
	// most one month, since `addMonthsClamped` can only overshoot `b` by
	// less than a full month's length (clamping lands within the target
	// month), so a single decrement always restores `cand <= b`.
	if (bT < aT) {
		days -= 1;
		if (days < 0) {
			totalMonths -= 1;
			cand = addMonthsClamped(a.y, a.m, a.d, totalMonths);
			days = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(cand.y, cand.m - 1, cand.d)) / 86_400_000) - 1;
		}
	}

	const years = Math.floor(totalMonths / 12);
	const months = totalMonths - years * 12;
	return { years, months, days };
}

/** Raw UTC-millisecond elapsed totals, floored to whole units. */
export function totals(from: Date, to: Date) {
	const ms = to.getTime() - from.getTime();
	return {
		days: Math.floor(ms / 86_400_000),
		hours: Math.floor(ms / 3_600_000),
		minutes: Math.floor(ms / 60_000),
		seconds: Math.floor(ms / 1_000),
	};
}

export type Totals = ReturnType<typeof totals>;

export function formatThousands(n: number) {
	return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// Analogy line formulas — numeric values only (copy lives in the i18n
// dictionaries: src/lib/i18n/{en,es,pt}.ts's `home.analogyMoons` /
// `analogyHeartbeats` / `analogyIss`), matching the mockups' `analogy:[...]`
// array (Contigo Mockups.dc.html / Contigo Prototype.dc.html) formula for
// formula. Originally this file also owned the day-rotating COPY directly
// (a single English `analogies: ((t: Totals) => string)[]` + `analogyIndex`/
// `analogyLine` keyed off day-of-year) — Task 18 (i18n) needed the copy to
// move into the per-language dicts, and a live owner request during that
// same task ("rotate every 20 SECONDS instead of once a day, so it's nice
// to watch") replaced the day-of-year rotation with the tick-based one
// below, so both the old copy-producing exports and the day-of-year index
// are gone rather than kept alongside the new ones as dead code.
export interface AnalogyNumbers {
	moons: number;
	heartbeatMillions: number;
	issOrbits: number;
	/** Earth's own orbital speed, ~29.8 km/s — distance the two of you have
	 *  jointly traveled around the Sun since `since`, in millions of km. */
	sunTripMillionKm: number;
	/** Voyager 1's heliocentric recession speed, ~17 km/s (the fastest
	 *  human-made object still outbound) — how much farther it's drifted
	 *  into interstellar space in the same elapsed time, in millions of km. */
	voyagerMillionKm: number;
	/** Whole days elapsed, reframed as "sunrises witnessed" — same magnitude
	 *  as the counter card's own DAYS tile (`totals().days`), rounded here
	 *  instead of floored since this is a standalone line, not required to
	 *  match that tile digit-for-digit. */
	sunrises: number;
}

/** The analogies' rounded magnitudes for a given elapsed-time total —
 *  formatting (thousands separators, locale copy) is the caller's job. */
export function analogyNumbers(t: Totals): AnalogyNumbers {
	return {
		moons: Math.round(t.seconds / 86400 / 29.53),
		heartbeatMillions: Math.round((t.seconds * 70) / 60 / 1e6),
		issOrbits: Math.round(t.seconds / 60 / 92),
		sunTripMillionKm: Math.round((t.seconds * 29.8) / 1e6),
		voyagerMillionKm: Math.round((t.seconds * 17) / 1e6),
		sunrises: Math.round(t.seconds / 86400),
	};
}

/** Which analogy line is on screen right now, ticking every 15s (owner
 *  request, Task 18 addendum: started at 20s, "nice to watch" — then
 *  shortened to 15s once a 4th/5th/6th line made the rotation richer).
 *  `count` is the caller's current number of analogy lines (CounterCard.svelte
 *  passes its own `analogyLines.length` rather than this hardcoding a
 *  number that has already changed once and will likely change again).
 *  Deliberately takes NO timezone: flooring the shared absolute epoch-ms
 *  `now` (Home.svelte's one 1Hz ticker, passed down as a prop — see
 *  CounterCard's own header comment) by a fixed window is already the same
 *  instant for both partners' devices regardless of either one's local tz,
 *  which is exactly the "both devices show the same line at the same
 *  moment" property the old day-of-year version got by staying inside one
 *  calendar day in the anchor tz — this gets it more simply, for free,
 *  from using an absolute instant instead of a wall-clock date at all. */
export function analogyTickIndex(now: Date, count = 3): number {
	return Math.floor(now.getTime() / 15_000) % count;
}

/**
 * Next occurrence (today counts, else next year) of a `YYYY-MM-DD` date's
 * month/day at midnight in `tz` — the year in `dateStr` is ignored (this is
 * for annually-recurring dates: birthdays, the "her birthday"/"his
 * birthday" opens-on shortcut in src/components/letters/Compose.svelte and
 * the matching empty-state sentence in Letters.svelte, both of which need
 * the same "when is the next one" answer and previously each computed it
 * independently).
 */
export function nextAnnualOccurrence(dateStr: string, now: Date, tz: string): Date {
	const [, mm, dd] = dateStr.split('-').map(Number);
	const y = wallClock(now, tz).y;
	let candidate = zonedInstant(y, mm, dd, 0, 0, 0, tz);
	if (candidate.getTime() <= now.getTime()) {
		candidate = zonedInstant(y + 1, mm, dd, 0, 0, 0, tz);
	}
	return candidate;
}

// ---------------------------------------------------------------------
// Birthday / anniversary celebration mode (Task 19). Both modes are
// derived state, not a stored flag: every render re-asks "is today the
// day?" from the same `birthday: string` ('YYYY-MM-DD', SafePartner) /
// `anniversary: string` ('MM-DD', SafeCouple) fields the rest of the app
// already reads, which is why `monthDay()` below accepts either shape
// (it just keeps the last two dash-separated components).
// ---------------------------------------------------------------------

/** Trailing (month, day) from either 'YYYY-MM-DD' (birthday) or 'MM-DD'
 *  (couple.anniversary) — the two annually-recurring date shapes already
 *  in use elsewhere (nextAnnualOccurrence's own `[, mm, dd]` destructure
 *  vs CountdownCards' `[am, ad]`), unified here into one parser. */
function monthDay(dateStr: string): [number, number] {
	const parts = dateStr.split('-').map(Number);
	return [parts[parts.length - 2], parts[parts.length - 1]];
}

/** True when `dateStr`'s month/day matches `now`'s wall-clock date in `tz`
 *  (the year in `dateStr`, if any, is ignored — same "annually recurring"
 *  reading as nextAnnualOccurrence). For an annually-recurring date string
 *  ('YYYY-MM-DD' birthdays, 'MM-DD' couple.anniversary) — NOT for a full
 *  ISO instant (e.g. a letter's `opensAt`); see isSameDate for that. */
export function isMonthDayToday(dateStr: string, tz: string, now: Date): boolean {
	const [mm, dd] = monthDay(dateStr);
	const w = wallClock(now, tz);
	return w.m === mm && w.d === dd;
}

/** True when two absolute instants fall on the same calendar date in `tz`
 *  (full year/month/day, unlike isMonthDayToday's deliberately
 *  year-agnostic match) — e.g. "does this letter's opensAt land on
 *  today". */
export function isSameDate(a: Date, b: Date, tz: string): boolean {
	const wa = wallClock(a, tz);
	const wb = wallClock(b, tz);
	return wa.y === wb.y && wa.m === wb.m && wa.d === wb.d;
}

/**
 * The partner (if any) whose birthday is today — checked in THAT
 * partner's own tz (README §Interactions "Birthday mode": "on a partner's
 * birthday", read here as the celebrant's own clock, not the couple's
 * shared anchor tz — a birthday is a personal date, and the two partners
 * can be in different timezones). If both partners' birthdays somehow
 * land on today in their own tz (e.g. an actual shared birthday), the
 * first match in `partners` wins — not a case the design brief anticipates
 * (it only calls out the birthday/anniversary overlap, not birthday/
 * birthday), so no further tie-break is implemented.
 */
export function findBirthdayCelebrant<P extends { birthday: string; tz: string }>(
	partners: readonly P[],
	now: Date,
): P | null {
	return partners.find((p) => isMonthDayToday(p.birthday, p.tz, now)) ?? null;
}

/** Full years elapsed since `togetherSinceUtc`, read in `tz` — "N years
 *  today" when called on the anniversary date itself (couple.anniversary
 *  is exactly togetherSinceUtc's own month/day, so the two always agree
 *  in the anchor tz), matching CountdownCards' own `nextN` on that same
 *  day. Kept as its own small export (rather than reused from
 *  CountdownCards, which has no exported function to reuse) since
 *  Celebration.svelte needs just the "years so far" half of that
 *  countdown-card math, not the "days until next" half. */
export function anniversaryYearsToday(togetherSinceUtc: string, tz: string, now: Date): number {
	const sinceYear = wallClock(new Date(togetherSinceUtc), tz).y;
	const nowYear = wallClock(now, tz).y;
	return nowYear - sinceYear;
}

/** The age a partner turns today, read in their own tz — call only once
 *  `isMonthDayToday(partner.birthday, partner.tz, now)` is true (this
 *  doesn't itself check the date; it just reads the birth year out of the
 *  'YYYY-MM-DD' string and subtracts it from the current year). */
export function ageOnBirthday(birthday: string, tz: string, now: Date): number {
	const birthYear = Number(birthday.split('-')[0]);
	return wallClock(now, tz).y - birthYear;
}

// ---------------------------------------------------------------------
// Current instant, overridable for screenshots/demos ONLY.
// `CONTIGO_FAKE_NOW` (ISO datetime) freezes the server clock so the
// README capture script (scripts/screenshots/, added alongside this) can
// force birthday / anniversary mode. Ignored in production. The capture
// script MUST also freeze the browser clock (Playwright setFixedTime) to
// the same instant, or hydration of Celebration.svelte will undo the SSR
// mode. Note `.env` values don't reach `process.env` here — the var must
// be exported at the OS level or passed as `env:` to the spawned
// `astro dev`. The `typeof process` guard matters: this file also runs in
// the browser (Celebration.svelte), where `process` is undefined — there
// the client's clock (or Playwright's fixed clock) is the source of truth.
// ---------------------------------------------------------------------
export function now(): Date {
	if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') {
		const fake = process.env.CONTIGO_FAKE_NOW;
		if (fake) {
			const d = new Date(fake);
			if (!Number.isNaN(d.getTime())) return d;
		}
	}
	return new Date();
}
