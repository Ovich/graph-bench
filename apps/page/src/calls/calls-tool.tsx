// The Calls tool (calls#D21, prototype v17 `trace()`): the run's calls, tools and custom events in run order, one opened inline.
import {
	type CallDetail,
	type CallRow,
	type CallState,
	isLiveRow,
	isModelCall,
	type RunDetail,
} from "@graph-bench/contracts";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { isTextField } from "../lib/text-field";
import { CallView } from "./call-view";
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
	opened?: CallDetail;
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
	const fromState = props.rows.some((row) => row.source === "state");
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
			if (isTextField(event.target) || event.ctrlKey || event.metaKey) return;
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
			<div className="ctl">
				<span className="seg">
					{(["as-sent", "by-node"] as const).map((each) => (
						<button
							type="button"
							key={each}
							className={order === each ? "on" : ""}
							data-testid={`calls-order-${each}`}
							onClick={() => setOrder(each)}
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
					{fromState || !props.run.byBench
						? "no model call kept in its state"
						: "no model call in this run yet"}
				</div>
			) : (
				<table className="tracet" data-testid="calls-table">
					<colgroup>
						<col style={{ width: 88 }} />
						<col style={{ width: 56 }} />
						<col />
						<col className="model-col" />
						<col className="ms-col" />
						<col className="inout-col" />
					</colgroup>
					<thead>
						<tr>
							<th>sent</th>
							<th>#</th>
							<th>node</th>
							<th>model</th>
							<th className="r">ms</th>
							<th className="r">in / out</th>
						</tr>
					</thead>
					<tbody>
						{groups.map((group) => (
							<Fragment key={group.key}>
								{group.heading && (
									<tr className="grp" data-testid="calls-group">
										<td colSpan={6}>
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
													<td colSpan={6}>
														{props.opened ? (
															<CallView call={props.opened} />
														) : (
															<div className="f">reading the call…</div>
														)}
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

/** An outside run: its calls as its state keeps them (calls#D18, prototype `OutsideRunNote`). */
function OutsideRunNote(props: { graphId: string }) {
	return (
		<div className="note" data-testid="calls-outside-note">
			started by your app · its calls as its state keeps them: model, usage and
			answer · their requests and timing come with{" "}
			<code>gbench run {props.graphId} --input '@last'</code>
		</div>
	);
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
			<td className="f">{isModelCall(row) ? (row.model ?? "—") : ""}</td>
			<td className="r">
				{fromState || row.tookMs === undefined
					? isLiveRow(row)
						? "…"
						: "—"
					: `${row.tookMs.toLocaleString()} ms`}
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
