// What each view of a range reads of a run: today's reading of it, its long values cut to what a line shows.
import {
	byOrder,
	type CacheCall,
	type CallRow,
	type ChannelSchemaItem,
	eventCountOf,
	isLiveRow,
	isModelCall,
	longestSilenceOf,
	opKindsOf,
	placedOutOf,
	type RangeClient,
	type RangeNothing,
	type RangeState,
	type RangeTotals,
	type RangeView,
	type RangeViews,
	stepPathOf,
} from "@graph-bench/contracts";
import { CacheReading } from "../../cache/reading";
import { Client } from "../../client/reading";
import { CostReading } from "../../cost/reading";
import { lightOf } from "../../lib/light-value";
import type { Pause } from "../../lib/work-slices";
import { ProjectReading } from "../../project/reading";
import type { RecordsReader } from "../../records/reader";
import { State } from "../../state/reading";
import { graphRunOf, graphSumsOf } from "./range-graph";
import { keptOf, type RangeRunRead } from "./range-runs";
import { lightStateOf } from "./range-state";
import { runStoreOf } from "./run-store";

type RowOf<View extends RangeView> = RangeViews[View]["row"];

/** A view for one answer. */
interface ViewReading<View extends RangeView> {
	/** A run's rows of the view, kept until the run moves; `pause` between two pieces of a run that takes long. */
	rowsOf(
		read: RangeRunRead,
		pause: Pause,
	): RowOf<View>[] | Promise<RowOf<View>[]>;
	/** The lines the page lists of a row; one when not said. */
	linesOf?(row: RowOf<View>): number;
	/** Why the view has nothing of a run, or not what it counts; kept as its rows are. */
	nothingOf?(read: RangeRunRead, rows: RowOf<View>[]): RangeNothing | undefined;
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

/** Whether the bench heard what the run streamed: it keeps where it heard to. */
const isHeard = ({ facts }: RangeRunRead) => facts.lastEventId !== undefined;

/** The first of those with the most. */
const longestOf = <Of>(all: Of[], sizeOf: (each: Of) => number) =>
	all.reduce<Of | undefined>(
		(held, each) => (!held || sizeOf(each) > sizeOf(held) ? each : held),
		undefined,
	);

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
	nothingOf: (read, rows) =>
		rows.some(({ out }) => out.length > 0)
			? undefined
			: isHeard(read)
				? "none"
				: "not-listened",
	totalsOf: (of) => {
		const runs = of.map(({ read: { run }, rows }) =>
			rows
				.flatMap((reading) =>
					placedOutOf(run, reading).map(({ event, order }) => ({
						...event,
						order,
						address: `${reading.nestedRun ?? run.address}/client/out/${event.n}`,
					})),
				)
				.sort(byOrder),
		);
		const out = runs.flat();
		const first = longestOf(
			runs.flatMap(
				(its) => its.find(({ atSeconds }) => atSeconds !== undefined) ?? [],
			),
			({ atSeconds }) => atSeconds ?? 0,
		);
		const silences = runs.flatMap((its) => {
			const { row, seconds } = longestSilenceOf(its) ?? {};
			return row && seconds
				? [{ address: row.address, n: row.n, seconds }]
				: [];
		});
		return {
			events: eventCountOf(out),
			kinds: [...Map.groupBy(out, ({ kind }) => kind)].map(
				([kind, { length: rows }]) => ({ kind, rows }),
			),
			changes: out.filter(({ kind }) => kind === "change").length,
			mismatches: out.filter(({ mismatch }) => mismatch !== undefined).length,
			slowestFirst: first
				? { address: first.address, seconds: first.atSeconds ?? 0 }
				: null,
			longestSilence: longestOf(silences, ({ seconds }) => seconds) ?? null,
		};
	},
});

/** The channels a run changed and `others`, by their graph; a subgraph's by it. */
const namesOf = (
	{ graphId, ranked, rankedSubgraphs }: RangeState,
	others: { channel: string }[] = [],
) => [
	...[...ranked, ...others].map(({ channel }) => `${graphId}/${channel}`),
	...rankedSubgraphs.map(
		({ subgraph, channel }) => `${graphId}/${subgraph}/${channel}`,
	),
];

const state: ViewOf<"state"> = (records) => {
	const held = new Map<string, ChannelSchemaItem[]>();
	const channelsOf = (graphId: string) => {
		const channels = held.get(graphId) ?? State.channels({ records }, graphId);
		held.set(graphId, channels);
		return channels;
	};
	return {
		rowsOf: async (read, pause) => {
			const rows: RangeState[] = [];
			for (const { run, of } of treeOf(read)) {
				const its = await State.ofRun({ records }, run, pause);
				if (!its) continue;
				await pause();
				rows.push({ ...lightStateOf(its), ...of });
			}
			return rows;
		},
		linesOf: (row) =>
			new Set(namesOf(row, [...row.end, ...channelsOf(row.graphId)])).size +
			row.rankedSubgraphs.length,
		nothingOf: (read, rows) =>
			rows.length ? undefined : isHeard(read) ? "none" : "state-not-kept",
		totalsOf: (of) => {
			const states = of.flatMap(({ rows }) => rows);
			const changed = new Set(states.flatMap((row) => namesOf(row)));
			const listed = states.flatMap((row) =>
				namesOf(row, [...row.end, ...channelsOf(row.graphId)]),
			);
			const runsWith = (is: (row: RangeState) => boolean) =>
				of.filter(({ rows }) => rows.some(is)).length;
			return {
				mismatches: sumOf(states.map((row) => row.mismatches.length)),
				changed: changed.size,
				declared: new Set(listed).size,
				withoutSteps: runsWith((row) => !row.stepsRecorded),
				withoutEnd: runsWith((row) => !row.endRecorded),
				channels: Object.fromEntries(
					[...held].filter(([, channels]) => channels.length > 0),
				),
			};
		},
	};
};

