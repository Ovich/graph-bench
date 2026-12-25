// What each view of a range reads of a run: today's reading of it, its long values cut to what a line shows.
import type {
	RangeClient,
	RangeTotals,
	RangeView,
	RangeViews,
} from "@graph-bench/contracts";
import { Client } from "../client";
import { lightOf } from "../lib/light-value";
import { Project } from "../project";
import type { RecordsReader } from "../records";
import type { RangeRunRead } from "./range-runs";
import { runStoreOf } from "./run-store";

type RowOf<View extends RangeView> = RangeViews[View]["row"];

interface ViewReading<View extends RangeView> {
	/** A run's rows of the view, kept until the run moves. */
	rowsOf(records: RecordsReader, read: RangeRunRead): RowOf<View>[];
	/** The lines the page lists of a row; one when not said. */
	linesOf?(row: RowOf<View>): number;
	/** Why a run of the graph has no row. */
	nothingOf?(records: RecordsReader, graphId: string): string;
	/** What the view adds to the totals, over every run asked. */
	totalsOf?(
		records: RecordsReader,
		of: { read: RangeRunRead; rows: RowOf<View>[] }[],
	): Omit<RangeViews[View]["totals"], keyof RangeTotals>;
}

/** The outermost run, then each run it called, by its address. */
const treeOf = ({ facts, nested }: RangeRunRead) =>
	[facts, ...nested].map((run) => ({
		run,
		of: run === facts ? {} : { nestedRun: `${run.graphId}/${run.name}` },
	}));

const client: ViewReading<"client"> = {
	rowsOf: (records, read) =>
		treeOf(read).flatMap(({ run, of }): RangeClient[] => {
			const its = Client.read({ records }, run);
			if (!its || !(its.in.length || its.out.length || its.output)) return [];
			return [
				{
					in: its.in.map((each) => ({ ...each, value: lightOf(each.value) })),
					out: its.out.map((each) => ({
						...each,
						summary: lightOf(each.summary),
						payload: lightOf(each.payload),
					})),
					output: lightOf(its.output),
					...of,
					startedAt: run.startedAt,
					...(run.endedAt ? { endedAt: run.endedAt } : {}),
				},
			];
		}),
	linesOf: (row) => row.in.length + row.out.length + (row.output ? 1 : 0),
	nothingOf: () => "nothing recorded",
};

const store: ViewReading<"store"> = {
	rowsOf: (records, read) => {
		const kept = runStoreOf(records, read.facts);
		if (!kept?.view.ops.length) return [];
		const { view, lines } = kept;
		const calledOf = new Map(
			treeOf(read).map(({ run, of }) => [run.runId, of] as const),
		);
		const ofEntry = new Map(
			[...new Set(lines.map((line) => line.entry))].map((entry) => [
				entry,
				calledOf.get(records.entries.get(entry)?.runId ?? ""),
			]),
		);
		return [
			{
				...view,
				seed: view.seed.map((item) => ({
					...item,
					value: lightOf(item.value),
				})),
				// an edit whole: its line says which of its paths changed
				changes: view.changes.map((change) =>
					change.change === "edit"
						? change
						: {
								...change,
								...("before" in change
									? { before: lightOf(change.before) }
									: {}),
								...("after" in change ? { after: lightOf(change.after) } : {}),
							},
				),
				misses: view.misses.map((miss) => lightOf(miss)),
				...(view.searchedOutside
					? {
							searchedOutside: view.searchedOutside.map((each) =>
								lightOf(each),
							),
						}
					: {}),
				ops: view.ops.map((op, at) => ({
					...op,
					at: new Date(lines[at]?.t ?? 0).toISOString(),
					...ofEntry.get(lines[at]?.entry ?? ""),
				})),
			},
		];
	},
	linesOf: ({ ops }) => ops.length,
	nothingOf: (records, graphId) =>
		Project.storeGapOf(records.project.folder, graphId) ?? "no store operation",
};

/** The views a range is read in; one that is not here has no answer yet. */
export const VIEWS: { [View in RangeView]?: ViewReading<View> } = {
	runs: { rowsOf: () => [] },
	calls: { rowsOf: (_, { rows }) => rows, nothingOf: () => "no model call" },
	client,
	store,
};
