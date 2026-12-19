// The cases an experiment works on: one per recorded input of its step, in one recording or some conversations. A case has
// its run's name, short enough to say (`r4`); a run where the step called no model gives none, as nothing there can improve.
import type { ExperimentFile, StepName } from "@graph-bench/contracts";
import { Calls } from "../calls";
import type { CaseRecord, Records, RunRow } from "../records";
import { Versions } from "../versions";
import {
	type CaseDraft,
	type CaseRefusal,
	casesOfRun,
} from "./case-extraction";

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 500;

export interface RecordedCases {
	cases: CaseRecord[];
	/** The inputs that cannot be replayed, each with why. */
	refused: CaseRefusal[];
	/** The runs where the step called no model. */
	silent: string[];
	/** The runs looked through. */
	runs: RunRow[];
}

export function recordedCases(
	records: Records,
	folder: string,
	{ graph, step }: StepName,
	from: ExperimentFile["cases"],
	/** Kept in the records; else only told. */
	isKept: boolean,
): RecordedCases {
	const runs = records.runs
		.list({
			graphId: graph,
			...("recording" in from ? { recording: from.recording } : {}),
			limit: RUNS_READ,
		})
		.filter(
			(run) => !("threads" in from) || from.threads.includes(run.threadId),
		)
		.reverse();
	const requires = Versions.replayRequires(folder, graph);
	const found: RecordedCases = { cases: [], refused: [], silent: [], runs };
	const named = new Set<string>();
	for (const run of runs) {
		const { cases, refused } = casesOfRun(
			{
				run,
				checkpoints: records.state.checkpointsOf(run),
				tasks: records.state.tasksOf(run),
				calls: Calls.read(records, run).map((each) => each.record),
			},
			{ node: step, requires },
		);
		found.refused.push(...refused);
		const calling = cases.filter((each) => each.calls);
		if (cases.length && !calling.length) found.silent.push(run.name);
		for (const draft of calling) {
			const held = records.cases.ofTask(graph, run.name, draft.taskId);
			const name =
				held?.name ??
				freeNameOf(
					draft,
					calling.length > 1,
					(each) => named.has(each) || records.cases.get(each) !== undefined,
				);
			named.add(name);
			if (!held && isKept) records.cases.add({ ...draft, name });
			found.cases.push(held ?? { ...draft, name, added: "" });
		}
	}
	return found;
}

/** `r4`; `r4-s2` where the step ran twice in the run; with the step's name when another step has it already. */
function freeNameOf(
	{ graph, node, sourceRun, step }: CaseDraft,
	isOneOfSeveral: boolean,
	isTaken: (name: string) => boolean,
): string {
	const base = isOneOfSeveral ? `${sourceRun}-s${step}` : sourceRun;
	const names = [base, `${node}-${base}`, `${graph}-${node}-${base}`];
	for (let k = 1; ; k++) {
		const name = `${names[k - 1] ?? `${names[2]}-${k}`}`.replace(
			/[^\w.-]+/g,
			"-",
		);
		if (!isTaken(name)) return name;
	}
}
