// How a grid's columns share the room there is: each as wide as what it holds while there is enough; then they give way in
// their order, names last, none to less than its least or than its head in two lines.

export interface ColumnFit {
	/** The least what it holds is cut to, in pixels. */
	least?: number;
	/** Which gives way first: 1, then 2; those of one number together. One without is never cut. */
	givesWay?: number;
}

/** The narrowest a head is read whole in, over two lines at most. */
export function headLeast(
	head: string,
	widthOf: (words: string) => number,
): number {
	const words = head.split(/\s+/).filter(Boolean);
	return Math.min(
		...words.map((_, at) =>
			Math.max(
				widthOf(words.slice(0, at + 1).join(" ")),
				widthOf(words.slice(at + 1).join(" ")),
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
	heads: readonly number[],
	room: number,
): number[] {
	const widths = [...natural];
	const turns = [
		...new Set(columns.flatMap(({ givesWay }) => givesWay ?? [])),
	].sort((one, other) => one - other);
	let over = widths.reduce((total, each) => total + each, 0) - room;
	for (const turn of turns)
		over = cut(
			widths,
			columns.flatMap(({ givesWay, least = 0 }, at) =>
				givesWay === turn
					? [{ at, least: Math.max(least, heads[at] ?? 0) }]
					: [],
			),
			over,
		);
	return widths;
}
