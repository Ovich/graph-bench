// The Calls view: every model and tool call of the range, run by run, in the order they were sent, each with its time on
// its run's clock, and the call opened beside them. A row holds what is compared down the list; what is the same for every
// call is said once above, and the rest (capture, delivery, first token, stop, parameters) is the opened call's. A row
// says only what is abnormal.
import {
	type CallRow,
	isLiveRow,
	isModelCall,
	missingCostWordsOf,
	noCallWordsOf,
	type RangeCallsTotals,
	type RangeRun,
	type ServerCaptureState,
	stepPathOf,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { countOf } from "../lib/amount-words";
import { callLabelOf } from "../lib/call-name";
import {
	ClockGrid,
	type ClockWindow,
	clockWords,
	type StripItem,
	useWidth,
} from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { KindChips } from "../lib/kind-chips";
import { NameCell, type NameColumn, useNameColumn } from "../lib/name-cell";
import { NodeFilter, stepKeyOf } from "../lib/node-filter";
import { Live } from "../lib/pulse";
import { Fact, Key, matchesFilter, ToolRow } from "../lib/tool-page";
import {
	holderOf,
	isAppStartedRun,
	type ListedRun,
	type RangeReading,
	RunRows,
	type RunsPlace,
	RunsTool,
	useNextOf,
} from "../runs";
import { captureOffWordsOf, notAllExactWordsOf } from "./capture-off-words";
import { NestedRunLink, OpenedCallView } from "./opened-call";
import { stopCellWordsOf } from "./stop-words";
import { useOpenedCall } from "./use-run-calls";
import "./calls-tool.css";

const pathWordsOf = (row: Pick<CallRow, "path" | "node" | "nestedRun">) =>
	stepPathOf(row).join(" › ");

/** The calls of the trace: a custom row is no call, the run's custom events are Client's. */
const isTraceCall = (row: CallRow): boolean => row.kind !== "custom";

const textsOf = (row: CallRow): string[] => [
	row.number ?? "",
	pathWordsOf(row),
	row.model ?? "",
	row.name ?? "",
	row.state,
	row.stopReason ?? "",
	row.error ?? "",
];

/** The model without its maker's prefix: `opus-5-5`. */
const modelShort = (model: string) => model.replace(/^claude-/, "");

/** A call on its run's clock, in ms from the run's start; undefined where the stream gave no time. */
interface Placed {
	row: CallRow;
	/** Its own among every call of the range: its address, `intake/r812/0003`. */
	key: string;
	/** Its node, its graph before it where the range holds several. */
	graphId: string;
	fromMs?: number;
	toMs?: number;
	/** Where the first token came, as a share of the call's time. */
	firstShare?: number;
}

const keyOf = (each: Placed) => each.key;
const timeOf = ({ fromMs, toMs }: Placed): ClockWindow | undefined =>
	fromMs === undefined || toMs === undefined ? undefined : { fromMs, toMs };
const isOpenable = ({ row }: Placed) => row.number !== null;

function placedOf(row: CallRow, run: RangeRun): Placed {
	const start = Date.parse(run.startedAt);
	const known = {
		row,
		key: `${run.address}/${row.number ?? `row-${row.seq}`}`,
		graphId: run.graphId,
	};
	if (!row.sentAt) return known;
	const fromMs = Math.max(0, Date.parse(row.sentAt) - start);
	// a call with no end is drawn to now only while it runs
	const tookMs =
		row.tookMs ??
		(isLiveRow(row) ? Math.max(0, Date.now() - start - fromMs) : 0);
	return {
		...known,
		fromMs,
		toMs: fromMs + tookMs,
		...(row.firstTokenMs !== undefined && tookMs > 0
			? { firstShare: Math.min(1, row.firstTokenMs / tookMs) }
			: {}),
	};
}

/** Where some of a run's calls could be exact and not all are: how many are, and on hover what the others lack. */
function captureSaysOf(
	run: RangeRun,
	rows: CallRow[],
	capture?: ServerCaptureState,
) {
	const counts = { exact: 0, stream: 0, state: 0 };
	for (const row of rows) if (row.capture) counts[row.capture]++;
	// with none exact, only the hook in the person's own app was to keep them
	if (counts.exact === 0 && !isAppStartedRun(run)) return undefined;
	const words = notAllExactWordsOf(counts);
	return words && { words, title: captureOffWordsOf(counts, capture) };
}

/** A run's list as made from its rows, kept while they are the same: a run nothing happened to is not placed again. */
const listedFrom = new WeakMap<CallRow[], ListedRun<Placed>>();
const NO_ROW: CallRow[] = [];

function listedOf(
	run: RangeRun,
	rows: CallRow[],
	nothing: string | undefined,
	capture: ServerCaptureState | undefined,
): ListedRun<Placed> {
	const held = listedFrom.get(rows);
	if (held?.run === run) return held;
	const placed = rows.filter(isTraceCall).map((row) => placedOf(row, run));
	const says =
		placed.length === 0
			? { words: nothing ?? noCallWordsOf(run) }
			: captureSaysOf(run, rows, capture);
	const listed = {
		run,
		rows: placed,
		spanMs: Math.max(1, ...placed.map(({ toMs }) => toMs ?? 0)),
		...(says && { says }),
	};
	if (rows !== NO_ROW) listedFrom.set(rows, listed);
	return listed;
}

/** What a call's address names: `intake`, `r812`, `0003`. */
export interface CallPlace {
	graphId: string;
	run: string;
	call: string;
}

export function CallsTool(props: {
	place: RunsPlace;
	range: RangeReading<"calls">;
	liveSeq: number;
	/** The capture hook's state in a graph's server. */
	captureOf?: (graphId: string) => ServerCaptureState | undefined;
	onOpen: (call: CallPlace | undefined) => void;
	/** Opens one of the call's labs on the Experiments screen (call-labs#D27). */
	onOpenLab?: (name: string) => void;
	/** Opens the Client view, where the runs' custom events are. */
	onOpenClient?: () => void;
}) {
	const { place, captureOf, onOpen } = props;
	const { answer } = props.range;
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const [node, setNode] = useState<string>();
	const runs = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(
					run,
					answer.rows[run.address] ?? NO_ROW,
					answer.nothing[run.address],
					captureOf?.(run.graphId),
				),
			),
		[answer, captureOf],
	);
	const placed = useMemo(
		() => (runs ?? []).flatMap(({ rows }) => rows),
		[runs],
	);
	const totals = answer?.totals;
	const nodeOf = ({ row, graphId }: Placed) =>
		stepKeyOf({ graphId, path: stepPathOf(row) });

	const { at } = place;
	const opened = useOpenedCall(at?.graphId, at?.run, at?.call, props.liveSeq);
	const openedKey = at?.call && `${at.graphId}/${at.run}/${at.call}`;
	const openedPlaced = openedKey
		? (placed.find(({ key }) => key === openedKey) ??
			unlisted(openedKey, opened?.reading === "done" ? opened.detail.row : at))
		: undefined;

	// a call of a run called by another is in the list as that one's: its address is said as the list has it
	const holder = at && answer && holderOf(answer.runs, at.graphId, at.run);
	const within =
		holder && at && holder.address !== `${at.graphId}/${at.run}`
			? (runs
					?.find(({ run }) => run === holder)
					?.rows.filter(
						({ row }) => row.nestedRun === `${at.graphId}/${at.run}`,
					) ?? [])
			: undefined;
	const asListed =
		at?.call &&
		within?.filter(({ row }) => isModelCall(row))[Number(at.call) - 1]?.row
			.number;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time such an address is met.
	useEffect(() => {
		if (asListed && holder)
			onOpen({ graphId: holder.graphId, run: holder.name, call: asListed });
	}, [asListed, holder?.address]);

	const openKey = (key: string) => {
		const [graphId, run, call] = partsOfAddress(key);
		onOpen({ graphId, run, call });
	};
	const goToKey = (key: string) => {
		const [graphId, run, call] = partsOfAddress(key);
		place.onGoTo({ graphId, run, call });
	};
	return (
		<RunsTool
			name="calls"
			noun="call"
			place={place}
			runs={runs}
			problem={props.range.problem}
			totals={totals}
			facts={
				totals && (
					<CallsFacts
						totals={totals}
						placed={placed}
						place={place}
						opened={openedKey}
						onOpenClient={props.onOpenClient}
						onOpen={goToKey}
					/>
				)
			}
			extra={
				<>
					{totals && totals.tools > 0 && (
						<KindChips
							kinds={[
								{ kind: "model", count: totals.calls },
								{ kind: "tool", count: totals.tools },
							]}
							pressed={kinds}
							onToggle={(kind) =>
								setKinds((held) => {
									const next = new Set(held);
									if (!next.delete(kind)) next.add(kind);
									return next;
								})
							}
						/>
					)}
					<NodeFilter
						steps={totals?.steps ?? []}
						node={node}
						onNode={setNode}
					/>
				</>
			}
			isNarrowed={kinds.size > 0 || node !== undefined}
			onWiden={() => {
				setKinds(new Set());
				setNode(undefined);
			}}
			isShown={(each, filter) =>
				(kinds.size === 0 || kinds.has(each.row.kind)) &&
				(node === undefined || nodeOf(each) === node) &&
				matchesFilter(filter, ...textsOf(each.row))
			}
			keyOf={keyOf}
			isOpenable={isOpenable}
			opened={openedPlaced}
			onOpen={(each) => (each ? openKey(each.key) : onOpen(undefined))}
			pane={{
				label: "the call opened",
				title: ({ row }) => <CallTitle row={row} />,
				body: ({ row }) => (
					<>
						{row.nestedRun && (
							<NestedRunLink
								nestedRun={row.nestedRun}
								onOpenRun={(graphId, name) =>
									place.onOpenRun({ graphId, name })
								}
							/>
						)}
						<OpenedCallView opened={opened} onOpenLab={props.onOpenLab} />
					</>
				),
			}}
		>
			{(shown, openKeyShown, none) => (
				<CallsList
					place={place}
					shown={shown}
					none={none}
					decimals={decimalsOf(placed.map(({ row }) => row.cost))}
					hasFailed={placed.some(({ row }) => row.state === "failed")}
					withModel={(totals?.models.length ?? 0) > 1}
					opened={openKeyShown}
					standsAtRow={within?.[0]?.key}
					onOpen={(key) => (key ? openKey(key) : onOpen(undefined))}
				/>
			)}
		</RunsTool>
	);
}

