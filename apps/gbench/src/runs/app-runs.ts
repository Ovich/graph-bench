// An app project's runs (app-project#1261 §5): no Agent Server lists them, so each is made from its first captured call
// and ended at its last; created as ended, so the server watch never observes or rejoins one.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_RUNS_URL } from "@graph-bench/contracts";
import { branchOf } from "../lib/repository";
import {
	APP_STARTED_BY,
	type CapturedCallCreation,
	type Records,
} from "../records";
import { RUNS_SCAN_MAX } from "./consts";
import { commitOf } from "./run-labels";
import { nextRunName } from "./run-names";

/** The graph name of a call that names none. */
const APP_GRAPH = "app";
export const GROUPED_BY_PROCESS_LABEL =
	"grouped by process and thread: LangGraph's run marker not found";

/** An app folder's language: a `package.json` is Node, else Python. */
const appLanguageOf = (folder: string): "js" | "python" =>
	existsSync(join(folder, "package.json")) ? "js" : "python";

/** Makes the run of a call kept in an app project, or moves its end. */
export function keepAppRun(
	records: Records,
	folder: string,
	call: CapturedCallCreation,
): void {
	if (!call.runId) return;
	const ended = call.doneAt ?? call.startedAt;
	const known = records.runs.ofRunId(call.runId);
	if (known) {
		if (!known.endedAt || known.endedAt < ended)
			records.runs.update(known, { endedAt: ended });
		return;
	}
	const graphId = call.assistantId ?? APP_GRAPH;
	// an app graph is always "up": a watch before app-project#1261 could have marked it unreachable
	if (records.graphs.get(graphId)?.state !== "up")
		records.graphs.upsert({
			graphId,
			url: APP_RUNS_URL,
			language: appLanguageOf(folder),
			state: "up",
		});
	const names = records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.map((run) => run.name);
	records.runs.create({
		graphId,
		name: nextRunName(names),
		threadId: call.threadId ?? "",
		runId: call.runId,
		startedBy: APP_STARTED_BY,
		byBench: false,
		worktree: folder,
		commit: commitOf(folder),
		branch: branchOf(folder),
		status: "success",
		startedAt: call.startedAt,
		endedAt: ended,
		...(call.groupedByProcess ? { label: GROUPED_BY_PROCESS_LABEL } : {}),
	});
}
