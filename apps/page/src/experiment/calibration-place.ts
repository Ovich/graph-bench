// Where the person is on the Calibration screen (node-replay#D14, the tag's calibration-nav): one criterion per pass, each
// with its own shuffled order of the pairs, so a pair's place says nothing of the last pass; the next question after the
// last of a pass is the next pass's first open pair, then the review of every label. Pure: the screen keeps the place.
import type { CalibrationLabel } from "@graph-bench/contracts";

export interface LabellingPlace {
	screen: "pairs" | "review";
	/** The criterion's index: its pass. */
	criterion: number;
	/** The step in that criterion's order. */
	step: number;
}

/** What the place moves over: the draw's criteria, its pairs' labels, each criterion's order of the pairs. */
export interface LabellingShape {
	criteria: string[];
	pairs: { labels: Record<string, CalibrationLabel> }[];
	orders: Map<string, number[]>;
}

/** A stable shuffle of `count` pairs, seeded by the draw and the criterion. */
export function orderOf(count: number, seed: string): number[] {
	let state = 2166136261;
	for (const char of seed)
		state = Math.imul(state ^ char.charCodeAt(0), 16777619);
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const order = Array.from({ length: count }, (_, at) => at);
	for (let at = count - 1; at > 0; at--) {
		const other = Math.floor(next() * (at + 1));
		[order[at], order[other]] = [order[other] as number, order[at] as number];
	}
	return order;
}

/** Each criterion's order of the draw's pairs. */
export const ordersOf = (
	n: number,
	criteria: readonly string[],
	count: number,
): Map<string, number[]> =>
	new Map(criteria.map((name) => [name, orderOf(count, `${n}:${name}`)]));

const orderOn = (shape: LabellingShape, criterionAt: number) =>
	shape.orders.get(shape.criteria[criterionAt] ?? "") ?? [];

const labelledOn = (shape: LabellingShape, name: string) =>
	shape.pairs.filter((pair) => pair.labels[name]).length;

export const isAllLabelled = (shape: LabellingShape): boolean =>
	shape.criteria.every(
		(name) => labelledOn(shape, name) === shape.pairs.length,
	);

/** The pair shown at a place, by its index in the draw. */
export const pairAt = (
	shape: LabellingShape,
	place: LabellingPlace,
): number | undefined => orderOn(shape, place.criterion)[place.step];

/** A pass opened at its first pair still to label, else its first. */
export function openPass(
	shape: LabellingShape,
	criterionAt: number,
): LabellingPlace {
	const name = shape.criteria[criterionAt] ?? "";
	const step = orderOn(shape, criterionAt).findIndex(
		(at) => !shape.pairs[at]?.labels[name],
	);
	return { screen: "pairs", criterion: criterionAt, step: Math.max(step, 0) };
}

/** Where a fresh visit starts: the first pass with a pair to label, else the review. */
export function firstPlace(shape: LabellingShape): LabellingPlace {
	const open = shape.criteria.findIndex(
		(name) => labelledOn(shape, name) < shape.pairs.length,
	);
	return open >= 0
		? openPass(shape, open)
		: { screen: "review", criterion: 0, step: 0 };
}

/** One pair of one pass, as the review grid opens it. */
export function openOn(
	shape: LabellingShape,
	criterionAt: number,
	pairIndex: number,
): LabellingPlace {
	const step = orderOn(shape, criterionAt).indexOf(pairIndex);
	return { screen: "pairs", criterion: criterionAt, step: Math.max(step, 0) };
}

/** The next question: the next pair of this pass, else the next pass with a pair to label, else the review. */
export function forward(
	shape: LabellingShape,
	place: LabellingPlace,
): LabellingPlace {
	if (place.step < shape.pairs.length - 1)
		return { ...place, step: place.step + 1 };
	const after = shape.criteria.findIndex(
		(name, at) =>
			at > place.criterion && labelledOn(shape, name) < shape.pairs.length,
	);
	return after >= 0 ? openPass(shape, after) : { ...place, screen: "review" };
}

/** The question before: the pair before in this pass, else the last of the pass before; the review goes back to the last. */
export function back(
	shape: LabellingShape,
	place: LabellingPlace,
): LabellingPlace {
	if (place.screen === "review")
		return {
			screen: "pairs",
			criterion: shape.criteria.length - 1,
			step: shape.pairs.length - 1,
		};
	if (place.step > 0) return { ...place, step: place.step - 1 };
	if (place.criterion > 0)
		return {
			screen: "pairs",
			criterion: place.criterion - 1,
			step: shape.pairs.length - 1,
		};
	return place;
}
