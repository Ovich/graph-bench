// What each view of a range reads of a run: today's reading of it, its long values cut to what a line shows.
import type {
	CacheCall,
	CallRow,
	ChannelSchemaItem,
	DiffShape,
	RangeClient,
	RangeState,
	RangeTotals,
	RangeView,
	RangeViews,
} from "@graph-bench/contracts";
import { Client } from "../client";
import { Cost } from "../cost";
import { lightOf } from "../lib/light-value";
import { Project } from "../project";
import type { RecordsReader } from "../records";
import { State } from "../state";
import { graphRunOf, graphSumsOf } from "./range-graph";
import { keptOf, type RangeRunRead } from "./range-runs";
import { runStoreOf } from "./run-store";

type RowOf<View extends RangeView> = RangeViews[View]["row"];

/** A view for one answer. */
interface ViewReading<View extends RangeView> {
	/** A run's rows of the view, kept until the run moves. */
	rowsOf(read: RangeRunRead): RowOf<View>[];
	/** The lines the page lists of a row; one when not said. */
	linesOf?(row: RowOf<View>): number;
	/** Why a run of the graph has no row. */
	nothingOf?(graphId: string): string;
	/** What the view adds to the totals, over every run asked. */
	totalsOf?(
		of: { read: RangeRunRead; rows: RowOf<View>[] }[],
	): Omit<RangeViews[View]["totals"], keyof RangeTotals>;
}

type ViewOf<View extends RangeView> = (
	records: RecordsReader,
) => ViewReading<View>;

/** The outermost run, then each run it called, by its address. */
const treeOf = ({ facts, nested }: RangeRunRead) =>
	[facts, ...nested].map((run) => ({
		run,
		of: {
			...(run === facts ? {} : { nestedRun: `${run.graphId}/${run.name}` }),
		} as { nestedRun?: string },
	}));

const client: ViewOf<"client"> = (records) => ({
	rowsOf: (read) =>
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
});

/** A change's shape as its badge counts it, its values cut. A text that was empty is counted whole. */
const lightShapeOf = (shape: DiffShape): DiffShape => {
	switch (shape.shape) {
		case "appended":
			return { ...shape, items: lightOf(shape.items) };
		case "text":
			return shape.segments.every(({ how }) => how === "added")
				? shape
				: {
						...shape,
						segments: shape.segments.map((each) => ({
							...each,
							text: lightOf(each.text),
						})),
					};
		case "keyed":
			return { ...shape, rows: shape.rows.map(lightChangeOf) };
		case "keys":
			return { ...shape, keys: shape.keys.map(lightChangeOf) };
		case "scalar":
			return lightChangeOf(shape);
	}
};

const lightChangeOf = <Change extends { old: unknown; new: unknown }>(
	change: Change,
): Change => ({
	...change,
	old: lightOf(change.old),
	new: lightOf(change.new),
});

const state: ViewOf<"state"> = (records) => {
	const held = new Map<string, ChannelSchemaItem[]>();
	const channelsOf = (graphId: string) => {
		const channels = held.get(graphId) ?? State.channels({ records }, graphId);
		held.set(graphId, channels);
		return channels;
	};
	return {
		rowsOf: (read) =>
			treeOf(read).flatMap(({ run, of }): RangeState[] => {
				const its = State.ofRun({ records }, run);
				if (!its) return [];
				const lightRanked = <Change extends { shape: DiffShape }>(
					change: Change,
				) => ({ ...change, shape: lightShapeOf(change.shape) });
				return [
					{
						...its,
						...of,
						input: lightOf(its.input),
						steps: its.steps.map((step) => ({
							...step,
							changes: step.changes.map(lightChangeOf),
						})),
						changes: its.changes.map(lightChangeOf),
						ranked: its.ranked.map(lightRanked),
						rankedSubgraphs: its.rankedSubgraphs.map(lightRanked),
						end: its.end.map((row) => ({ ...row, value: lightOf(row.value) })),
					},
				];
			}),
		linesOf: ({ graphId, ranked, rankedSubgraphs, end }) =>
			new Set(
				[...ranked, ...end, ...channelsOf(graphId)].map(
					({ channel }) => channel,
				),
			).size + rankedSubgraphs.length,
		nothingOf: () => "nothing of its state recorded",
		totalsOf: (of) => {
			const graphs = new Set(
				of.flatMap(({ rows }) => rows.map(({ graphId }) => graphId)),
			);
			return {
				channels: Object.fromEntries(
					[...graphs]
						.map((graphId) => [graphId, channelsOf(graphId)] as const)
						.filter(([, channels]) => channels.length > 0),
				),
			};
		},
	};
};

/** The graph whose node made the call: the called run's for one of its own. */
const graphOf = (nestedRun: string | undefined, { run }: RangeRunRead) =>
	nestedRun?.slice(0, nestedRun.lastIndexOf("/")) ?? run.graphId;

const NO_MODEL_CALL = () => "no model call";

