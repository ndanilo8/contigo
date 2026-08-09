// Task 18 — dictionary shape parity. `es.ts`/`pt.ts` already declare
// `satisfies typeof en`, so a missing/extra/mistyped key is a *compile*
// error — this test is the runtime companion: it walks the actual object
// trees so a bug in the `satisfies` reasoning (e.g. an `any`-typed escape
// hatch someone adds later) can't silently ship a dictionary that's
// structurally different at runtime. Function-valued leaves are compared
// by identity of "is this key a function", not by output — the three
// languages legitimately produce different strings from the same params.
import { afterEach, describe, it, expect } from 'vitest';
import { en } from './en';
import { es } from './es';
import { pt } from './pt';
import { getDict, LANGUAGE_NAMES, LANGUAGES, setLang, t, withLang, type Lang } from './index';

/** Sorted dotted-path list of every leaf key in a nested dict object. */
function leafPaths(obj: unknown, prefix = ''): string[] {
	if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return [prefix];
	const paths: string[] = [];
	for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
		const path = prefix ? `${prefix}.${k}` : k;
		if (typeof v === 'function' || typeof v !== 'object' || v === null || Array.isArray(v)) {
			paths.push(path);
		} else {
			paths.push(...leafPaths(v, path));
		}
	}
	return paths.sort();
}

/** Sorted list of every leaf's JS `typeof` (so a string-in-en vs
 *  function-in-es drift — a parameterized message added in one language but
 *  not the other — fails here, not just as a silent shape mismatch). */
function leafKinds(obj: unknown, prefix = ''): Record<string, string> {
	if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return { [prefix]: typeof obj };
	let out: Record<string, string> = {};
	for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
		const path = prefix ? `${prefix}.${k}` : k;
		if (typeof v === 'function' || typeof v !== 'object' || v === null || Array.isArray(v)) {
			out[path] = typeof v;
		} else {
			out = { ...out, ...leafKinds(v, path) };
		}
	}
	return out;
}

describe('i18n dictionary parity', () => {
	it('en/es/pt expose exactly the same set of dotted keys', () => {
		const enPaths = leafPaths(en);
		expect(enPaths.length).toBeGreaterThan(50); // sanity floor — catches an accidentally-gutted dict
		expect(leafPaths(es)).toEqual(enPaths);
		expect(leafPaths(pt)).toEqual(enPaths);
	});

	it('en/es/pt agree on which keys are functions (parameterized) vs strings', () => {
		const enKinds = leafKinds(en);
		expect(leafKinds(es)).toEqual(enKinds);
		expect(leafKinds(pt)).toEqual(enKinds);
	});

	it('months/monthsFull arrays are all length 12', () => {
		for (const dict of [en, es, pt]) {
			expect(dict.months).toHaveLength(12);
			expect(dict.memories.monthsFull).toHaveLength(12);
		}
	});
});

describe('getDict', () => {
	it('resolves each Lang to its own dictionary', () => {
		expect(getDict('en')).toBe(en);
		expect(getDict('es')).toBe(es);
		expect(getDict('pt')).toBe(pt);
	});

	it('falls back to English for an unrecognized value', () => {
		// @ts-expect-error deliberately passing a non-Lang to exercise the defensive fallback
		expect(getDict('fr')).toBe(en);
	});
});

describe('LANGUAGE_NAMES / LANGUAGES', () => {
	it('lists all three languages by their own native name', () => {
		expect(LANGUAGES).toEqual(['en', 'es', 'pt']);
		expect(LANGUAGE_NAMES).toEqual({ en: 'English', es: 'Español', pt: 'Português' });
	});
});

describe('never-translated strings', () => {
	it('"contigo desde" is identical across all three dicts', () => {
		expect(en.home.sinceLabel({ date: 'x' })).toBe('contigo desde · x');
		expect(es.home.sinceLabel({ date: 'x' })).toBe('contigo desde · x');
		expect(pt.home.sinceLabel({ date: 'x' })).toBe('contigo desde · x');
	});

	it('the gendered welcome greeting is identical (bienvenido/bienvenida) across all three dicts', () => {
		for (const dict of [en, es, pt]) {
			expect(dict.login.welcomeGreeting({ name: 'Noah', gender: 'm' })).toBe('bienvenido, Noah');
			expect(dict.login.welcomeGreeting({ name: 'Aria', gender: 'f' })).toBe('bienvenida, Aria');
		}
	});

	it('the brand name "CONTIGO" is identical across all three dicts', () => {
		expect(en.brand.name).toBe('CONTIGO');
		expect(es.brand.name).toBe('CONTIGO');
		expect(pt.brand.name).toBe('CONTIGO');
	});
});

