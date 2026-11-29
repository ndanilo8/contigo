import { describe, expect, it } from 'vitest';
import { buildShowcase } from './showcase';

const TODAY = { y: 2026, m: 11, d: 29 };
const mem = (id: number, takenOn: string) => ({ id, takenOn });

/** Deterministic stand-in for Math.random. */
function seeded(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s * 1664525 + 1013904223) % 4294967296;
		return s / 4294967296;
	};
}

describe('buildShowcase', () => {
	it('returns nothing for no memories', () => {
		expect(buildShowcase([], TODAY)).toEqual([]);
	});

	it('leads with on-this-day memories, most recent year first, then the rest', () => {
		const list = [mem(1, '2026-07-04'), mem(2, '2023-11-29'), mem(3, '2025-03-10'), mem(4, '2024-11-29')];
		const out = buildShowcase(list, TODAY, seeded(1));
		expect(out.slice(0, 2).map((e) => [e.memory.id, e.onThisDay])).toEqual([
			[4, true],
			[2, true],
		]);
		expect(
			out
				.slice(2)
				.map((e) => e.memory.id)
				.sort(),
		).toEqual([1, 3]);
		expect(out.slice(2).every((e) => !e.onThisDay)).toBe(true);
	});

	it('does not count a photo taken today, this year, as on-this-day', () => {
		const out = buildShowcase([mem(1, '2026-11-29')], TODAY);
		expect(out).toEqual([{ memory: mem(1, '2026-11-29'), onThisDay: false }]);
	});

	it('matches on month AND day, not either alone', () => {
		const out = buildShowcase([mem(1, '2024-11-28'), mem(2, '2024-10-29')], TODAY, seeded(2));
		expect(out.every((e) => !e.onThisDay)).toBe(true);
	});

	it('includes every memory exactly once and leaves the input untouched', () => {
		const list = Array.from({ length: 25 }, (_, i) => mem(i + 1, `2025-01-${String((i % 28) + 1).padStart(2, '0')}`));
		const before = list.map((m) => m.id);
		const out = buildShowcase(list, TODAY, seeded(7));
		expect(out.map((e) => e.memory.id).sort((a, b) => a - b)).toEqual(before);
		expect(list.map((m) => m.id)).toEqual(before);
	});

	it('actually shuffles the non-anniversary memories', () => {
		const list = Array.from({ length: 12 }, (_, i) => mem(i + 1, '2025-01-01'));
		const a = buildShowcase(list, TODAY, seeded(1)).map((e) => e.memory.id);
		const b = buildShowcase(list, TODAY, seeded(99)).map((e) => e.memory.id);
		expect(a).not.toEqual(b);
		expect(a).not.toEqual(list.map((m) => m.id));
	});
});
