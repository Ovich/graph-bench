// The capture hook's raw files (`<pid>.jsonl`, request and response bodies as base64): removed by retention and by
// `gbench purge`, so what the bench says it deleted is gone from the disk too (capture-hook#D14, D34d). A file a
// running process still writes is left, and named.
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { Records } from "../records";

/** Where each version server's hook writes, inside the project's capture folder (store-capture §5). */
export const VERSIONS_CAPTURE_FOLDER = "versions";

/**
 * A capture folder's files, by their path inside it with `/`: its own `<pid>.jsonl`, and each version server's under
 * `versions/<version>/` (store-capture §5).
 */
export function captureFilesIn(folder: string): string[] {
	const jsonl = (inside: string) => {
		try {
			return readdirSync(join(folder, inside))
				.filter((name) => name.endsWith(".jsonl"))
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

/** The names the app's hooks invoked that no served graph has, each with when it was seen; version servers' aside. */
function unservedGraphsIn(folder: string): { graph: string; at: number }[] {
	return captureFilesIn(folder)
		.filter((name) => !name.startsWith(`${VERSIONS_CAPTURE_FOLDER}/`))
		.flatMap((name) => {
			try {
				return [
					...readFileSync(join(folder, name), "utf8").matchAll(UNSERVED_LINE),
				].map(([text]) => {
					const { graph, t } = JSON.parse(text);
					return { graph: String(graph), at: Number(t) };
				});
			} catch {
				// a file gone meanwhile, or a last line cut short
				return [];
			}
		});
}

/**
 * `a run of graph "LangGraph" (not in langgraph.json): name it, …` (store-capture §15): each name a recorded run or the
 * app's hook gave that no served graph has; a hook's line only while no case was kept after it, so naming the graph ends it.
 */
export function unnamedGraphLines(
	records: Records,
	served: readonly string[],
	graph = served.length === 1 ? served[0] : "<its id>",
): string[] {
	if (!served.length) return [];
	const lastKept = Math.max(
		0,
		...served.flatMap((each) =>
			records.poolOf(each).map((entry) => Date.parse(entry.startedAt)),
		),
	);
	return [
		...new Set([
			...records.runs.graphsRecorded(),
			...unservedGraphsIn(records.project.captureFolder)
				.filter(({ at }) => at > lastKept)
				.map((each) => each.graph),
		]),
	]
		.filter((each) => !served.includes(each))
		.map(
			(each) =>
				`a run of graph "${each}" (not in langgraph.json): name it, compile({ name: "${graph}" })`,
		);
}

/** The pid a capture file is named for. */
export const pidOfCaptureFile = (path: string): number =>
	Number.parseInt(basename(path), 10);

/** The process a capture file is named for is no longer running. */
export function pidIsGone(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return false;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ESRCH";
	}
}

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

/** Whether every call a file holds belongs to the graph; false when it holds none. */
function holdsOnlyCallsOf(
	path: string,
	graph: { assistantIds: string[]; runIds: string[] },
): { holdsCalls: boolean; onlyGraph: boolean } {
	let holdsCalls = false;
	let onlyGraph = true;
	for (const line of readFileSync(path, "utf8").split("\n")) {
		if (!line.includes('"type":"start"')) continue;
		try {
			const start = JSON.parse(line) as {
				assistant_id?: string;
				run_id?: string;
			};
			holdsCalls = true;
			const ours =
				(start.assistant_id !== undefined &&
					graph.assistantIds.includes(start.assistant_id)) ||
				(start.run_id !== undefined && graph.runIds.includes(start.run_id));
			if (!ours) onlyGraph = false;
		} catch {
			// a line cut short by a process that died: it carries no call of any graph
		}
	}
	return { holdsCalls, onlyGraph };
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
			if (!held.holdsCalls) return "skip";
			return held.onlyGraph
				? "remove"
				: { keep: "it also holds calls of other graphs" };
		}
	}
}

/** Removes the folder's capture files the scope takes, those whose process is gone; the rest are named when a purge asked. */
export function removeCaptureFiles(
	folder: string,
	scope: CaptureFilesScope,
	isGone: (pid: number) => boolean,
): CaptureFilesRemoval {
	const result: CaptureFilesRemoval = { removed: [], kept: [] };
	for (const name of captureFilesIn(folder)) {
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
		if (!Number.isInteger(pid) || !isGone(pid)) {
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
