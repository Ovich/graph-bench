// `gbench lab --from-runs <graph_id> --node <node> [--call <label>] --tag <t>` (node-replay §3 cases): one case per recorded
// input of the node in the graph's recorded runs. A re-run keeps the cases it made already.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";
import { type CaseRefusal, caseNameOf, casesOfRun } from "./case-extraction";

const RUNS_READ = 500;

export async function casesFromRunsVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const graph = request.flags["from-runs"];
	const node = request.flags.node;
	const tag = request.flags.tag;
	const call = request.flags.call;
	if (
		typeof graph !== "string" ||
		typeof node !== "string" ||
		typeof tag !== "string"
	)
		return refused(
			context,
			"lab",
			"cases take --from-runs <graph_id> --node <node> --tag <t>",
			["gbench lab --from-runs <graph_id> --node <node> --tag <t>"],
		);
	const { records } = context;
	const runs = records.runs.list({ graphId: graph, limit: RUNS_READ });
	if (!runs.length)
		return refused(
			context,
			"lab",
			`no recorded run of ${graph}: record a batch first (gbench record on, then run the graph)`,
			[gbenchLine("record", "on")],
		);
	const requires = Versions.replayRequires(context.folder, graph);
	const made: string[] = [];
	const refusals: CaseRefusal[] = [];
	let kept = 0;
	const recordings = new Set<number>();
	for (const run of [...runs].reverse()) {
		const found = casesOfRun(
			{
				run,
				checkpoints: records.state.checkpointsOf(run),
				tasks: records.state.tasksOf(run),
				calls: Calls.read(records, run).map((each) => each.record),
			},
			{
				node,
				tag,
				requires,
				...(typeof call === "string" ? { call } : {}),
			},
		);
		refusals.push(...found.refused);
		for (const draft of found.cases) {
			if (run.recording !== undefined) recordings.add(run.recording);
			if (records.cases.ofTask(graph, run.name, draft.taskId)) {
				kept += 1;
				continue;
			}
			const name = freeNameOf(records, draft);
			records.cases.add({ ...draft, name });
			made.push(name);
		}
	}
	if (!made.length && !kept && !refusals.length)
		return refused(
			context,
			"lab",
			`no recorded input of ${node}${typeof call === "string" ? ` with a call ${call}` : ""} in ${plural(runs.length, "run")} of ${graph}`,
			[gbenchLine("show", graph)],
		);
	const head = `${plural(made.length, "case")}${kept ? ` (${kept} kept)` : ""} from ${plural(recordings.size, "recording")} · node ${node} · tag ${tag}`;
	return answerOf(
		context,
		"lab",
		[
			head,
			...refusals.map((each) => `  refused ${each.source}: ${each.why}`),
		].join("\n"),
		[
			...new Set(refusals.map((each) => each.next)),
			...(made[0]
				? [
						gbenchLine("show", "case", made[0]),
						gbenchLine(
							"replay",
							made[0],
							"--version",
							records.versions.list().find((each) => !each.original)?.name ??
								"v2",
							"--dry",
						),
					]
				: []),
		],
		made.length || kept ? EXIT.done : EXIT.refused,
		{ tag, made, kept, refused: refusals },
	);
}

function freeNameOf(
	records: Records,
	draft: { tag: string; sourceRun: string; step: number },
): string {
	const base = caseNameOf(draft.tag, draft.sourceRun, draft.step);
	let name = base;
	for (let k = 2; records.cases.get(name); k += 1) name = `${base}-k${k}`;
	return name;
}
