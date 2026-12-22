// Where an experiment's cases come from, `cases: { from: … }` (store-capture §3a, CLI decision 9): the address grammar,
// one form or a list of them. A graph's pool (`intake`), a recording (`recording:3`), a thread (`thread:<id>`,
// `intake/thread:<id>`), a run (`intake/r4`).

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

export const sourceText = (source: CaseSource): string =>
	source.kind === "graph"
		? source.graph
		: source.kind === "recording"
			? `recording:${source.n}`
			: source.kind === "thread"
				? `thread:${source.id}`
				: `${source.graph}/${source.run}`;
