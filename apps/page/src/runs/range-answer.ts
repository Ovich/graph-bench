// What the page holds of a range: the last whole answer, the runs that moved since joined to it, the parts before it put
// in front. A run nothing happened to keeps its own objects, so nothing of it is drawn again.
import type {
	RangeAnswer,
	RangeRun,
	RangeTotals,
} from "@graph-bench/contracts";

type Answer<Row, Totals extends RangeTotals> = RangeAnswer<Row, Totals>;

const inTime = (one: RangeRun, other: RangeRun) =>
	Date.parse(one.startedAt) - Date.parse(other.startedAt);

const without = <Value>(
	held: Record<string, Value>,
	addresses: ReadonlySet<string>,
): Record<string, Value> =>
	Object.fromEntries(
		Object.entries(held).filter(([address]) => !addresses.has(address)),
	);

/** A tick's answer: whole, it replaces what is held; else the runs it holds take their place, and those gone go. */
export function withTick<Row, Totals extends RangeTotals>(
	held: Answer<Row, Totals> | undefined,
	answer: Answer<Row, Totals>,
): Answer<Row, Totals> {
	if (!held || answer.since === undefined) return answer;
	const moved = new Set([
		...answer.runs.map(({ address }) => address),
		...(answer.gone ?? []),
	]);
	// `earlier` counts runs not sent: only the parts before change it
	const { earlier } = held;
	const { since: _, gone: __, earlier: ___, ...now } = answer;
	if (moved.size === 0)
		return {
			...now,
			runs: held.runs,
			rows: held.rows,
			nothing: held.nothing,
			...(earlier && { earlier }),
		};
	return {
		...now,
		runs: [
			...held.runs.filter(({ address }) => !moved.has(address)),
			// one that moved before the first part sent is that part's, read with it
			...answer.runs.filter(
				(run) =>
					!earlier ||
					held.runs.length === 0 ||
					inTime(run, held.runs[0] as RangeRun) >= 0,
			),
		].sort(inTime),
		rows: { ...without(held.rows, moved), ...answer.rows },
		nothing: { ...without(held.nothing, moved), ...answer.nothing },
		...(earlier && { earlier }),
	};
}

/** The part before what is held, in front of it; the rest of the answer stands as last read. */
export function withEarlier<Row, Totals extends RangeTotals>(
	held: Answer<Row, Totals>,
	part: Answer<Row, Totals>,
): Answer<Row, Totals> {
	const known = new Set(held.runs.map(({ address }) => address));
	const { earlier: _, ...rest } = held;
	return {
		...rest,
		runs: [
			...part.runs.filter(({ address }) => !known.has(address)),
			...held.runs,
		],
		rows: { ...part.rows, ...held.rows },
		nothing: { ...part.nothing, ...held.nothing },
		...(part.earlier && { earlier: part.earlier }),
	};
}

/** The outermost run that is this one, or that holds it. */
export const holderOf = (
	runs: readonly RangeRun[],
	graphId: string,
	name: string,
): RangeRun | undefined =>
	runs.find((run) => run.graphId === graphId && run.name === name) ??
	runs.find((run) =>
		run.nested.some((each) => each.graphId === graphId && each.name === name),
	);
