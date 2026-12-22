// The capture hook's raw files (`<pid>.<UTC day>.jsonl`, one per process and day, T59b; `<pid>.jsonl` from an older
// hook; request and response bodies as base64): removed by retention and by `gbench purge`, so what the bench says it
// deleted is gone from the disk too (capture-hook#D14, D34d). A running process's file of today is left, and named;
// its past days go whole.
import {
	closeSync,
	existsSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	rmSync,
	statSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { processIsAlive } from "../lib/process-alive";
import { sameFolderIn } from "../lib/repository";
import type { RecordingRecord, Records } from "../records";
import { VERSIONS_CAPTURE_FOLDER, Versions } from "../versions";
import { RECORDING_RUNS_MAX } from "./consts";

/**
 * A capture folder's files, by their path inside it with `/`: its own, and each version server's under
 * `versions/<version>/` (store-capture §5); each process's days in order.
 */
export function captureFilesIn(folder: string): string[] {
	const jsonl = (inside: string) => {
		try {
			return readdirSync(join(folder, inside))
				.filter((name) => name.endsWith(".jsonl"))
				.sort()
				.map((name) => (inside ? `${inside}/${name}` : name));
		} catch {
			return [];
		}
	};
	let versions: string[] = [];
	try {
		versions = readdirSync(join(folder, VERSIONS_CAPTURE_FOLDER));
	} catch {
		// no version server captured yet
	}
	return [
		...jsonl(""),
		...versions.flatMap((version) =>
			jsonl(`${VERSIONS_CAPTURE_FOLDER}/${version}`),
		),
	];
}

/** A hook's `unserved_graph` status line (FORMAT.md), whole. */
const UNSERVED_LINE = /^\{.*"phase":"unserved_graph".*$/gm;

/** A hook's file name: its pid, then its UTC day (none from a hook before T59b). */
const CAPTURE_FILE_NAME = /^(\d+)(?:\.\d{4}-\d{2}-\d{2})?\.jsonl$/;

/** The folder's own hook files (the versions' aside) by pid, each pid's paths oldest day first. */
export function captureFilesByPid(folder: string): Map<number, string[]> {
	const byPid = new Map<number, string[]>();
	let names: string[] = [];
	try {
		names = readdirSync(folder).sort();
	} catch {
		// no hook wrote here yet
	}
	for (const name of names) {
		const pid = Number(CAPTURE_FILE_NAME.exec(name)?.[1]);
		if (Number.isInteger(pid))
			byPid.set(pid, [...(byPid.get(pid) ?? []), join(folder, name)]);
	}
	return byPid;
}

/** A name the app's hook invoked that no served graph has, and the app's frame that invoked it, when it said (T102). */
interface UnservedGraph {
	graph: string;
	at?: string;
	/** When the hook said it, epoch ms. */
	t: number;
}

/** The names the app's hooks invoked that no served graph has, written in the window; version servers' aside. */
function unservedGraphsIn(
	folder: string,
	within: (epochMs: number) => boolean,
): UnservedGraph[] {
	return captureFilesIn(folder)
		.filter((name) => !name.startsWith(`${VERSIONS_CAPTURE_FOLDER}/`))
		.flatMap((name) => {
			try {
				return [
					...readFileSync(join(folder, name), "utf8").matchAll(UNSERVED_LINE),
				]
					.map(
						([text]) =>
							JSON.parse(text) as { t: number; graph: unknown; at?: string },
					)
					.filter((line) => within(line.t))
					.map((line) => ({
						graph: String(line.graph),
						...(line.at ? { at: line.at } : {}),
						t: line.t,
					}));
			} catch {
				// a file gone meanwhile, or a last line cut short
				return [];
			}
		});
}

/** The project's open recording, else its last one; none before it ever recorded. */
function recordingOf(records: Records): RecordingRecord | undefined {
	return (
		records.recordings.current() ??
		records.recordings.list().find((each) => !each.before)
	);
}

/**
 * `a run of graph "LangGraph" (not in langgraph.json): name it, …` (store-capture §15): each name run during the
 * project's recording (a recorded run, or the hook in any checkout) that no checkout's langgraph.json serves. Never a
 * served id as the fix: a graph served elsewhere or gone is not said (T39).
 */
export function unnamedGraphLines(records: Records): string[] {
	const recording = recordingOf(records);
	if (!recording) return [];
	const served = new Set(
		records.checkouts
			.seen()
			.filter((folder) => existsSync(folder))
			.flatMap((folder) => Versions.servedGraphIdsOf(folder)),
	);
	const from = Date.parse(recording.startedAt);
	const to = recording.endedAt ? Date.parse(recording.endedAt) : Infinity;
	const within = (epochMs: number) => epochMs >= from && epochMs <= to;
	// each name once, with the app's frame that invoked it when its hook said one, and when it last ran
	const frames = new Map<string, string | undefined>(
		recording.graphs.map((graph) => [graph, undefined]),
	);
	const lastRanMs = new Map<string, number>();
	const ran = (graph: string, epochMs: number) =>
		lastRanMs.set(graph, Math.max(lastRanMs.get(graph) ?? 0, epochMs));
	for (const run of records.runs.list({
		recording: recording.id,
		limit: RECORDING_RUNS_MAX,
	}))
		ran(run.graphId, Date.parse(run.startedAt));
	for (const { graph, at, t } of unservedGraphsIn(
		records.project.captureFolder,
		within,
	)) {
		frames.set(graph, frames.get(graph) ?? at);
		ran(graph, t);
	}
	// T133: a served graph run after a name's last run (the app renamed it since): that name's runs are old ones only
	const lastServedMs = Math.max(
		0,
		...[...lastRanMs].flatMap(([graph, epochMs]) =>
			served.has(graph) ? [epochMs] : [],
		),
	);
	return [...frames]
		.filter(([graph]) => !served.has(graph))
		.map(
			([graph, at]) =>
				`a run of graph "${graph}" (not in langgraph.json${at ? `, invoked at ${at}` : ""}): name it, compile({ name: "<its langgraph.json id>" })${(lastRanMs.get(graph) ?? 0) < lastServedMs ? " (old runs only)" : ""}`,
		);
}

/** Each capture file's checkout, read once: its process never moves. */
const checkoutsOfFiles = new Map<string, string>();

/**
 * The project's folder in the checkout a capture file's process ran in (T15b: every checkout's hook writes in the
 * project's one folder), by its `load` line's `cwd`; `project` itself when it names none, or a version server's.
 */
export function checkoutOfCaptureFile(path: string, project: string): string {
	const known = checkoutsOfFiles.get(path);
	if (known) return known;
	if (basename(dirname(dirname(path))) === VERSIONS_CAPTURE_FOLDER)
		return project;
	let cwd: unknown;
	const head = Buffer.alloc(LOAD_LINE_LIMIT);
	try {
		const file = openSync(path, "r");
		const read = readSync(file, head, 0, LOAD_LINE_LIMIT, 0);
		closeSync(file);
		const text = head.subarray(0, read).toString("utf8");
		cwd = JSON.parse(text.slice(0, text.indexOf("\n"))).cwd;
	} catch {
		return project;
	}
	const checkout =
		typeof cwd === "string" ? sameFolderIn(cwd, project) : project;
	checkoutsOfFiles.set(path, checkout);
	return checkout;
}
/** A `load` line is far shorter: past it, the file says no checkout. */
const LOAD_LINE_LIMIT = 64 * 1024;

/** The pid a capture file is named for. */
export const pidOfCaptureFile = (path: string): number =>
	Number.parseInt(basename(path), 10);

/** The process a capture file is named for is no longer running. */
export const pidIsGone = (pid: number): boolean => !processIsAlive(pid);

export type CaptureFilesScope =
	| { kind: "every-file" }
	/** Files last written before this epoch millisecond: wholly past the retention. */
	| { kind: "written-before"; epochMs: number }
	/** Files whose every call belongs to one graph: its assistants or its runs. */
	| { kind: "graph"; assistantIds: string[]; runIds: string[] };

export interface CaptureFilesRemoval {
	removed: string[];
	/** Files a purge could not take, and why. */
	kept: { name: string; why: string }[];
}

/** Whether a file holds calls of the graph, and whether every call it holds is the graph's. */
function holdsOnlyCallsOf(
	path: string,
	graph: { assistantIds: string[]; runIds: string[] },
): { holdsGraphCalls: boolean; onlyGraph: boolean } {
	let holdsGraphCalls = false;
	let onlyGraph = true;
	for (const line of readFileSync(path, "utf8").split("\n")) {
		if (!line.includes('"type":"start"')) continue;
		try {
			const start = JSON.parse(line) as {
				assistant_id?: string;
				run_id?: string;
				entry?: string;
			};
			// a seeded run's calls name its entry, the run's id here (V1-48)
			const ours =
				(start.assistant_id !== undefined &&
					graph.assistantIds.includes(start.assistant_id)) ||
				(start.run_id !== undefined && graph.runIds.includes(start.run_id)) ||
				(start.entry !== undefined && graph.runIds.includes(start.entry));
			if (ours) holdsGraphCalls = true;
			else onlyGraph = false;
		} catch {
			// a line cut short by a process that died: it carries no call of any graph
		}
	}
	return { holdsGraphCalls, onlyGraph };
}

function removalVerdict(
	path: string,
	scope: CaptureFilesScope,
): "remove" | "skip" | { keep: string } {
	switch (scope.kind) {
		case "every-file":
			return "remove";
		case "written-before":
			return statSync(path).mtimeMs < scope.epochMs ? "remove" : "skip";
		case "graph": {
			const held = holdsOnlyCallsOf(path, scope);
			// V1-56: a file with none of the graph's calls is not the purge's, never said kept
			if (!held.holdsGraphCalls) return "skip";
			return held.onlyGraph
				? "remove"
				: { keep: "it also holds calls of other graphs" };
		}
	}
}

/**
 * Removes the folder's capture files the scope takes, but a running process's last (today's: the one it appends to);
 * the rest are named when a purge asked.
 */
export function removeCaptureFiles(
	folder: string,
	scope: CaptureFilesScope,
	isGone: (pid: number, file: string) => boolean,
): CaptureFilesRemoval {
	const result: CaptureFilesRemoval = { removed: [], kept: [] };
	const names = captureFilesIn(folder);
	// names are sorted, so a process's last day is its last name in its folder
	const isLastOfItsProcess = (name: string, at: number) => {
		const next = names[at + 1];
		return (
			next === undefined ||
			dirname(next) !== dirname(name) ||
			pidOfCaptureFile(next) !== pidOfCaptureFile(name)
		);
	};
	for (const [at, name] of names.entries()) {
		const path = join(folder, name);
		let verdict: ReturnType<typeof removalVerdict>;
		try {
			verdict = removalVerdict(path, scope);
		} catch {
			continue;
		}
		if (verdict === "skip") continue;
		if (verdict !== "remove") {
			result.kept.push({ name, why: verdict.keep });
			continue;
		}
		const pid = pidOfCaptureFile(name);
		if (
			!Number.isInteger(pid) ||
			(!isGone(pid, join(folder, name)) && isLastOfItsProcess(name, at))
		) {
			result.kept.push({
				name,
				why: `process ${pid} still writes it`,
			});
			continue;
		}
		rmSync(path, { force: true });
		result.removed.push(name);
	}
	return result;
}
