// Playlist for the home dashboard's memory showcase
// (src/components/home/Showcase.svelte): which memories it cycles through,
// and in what order. Pure — the calendar date and the random source are
// passed in — so the ordering rules are testable without a clock or a DOM.

/** The only fields the ordering needs; the API's full memory item
 *  satisfies it structurally. */
export interface ShowcaseSource {
	id: number;
	/** YYYY-MM-DD wall-clock date. */
	takenOn: string;
}

export interface ShowcaseEntry<T extends ShowcaseSource> {
	memory: T;
	/** Taken on today's month and day in an earlier year. */
	onThisDay: boolean;
}

/**
 * "On this day" memories lead (most recent year first), then every other
 * memory in random order. A photo taken today — this year — is not an
 * anniversary of anything yet, so it goes with the shuffled rest.
 */
export function buildShowcase<T extends ShowcaseSource>(
	memories: readonly T[],
	today: { y: number; m: number; d: number },
	rand: () => number = Math.random,
): ShowcaseEntry<T>[] {
	const onThisDay: T[] = [];
	const rest: T[] = [];
	for (const memory of memories) {
		const [y, m, d] = memory.takenOn.split('-').map(Number);
		if (m === today.m && d === today.d && y < today.y) onThisDay.push(memory);
		else rest.push(memory);
	}
	onThisDay.sort((a, b) => (a.takenOn < b.takenOn ? 1 : a.takenOn > b.takenOn ? -1 : 0));

	// Fisher-Yates.
	for (let i = rest.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[rest[i], rest[j]] = [rest[j], rest[i]];
	}

	return [
		...onThisDay.map((memory) => ({ memory, onThisDay: true })),
		...rest.map((memory) => ({ memory, onThisDay: false })),
	];
}
