// A time range's runs in one answer per view (`GET /api/range/<view>`): the runs asked, their rows in parts, the
// newest first, the totals of the whole range whatever part is sent.
import type {
	RangeAnswer,
	RangeAnswerOf,
	RangeGraph,
	RangeNothing,
	RangeQuery,
	RangeRun,
	RangeTotals,
	RangeView,
	RangeViews,
} from "@graph-bench/contracts";
import { workSlices } from "../../lib/work-slices";
import type { RecordsReader, RunFacts } from "../../records/reader";
import { RANGE_ROWS_MOST, UNDER_WAY_BEFORE_MS } from "./consts";
import {
	type Between,
	keptOf,
	type RangeRunRead,
	rangeMemoryOf,
	readAlone,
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
	for (const run of runs)
		for (const graphId of new Set([
			run.graphId,
			...run.nested.map((each) => each.graphId),
		])) {
			const held = graphs.get(graphId) ?? { graphId, runs: 0, nested: 0 };
			held.runs++;
			if (graphId !== run.graphId) held.nested++;
			graphs.set(graphId, held);
		}
	return [...graphs.values()].sort(
		(a, b) => b.runs - a.runs || a.graphId.localeCompare(b.graphId),
	);
}

function totalsOf(runs: RangeRun[], rows: number, unseen: number): RangeTotals {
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
		calls: sumOf(runs.map((run) => run.calls)),
		withoutCalls: runs.filter(
			(run) => run.calls === 0 && run.callsFrom !== "stream",
		).length,
		unseen,
		cost:
			costs.length || !runs.some((run) => run.cost === null)
				? sumOf(costs)
				: null,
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
	records: RecordsReader,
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
	return runs ? { ...day, at: newest, runs } : undefined;
}

/** What moved since a stamp this process gave, when it is one. */
function sinceOf(stamp: string | undefined, name: string): number | undefined {
	const [of, read] = stamp?.split(".") ?? [];
	return of === name && read ? Number(read) : undefined;
}

/** Where a range begins that keeps the runs asked for that were under way at its start whole: with the oldest of them. */
function fromUnderWay(
	records: RecordsReader,
	{ from, to }: Between,
	{ graph = [], thread }: RangeQuery,
): string {
	const oldest = new Date(Date.parse(from) - UNDER_WAY_BEFORE_MS).toISOString();
	return treesBetween(records, records.runs.headsBetween(from, to), {
		from: oldest,
		to,
	})
		.filter(
			({ outer, nested }) =>
				isOfGraphs({ graphId: outer.graphId, nested }, graph) &&
				(thread === undefined || outer.threadId === thread),
		)
		.reduce(
			(first, { outer }) => (outer.startedAt < first ? outer.startedAt : first),
			from,
		);
}

/** The range's answer for a view. */
export async function rangeOf<View extends RangeView>(
	records: RecordsReader,
	view: View,
	query: RangeQuery,
): Promise<RangeAnswerOf<View>> {
	const asked = { from: query.from ?? "", to: query.to ?? NO_END };
	const between =
		query.underWay && query.from
			? { ...asked, from: fromUnderWay(records, asked, query) }
			: asked;
	const range = await readRange(records, between);
	return answerOf(records, view, query, between, {
		range,
		memory: rangeMemoryOf(records),
	});
}

/** A run alone, as the one of its range, from records that hold it for whoever asks (`withReplay`). */
export async function rangeOfOne<View extends RangeView>(
	records: RecordsReader,
	view: View,
	run: Pick<RunFacts, "startedAt">,
): Promise<RangeAnswerOf<View>> {
	const { startedAt: from } = run;
	const alone = await readAlone(records, run);
	return answerOf(records, view, { from }, { from, to: NO_END }, alone);
}

async function answerOf<View extends RangeView>(
	records: RecordsReader,
	view: View,
	query: RangeQuery,
	between: Between,
	{ range, memory }: Awaited<ReturnType<typeof readAlone>>,
): Promise<RangeAnswerOf<View>> {
	const shown = VIEWS[view](records);
	const graphs = query.graph ?? [];
	// by their place: two begun at one instant are never on both sides of a part's edge
	const ofThread = range.runs
		.filter(
			({ run }) => query.thread === undefined || run.threadId === query.thread,
		)
		.sort((a, b) => (placeOf(a.run) < placeOf(b.run) ? -1 : 1));
	const pause = workSlices();
	const asked: {
		read: RangeRunRead;
		rows: RangeViews[View]["row"][];
		lines: number;
		nothing: RangeNothing | undefined;
	}[] = [];
	for (const read of ofThread) {
		if (!isOfGraphs(read.run, graphs)) continue;
		const rows = await keptOf(read, view, () => shown.rowsOf(read, pause));
		await pause();
		const lines = sumOf(rows.map((row) => shown.linesOf?.(row) ?? 1));
		const nothing = keptOf(read, `nothing of ${view}`, () =>
			shown.nothingOf?.(read, rows),
		);
		asked.push({ read, rows, lines, nothing });
	}
	// a range that begins elsewhere than when it was last answered is answered whole
	const name = query.underWay
		? `${memory.name}@${Date.parse(between.from)}`
		: memory.name;
	const since = sinceOf(query.changed, name);
	const moved =
		since === undefined
			? undefined
			: partOf(asked.filter(({ read }) => read.movedAt > since));
	// more moved than one part holds: the answer is whole again, and replaces what the page has
	const isWhole = moved === undefined || moved.earlier > 0;
	const { sent, earlier } = isWhole ? partOf(asked, query.before) : moved;
	const rows: Record<string, RangeViews[View]["row"][]> = {};
	const nothing: Record<string, RangeNothing> = {};
	for (const { read, rows: its, nothing: why } of sent) {
		const { address } = read.run;
		if (its.length) rows[address] = its;
		if (why) nothing[address] = why;
	}
	const newest = asked.length
		? undefined
		: newestDayOf(records, graphs, query.thread);
	const now = new Date().toISOString();
	const totals = {
		...totalsOf(
			asked.map(({ read }) => read.run),
			sumOf(asked.map(({ lines }) => lines)),
			asked.filter(({ nothing: why }) => why && why !== "none").length,
		),
		...shown.totalsOf?.(asked),
	} as RangeViews[View]["totals"];
	return {
		from: (between.from || range.runs[0]?.run.startedAt) ?? now,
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
		stamp: `${name}.${range.at}`,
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
