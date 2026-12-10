// The Calls tool (one-design US3, prototype `calls-trace`): the run's model calls and tool calls in order, one opened
// inline. Custom events are not here: they are counted, and live in Client.
import {
	type CallCapture,
	type CallRow,
	type CallState,
	isLiveRow,
	isModelCall,
	missingCostWordsOf,
	noCallWordsOf,
	type RunDetail,
	type ServerCaptureState,
} from "@graph-bench/contracts";
import { Fragment, useEffect, useMemo, useState } from "react";
import { countOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import { DevRow, DevTool, matchesFilter } from "../lib/dev-tool";
import { KindChips } from "../lib/kind-chips";
import { localTimeOf } from "../lib/local-time";
import { CallView } from "./call-view";
import { callsCaptureNoteOf } from "./calls-capture-note";
import { captureOffWordsOf } from "./capture-off-words";
import { OutcomeTag } from "./outcome-tag";
import { stopCellWordsOf, stopCountsWordsOf } from "./stop-words";
import type { OpenedCall } from "./use-run-calls";
import "./calls-tool.css";

const clockOf = (iso: string | undefined) => (iso ? localTimeOf(iso) : "—");
const pathOf = (row: CallRow) => row.path.join(" › ") || row.node;

type CallKindName = "model" | "tool";

/** The calls of the trace: a custom row is no call, the run's custom events are Client's. */
const isTraceCall = (row: CallRow): boolean => row.kind !== "custom";

/** How many custom events the run's rows hold: a folded row holds its events. */
const customEventsOf = (rows: CallRow[]): number =>
	rows
		.filter((row) => row.kind === "custom")
		.reduce((sum, row) => sum + (row.events ?? 1), 0);

const textsOf = (row: CallRow): string[] => [
	pathOf(row),
	row.model ?? "",
	row.name ?? "",
	row.node,
];

/** Seconds, as the prototype's `time` and `first token` columns write them. */
const secondsOf = (ms: number, digits: number) =>
	`${(ms / 1000).toFixed(digits)} s`;

export function CallsTool(props: {
	run: RunDetail;
	rows: CallRow[];
	/** The rows are still being read: the table's header, no rows (experience-fixes#D13). */
	rowsReading?: boolean;
	opened?: OpenedCall;
	/** The opened call's address part, `0002`. */
	openedNumber?: string;
	/** The capture hook's state in the run's server: what the footer says of calls it cannot see. */
	capture?: ServerCaptureState;
	onOpen: (callNumber: string | undefined) => void;
	/** Opens one of the call's labs on the Experiments screen (call-labs#D27). */
	onOpenLab?: (name: string) => void;
	/** Opens the Client tool, where the run's custom events are. */
	onOpenClient?: () => void;
}) {
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const traceRows = useMemo(() => props.rows.filter(isTraceCall), [props.rows]);
	const customEvents = customEventsOf(props.rows);
	const fromState = props.run.callsFrom === "state";
	const modelCount = traceRows.filter(isModelCall).length;
	const toolCount = traceRows.length - modelCount;
	const address = `${props.run.graphId}/${props.run.name}`;
	const lastSeq = traceRows.at(-1)?.seq;

	// The page follows: the newest row is kept in view (G2-D4).
	useEffect(() => {
		if (lastSeq !== undefined)
			document
				.getElementById(`call-seq-${lastSeq}`)
				?.scrollIntoView({ block: "nearest" });
	}, [lastSeq]);

	const toggle = (row: CallRow) => {
		const number = row.number;
		if (number === null) return;
		props.onOpen(props.openedNumber === number ? undefined : number);
	};
	return (
		<div
			className="calls-tool"
			data-component="calls-trace"
			data-testid="calls-tool"
		>
			<DevTool
				name="calls"
				testId="calls-frame"
				header={{
					title: "Calls",
					sub: "model calls · tool calls · graph ↔ model / tools",
					cli: `gbench show ${address}`,
				}}
				context={`${address}/calls · ${traceRows.length} calls · ${modelCount} model · ${toolCount} tool${fromState ? " · from the run's state" : ""}`}
				placeholder="filter calls: node, model, tool"
				extra={
					<>
						<KindChips
							kinds={(["model", "tool"] as CallKindName[]).map((kind) => ({
								kind,
								count: kind === "model" ? modelCount : toolCount,
							}))}
							pressed={kinds}
							onToggle={(kind) =>
								setKinds((held) => {
									const next = new Set(held);
									if (!next.delete(kind)) next.add(kind);
									return next;
								})
							}
						/>
						<CallStops run={props.run} />
					</>
				}
			>
				{(filter) => {
					const shown = traceRows.filter(
						(row) =>
							(kinds.size === 0 || kinds.has(row.kind)) &&
							matchesFilter(filter, ...textsOf(row)),
					);
					return (
						<div className="dt-pane">
							{props.onOpenClient && (
								<div className="calls-count-link">
									<button
										type="button"
										className="calls-to-client"
										data-testid="calls-custom-count"
										title="the graph's custom stream events are in Client"
										onClick={props.onOpenClient}
									>
										{customEvents} custom events → Client
									</button>
								</div>
							)}
							<CaptureOffNotice run={props.run} serverCapture={props.capture} />
							{fromState && <OutsideRunNote graphId={props.run.graphId} />}
							{props.run.readFromState && (
								<ReadFromStateNote after={props.run.readFromState.after} />
							)}
							<div className="calls-legend">
								<span>
									<b className="calls-src exact">exact</b> recorded by the
									capture hook, as sent
								</span>
								<span>
									<b className="calls-src stream">from stream</b> rebuilt from
									the run stream, no wire bytes
								</span>
								<span>
									<b>first token</b> only when streamed
								</span>
							</div>
							<CallsHead />
							{props.rowsReading ? null : traceRows.length === 0 ? (
								<div className="dt-none" data-testid="calls-empty">
									{noCallWordsOf(props.run.callsFrom)}
								</div>
							) : (
								<div className="dt-list" data-testid="calls-table">
									{shown.map((row) => {
										const number = row.number;
										const isOpen =
											number !== null && number === props.openedNumber;
										return (
											<Fragment key={row.seq}>
												<CallsRow
													row={row}
													open={isOpen}
													onToggle={() => toggle(row)}
												/>
												{isOpen && (
													<div className="calls-open">
														<OpenedCallView
															opened={props.opened}
															onOpenLab={props.onOpenLab}
														/>
													</div>
												)}
											</Fragment>
										);
									})}
								</div>
							)}
							{filter.trim() !== "" &&
								shown.length === 0 &&
								traceRows.length > 0 && (
									<div className="dt-none" data-testid="calls-no-match">
										no call matches “<b>{filter}</b>”
									</div>
								)}
							<div className="dt-foot" data-testid="calls-foot">
								{shown.length} of {traceRows.length} calls · the {customEvents}{" "}
								custom events of this run are not in this trace
								{props.onOpenClient && (
									<>
										:{" "}
										<button
											type="button"
											className="calls-to-client"
											onClick={props.onOpenClient}
										>
											Client →
										</button>
									</>
								)}{" "}
								·{" "}
								<span data-testid="calls-capture-note">
									{callsCaptureNoteOf(props.capture)}
								</span>
							</div>
						</div>
					);
				}}
			</DevTool>
		</div>
	);
}

/** The columns of the trace (prototype `call-row`): caret, #, node@step, model · effort, capture, streamed, stop, first token, time, in / out, cache read / written, cost. */
function CallsHead() {
	return (
		<div className="dt-head" data-testid="calls-head">
			<span />
			<span>#</span>
			<span>node@step</span>
			<span>model · effort</span>
			<span>capture</span>
			<span>streamed</span>
			<span title="the API's stop_reason: why the reply ended">stop</span>
			<span className="r">first token</span>
			<span className="r">time</span>
			<span className="r">in / out</span>
			<span className="r">cache read / written</span>
			<span className="r calls-cost">cost</span>
		</div>
	);
}

/** An outside run: its calls as its state keeps them (calls#D18, US4, prototype `OutsideRunNote`): the note, then the command apart, to copy. */
function OutsideRunNote(props: { graphId: string }) {
	return (
		<div className="note" data-testid="calls-outside-note">
			<p>
				started by the developer's app · its calls as its state keeps them:
				model, usage and answer · their requests and timing come with a run the
				bench starts
			</p>
			<code className="whole" data-testid="calls-outside-command">
				gbench run {props.graphId} --input '@last'
			</code>
		</div>
	);
}

/** A model call's model; a state call whose state kept none says so (US4, U21). */
function modelWordsOf(row: CallRow): string {
	if (row.model) return row.model;
	return row.source === "state" ? "not in state" : "—";
}

const SOURCE_WORDS: Record<CallCapture, { words: string; title: string }> = {
	exact: {
		words: "exact",
		title:
			"captured by the capture hook: the request as sent, the reply as received",
	},
	stream: {
		words: "from stream",
		title:
			"rebuilt from the run stream: messages as LangChain saw them, usage; no wire bytes",
	},
	state: {
		words: "from state",
		title: "only what the run's state carries: no request",
	},
};

/** Where a row's content came from: a model call's capture, a tool's stream events. */
function SourceCell(props: { row: CallRow }) {
	const { row } = props;
	if (!isModelCall(row))
		return (
			<span className="calls-src stream" title="from the stream's tool events">
				from stream
			</span>
		);
	if (!row.capture) return <span className="f">—</span>;
	const source = SOURCE_WORDS[row.capture];
	return (
		<span
			className={`calls-src ${row.capture === "exact" ? "exact" : "stream"}`}
			title={source.title}
			data-testid="capture-source"
		>
			{source.words}
		</span>
	);
}

/** How the reply arrived: in chunks, at once, or not known (a state call, a tool). */
function DeliveryCell(props: { row: CallRow }) {
	const { row } = props;
	if (!isModelCall(row) || row.streamed === undefined)
		return <span className="f">—</span>;
	return row.streamed ? (
		<span title="the reply arrived in chunks">streamed</span>
	) : (
		<span
			className="calls-not-streamed"
			title="the reply arrived at once: start and end only"
		>
			not streamed
		</span>
	);
}

const tokensOf = (tokens: number | null | undefined) =>
	tokens == null ? "—" : tokens.toLocaleString();

/** A model call's stop reason, flagged `⚠` when the answer says it ended abnormally (field-019#D13); `—` with no reply or for a tool. */
function StopCell(props: { row: CallRow }) {
	const { row } = props;
	if (!isModelCall(row)) return <span className="f">—</span>;
	const words = stopCellWordsOf(row);
	if (words === "—")
		return (
			<span className="f" data-testid="call-stop">
				—
			</span>
		);
	return (
		<span
			className={row.stopAbnormal ? "calls-stop abnormal" : "calls-stop f"}
			title={
				row.stopAbnormal
					? `the reply did not finish: ${row.stopReason}`
					: "the reply finished"
			}
			data-testid="call-stop"
		>
			{words}
		</span>
	);
}

/** The run's stop reasons counted per node, in the Calls bar (prototype `call-stops`): served counts, none made here. */
function CallStops(props: { run: RunDetail }) {
	const words = stopCountsWordsOf(props.run);
	if (!words) return null;
	return (
		<span
			className="calls-stops"
			data-component="call-stops"
			data-testid="call-stops"
			title="stop reasons over this run, per node; the same counts in gbench show"
		>
			stop: {words}
		</span>
	);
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

function CallsRow(props: {
	row: CallRow;
	open: boolean;
	onToggle: () => void;
}) {
	const { row } = props;
	const model = isModelCall(row);
	const fromState = row.source === "state";
	return (
		<DevRow
			className={[
				"dt-row calls-row",
				props.open ? "open" : "",
				row.state === "failed" ? "failed" : "",
				isLiveRow(row) ? "live" : "",
			]
				.filter(Boolean)
				.join(" ")}
			id={`call-seq-${row.seq}`}
			component="call-row"
			address={row.address ? `gbench://${row.address}` : undefined}
			expanded={props.open}
			attributes={{
				"data-testid": "call-row",
				"data-kind": row.kind,
				"data-state": row.state,
				"data-call": row.number ?? undefined,
			}}
			onOpen={props.onToggle}
		>
			<span className="dt-caret">{props.open ? "▾" : "▸"}</span>
			<span className="f">{row.number ?? "—"}</span>
			<code
				className="calls-node"
				title={fromState ? undefined : `sent ${clockOf(row.sentAt)}`}
			>
				{pathOf(row)}@{row.step}
			</code>
			<span className="calls-call">
				{model ? (
					<>
						<b>{modelWordsOf(row)}</b> ·{" "}
						{row.effort ?? <span className="f">—</span>}
					</>
				) : (
					<>
						<span className="calls-kind k-tool">tool</span>{" "}
						<b>{row.name ?? row.model ?? "—"}</b>
					</>
				)}
				<RowTags row={row} />
			</span>
			<SourceCell row={row} />
			<DeliveryCell row={row} />
			<StopCell row={row} />
			<span className="r" data-testid="call-first-token">
				{model && row.streamed && row.firstTokenMs !== undefined
					? `+${secondsOf(row.firstTokenMs, 2)}`
					: "—"}
			</span>
			<span className="r">
				{fromState || row.tookMs === undefined
					? isLiveRow(row)
						? "…"
						: "—"
					: secondsOf(row.tookMs, model ? 1 : 3)}
			</span>
			<span className="r">
				{model
					? `${row.inputTokens?.toLocaleString() ?? "—"} / ${row.outputTokens?.toLocaleString() ?? "—"}`
					: "—"}
			</span>
			<span className="r" title="cache read / cache written">
				{model && !isLiveRow(row)
					? `${tokensOf(row.read)} / ${tokensOf(row.written)}`
					: "—"}
			</span>
			<span
				className="r calls-cost"
				data-testid="call-cost"
				title={
					model && !isLiveRow(row) && row.cost == null
						? missingCostWordsOf(row.costWhy)
						: undefined
				}
			>
				{model && !isLiveRow(row) ? <DenseDollars dollars={row.cost} /> : "—"}
			</span>
		</DevRow>
	);
}

/** What a row says beside its name: its cache outcome, the tools it asked for, its state; a tool's output cut. */
function RowTags(props: { row: CallRow }) {
	const { row } = props;
	switch (row.kind) {
		case "model":
			return (
				<>
					<OutcomeTag call={row} onRow />
					{row.tags.map((tag) => (
						<span key={tag} className="tg tool">
							{tag}
						</span>
					))}
					<StateTag row={row} />
				</>
			);
		case "tool":
			return (
				<>
					{row.preview && <span className="tg tool">→ {row.preview}</span>}
					<StateTag row={row} />
				</>
			);
		case "custom":
			return null;
		default: {
			const unknownKind: never = row.kind;
			throw new Error(`a call of an unknown kind: ${String(unknownKind)}`);
		}
	}
}

/** A row's state as the table draws it (calls#D17): its row class, and its tag's tone and words. */
function stateLookOf(state: CallState): {
	rowClass: string;
	tone: string;
	words?: string;
} {
	switch (state) {
		case "answering":
			return { rowClass: "", tone: "waiting", words: "answering…" };
		case "running":
			return { rowClass: "", tone: "waiting", words: "running…" };
		case "ended":
			return { rowClass: "", tone: "read" };
		case "failed":
			return { rowClass: "failed", tone: "err", words: "failed" };
		default: {
			const unknownState: never = state;
			throw new Error(`a call in an unknown state: ${String(unknownState)}`);
		}
	}
}

/** A row's state tag; an ended model call has none, an ended tool reads finished. */
function StateTag(props: { row: CallRow }) {
	const look = stateLookOf(props.row.state);
	const model = isModelCall(props.row);
	const words =
		look.words === "failed"
			? `${model ? "failed" : "tool-error"}${props.row.error ? ` · ${props.row.error}` : ""}`
			: (look.words ?? (model ? undefined : "finished"));
	return words ? <span className={`tg ${look.tone}`}>{words}</span> : null;
}

/** The call asked for, or the state of its reading: never another call's content, never a wait without an end (V4-2). */
export function OpenedCallView(props: {
	opened?: OpenedCall;
	onOpenLab?: (name: string) => void;
}) {
	const opened = props.opened ?? { reading: "pending" };
	switch (opened.reading) {
		case "done":
			return <CallView call={opened.detail} onOpenLab={props.onOpenLab} />;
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

/** A bench run whose later calls came from its thread's state, the bench having been down while it ran (calls#D35, V4-17). */
function ReadFromStateNote(props: { after: string | null }) {
	return (
		<div className="note" data-testid="calls-read-from-state">
			{props.after
				? `calls after ${props.after} read from its state: the bench was down while it ran`
				: "calls read from its state: the bench was down while it ran"}
		</div>
	);
}
