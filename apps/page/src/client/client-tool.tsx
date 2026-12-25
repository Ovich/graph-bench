// The Client view: what the user's side gave each run of the range and received from it, and when. Run by run in the
// order it happened, the input first and the output last, each event with its time and how long after the one before it
// came; the strip is the clock of a run listed alone, with every event on it. A `change` says which state write it
// announces, or that there is none. An event opens beside the list, its payload whole. A kind is the app's own word, set
// as code.
import {
	type ClientReading,
	isJoined,
	type RangeClient,
	type RangeClientTotals,
	type RangeNothing,
	type RangeRun,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import { NestedRunLink } from "../calls";
import { countOf } from "../lib/amount-words";
import {
	type ClockWindow,
	clockWords,
	type StripItem,
	useWidth,
} from "../lib/clock";
import { copyText, JsonViewer } from "../lib/json-viewer";
import { keep } from "../lib/kept";
import { KindChips } from "../lib/kind-chips";
import { Loading } from "../lib/loading";
import { readJson } from "../lib/read-json";
import { Fact, ToolRow } from "../lib/tool-page";
import {
	isAppStartedRun,
	KeptFact,
	type ListedRun,
	openedKeyOf,
	type RangeReading,
	RunRows,
	type RunsPlace,
	RunsTool,
	saysOf,
	useOpenedOfRun,
} from "../runs";
import {
	type ClientListRow,
	eventsOfRun,
	isShown,
	listsOf,
	mismatchWordsOf,
	type RangeEventRow,
	sinceBeforeOf,
} from "./client-list-model";
import { clientPathOf, useClientReading } from "./use-client-reading";
import "./client-tool.css";

/** Where a `change` sends the person: State at the write it names, and the row to come back to. */
export interface StateWriteLink {
	graphId: string;
	run: string;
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

type ListedEvents = ListedRun<RangeEventRow> & {
	/** Each event's time since the one before it. */
	since: Map<string, number>;
};

const keyOf = (row: ClientListRow) => row.id;
const outOf = (rows: RangeEventRow[]) =>
	rows.filter(({ list }) => list === "out");
const timeOf = ({ atSeconds }: ClientListRow): ClockWindow | undefined =>
	atSeconds === undefined
		? undefined
		: { fromMs: atSeconds * 1000, toMs: atSeconds * 1000 };

/** What of a run is missing, on its own line: its events, its input, an output it should have. */
function missingOf(
	run: RangeRun,
	rows: RangeEventRow[],
	nothing: RangeNothing | undefined,
) {
	const has = (list: ClientListRow["list"]) =>
		rows.some((row) => row.list === list && !row.calledGraph);
	const isOver = run.status === "success" || run.status === "cut";
	const words = [
		saysOf("client", run, nothing)?.words,
		!has("in") && "input not recorded",
		isOver && !has("output") && "output not recorded",
	].filter(Boolean);
	return words.length > 0 ? { words: words.join(", ") } : undefined;
}

/** A run's list as made from its reading, kept while both are the same. */
const listedFrom = new WeakMap<RangeClient[], ListedEvents>();

function listedOf(
	run: RangeRun,
	readings: RangeClient[] | undefined,
	nothing: RangeNothing | undefined,
): ListedEvents {
	const held = readings && listedFrom.get(readings);
	if (held?.run === run) return held;
	const rows = eventsOfRun(run, readings ?? []);
	const says = missingOf(run, rows, nothing);
	const tookMs = run.endedAt
		? Date.parse(run.endedAt) - Date.parse(run.startedAt)
		: 0;
	const listed = {
		run,
		rows,
		since: sinceBeforeOf(outOf(rows)),
		spanMs: Math.max(
			1,
			tookMs,
			...rows.map(({ atSeconds }) => (atSeconds ?? 0) * 1000),
		),
		...(says && { says }),
	};
	if (readings) listedFrom.set(readings, listed);
	return listed;
}

export function ClientTool(props: {
	place: RunsPlace;
	range: RangeReading<"client">;
	liveSeq: number;
	/** Opens State at the write a `change` row names (one-design D4). */
	onOpenStateWrite: (link: StateWriteLink) => void;
}) {
	const { place, liveSeq } = props;
	const { answer } = props.range;
	const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
	const [mismatchOnly, setMismatchOnly] = useState(false);
	const [openedId, setOpenedId] = useOpenedOfRun("client", place);
	const runs = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(run, answer.rows[run.address], answer.nothing[run.address]),
			),
		[answer],
	);
	const totals = answer?.totals;
	const rows = useMemo(() => (runs ?? []).flatMap(({ rows }) => rows), [runs]);
	const opened = rows.find((row) => row.id === openedId);
	const open = (row: RangeEventRow) => setOpenedId(row.of, row.id);
	const close = () => opened && setOpenedId(opened.of, undefined);
	/** To an event, whatever part of the range its run is in. */
	const goTo = (address: string) => {
		const { graphId, name } = runOfEvent(address);
		keep(openedKeyOf("client", graphId, name), address);
		place.onGoTo({ graphId, run: name });
	};
	const { at } = place;
	return (
		<RunsTool<RangeEventRow, ListedEvents>
			name="client"
			noun="event"
			place={place}
			runs={runs}
			problem={props.range.problem}
			totals={totals}
			facts={
				totals && (
					<ClientFacts
						totals={totals}
						areAppRuns={answer?.runs.every(isAppStartedRun) ?? false}
						mismatchOnly={mismatchOnly}
						onMismatchOnly={() => {
							setMismatchOnly(!mismatchOnly);
							const first = rows.find((row) => row.mismatch !== undefined);
							if (!mismatchOnly && first) open(first);
						}}
						onOpen={goTo}
					/>
				)
			}
			extra={
				totals &&
				totals.kinds.length > 0 && (
					<KindChips
						kinds={totals.kinds.map(({ kind, rows }) => ({
							kind,
							count: rows,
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
				)
			}
			isNarrowed={kinds.size > 0 || mismatchOnly}
			onWiden={() => {
				setKinds(new Set());
				setMismatchOnly(false);
			}}
			isShown={(row, query) => isShown(row, { kinds, mismatchOnly, query })}
			keyOf={keyOf}
			isOpenable={() => true}
			opened={opened}
			onOpen={(row) => (row ? open(row) : close())}
			pane={{
				label: "the event opened",
				title: (row) => (
					<>
						<span>{titleOf(row)}</span>
						<small>{row.list === "out" ? row.kind : ""}</small>
					</>
				),
				body: (row) => (
					<EventPane
						key={row.id}
						row={row}
						liveSeq={liveSeq}
						onOpenState={props.onOpenStateWrite}
						onOpenRun={(graphId, name) => place.onOpenRun({ graphId, name })}
					/>
				),
			}}
		>
			{(shown, openedKey, none) => (
				<EventList
					place={place}
					shown={shown}
					none={none}
					opened={openedKey}
					standsAtRow={
						at &&
						rows.find(
							(row) => row.calledGraph === at.graphId && row.of.name === at.run,
						)?.id
					}
					onOpen={(row) => (row.id === openedKey ? close() : open(row))}
					onOpenState={props.onOpenStateWrite}
				/>
			)}
		</RunsTool>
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

/** What the runs' clients received together; of the whole range. */
function ClientFacts(props: {
	totals: RangeClientTotals;
	/** Every run read was run by the person's own app. */
	areAppRuns: boolean;
	mismatchOnly: boolean;
	onMismatchOnly: () => void;
	onOpen: (address: string) => void;
}) {
	const { totals, onOpen } = props;
	const { events, changes, mismatches, slowestFirst, longestSilence } = totals;
	const isOneRun = totals.runs === 1;
	const rows = totals.kinds.reduce((sum, kind) => sum + kind.rows, 0);
	const words = (n: number) => n.toLocaleString("en-US");
	return (
		<>
			<KeptFact
				totals={totals}
				value={events}
				label={`${events === 1 ? "event" : "events"} received${events === rows ? "" : `, in ${words(rows)} rows`}`}
				noneLabel={`no client listened to${props.areAppRuns ? ": app runs" : ""}`}
				testId="client-events"
			/>
			{slowestFirst &&
				(isOneRun ? (
					<Fact
						value={clockWords(slowestFirst.seconds * 1000)}
						label="to the first"
					/>
				) : (
					<span className="fact">
						slowest first event <b>{clockWords(slowestFirst.seconds * 1000)}</b>
						, in{" "}
						<button type="button" onClick={() => onOpen(slowestFirst.address)}>
							{runOfEvent(slowestFirst.address).name}
						</button>
					</span>
				))}
			{longestSilence && (
				<span className="fact">
					longest silence <b>{clockWords(longestSilence.seconds * 1000)}</b>,
					before{" "}
					<button type="button" onClick={() => onOpen(longestSilence.address)}>
						event {longestSilence.n}
						{!isOneRun && ` of ${runOfEvent(longestSilence.address).name}`}
					</button>
				</span>
			)}
			{mismatches > 0 ? (
				<span className="fact warn">
					<button
						type="button"
						aria-pressed={props.mismatchOnly}
						title="show only these; again, every event"
						data-testid="client-mismatches"
						onClick={props.onMismatchOnly}
					>
						{words(mismatches)} of {countOf(changes, "change")} with no state
						write{props.mismatchOnly ? ": shown alone" : ""}
					</button>
				</span>
			) : (
				changes > 0 && (
					<Fact
						value={words(changes)}
						label={`${changes === 1 ? "change" : "changes"}, each with its state write`}
					/>
				)
			)}
		</>
	);
}

/** The run of `intake/r812/client/out/3`. */
function runOfEvent(address: string): { graphId: string; name: string } {
	const [graphId = "", name = ""] = address.split("/");
	return { graphId, name };
}

function EventList(props: {
	place: RunsPlace;
	shown: ListedEvents[];
	none: React.ReactNode;
	opened?: string;
	standsAtRow?: string;
	onOpen: (row: RangeEventRow) => void;
	onOpenState: (link: StateWriteLink) => void;
}) {
	const { shown, opened } = props;
	const scroller = useWidth<HTMLDivElement>();
	const isCalling = useMemo(
		() => shown.some(({ rows }) => rows.some((row) => row.calledGraph)),
		[shown],
	);
	const sinceOf = useMemo(
		() => new Map(shown.map(({ run, since }) => [run, since])),
		[shown],
	);
	return (
		<RunRows
			runs={shown}
			place={props.place}
			scroller={scroller}
			keyOf={keyOf}
			timeOf={timeOf}
			wholeOf={wholeOf}
			opened={opened}
			standsAtRow={props.standsAtRow}
			className={isCalling ? "client-list with-called" : "client-list"}
			component="client-out"
			none={props.none}
			head={() => (
				<>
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
				</>
			)}
			row={(row, { run }) => (
				<EventRow
					row={row}
					since={sinceOf.get(run)?.get(row.id)}
					open={row.id === opened}
					onToggle={() => props.onOpen(row)}
					onOpenState={props.onOpenState}
				/>
			)}
			strip={{
				itemsOf: stripItemsOf,
				picked: opened,
				onPick: (id, { rows }) => {
					const row = rows.find((each) => each.id === id);
					if (row) props.onOpen(row);
				},
			}}
		/>
	);
}

const stripItemsOf = ({ rows }: ListedRun<RangeEventRow>): StripItem[] =>
	rows.flatMap((row) => {
		const time = timeOf(row);
		if (!time) return [];
		return {
			id: row.id,
			...time,
			parts: [{ share: 1, fill: fillOf(row) }],
			title: `${row.number} · ${row.kind} · ${isJoined(row) ? "from here on, " : ""}${row.summary}`,
		};
	});

/** The row as its run's own reading has it, whole. */
const wholeIn = (reading: ClientReading, { of, address }: RangeEventRow) => {
	const lists = listsOf(reading, of);
	return [
		...lists.in,
		...lists.out,
		...(lists.output ? [lists.output] : []),
	].find((row) => row.address === address);
};

async function wholeOf(row: RangeEventRow): Promise<unknown> {
	const read = await readJson<ClientReading>(
		clientPathOf(row.of.graphId, row.of.name),
	);
	return "value" in read ? wholeIn(read.value, row)?.payload : undefined;
}

function EventRow(props: {
	row: RangeEventRow;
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
		<ToolRow
			className={`dt-row client-row l-${row.list}${props.open ? " open" : ""}`}
			component={row.mismatch ? "mismatch-row" : "client-row"}
			address={`gbench://${row.address}`}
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
				{(row.list === "out" || row.calledGraph) && (
					<code
						title={
							row.list === "out"
								? `${row.of.graphId} › ${row.node}, ${whereOf(row)}`
								: `${row.of.graphId}/${row.of.name}`
						}
					>
						{[row.calledGraph, row.list === "out" && row.node]
							.filter(Boolean)
							.join(" › ")}
					</code>
				)}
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
		</ToolRow>
	);
}

function StateWrite(props: {
	row: RangeEventRow;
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
			onClick={() =>
				props.onOpen({
					graphId: row.of.graphId,
					run: row.of.name,
					channel,
					step,
					row: row.number,
				})
			}
		>
			{channel}, step {step}
		</button>
	);
}

/** An event whole: when, from where, the write it announces, its payload. */
function EventPane(props: {
	row: RangeEventRow;
	liveSeq: number;
	onOpenState: (link: StateWriteLink) => void;
	onOpenRun: (graphId: string, name: string) => void;
}) {
	const { row } = props;
	const read = useClientReading(row.of.graphId, row.of.name, props.liveSeq);
	const whole = read.reading === "done" ? wholeIn(read.value, row) : undefined;
	const held = (whole?.payload as { text?: unknown } | null)?.text;
	const text = row.kind === "text" && typeof held === "string" ? held : null;
	return (
		<div className="chanpane" data-testid="client-row-body">
			{row.calledGraph && (
				<NestedRunLink
					nestedRun={`${row.of.graphId}/${row.of.name}`}
					onOpenRun={props.onOpenRun}
				/>
			)}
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
			{read.reading === "failed" ? (
				<p className="f">
					it could not be read whole ({read.problem}); trying again
				</p>
			) : !whole ? (
				<Loading testId="client-reading" what="reading it whole…" />
			) : text === null ? (
				<JsonViewer value={whole.payload} path="payload" openDepth={2} />
			) : (
				<pre className="evtext">{text}</pre>
			)}
		</div>
	);
}
