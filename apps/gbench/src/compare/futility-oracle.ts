// The pairwise oracle of the futility rule (sequential-testing §2.5, #D18): the stats review's simulation, sim.js,
// ported whole. Conversations of K cases of R pairs, each pair's p drawn from −1, 0, 1 around an effect; the waves of the
// spec's model (wave 0 the first pair of each conversation's first case, then 3 · 2 · 2 conversations); its own search,
// written apart from futility.ts, so the two are held to each other. A test helper: nothing of the product imports it.
import { intervalOf, mean } from "./intervals";

/** A win rate's variance widened as the verdict widens it. */
const WIDER = 0.2;

/** A seeded generator, the simulation's own: the same seed draws the same rounds. */
export function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

const gaussOf = (random: () => number) =>
	Math.sqrt(-2 * Math.log(random() + 1e-300)) *
	Math.cos(2 * Math.PI * random());

/** One pair's p: 0 with chance `tied`; else +1 more often than −1 by `effect`. */
function pairOf(random: () => number, tied: number, effect: number): number {
	const up = Math.min(1 - tied, Math.max(0, (1 - tied + effect) / 2));
	const down = 1 - tied - up;
	const draw = random();
	return draw < up ? 1 : draw < up + down ? -1 : 0;
}

type Box = [number, number][];
type Spread = [number, number] | undefined;

/** The verdict's "better" on a full completion: enough conversations, low above 0, the mean outside the A/A spread. */
function oracleIsBetter(
	values: readonly number[],
	confidence: number,
	least: number,
	spread: Spread,
): boolean {
	if (values.length < least) return false;
	const { value, low } = intervalOf(values, 1, confidence, WIDER);
	const isInside = spread && value >= spread[0] && value <= spread[1];
	return low > 0 && !isInside;
}

const clipped = (box: Box, theta: number) =>
	box.map(([lo, hi]) => Math.min(hi, Math.max(lo, theta)));

/** sim.js maxLow: the best low over the box with its mean outside the spread, searched by segments and ternary. */
export function oracleMaxLow(
	box: Box,
	confidence: number,
	least: number,
	spread: Spread,
): number {
	if (box.length < least) return Number.NEGATIVE_INFINITY;
	const lowAt = (theta: number) =>
		intervalOf(clipped(box, theta), 1, confidence, WIDER).low;
	const meanAt = (theta: number) => mean(clipped(box, theta));
	const breakpoints = [...new Set(box.flat())].sort((a, b) => a - b);
	const first = breakpoints[0] as number;
	const last = breakpoints[breakpoints.length - 1] as number;
	const isAllowed = (theta: number) =>
		!spread ||
		meanAt(theta) <= spread[0] + 1e-12 ||
		meanAt(theta) >= spread[1] - 1e-12;
	const cross = (target: number) => {
		let [a, b] = [first, last];
		if (meanAt(b) < target) return Number.POSITIVE_INFINITY;
		if (meanAt(a) >= target) return a;
		for (let step = 0; step < 100; step++) {
			const c = (a + b) / 2;
			if (meanAt(c) >= target) b = c;
			else a = c;
		}
		return b;
	};
	const cuts = spread
		? [cross(spread[0]), cross(spread[1])].filter(Number.isFinite)
		: [];
	const points = [...new Set([...breakpoints, ...cuts])].sort((a, b) => a - b);
	let best = Number.NEGATIVE_INFINITY;
	const consider = (theta: number) => {
		if (isAllowed(theta)) best = Math.max(best, lowAt(theta));
	};
	for (const point of points) consider(point);
	for (let at = 0; at + 1 < points.length; at++) {
		let [a, b] = [points[at] as number, points[at + 1] as number];
		if (!isAllowed((a + b) / 2)) continue;
		for (let step = 0; step < 200 && b - a > 1e-12; step++) {
			const [one, other] = [a + (b - a) / 3, b - (b - a) / 3];
			if (lowAt(one) < lowAt(other)) a = one;
			else b = other;
		}
		consider((a + b) / 2);
	}
	return best;
}

/** What one simulated round sets. */
interface RoundOptions {
	conversations?: number;
	casesEach?: number;
	pairsEach?: number;
	/** Conversations by wave from wave 1. */
	waves?: number[][];
	tied?: number;
	effect?: number;
	/** How much each conversation's effect strays, as a standard deviation. */
	tau?: number;
	confidence?: number;
	least: number;
	hasSpread?: boolean;
}

/** One look after a wave: each pair's p, null while not judged, by conversation, case, pair. */
interface RoundLook {
	wave: number;
	judged: (number | null)[][][];
	box: Box;
	maxLow: number;
}

/** sim.js simulateOnce: a round drawn whole, the looks after each wave but the last, and what the full round reads. */
export function simulateRound(
	random: () => number,
	{
		conversations = 7,
		casesEach = 3,
		pairsEach = 3,
		waves = [
			[0, 1, 2],
			[3, 4],
			[5, 6],
		],
		tied = 0.5,
		effect = 0,
		tau = 0,
		confidence = 0.95,
		least,
		hasSpread = true,
	}: RoundOptions,
) {
	const shifts = Array.from(
		{ length: conversations },
		() => tau * gaussOf(random),
	);
	// the A/A spread: the original against itself on its own replays, no effect, clamped as a win rate is
	let spread: Spread;
	if (hasSpread) {
		const itself = Array.from({ length: conversations }, () =>
			mean(
				Array.from({ length: casesEach }, () =>
					mean(
						Array.from({ length: pairsEach }, () => pairOf(random, tied, 0)),
					),
				),
			),
		);
		const { low, high } = intervalOf(itself, 1, 0.95, WIDER);
		spread = [Math.max(-1, low), Math.min(1, high)];
	}
	const pairs = shifts.map((shift) =>
		Array.from({ length: casesEach }, () =>
			Array.from({ length: pairsEach }, () =>
				pairOf(random, tied, effect + shift),
			),
		),
	);
	const final = pairs.map((cases) => mean(cases.map(mean)));
	const isBetter = oracleIsBetter(final, confidence, least, spread);
	const judged = pairs.map((cases) =>
		cases.map((each) => each.map(() => false)),
	);
	for (const cases of judged) (cases[0] as boolean[])[0] = true;
	const boxOf = (): Box =>
		judged.map((cases, i) => {
			let [lo, hi] = [0, 0];
			cases.forEach((each, c) => {
				let [sum, unknown] = [0, 0];
				each.forEach((isJudged, r) => {
					if (isJudged) sum += pairs[i]?.[c]?.[r] ?? 0;
					else unknown++;
				});
				lo += (sum - unknown) / pairsEach;
				hi += (sum + unknown) / pairsEach;
			});
			return [lo / casesEach, hi / casesEach];
		});
	const looks: RoundLook[] = [];
	for (let wave = 0; wave < waves.length + 1; wave++) {
		if (wave > 0)
			for (const i of waves[wave - 1] ?? [])
				for (const each of judged[i] ?? []) each.fill(true);
		if (wave === waves.length) break;
		const box = boxOf();
		looks.push({
			wave,
			judged: judged.map((cases, i) =>
				cases.map((each, c) =>
					each.map((isJudged, r) =>
						isJudged ? (pairs[i]?.[c]?.[r] ?? 0) : null,
					),
				),
			),
			box,
			maxLow: oracleMaxLow(box, confidence, least, spread),
		});
	}
	return { looks, final, isBetter, spread, pairsEach };
}
