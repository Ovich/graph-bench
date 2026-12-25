// What each view of a range reads of a run: today's reading of it, its long values cut to what a line shows.
import type {
	RangeClient,
	RangeTotals,
	RangeView,
	RangeViews,
} from "@graph-bench/contracts";
import { Client } from "../client";
import { lightOf } from "../lib/light-value";
import type { RecordsReader } from "../records";
import type { RangeRunRead } from "./range-runs";

type RowOf<View extends RangeView> = RangeViews[View]["row"];

interface ViewReading<View extends RangeView> {
	/** A run's rows of the view, kept until the run moves. */
	rowsOf(records: RecordsReader, read: RangeRunRead): RowOf<View>[];
	/** The lines the page lists of a row; one when not said. */
	linesOf?(row: RowOf<View>): number;
	/** Why a run has no row. */
	nothingOf?(records: RecordsReader, read: RangeRunRead): string | undefined;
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

/** The views a range is read in; one that is not here has no answer yet. */
export const VIEWS: { [View in RangeView]?: ViewReading<View> } = {
	runs: { rowsOf: () => [] },
	calls: { rowsOf: (_, { rows }) => rows, nothingOf: () => "no model call" },
	client,
};
