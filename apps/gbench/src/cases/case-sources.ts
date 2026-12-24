// Where an experiment's cases come from, `cases: { from: … }` (store-capture §3a, CLI decision 9): the address grammar,
// one form or a list of them. A graph's pool (`intake`), a recording (`recording:3`), a thread (`thread:<id>`,
// `intake/thread:<id>`), a run (`intake/r4`).
import type { ExperimentCases } from "@graph-bench/contracts";
import { idsApart } from "../lib/ids-apart";
import type { PoolRun, Records } from "../records";

export type CaseSource =
	| { kind: "graph"; graph: string }
	| { kind: "recording"; n: number }
	| { kind: "thread"; id: string }
	| { kind: "run"; graph: string; run: string };

/** What `from` takes, said when it is something else. */
export const FROM_FORM =
	"from: <graph>, recording:<n>, thread:<id>, <graph>/<run>, or a list of them";

const RECORDING = /^recording:(\d+)$/;
const THREAD = /^(?:([^/\s]+)\/)?thread:(\S+)$/;
const RUN = /^([^/\s:]+)\/([^/\s:]+)$/;
const GRAPH = /^[^/\s:]+$/;

function sourceOf(typed: string): CaseSource | undefined {
	const recording = RECORDING.exec(typed);
	if (recording) return { kind: "recording", n: Number(recording[1]) };
	const thread = THREAD.exec(typed);
	if (thread) return { kind: "thread", id: thread[2] as string };
	const run = RUN.exec(typed);
	if (run)
		return { kind: "run", graph: run[1] as string, run: run[2] as string };
	return GRAPH.test(typed) ? { kind: "graph", graph: typed } : undefined;
}

/** Each address of `from`, or none when one of them is not an address. */
export function caseSourcesOf(
	from: string | readonly string[],
): CaseSource[] | undefined {
	const typed = [from].flat().map((each) => String(each).trim());
	const sources = typed.map(sourceOf);
	return typed.length && sources.every(Boolean)
		? (sources as CaseSource[])
		: undefined;
}

/** While an experiment runs: what its graph plays then is its cases (runs-cases-waves#D1). */
export interface WhileOpen {
	openedAt: string;
	endedAt?: string;
}

/**
 * Whether a run is one an address of `from` names. A graph's are those started since the experiment opened: an earlier one
 * is taken only by the recording, the thread or the run that is named (runs-cases-waves#D1). Once it ended, none played
 * since is taken by any address: its count is the one it ended with.
 */
export function isRunOf(
	source: CaseSource,
	run: PoolRun,
	{ openedAt, endedAt }: WhileOpen,
): boolean {
	if (endedAt && Date.parse(run.startedAt) > Date.parse(endedAt)) return false;
	switch (source.kind) {
		case "graph":
			return (
				source.graph === run.graphId &&
				Date.parse(run.startedAt) >= Date.parse(openedAt)
			);
		case "recording":
			return run.recording === source.n;
		case "thread":
			return run.threadId.startsWith(source.id);
		case "run":
			return source.graph === run.graphId && source.run === run.name;
	}
}

export const sourceText = (source: CaseSource): string =>
	source.kind === "graph"
		? source.graph
		: source.kind === "recording"
			? `recording:${source.n}`
			: source.kind === "thread"
				? `thread:${source.id}`
				: `${source.graph}/${source.run}`;

/** The newest runs of a graph its recordings and threads are named from. */
const RUNS_READ = 5_000;
/** The fewest characters a thread may be named by: as many as a recording's list prints. */
const THREAD_LEAST = 8;
const ADDRESSES_SHOWN = 10;

/** The addresses of a file's `from` that name nothing recorded of its graph, each with what there is to name instead. */
export function addressesWithNoRun(
	records: Records,
	graph: string,
	{ from }: ExperimentCases,
): string[] {
	const sources = (caseSourcesOf(from) ?? []).filter(
		(source) => !(source.kind === "graph" && source.graph === graph),
	);
	if (!sources.length) return [];
	const runs = records.runs.heads({ graphId: graph, limit: RUNS_READ });
	const threads = [...new Set(runs.map((run) => run.threadId))].filter(Boolean);
	const lackOf = (source: CaseSource): string | undefined => {
		if (source.kind === "graph")
			return `${source.graph} is another graph than work_on ${graph}`;
		if (source.kind === "thread") {
			const its = threads.includes(source.id)
				? 1
				: source.id.length < THREAD_LEAST
					? 0
					: threads.filter((each) => each.startsWith(source.id)).length;
			if (its === 1) return undefined;
			return its
				? `thread ${source.id}: ${its} threads begin so`
				: `no thread ${source.id}`;
		}
		return runs.some((run) => isRunOf(source, run, { openedAt: "" }))
			? undefined
			: `${sourceText(source)} holds no run of ${graph}`;
	};
	const lacking = sources.flatMap((source) => {
		const lack = lackOf(source);
		return lack ? [{ source, lack }] : [];
	});
	if (!lacking.length) return [];
	const isOfThread = lacking.every(({ source }) => source.kind === "thread");
	const there = isOfThread
		? idsApart(threads).map((id) => `thread:${id}`)
		: [...new Set(runs.flatMap((run) => run.recording ?? []))]
				.sort((one, other) => one - other)
				.map((n) => `recording:${n}`);
	const more = there.length - ADDRESSES_SHOWN;
	return [
		...lacking.map(({ lack }) => lack),
		`its ${isOfThread ? "threads" : "recordings"}: ${there.slice(0, ADDRESSES_SHOWN).join(", ") || "none"}${more > 0 ? ` and ${more} more` : ""}`,
	];
}
