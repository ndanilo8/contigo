// Pure geo math for the Home dashboard's globe (Task 11). Ported verbatim
// from design_handoff_contigo/Contigo Prototype.dc.html's `drawGlobe()`
// (Component class, lines ~273-322) — same projection, same great-circle
// sampling/clearance/heart-spacing constants, same avatar-node crop math.
// Kept here (not inline in Globe.svelte) so the arithmetic is unit-testable
// without mounting a component, and so Globe.svelte only has to turn
// already-computed numbers into markup.
//
// One faithful-port note: the prototype's distance LABEL is a static
// string baked into its own HTML — it is never actually computed from
// A/B. Task 11 asks for it to be computed instead (so it works for any
// couple's coordinates, not just the seeded city pair) via
// `geo.geoDistance(...) * 6371`, which is what `distanceKm` below does.
// For the seeded coordinates this yields the value asserted in
// globe.test.ts — a spherical figure that can sit a km or two off an
// online (ellipsoidal/WGS84) distance calculator's answer, since d3 uses
// a spherical haversine over a 6371 km sphere. Both are "the great-circle
// distance"; the 0.03% difference is a radius-model artifact, not a bug.
import { geoOrthographic, geoPath, geoInterpolate, geoDistance, geoGraticule10, geoContains } from 'd3-geo';
import type { ExtendedFeature, ExtendedFeatureCollection } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Role, SafePartner } from './safe';
import { formatThousands } from './dates';

// Vendored via `curl` from world-atlas@2 (README §Assets convention: static
// data ships in the client bundle rather than being fetched at runtime —
// see Globe.svelte for the bundle-size note). One file, not two:
// world-atlas's countries-110m.json already carries an `objects.land`
// alongside `objects.countries` (the same land mass, just without the
// per-country borders) — a separate land-110m.json would only duplicate
// it, so there's nothing to gain from vendoring both.
//
// Typed `any` here rather than `topojson-specification`'s `Topology`:
// that package isn't directly resolvable through this project's own
// dependency graph under pnpm's strict node_modules (it's only reachable
// transitively, through @types/topojson-client's *own* nested
// resolution — which is exactly how `feature()`'s parameter types below
// still resolve correctly even though this file can't `import` that
// module by name itself). The `feature()` call results are cast to
// `ExtendedFeature`/`ExtendedFeatureCollection` (from 'd3-geo', a direct
// dependency) immediately below instead, which is all this module
// actually needs downstream.
import countriesTopoJson from '../assets/geo/countries-110m.json';
const countriesTopology: any = countriesTopoJson;

export const HEART_PATH =
	'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';

// Decoding the topology doesn't depend on the projection (width/height/
// partner coords) at all — only the *paths* below do. Hoisted to module
// scope so `computeGlobe` (run on every resize) only redoes the
// projection-dependent work, not this.
const land = feature(countriesTopology, countriesTopology.objects.land) as unknown as ExtendedFeatureCollection;
const allCountries = (
	feature(countriesTopology, countriesTopology.objects.countries) as unknown as ExtendedFeatureCollection
).features;
const graticule = geoGraticule10();

// Small offsets (~11km at the equator) tried around a point that landed
// in no country polygon at all — e.g. a coastal city whose exact [lng,
// lat] sits just outside the (simplified, 110m-resolution) border. Order
// doesn't matter; this is a last-resort nudge, not a real geocoder.
const EPSILON_DEG = 0.1;
const EPSILON_OFFSETS: [number, number][] = [
	[EPSILON_DEG, 0],
	[-EPSILON_DEG, 0],
	[0, EPSILON_DEG],
	[0, -EPSILON_DEG],
];

/** Finds the (110m-resolution) country polygon containing `point`, trying
 * a small epsilon ring around it if the exact point misses every
 * polygon (coastal/precision edge cases). Returns undefined — never
 * throws — if nothing is found, so a partner living somewhere the
 * simplified topology can't resolve just doesn't get a highlight rather
 * than crashing the globe. */