/** `intake/r812/0003` in its parts; a graph's id may hold a `/` of its own. */
function partsOfAddress(address: string): [string, string, string] {
	const parts = address.split("/");
	const [run = "", call = ""] = parts.splice(-2);
	return [parts.join("/"), run, call];
}

/** The call opened while its row is not listed: a filter hides it, or its run is not read yet. */
const unlisted = (
	key: string,
	row: CallRow | { call?: string } | undefined,
): Placed => ({
	key,
	graphId: "",
	row:
		row && "seq" in row
			? row
			: {
					seq: 0,
					kind: "model",
					number: row?.call ?? null,
					node: "",
					path: [],
					step: 0,
					state: "ended",
					tags: [],
					source: "live",
				},
});

/** An opened call's name, the same wherever a call opens. */
export function CallTitle(props: {
	row: Pick<CallRow, "number" | "path" | "node" | "label" | "nestedRun">;
}) {
	const label = callLabelOf(props.row);
	return (
		<>
			<span>
				{label ? `${label} · ` : ""}
				{pathWordsOf(props.row)}
			</span>
			<small>{props.row.number}</small>
		</>
	);
}

/** The view's line: what is not the same from call to call, and what went wrong, named; of the whole range. */
function CallsFacts(props: {
	totals: RangeCallsTotals;
	placed: Placed[];
	place: RunsPlace;
	opened?: string;
	onOpenClient?: () => void;
	onOpen: (key: string) => void;
}) {
	const { totals, placed, onOpen } = props;
	const { longest, models, cut, customEvents } = totals;
	const words = (n: number) => n.toLocaleString("en-US");
	const link = { place: props.place, opened: props.opened, onOpen };
	if (totals.rows === 0) return <Fact value={0} label="calls" lead />;
	return (
		<>
			<Fact
				lead
				value={words(totals.calls)}
				label={`${totals.calls === 1 ? "model call" : "model calls"} in ${countOf(totals.steps.length, "step")}`}
			/>
			{totals.live > 0 && <Fact value={totals.live} label="running now" />}
			<FactLink
				{...link}
				tone="err"
				all={totals.failedCalls}
				calls={placed.filter(({ row }) => row.state === "failed")}
				words={`${words(totals.failedCalls)} failed`}
			/>
			<FactLink
				{...link}
				tone="warn"
				all={cut.calls}
				calls={placed.filter(({ row }) => isModelCall(row) && row.stopAbnormal)}
				words={`${words(cut.calls)} cut by ${cut.reasons.join(", ")}`}
			/>
			{longest && totals.calls > 1 && (
				<span className="fact">
					longest{" "}
					<button
						type="button"
						title={longest.address}
						onClick={() => onOpen(longest.address)}
					>
						{longest.node}
					</button>{" "}
					<b>{clockWords(longest.tookMs)}</b>
				</span>
			)}
			{models.length === 1 && (
				<Fact value={modelShort(models[0] as string)} label="throughout" />
			)}
			{customEvents > 0 && props.onOpenClient && (
				<span className="fact">
					<button
						type="button"
						data-testid="calls-custom-count"
						title="the graph's custom stream events are in Client"
						onClick={props.onOpenClient}
					>
						{words(customEvents)} custom{" "}
						{customEvents === 1 ? "event" : "events"}
					</button>
				</span>
			)}
		</>
	);
}

