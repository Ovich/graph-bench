// A time range's runs in one answer per view (`GET /api/range/<view>`): the runs asked, their rows in parts, the
// newest first, the totals of the whole range whatever part is sent.
import type {
	RangeAnswer,
	RangeAnswerOf,
	RangeGraph,
	RangeQuery,
	RangeRun,
	RangeTotals,
	RangeView,
	RangeViews,
} from "@graph-bench/contracts";
import { workSlices } from "../lib/work-slices";
import { Records } from "../records";
import { RANGE_ROWS_MOST } from "./consts";
import {
	type Between,
	type RangeRunRead,
	rangeMemoryOf,
	readRange,
	treesBetween,
} from "./range-runs";
import { VIEWS } from "./range-views";

/** After every run's start, as the records write one. */
const NO_END = "9999";

const FAILED = new Set<RangeRun["status"]>(["error", "timeout"]);

const isOfGraphs = (
	run: { graphId: string; nested: { graphId: string }[] },
	graphs: string[],
) =>
	graphs.length === 0 ||
	graphs.includes(run.graphId) ||
	run.nested.some((each) => graphs.includes(each.graphId));

const sumOf = (values: number[]) => values.reduce((sum, each) => sum + each, 0);

function graphsOf(runs: RangeRun[]): RangeGraph[] {
	const graphs = new Map<string, RangeGraph>();
	const count = (graphId: string, nested: number) => {
		const held = graphs.get(graphId) ?? { graphId, runs: 0, nested: 0 };
		graphs.set(graphId, {
			graphId,
			runs: held.runs + 1,
			nested: held.nested + nested,
		});
	};
	for (const run of runs) {
		count(run.graphId, 0);
		for (const each of run.nested) count(each.graphId, 1);
	}
	return [...graphs.values()].sort(
		(a, b) => b.runs - a.runs || a.graphId.localeCompare(b.graphId),
	);
}

function totalsOf(runs: RangeRun[], rows: number): RangeTotals {
	const calls = sumOf(runs.map((run) => run.calls));
	const costs = runs.flatMap((run) =>
		run.cost === null || run.calls === 0 ? [] : [run.cost],
	);
	return {
		runs: runs.length,
		failed: runs.filter((run) => FAILED.has(run.status)).length,
		waiting: runs.filter((run) => run.status === "interrupted").length,
		running: runs.filter(
			(run) => run.status === "running" || run.status === "pending",
		).length,
		calls,
		cost: calls === 0 ? 0 : costs.length ? sumOf(costs) : null,
		notPriced: sumOf(runs.map((run) => run.notPriced)),
		rows,
	};
}

/** The part to send: the newest whole runs up to the most rows, at least one, those from `before` on already sent. */
function partOf<Read extends { read: RangeRunRead; lines: number }>(
	reads: Read[],
	before?: string,
) {
	const left =
		before === undefined
			? reads
			: reads.filter(({ read }) => placeOf(read.run) < before);
	let first = left.length;
	for (let rows = 0; first > 0; first--) {
		rows += Math.max(1, left[first - 1]?.lines ?? 0);
		if (rows > RANGE_ROWS_MOST && first < left.length) break;
	}
	return { sent: left.slice(first), earlier: first };
}

/** A run's place in the range, oldest first: what `earlier.before` names. */
const placeOf = (run: RangeRun) => `${run.startedAt} ${run.address}`;

/** The newest local day with runs of those graphs and that thread, for a range that has none. */
function newestDayOf(
	records: Records,
	graphs: string[],
	thread: string | undefined,
): RangeAnswer<never>["newest"] {
	const newest = records.range.newestStart({
		graphs,
		...(thread === undefined ? {} : { thread }),
	});
	if (newest === undefined) return undefined;
	const at = new Date(newest);
	const midnight = (days: number) =>
		new Date(
			at.getFullYear(),
			at.getMonth(),
			at.getDate() + days,
		).toISOString();
	const day: Between = { from: midnight(0), to: midnight(1) };
	const runs = treesBetween(
		records,
		records.runs.headsBetween(day.from, day.to),
		day,
	).filter(
		({ outer, nested }) =>
			isOfGraphs({ graphId: outer.graphId, nested }, graphs) &&
			(thread === undefined || outer.threadId === thread),
	).length;
	return runs ? { ...day, runs } : undefined;
}