/** The graph whose node made the call: the called run's for one of its own. */
const graphOf = (nestedRun: string | undefined, { run }: RangeRunRead) =>
	nestedRun?.slice(0, nestedRun.lastIndexOf("/")) ?? run.graphId;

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

const callsNothing = ({ rows, run }: RangeRunRead) =>
	rows.some(isModelCall)
		? undefined
		: run.callsFrom === "stream"
			? "none"
			: "calls-not-kept";

/** The same, or that none of its calls that ended says what it used. */
function usageNothing(read: RangeRunRead) {
	const ended = read.rows.filter(
		(row) => isModelCall(row) && row.state === "ended",
	);
	const isUnsaid = ended.every((row) => row.inputTokens === undefined);
	return ended.length > 0 && isUnsaid ? "no-usage" : callsNothing(read);
}

const calls: ViewOf<"calls"> = () => ({
	rowsOf: ({ rows }) => rows,
	nothingOf: callsNothing,
	totalsOf: (of) => {
		const all = of.flatMap(({ read: { run }, rows }) =>
			rows.map((row) => ({ run, row })),
		);
		const model = all.filter(({ row }) => isModelCall(row));
		const made = all.filter(({ row }) => row.kind !== "custom");
		const cut = model.filter(({ row }) => row.stopAbnormal);
		const longest = longestOf(
			model.filter(({ row }) => row.tookMs),
			({ row }) => row.tookMs ?? 0,
		);
		const steps = Map.groupBy(model, ({ run, row }) =>
			[run.graphId, ...stepPathOf(row)].join("/"),
		);
		return {
			steps: [...steps.values()].map((its) => {
				const [{ run, row }] = its as [(typeof all)[number]];
				return {
					graphId: run.graphId,
					path: stepPathOf(row),
					calls: its.length,
				};
			}),
			tools: made.length - model.length,
			failedCalls: made.filter(({ row }) => row.state === "failed").length,
			cut: {
				calls: cut.length,
				reasons: [...new Set(cut.map(({ row }) => row.stopReason ?? ""))],
			},
			live: made.filter(({ row }) => isLiveRow(row)).length,
			longest: longest
				? {
						address: `${longest.run.address}/${longest.row.number}`,
						node: longest.row.node,
						tookMs: longest.row.tookMs ?? 0,
					}
				: null,
			models: [...new Set(model.flatMap(({ row }) => row.model ?? []))],
			customEvents: sumOf(
				all.map(({ row }) => (row.kind === "custom" ? (row.events ?? 1) : 0)),
			),
		};
	},
});

const cost: ViewOf<"cost"> = () => ({
	rowsOf: ({ rows }) => rows.filter(({ kind }) => kind === "model"),
	nothingOf: usageNothing,
	totalsOf: (of) => {
		const { input, output, readShare, dollars, perNode } = CostReading.ofCalls(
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

const cache: ViewOf<"cache"> = (records) => ({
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
	nothingOf: usageNothing,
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
		const expired = CacheReading.expiredOver(
			records,
			of.map(({ read, rows }) => ({
				run: read.facts,
				calls: rows.flatMap((row) => row.calls),
			})),
		);
		return {
			...tokensOf(calls.map(({ call }) => call)),
			...(expired ? { expired } : {}),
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
						...(its.some((call) => call.missedIsEstimate)
							? { missedIsEstimate: true as const }
							: {}),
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

/** How many of each; 0 for one there is none of. */
const countsOf = <Kind extends string>(kinds: Kind[], all: Kind[]) =>
	Object.fromEntries(
		kinds.map((kind) => [kind, all.filter((each) => each === kind).length]),
	) as Record<Kind, number>;

const store: ViewOf<"store"> = (records) => {
	// one answer per graph: it may read the project's folder
	const gaps = new Map<string, RangeNothing>();
	return {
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
									...("after" in change
										? { after: lightOf(change.after) }
										: {}),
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
						atMs: (lines[at]?.t ?? 0) - Date.parse(read.run.startedAt),
						...ofEntry.get(lines[at]?.entry ?? ""),
					})),
				},
			];
		},
		linesOf: ({ ops }) => ops.length,
		nothingOf: ({ facts: { runId, graphId } }, rows) => {
			if (rows.length) return undefined;
			if (records.entries.ofRun(runId)) return "none";
			const why =
				gaps.get(graphId) ??
				(ProjectReading.storeGapOf(records.project.folder, graphId)
					? "python-store"
					: "no-store-hook");
			gaps.set(graphId, why);
			return why;
		},
		totalsOf: (of) => {
			const views = of.flatMap(({ rows }) => rows);
			const ops = views.flatMap((view) => view.ops);
			return {
				ops: countsOf(
					["get", "search", "put", "delete"],
					ops.map(({ op }) => op),
				),
				misses: ops.filter(({ miss }) => miss).length,
				searchedOutside: sumOf(
					views.map((view) => view.searchedOutside?.length),
				),
				kinds: countsOf(
					["added", "edited", "removed", "written", "read", "missed"],
					views.flatMap((view) => opKindsOf(view).map(({ kind }) => kind)),
				),
			};
		},
	};
};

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
		nothingOf: (read) =>
			runsOf(read).some(({ nodes }) => nodes.length > 0)
				? undefined
				: isHeard(read)
					? "none"
					: "steps-not-kept",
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
	calls,
	cost,
	cache,
	store,
	graph,
};