function countryContaining(point: [number, number]): ExtendedFeature | undefined {
	const hit = allCountries.find((f) => geoContains(f, point));
	if (hit) return hit;
	for (const [dx, dy] of EPSILON_OFFSETS) {
		const nudged: [number, number] = [point[0] + dx, point[1] + dy];
		const near = allCountries.find((f) => geoContains(f, nudged));
		if (near) return near;
	}
	return undefined;
}

// Data-driven replacement for the prototype's hardcoded home-country id
// pair: looks up whichever country each partner's own coordinates fall
// in, so the rose-bordered highlight is correct for any couple, not just
// the design handoff's own sample couple. Both partners landing in
// the same country highlights it once (Set, keyed by topology id).
function homeCountriesFor(A: [number, number], B: [number, number]): ExtendedFeature[] {
	const seen = new Set<string>();
	const result: ExtendedFeature[] = [];
	for (const p of [A, B]) {
		const f = countryContaining(p);
		if (f && typeof f.id === 'string' && !seen.has(f.id)) {
			seen.add(f.id);
			result.push(f);
		}
	}
	return result;
}

// computeGlobe runs on every resize with the same partner coords most of
// the time — memoize the (cheap but non-trivial: ~177 polygons × up to 2
// points × up to 5 geoContains tries each) lookup keyed on the coord
// pair so a resize doesn't redo it.
let homeCache: { key: string; homes: ExtendedFeature[] } | null = null;
function memoizedHomeCountries(A: [number, number], B: [number, number]): ExtendedFeature[] {
	const key = `${A[0]},${A[1]}|${B[0]},${B[1]}`;
	if (homeCache && homeCache.key === key) return homeCache.homes;
	const homes = homeCountriesFor(A, B);
	homeCache = { key, homes };
	return homes;
}

const RING_RADIUS = 15;
// clearance = ring radius(15) + the ring circles' own radius offset(3.5) +
// a 9px gap, each side — drawGlobe()'s literal `clear=15+3.5+9`.
const CLEARANCE_PX = RING_RADIUS + 3.5 + 9;
const HEART_SCALE = 0.2;
const HEART_SPACING_PX = 20;
const ARC_SAMPLES = 200;
const EARTH_RADIUS_KM = 6371;
// geoDistance is in radians; drawGlobe()'s literal `vis` cutoff (~π/2 —
// one quarter-circumference — is the visible-hemisphere boundary around
// the projection's rotation center).
const VISIBLE_RADIANS = 1.5707;

const AVATAR_FOCAL: Record<Role, [number, number]> = {
	// object-position equivalents — README §Assets: "his: object-position
	// 30% 32%; hers: 50% 30%" — same fx/fy drawGlobe()'s node(...) passes.
	him: [0.3, 0.32],
	her: [0.5, 0.3],
};

export interface GlobeHeart {
	cx: number;
	cy: number;
	/** translate(-12*scale, -12*scale) applied on both axes, per drawGlobe(). */
	innerOffset: number;
	scale: number;
	/** 0, 1, 2, … — multiply by --motion-heartwave-stagger for the delay. */
	delayIndex: number;
}

export interface GlobeNode {
	role: Role;
	cx: number;
	cy: number;
	r: number;
	imgHref: string;
	imgX: number;
	imgY: number;
	imgSize: number;
	clipId: string;
}

export interface GlobeLabel {
	x: number;
	y: number;
	angleDeg: number;
	text: string;
}

export interface GlobeModel {
	width: number;
	height: number;
	landPath: string;
	homePaths: string[];
	graticulePath: string;
	hearts: GlobeHeart[];
	nodes: GlobeNode[];
	label: GlobeLabel;
	/** Raw great-circle distance in km — also exposed for the a11y text alt. */
	distanceKm: number;
}

/**
 * Computes every number Globe.svelte needs to render — projection paths,
 * heart positions, avatar node crops, and the rotated distance label — for
 * a given pair of partners and container size. Pure function: same inputs,
 * same output, so it's cheap to re-run on every resize and to unit-test.
 */
