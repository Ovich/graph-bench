// The conversations an experiment can take, as somebody reads them: whose each is, its first words, how much of it is
// recorded.

import { type CaseRecord, Records } from "../records";
import type { ListedCase } from "./fair-order";
import { firstWordsOf } from "./first-words";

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

/** The conversations of the cases listed, in the order they came: a conversation is a case (runs-cases-waves#D6). */
export const conversationsPlayed = (
	records: Records,
	graph: string,
	listed: readonly ListedCase[],
): ConversationPlayed[] =>
	[...Map.groupBy(listed, ({ conversation }) => conversation)].map(
		([id, its]) => {
			const [{ run, group } = { run: "" }] = its;
			return {
				id,
				said: firstWordsOfRun(records, graph, run),
				...(group ? { title: group } : {}),
				runs: new Set(its.map((each) => each.run)).size,
			};
		},
	);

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
