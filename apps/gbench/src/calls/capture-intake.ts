// The capture hook's files into the records (capture-hook#D6, #D14, #D24): the instance reads each `<pid>.jsonl` of its
// folder's capture folder from where it stopped, keeps each complete call, drops what is older than the retention.
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { APP_RUNS_URL } from "@graph-bench/contracts";
import {
	type CapturedCallCreation,
	type Records,
	Records as RecordsOf,
} from "../records";
import { CaptureCallsFold } from "./capture-calls-fold";
import { pidIsGone, removeCaptureFiles } from "./capture-files";
import { retentionDaysOf } from "./capture-retention";
import {
	CAPTURE_INTAKE_EVERY_MS,
	CAPTURE_RETENTION_DAYS_DEFAULT,
} from "./consts";

const NEWLINE = 0x0a;

interface CaptureIntakeOptions {
	/** The capture folder the hook was told (`GBENCH_CAPTURE_DIR`). */
	folder: string;
	/** The time retention is counted from; now when not given. */
	clock?: () => Date;
	/** Whether a pid still runs; the process's own check by default, injected by a test. */
	isGone?: (pid: number) => boolean;
	/** app-project#1261: the folder is an app project; each call kept is told, so its run is made. */
	app?: { kept(call: CapturedCallCreation): void };
}

/** The options the instance's intake started with, per capture folder: a verb's one read keys and tells calls the same way. */
const started = new Map<string, CaptureIntakeOptions>();

/** One file's read since its recorded offset: the bytes, and where each complete line begins. */
function newLinesOf(path: string, from: number) {
	const size = statSync(path).size;
	const start = size < from ? 0 : from;
	const bytes = Buffer.alloc(size - start);
	const descriptor = openSync(path, "r");
	try {
		readSync(descriptor, bytes, 0, bytes.length, start);
	} finally {
		closeSync(descriptor);
	}
	const lines: { text: string; at: number }[] = [];
	let lineStart = 0;
	for (let at = 0; at < bytes.length; at++) {
		if (bytes[at] !== NEWLINE) continue;
		lines.push({
			text: bytes.subarray(lineStart, at).toString("utf8"),
			at: start + lineStart,
		});
		lineStart = at + 1;
	}
	return { lines, start, endOfCompleteLines: start + lineStart };
}

/** Reads the folder's files once; returns how many calls were kept. */
function readCaptureFiles(
	records: Records,
	given: CaptureIntakeOptions,
): number {
	const options = { ...started.get(given.folder), ...given };
	let files: string[];
	try {
		files = readdirSync(options.folder).filter((name) =>
			name.endsWith(".jsonl"),
		);
	} catch {
		return 0;
	}
	const cutoff = new Date(
		(options.clock ?? (() => new Date()))().getTime() -
			retentionDaysOf(options.folder, CAPTURE_RETENTION_DAYS_DEFAULT) *
				86_400_000,
	).toISOString();
	let kept = 0;
	for (const name of files) {
		const path = join(options.folder, name);
		const held = records.captured.fileOffset(name);
		let read: ReturnType<typeof newLinesOf>;
		try {
			read = newLinesOf(path, held);
		} catch {
			continue;
		}
		// every read starts from the file's settled byte, so a call still open is folded again from its `start`
		const fold = new CaptureCallsFold(Boolean(options.app));
		const keep = (call: CapturedCallCreation) => {
			if (call.startedAt < cutoff || !records.captured.add(call)) return;
			kept++;
			options.app?.kept(call);
		};
		for (const line of read.lines) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(line.text);
			} catch {
				continue;
			}
			const complete = fold.take(parsed, line.at);
			if (complete) keep(complete);
		}
		const pid = Number.parseInt(name, 10);
		const gone = Number.isInteger(pid) && (options.isGone ?? pidIsGone)(pid);
		for (const incomplete of fold.endedCalls(gone)) keep(incomplete);
		const settled = fold.settledBefore(read.endOfCompleteLines);
		if (settled !== held) records.captured.setFileOffset(name, settled);
	}
	return kept;
}

/** Retention at the instance's start (capture-hook#D14, D34d): the calls and the files wholly older than the folder's days are deleted. */
function applyRetention(
	records: Records,
	options: CaptureIntakeOptions,
): number {
	const days = retentionDaysOf(options.folder, CAPTURE_RETENTION_DAYS_DEFAULT);
	const cutoff = new Date(
		(options.clock ?? (() => new Date()))().getTime() - days * 86_400_000,
	);
	const files = removeCaptureFiles(
		options.folder,
		{ kind: "written-before", epochMs: cutoff.getTime() },
		options.isGone ?? pidIsGone,
	);
	for (const name of files.removed) records.captured.forgetFile(name);
	return records.captured.removeStartedBefore(cutoff.toISOString());
}

/** Applies the retention, then reads the capture folder now and every second until stopped. */
function startCaptureIntake(records: Records, options: CaptureIntakeOptions) {
	// the folder is made by what first writes into it: the hook, or the record switch's flag
	started.set(options.folder, options);
	applyRetention(records, options);
	const tick = () => {
		try {
			readCaptureFiles(records, options);
		} catch {
			// a file the hook is writing, read half: the next tick reads it whole
		}
	};
	tick();
	const timer = setInterval(tick, CAPTURE_INTAKE_EVERY_MS);
	return { stop: () => clearInterval(timer), tick };
}

export const CaptureIntake = {
	start: startCaptureIntake,
	/** One read of every checkout's: before a purge, so nothing just written comes back, and after a replay, whose server may hold another one's env file. */
	readEvery: (records: Records, clock?: () => Date) => {
		for (const each of RecordsOf.everyCheckout(records)) {
			const { captureFolder: folder } = each.project;
			// an app's calls make its runs, which only its own intake does: left for it, their place in the file kept
			const isApp = each.graphs.list().some(({ url }) => url === APP_RUNS_URL);
			if (isApp && !started.has(folder)) continue;
			readCaptureFiles(each, { folder, ...(clock ? { clock } : {}) });
		}
	},
	/** One read, for the verbs that must see what the hook just wrote. */
	readNow: (records: Records, options: CaptureIntakeOptions) =>
		readCaptureFiles(records, options),
	applyRetention,
};
