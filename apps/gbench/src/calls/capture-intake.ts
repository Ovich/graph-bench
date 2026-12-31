// The capture hook's files into the records (capture-hook#D6, #D14, #D24): the instance reads each `<pid>.<day>.jsonl` of its
// folder's capture folder, and each version server's under `versions/` (store-capture §5), from where it stopped, keeps
// each complete call and the store capture's lines (invocations, store calls, snapshots, items, outside reads), drops
// what is older than the retention.
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import {
	APP_RUNS_URL,
	type InvokeLine,
	type InvokeOutputLine,
	type ItemLine,
	type NotHermeticLine,
	type OutsideReadLine,
	type ReplaySeedFile,
	type RootEndedLine,
	type SnapshotLine,
	type StepLine,
	type StoreLine,
} from "@graph-bench/contracts";
import type { CapturedCallCreation, Records } from "../records";
import {
	SEEDED_RUN_PREFIX,
	VERSIONS_CAPTURE_FOLDER,
	Versions,
} from "../versions";
import { CaptureCallsFold } from "./capture-calls-fold";
import { STORE_LINE_TYPES } from "./capture-file-lines";
import {
	captureFilesIn,
	pidIsGone,
	pidOfCaptureFile,
	removeCaptureFiles,
} from "./capture-files";
import { purgedEntryMark, purgeStoreOf } from "./capture-purge";
import { retentionDaysOf } from "./capture-retention";
import { CAPTURE_INTAKE_EVERY_MS } from "./consts";
import { completeCutCalls } from "./cut-calls-repair";

const NEWLINE = 0x0a;

interface CaptureIntakeOptions {
	/** The capture folder the hook was told (`GBENCH_CAPTURE_DIR`). */
	folder: string;
	/** The time retention is counted from; now when not given. */
	clock?: () => Date;
	/** Whether a capture file's process is gone; not running by default, its pid reused too for the instance (T67b). */
	isGone?: (pid: number, file: string) => boolean;
	/** app-project#1261: the folder is an app project; each call kept is told, so its run is made. */
	app?: { kept(call: CapturedCallCreation, file: string): void };
	/** Each call kept, of any project: its run's end moves (store-capture §3, project mode). */
	keptCall?(call: CapturedCallCreation, file: string): void;
	/** An invocation of the project's own process (not a version server's): its run is made, of the checkout `file`'s
	 * process ran in (T15b); `seeded`, a seeded run's line, root or nested (T83): its root the bench sent, its spend on
	 * the budget, its label its name (T71). */
	keptEntry?(line: InvokeLine, file: string, seeded?: SeededRoot): void;
	/** An app entry's output (T134), of the project's own process: its run's values, in the checkout `file`'s records. */
	keptOutput?(line: InvokeOutputLine, file: string): void;
	/** One event of an app entry's steps, its run's as a server run's stream gives them. */
	keptStep?(line: StepLine, file: string): void;
	/** The roots whose lines this read kept, none included: their entries' tags may change, those of the read before settle;
	 * `ended`, where each root of a hook that says its end stands, when this read moved it (T67b). */
	touchedRoots?(
		roots: ReadonlySet<string>,
		ended: ReadonlyMap<string, RootEnd>,
	): void;
	/** L-1: the roots of the project's own process whose end this read saw, in the checkout `file`'s process ran in: their
	 * runs close. */
	rootsClosed?(closings: RootClosing[], file: string): void;
	/** Before each tick's read: the hook's settings file kept current. */
	beforeRead?(): void;
}

/** A seeded run's line as the intake keeps it (T71, T83): its root named by its `--label` when it had one. */
export interface SeededRoot {
	label?: string;
}

/**
 * A seeded run's invoke (CLI decision 10): kept as any run's, its replay mark and server run taken off so it is a run of
 * its own graph in the pool; the root's store, which a replay takes no snapshot of, is the seed it ran on.
 */