/** A count of calls that opens them: the first, then at each press the next, whatever part of the range it is in. */
function FactLink(props: {
	place: RunsPlace;
	tone: "err" | "warn";
	/** Those read, of `all`. */
	calls: Placed[];
	all: number;
	words: string;
	opened?: string;
	onOpen: (key: string) => void;
}) {
	const keys = props.calls.filter(isOpenable).map(keyOf);
	const { toNext, isReading } = useNextOf(
		props.place,
		keys,
		props.all,
		props.opened,
		props.onOpen,
	);
	if (props.all === 0) return null;
	return (
		<span className={`fact ${props.tone}`}>
			<button
				type="button"
				disabled={!props.place.earlier && keys.length === 0}
				title="open the next one"
				onClick={toNext}
			>
				{props.words}
				{isReading && ": reading the earlier runs…"}
			</button>
		</span>
	);
}

function CallsList(props: {
	place: RunsPlace;
	shown: ListedRun<Placed>[];
	none: React.ReactNode;
	decimals: number;
	hasFailed: boolean;
	withModel: boolean;
	opened?: string;
	standsAtRow?: string;
	onOpen: (key: string | undefined) => void;
}) {
	const { shown, opened } = props;
	const scroller = useWidth<HTMLDivElement>();
	const rows = useMemo(() => shown.flatMap((each) => each.rows), [shown]);
	const names = useMemo(() => rows.map(({ row }) => nameOf(row)), [rows]);
	const remarks = useMemo(
		() =>
			rows.map(({ row }) =>
				remarksOf(row)
					.map((remark) => remark.words)
					.join("   "),
			),
		[rows],
	);
	const column = useNameColumn(names, remarks, scroller.width);
	const isRunOpened = opened?.startsWith("run:") ?? false;
	return (
		<RunRows
			runs={shown}
			place={props.place}
			scroller={scroller}
			keyOf={keyOf}
			timeOf={timeOf}
			opened={opened}
			standsAtRow={props.standsAtRow}
			className={`calls-list${props.withModel ? " with-model" : ""}`}
			style={column.style}
			component="calls-trace"
			none={props.none}
			legend={
				<Key
					parts={[
						["var(--waiting)", "waiting for the first token"],
						["var(--answer)", "answering"],
						...(props.hasFailed
							? [["var(--err)", "failed"] as [string, string]]
							: []),
					]}
				/>
			}
			head={(clock) => (
				<>
					<span>call</span>
					<span>step</span>
					<span className="calls-model">model</span>
					<span className="clock-head">{clock}</span>
					<span className="r">time</span>
					<span className="r calls-io">in</span>
					<span className="r calls-io">out</span>
					<span className="r">cost</span>
				</>
			)}
			row={(each, { lane }) => (
				<CallsRow
					each={each}
					lane={lane}
					column={column}
					decimals={props.decimals}
					open={each.key === opened}
					isStep={!isRunOpened}
					onToggle={() =>
						props.onOpen(each.key === opened ? undefined : each.key)
					}
				/>
			)}
			strip={{
				itemsOf: stripItemsOf,
				picked: opened,
				onPick: (key, { rows }) => {
					if (rows.some((each) => each.key === key && isOpenable(each)))
						props.onOpen(key);
				},
			}}
		/>
	);
}

