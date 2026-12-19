// How a grid's columns share the room there is: each as wide as what it holds while there is enough; then one that another
// place says goes first, and the others give way in their order, down to their least. Names give way last.

export interface ColumnFit {
	/** The least it is cut to, in pixels; none, it is never cut. */
	least?: number;
	/** Which gives way first: 1, then 2; those of one number together. */
	givesWay?: number;
	/** What it holds is said beside the grid too: it goes whole, before another is cut under what it can be read in. */
	isSpare?: boolean;
	/** Cut at this width it still reads: no column goes for what it holds beyond. */
	reads?: number;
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

/** Each column's width in the room there is, 0 for one that went, from how wide what it holds is. */
export function fitted(
	columns: readonly ColumnFit[],
	natural: readonly number[],
	room: number,
): number[] {
	const sum = (widths: readonly number[]) =>
		widths.reduce((total, each) => total + each, 0);
	const widths = [...natural];
	const reading = natural.map((width, at) =>
		Math.min(width, columns[at]?.reads ?? width),
	);
	if (sum(reading) > room)
		columns.forEach(({ isSpare }, at) => {
			if (isSpare) widths[at] = 0;
		});
	const turns = [
		...new Set(columns.flatMap(({ givesWay }) => givesWay ?? [])),
	].sort((one, other) => one - other);
	let over = sum(widths) - room;
	for (const turn of turns)
		over = cut(
			widths,
			columns.flatMap(({ givesWay, least }, at) =>
				givesWay === turn && widths[at] ? [{ at, least: least ?? 0 }] : [],
			),
			over,
		);
	return widths;
}
