// The runs an address names, for a verb that acts on a run's records (field-017#D10): `<graph_id>/<run>`, `@last` or a
// label as `show` takes them, or `<graph_id>/thread:<id>`, every run of that thread.
import type { VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { RUNS_SCAN_MAX } from "./consts";
import { folderRunsOf } from "./folder-runs";
import { BLANK_THREAD_WHY, isBlankThread, runAddressOf } from "./run-names";
import { runOfAddress } from "./run-verbs";

type InstanceContext = VerbContext<Records>;

interface AddressedRuns {
	/** The address as the answer says it: `<graph_id>/<run>` or `<graph_id>/thread:<id>`. */
	address: string;
	/** LangGraph's id of each run, the key of what the hook captured. */
	runIds: string[];
}

export function addressedRunsOf(
	context: InstanceContext,
	kind: string,
	typed: string,
): AddressedRuns | VerbAnswer {
	const runs = folderRunsOf(context);
	const named = runAddressOf(typed);
	if (named.kind === "thread") {
		// T106b: an empty id would name every run with no thread, all of them purged
		if (isBlankThread(typed))
			return refused(context, kind, BLANK_THREAD_WHY, [
				gbenchLine("show", named.graphId),
			]);
		const address = `${named.graphId}/thread:${named.threadId}`;
		const onThread = runs.records.runs
			.list({ graphId: named.graphId, limit: RUNS_SCAN_MAX })
			.filter((run) => run.threadId === named.threadId);
		if (onThread.length === 0)
			return refused(context, kind, `no thread ${address} here`, [
				gbenchLine("show", named.graphId),
			]);
		return { address, runIds: onThread.map((run) => run.runId) };
	}
	const run = runOfAddress(runs, context, kind, typed);
	if ("exit" in run) return run;
	const held = runs.records.runs.get(run);
	return {
		address: `${run.graphId}/${run.name}`,
		runIds: held ? [held.runId] : [],
	};
}
