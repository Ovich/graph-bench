// The Snapshot mode (graph-bench-large-state#D11, US4, prototype #1108 `apSnapshot`): every channel at one checkpoint,
// one row each (changed mark, channel, role, type, value, writer@step, copy), changed first; Enter opens the value.
import type {
	RunStateView,
	SnapshotRow,
	StateSnapshot,
	StateViewRun,
} from "@graph-bench/contracts";
import { useState } from "react";
import type { FromClient } from "../attention";
import { DevRow } from "../lib/dev-tool";
import { copyText, JsonViewer, jsonTypeOf } from "../lib/json-viewer";
import { useReadJson } from "../lib/use-read-json";
import type { OpenedDrawer } from "./state-drawers";
import { matchesFilter, statePathOf } from "./state-text";

const BRIEF_CHARS = 140;

/** A value's type tag as the prototype gives it: `list[3]`, `obj{4}`, `str(120)`. */
const typeTagOf = (value: unknown) => {
	const type = jsonTypeOf(value);
	if (type === "array") return `list[${(value as unknown[]).length}]`;
	if (type === "object") return `obj{${Object.keys(value as object).length}}`;
	if (type === "string") return `str(${(value as string).length})`;
	return type;
};

const valueBriefOf = (value: unknown) => {
	const json = JSON.stringify(value ?? null);
	return json.length > BRIEF_CHARS ? `${json.slice(0, BRIEF_CHARS)}…` : json;
};

/** The mismatch of a channel against its declared type, on the asked run's last step. */
const misfitOf = (view: RunStateView, channel: string) =>
	view.mismatches.find(
		(mismatch) =>
			mismatch.path === channel ||
			mismatch.path.startsWith(`${channel}.`) ||
			mismatch.path.startsWith(`${channel}[`),
	);

