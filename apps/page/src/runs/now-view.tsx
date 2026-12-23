// Now (doc 1374, NowView): every graph's runs as they are recorded, by turn, nested runs under the run that called
// them in call order, the newest turn on top. A row opens its run in today's tools. The only motion is the live pulse.
import { type RunListing, shownStatusOf } from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { localTimeOf } from "../lib/local-time";
import { Live } from "../lib/pulse";
import {
	agoWordsOf,
	isRunInProgress,
	type NowRow,
	type NowTurn,
	nowTurnsOf,
	threadsFollowedOf,
} from "./now-turns";
import "./now-view.css";

/** Every conversation, the filter's first choice. */
const EVERY_THREAD = "";

/** `38 s`, `1 min 18 s`: from the run's start to its end, or to now while it runs. */
export function spanWordsOf(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	if (seconds < 60) return `${seconds} s`;
	return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

const threadWords = (threadId: string) => `thread ${threadId.slice(0, 8)}`;

function columnsOf(nowMs: number): GridColumn<NowRow>[] {
	return [
		{
			key: "run",
			head: "graph / run",
			isKey: true,
			stays: true,
			cell: ({ run, depth }) => (
				<span
					className="now-who"
					style={{ paddingLeft: `${depth * 18}px` }}
					title={depth ? "called by the run above" : undefined}
				>
					{depth > 0 && (
						<span className="now-tree" aria-hidden="true">
							└
						</span>
					)}
					{isRunInProgress(run) && <Live title="running now" />}
					<code>
						{run.graphId}/{run.name}
					</code>
				</span>
			),
		},
		{
			key: "started",
			head: "started",
			holds: "num",
			givesWay: 2,
			cell: ({ run }) => localTimeOf(run.startedAt),
		},
		{
			key: "duration",
			head: "duration",
			holds: "num",
			cell: ({ run }) =>
				run.endedAt
					? spanWordsOf(Date.parse(run.endedAt) - Date.parse(run.startedAt))
					: isRunInProgress(run)
						? `${spanWordsOf(nowMs - Date.parse(run.startedAt))} so far`
						: "—",
		},
		{
			key: "status",
			head: "status",
			cell: ({ run }) => (
				<span className={`pill s-${shownStatusOf(run)}`}>
					{isRunInProgress(run)
						? "running"
						: shownStatusOf(run) === "success"
							? "done"
							: shownStatusOf(run)}
				</span>
			),
		},
		{
			key: "calls",
			head: "calls",
			holds: "num",
			givesWay: 1,
			cell: ({ run }) => countOf(run.calls, "call"),
		},
		{
			key: "cost",
			head: "cost",
			holds: "num",
			givesWay: 1,
			// kept once its captures settled; "…" until then
			cell: ({ run }) => (run.cost === undefined ? "…" : dollarsOf(run.cost)),
		},
	];
}

/** A turn's heading: the pulse while any of its runs runs, the thread and the turn, when it started. */
function TurnHead({ turn }: { turn: NowTurn }) {
	return (
		<span className="now-turn" data-component="NowTurn">
			{turn.isLive && <Live title="a run of this turn is running" />}
			<b>
				{threadWords(turn.threadId)} · turn {turn.turn}
			</b>
			<span className="f">started {localTimeOf(turn.root.startedAt)}</span>
			{turn.isLive && <span className="pill s-running">running</span>}
		</span>
	);
}

/** Recording on with nothing running, or off: said over the runs kept. */
function NowQuiet(props: { isRecording: boolean; lastRunMs?: number }) {
	return props.isRecording ? (
		<div className="now-empty" data-testid="now-quiet">
			Recording is on · <b>no run right now</b>
			{props.lastRunMs !== undefined &&
				` · last run ${agoWordsOf(props.lastRunMs)}`}
			. The next run of a served graph appears here as it is recorded: start one
			from your app, or have your agent run one.
		</div>
	) : (
		<div className="now-empty" data-testid="now-off">
			Recording is <b>off</b>: no new run is kept. These are the runs kept
			before. Turn it on with the switch in the rail.
		</div>
	);
}

export function NowView(props: {
	/** The instance's newest runs, every graph's, newest first. */
	runs: RunListing[];
	isRecording: boolean;
	onOpenRun: (run: RunListing) => void;
}) {
	const nowMs = useNow(1_000);
	const [thread, setThread] = useState(EVERY_THREAD);
	const turns = nowTurnsOf(props.runs);
	const shown = turns.filter(
		(turn) => thread === EVERY_THREAD || turn.threadId === thread,
	);
	const isLive = turns.some((turn) => turn.isLive);
	const newest = props.runs[0];
	return (
		<section
			className="now-place"
			data-testid="now-view"
			data-component="NowView"
		>
			<div className="now-bar" data-component="NowFilter">
				<label>
					follow{" "}
					<select
						data-testid="now-thread"
						aria-label="follow one conversation"
						value={thread}
						onChange={(event) => setThread(event.target.value)}
					>
						<option value={EVERY_THREAD}>every conversation</option>
						{threadsFollowedOf(turns).map((each) => (
							<option key={each} value={each}>
								{threadWords(each)}
							</option>
						))}
					</select>
				</label>
				<span
					className="f term"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a term whose meaning the keyboard reaches
					tabIndex={0}
					title="A new run appears in its turn as it is recorded; nothing else moves. Rows are runs of any graph, nested ones under the run that called them, in call order."
				>
					newest turn on top
				</span>
			</div>
			{!isLive && (
				<NowQuiet
					isRecording={props.isRecording}
					lastRunMs={newest && nowMs - Date.parse(newest.startedAt)}
				/>
			)}
			{shown.length > 0 && (
				<DataGrid
					component="NowRuns"
					label="every graph's runs, by turn"
					columns={columnsOf(nowMs)}
					groups={shown.map((turn) => ({
						name: <TurnHead turn={turn} />,
						rows: turn.rows,
					}))}
					keyOf={({ run }) => `${run.graphId}/${run.name}`}
					rowOf={({ run }) => ({
						onOpen: () => props.onOpenRun(run),
						testId: "now-run",
						title: `opens ${run.graphId}/${run.name} in today's tools`,
						isShown: false,
					})}
				/>
			)}
		</section>
	);
}
