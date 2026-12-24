// A recorded instance whose process lives and holds its port but does not answer yet, a slow read of its records
// (field-019#D18): joined once it answers, never replaced by a second instance on another port.
import { processIsAlive } from "../lib/process-alive";
import { isSameProcess } from "../lib/process-table";
import { portIsFree } from "./folder-port";
import {
	busyWithOf,
	type InstanceRecord,
	type UpgradeAtWork,
	upgradeWords,
} from "./instance-record";

/** A live instance on its port that did not answer within the bound: busy, and the command was not sent (T38). */
export class InstanceBusy extends Error {
	constructor(
		/** Null while another gbench is still starting it, before its process is recorded (T115b). */
		readonly pid: number | null,
		/** Null too before that gbench has written the instance's record (T117c). */
		readonly port: number | null,
		/** What it said it is busy with, when it said (migrating its records). */
		readonly busyWith?: string,
	) {
		super(
			`instance busy (${pid === null ? "another gbench is starting it" : `pid ${pid}`})${port === null ? "" : ` on :${port}`}${busyWith ? `, ${busyWith}` : ""}: no answer in time; not started: run the same line again`,
		);
	}
}

/** The instance is upgrading its records, past this command's wait (UP-1): at work, never one that did not start. */
export class InstanceUpgrading extends Error {
	constructor(upgrade: UpgradeAtWork) {
		super(
			`the bench is ${upgradeWords(upgrade)}; the same line waits for it: run it again`,
		);
	}
}

/** The instance of another build is sending: it was not replaced, so nothing in flight is cut. */
export class InstanceSending extends Error {
	constructor(checkouts: readonly string[]) {
		super(
			`the bench of another build is still sending for ${checkouts.join(", ")}: not replaced, nothing cut; run this again once it is done`,
		);
	}
}

/**
 * The instance of another build or version this command came to replace still runs, asked to stop and then ended by its
 * tree (IS-2): no broken bench, the person ends that one process and runs the line again.
 */
export class PreviousInstanceWontStop extends Error {
	constructor(
		readonly pid: number,
		/** `build <sha>`, or `version <x.y.z>`: what the person upgraded from. */
		readonly previous: string,
		reason: string,
	) {
		super(
			`the previous instance (pid ${pid}, ${previous}) won't stop: ${reason}`,
		);
	}
}

/**
 * Whether the process the system lists for a pid is still the folder's bench: by its command line; where the system hides
 * that (Windows, its own processes), by its start (UP-5). The pid was the bench's at `since`, so only the bench can have
 * it and have started by then, whatever a slow spawn put between the two; 2 s more, the system's start being to the
 * second. Not listed, or neither readable: not the bench.
 */
export function isBenchProcess(
	listed: { pid: number; startedMs: number; command: string } | undefined,
	/** `since`: when the record or the note naming the pid was written, epoch ms. */
	bench: { folder: string; since: number },
	serveVerb: string,
): boolean {
	if (!listed) return false;
	const { pid, startedMs, command } = listed;
	return command
		? command.includes(serveVerb) &&
				command.includes(bench.folder.replace(/\s+/g, " "))
		: isSameProcess(pid, bench.since, new Map([[pid, startedMs]]));
}

/** The recorded pid when its process lives and the recorded port is bound: the instance, answering or not. */
export function liveInstancePid(record: InstanceRecord | null): number | null {
	return record?.pid != null &&
		processIsAlive(record.pid) &&
		!portIsFree(record.port)
		? record.pid
		: null;
}

/**
 * Waits up to `limitMs` for the live instance to answer: its answer; null once its process ended meanwhile (stopped, or
 * replaced by another command); `InstanceBusy` at the limit, so the caller never starts a second instance on another port.
 */
export async function answerOfBusy<Answer>(
	record: InstanceRecord,
	pid: number,
	/** Asked again until it answers; `waitMs`, what is left of the bound, is how long one question may take. */
	ask: (record: InstanceRecord, waitMs: number) => Promise<Answer | null>,
	limitMs: number,
): Promise<Answer | null> {
	const deadline = performance.now() + limitMs;
	do {
		const answer = await ask(
			record,
			Math.max(1, Math.round(deadline - performance.now())),
		);
		if (answer !== null) return answer;
		if (!processIsAlive(pid)) return null;
		await Bun.sleep(BUSY_RETRY_PAUSE_MS);
	} while (performance.now() < deadline);
	throw new InstanceBusy(pid, record.port, busyWithOf(record.folder, pid));
}

const BUSY_RETRY_PAUSE_MS = 100;

/** What `gbench --stop` did with an instance that holds its port and does not answer. */
export type UnansweringStop =
	| { kind: "ended"; pid: number }
	| { kind: "not-ended"; pid: number; reason: string };

/** One that could not be stopped, said the same by `--stop` and by a command that had to replace it. */
export const notEndedWords = (outcome: { pid: number; reason: string }) =>
	`could not stop pid ${outcome.pid}: ${outcome.reason}; end that process yourself`;

/** How the stop reads a pid's command line and ends its tree: the OS's, a test's fake. */
interface ProcessControl {
	commandLineOf(pid: number): string | null;
	endProcessTree(pid: number): Promise<boolean>;
}

/**
 * Ends the recorded instance that lives on its port but no longer answers, after checking the pid is still this
 * folder's bench (its command line runs `serveVerb` on `folder`): a pid the OS gave to another program is never ended.
 */
export async function endUnansweringInstance(
	pid: number,
	folder: string,
	serveVerb: string,
	control: ProcessControl,
): Promise<UnansweringStop> {
	const commandLine = control.commandLineOf(pid);
	if (commandLine === null)
		return {
			kind: "not-ended",
			pid,
			reason: "its command line cannot be read",
		};
	if (!commandLine.includes(serveVerb) || !commandLine.includes(folder))
		return {
			kind: "not-ended",
			pid,
			reason: "it is not this folder's bench any more",
		};
	return (await control.endProcessTree(pid))
		? { kind: "ended", pid }
		: { kind: "not-ended", pid, reason: "it still runs after being ended" };
}
