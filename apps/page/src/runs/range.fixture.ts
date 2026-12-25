// Made-up ranges of the contract's shape, for the tests of what reads and draws them.
import type { CallRow, RangeAnswer, RangeRun } from "@graph-bench/contracts";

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
): RangeAnswer<CallRow> {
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
		},
		graphs: [...graphs].map(([graphId, held]) => ({
			graphId,
			runs: held.length,
			nested: 0,
		})),
		stamp: runs.map(({ stamp }) => stamp).join(),
	};
}
