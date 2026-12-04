// The Calls tool (calls#D21, prototype v17 `trace()`): the run's calls, tools and custom events in run order, one opened inline.
import {
	type CallRow,
	type CallState,
	type CallsFrom,
	isLiveRow,
	isModelCall,
	type RunDetail,
} from "@graph-bench/contracts";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { dollarsOf, noPriceWordsOf } from "../lib/amount-words";
import { isPageKey, releaseFocusAfterPointer } from "../lib/page-key";
import { CallView } from "./call-view";
import { OutcomeTag } from "./outcome-tag";
import type { OpenedCall } from "./use-run-calls";
import "./calls-tool.css";

type CallsOrder = "as-sent" | "by-node";

const clockOf = (iso: string | undefined) =>
	iso ? new Date(iso).toLocaleTimeString([], { hour12: false }) : "—";
const pathOf = (row: CallRow) => row.path.join(" › ") || row.node;

function matches(row: CallRow, filter: string): boolean {
	const typed = filter.trim().toLowerCase();
	if (!typed) return true;
	return [pathOf(row), row.model ?? "", row.name ?? ""].some((text) =>
		text.toLowerCase().includes(typed),
	);
}

export function CallsTool(props: {
	run: RunDetail;
	rows: CallRow[];
	opened?: OpenedCall;
	/** The opened call's address part, `0002`. */
	openedNumber?: string;
	following: boolean;
	onOpen: (callNumber: string | undefined) => void;
}) {
	const [order, setOrder] = useState<CallsOrder>("as-sent");
	const [filter, setFilter] = useState("");
	const [selected, setSelected] = useState<number | null>(null);
	const shownRows = useMemo(
		() => props.rows.filter((row) => matches(row, filter)),
		[props.rows, filter],
	);
	const groups = useMemo(() => groupsOf(shownRows, order), [shownRows, order]);
	const ordered = groups.flatMap((group) => group.rows);
	const lastRowRef = useRef<HTMLTableRowElement | null>(null);
	const fromState = props.run.callsFrom === "state";
	const callCount = props.run.calls;
	const toolCount = props.run.tools;

	// While following, the newest row is kept in view (G2-D4).
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new row is what moves the view.
	useEffect(() => {
		if (props.following)
			lastRowRef.current?.scrollIntoView({ block: "nearest" });
	}, [props.following, props.rows.length]);

	const toggle = (row: CallRow) => {
		const number = row.number;
		if (number === null) return;
		props.onOpen(props.openedNumber === number ? undefined : number);
	};
	const keyActs = useRef<Record<string, () => void>>({});
	keyActs.current = {
		j: () => setSelected((at) => Math.min((at ?? -1) + 1, ordered.length - 1)),
		k: () => setSelected((at) => Math.max((at ?? ordered.length) - 1, 0)),
		Enter: () => {
			const row = selected === null ? undefined : ordered[selected];
			if (row) toggle(row);
		},
	};
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!isPageKey(event)) return;
			const act = keyActs.current[event.key];
			if (!act) return;
			event.preventDefault();
			act();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<div className="calls-tool" data-testid="calls-tool">
			{fromState && <OutsideRunNote graphId={props.run.graphId} />}
			{props.run.readFromState && (
				<ReadFromStateNote after={props.run.readFromState.after} />
			)}
			<div className="ctl">
				<span className="seg">
					{(["as-sent", "by-node"] as const).map((each) => (
						<button
							type="button"
							key={each}
							className={order === each ? "on" : ""}
							data-testid={`calls-order-${each}`}
							onClick={(event) => {
								setOrder(each);
								releaseFocusAfterPointer(event);
							}}
						>
							{each === "as-sent" ? "as sent" : "by node"}
						</button>
					))}
				</span>
				<input
					value={filter}
					placeholder="filter: node, model, tool"
					aria-label="filter the calls"
					data-testid="calls-filter"
					onChange={(event) => setFilter(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Escape") event.currentTarget.blur();
					}}
				/>
				<span className="f" data-testid="calls-count">
					{callCount} calls · {toolCount} tools
					{fromState ? " · from the run's state" : ""} · j/k to move · enter to
					open
				</span>
			</div>
			{props.rows.length === 0 ? (
				<div className="empty" data-testid="calls-empty">
					{emptyWordsOf(props.run.callsFrom)}
				</div>
			) : (
				<table className="tracet" data-testid="calls-table">
					<colgroup>
						<col style={{ width: 88 }} />
						<col style={{ width: 56 }} />
						<col />
						<col className="model-col" />
						<col className="ms-col" />
						<col className="cost-col" />
						<col className="inout-col" />
					</colgroup>
					<thead>
						<tr>
							<th>sent</th>
							<th>#</th>
							<th>node</th>
							<th>model</th>
							<th className="r">ms</th>
							<th className="r cost-col">cost</th>
							<th className="r">in / out</th>
						</tr>
					</thead>
					<tbody>
						{groups.map((group) => (
							<Fragment key={group.key}>
								{group.heading && (
									<tr className="grp" data-testid="calls-group">
										<td colSpan={7}>
											<b>{group.heading}</b>{" "}
											<span className="f">{group.counts}</span>
										</td>
									</tr>
								)}
								{group.rows.map((row) => {
									const at = ordered.indexOf(row);
									const number = row.number;
									const isOpen =
										number !== null && number === props.openedNumber;
									return (
										<Fragment key={row.seq}>
											<CallsTableRow
												row={row}
												selected={selected === at}
												open={isOpen}
												rowRef={
													at === ordered.length - 1 ? lastRowRef : undefined
												}
												onClick={() => {
													setSelected(at);
													toggle(row);
												}}
											/>
											{isOpen && (
												<tr className="exp">
													<td colSpan={7}>
														<OpenedCallView opened={props.opened} />
													</td>
												</tr>
											)}
										</Fragment>
									);
								})}
							</Fragment>
						))}
					</tbody>
				</table>
			)}
			<p className="f foot">calls made outside LangChain are not seen</p>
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

