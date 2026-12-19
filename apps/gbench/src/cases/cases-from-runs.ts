// `gbench lab --from-runs <graph_id>[/recording:<n>] --node <node> [--call <label>] [--thread <id>,..] --tag <t>` (node-replay
// §3 cases): one case per recorded input of the node in the graph's recorded runs, or one recording's, or some threads'. A re-run keeps the cases it made
// already.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Calls, LABELS_HINT } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { CaseRecord, Records } from "../records";
import { Versions } from "../versions";
import { type CaseRefusal, caseNameOf, casesOfRun } from "./case-extraction";

const RUNS_READ = 500;

export async function casesFromRunsVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const typed = request.flags["from-runs"];
	const node = request.flags.node;
	const tag = request.flags.tag;
	const call = request.flags.call;
	const from = typeof typed === "string" ? runsAskedOf(typed) : undefined;
	if (!from || typeof node !== "string" || typeof tag !== "string")
		return refused(
			context,
			"lab",
			"cases take --from-runs <graph_id>[/recording:<n>] --node <node> --tag <t>",
			["gbench lab --from-runs <graph_id> --node <node> --tag <t>"],
		);
	const { graph, recording } = from;
	const { records } = context;
	const recorded = records.runs.list({
		graphId: graph,
		...(recording === undefined ? {} : { recording }),
		limit: RUNS_READ,
	});
	const threads =
		typeof request.flags.thread === "string"
			? request.flags.thread.split(",").map((each) => each.trim())
			: undefined;
	const strangers = threads?.filter(
		(each) => !recorded.some((run) => run.threadId === each),
	);
	if (recorded.length && strangers?.length)
		return refused(
			context,
			"lab",
			`no recorded run of ${typed} in thread ${strangers.join(", ")}; its threads: ${[...Map.groupBy(recorded, (run) => run.threadId)].map(([id, held]) => `${id} (${plural(held.length, "run")})`).join(", ")}`,
			[gbenchLine("show", graph)],
		);
	// a conversation's turns go together: to the tuning cases or to the test ones
	const runs = recorded.filter(
		(run) => !threads || threads.includes(run.threadId),
	);
	if (!runs.length)
		return refused(
			context,
			"lab",
			`no recorded run of ${typed}: record a batch first (gbench record on, then run the graph)`,
			[gbenchLine("record", "on")],
		);
	const requires = Versions.replayRequires(context.folder, graph);
	const made: string[] = [];
	const refusals: CaseRefusal[] = [];
	const kept: CaseRecord[] = [];
	let unlabelled = 0;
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
		unlabelled += found.unlabelled;
		for (const draft of found.cases) {
			if (run.recording !== undefined) recordings.add(run.recording);
			const already = records.cases.ofTask(graph, run.name, draft.taskId);
			if (already) {
				kept.push(already);
				continue;
			}
			const name = freeNameOf(records, draft);
			records.cases.add({ ...draft, name });
			made.push(name);
		}
	}
	const asked = `${node}${typeof call === "string" ? ` with a call ${call}` : ""} in ${plural(runs.length, "run")} of ${typed}`;
	if (!made.length && !kept.length && !refusals.length)
		return refused(
			context,
			"lab",
			`no recorded input of ${asked}${unlabelled ? ` (${plural(unlabelled, "input")} of ${node} made calls that carry no label, only a node)` : ""}`,
			[...(unlabelled ? [LABELS_HINT] : []), gbenchLine("show", graph)],
		);
	const head = matchedHead({
		asked,
		made: made.length,
		kept,
		refused: refusals.length,
		recordings: recordings.size,
		node,
		tag,
	});
	const firstCase = made[0] ?? kept[0]?.name;
	return answerOf(
		context,
		"lab",
		[
			head,
			...refusals.map((each) => `  refused ${each.source}: ${each.why}`),
		].join("\n"),
		[
			...new Set(refusals.map((each) => each.next)),
			...(firstCase
				? [
						gbenchLine("show", "case", firstCase),
						gbenchLine(
							"replay",
							firstCase,
							"--version",
							Versions.present(records).find((each) => !each.original)?.name ??
								"v2",
							"--dry",
						),
					]
				: []),
		],
		made.length || kept.length ? EXIT.done : EXIT.refused,
		{ tag, made, kept: kept.length, refused: refusals },
	);
}

/** `<graph_id>` or `<graph_id>/recording:<n>` (GUI-20a): the graph, and the one recording its runs come from. */
export function runsAskedOf(
	typed: string,
): { graph: string; recording?: number } | undefined {
	const match = /^([^/*]+?)(?:\/recording:(\d+))?$/.exec(typed);
	if (!match?.[1] || match[1].startsWith("recording:")) return undefined;
	return {
		graph: match[1],
		...(match[2] ? { recording: Number(match[2]) } : {}),
	};
}

/**
 * The answer's first line (NEW-15): the cases made, or plainly that none was, with what was asked (node, call, runs
 * searched, graph) and the inputs that are cases already, by name and tag.
 */
export function matchedHead(found: {
	asked: string;
	made: number;
	kept: CaseRecord[];
	refused: number;
	recordings: number;
	node: string;
	tag: string;
}): string {
	const { asked, made, kept, refused } = found;
	if (made)
		return `${plural(made, "case")}${kept.length ? ` (${kept.length} kept)` : ""} from ${plural(found.recordings, "recording")} · node ${found.node} · tag ${found.tag}`;
	if (kept.length)
		return `no new case: ${kept.length === 1 ? "the one input" : `the ${kept.length} inputs`} of ${asked} ${kept.length === 1 ? "is a case" : "are cases"} already: ${kept.map((each) => `${each.name} (tag ${each.tag})`).join(", ")}`;
	return `nothing matched: no input of ${asked} can be a case, ${plural(refused, "refusal")} below`;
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
