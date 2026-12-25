// Where each run's divider and rows stand in a list of any length, by arithmetic: every row is as high as another, so what
// is in view, where a run begins and where a list must scroll to stay in place are known without drawing any of it.

/** A row of the page's lists (`.list .dt-row`), and the divider, one of them in height. */
export const ROW = 26;
export const DIVIDER = 26;
/** Under a run's last row, before the next divider. */
export const GAP = 12;

export interface RunLayout {
	/** By place: where each run's divider begins. */
	tops: number[];
	/** How many rows each run lists. */
	counts: number[];
	height: number;
}

/** `over`: room over the first run. */
export function layoutOf(counts: number[], over = 0): RunLayout {
	let height = over;
	const tops = counts.map((count) => {
		const top = height;
		height += DIVIDER + count * ROW + GAP;
		return top;
	});
	return { tops, counts, height };
}

/** The run a height falls in: the last that begins at or above it. */
export function runAt({ tops }: RunLayout, y: number): number {
	let low = 0;
	let high = tops.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if ((tops[middle] as number) <= y) low = middle;
		else high = middle - 1;
	}
	return low;
}

/** Where a row begins. */
export const rowTopOf = (layout: RunLayout, run: number, row: number): number =>
	(layout.tops[run] as number) + DIVIDER + row * ROW;

/** A run in view: its rows from `from` up to and without `to`. */
export interface RunSlice {
	run: number;
	from: number;
	to: number;
}

/** What stands between two heights. */
export function slicesOf(
	layout: RunLayout,
	top: number,
	bottom: number,
): RunSlice[] {
	const slices: RunSlice[] = [];
	if (layout.tops.length === 0) return slices;
	for (
		let run = runAt(layout, top);
		run < layout.tops.length && (layout.tops[run] as number) < bottom;
		run++
	) {
		const first = rowTopOf(layout, run, 0);
		const count = layout.counts[run] as number;
		const within = (row: number) => Math.max(0, Math.min(count, row));
		slices.push({
			run,
			from: within(Math.floor((top - first) / ROW)),
			to: within(Math.ceil((bottom - first) / ROW)),
		});
	}
	return slices;
}

/** Rows that stay drawn wherever the list is scrolled: the opened one, the one the keys are on, and those next to each. */
export function withKept(
	layout: RunLayout,
	slices: RunSlice[],
	kept: { run: number; row: number }[],
	beside = 2,
): Map<number, number[]> {
	const drawn = new Map(
		slices.map(({ run, from, to }) => [
			run,
			new Set(Array.from({ length: to - from }, (_, index) => from + index)),
		]),
	);
	const add = (run: number, row: number) => {
		if (run < 0 || run >= layout.counts.length) return;
		const held = drawn.get(run) ?? new Set<number>();
		if (row >= 0 && row < (layout.counts[run] as number)) held.add(row);
		drawn.set(run, held);
	};
	for (const { run, row } of kept) {
		for (let by = -beside; by <= beside; by++) add(run, row + by);
		// the keys go on into the next run that lists a row, and back into the one before
		for (const by of [-1, 1]) {
			let next = run + by;
			while (layout.counts[next] === 0) next += by;
			const count = layout.counts[next] ?? 0;
			add(next, by < 0 ? count - 1 : 0);
			add(run + by, -1);
		}
	}
	return new Map(
		[...drawn]
			.sort(([one], [other]) => one - other)
			.map(([run, rows]) => [run, [...rows].sort((a, b) => a - b)]),
	);
}