function keepSeededRun(
	records: Records,
	line: InvokeLine,
	keptEntry: ((line: InvokeLine, seeded?: SeededRoot) => void) | undefined,
): void {
	const { replay = "", run_id: _, ...kept } = line;
	if (line.parentEntry) {
		keptEntry?.(kept, {});
		return;
	}
	const file = `${encodeURIComponent(replay)}.json`;
	let seed: ReplaySeedFile | undefined;
	try {
		seed = JSON.parse(
			readFileSync(join(Versions.storeSeedsFolderOf(records), file), "utf8"),
		);
	} catch {
		// read already, or gone: the run is kept all the same
	}
	keptEntry?.(kept, seed?.label ? { label: seed.label } : {});
	if (!seed) return;
	// T59a: read once its run is over, the seed goes
	Versions.dropSeedFile(records, replay);
	const head = { t: line.t, pid: line.pid };
	// a namespace the seed holds only some items of is a partial snapshot of them (T94 #1)
	const whole = new Set(seed.namespaces.map((each) => JSON.stringify(each)));
	const partial = new Map(
		seed.items
			.filter((item) => !whole.has(JSON.stringify(item.namespace)))
			.map((item) => [JSON.stringify(item.namespace), item.namespace]),
	);
	for (const namespace of [...seed.namespaces, ...partial.values()]) {
		const named = JSON.stringify(namespace);
		const items = seed.items
			.filter((item) => JSON.stringify(item.namespace) === named)
			.map((item) => {
				// the hook's own item hash, so an identical seed reads as one
				const hash = createHash("sha256")
					.update(JSON.stringify([item.namespace, item.key, item.value]))
					.digest("hex")
					.slice(0, 32);
				records.entries.addItem({ ...head, ...item, type: "item", hash });
				return hash;
			});
		records.entries.addSnapshot({
			...head,
			type: "snapshot",
			entry: line.entry,
			namespace,
			items,
			...(partial.has(named) ? { partial: true as const } : {}),
		});
	}
}

/** T71: the root entries a version server's hook named a seeded run's, read from its files (the intake strips the mark). */
function seededEntriesIn(folder: string): Set<string> {
	const seeded = new Set<string>();
	for (const name of captureFilesIn(folder)) {
		if (!name.startsWith(`${VERSIONS_CAPTURE_FOLDER}/`)) continue;
		let text: string;
		try {
			text = readFileSync(join(folder, name), "utf8");
		} catch {
			continue;
		}
		for (const line of text.split("\n")) {
			if (!line.includes(`"${SEEDED_RUN_PREFIX}`)) continue;
			try {
				const invoke = JSON.parse(line) as InvokeLine;
				if (
					invoke.type === "invoke" &&
					!invoke.parentEntry &&
					invoke.replay?.startsWith(SEEDED_RUN_PREFIX)
				)
					seeded.add(invoke.entry);
			} catch {
				// a line still being written
			}
		}
	}
	return seeded;
}

/** T67b: where a root of a hook that says its end stands: `stopped`, its process gone before its `root_ended` line. */
export type RootEnd = "running" | "ended" | "stopped";

/** L-1: how a root's run closes: at its `root_ended` line, with the error its stream threw; or its process ended first. */
export interface RootClosing {
	root: string;
	/** When the end was read: the `root_ended` line's time, or the read's that found the process gone. */
	at: string;
	error?: string;
	processEnded?: true;
}

/** T67b: a root's invoke from a hook that says its end marks it running, its `root_ended` line ended. */
function noteRootEnd(
	line: { type?: unknown },
	ended: Map<string, RootEnd>,
	open: Set<string>,
): void {
	if (line.type === "root_ended") {
		const root = (line as RootEndedLine).root_run_id;
		ended.set(root, "ended");
		open.delete(root);
	} else if (line.type === "invoke" && (line as InvokeLine).endSaid) {
		const root = (line as InvokeLine).root_run_id;
		ended.set(root, "running");
		open.add(root);
	}
}

/** L-1: a `root_ended` line, as its run closes. */
const closingOf = (line: RootEndedLine): RootClosing => ({
	root: line.root_run_id,
	at: new Date(line.t).toISOString(),
	...(typeof line.error === "string" ? { error: line.error } : {}),
});

/** One store capture line into the records; the root call it is of, when it says; false for a line of no store. */
function keepStoreLine(
	records: Records,
	line: { type?: unknown; entry?: unknown },
	keptEntry: ((line: InvokeLine) => void) | undefined,
): string | undefined | false {
	switch (line.type) {
		case "invoke": {
			const invoke = line as InvokeLine;
			if (keptEntry) keptEntry(invoke);
			else records.entries.add(invoke);
			return invoke.root_run_id;
		}
		case "store":
			records.entries.addStoreCall(line as StoreLine);
			break;
		case "snapshot":
			records.entries.addSnapshot(line as SnapshotLine);
			break;
		case "item":
			records.entries.addItem(line as ItemLine);
			return undefined;
		case "root_ended":
			return (line as RootEndedLine).root_run_id;
		case "outside_read":
			records.entries.addOutsideRead(line as OutsideReadLine);
			break;
		case "not_hermetic":
			records.entries.setNotHermetic(line as NotHermeticLine);
			break;
		case "graph_structure": {
			// drawn by the app's own process, where no server is there to ask
			const { graph, t, ...drawn } = line as unknown as StructureLine;
			records.structures.keep(graph, drawn, new Date(t).toISOString());
			return undefined;
		}
		case "status":
			// a hook error or a seed it could not take is kept to be said (T101); the line goes on to the calls' fold
			records.hookStatuses.add(line as Record<string, unknown>);
			return false;
		default:
			return false;
	}
	return typeof line.entry === "string"
		? records.entries.get(line.entry)?.root
		: undefined;
}

