// Now (doc 1374): the one source the Now place, the rail's pulses, the header's "N runs live" and the run picker read
// the instance's runs in progress and their recorded callers from. A turn is a root run (an app turn: intake/rNN,
// application/rNN) with every run nested in it, under the run that called it, in call order.
import type { RunListing, RunStatus } from "@graph-bench/contracts";

/** The open link lands on Now while a run started this recently (doc 1374, Stefan's choice (2)). */
export const LANDS_ON_NOW_WITHIN_MS = 120_000;

/** A run under way: started and not ended. */
export const isRunInProgress = (run: { status: RunStatus }): boolean =>
	run.status === "running" || run.status === "pending";

/** The runs in progress, of every graph, in the order given. */
export const liveRunsOf = <Run extends { status: RunStatus }>(
	runs: Run[],
): Run[] => runs.filter(isRunInProgress);

/** One row of a turn: the run, and how deep it is nested under the turn's root. */
export interface NowRow {
	run: RunListing;
	depth: number;
}

export interface NowTurn {
	root: RunListing;
	threadId: string;
	/** Its place among its thread's turns the window holds, the first 1. */
	turn: number;
	rows: NowRow[];
	isLive: boolean;
}

const keyOf = (run: { graphId: string; name: string }) =>
	`${run.graphId}/${run.name}`;
const byStart = (left: RunListing, right: RunListing) =>
	left.startedAt.localeCompare(right.startedAt) ||
	keyOf(left).localeCompare(keyOf(right));

/**
 * The runs as turns, the newest turn on top; in a turn the root first, each nested run under its caller, callers' runs
 * in the order they started. A run whose caller the list does not hold heads a turn of its own. Rows are placed by
 * when they started, which never changes: a run arriving adds its row and moves none already shown.
 */
export function nowTurnsOf(runs: RunListing[]): NowTurn[] {
	const held = new Map(runs.map((run) => [keyOf(run), run]));
	const callerOf = (run: RunListing) =>
		run.nestedIn && held.get(keyOf(run.nestedIn));
	const called = Map.groupBy(
		runs.filter((run) => callerOf(run)),
		(run) => keyOf(run.nestedIn as NonNullable<RunListing["nestedIn"]>),
	);
	const rowsUnder = (run: RunListing, depth: number): NowRow[] => [
		{ run, depth },
		...(called.get(keyOf(run)) ?? [])
			.toSorted(byStart)
			.flatMap((each) => rowsUnder(each, depth + 1)),
	];
	const roots = runs.filter((run) => !callerOf(run)).toSorted(byStart);
	const turnsSeen = new Map<string, number>();
	const turns = roots.map((root): NowTurn => {
		const turn = (turnsSeen.get(root.threadId) ?? 0) + 1;
		turnsSeen.set(root.threadId, turn);
		const rows = rowsUnder(root, 0);
		return {
			root,
			threadId: root.threadId,
			turn,
			rows,
			isLive: rows.some(({ run }) => isRunInProgress(run)),
		};
	});
	return turns.reverse();
}

/** The conversations Now can follow, the newest first, each once. */
export const threadsFollowedOf = (turns: NowTurn[]): string[] => [
	...new Set(turns.map((turn) => turn.threadId)),
];

/** The open link lands on Now: recording is on and a run started in the last 2 min. */
export function isLandingOnNow(
	runs: Pick<RunListing, "startedAt">[],
	isRecording: boolean,
	nowMs: number,
): boolean {
	return (
		isRecording &&
		runs.some(
			(run) => nowMs - Date.parse(run.startedAt) < LANDS_ON_NOW_WITHIN_MS,
		)
	);
}

/** `12 s ago`, `2 min ago`, `3 h ago`, `2 d ago`: a graph's last run, as the rail says it. */
export function agoWordsOf(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds} s ago`;
	if (seconds < 3_600) return `${Math.floor(seconds / 60)} min ago`;
	if (seconds < 86_400) return `${Math.floor(seconds / 3_600)} h ago`;
	return `${Math.floor(seconds / 86_400)} d ago`;
}
