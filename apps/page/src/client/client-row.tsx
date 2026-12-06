// One row of the Client's lists (prototype `client-row`, `mismatch-row`) and its opened payload in the json-viewer.
import { useRef } from "react";
import { DevRow } from "../lib/dev-tool";
import { briefOf, copyText, foldTree, JsonViewer } from "../lib/json-viewer";
import {
	type ClientListRow,
	changeTargetOf,
	mismatchWordsOf,
	offsetOf,
} from "./client-list-model";

/** Where a `change` row sends the person: State at the state write it names, and the row it came from (to come back to). */
export interface StateWriteLink {
	channel: string;
	step: number;
	/** The Client out row's number. */
	row: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function Summary(props: { row: ClientListRow }) {
	const { row } = props;
	if (row.kind === "change" && isRecord(row.payload)) {
		const target = changeTargetOf(row.payload);
		return (
			<>
				<code className="client-key">{target}</code>{" "}
				{briefOf(row.payload[target])}
			</>
		);
	}
	if (row.kind === "output" && isRecord(row.payload))
		return (
			<>
				<span className="f">{row.summary}</span>{" "}
				{Object.keys(row.payload).map((channel) => (
					<code key={channel} className="client-key">
						{channel}{" "}
					</code>
				))}
			</>
		);
	return <>{row.summary}</>;
}

function StateLink(props: {
	row: ClientListRow;
	onOpen: (link: StateWriteLink) => void;
}) {
	const { row, onOpen } = props;
	if (row.kind !== "change" || row.list !== "out") return null;
	if (row.match === null)
		return (
			<span
				className="client-mismatch"
				title={mismatchWordsOf(row)}
				data-testid="no-state-write"
			>
				⚠ {mismatchWordsOf(row) || "no state write"}
			</span>
		);
	const { channel, step } = row.match;
	return (
		<>
			<button
				type="button"
				className="client-to"
				data-testid="client-to-state"
				title={`open State at step ${step}, ${channel} opened`}
				onClick={(event) => {
					event.stopPropagation();
					onOpen({ channel, step, row: row.number });
				}}
			>
				→ state write
			</button>{" "}
			<span className="f">
				{channel} at step {step}
			</span>
		</>
	);
}

export function ClientRow(props: {
	row: ClientListRow;
	startedAt: string;
	open: boolean;
	onToggle: () => void;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { row } = props;
	const joined = row.fragments !== undefined && row.fragments > 1;
	return (
		<DevRow
			className={[
				"dt-row client-row",
				row.mismatch ? "mis" : "",
				props.open ? "open" : "",
				row.kind === "text" ? "text" : "",
			]
				.filter(Boolean)
				.join(" ")}
			id={`client-${row.id}`}
			component={row.mismatch ? "mismatch-row" : "client-row"}
			address={`gbench://${row.address}`}
			value={row.payload}
			expanded={props.open}
			onOpen={props.onToggle}
		>
			<span className="dt-caret">{props.open ? "▾" : "▸"}</span>
			<code className="f">{String(row.number).padStart(2, "0")}</code>
			<code className="client-time">
				{row.list === "out" ? offsetOf(row.at, props.startedAt) : ""}
			</code>
			<code className="client-node">
				{row.step === null ? row.node : `${row.node}@${row.step}`}
			</code>
			<span className={`client-kind k-${row.kind}`}>{row.kind}</span>
			<span className={`client-summary${row.kind === "text" ? " wrap" : ""}`}>
				<Summary row={row} />
				{joined && <span className="f"> ×{row.fragments} fragments</span>}
			</span>
			<span className="client-link">
				<StateLink row={row} onOpen={props.onOpenState} />
			</span>
			<span className="client-copy">
				<button
					type="button"
					title="copy the row's address"
					onClick={() => copyText(`gbench://${row.address}`)}
				>
					path
				</button>
				<button
					type="button"
					title="copy the row's payload"
					onClick={() => copyText(JSON.stringify(row.payload ?? null, null, 2))}
				>
					value
				</button>
			</span>
		</DevRow>
	);
}

/** An opened row's payload: its address, the mismatch said, the folding buttons, the payload in the json-viewer. */
export function ClientRowBody(props: {
	row: ClientListRow;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { row } = props;
	const tree = useRef<HTMLDivElement>(null);
	return (
		<div
			className="dt-body client-body"
			data-testid="client-row-body"
			ref={tree}
		>
			{row.mismatch && (
				<div className="client-mis-note">
					⚠ mismatch: {mismatchWordsOf(row)}
				</div>
			)}
			<div className="client-body-head">
				<code className="f">{row.address}</code>
				<span className="client-fold" data-component="json-toolbar">
					<button type="button" onClick={() => foldTree(tree.current, true)}>
						expand all
					</button>
					<button type="button" onClick={() => foldTree(tree.current, false)}>
						collapse all
					</button>
				</span>
				<StateLink row={row} onOpen={props.onOpenState} />
			</div>
			<JsonViewer value={row.payload} path="payload" toolbar={false} />
		</div>
	);
}
