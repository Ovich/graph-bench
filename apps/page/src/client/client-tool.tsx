// The Client page: what the user's side gave the run and received from it, and when. The strip is the run's clock with
// every event on it; under it one list in the order it happened, the input first and the output last, each event with
// its time and how long after the one before it came. A `change` says which state write it announces, or that there is
// none. An event opens beside the list, its payload whole. A kind is the app's own word, set as code.
import type { RunDetail } from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import { countOf } from "../lib/amount-words";
import {
	clockWords,
	RunStrip,
	type StripItem,
	useRunClock,
	useWidth,
} from "../lib/clock";
import { DevRow, DevTool } from "../lib/dev-tool";
import { copyText, JsonViewer } from "../lib/json-viewer";
import { graphKeyOf, useKept } from "../lib/kept";
import { KindChips } from "../lib/kind-chips";
import {
	Fact,
	InspectorHead,
	Split,
	useOpenedRow,
	useOverflowsClosed,
} from "../lib/pane";
import {
	type ClientListRow,
	eventCountOf,
	isJoined,
	isShown,
	kindCountsOf,
	listsOf,
	longestSilenceOf,
	mismatchWordsOf,
	sinceBeforeOf,
} from "./client-list-model";
import { useClientReading } from "./use-client-reading";
import "./client-tool.css";

/** Where a `change` sends the person: State at the write it names, and the row to come back to. */
export interface StateWriteLink {
	channel: string;
	step: number;
	/** The Client out row's number. */
	row: number;
}

/** An event's fill on the clock, by what it tells the user's side. */
const FILLS: Record<string, string> = {
	text: "var(--answer)",
	message: "var(--answer)",
	change: "var(--acc)",
};
const fillOf = (row: ClientListRow) =>
	row.mismatch ? "var(--wait)" : (FILLS[row.kind] ?? "var(--waiting)");

export function ClientTool(props: {
	run: RunDetail;
	liveSeq: number;
	/** Opens State at the write a `change` row names (one-design D4). */
	onOpenStateWrite: (link: StateWriteLink) => void;
	/** The out row to open on arriving, when the person comes back from State. */
	focusRow?: number;
}) {
	const { run } = props;
	const read = useClientReading(run.graphId, run.name, props.liveSeq);
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const [mismatchOnly, setMismatchOnly] = useState(false);
	const [openedId, setOpenedId] = useKept<string | undefined>(
		`client:${graphKeyOf(run.graphId, run.name)}`,
		() => (props.focusRow === undefined ? undefined : `out-${props.focusRow}`),
	);
	const lists = useMemo(
		() =>
			read.reading === "done"
				? listsOf(read.value, { graphId: run.graphId, name: run.name })
				: undefined,
		[read, run.graphId, run.name],
	);
	if (!lists)
		return (
			<div className="empty" data-testid="client-reading">
				{read.reading === "failed"
					? `the client's side could not be read (${read.problem})`
					: "reading what the client received…"}
			</div>
		);
	const { out } = lists;
	const all = [...lists.in, ...out, ...(lists.output ? [lists.output] : [])];
	const mismatches = out.filter((row) => row.mismatch !== undefined);
	const opened = all.find((row) => row.id === openedId);
	return (
		<DevTool
			name="client"
			className="client-tool fill"
			testId="client-tool"
			followsKeys={opened !== undefined}
			context={`${run.graphId}/${run.name}/client`}
			placeholder="Filter"
			facts={
				<ClientFacts
					out={out}
					mismatches={mismatches}
					mismatchOnly={mismatchOnly}
					onMismatchOnly={() => {
						setMismatchOnly(!mismatchOnly);
						if (!mismatchOnly) setOpenedId(mismatches[0]?.id);
					}}
					onOpen={(row) => setOpenedId(row.id)}
				/>
			}
			extra={
				out.length > 0 && (
					<KindChips
						kinds={kindCountsOf(out)}
						pressed={kinds}
						onToggle={(kind) =>
							setKinds((held) => {
								const next = new Set(held);
								if (!next.delete(kind)) next.add(kind);
								return next;
							})
						}
					/>
				)
			}
		>
			{(query) => {
				const shown = all.filter((row) =>
					isShown(row, { kinds, mismatchOnly, query }),
				);
				const at = opened ? shown.indexOf(opened) : -1;
				const openAt = (index: number) => {
					const next = at < 0 ? undefined : shown[index];
					return next ? () => setOpenedId(next.id) : undefined;
				};
				return (
					<Split
						label="the event opened"
						onClose={() => setOpenedId(undefined)}
						inspectorKey={openedId}
						inspector={
							opened && (
								<>
									<InspectorHead
										title={
											<>
												<span>{titleOf(opened)}</span>
												<small>
													{opened.list === "out" ? opened.kind : ""}
												</small>
											</>
										}
										onPrevious={openAt(at - 1)}
										onNext={openAt(at + 1)}
										onClose={() => setOpenedId(undefined)}
									/>
									<EventPane
										row={opened}
										onOpenState={props.onOpenStateWrite}
									/>
								</>
							)
						}
					>
						<EventList
							shown={shown}
							since={sinceBeforeOf(out)}
							none={out.length === 0}
							noInput={lists.in.length === 0}
							run={run}
							openedId={openedId}
							onOpen={setOpenedId}
							onOpenState={props.onOpenStateWrite}
						/>
					</Split>
				);
			}}
		</DevTool>
	);
}

