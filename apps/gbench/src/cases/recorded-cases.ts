// The cases an experiment works on: one per recorded input of its step, in one recording or some conversations. A case has
// its run's name, short enough to say (`r4`); a run where the step called no model gives none, as nothing there can improve.
import type { StepName } from "@graph-bench/contracts";
import { Calls } from "../calls";
import type { CaseRecord, Records, RunFacts, RunRow } from "../records";
import { Versions } from "../versions";
import {
	type CaseDraft,
	type CaseRefusal,
	casesOfRun,
} from "./case-extraction";
import { type CaseSource, sourceText } from "./case-sources";

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;
/** The fewest characters a thread may be named by: as many as a recording's list prints. */
const THREAD_LEAST = 8;

export interface RecordedCases {
	cases: CaseRecord[];
	/** The inputs that cannot be replayed, each with why. */
	refused: CaseRefusal[];
	/** The runs where the step called no model. */
	silent: string[];
	/** The runs looked through. */
	runs: RunRow[];
	/** What the file names and gave nothing: a recording or a thread, and why. */
	missing: string[];
}

/** The threads a file's ids name, each by its id or by the start of it that one thread alone has. */
function threadsNamed(
	ids: readonly string[],
	runs: readonly RunFacts[],
): { threads: Set<string>; missing: string[] } {
	const there = [...new Set(runs.map((run) => run.threadId))];
	const missing: string[] = [];
	const threads = new Set(
		ids.flatMap((id) => {
			const named = there.includes(id)
				? [id]
				: id.length < THREAD_LEAST
					? []
					: there.filter((each) => each.startsWith(id));
			if (named.length === 1) return named;
			missing.push(
				named.length
					? `thread ${id}: ${named.length} threads begin so`
					: `no thread ${id}`,
			);
			return [];
		}),
	);
	return { threads, missing };
}

export function recordedCases(
	records: Records,
	folder: string,
	{ graph, step }: StepName,
	sources: readonly CaseSource[],
	/** Whether a case of this name is kept in the records; else only told. */
	isKept: (name: string) => boolean,
): RecordedCases {
	const all = records.runs.heads({
		graphId: graph,
		limit: RUNS_READ,
	});
	const ids = sources.flatMap((each) =>
		each.kind === "thread" ? each.id : [],
	);
	const named = threadsNamed(ids, all);
	const isAsked = (run: RunFacts) =>
		sources.some((source) => isOfSource(source, run, graph, named.threads));
	// each read whole: its config is what it is replayed with
	const runs = all
		.filter(isAsked)
		.reverse()
		.flatMap((head) => records.runs.get(head) ?? []);
	const requires = Versions.replayRequires(folder, graph);
	const found: RecordedCases = {
		cases: [],
		refused: [],
		silent: [],
		runs,
		missing: named.missing,
	};
	const namesTaken = new Set<string>();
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
					(each) =>
						namesTaken.has(each) || records.cases.get(each) !== undefined,
				);
			namesTaken.add(name);
			if (!held && isKept(name)) records.cases.add({ ...draft, name });
			found.cases.push(held ?? { ...draft, name, added: "" });
		}
	}
	const giving = new Set([
		...found.cases.map(({ sourceRun }) => sourceRun),
		...found.refused.map(({ source }) => source),
		...found.silent,
	]);
	const isIdle = (isOf: (run: RunRow) => boolean) =>
		!runs.some((run) => isOf(run) && giving.has(run.name));
	for (const source of sources) {
		if (source.kind === "thread") continue;
		const isOf = (run: RunRow) => isOfSource(source, run, graph, named.threads);
		if (!runs.some(isOf))
			found.missing.push(`${sourceText(source)} holds no run of ${graph}`);
		else if (isIdle(isOf))
			found.missing.push(`${sourceText(source)} holds no input of ${step}`);
	}
	for (const id of named.threads)
		if (isIdle((run) => run.threadId === id))
			found.missing.push(`thread ${id} holds no input of ${step}`);
	return found;
}

/** Whether a run is one an address of `from` names. */
function isOfSource(
	source: CaseSource,
	run: RunFacts,
	graph: string,
	threads: ReadonlySet<string>,
): boolean {
	switch (source.kind) {
		case "graph":
			return source.graph === graph;
		case "recording":
			return run.recording === source.n;
		case "thread":
			return threads.has(run.threadId);
		case "run":
			return source.graph === graph && run.name === source.run;
	}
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
