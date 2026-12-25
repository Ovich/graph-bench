// The cases an experiment works on: one per recorded input of its step, in one recording or some conversations. A case has
// its run's name, short enough to say (`r4`); a run where the step called no model gives none, as nothing there can improve,
// nor does one whose calls were not kept, as nobody can tell.
import type { StepName } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { type CaseRecord, isHookRun, Records, type RunHead } from "../records";
import { Versions } from "../versions";
import {
	type CaseDraft,
	type CaseRefusal,
	casesOfRun,
} from "./case-extraction";
import { type CaseSource, isRunOf, type WhileOpen } from "./case-sources";
import type { ListedCase } from "./fair-order";
import { conversationsJoined, inputOf } from "./threads";

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

export interface RecordedCases {
	/** Those looked into, read whole. */
	cases: CaseRecord[];
	/** Every case that can be replayed, the oldest first. */
	listed: ListedCase[];
	/** The inputs that cannot be replayed, each with why. */
	refused: CaseRefusal[];
	/** The runs where the step called no model. */
	silent: string[];
	/** The runs whose model calls were not kept, the step's among them if it made any: capture was off there. */
	callsUnkept: string[];
}

/** What a run holds of the step, but for the inputs themselves. */
interface StepInRun {
	places: (Pick<
		CaseDraft,
		"graph" | "node" | "sourceRun" | "step" | "taskId" | "thread" | "startedAt"
	> & { input: string })[];
	refused: CaseRefusal[];
	lacks?: "silent" | "callsUnkept";
}

export function recordedCases(
	records: Records,
	folder: string,
	{ graph, step }: StepName,
	sources: readonly CaseSource[],
	{ only = [], ...open }: WhileOpen & { only?: readonly string[] },
): RecordedCases {
	const asked = {
		node: step,
		requires: Versions.replayRequires(folder, graph),
	};
	const heads = records.runs
		.heads({ graphId: graph, ranStep: step, limit: RUNS_READ })
		.filter((run) => sources.some((source) => isRunOf(source, run, open)))
		.reverse();
	const looked = new Set(only);
	const found: RecordedCases = {
		cases: [],
		listed: [],
		refused: [],
		silent: [],
		callsUnkept: [],
	};
	const named: { name: string; place: StepInRun["places"][number] }[] = [];
	const namesTaken = new Set<string>();
	for (const head of heads) {
		const { places, refused, lacks } = stepIn(records, head, asked);
		found.refused.push(...refused);
		if (lacks) found[lacks].push(head.name);
		for (const place of places) {
			const held = records.cases.ofTask(graph, head.name, place.taskId);
			const name =
				held?.name ??
				freeNameOf(
					place,
					places.length > 1,
					(each) =>
						namesTaken.has(each) || records.cases.get(each) !== undefined,
				);
			namesTaken.add(name);
			named.push({ name, place });
			if (!looked.has(name)) continue;
			const draft =
				held ??
				draftsIn(records, head, asked).cases.find(
					({ taskId }) => taskId === place.taskId,
				);
			if (draft) found.cases.push({ added: "", ...draft, name });
		}
	}
	const conversations = conversationsJoined(
		named.map(({ name, place: { thread, sourceRun, input } }) => ({
			name,
			conversation: thread || `${graph}/${sourceRun}`,
			input,
		})),
	);
	found.listed = named.map(({ name, place }) => ({
		name,
		run: place.sourceRun,
		conversation: conversations.get(name) ?? name,
		...(place.thread ? { thread: place.thread } : {}),
		startedAt: place.startedAt,
	}));
	return found;
}

type StepAsked = Parameters<typeof casesOfRun>[1];

/** The step's cases in a run read whole: its config is what they are replayed with. */
function draftsIn(records: Records, head: RunHead, asked: StepAsked) {
	const run = records.runs.get(head);
	const calls = run ? Calls.read(records, run).map(({ record }) => record) : [];
	return {
		calls,
		...(run
			? casesOfRun(
					{
						// an app's invoke has its configurable in its entry
						run: isHookRun(run)
							? { ...run, config: records.entries.get(run.runId)?.configurable }
							: run,
						checkpoints: records.state.checkpointsOf(run),
						tasks: records.state.tasksOf(run),
						calls,
					},
					asked,
				)
			: { cases: [], refused: [] }),
	};
}

/**
 * What a run holds of the step. Its state is large, so it is read once, for as long as an open page asks: a run over that
 * has its calls never changes; one without them may get them yet, as a hook's come in after its end.
 */
function stepIn(records: Records, head: RunHead, asked: StepAsked): StepInRun {
	const read = Records.memoryOf(
		records,
		"steps in runs",
		() => new Map<string, StepInRun>(),
	);
	const key = JSON.stringify([head.runId, asked]);
	const before = read.get(key);
	if (before) return before;
	const { calls, cases, refused } = draftsIn(records, head, asked);
	const calling = cases.filter((each) => each.calls);
	const isWatched =
		head.byBench ||
		calls.some(({ source }) => source !== "state") ||
		records.entries.ofRun(head.runId) !== undefined;
	const found: StepInRun = {
		places: calling.map((draft) => {
			const { graph, node, sourceRun, step, taskId, thread, startedAt } = draft;
			return {
				graph,
				node,
				sourceRun,
				step,
				taskId,
				startedAt,
				...(thread ? { thread } : {}),
				input: inputOf({ ...draft, name: "", added: "" }),
			};
		}),
		refused,
		...(cases.length && !calling.length
			? { lacks: isWatched ? ("silent" as const) : ("callsUnkept" as const) }
			: {}),
	};
	const isOver = head.status !== "running" && head.status !== "pending";
	if (isOver && calling.length) read.set(key, found);
	return found;
}

/** `r4`; `r4-s2` where the step ran twice in the run; with the step's name when another step has it already. */
function freeNameOf(
	{
		graph,
		node,
		sourceRun,
		step,
	}: Pick<CaseDraft, "graph" | "node" | "sourceRun" | "step">,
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
