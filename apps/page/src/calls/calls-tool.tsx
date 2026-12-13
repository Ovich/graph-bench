// The Calls tool: the run's model and tool calls in order, each with its time drawn on the run's clock, and the call
// opened beside them. A row holds what is compared down the list; what is the same for every call is said once above,
// and the rest (capture, delivery, first token, stop, parameters) is the opened call's. A row says only what is abnormal.
import {
	type CallRow,
	isLiveRow,
	isModelCall,
	missingCostWordsOf,
	noCallWordsOf,
	type RunDetail,
	type ServerCaptureState,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useState } from "react";
import { countOf } from "../lib/amount-words";
import {
	ClockGrid,
	ClockHead,
	type ClockWindow,
	clockWords,
	RunStrip,
	type StripItem,
	useRunClock,
	useWidth,
} from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { DevRow, DevTool, matchesFilter } from "../lib/dev-tool";
import { KindChips } from "../lib/kind-chips";
import { NameCell, type NameColumn, useNameColumn } from "../lib/name-cell";
import { NodeFilter } from "../lib/node-filter";
import {
	Fact,
	InspectorHead,
	Key,
	Split,
	useOpenedRow,
	useOverflowsClosed,
} from "../lib/pane";
import { CallView } from "./call-view";
import { captureOffWordsOf } from "./capture-off-words";
import { stopCellWordsOf } from "./stop-words";
import type { OpenedCall } from "./use-run-calls";
import "./calls-tool.css";

const pathOf = (row: CallRow) => row.path.join(" › ") || row.node;
const nodeOf = (row: CallRow) => row.path.join("/") || row.node;

/** The calls of the trace: a custom row is no call, the run's custom events are Client's. */
const isTraceCall = (row: CallRow): boolean => row.kind !== "custom";

/** How many custom events the run's rows hold: a folded row holds its events. */
const customEventsOf = (rows: CallRow[]): number =>
	rows
		.filter((row) => row.kind === "custom")
		.reduce((sum, row) => sum + (row.events ?? 1), 0);

const textsOf = (row: CallRow): string[] => [
	row.number ?? "",
	pathOf(row),
	row.model ?? "",
	row.name ?? "",
	row.state,
	row.stopReason ?? "",
];

/** The model without its maker's prefix: `opus-5-5`. */
export const modelShort = (model: string) => model.replace(/^claude-/, "");

/** A call on the run's clock, in ms from the run's start; undefined where the stream gave no time. */
interface Placed {
	row: CallRow;
	fromMs?: number;
	toMs?: number;
	/** Where the first token came, as a share of the call's time. */
	firstShare?: number;
}

function placedOf(rows: CallRow[], run: RunDetail): Placed[] {
	const start = Date.parse(run.startedAt);
	return rows.map((row) => {
		if (!row.sentAt) return { row };
		const fromMs = Math.max(0, Date.parse(row.sentAt) - start);
		// a call with no end is drawn to now only while it runs
		const tookMs =
			row.tookMs ??
			(isLiveRow(row) ? Math.max(0, Date.now() - start - fromMs) : 0);
		return {
			row,
			fromMs,
			toMs: fromMs + tookMs,
			...(row.firstTokenMs !== undefined && tookMs > 0
				? { firstShare: Math.min(1, row.firstTokenMs / tookMs) }
				: {}),
		};
	});
}