/** The step it was sent in, as State counts; a subgraph's event carries the subgraph's own count. */
const whereOf = (row: ClientListRow): string =>
	row.namespace
		? `inside ${row.namespace
				.split("|")
				.map((part) => part.split(":")[0])
				.join(" › ")}, its own step ${row.step}`
		: `step ${row.step}`;

const titleOf = (row: ClientListRow): string =>
	row.list === "in"
		? row.kind === "resume"
			? "Resumed with"
			: "Input"
		: row.list === "output"
			? "Output"
			: `Event ${row.number}`;

function ClientFacts(props: {
	out: ClientListRow[];
	mismatches: ClientListRow[];
	mismatchOnly: boolean;
	onMismatchOnly: () => void;
	onOpen: (row: ClientListRow) => void;
}) {
	const { out, mismatches } = props;
	const first = out.find((row) => row.atSeconds !== undefined);
	const gap = longestSilenceOf(out);
	const events = eventCountOf(out);
	const changes = out.filter((row) => row.kind === "change").length;
	return (
		<>
			<Fact
				lead
				value={events.toLocaleString("en-US")}
				label={`${events === 1 ? "event" : "events"} received${events === out.length ? "" : `, in ${out.length} rows`}`}
			/>
			{first?.atSeconds !== undefined && (
				<Fact value={clockWords(first.atSeconds * 1000)} label="to the first" />
			)}
			{gap && (
				<span className="fact">
					longest silence <b>{clockWords(gap.seconds * 1000)}</b>, before{" "}
					<button type="button" onClick={() => props.onOpen(gap.row)}>
						event {gap.row.number}
					</button>
				</span>
			)}
			{mismatches.length > 0 ? (
				<span className="fact warn">
					<button
						type="button"
						aria-pressed={props.mismatchOnly}
						title="show only these; again, every event"
						data-testid="client-mismatches"
						onClick={props.onMismatchOnly}
					>
						{mismatches.length} of {countOf(changes, "change")} with no state
						write{props.mismatchOnly ? ": shown alone" : ""}
					</button>
				</span>
			) : (
				changes > 0 && (
					<Fact
						value={changes}
						label={`${changes === 1 ? "change" : "changes"}, each with its state write`}
					/>
				)
			)}
		</>
	);
}

/** The head above the rows, and the space under them. */
const LIST_REST = 50;