function CallsTableRow(props: {
	row: CallRow;
	selected: boolean;
	open: boolean;
	rowRef?: React.Ref<HTMLTableRowElement>;
	onClick: () => void;
}) {
	const { row } = props;
	const fromState = row.source === "state";
	const className = [
		"row",
		props.selected || props.open ? "on" : "",
		stateLookOf(row.state).rowClass,
		isLiveRow(row) ? "live" : "",
	]
		.filter(Boolean)
		.join(" ");
	return (
		<tr
			ref={props.rowRef}
			className={className}
			data-testid="call-row"
			data-kind={row.kind}
			data-state={row.state}
			data-call={row.number ?? undefined}
			onClick={props.onClick}
		>
			<td className="f">{fromState ? "—" : clockOf(row.sentAt)}</td>
			<td>{row.number ?? "—"}</td>
			<td>
				{pathOf(row)}
				<RowTags row={row} />
			</td>
			<td className="f">{isModelCall(row) ? modelWordsOf(row) : ""}</td>
			<td className="r">
				{fromState || row.tookMs === undefined
					? isLiveRow(row)
						? "…"
						: "—"
					: `${row.tookMs.toLocaleString()} ms`}
			</td>
			<td
				className="r cost-col"
				data-testid="call-cost"
				title={
					isModelCall(row) && !isLiveRow(row) && row.cost == null
						? noPriceWordsOf(row.costWhy)
						: undefined
				}
			>
				{isModelCall(row) && !isLiveRow(row) ? dollarsOf(row.cost) : ""}
			</td>
			<td className="r">
				{isModelCall(row)
					? `${row.inputTokens?.toLocaleString() ?? "—"} / ${row.outputTokens?.toLocaleString() ?? "—"}`
					: row.preview
						? `→ ${row.preview}`
						: ""}
			</td>
		</tr>
	);
}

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
					<span className="tg tool">tool · {row.name ?? row.model ?? ""}</span>
					<StateTag row={row} />
				</>
			);
		case "custom":
			return (
				<span className="tg">custom{row.name ? ` · ${row.name}` : ""}</span>
			);
		default: {
			const unknownKind: never = row.kind;
			throw new Error(`a call of an unknown kind: ${String(unknownKind)}`);
		}
	}
}

interface CallsGroup {
	key: string;
	heading?: string;
	counts?: string;
	rows: CallRow[];
}

/** As sent: one group in run order; by node: one per node path, in the order each first appears. */
function groupsOf(rows: CallRow[], order: CallsOrder): CallsGroup[] {
	if (order === "as-sent") return [{ key: "all", rows }];
	const byPath = new Map<string, CallRow[]>();
	for (const row of rows) {
		const path = pathOf(row);
		byPath.set(path, [...(byPath.get(path) ?? []), row]);
	}
	return [...byPath].map(([path, grouped]) => {
		const { calls, tools } = countsOf(grouped);
		return {
			key: path,
			heading: path,
			counts: `${calls} calls${tools ? ` · ${tools} tools` : ""}`,
			rows: grouped,
		};
	});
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

/** A row's state tag; an ended model call has none, an ended tool reads tool-finished. */
function StateTag(props: { row: CallRow }) {
	const look = stateLookOf(props.row.state);
	const model = isModelCall(props.row);
	const words =
		look.words === "failed"
			? `${model ? "failed" : "tool-error"}${props.row.error ? ` · ${props.row.error}` : ""}`
			: (look.words ?? (model ? undefined : "tool-finished"));
	return words ? <span className={`tg ${look.tone}`}>{words}</span> : null;
}

/** A group's model calls and tools, counted once by kind. */
function countsOf(rows: CallRow[]): { calls: number; tools: number } {
	const counts = { calls: 0, tools: 0 };
	for (const row of rows)
		switch (row.kind) {
			case "model":
				counts.calls += 1;
				break;
			case "tool":
				counts.tools += 1;
				break;
			case "custom":
				break;
			default: {
				const unknownKind: never = row.kind;
				throw new Error(`a call of an unknown kind: ${String(unknownKind)}`);
			}
		}
	return counts;
}

/** The call asked for, or the state of its reading: never another call's content, never a wait without an end (V4-2). */
export function OpenedCallView(props: { opened?: OpenedCall }) {
	const opened = props.opened ?? { reading: "pending" };
	switch (opened.reading) {
		case "done":
			return <CallView call={opened.detail} />;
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

/** What an empty Calls tool says, by where the run's calls come from (calls#D18, V4-6). */
function emptyWordsOf(callsFrom: CallsFrom): string {
	switch (callsFrom) {
		case "stream":
			return "no model call in this run yet";
		case "state":
			return "no model call kept in its state";
		case "no-state":
			return "no state kept by the server";
		case "pending":
			return "its calls are read from its state when it ends";
		default: {
			const unknownSource: never = callsFrom;
			throw new Error(`calls from an unknown source: ${String(unknownSource)}`);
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