export function CallsTool(props: {
	run: RunDetail;
	rows: CallRow[];
	/** The rows are still being read (experience-fixes#D13). */
	rowsReading?: boolean;
	opened?: OpenedCall;
	/** The opened call's address part, `0002`. */
	openedNumber?: string;
	/** The capture hook's state in the run's server. */
	capture?: ServerCaptureState;
	onOpen: (callNumber: string | undefined) => void;
	/** Opens one of the call's labs on the Experiments screen (call-labs#D27). */
	onOpenLab?: (name: string) => void;
	/** Opens the Client tool, where the run's custom events are. */
	onOpenClient?: () => void;
}) {
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const [node, setNode] = useState<string>();
	const placed = useMemo(
		() => placedOf(props.rows.filter(isTraceCall), props.run),
		[props.rows, props.run],
	);
	const models = [
		...new Set(
			placed.flatMap(({ row }) =>
				isModelCall(row) && row.model ? [row.model] : [],
			),
		),
	];
	const modelCount = placed.filter(({ row }) => isModelCall(row)).length;
	const toolCount = placed.length - modelCount;
	const openedRow = placed.find(
		({ row }) => row.number !== null && row.number === props.openedNumber,
	)?.row;
	return (
		<DevTool
			name="calls"
			className="calls-tool fill"
			testId="calls-tool"
			followsKeys={openedRow !== undefined}
			context={`${props.run.graphId}/${props.run.name}/calls · ${placed.length} calls`}
			facts={
				<CallsFacts
					run={props.run}
					placed={placed}
					models={models}
					opened={props.openedNumber}
					customEvents={customEventsOf(props.rows)}
					onOpenClient={props.onOpenClient}
					onOpen={props.onOpen}
				/>
			}
			placeholder="Filter calls"
			extra={
				<>
					{toolCount > 0 && (
						<KindChips
							kinds={[
								{ kind: "model", count: modelCount },
								{ kind: "tool", count: toolCount },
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
						nodes={placed.map(({ row }) => nodeOf(row))}
						node={node}
						onNode={setNode}
					/>
				</>
			}
		>
			{(filter) => {
				const shown = placed.filter(
					({ row }) =>
						(kinds.size === 0 || kinds.has(row.kind)) &&
						(node === undefined || nodeOf(row) === node) &&
						matchesFilter(filter, ...textsOf(row)),
				);
				const numbers = shown.flatMap(({ row }) =>
					row.number ? [row.number] : [],
				);
				const at = numbers.indexOf(props.openedNumber ?? "");
				const openAt = (index: number) => {
					const next = at < 0 ? undefined : numbers[index];
					return next ? () => props.onOpen(next) : undefined;
				};
				return (
					<Split
						label="the call opened"
						onClose={() => props.onOpen(undefined)}
						inspectorKey={props.openedNumber}
						inspector={
							openedRow && (
								<>
									<InspectorHead
										title={<CallTitle row={openedRow} />}
										onPrevious={openAt(at - 1)}
										onNext={openAt(at + 1)}
										onClose={() => props.onOpen(undefined)}
									/>
									<OpenedCallView
										opened={props.opened}
										onOpenLab={props.onOpenLab}
									/>
								</>
							)
						}
					>
						<CallsList
							run={props.run}
							placed={placed}
							shown={shown}
							filter={filter}
							reading={props.rowsReading}
							withModel={models.length > 1}
							capture={props.capture}
							openedNumber={props.openedNumber}
							onOpen={props.onOpen}
						/>
					</Split>
				);
			}}
		</DevTool>
	);
}

/** An opened call's name, the same wherever a call opens. */
export function CallTitle(props: {
	row: Pick<CallRow, "number" | "path" | "node">;
}) {
	return (
		<>
			<span>{pathOf(props.row as CallRow)}</span>
			<small>{props.row.number}</small>
		</>
	);
}

/** The page's line: what is not the same from run to run, and what went wrong, named. The run's count and cost are the header's. */
function CallsFacts(props: {
	run: RunDetail;
	placed: Placed[];
	models: string[];
	opened?: string;
	customEvents: number;
	onOpenClient?: () => void;
	onOpen: (number: string) => void;
}) {
	const model = props.placed.filter(({ row }) => isModelCall(row));
	const failed = props.placed.filter(({ row }) => row.state === "failed");
	const cut = model.filter(({ row }) => row.stopAbnormal);
	const live = props.placed.filter(({ row }) => isLiveRow(row));
	const longest = model.reduce<CallRow | undefined>(
		(held, { row }) => ((row.tookMs ?? 0) > (held?.tookMs ?? 0) ? row : held),
		undefined,
	);
	const nodes = new Set(model.map(({ row }) => nodeOf(row))).size;
	if (props.placed.length === 0) return <Fact value="0" label="calls" lead />;
	return (
		<>
			<Fact
				lead
				value={model.length}
				label={`${model.length === 1 ? "model call" : "model calls"} in ${countOf(nodes, "node")}`}
			/>
			{live.length > 0 && <Fact value={live.length} label="running now" />}
			<FactLink
				tone="err"
				calls={failed}
				words={`${failed.length} failed`}
				opened={props.opened}
				onOpen={props.onOpen}
			/>
			<FactLink
				tone="warn"
				calls={cut}
				words={`${cut.length} cut by ${[...new Set(cut.map(({ row }) => row.stopReason))].join(", ")}`}
				opened={props.opened}
				onOpen={props.onOpen}
			/>
			{longest?.number && longest.tookMs !== undefined && model.length > 1 && (
				<span className="fact">
					longest{" "}
					<button
						type="button"
						onClick={() => props.onOpen(longest.number as string)}
					>
						{longest.number} {longest.node}
					</button>{" "}
					<b>{clockWords(longest.tookMs)}</b>
				</span>
			)}
			{props.models.length === 1 && (
				<Fact
					value={modelShort(props.models[0] as string)}
					label="throughout"
				/>
			)}
			{props.customEvents > 0 && props.onOpenClient && (
				<span className="fact">
					<button
						type="button"
						data-testid="calls-custom-count"
						title="the graph's custom stream events are in Client"
						onClick={props.onOpenClient}
					>
						{countOf(props.customEvents, "custom event")}
					</button>
				</span>
			)}
		</>
	);
}

/** A count of calls that opens them: the first, then at each press the next. */
function FactLink(props: {
	tone: "err" | "warn";
	calls: Placed[];
	words: string;
	opened?: string;
	onOpen: (number: string) => void;
}) {
	const numbers = props.calls.flatMap(({ row }) =>
		row.number ? [row.number] : [],
	);
	if (props.calls.length === 0) return null;
	const next =
		numbers[(numbers.indexOf(props.opened ?? "") + 1) % numbers.length];
	return (
		<span className={`fact ${props.tone}`}>
			<button
				type="button"
				disabled={next === undefined}
				title={`open ${next}`}
				onClick={() => next && props.onOpen(next)}
			>
				{props.words}
			</button>
		</span>
	);
}

/** The key and the head above the rows, and the space under them. */
const LIST_REST = 70;

function CallsList(props: {
	run: RunDetail;
	placed: Placed[];
	shown: Placed[];
	filter: string;
	reading?: boolean;
	withModel: boolean;
	capture?: ServerCaptureState;
	openedNumber?: string;
	onOpen: (number: string | undefined) => void;
}) {
	const { placed, shown } = props;
	const { ref: scroller, width } = useWidth<HTMLDivElement>();
	const spanMs = Math.max(1, ...placed.map((each) => each.toMs ?? 0));
	const long = useOverflowsClosed(scroller, shown.length, LIST_REST);
	const { lane, inView } = useRunClock(
		scroller,
		spanMs,
		long,
		`${shown.length}:${shown[0]?.row.seq}`,
	);
	useOpenedRow(scroller, props.openedNumber);
	const names = useMemo(() => shown.map(({ row }) => nameOf(row)), [shown]);
	const remarks = useMemo(
		() =>
			shown.map(({ row }) =>
				remarksOf(row)
					.map((remark) => remark.words)
					.join("   "),
			),
		[shown],
	);
	const column = useNameColumn(names, remarks, width);
	const decimals = decimalsOf(placed.map(({ row }) => row.cost));
	const failed = placed.some(({ row }) => row.state === "failed");
	const items = useMemo(
		(): StripItem[] =>
			shown.flatMap((each) => {
				if (each.fromMs === undefined || each.toMs === undefined) return [];
				return [
					{
						id: String(each.row.seq),
						fromMs: each.fromMs,
						toMs: each.toMs,
						parts: partsOf(each),
						title: titleOf(each),
						...(isModelCall(each.row) ? {} : { tone: "thin" as const }),
					},
				];
			}),
		[shown],
	);
	const lastSeq = placed.at(-1)?.row.seq;
	const running = props.run.status === "running";
	// A run in progress keeps its newest row in view; an ended one opens at its start.
	useEffect(() => {
		if (running && lastSeq !== undefined)
			document
				.getElementById(`call-seq-${lastSeq}`)
				?.scrollIntoView({ block: "nearest" });
	}, [lastSeq, running]);
	const openSeq = (seq: string) => {
		const row = placed.find((each) => String(each.row.seq) === seq)?.row;
		if (row?.number) props.onOpen(row.number);
		else
			document
				.getElementById(`call-seq-${seq}`)
				?.scrollIntoView({ block: "center" });
	};
	return (
		<>
			<CaptureOffNotice run={props.run} serverCapture={props.capture} />
			{props.run.readFromState && (
				<div className="calls-capture-off" data-testid="calls-read-from-state">
					{props.run.readFromState.after
						? `calls after ${props.run.readFromState.after} read from its state: the bench was down while it ran`
						: "calls read from its state: the bench was down while it ran"}
				</div>
			)}
			{long && items.length > 0 && (
				<RunStrip
					items={items}
					spanMs={spanMs}
					shown={inView}
					picked={String(
						placed.find(({ row }) => row.number === props.openedNumber)?.row
							.seq ?? "",
					)}
					label={`${items.length} calls over ${clockWords(spanMs)}`}
					onPick={openSeq}
					onMoment={(ms) => scrollToMoment(scroller.current, ms)}
				/>
			)}
			{placed.length > 0 && (
				<Key
					parts={[
						["var(--waiting)", "waiting for the first token"],
						["var(--answer)", "answering"],
						...(failed ? [["var(--err)", "failed"] as [string, string]] : []),
					]}
				/>
			)}
			<div
				className={`dt-pane list calls-list${props.withModel ? " with-model" : ""}`}
				ref={scroller}
				style={column.style}
				data-component="calls-trace"
			>
				{placed.length > 0 && (
					<div className="dt-head" data-testid="calls-head">
						<span>call</span>
						<span>node</span>
						<span className="calls-model">model</span>
						<span className="clock-head">
							<ClockHead lane={lane} whole={!long} />
						</span>
						<span className="r">time</span>
						<span className="r calls-io">in</span>
						<span className="r calls-io">out</span>
						<span className="r">cost</span>
					</div>
				)}
				{props.reading ? null : placed.length === 0 ? (
					<div className="dt-none" data-testid="calls-empty">
						{noCallWordsOf(props.run.callsFrom)}
					</div>
				) : (
					<div className="dt-list" data-testid="calls-table">
						{shown.map((each) => (
							<CallsRow
								key={each.row.seq}
								each={each}
								lane={lane}
								column={column}
								decimals={decimals}
								open={
									each.row.number !== null &&
									each.row.number === props.openedNumber
								}
								onToggle={() => {
									if (each.row.number === null) return;
									props.onOpen(
										props.openedNumber === each.row.number
											? undefined
											: each.row.number,
									);
								}}
							/>
						))}
					</div>
				)}
				{shown.length === 0 && placed.length > 0 && (
					<div className="dt-none" data-testid="calls-no-match">
						No call matches{" "}
						{props.filter ? <b>{props.filter}</b> : "this filter"}.
					</div>
				)}
			</div>
		</>
	);
}

/** The first row still running at this moment, at the list's top. */
export function scrollToMoment(scroller: HTMLElement | null, ms: number) {
	const rows = [
		...(scroller?.querySelectorAll<HTMLElement>("[data-from]") ?? []),
	];
	const row = rows.find((each) => Number(each.dataset.to) >= ms) ?? rows.at(-1);
	if (!scroller || !row) return;
	const head = scroller.querySelector<HTMLElement>(".dt-head");
	scroller.scrollTop +=
		row.getBoundingClientRect().top -
		scroller.getBoundingClientRect().top -
		(head?.offsetHeight ?? 0);
}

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
		pathOf(row),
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

/** The notice above the trace when not every model call is exact (prototype `capture-off`, field-019#D3). */
function CaptureOffNotice(props: {
	run: RunDetail;
	serverCapture: ServerCaptureState | undefined;
}) {
	const words = captureOffWordsOf(props.run.captureCounts, props.serverCapture);
	if (!words) return null;
	return (
		<div
			className="calls-capture-off"
			data-component="capture-off"
			data-testid="capture-off"
		>
			{words}
		</div>
	);
}

/** A tool by its own name, a model call by its node's path. */
const nameOf = (row: CallRow): string[] =>
	isModelCall(row)
		? row.path.length
			? row.path
			: [row.node]
		: [`tool ${row.name ?? row.model ?? "—"}`];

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
		<DevRow
			className={[
				"dt-row calls-row",
				props.open ? "open" : "",
				model ? "" : "tool",
				row.state === "failed" ? "failed" : "",
				live ? "live" : "",
			]
				.filter(Boolean)
				.join(" ")}
			id={`call-seq-${row.seq}`}
			component="call-row"
			address={row.address ? `gbench://${row.address}` : undefined}
			expanded={model ? props.open : undefined}
			attributes={{
				"data-testid": "call-row",
				"data-kind": row.kind,
				"data-state": row.state,
				"data-call": row.number ?? undefined,
				"data-open-key": row.number ?? undefined,
				"data-from": each.fromMs?.toString(),
				"data-to": each.toMs?.toString(),
			}}
			onOpen={props.onToggle}
		>
			<span className="calls-n">{row.number ?? ""}</span>
			<NameCell
				path={model ? nameOf(row) : [row.name ?? row.model ?? "—"]}
				lead={model ? undefined : "tool"}
				parents={props.column.parents}
				title={[
					row.path.length > 1
						? `${pathOf(row)}, the subgraph's own step ${row.step}`
						: `${pathOf(row)}, step ${row.step}`,
					...remarks.map((remark) => remark.words),
				].join(" · ")}
			>
				{remarks.map((remark) => (
					<span
						key={remark.words}
						className={remark.tone ? `remark ${remark.tone}` : "remark"}
						data-testid={remark.tone === "warn" ? "call-stop" : undefined}
					>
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
		</DevRow>
	);
}

/** The call asked for, or the state of its reading: never another call's content, never a wait without an end (V4-2). */
export function OpenedCallView(props: {
	opened?: OpenedCall;
	/** The page already says what the cache gave this call (Cache). */
	withoutCache?: boolean;
	onOpenLab?: (name: string) => void;
}) {
	const opened = props.opened ?? { reading: "pending" };
	switch (opened.reading) {
		case "done":
			return (
				<CallView
					call={opened.detail}
					onOpenLab={props.onOpenLab}
					withoutCache={props.withoutCache}
				/>
			);
		case "pending":
			return (
				<div className="f call-reading" data-testid="call-reading">
					reading the call…
				</div>
			);
		case "failed":
			return (
				<div className="f call-reading" data-testid="call-read-failed">
					the call could not be read ({opened.problem}); trying again
				</div>
			);
		default: {
			const unknownReading: never = opened;
			throw new Error(`an unknown reading: ${String(unknownReading)}`);
		}
	}
}
