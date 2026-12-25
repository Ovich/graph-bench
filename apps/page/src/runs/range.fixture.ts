// Made-up ranges of the contract's shape, for the tests of what reads and draws them.
import {
	type CallRow,
	isModelCall,
	type RangeAnswer,
	type RangeCallsTotals,
	type RangeRun,
	type RangeTotals,
	stepPathOf,
} from "@graph-bench/contracts";

export const at = (minute: number, second = 0): string =>
	new Date(Date.UTC(2026, 11, 24, 12, minute, second)).toISOString();

export function rangeRun(n: number, over: Partial<RangeRun> = {}): RangeRun {
	const graphId = over.graphId ?? "intake";
	const name = over.name ?? `r${n}`;
	return {
		address: `${graphId}/${name}`,
		graphId,
		name,
		threadId: `0aa3${String(n).padStart(4, "0")}-thread`,
		status: "success",
		startedAt: at(n),
		endedAt: at(n, 12),
		startedBy: "app",
		byBench: false,
		calls: 1,
		callsFrom: "stream",
		cost: 0.0041,
		notPriced: 0,
		nested: [],
		recorded: { input: true, output: true, steps: false },
		stamp: `${n}`,
		...over,
	};
}

export function callRow(
	run: Pick<RangeRun, "address" | "startedAt">,
	n: number,
	over: Partial<CallRow> = {},
): CallRow {
	const number = String(n).padStart(4, "0");
	return {
		seq: n,
		kind: "model",
		n,
		number,
		address: `${run.address}/${number}`,
		node: "respond",
		path: ["respond"],
		step: n,
		model: "claude-opus-5-5",
		state: "ended",
		sentAt: new Date(Date.parse(run.startedAt) + n * 1000).toISOString(),
		tookMs: 900,
		firstTokenMs: 200,
		inputTokens: 1200,
		outputTokens: 80,
		cost: 0.0041,
		tags: [],
		source: "live",
		capture: "exact",
		...over,
	};
}

/** An answer over these runs, a call in each unless told otherwise. */
export function rangeAnswer(
	runs: RangeRun[],
	rowsOf: (run: RangeRun) => CallRow[] = (run) =>
		Array.from({ length: run.calls }, (_, index) => callRow(run, index + 1)),
): RangeAnswer<CallRow, RangeCallsTotals> {
	const rows = Object.fromEntries(
		runs.map((run) => [run.address, rowsOf(run)]),
	);
	const count = (is: (run: RangeRun) => boolean) => runs.filter(is).length;
	const graphs = Map.groupBy(runs, (run) => run.graphId);
	return {
		from: at(0),
		to: at(59),
		runs,
		rows,
		nothing: Object.fromEntries(
			runs
				.filter((run) => rows[run.address]?.length === 0)
				.map((run) => [run.address, "no model call in this run"]),
		),
		totals: {
			runs: runs.length,
			failed: count(({ status }) => status === "error"),
			waiting: count(({ status }) => status === "interrupted"),
			running: count(({ status }) => status === "running"),
			calls: runs.reduce((sum, run) => sum + run.calls, 0),
			cost: runs.reduce((sum, run) => sum + (run.cost ?? 0), 0),
			notPriced: 0,
			withoutCalls: 0,
			rows: Object.values(rows).flat().length,
			...callsTotals(runs, rows),
		},
		graphs: [...graphs].map(([graphId, held]) => ({
			graphId,
			runs: held.length,
			nested: 0,
		})),
		stamp: runs.map(({ stamp }) => stamp).join(),
	};
}

/** What the bench says of these calls together. */
function callsTotals(
	runs: RangeRun[],
	rows: Record<string, CallRow[]>,
): Omit<RangeCallsTotals, keyof RangeTotals> {
	const all = runs.flatMap((run) =>
		(rows[run.address] ?? []).map((row) => ({ run, row })),
	);
	const model = all.filter(({ row }) => isModelCall(row));
	const cut = model.filter(({ row }) => row.stopAbnormal);
	const [longest] = model.toSorted(
		(one, other) => (other.row.tookMs ?? 0) - (one.row.tookMs ?? 0),
	);
	return {
		steps: [
			...Map.groupBy(model, ({ run, row }) =>
				[run.graphId, ...stepPathOf(row)].join("/"),
			).values(),
		].map((of) => ({
			graphId: of[0]?.run.graphId ?? "",
			path: of[0] ? stepPathOf(of[0].row) : [],
			calls: of.length,
		})),
		tools: all.filter(({ row }) => row.kind === "tool").length,
		failedCalls: all.filter(({ row }) => row.state === "failed").length,
		cut: {
			calls: cut.length,
			reasons: [...new Set(cut.map(({ row }) => row.stopReason ?? ""))],
		},
		live: all.filter(({ row }) => ["answering", "running"].includes(row.state))
			.length,
		longest: longest?.row.tookMs
			? {
					address: `${longest.run.address}/${longest.row.number}`,
					node: longest.row.node,
					tookMs: longest.row.tookMs,
				}
			: null,
		models: [...new Set(model.flatMap(({ row }) => row.model ?? []))],
		customEvents: all
			.filter(({ row }) => row.kind === "custom")
			.reduce((sum, { row }) => sum + (row.events ?? 1), 0),
	};
}
