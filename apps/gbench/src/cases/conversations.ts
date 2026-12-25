// The conversations an experiment can take, as somebody reads them: whose each is, its first words, how much of it is
// recorded.

import type {
	CaseRecorded,
	ExperimentCases,
	PlayingStretch,
	WorkOn,
} from "@graph-bench/contracts";
import { type CaseRecord, Records, type RunHead } from "../records";
import { caseSourcesOf, isRunOf, type WhileOpen } from "./case-sources";
import type { ListedCase } from "./fair-order";
import { firstMessageOf, lastMessageOf } from "./first-words";

export interface ConversationPlayed {
	/** What a verdict counts its cases as. */
	id: string;
	/** What it opens on: the person's first message. */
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
				said: openingOfRun(records, graph, run),
				...(group ? { title: group } : {}),
				runs: new Set(its.map((each) => each.run)).size,
			};
		},
	);

/** How long after a run its graph is still being played: somebody reads the answer and writes the next message. */
const PLAYED_ON_MS = 60_000;
/** The newest runs a stretch is told from. */
const STRETCH_RUNS_READ = 200;

const isGoing = ({ status }: Pick<RunHead, "status">) =>
	status === "running" || status === "pending";

/** What each of these runs opens with, as the case it becomes will say it: the first run of its thread. */
function openingsOf(
	records: Records,
	runs: readonly RunHead[],
): { opens: string }[] {
	const firstOf = new Map<string | undefined, string>();
	for (const { threadId, name } of records.runs.heads({
		graphId: runs[0]?.graphId ?? "",
		limit: RUNS_READ,
	}))
		firstOf.set(threadId, name);
	return runs.map(({ graphId, threadId, name }) => ({
		opens: openingOfRun(
			records,
			graphId,
			(threadId && firstOf.get(threadId)) || name,
		),
	}));
}

/** The last stretch the graph was played in, while recording is on; one that is over says when it was. `caseRuns`: those a case is
 * there of already. */
export function playingStretch(
	records: Records,
	{ workOn, cases }: { workOn: WorkOn; cases: ExperimentCases },
	open: WhileOpen,
	caseRuns: ReadonlySet<string>,
): PlayingStretch | undefined {
	if (!records.recordings.current()) return undefined;
	const sources = caseSourcesOf(cases.from) ?? [];
	const its = records.runs
		.heads({ graphId: workOn.graph, limit: STRETCH_RUNS_READ })
		.filter((run) => sources.some((source) => isRunOf(source, run, open)))
		.reverse();
	let last: { since: number; until: number } | undefined;
	for (const { startedAt, endedAt, status } of its) {
		const since = Date.parse(startedAt);
		const until = isGoing({ status })
			? Number.POSITIVE_INFINITY
			: Date.parse(endedAt ?? startedAt) + PLAYED_ON_MS;
		last =
			last && since <= last.until
				? { since: last.since, until: Math.max(last.until, until) }
				: { since, until };
	}
	const threadsThere = new Set(
		its.filter(({ name }) => caseRuns.has(name)).map((run) => run.threadId),
	);
	// one more in the thread of a case is that case's
	const now = its.filter(
		(run) => isGoing(run) && !(run.threadId && threadsThere.has(run.threadId)),
	);
	return (
		last && {
			since: new Date(last.since).toISOString(),
			...(Number.isFinite(last.until)
				? { until: new Date(last.until).toISOString() }
				: {}),
			...(now.length ? { now: openingsOf(records, now) } : {}),
		}
	);
}

/** A case by where it was recorded, without the state it is replayed on. */
export interface CasePlace
	extends Pick<
		CaseRecord,
		"name" | "graph" | "group" | "thread" | "sourceRun" | "startedAt"
	> {
	/** What was said where it was taken. */
	said: string;
}

export const casePlaceOf = ({
	name,
	graph,
	group,
	thread,
	sourceRun,
	startedAt,
	input,
}: CaseRecord): CasePlace => ({
	name,
	graph,
	...(group ? { group } : {}),
	...(thread ? { thread } : {}),
	sourceRun,
	startedAt,
	said: lastMessageOf(input),
});

/** Where each of these cases was recorded, as somebody reads it, by its name: whose conversation, which turn of it, what was
 * said there. */
export function casesRecorded(
	records: Records,
	cases: readonly CasePlace[],
): Map<string, CaseRecorded> {
	const turnsOf = new Map(
		[...new Set(cases.map(({ graph }) => graph))].map((graph) => [
			graph,
			Map.groupBy(
				records.runs.heads({ graphId: graph, limit: RUNS_READ }).reverse(),
				({ threadId }) => threadId,
			),
		]),
	);
	return new Map(
		cases.map((found) => {
			const { name, graph, group, said, sourceRun, startedAt } = found;
			const turns =
				(found.thread && turnsOf.get(graph)?.get(found.thread)) || [];
			const turn = turns.findIndex((run) => run.name === sourceRun) + 1;
			return [
				name,
				{
					...(group ? { title: group } : {}),
					opens: openingOfRun(records, graph, turns[0]?.name ?? sourceRun),
					said,
					...(turn ? { turn, turns: turns.length } : {}),
					at: startedAt,
				},
			];
		}),
	);
}

/** What a run was given never changes: its opening is read once. */
function openingOfRun(records: Records, graphId: string, name: string): string {
	const all = Records.memoryOf(
		records,
		"conversations' openings",
		() => new Map<string, string>(),
	);
	const key = `${graphId}/${name}`;
	const held = all.get(key);
	if (held !== undefined) return held;
	const run = records.runs.get({ graphId, name });
	const opening = run
		? firstMessageOf(records.entries.ofRun(run.runId)?.input ?? run.input)
		: "";
	// one still to be written is looked for again
	if (opening) all.set(key, opening);
	return opening;
}