/** What moved since a stamp this process gave, when it is one. */
function sinceOf(stamp: string | undefined, name: string): number | undefined {
	const [of, read] = stamp?.split(".") ?? [];
	return of === name && read ? Number(read) : undefined;
}

/** The range's answer for a view; undefined for a view that has none. */
export async function rangeOf<View extends RangeView>(
	records: Records,
	view: View,
	query: RangeQuery,
): Promise<RangeAnswerOf<View> | undefined> {
	const shown = VIEWS[view];
	if (!shown) return undefined;
	const between = { from: query.from ?? "", to: query.to ?? NO_END };
	const range = await readRange(records, between);
	const memory = rangeMemoryOf(records);
	const reader = Records.readerOf(records);
	const graphs = query.graph ?? [];
	const ofThread = range.runs.filter(
		({ run }) => query.thread === undefined || run.threadId === query.thread,
	);
	const pause = workSlices();
	const asked: {
		read: RangeRunRead;
		rows: RangeViews[View]["row"][];
		lines: number;
	}[] = [];
	for (const read of ofThread) {
		if (!isOfGraphs(read.run, graphs)) continue;
		let held = read.views.get(view);
		if (held?.stamp !== read.run.stamp) {
			held = { stamp: read.run.stamp, rows: shown.rowsOf(reader, read) };
			read.views.set(view, held);
			await pause();
		}
		const rows = held.rows as RangeViews[View]["row"][];
		const lines = sumOf(rows.map((row) => shown.linesOf?.(row) ?? 1));
		asked.push({ read, rows, lines });
	}
	const since = sinceOf(query.changed, memory.name);
	const moved =
		since === undefined
			? undefined
			: partOf(asked.filter(({ read }) => read.movedAt > since));
	// more moved than one part holds: the answer is whole again, and replaces what the page has
	const isWhole = moved === undefined || moved.earlier > 0;
	const { sent, earlier } = isWhole ? partOf(asked, query.before) : moved;
	const rows: Record<string, RangeViews[View]["row"][]> = {};
	const nothing: Record<string, string> = {};
	// one answer per graph: it may read the project's folder
	const whyOf = new Map<string, string>();
	for (const { read, rows: its } of sent) {
		const { address, graphId } = read.run;
		if (its.length) rows[address] = its;
		else if (shown.nothingOf) {
			const why = whyOf.get(graphId) ?? shown.nothingOf(reader, graphId);
			whyOf.set(graphId, why);
			nothing[address] = why;
		}
	}
	const newest = asked.length
		? undefined
		: newestDayOf(records, graphs, query.thread);
	const now = new Date().toISOString();
	const totals = {
		...totalsOf(
			asked.map(({ read }) => read.run),
			sumOf(asked.map(({ lines }) => lines)),
		),
		...shown.totalsOf?.(reader, asked),
	} as RangeViews[View]["totals"];
	return {
		from: query.from ?? range.runs[0]?.run.startedAt ?? now,
		to: query.to ?? now,
		runs: sent.map(({ read }) => read.run),
		rows,
		nothing,
		totals,
		graphs: graphsOf(ofThread.map(({ run }) => run)),
		...(isWhole && earlier && sent[0]
			? { earlier: { runs: earlier, before: placeOf(sent[0].read.run) } }
			: {}),
		...(newest ? { newest } : {}),
		stamp: `${memory.name}.${range.at}`,
		...(isWhole
			? {}
			: {
					since: query.changed,
					gone: [...memory.gone]
						.filter(
							([, { startedAt, at }]) =>
								at > (since ?? 0) &&
								startedAt >= between.from &&
								startedAt < between.to,
						)
						.map(([address]) => address),
				}),
	};
}
