// Which pairs the cases list shows and in what order its cases go (prototype `CaseFilters`, node-replay T13): all, those
// behind a number of a result, those where a reading differs, a check fails, the judges disagree or the case is unstable;
// the cases ordered by their paired difference on one reading (lowest first unless turned), by spread, or by name.
import {
	type CaseSummary,
	casesByWay,
	type PairReadingSummary,
	type PairRow,
	type Way,
} from "@graph-bench/contracts";
import { identifierOf } from "./criterion-name";

/** What a filter keeps: every pair; those behind a number of a question's result; those where a reading differs, where a
 * check fails, the judges disagree across orders, or the case is unstable. */
export type CaseFilter =
	| { all: true }
	| { went: Way; on: string }
	| { differs: string }
	| { checkFails: true }
	| { ordersDisagree: true }
	| { unstable: true };

export const EVERY_PAIR: CaseFilter = { all: true };

const isEven = (reading: PairReadingSummary): boolean | undefined => {
	if (reading.bShare !== undefined) return reading.bShare === 0.5;
	if (reading.a === undefined || reading.b === undefined) return undefined;
	return reading.a === reading.b;
};

const failsCheck = (row: PairRow) =>
	row.readings.some(
		(reading) =>
			reading.grader === "programmatic" &&
			((reading.a ?? 1) < 1 || (reading.b ?? 1) < 1),
	);

/** The pairs a filter keeps. */
export function pairsKept(
	filter: CaseFilter,
	pairs: readonly PairRow[],
	cases: readonly CaseSummary[],
): PairRow[] {
	const named = new Set(
		"went" in filter
			? casesByWay(cases, filter.on)[filter.went].flat()
			: cases.filter((each) => each.unstable).map((each) => each.case),
	);
	return pairs.filter((row) => keepsPair(filter, row, named));
}

/** `4 cases`, or `2 conversations, 9 cases` where a number counts conversations of several. */
export function wentWords(
	{ went, on }: { went: Way; on: string },
	cases: readonly CaseSummary[],
): string {
	const behind = casesByWay(cases, on)[went];
	const count = behind.flat().length;
	const said = `${count} ${count === 1 ? "case" : "cases"}`;
	return count === behind.length
		? said
		: `${behind.length} ${behind.length === 1 ? "conversation" : "conversations"}, ${said}`;
}

/** Whether the filter keeps this pair; `named`, the cases it names: those that went so, or the unstable ones. */
function keepsPair(
	filter: CaseFilter,
	row: PairRow,
	named: ReadonlySet<string>,
): boolean {
	if ("differs" in filter)
		return row.readings.some(
			(reading) =>
				reading.reading === filter.differs && isEven(reading) === false,
		);
	if ("checkFails" in filter) return failsCheck(row);
	if ("ordersDisagree" in filter)
		return row.readings.some((reading) => reading.ordersDisagree);
	if ("unstable" in filter || "went" in filter) return named.has(row.case);
	return true;
}

export const sameFilter = (one: CaseFilter, other: CaseFilter) =>
	JSON.stringify(one) === JSON.stringify(other);

/** What can be shown of these pairs, each with how many there are: all, and only what has any, or is shown now. */
export function choicesOf(
	shown: CaseFilter,
	pairs: readonly PairRow[],
	cases: readonly CaseSummary[],
): { filter: CaseFilter; words: string }[] {
	const offered: { filter: CaseFilter; words: string }[] = [
		...(pairs[0]?.readings ?? []).map(({ reading }) => ({
			filter: { differs: reading },
			words: `${identifierOf(reading)} differs`,
		})),
		{ filter: { checkFails: true }, words: "a check fails" },
		// T146, W-14: what the split cell's outline means, in its words
		{ filter: { ordersDisagree: true }, words: "order changed the pick" },
		{ filter: { unstable: true }, words: "unstable" },
	];
	return [
		{ filter: EVERY_PAIR, words: `all · ${pairs.length}` },
		// a number pressed in the results stands here while it is what is shown
		...("went" in shown
			? [
					{
						filter: shown,
						words: `${identifierOf(shown.on)} ${shown.went} · ${wentWords(shown, cases)}`,
					},
				]
			: []),
		...offered.flatMap(({ filter, words }) => {
			const count = pairsKept(filter, pairs, cases).length;
			return count || sameFilter(filter, shown)
				? [{ filter, words: `${words} · ${count}` }]
				: [];
		}),
	];
}

/** How the cases go: as recorded, by one reading's paired difference, by spread, or by name; `lowestFirst` turns it. */
export interface CaseOrder {
	by:
		| { recorded: true }
		| { delta: string }
		| { spread: true }
		| { name: true };
	lowestFirst: boolean;
}

/** The order that no answer changes: the one they have while their replays and answers come in. */
export const AS_RECORDED: CaseOrder = {
	by: { recorded: true },
	lowestFirst: true,
};

/** Replays or answers are still to come. */
export const isUnderWay = (pairs: readonly PairRow[]): boolean =>
	pairs.some(
		({ toReplay, readings }) =>
			toReplay || readings.some(({ pending }) => pending),
	);

/** Lowest paired difference first on the first reading `rates` gives one for (research rec 1). */
export function firstOrderOf(cases: CaseSummary[]): CaseOrder {
	const reading = cases.find((each) => each.deltas.length)?.deltas[0]?.reading;
	return {
		by: reading ? { delta: reading } : { name: true },
		lowestFirst: true,
	};
}

export const deltaOf = (summary: CaseSummary | undefined, reading: string) =>
	summary?.deltas.find((each) => each.reading === reading)?.delta;

/** The cases in this order; a case without the reading's difference goes last either way. */
export function casesInOrder(
	cases: CaseSummary[],
	order: CaseOrder,
): CaseSummary[] {
	const { by } = order;
	const turn = order.lowestFirst ? 1 : -1;
	if ("recorded" in by) return order.lowestFirst ? cases : cases.toReversed();
	const keyOf = (summary: CaseSummary): number | string | undefined => {
		if ("delta" in by) return deltaOf(summary, by.delta);
		if ("spread" in by) return summary.spread.value;
		return summary.case;
	};
	return [...cases].sort((one, other) => {
		const [a, b] = [keyOf(one), keyOf(other)];
		if (a === undefined || b === undefined)
			return a === b ? 0 : a === undefined ? 1 : -1;
		if (typeof a === "string" || typeof b === "string")
			return String(a).localeCompare(String(b)) * turn;
		return (a - b) * turn;
	});
}

/** `+1.5`, `−0.25`, `0`: a paired difference signed, short. */
export function deltaWords(delta: number): string {
	const shown = Number.isInteger(delta)
		? String(Math.abs(delta))
		: Math.abs(delta).toFixed(2).replace(/0$/, "");
	return delta > 0 ? `+${shown}` : delta < 0 ? `−${shown}` : "0";
}
