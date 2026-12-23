// The run picker (see-graph#D27, calls#D22; recording#D2, #D7): in the top bar, `run <name> · <time> · <n> calls ▾`,
// opening the two-level selector: the recordings, newest first, then the picked recording's runs as a vertical list by
// graph, then thread (prototype `recording-selector`, `recording-runs`). Only the run picked is read whole.
import {
	type RecordingSummary,
	type RunCode,
	type RunListing,
	type RunStateView,
	type RunSummary,
	shownStatusOf,
} from "@graph-bench/contracts";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { countOf, dollarsOf, percentOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { localTimeOf } from "../lib/local-time";
import { Live, Pulse } from "../lib/pulse";
import { isRunInProgress } from "./now-turns";
import { runOriginOf } from "./run-origin";

const timeOf = (iso: string) => localTimeOf(iso);
const endOf = (
	run: Pick<RunSummary, "status" | "threadStatus" | "interrupt">,
) => (run.status === "cut" ? "cut by stop" : shownStatusOf(run));
const callsOf = (run: { calls: number }) =>
	`${run.calls} call${run.calls === 1 ? "" : "s"}`;

const sizeOf = (bytes: number) =>
	bytes === 0
		? "0 kB"
		: bytes < 1_000_000
			? `${Math.max(1, Math.round(bytes / 1000))} kB`
			: `${(bytes / 1_000_000).toFixed(1)} MB`;

/** `22 min`, `1 h 5 min`: from its start to its end, or to now while it records. */
function durationOf(recording: RecordingSummary): string {
	const ms =
		(recording.endedAt ? Date.parse(recording.endedAt) : Date.now()) -
		Date.parse(recording.startedAt);
	const minutes = Math.max(0, Math.round(ms / 60_000));
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

async function readJson<T>(path: string): Promise<T | undefined> {
	try {
		const response = await fetch(path);
		return response.ok ? ((await response.json()) as T) : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The recordings and the picked one's runs, read while the menu is open, again at each live seq; with no recording
 * asked, the newest is picked.
 */
function useRecordings(
	open: boolean,
	liveSeq: number,
	asked: number | undefined,
) {
	const [recordings, setRecordings] = useState<RecordingSummary[]>();
	const [runs, setRuns] = useState<{ id: number; runs: RunListing[] }>();
	const picked = asked ?? recordings?.[0]?.id;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads them again while the menu is open.
	useEffect(() => {
		if (!open) return;
		let current = true;
		readJson<RecordingSummary[]>("/api/recordings").then((read) => {
			if (current && read) setRecordings(read);
		});
		return () => {
			current = false;
		};
	}, [open, liveSeq]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the picked recording's runs again.
	useEffect(() => {
		if (!open || picked === undefined) return;
		let current = true;
		readJson<RunListing[]>(`/api/runs?recording=${picked}`).then((read) => {
			if (current && read) setRuns({ id: picked, runs: read });
		});
		return () => {
			current = false;
		};
	}, [open, liveSeq, picked]);
	return {
		recordings,
		picked,
		runs: runs !== undefined && runs.id === picked ? runs.runs : undefined,
	};
}

/** A runs read that failed, said whole on one short line: its first line, cut, and that it is read again. */
export const runsReadProblemWords = (problem: string): string =>
	`couldn't read runs: ${(problem.trim().split("\n")[0] ?? "").slice(0, 100)} · retrying`;

export function RunPicker(props: {
	/** The graph's runs are not read yet: the skeleton's "…", never "no run yet" for a graph that may have runs (experience-fixes#D13, v2-F11). */
	reading: boolean;
	/** Why the last read of the graph's runs failed, while it is read again: said in place of "reading runs…". */
	readProblem?: string;
	runs: RunSummary[];
	/** How many runs the graph has, as the sidebar says; the list holds the newest of them (T51). */
	runCount?: number;
	picked?: string;
	/** The run open, read whole: listed too when it is older than the newest the list holds (V2-26). */
	open?: RunSummary;
	/** The state view of the run shown: it lists its thread's runs, each with the channels it changed. */
	thread?: RunStateView;
	liveSeq: number;
	/** A run picked in the selector, of this graph or another. */
	onPick: (graphId: string, run: string) => void;
}) {
	const [open, setOpen] = useState(false);
	// The top bar clips what overflows it: the menu is placed on the page, under its button.
	const [menuAt, setMenuAt] = useState({ top: 0, left: 0 });
	const pickerRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	// V2-26: the run open, never the newest in its stead
	const runs =
		props.open && !props.runs.some((run) => run.name === props.open?.name)
			? [...props.runs, props.open]
			: props.runs;
	const shown =
		runs.find((run) => run.name === props.picked) ??
		(props.picked === undefined ? runs[0] : undefined);
	const [chosenRecording, setChosenRecording] = useState<number>();
	const listed = useRecordings(
		open,
		props.liveSeq,
		chosenRecording ?? shown?.recording,
	);
	const pickedRecording = listed.picked;
	useEffect(() => {
		if (!open) return;
		const closeOutside = (event: MouseEvent) => {
			if (!pickerRef.current?.contains(event.target as Node)) setOpen(false);
		};
		// a tool key or an address jump moves the page: the menu closes with it (V2-7)
		const closeOnPageKey = (event: KeyboardEvent) => {
			if (/^[0-9/]$/.test(event.key)) setOpen(false);
		};
		document.addEventListener("mousedown", closeOutside);
		window.addEventListener("keydown", closeOnPageKey, true);
		return () => {
			document.removeEventListener("mousedown", closeOutside);
			window.removeEventListener("keydown", closeOnPageKey, true);
		};
	}, [open]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a run picked from anywhere (an address, a chip) closes the menu.
	useEffect(() => {
		setOpen(false);
		setChosenRecording(undefined);
	}, [props.picked]);
	if (runs.length === 0 && props.reading)
		return (
			<span
				className="run-picker none"
				data-testid="run-picker"
				data-component="run-picker"
			>
				{props.readProblem
					? runsReadProblemWords(props.readProblem)
					: "reading runs…"}
			</span>
		);
	if (runs.length === 0)
		return (
			<span
				className="run-picker none"
				data-testid="run-picker"
				data-component="run-picker"
			>
				no run yet
			</span>
		);
	const close = () => {
		setOpen(false);
		buttonRef.current?.focus();
	};
	const pick = (graphId: string, name: string) => {
		props.onPick(graphId, name);
		setOpen(false);
		// Focus goes back to the page, so g and f work at once (v4-F10).
		buttonRef.current?.blur();
	};
	const hasCode = runs.some((run) => run.code);
	const recordings = listed.recordings;
	return (
		<div
			className="run-picker"
			data-testid="run-picker"
			data-component="run-picker"
			ref={pickerRef}
		>
			<button
				type="button"
				ref={buttonRef}
				className="run-button"
				aria-haspopup="menu"
				aria-expanded={open}
				data-testid="run-picker-button"
				onClick={(event) => {
					const below = event.currentTarget.getBoundingClientRect();
					setMenuAt({
						top: below.bottom + 4,
						left: Math.max(8, Math.min(below.left, window.innerWidth - 748)),
					});
					setOpen((isOpen) => !isOpen);
				}}
				onKeyDown={(event) => {
					if (event.key === "Escape" && open) {
						event.stopPropagation();
						close();
					}
				}}
			>
				<b>{shown?.name ?? props.picked}</b>{" "}
				{shown && <span className="f">{timeOf(shown.startedAt)}</span>}{" "}
				<span aria-hidden="true">▾</span>
			</button>
			{open && (
				<div
					className="run-menu recmenu"
					role="menu"
					data-testid="run-menu"
					style={menuAt}
					onKeyDown={(event) => moveInMenu(event, close)}
				>
					<div
						className={hasCode ? "recruns here withcode" : "recruns here"}
						data-component="graph-runs"
					>
						<div className="recst">
							{shown?.graphId} ·{" "}
							{runCountWordsOf(props.runCount, props.runs.length)}
						</div>
						<div className="rrr rrhead" aria-hidden="true">
							<i />
							<span>run</span>
							<span>started</span>
							<span>by</span>
							{hasCode && <span>code</span>}
							<span className="r">time</span>
							<span className="r">calls</span>
							<span className="r">cost</span>
							<span className="r">cache read</span>
							<span>{props.thread ? "channels changed" : ""}</span>
							<span />
						</div>
						{/* doc 1374: the runs in progress first, the pulse on each, then the finished ones as before */}
						{runs.some(isRunInProgress) && (
							<div className="rrthread rrlive" data-testid="graph-runs-live">
								{runs.filter(isRunInProgress).map((run) => (
									<GraphRunRow
										key={run.name}
										run={run}
										current={run.name === shown?.name}
										hasCode={hasCode}
										onPick={() => pick(run.graphId, run.name)}
									/>
								))}
							</div>
						)}
						{threadsOf(
							runs.filter((run) => !isRunInProgress(run)),
							shown?.threadId,
						).map(([thread, runs]) => (
							<div key={thread} className="rrthread" data-testid="graph-thread">
								{runs.length > 1 && (
									<div className="rrth f">
										{thread === shown?.threadId ? "this thread" : "a thread"},{" "}
										{runs.length} runs, the first on top
									</div>
								)}
								{runs.map((run) => (
									<GraphRunRow
										key={run.name}
										run={run}
										current={run.name === shown?.name}
										hasCode={hasCode}
										changed={props.thread?.runs
											.find((each) => each.run === run.name)
											?.changes.map((change) => change.channel)}
										onPick={() => pick(run.graphId, run.name)}
									/>
								))}
							</div>
						))}
					</div>
					<OtherGraphsByRecording
						recordings={recordings}
						picked={pickedRecording}
						runs={listed.runs}
						shownGraphId={shown?.graphId}
						onChoose={setChosenRecording}
						onPick={pick}
					/>
				</div>
			)}
		</div>
	);
}

/** One run of the graph shown, in columns; who started it said on every row (T83, V2-28). */
export function GraphRunRow(props: {
	run: RunSummary;
	current: boolean;
	hasCode: boolean;
	/** The channels it changed, when the state view of its thread is read. */
	changed?: string[];
	onPick: () => void;
}) {
	const { run, current, changed } = props;
	const isLive = isRunInProgress(run);
	return (
		<button
			type="button"
			role="menuitem"
			className={`rrr${current ? " on" : ""}${isLive ? " live" : ""}`}
			aria-current={current}
			data-testid="graph-run"
			// biome-ignore lint/a11y/noAutofocus: the menu opens on its picked run, as a menu does
			autoFocus={current}
			onClick={props.onPick}
		>
			<i className="rrcheck">
				{current ? "✓" : isLive ? <Live title="running now" /> : ""}
			</i>
			<b title={run.name}>{run.name}</b>
			<span className="f">
				{isLive
					? `since ${localTimeOf(run.startedAt, "minutes")}`
					: timeOf(run.startedAt)}
			</span>
			<span className="f" data-testid="graph-run-origin">
				{runOriginOf(run)}
			</span>
			{props.hasCode && <CodeOf code={run.code} />}
			<span className="r">
				{run.endedAt
					? clockWords(Date.parse(run.endedAt) - Date.parse(run.startedAt))
					: ""}
			</span>
			<span className="r">{run.calls}</span>
			<span className="r">
				{isLive ? "…" : run.cost == null ? "" : dollarsOf(run.cost)}
			</span>
			<span className="r">
				{run.readShare == null ? "" : percentOf(run.readShare)}
			</span>
			<span className="rrch" title={changed?.join(", ")}>
				{changed && (
					<>
						<b>{changed.length}</b> {changed.join(", ")}
					</>
				)}
			</span>
			<span className={endOf(run) === "success" ? "f" : "rrend"}>
				{endOf(run)}
			</span>
		</button>
	);
}

/**
 * The other graphs' runs, by recording: the recordings, then the picked one's runs. A project with no recording says so
 * once the read answers, never a wait with no end (V2-31).
 */
export function OtherGraphsByRecording(props: {
	/** Not read yet while undefined. */
	recordings?: RecordingSummary[];
	picked?: number;
	/** The picked recording's runs; not read yet while undefined. */
	runs?: RunListing[];
	shownGraphId?: string;
	onChoose: (recording: number) => void;
	onPick: (graphId: string, run: string) => void;
}) {
	const { recordings, picked } = props;
	const recording = recordings?.find((each) => each.id === picked);
	return (
		<>
			<div
				className="recsel"
				data-component="recording-selector"
				data-testid="recording-selector"
			>
				<div className="recst">Other graphs, by recording</div>
				{recordings === undefined && <div className="f rrempty">—</div>}
				{recordings?.length === 0 && (
					<div className="f rrempty" data-testid="no-recording">
						no recording yet
					</div>
				)}
				{recordings?.map((each) => (
					<button
						type="button"
						role="menuitem"
						key={each.id}
						className={each.id === picked ? "recrow on" : "recrow"}
						data-testid="recording-row"
						onClick={() => props.onChoose(each.id)}
					>
						{each.live ? (
							<Live title="recording now" />
						) : (
							<Pulse off beat={0} />
						)}{" "}
						<b>{each.name}</b>{" "}
						<span className="f">
							{timeOf(each.startedAt)} · {durationOf(each)} · {each.runCount}{" "}
							run{each.runCount === 1 ? "" : "s"} ·{" "}
							{each.graphs.join(", ") || "no graph yet"} · {sizeOf(each.bytes)}
							{each.cut ? ` · ${each.cut} cut by stop` : ""}
						</span>
					</button>
				))}
			</div>
			{recordings?.length !== 0 && (
				<RecordingRuns
					name={recording?.name}
					runs={props.runs}
					shownGraphId={props.shownGraphId}
					onPick={props.onPick}
				/>
			)}
		</>
	);
}

/** The picked recording's runs of the other graphs, by graph, then thread. */
export function RecordingRuns(props: {
	name?: string;
	runs?: RunListing[];
	shownGraphId?: string;
	onPick: (graphId: string, run: string) => void;
}) {
	return (
		<div
			className="recruns"
			data-component="recording-runs"
			data-testid="recording-runs"
		>
			<div className="recst">runs in {props.name ?? "…"}</div>
			{props.runs === undefined ? (
				<div className="f rrempty">—</div>
			) : props.runs.length === 0 ? (
				<div className="f rrempty">no run in this recording</div>
			) : (
				graphsOf(
					props.runs.filter((run) => run.graphId !== props.shownGraphId),
				).map(([graphId, threads]) => (
					<div className="rrg" key={graphId}>
						<div className="rrgh">{graphId}</div>
						{threads.map((thread) => (
							<div
								className="rrt"
								key={thread[0]?.threadId}
								data-testid="run-thread"
							>
								<div className="rrth f">
									thread {thread[0]?.threadId.slice(0, 8)} · {thread.length} run
									{thread.length === 1 ? "" : "s"}
								</div>
								{thread.map((run, turn) => (
									<button
										type="button"
										role="menuitem"
										key={run.name}
										className="rrr"
										onClick={() => props.onPick(run.graphId, run.name)}
									>
										{timeOf(run.startedAt)} <b>{run.name}</b>{" "}
										<span className="f">
											{run.startedAtNode
												? "node run"
												: turn === 0
													? "input"
													: "resume"}{" "}
											· {callsOf(run)} · {endOf(run)}
											{run.code && (
												<span title={run.code.checkout}> · {run.code.at}</span>
											)}
											<span data-testid="recording-run-origin">
												{" "}
												· {runOriginOf(run)}
											</span>
										</span>
										{run.startedAtNode && (
											<span
												className="pill atnode"
												data-component="run-started-at"
											>
												started at {run.startedAtNode}
											</span>
										)}
									</button>
								))}
							</div>
						))}
					</div>
				))
			)}
		</div>
	);
}

/** T51: `30 runs, the newest 20 here`: the graph's count, the sidebar's, beside what the list holds. */
export const runCountWordsOf = (runCount = 0, listed: number): string =>
	`${countOf(Math.max(runCount, listed), "run")}${runCount > listed ? `, the newest ${listed} here` : ""}`;

/** The branch and commit a run was at; a long branch is cut, never the commit that tells two runs apart. */
export function CodeOf({ code }: { code?: RunCode }) {
	const [, branch, commit = ""] =
		/^(.*?)(@?[0-9a-f]{7}\+?)?$/.exec(code?.at ?? "") ?? [];
	return (
		<span className="rrcode" title={code && `${code.at} · ${code.checkout}`}>
			<span>{branch}</span>
			{commit}
		</span>
	);
}

/** The graph's runs by thread, the one shown first, each thread's oldest first: what a turn added reads downwards. */
function threadsOf(
	runs: RunSummary[],
	shown: string | undefined,
): [string, RunSummary[]][] {
	return [...Map.groupBy(runs, (run) => run.threadId)]
		.map(([thread, held]): [string, RunSummary[]] => [
			thread,
			held.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)),
		])
		.sort(([a], [b]) => Number(b === shown) - Number(a === shown));
}

/** The runs by graph (named order), then by thread (newest thread first), each thread's runs oldest first (its turns). */
function graphsOf(runs: RunListing[]): [string, RunListing[][]][] {
	const byGraph = new Map<string, Map<string, RunListing[]>>();
	for (const run of runs) {
		const threads = byGraph.get(run.graphId) ?? new Map<string, RunListing[]>();
		threads.set(run.threadId, [...(threads.get(run.threadId) ?? []), run]);
		byGraph.set(run.graphId, threads);
	}
	return [...byGraph.entries()]
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([graphId, threads]) => [
			graphId,
			[...threads.values()].map((thread) => thread.slice().reverse()),
		]);
}

/** Arrows move between the menu's runs, Escape closes it back onto its button. */
function moveInMenu(
	event: React.KeyboardEvent<HTMLDivElement>,
	close: () => void,
) {
	if (event.key === "Escape") {
		event.stopPropagation();
		close();
		return;
	}
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (step === undefined) return;
	event.preventDefault();
	event.stopPropagation();
	const items = Array.from(event.currentTarget.querySelectorAll("button"));
	const focused = items.indexOf(document.activeElement as HTMLButtonElement);
	const at =
		focused < 0
			? items.findIndex((item) => item.ariaCurrent === "true")
			: focused;
	items[(at + step + items.length) % items.length]?.focus();
}
