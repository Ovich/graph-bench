// A run's state as a range's lines show it: every channel, and of a changed one the first place that changed. A day's states
// go out at once, so what only the opened channel shows is left out; the pane reads it whole.
import {
	type DiffShape,
	type PathChange,
	pathChangesOf,
	type RangeState,
	type RangeStateChange,
	type RankedChange,
} from "@graph-bench/contracts";
import { lightOf } from "../../lib/light-value";
import type { RunStateAlone } from "../../state/reading";

/** The characters a side of a changed place keeps, and those before the first that differs. */
const SIDE_CHARS = 80;
const SIDE_LEAD = 16;

const isHolding = (value: unknown): value is object =>
	typeof value === "object" && value !== null;

/** A channel's value to count: a list's items and an object's keys, what they hold in turn left out. */
function countedOf(value: unknown): unknown {
	const emptied = (each: unknown) =>
		Array.isArray(each) ? [] : isHolding(each) ? {} : each;
	if (!isHolding(value)) return lightOf(value);
	return lightOf(
		Array.isArray(value)
			? value.map(emptied)
			: Object.fromEntries(
					Object.entries(value).map(([key, each]) => [key, emptied(each)]),
				),
	);
}

const countedChangeOf = <Change extends { old?: unknown; new?: unknown }>(
	change: Change,
): Change => ({
	...change,
	old: countedOf(change.old),
	new: countedOf(change.new),
});

const withoutSides = <Change>(change: Change): Change => ({
	...change,
	old: undefined,
	new: undefined,
});

/** A change's shape as its badge counts it. A text that was empty is counted whole. */
function countedShapeOf(shape: DiffShape): DiffShape {
	switch (shape.shape) {
		case "appended":
			return { ...shape, items: lightOf(shape.items, 0) };
		case "text":
			return shape.segments.every(({ how }) => how === "added")
				? shape
				: {
						...shape,
						segments: shape.segments.map((each) => ({ ...each, text: "" })),
					};
		case "keyed":
			return { ...shape, rows: shape.rows.map(withoutSides) };
		case "keys":
			return { ...shape, keys: shape.keys.map(withoutSides) };
		case "scalar":
			return countedChangeOf(shape);
	}
}

const countedShape = <Change extends { shape: DiffShape }>(
	change: Change,
): Change => ({ ...change, shape: countedShapeOf(change.shape) });

/** Both sides short; of two texts, the part from where they differ, so they never read alike. */
function sidesOf({ old, now }: PathChange) {
	let from = 0;
	if (typeof old === "string" && typeof now === "string") {
		while (old[from] === now[from]) from++;
		from = from > 2 * SIDE_LEAD ? from - SIDE_LEAD : 0;
	}
	const cut = (side: unknown) => {
		if (typeof side !== "string") return lightOf(side, SIDE_CHARS);
		const part = side.slice(from, from + SIDE_CHARS);
		return `${from ? "…" : ""}${part}${side.length > from + SIDE_CHARS ? "…" : ""}`;
	};
	return {
		...(old === undefined ? {} : { old: cut(old) }),
		...(now === undefined ? {} : { new: cut(now) }),
	};
}

/** Where the run changed the channel; `values`, whole. */
function placesOf(
	{ shape }: RankedChange,
	values: { old?: unknown; new?: unknown } | undefined,
): PathChange[] {
	if (values?.old === undefined || values.old === null) return [];
	return shape.shape === "keyed"
		? // by its items' keys: one taken out moves no other
			shape.rows.flatMap((row) =>
				pathChangesOf(
					row.how === "added" ? undefined : row.old,
					row.how === "removed" ? undefined : row.new,
					row.key ?? "[]",
				),
			)
		: pathChangesOf(values.old, values.new);
}

export const lightStateOf = ({
	ranked,
	changes,
	steps,
	rankedSubgraphs,
	end,
	...its
}: RunStateAlone): RangeState => ({
	...its,
	steps: steps.map(({ changes, ...step }) => ({
		...step,
		changes: step.namespace
			? changes.map(countedChangeOf)
			: changes.map(({ channel, writer }) => ({ channel, writer })),
	})),
	changes: changes.map(countedChangeOf),
	ranked: ranked.map((change): RangeStateChange => {
		const [first, ...more] = placesOf(
			change,
			changes.find(({ channel }) => channel === change.channel),
		);
		return {
			...countedShape(change),
			...(first ? { first: { path: first.path, ...sidesOf(first) } } : {}),
			paths: first ? more.length + 1 : 0,
		};
	}),
	rankedSubgraphs: rankedSubgraphs.map(countedShape),
	end: end.map((row) => ({ ...row, value: countedOf(row.value) })),
});
