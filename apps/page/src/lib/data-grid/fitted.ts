// How a grid's columns share the room there is: each as wide as what it holds while there is enough; then they give way in
// their order, names last, none to less than its least or than its head in two lines; a head takes
// a third only where they still have too little.

export interface ColumnFit {
	/** The least what it holds is cut to, in pixels. */
	least?: number;
	/** Which gives way first: 1, then 2; those of one number together. One without is never cut. */
	givesWay?: number;
	/** As wide whatever it holds, or as its head needs in two lines: nothing that comes in moves it. */
	width?: number;
	/** It takes the room the others leave, at its width or its least where they leave none; of two, the one that says its
	 * `most` has it first, the other what is left. */
	fills?: boolean;
	/** The widest it gets, however much room there is, so that what stands after it stays near. */
	most?: number;
	/** Its head stands on one line, whatever the room. */
	hasHeadInOneLine?: boolean;
	/** Kept for what is still to come, in pixels: it never widens once there. */
	room?: number;
}

/** The narrowest a head is read whole in, in so many lines at most, broken between words and after a hyphen. */
export function headLeast(
	head: string,
	widthOf: (words: string) => number,
	lines: number,
): number {
	const whole = head.trim();
	const breaks = lines > 1 ? [...whole.matchAll(/(?<=-)(?=.)|\s+/g)] : [];
	return Math.min(
		widthOf(whole),
		...breaks.map(({ index }) =>
			Math.max(
				widthOf(whole.slice(0, index)),
				headLeast(whole.slice(index), widthOf, lines - 1),
			),
		),
	);
}

/** Cuts the columns of one turn alike, none under its least, until `over` pixels are won; what could not be. */
function cut(
	widths: number[],
	turn: readonly { at: number; least: number }[],
	over: number,
): number {
	let left = over;
	for (;;) {
		const able = turn.filter(({ at, least }) => (widths[at] ?? 0) > least);
		if (left <= 0.01 || !able.length) return left;
		const each = left / able.length;
		for (const { at, least } of able) {
			const width = widths[at] ?? 0;
			const next = Math.max(least, width - each);
			widths[at] = next;
			left -= width - next;
		}
	}
}

/** Each column's width in the room there is, from how wide what it holds is and the least its head takes. */
export function fitted(
	columns: readonly ColumnFit[],
	natural: readonly number[],
	/** The least each head takes: in two lines, then in three. */
	heads: readonly (readonly number[])[],
	room: number,
): number[] {
	const widths = columns.map(
		({ width, fills, least = 0, most = Number.POSITIVE_INFINITY }, at) =>
			width !== undefined || fills
				? Math.max(width ?? least, heads[0]?.[at] ?? 0)
				: Math.min(most, natural[at] ?? 0),
	);
	const turns = [
		...new Set(columns.flatMap(({ givesWay }) => givesWay ?? [])),
	].sort((one, other) => one - other);
	let over = widths.reduce((total, each) => total + each, 0) - room;
	for (const least of heads)
		for (const turn of turns)
			over = cut(
				widths,
				columns.flatMap(({ givesWay, least: own = 0 }, at) =>
					givesWay === turn
						? [{ at, least: Math.max(own, least[at] ?? 0) }]
						: [],
				),
				over,
			);
	const filling = columns
		.flatMap(({ fills, most = Number.POSITIVE_INFINITY }, at) =>
			fills ? [{ at, most }] : [],
		)
		.sort((one, other) => (one.most < other.most ? -1 : 1));
	for (const { at, most } of filling) {
		if (over >= 0) break;
		const width = widths[at] ?? 0;
		widths[at] = Math.max(width, Math.min(most, width - over));
		over += widths[at] - width;
	}
	return widths;
}