function EventList(props: {
	shown: ClientListRow[];
	since: Map<string, number>;
	none: boolean;
	noInput: boolean;
	run: RunDetail;
	openedId?: string;
	onOpen: (id: string | undefined) => void;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { shown, run } = props;
	const { ref: scroller } = useWidth<HTMLDivElement>();
	const spanMs = Math.max(
		1,
		Date.parse(run.endedAt ?? new Date().toISOString()) -
			Date.parse(run.startedAt),
		...shown.map((row) => (row.atSeconds ?? 0) * 1000),
	);
	const long = useOverflowsClosed(scroller, shown.length, LIST_REST);
	const { inView } = useRunClock(
		scroller,
		spanMs,
		long,
		`${shown.length}:${shown[0]?.id}`,
	);
	useOpenedRow(scroller, props.openedId);
	const items = useMemo(
		(): StripItem[] =>
			shown.flatMap((row) =>
				row.atSeconds === undefined
					? []
					: [
							{
								id: row.id,
								fromMs: row.atSeconds * 1000,
								toMs: row.atSeconds * 1000,
								parts: [{ share: 1, fill: fillOf(row) }],
								title: `${row.number} · ${row.kind} · ${isJoined(row) ? "from here on, " : ""}${row.summary}`,
							},
						],
			),
		[shown],
	);
	return (
		<>
			{items.length > 0 && (
				<RunStrip
					items={items}
					spanMs={spanMs}
					shown={inView}
					picked={props.openedId}
					label={`${items.length} events over ${clockWords(spanMs)}`}
					onPick={props.onOpen}
					onMoment={(ms) => {
						const row = shown.find(
							(each) => (each.atSeconds ?? 0) * 1000 >= ms,
						);
						document
							.getElementById(`client-${row?.id}`)
							?.scrollIntoView({ block: "center" });
					}}
				/>
			)}
			<div
				className="dt-pane list client-list"
				ref={scroller}
				data-testid="client-list"
				data-component="client-out"
			>
				<div className="dt-head">
					<span />
					<span>kind</span>
					<span>what it carried</span>
					<span className="col-node">sent by</span>
					<span className="r" title="into the run">
						at
					</span>
					<span className="r" title="since the event before it came">
						after
					</span>
					<span className="col-state">state write</span>
				</div>
				<div className="dt-list">
					{shown.map((row) => (
						<EventRow
							key={row.id}
							row={row}
							since={props.since.get(row.id)}
							open={row.id === props.openedId}
							onToggle={() =>
								props.onOpen(row.id === props.openedId ? undefined : row.id)
							}
							onOpenState={props.onOpenState}
						/>
					))}
				</div>
				{props.none && (
					<div className="dt-none" data-testid="client-no-events">
						This run sent no event of its own between its input and its output.
					</div>
				)}
				{props.noInput && (
					<div className="dt-none" data-testid="client-no-input">
						The records hold no input for this run.
					</div>
				)}
				{shown.length === 0 && (
					<div className="dt-none" data-testid="client-no-match">
						Nothing matches.
					</div>
				)}
			</div>
		</>
	);
}

function EventRow(props: {
	row: ClientListRow;
	/** Seconds since the event before it; absent when that is not known. */
	since?: number;
	open: boolean;
	onToggle: () => void;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { row } = props;
	const ms = row.atSeconds === undefined ? undefined : row.atSeconds * 1000;
	const folded =
		row.fragments !== undefined && row.fragments > 1
			? `${row.fragments} pieces, the first at ${ms === undefined ? "a time not recorded" : clockWords(ms)}`
			: row.repeats !== undefined
				? `${row.repeats} times`
				: undefined;
	return (
		<DevRow
			className={`dt-row client-row l-${row.list}${props.open ? " open" : ""}`}
			id={`client-${row.id}`}
			component={row.mismatch ? "mismatch-row" : "client-row"}
			address={`gbench://${row.address}`}
			value={row.payload}
			expanded={props.open}
			attributes={{
				"data-from": ms?.toString(),
				"data-to": ms?.toString(),
				"data-open-key": row.id,
			}}
			onOpen={props.onToggle}
		>
			<span className="calls-n">{row.list === "out" ? row.number : ""}</span>
			<span className="ev-kind">{row.kind}</span>
			<span className="what" title={row.summary}>
				{row.summary}
				{folded && <small>{folded}</small>}
			</span>
			<span className="col-node">
				{row.list === "out" && <code title={whereOf(row)}>{row.node}</code>}
			</span>
			<span className="r">{ms === undefined ? "" : clockWords(ms)}</span>
			<span
				className="r f"
				title={
					ms !== undefined && props.since === undefined && row.number > 1
						? "not known: the row before holds several events, and only its first one's time is served"
						: undefined
				}
			>
				{props.since !== undefined
					? `+${clockWords(props.since * 1000)}`
					: ms !== undefined && row.number > 1
						? "—"
						: ""}
			</span>
			<span className="col-state">
				<StateWrite row={row} onOpen={props.onOpenState} />
			</span>
		</DevRow>
	);
}

function StateWrite(props: {
	row: ClientListRow;
	onOpen: (link: StateWriteLink) => void;
}) {
	const { row } = props;
	if (row.kind !== "change" || row.list !== "out") return null;
	if (!row.match)
		return (
			<span
				className="remark warn"
				title={mismatchWordsOf(row)}
				data-testid="no-state-write"
			>
				none
			</span>
		);
	const { channel, step } = row.match;
	return (
		<button
			type="button"
			className="client-to"
			data-testid="client-to-state"
			title={`open State after step ${step}, ${channel} opened`}
			onClick={() => props.onOpen({ channel, step, row: row.number })}
		>
			{channel}, step {step}
		</button>
	);
}

/** An event whole: when, from where, the write it announces, its payload. */
function EventPane(props: {
	row: ClientListRow;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { row } = props;
	const held = (row.payload as { text?: unknown } | null)?.text;
	const text = row.kind === "text" && typeof held === "string" ? held : null;
	return (
		<div className="chanpane" data-testid="client-row-body">
			{row.list === "out" && (
				<p className="f">
					Sent by {row.node}, {whereOf(row)}
					{row.atSeconds === undefined
						? "; replayed, so it has no time"
						: `, ${clockWords(row.atSeconds * 1000)} into the run`}
					{row.fragments && row.fragments > 1
						? `; ${row.fragments} pieces joined, that being the first one's time`
						: ""}
					{row.repeats ? `; ${row.repeats} alike in a row` : ""}.
				</p>
			)}
			{row.kind === "change" &&
				(row.match ? (
					<p>
						Its state write: <StateWrite row={row} onOpen={props.onOpenState} />
					</p>
				) : (
					<p className="misfit">
						It announces a change, and there is{" "}
						{mismatchWordsOf(row) || "no state write"}.
					</p>
				))}
			<h4>
				{text === null ? "Payload" : "Text"}
				<button
					type="button"
					className="dt-chip"
					title="copy the address (c)"
					onClick={() => copyText(`gbench://${row.address}`)}
				>
					copy address
				</button>
			</h4>
			{text === null ? (
				<JsonViewer value={row.payload} path="payload" openDepth={2} />
			) : (
				<pre className="evtext">{text}</pre>
			)}
		</div>
	);
}