const stripItemsOf = ({ rows }: ListedRun<Placed>): StripItem[] =>
	rows.flatMap((each) => {
		const time = timeOf(each);
		if (!time) return [];
		return [
			{
				id: each.key,
				...time,
				parts: partsOf(each),
				title: titleOf(each),
				...(isModelCall(each.row) ? {} : { tone: "thin" as const }),
			},
		];
	});

/** A call's time in its parts: waiting for the first token, then answering. */
function partsOf(each: Placed): StripItem["parts"] {
	if (each.row.state === "failed") return [{ share: 1, fill: "var(--err)" }];
	if (!isModelCall(each.row) || each.firstShare === undefined)
		return [{ share: 1, fill: "var(--waiting)" }];
	return [
		{ share: each.firstShare, fill: "var(--waiting)" },
		{ share: 1 - each.firstShare, fill: "var(--answer)" },
	];
}

function titleOf(each: Placed): string {
	const { row } = each;
	return [
		row.number ?? row.name,
		pathWordsOf(row),
		row.model && modelShort(row.model),
		row.tookMs !== undefined ? clockWords(row.tookMs) : undefined,
		row.firstTokenMs !== undefined
			? `first token after ${clockWords(row.firstTokenMs)}`
			: undefined,
		row.error,
	]
		.filter(Boolean)
		.join(" · ");
}