/** A model call's row as a sum counts it. */
const pricedOf = (row: CallRow, read: RangeRunRead) => {
	const usage = {
		input: row.inputTokens ?? 0,
		output: row.outputTokens ?? 0,
		read: row.read ?? 0,
		written: row.written ?? 0,
	};
	return {
		graphId: graphOf(row.nestedRun, read),
		path: row.path,
		usage: {
			...usage,
			plain: Math.max(0, usage.input - usage.read - usage.written),
		},
		cost: row.cost ?? null,
		dollars: row.dollars,
		why: row.costWhy,
	};
};

const cost: ViewOf<"cost"> = () => ({
	rowsOf: ({ rows }) => rows.filter(({ kind }) => kind === "model"),
	nothingOf: NO_MODEL_CALL,
	totalsOf: (of) => {
		const { input, output, readShare, dollars, perNode } = Cost.ofCalls(
			of.flatMap(({ read, rows }) => rows.map((row) => pricedOf(row, read))),
		);
		return {
			input,
			output,
			readShare,
			...(dollars ? { dollars } : {}),
			perNode: perNode.map((node) => ({ graphId: "", ...node })),
		};
	},
});

const sumOf = (values: (number | null | undefined)[]) =>
	values.reduce<number>((sum, each) => sum + (each ?? 0), 0);

/** The dollars of those that have a price; null when none has. */
const dollarsOf = (values: (number | null | undefined)[]) =>
	values.some((each) => typeof each === "number") ? sumOf(values) : null;

/** What calls read, wrote and did neither with, and the share read. */
const tokensOf = (calls: CacheCall[]) => {
	const read = sumOf(calls.map((call) => call.read));
	const input = sumOf(calls.map((call) => call.input));
	return {
		share: input > 0 ? read / input : null,
		read,
		written: sumOf(calls.map((call) => call.written)),
		plain: sumOf(calls.map((call) => call.plain)),
	};
};

const cache: ViewOf<"cache"> = () => ({
	rowsOf: ({ cache: its, rows }) => {
		const calledOf = new Map(rows.map((row) => [row.number, row.nestedRun]));
		if (!its?.calls.length) return [];
		return [
			{
				...its,
				calls: its.calls.map((call) => {
					const nestedRun = calledOf.get(call.call);
					return { ...call, ...(nestedRun ? { nestedRun } : {}) };
				}),
			},
		];
	},
	linesOf: ({ calls }) => calls.length,
	nothingOf: NO_MODEL_CALL,
	totalsOf: (of) => {
		const runs = of.flatMap(({ rows }) => rows);
		const calls = of.flatMap(({ read, rows }) =>
			rows.flatMap((row) =>
				row.calls.map((call) => ({
					call,
					graphId: graphOf(call.nestedRun, read),
				})),
			),
		);
		const byNode = Map.groupBy(calls, ({ graphId, call }) =>
			[graphId, ...call.path].join("/"),
		);
		return {
			...tokensOf(calls.map(({ call }) => call)),
			saved: dollarsOf(runs.map((run) => run.saved)),
			onWrites: dollarsOf(runs.map((run) => run.onWrites)),
			perNode: [...byNode.values()]
				.map((of) => {
					const its = of.map(({ call }) => call);
					return {
						graphId: of[0]?.graphId ?? "",
						path: its[0]?.path ?? [],
						calls: its.length,
						...tokensOf(its),
						missed: sumOf(its.map((call) => call.missed)),
						missedCost: dollarsOf(its.map((call) => call.missedCost)),
						cost: dollarsOf(its.map((call) => call.cost.cost)),
					};
				})
				.sort(
					(a, b) =>
						(b.missedCost ?? 0) - (a.missedCost ?? 0) || b.missed - a.missed,
				),
		};
	},
});

const store: ViewOf<"store"> = (records) => ({
	rowsOf: (read) => {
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
	nothingOf: (graphId) =>
		Project.storeGapOf(records.project.folder, graphId) ?? "no store operation",
});

const graph: ViewOf<"graph"> = (records) => {
	const runsOf = (read: RangeRunRead) =>
		keptOf(read, "graph runs", () => {
			const rowsOf = Map.groupBy(read.rows, (row) => row.nestedRun);
			return treeOf(read).map(({ run, of }) =>
				graphRunOf(
					records,
					run,
					rowsOf.get(of.nestedRun) ?? [],
					of.nestedRun !== undefined,
				),
			);
		});
	return {
		rowsOf: (read) => {
			// read here, run by run, for the sums below: nothing of it is sent
			runsOf(read);
			return [];
		},
		totalsOf: (of) => ({
			sums: graphSumsOf(
				records,
				of.flatMap(({ read }) => runsOf(read)),
			),
		}),
	};
};

export const VIEWS: { [View in RangeView]: ViewOf<View> } = {
	runs: () => ({ rowsOf: () => [] }),
	client,
	state,
	calls: () => ({
		rowsOf: ({ rows }) => rows,
		nothingOf: NO_MODEL_CALL,
	}),
	cost,
	cache,
	store,
	graph,
};
