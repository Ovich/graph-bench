// A worktree's version server as its start was recorded: its PID and when it started, what tells it from a later program
// given that PID (AGENTS rule 6), and from a server an older gbench started with no start time kept (T114, T117c).
import { processIsAlive } from "../lib/process-alive";
import { isSameProcess, processTable } from "../lib/process-table";
import { treeStopLine } from "../lib/process-tree";
import { Records } from "../records";

/** A worktree's server as started: its PID and when, epoch ms. */
const startedKey = (root: string) => `started:${root}`;

/** A server recorded with no start time (an older gbench's) whose stop line was said, by its PID: said once (T114). */
const olderSaidKey = (root: string) => `older-said:${root}`;

/** The worktree's server just started: its PID and when, epoch ms. */
export function recordStart(
	records: Records,
	root: string,
	pid: number,
	since: number,
): void {
	records.meta.set(startedKey(root), `${pid} ${since}`);
}

/** The worktree's server as its start was recorded; none where no start was. */
export function recordedStartOf(
	records: Records,
	root: string,
): { pid?: number; since?: number } {
	const [pid, since] = (records.meta.get(startedKey(root)) ?? "")
		.split(" ")
		.map(Number);
	return { pid, since };
}

/** The PID still runs the process started at `since`, never a later program given it. */
export const isStillStarted = (pid: number, since: number): boolean =>
	processIsAlive(pid) &&
	isSameProcess(
		pid,
		since,
		new Map(processTable([pid]).map((row) => [row.pid, row.startedMs])),
	);

/** The worktree's server is the one its start recorded, that PID still the process started then. */
export function isRecordedStart(
	records: Records,
	root: string,
	pid: number,
): boolean {
	const started = recordedStartOf(records, root);
	return (
		started.pid === pid &&
		started.since !== undefined &&
		isStillStarted(pid, started.since)
	);
}

/** T114 (R3): a server an older gbench started has no start time to tell it from a later program given its PID: never
 * killed, never waited for; the person told once how to stop it. */
export function sayOlderServer(
	records: Records,
	root: string,
	pid: number,
	port: number,
): void {
	if (records.meta.get(olderSaidKey(root)) === String(pid)) return;
	records.meta.set(olderSaidKey(root), String(pid));
	Records.sayOnce(
		records.project.recordsFolder,
		`version server pid ${pid} was started by an older gbench and is not stopped by this one: it still holds port ${port} and its files are kept, so this version starts again only once it ends; stop it: ${treeStopLine(pid)}`,
	);
}