/** A tool by its own name, a model call by its node's path. */
const nameOf = (row: CallRow): string[] =>
	isModelCall(row) ? stepPathOf(row) : [`tool ${row.name ?? row.model ?? "—"}`];

interface Remark {
	words: string;
	tone?: "err" | "warn" | "live";
}

/** What a row says beside its node only when it is not the usual: failed, cut, running, the tools it asked for. */
function remarksOf(row: CallRow): Remark[] {
	const model = isModelCall(row);
	if (row.state === "failed")
		return [{ words: row.error ?? "failed", tone: "err" }];
	if (isLiveRow(row))
		return [{ words: model ? "answering…" : "running…", tone: "live" }];
	if (!model) return row.preview ? [{ words: row.preview }] : [];
	const asked = row.tags.filter((tag) => tag.startsWith("tool_use "));
	return [
		...(row.stopAbnormal
			? [{ words: stopCellWordsOf(row), tone: "warn" as const }]
			: []),
		...(row.nestedRun ? [{ words: `in ${row.nestedRun}` }] : []),
		...(row.streamed === false ? [{ words: "not streamed" }] : []),
		...(asked.length
			? [
					{
						words: `asks ${asked.map((tag) => tag.slice("tool_use ".length)).join(", ")}`,
					},
				]
			: []),
		...(row.tags.includes("lab") ? [{ words: "has a lab" }] : []),
	];
}

