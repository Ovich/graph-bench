// The runs no Agent Server lists (app-project#1261 Â§5): an app project's, each made from its first captured call and
// ended at its last; and in any project, each served-graph invocation the hook saw in the app or nested in another
// (store-capture Â§3), a run of its own graph. Created as ended, so the server watch never observes or rejoins one.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_RUNS_URL, type InvokeLine } from "@graph-bench/contracts";
import { branchOf } from "../lib/repository";
import {
	APP_STARTED_BY,
	type CapturedCallCreation,
	entryRunOf,
	type Records,
} from "../records";
import { RUNS_SCAN_MAX, UNJOINED_RUN_WAIT_MS } from "./consts";
import { commitOf } from "./run-labels";
import { nextRunName } from "./run-names";

/** The graph name of a call that names none. */
const APP_GRAPH = "app";
export const GROUPED_BY_PROCESS_LABEL =
	"grouped by process and thread: LangGraph's run marker not found";

/** An app folder's language: a `package.json` is Node, else Python. */
const appLanguageOf = (folder: string): "js" | "python" =>
	existsSync(join(folder, "package.json")) ? "js" : "python";

/** A new run row of an app's graph, under the next name; the graph's row made where none is, a server's kept as it is. */
function createAppRun(
	records: Records,
	folder: string,
	run: {
		graphId: string;
		runId: string;
		threadId?: string;
		startedAt: string;
		endedAt: string;
		label?: string;
	},
): void {
	const held = records.graphs.get(run.graphId);
	// an app graph is always "up": a watch before app-project#1261 could have marked it unreachable; a served graph's row
	// is the server's, its runs from the app beside its own (store-capture Â§3, project mode)
	if (!held || (held.url === APP_RUNS_URL && held.state !== "up"))
		records.graphs.upsert({
			graphId: run.graphId,
			url: APP_RUNS_URL,
			language: appLanguageOf(folder),
			state: "up",
		});
	const names = records.runs
		.list({ graphId: run.graphId, limit: RUNS_SCAN_MAX })
		.map((each) => each.name);
	records.runs.create({
		graphId: run.graphId,
		name: nextRunName(names),
		threadId: run.threadId ?? "",
		runId: run.runId,
		startedBy: APP_STARTED_BY,
		byBench: false,
		worktree: folder,
		commit: commitOf(folder),
		branch: branchOf(folder),
		status: "success",
		startedAt: run.startedAt,
		endedAt: run.endedAt,
		...(run.label ? { label: run.label } : {}),
	});
}

/** Moves the end of the run a captured call is of; in an app project (`create`), makes it when it is the first. */
export function keepAppRun(
	records: Records,
	folder: string,
	call: CapturedCallCreation,
	create = true,
): void {
	if (!call.runId) return;
	const ended = call.doneAt ?? call.startedAt;
	const endMoved = (runId: string) => {
		const known = records.runs.ofRunId(runId);
		if (known && (!known.endedAt || known.endedAt < ended))
			records.runs.update(known, { endedAt: ended });
		return known;
	};
	// a nested entry's run, and each above it up to the server's, lasts as long as its calls (store-capture §5)
	for (
		let entry = call.entry;
		entry && entry !== call.runId;
		entry = records.entries.get(entry)?.parentEntry
	)
		endMoved(entry);
	if (endMoved(call.runId)) return;
	if (create)
		createAppRun(records, folder, {
			graphId: call.assistantId ?? APP_GRAPH,
			runId: call.runId,
			threadId: call.threadId,
			startedAt: call.startedAt,
			endedAt: ended,
			...(call.groupedByProcess ? { label: GROUPED_BY_PROCESS_LABEL } : {}),
		});
}

/**
 * The run an invoke line is of (store-capture Â§3): a root entry of a server run joins that run; any other is a run of its
 * own graph, keyed by its entry, nested in another (its parent's run linked through the entry) or the app's. A replay's
 * is none.
 */
export function keepEntry(
	records: Records,
	folder: string,
	line: InvokeLine,
): void {
	const { runId, joinsServerRun } = entryRunOf(line);
	if (!records.entries.add(line) || joinsServerRun || line.replay) return;
	if (records.runs.ofRunId(runId)) return;
	const startedAt = new Date(line.t).toISOString();
	createAppRun(records, folder, {
		graphId: line.graph,
		runId,
		threadId: line.thread,
		startedAt,
		endedAt: startedAt,
	});
}

/**
 * The runs of root entries that joined a server run no checkout recorded (V1-27: the server attached only from a
 * checkout not recording), once a watch had its time to: each made from the entry, as the app's runs are, its end its
 * last call's, so its case is kept all the same. A watch that sees the run later finds it kept.
 */
export function keepUnjoinedEntries(
	records: Records,
	folder: string,
	now: Date,
): void {
	const before = new Date(now.getTime() - UNJOINED_RUN_WAIT_MS).toISOString();
	for (const entry of records.entries.unjoined(before)) {
		const calls = records.captured.ofRun(entry.runId);
		createAppRun(records, folder, {
			graphId: entry.graph,
			runId: entry.runId,
			threadId: entry.thread,
			startedAt: entry.startedAt,
			endedAt:
				calls
					.map((call) => call.doneAt ?? call.startedAt)
					.sort()
					.at(-1) ?? entry.startedAt,
		});
	}
}