// Regression coverage for the language-switch bug: `t` used to be a plain
// reassignable `let` binding, which had two failure modes fixed together
// here — (1) a reference captured before a LATER setLang() call kept
// pointing at the OLD dictionary object (reassigning `t` doesn't mutate
// anything a prior read already captured), and (2) on the server, that
// same module-level binding was shared mutable state across every
// concurrent request in the Node process, so one partner's `lang` could
// leak into another's response. `t` is now a `Proxy` that resolves fresh
// on every property read, backed by an `AsyncLocalStorage` per-request
// store on the server (see index.ts's header comment for the full
// rationale) — these tests exercise both fixes directly.
describe('t / setLang: live-updating reference (not a snapshot)', () => {
	afterEach(() => {
		// setLang() mutates ambient state (an AsyncLocalStorage entry under
		// Vitest's `import.meta.env.SSR === true`) that would otherwise leak
		// into later tests in this file — reset it every time.
		setLang('en');
	});

	it('a reference captured BEFORE a later setLang() call still resolves the new language', () => {
		setLang('en');
		const ref = t; // captured while `t` reads English
		expect(ref.nav.home).toBe(en.nav.home);

		setLang('es'); // no re-import, no reassignment visible to `ref` — same Proxy object
		expect(ref).toBe(t); // `t` itself is never reassigned; it's the same Proxy identity
		expect(ref.nav.home).toBe(es.nav.home); // yet the read now reflects the new language
	});

	it('setLang() updates every nested path, not just a shallow top-level snapshot', () => {
		setLang('pt');
		expect(t.nav.home).toBe(pt.nav.home);
		expect(t.months[0]).toBe(pt.months[0]);
		expect(t.home.sinceLabel({ date: 'x' })).toBe(pt.home.sinceLabel({ date: 'x' }));
	});
});

describe('withLang(): per-request isolation on the server', () => {
	it('two "requests" with different languages in flight at once never see each other’s language', async () => {
		// Each callback awaits mid-flight — the same shape as a real SSR
		// render awaiting DB/async work between src/middleware.ts calling
		// withLang() and the page finishing rendering. Before the
		// AsyncLocalStorage-backed fix, this interleaving was exactly the
		// window where one request's `setLang()` could stomp another's.
		async function renderAs(lang: Lang): Promise<string> {
			return withLang(lang, async () => {
				await new Promise((resolve) => setTimeout(resolve, 0));
				return t.nav.home;
			});
		}

		const [esHome, enHome] = await Promise.all([renderAs('es'), renderAs('en')]);
		expect(esHome).toBe(es.nav.home);
		expect(enHome).toBe(en.nav.home);
	});

	it('many concurrent, differently-timed requests each resolve their own language', async () => {
		const langs: Lang[] = ['en', 'es', 'pt', 'es', 'en', 'pt', 'en', 'es', 'pt'];
		const outcomes = await Promise.all(
			langs.map((lang) =>
				withLang(lang, async () => {
					await new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
					return { lang, home: t.nav.home, months0: t.months[0] };
				}),
			),
		);
		for (const { lang, home, months0 } of outcomes) {
			expect(home).toBe(getDict(lang).nav.home);
			expect(months0).toBe(getDict(lang).months[0]);
		}
	});

	it('a withLang() scope does not leak its language to code outside it', async () => {
		setLang('en');
		await withLang('es', async () => {
			expect(t.nav.home).toBe(es.nav.home);
		});
		// Back outside withLang()'s callback: the setLang('en') from before
		// (not the 'es' scope) is what's ambient again.
		expect(t.nav.home).toBe(en.nav.home);
	});
});