function CallsRow(props: {
	each: Placed;
	lane: ClockWindow;
	column: NameColumn;
	decimals: number;
	open: boolean;
	/** The keys go from call to call: not while a run is what is opened. */
	isStep: boolean;
	onToggle: () => void;
}) {
	const { each, lane } = props;
	const { row } = each;
	const model = isModelCall(row);
	const live = isLiveRow(row);
	const span = lane.toMs - lane.fromMs || 1;
	const remarks = remarksOf(row);
	const numbers = model && !live;
	return (
		<ToolRow
			className={[
				"dt-row calls-row",
				props.open ? "open" : "",
				model ? "" : "tool",
				row.state === "failed" ? "failed" : "",
				live ? "live" : "",
			]
				.filter(Boolean)
				.join(" ")}
			component="call-row"
			address={row.address ? `gbench://${row.address}` : undefined}
			expanded={model && props.isStep ? props.open : undefined}
			attributes={{
				"data-testid": "call-row",
				"data-kind": row.kind,
				"data-state": row.state,
				"data-call": row.number ?? undefined,
				"data-open-key": each.key,
			}}
			onOpen={model ? props.onToggle : undefined}
		>
			<span className="calls-n">{row.number ?? ""}</span>
			<NameCell
				path={model ? nameOf(row) : [row.name ?? row.model ?? "—"]}
				lead={model ? undefined : "tool"}
				parents={props.column.parents}
				title={[
					row.path.length > 1
						? `${pathWordsOf(row)}, the subgraph's own step ${row.step}`
						: `${pathWordsOf(row)}, step ${row.step}`,
					...remarks.map((remark) => remark.words),
				].join(" · ")}
			>
				{model && callLabelOf(row) && (
					<span className="remark" data-testid="call-label">
						{callLabelOf(row)}
					</span>
				)}
				{remarks.map((remark) => (
					<span
						key={remark.words}
						className={remark.tone ? `remark ${remark.tone}` : "remark"}
						data-testid={remark.tone === "warn" ? "call-stop" : undefined}
					>
						{remark.tone === "live" && (
							<>
								<Live />{" "}
							</>
						)}
						{remark.words}
					</span>
				))}
			</NameCell>
			<span className="calls-model">
				{model
					? row.model
						? modelShort(row.model)
						: row.source === "state"
							? "not in state"
							: "—"
					: ""}
			</span>
			<span className="clock-lane">
				<ClockGrid lane={lane} />
				{each.fromMs !== undefined && each.toMs !== undefined && (
					<span
						className="callbar"
						title={titleOf(each)}
						style={{
							left: `${((each.fromMs - lane.fromMs) / span) * 100}%`,
							width: `${((each.toMs - each.fromMs) / span) * 100}%`,
						}}
					>
						{partsOf(each).map((part) => (
							<b
								key={part.fill}
								style={{ flexGrow: part.share, background: part.fill }}
							/>
						))}
					</span>
				)}
			</span>
			<span className="r">
				{row.source === "state" || row.tookMs === undefined
					? live
						? "…"
						: "—"
					: clockWords(row.tookMs)}
			</span>
			<span className="r calls-io">
				{numbers ? (row.inputTokens?.toLocaleString("en-US") ?? "—") : ""}
			</span>
			<span className="r calls-io">
				{numbers ? (row.outputTokens?.toLocaleString("en-US") ?? "—") : ""}
			</span>
			<span className="r" data-testid="call-cost">
				{numbers && (
					<ColumnDollars
						dollars={row.cost}
						decimals={props.decimals}
						missing={missingCostWordsOf(row.costWhy)}
					/>
				)}
			</span>
		</ToolRow>
	);
}