export function computeGlobe(
	partners: SafePartner[],
	avatarUrls: Partial<Record<Role, string>> | undefined,
	width: number,
	height: number,
): GlobeModel {
	const him = partners.find((p) => p.role === 'him');
	const her = partners.find((p) => p.role === 'her');
	if (!him || !her) {
		throw new Error('Globe requires both a "him" and a "her" partner');
	}

	// d3-geo coordinates are [lng, lat] — drawGlobe()'s own A/B literals
	// (lng first, lat second) confirm the order matches SafePartner's
	// [lng, lat] fields exactly (no swap needed).
	const A: [number, number] = [him.lng, him.lat];
	const B: [number, number] = [her.lng, her.lat];
	const interp = geoInterpolate(A, B);
	const mid = interp(0.5);

	const proj = geoOrthographic()
		.rotate([-mid[0], -mid[1]])
		.clipAngle(90)
		.fitExtent(
			[
				[24, 30],
				[width - 24, height - 86],
			],
			{ type: 'MultiPoint', coordinates: [[-16, 34], [46, 63]] },
		);
	const path = geoPath(proj);
	const vis = (p: [number, number]) => geoDistance(p, mid) < VISIBLE_RADIANS;

	const samples: [number, number][] = [];
	const cum: number[] = [0];
	for (let i = 0; i <= ARC_SAMPLES; i++) {
		const p = interp(i / ARC_SAMPLES) as [number, number];
		if (!vis(p)) continue;
		const c = proj(p);
		if (c) samples.push(c);
	}
	for (let i = 1; i < samples.length; i++) {
		cum.push(cum[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]));
	}

	const pa = proj(A) ?? [width / 2, height / 2];
	const pb = proj(B) ?? [width / 2, height / 2];

	let iS = 0;
	while (iS < samples.length && Math.hypot(samples[iS][0] - pa[0], samples[iS][1] - pa[1]) < CLEARANCE_PX) iS++;
	let iE = samples.length - 1;
	while (iE > 0 && Math.hypot(samples[iE][0] - pb[0], samples[iE][1] - pb[1]) < CLEARANCE_PX) iE--;

	const hearts: GlobeHeart[] = [];
	if (iS < iE) {
		const sS = cum[iS];
		const sE = cum[iE];
		const span = sE - sS;
		const n = Math.max(2, Math.round(span / HEART_SPACING_PX));
		const at = (s: number): [number, number] => {
			let i = 1;
			while (i < cum.length && cum[i] < s) i++;
			if (i >= cum.length) return samples[samples.length - 1];
			const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
			return [
				samples[i - 1][0] + (samples[i][0] - samples[i - 1][0]) * t,
				samples[i - 1][1] + (samples[i][1] - samples[i - 1][1]) * t,
			];
		};
		for (let k = 0; k <= n; k++) {
			const c = at(sS + (span * k) / n);
			hearts.push({ cx: c[0], cy: c[1], innerOffset: -12 * HEART_SCALE, scale: HEART_SCALE, delayIndex: k });
		}
	}

	const node = (role: Role, p: [number, number], imgHref: string): GlobeNode => {
		const c = proj(p) ?? [width / 2, height / 2];
		const [fx, fy] = AVATAR_FOCAL[role];
		const wd = RING_RADIUS * 2.7;
		return {
			role,
			cx: c[0],
			cy: c[1],
			r: RING_RADIUS,
			imgHref,
			imgX: c[0] - wd * fx,
			imgY: c[1] - wd * fy,
			imgSize: wd,
			clipId: `globe-clip-${role}`,
		};
	};

	const mc = proj(mid) ?? [width / 2, height / 2];
	const p1 = proj(interp(0.4) as [number, number]) ?? mc;
	const p2 = proj(interp(0.6) as [number, number]) ?? mc;
	const angleDeg = (Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) * 180) / Math.PI;
	const distanceKm = Math.round(geoDistance(A, B) * EARTH_RADIUS_KM);

	return {
		width,
		height,
		landPath: path(land) ?? '',
		homePaths: memoizedHomeCountries(A, B).map((f) => path(f) ?? ''),
		graticulePath: path(graticule) ?? '',
		hearts,
		nodes: [
			node('him', A, avatarUrls?.him ?? him.avatarUrl),
			node('her', B, avatarUrls?.her ?? her.avatarUrl),
		],
		label: { x: mc[0], y: mc[1], angleDeg, text: `${formatThousands(distanceKm)} KM` },
		distanceKm,
	};
}