export function SnapshotMode(props: {
	view: RunStateView;
	run: StateViewRun;
	filter: string;
	liveSeq: number;
	onOpenDrawer: (drawer: OpenedDrawer) => void;
	/** Opened from a Client `change`: the checkpoint of the step its state write was made at, the channel opened. */
	fromClient?: FromClient;
}) {
	const { view, run } = props;
	const [checkpointId, setCheckpointId] = useState(
		() =>
			run.steps.find((step) => step.step === props.fromClient?.step)
				?.checkpointId ?? "",
	);
	const [opened, setOpened] = useState<ReadonlySet<string>>(
		() => new Set(props.fromClient ? [props.fromClient.channel] : []),
	);
	const [raw, setRaw] = useState<ReadonlySet<string>>(new Set());
	const reading = useReadJson<StateSnapshot>(
		`${statePathOf(view.graphId, run.run)}/snapshot${checkpointId ? `?checkpoint=${encodeURIComponent(checkpointId)}` : ""}`,
		props.liveSeq,
	);
	const toggle = (
		set: ReadonlySet<string>,
		channel: string,
		on = !set.has(channel),
	) => {
		const next = new Set(set);
		if (on) next.add(channel);
		else next.delete(channel);
		return next;
	};
	const snapshot = reading && "value" in reading ? reading.value : undefined;
	const rows = (snapshot?.rows ?? []).filter((row) =>
		matchesFilter(props.filter, row.channel, valueBriefOf(row.value)),
	);
	const changed = rows.filter((row) => row.changed);
	const unchanged = rows.filter((row) => !row.changed);
	const rowOf = (row: SnapshotRow) => {
		const open = opened.has(row.channel);
		const misfit = misfitOf(view, row.channel);
		return [
			<DevRow
				key={row.channel}
				className={`st-drow snap${row.changed ? " chg" : ""}${open ? " open" : ""}`}
				address={row.address}
				value={row.value}
				expanded={open}
				onOpen={() => setOpened(toggle(opened, row.channel))}
			>
				<span className="st-mark">{row.changed ? "~" : ""}</span>
				<span className="st-car">{open ? "▾" : "▸"}</span>
				<code className="st-k">{row.channel}</code>
				<span
					className={`st-role ${row.role ?? "internal"}`}
					title={row.role ?? "not declared"}
				>
					{row.role ?? "—"}
				</span>
				<span className="st-t" title={row.type ?? undefined}>
					{typeTagOf(row.value)}
				</span>
				<span className="st-v">
					{misfit && (
						<span
							className="st-warn"
							title={`${misfit.path}: expected ${misfit.expected}, found ${misfit.actual}`}
						>
							⚠ type{" "}
						</span>
					)}
					{valueBriefOf(row.value)}
				</span>
				<span className="st-w">
					{row.writer ? `${row.writer} @${row.step}` : ""}
				</span>
				<span className="st-acts2">
					<button
						type="button"
						title="copy path (c)"
						onClick={() => copyText(row.address)}
					>
						path
					</button>
					<button
						type="button"
						title="copy value (y)"
						onClick={() => copyText(JSON.stringify(row.value ?? null, null, 2))}
					>
						value
					</button>
					<button
						type="button"
						className="st-go"
						aria-pressed={raw.has(row.channel)}
						title="raw JSON"
						onClick={() => {
							setRaw(toggle(raw, row.channel));
							setOpened(toggle(opened, row.channel, true));
						}}
					>
						raw
					</button>
					<button
						type="button"
						className="st-go"
						title="description, schema, history"
						onClick={() =>
							props.onOpenDrawer({ kind: "channel", channel: row.channel })
						}
					>
						details ›
					</button>
				</span>
			</DevRow>,
			open && (
				<div className="st-body" key={`${row.channel} body`}>
					{raw.has(row.channel) ? (
						<pre className="jv-json">
							{JSON.stringify(row.value ?? null, null, 2)}
						</pre>
					) : (
						<JsonViewer value={row.value} path={row.channel} openDepth={1} />
					)}
				</div>
			),
		];
	};
	return (
		<div
			className="st-pane"
			data-testid="state-snapshot"
			data-component="state-snapshot"
		>
			<div className="st-sub">
				<label>
					checkpoint{" "}
					<select
						aria-label="checkpoint"
						value={checkpointId}
						onChange={(event) => setCheckpointId(event.currentTarget.value)}
					>
						<option value="">@end</option>
						{run.steps.map((step) => (
							<option key={step.checkpointId} value={step.checkpointId}>
								{step.address.slice(run.address.length + 1)}{" "}
								{step.nodes.join(" ")}
							</option>
						))}
					</select>
				</label>
				<code className="f">{snapshot?.address ?? run.address}</code>
				<span className="f">
					{snapshot
						? `${snapshot.rows.length} channels · ${snapshot.rows.filter((row) => row.changed).length} changed at this checkpoint`
						: ""}
				</span>
				<span className="st-sp" />
				<button
					type="button"
					onClick={() => setOpened(new Set(rows.map((row) => row.channel)))}
				>
					expand all
				</button>
				<button type="button" onClick={() => setOpened(new Set())}>
					collapse all
				</button>
			</div>
			{!reading && <div className="f">reading the checkpoint…</div>}
			{reading && "problem" in reading && (
				<div className="f">
					the checkpoint could not be read ({reading.problem})
				</div>
			)}
			{snapshot && (
				<>
					<div className="st-dhd snap">
						<span />
						<span />
						<span>channel</span>
						<span>schema</span>
						<span>type</span>
						<span>value</span>
						<span>writer</span>
						<span />
					</div>
					<div className="st-dlist">
						{changed.flatMap(rowOf)}
						{unchanged.length > 0 && !props.filter && (
							<div className="st-sep">
								{unchanged.length} unchanged at this checkpoint
							</div>
						)}
						{unchanged.flatMap(rowOf)}
						{rows.length === 0 && (
							<div className="st-none">
								no path or value matches “{props.filter}”
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