/** `graph_structure`: a graph's drawing, both forms. */
type StructureLine = { graph: string; t: number } & Parameters<
	Records["structures"]["keep"]
>[1];

/** The options the instance's intake started with, per capture folder: a verb's one read keys and tells calls the same way. */
const started = new Map<string, CaptureIntakeOptions>();

/** G-2: each file's size, settled offset and process state at its last read, by records folder and file name. */
const lastReads = new Map<string, string>();
/** More files than a project's capture folder holds at once (one per process and day): the oldest goes first. */
const LAST_READS_MOST = 2_000;

const sizeOf = (path: string): number | undefined => {
	try {
		return statSync(path).size;
	} catch {
		return undefined;
	}
};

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
	return {
		lines,
		start,
		endOfCompleteLines: start + lineStart,
		endOfFile: size,
	};
}

/** Reads the folder's files once; returns how many calls were kept. */
function readCaptureFiles(
	records: Records,
	given: CaptureIntakeOptions,
): number {
	const options = { ...started.get(given.folder), ...given };
	const files = captureFilesIn(options.folder);
	const roots = new Set<string>();
	const ended = new Map<string, RootEnd>();
	let kept = 0;
	for (const name of files) {
		const path = join(options.folder, name);
		const held = records.captured.fileOffset(name);
		// V3-17: asked before the read: a process gone then wrote all it will; one that ends during the read keeps its
		// open calls open until the next tick, which reads the rest, never cutting a call whose done lies past this read
		const pid = pidOfCaptureFile(name);
		const gone =
			Number.isInteger(pid) && (options.isGone ?? pidIsGone)(pid, path);
		// G-2: a file grown by nothing since its last read, its process as it was, reads as it did: left unread (a page's read
		// asks the folder again on every run it reads)
		const size = sizeOf(path);
		const readStamp = `${size}:${held}:${gone}`;
		const readKey = `${records.project.recordsFolder}\n${name}`;
		if (size !== undefined && lastReads.get(readKey) === readStamp) continue;
		let read: ReturnType<typeof newLinesOf>;
		try {
			read = newLinesOf(path, held);
		} catch {
			continue;
		}
		// every read starts from the file's settled byte, so a call still open is folded again from its `start`
		const fold = new CaptureCallsFold(Boolean(options.app));
		// read when a call completes: the calls a purge took while this file's process still wrote it (T60)
		let purged: Set<string> | undefined;
		const purgedOfThisFile = () => {
			purged ??= records.captured.purgedOfFile(name);
			return purged;
		};
		const keep = (call: CapturedCallCreation) => {
			purged ??= records.captured.purgedOfFile(name);
			if (purged.has(call.id) || !records.captured.add(call)) return;
			kept++;
			options.app?.kept(call, path);
			options.keptCall?.(call, path);
		};
		// a version server's invocations make no run: replays and its other runs are never kept as runs, but a seeded run
		const isVersions = name.startsWith(`${VERSIONS_CAPTURE_FOLDER}/`);
		// T67b, L-1: the roots begun and not yet ended, kept in the records so a later instance's read closes them too
		const open = records.captured.openRootsOfFile(name);
		const openBefore = [...open].join("\n");
		const closings: RootClosing[] = [];
		const keptEntryOf = options.keptEntry;
		const keptEntry =
			keptEntryOf &&
			((line: InvokeLine, seeded?: SeededRoot) =>
				keptEntryOf(line, path, seeded));
		for (const line of read.lines) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(line.text);
			} catch {
				continue;
			}
			if (parsed) noteRootEnd(parsed, ended, open);
			const type = (parsed as { type?: unknown } | null)?.type;
			if (type === "root_ended" && !isVersions)
				closings.push(closingOf(parsed as RootEndedLine));
			// a purged store's lines a running process's file still holds (T95, as T60's calls)
			const entry = (parsed as { entry?: unknown } | null)?.entry;
			if (
				typeof entry === "string" &&
				STORE_LINE_TYPES.has(type as string) &&
				purgedOfThisFile().has(purgedEntryMark(entry))
			)
				continue;
			const replay = (parsed as { replay?: unknown }).replay;
			if (
				isVersions &&
				type === "invoke" &&
				typeof replay === "string" &&
				replay.startsWith(SEEDED_RUN_PREFIX)
			) {
				keepSeededRun(records, parsed as InvokeLine, keptEntry);
				continue;
			}
			// T134: a version server's runs keep their own values; an app's go to its checkout's run
			if (type === "invoke_output") {
				if (!isVersions) options.keptOutput?.(parsed as InvokeOutputLine, path);
				continue;
			}
			if (type === "step") {
				if (!isVersions) options.keptStep?.(parsed as StepLine, path);
				continue;
			}
			const root = keepStoreLine(
				records,
				parsed as { type?: unknown },
				isVersions ? undefined : keptEntry,
			);
			if (root !== false) {
				if (root) roots.add(root);
				continue;
			}
			const complete = fold.take(parsed, line.at);
			if (complete) keep(complete);
		}
		if (gone) {
			const at = (options.clock ?? (() => new Date()))().toISOString();
			for (const root of open) {
				ended.set(root, "stopped");
				if (!isVersions) closings.push({ root, at, processEnded: true });
			}
			open.clear();
		}
		if ([...open].join("\n") !== openBefore)
			records.captured.setOpenRootsOfFile(name, open);
		if (closings.length) options.rootsClosed?.(closings, path);
		for (const incomplete of fold.endedCalls(gone)) keep(incomplete);
		const settled = fold.settledBefore(read.endOfCompleteLines);
		if (settled !== held) records.captured.setFileOffset(name, settled);
		lastReads.set(readKey, `${read.endOfFile}:${settled}:${gone}`);
		if (lastReads.size > LAST_READS_MOST)
			lastReads.delete(lastReads.keys().next().value as string);
	}
	options.touchedRoots?.(roots, ended);
	return kept;
}

