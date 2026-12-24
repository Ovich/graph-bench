// The conversations an experiment can take, as somebody reads them: whose each is, its first words, how much of it is
// recorded. Read for a page that is open, so no run's state is.

import type { ExperimentCases, WorkOn } from "@graph-bench/contracts";
import { type CaseRecord, Records } from "../records";
import { caseSourcesOf, isRunOf, type WhileOpen } from "./case-sources";
import type { ListedCase } from "./fair-order";
import { firstWordsOf } from "./first-words";
import { pooledCases } from "./pool-cases";

export interface ConversationPlayed {
	/** What a verdict counts its cases as. */
	id: string;
	/** Its first words. */
	said: string;
	/** Its group, where the project's case tags name one (T14). */
	title?: string;
	/** Its runs an experiment can take a case of. */
	runs: number;
}

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

/** The conversations there are since the experiment opened, or where its file says, in the order they came. */
export function conversationsPlayed(
	records: Records,
	{ graph, step }: WorkOn,
	cases: ExperimentCases,
	open: WhileOpen,
): ConversationPlayed[] {
	const places = step
		? placesOfStep(records, graph, step, cases, open)
		: pooledCases(records, graph, cases, open).listed;
	return [...Map.groupBy(places, ({ conversation }) => conversation)].map(
		([id, its]) => {
			const [{ run, group } = { run: "" }] = its;
			return {
				id,
				said: firstWordsOfRun(records, graph, run),
				...(group ? { title: group } : {}),
				runs: its.length,
			};
		},
	);
}

/** Where a step ran, the oldest first: its state is read only once a line takes a case of it. */
function placesOfStep(
	records: Records,
	graph: string,
	step: string,
	{ from }: ExperimentCases,
	open: WhileOpen,
): Pick<ListedCase, "conversation" | "run" | "group">[] {
	const sources = caseSourcesOf(from) ?? [];
	return records.runs
		.heads({ graphId: graph, ranStep: step, limit: RUNS_READ })
		.filter((run) => sources.some((source) => isRunOf(source, run, open)))
		.reverse()
		.map(({ name, threadId }) => ({
			conversation: threadId || `${graph}/${name}`,
			run: name,
		}));
}

/** The first words of the conversation a case was recorded in. */
export function saidIn(records: Records, found: CaseRecord): string {
	const { graph, sourceRun, thread } = found;
	const first = records.runs
		.heads({ graphId: graph, limit: RUNS_READ })
		.findLast(({ threadId }) => threadId === thread);
	return firstWordsOfRun(records, graph, first?.name ?? sourceRun);
}

/** What a run was given never changes: its words are read once. */
function firstWordsOfRun(
	records: Records,
	graphId: string,
	name: string,
): string {
	const all = Records.memoryOf(
		records,
		"conversations' first words",
		() => new Map<string, string>(),
	);
	const key = `${graphId}/${name}`;
	const held = all.get(key);
	if (held !== undefined) return held;
	const run = records.runs.get({ graphId, name });
	const words = run
		? firstWordsOf(records.entries.ofRun(run.runId)?.input ?? run.input)
		: "";
	all.set(key, words);
	return words;
}