/** Retention at the instance's start (capture-hook#D14, D34d): the calls and the files wholly older than the folder's days
 * are deleted, never a file whose lines are not all in the records: an app may have run while no bench did. */
function applyRetention(
	records: Records,
	options: CaptureIntakeOptions,
): number {
	const days = retentionDaysOf(options.folder);
	const cutoff = new Date(
		(options.clock ?? (() => new Date()))().getTime() - days * 86_400_000,
	);
	const files = removeCaptureFiles(
		options.folder,
		{
			kind: "written-before",
			epochMs: cutoff.getTime(),
			isRead: (name) =>
				lastReads
					.get(`${records.project.recordsFolder}\n${name}`)
					?.startsWith(
						`${sizeOf(join(options.folder, name))}:${records.captured.fileOffset(name)}:`,
					) === true,
		},
		options.isGone ?? pidIsGone,
	);
	for (const name of files.removed) records.captured.forgetFile(name);
	// T95: the store of the roots older than the days with no run in their tree, as the calls attached to none
	purgeStoreOf(
		records,
		{ startedBefore: cutoff.toISOString() },
		options.isGone ?? pidIsGone,
	);
	return records.captured.removeStartedBefore(cutoff.toISOString());
}

/** Reads the capture folder now, then applies the retention, then reads it every second until stopped. */
function startCaptureIntake(records: Records, options: CaptureIntakeOptions) {
	// the folder is made by what first writes into it: the hook, or its settings
	started.set(options.folder, options);
	// T151: the calls an intake before V3-17 cut, their done in the kept file, completed once before the first read
	completeCutCalls(records, {
		folder: options.folder,
		isGone: options.isGone ?? pidIsGone,
		app: Boolean(options.app),
		completed: (call, file) => {
			options.app?.kept(call, file);
			options.keptCall?.(call, file);
		},
	});
	const tick = () => {
		try {
			options.beforeRead?.();
			// G-2: a tick's rows written as one transaction, never one commit (and one disk sync) per line
			records.transaction(() => readCaptureFiles(records, options));
		} catch {
			// a file the hook is writing, read half: the next tick reads it whole
		}
	};
	tick();
	applyRetention(records, options);
	const timer = setInterval(tick, CAPTURE_INTAKE_EVERY_MS);
	return { stop: () => clearInterval(timer), tick };
}

/** What the hooks of every checkout wrote since the last tick, taken in now: a command that reads a run just ended sees its last call. */
const takeIn = (records: Records) =>
	records.transaction(() =>
		readCaptureFiles(records, { folder: records.project.captureFolder }),
	);

export const CaptureIntake = {
	start: startCaptureIntake,
	/** One read of the project's folder: before a purge, so nothing just written comes back, and after a replay. */
	readProject: (records: Records, clock?: () => Date) => {
		const folder = records.project.captureFolder;
		// an app's calls make its runs, which only its own intake does: left for it, their place in the file kept
		const isApp = records.graphs.list().some(({ url }) => url === APP_RUNS_URL);
		if (isApp && !started.has(folder)) return;
		records.transaction(() =>
			readCaptureFiles(records, { folder, ...(clock ? { clock } : {}) }),
		);
	},
	/** One read, for the verbs that must see what the hook just wrote. */
	readNow: (records: Records, options: CaptureIntakeOptions) =>
		records.transaction(() => readCaptureFiles(records, options)),
	takeIn,
	applyRetention,
	seededEntriesIn,
};
