// What the Graph tool shows: the graph's structure, live (see-graph#D6), its runs and the picked run, refetched at each live seq.
import type { RunDetail, RunSummary } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import type { ServedGraph } from "./graph-drawing";

/** The graph drawn with each subgraph as one node (0) or with its insides (1), as the server's `xray` (calls#D36). */
export type GraphXray = 0 | 1;

interface GraphView {
	served: ServedGraph | null;
	/** The xray the served structure was read at: a structure is drawn only at its own xray (V4-24). */
	servedXray?: GraphXray;
	structureProblem?: string;
	runs: RunSummary[];
	/** The graph whose runs `runs` lists; another graph's list is never handed on (experience-fixes#D13). */
	runsGraphId?: string;
	run?: RunDetail;
	/** The run name the last read asked, answered or not (V2-27): another name asked since is still being read. */
	runReadFor?: string;
	/** Why the last read of this graph's runs failed; gone once one answers (it is read again meanwhile). */
	runsReadFailed?: { graphId: string; problem: string };
	resumedFrom?: RunDetail["interrupt"];
}

async function readJson<T>(path: string): Promise<T | { problem: string }> {
	try {
		const response = await fetch(path);
		if (!response.ok) return { problem: await response.text() };
		return (await response.json()) as T;
	} catch (error) {
		return { problem: String(error) };
	}
}
const isProblem = (value: unknown): value is { problem: string } =>
	typeof value === "object" && value !== null && "problem" in value;

/** The pause before a failed runs read is read again, live seqs or not: never an endless "reading runs…". */
export const RUNS_RETRY_PAUSE_MS = 2_000;

/** The pause before the one quiet retry of a structure its server did not give (D1-6). */
const STRUCTURE_RETRY_PAUSE_MS = 500;

/**
 * A graph's structure; a 502 (its server did not answer the bench this once) is asked again once, quietly, before
 * the page says it can't be read (D1-6: ~5 of 80 loads on a busy instance).
 */
export async function readStructure(
	graphId: string,
	xray: GraphXray,
	pauseMs = STRUCTURE_RETRY_PAUSE_MS,
): Promise<ServedGraph | { problem: string }> {
	const path = `/api/graphs/${encodeURIComponent(graphId)}/structure?xray=${xray}`;
	for (let attempt = 0; ; attempt++) {
		try {
			const response = await fetch(path);
			if (response.ok) return (await response.json()) as ServedGraph;
			if (response.status !== 502 || attempt > 0)
				return { problem: await response.text() };
		} catch (error) {
			return { problem: String(error) };
		}
		await new Promise((resolve) => setTimeout(resolve, pauseMs));
	}
}

/** `structureKey` changes when the graph's server comes back or the graph is re-pointed, so its structure is read again. */
export function useGraphView(
	graphId: string | undefined,
	runName: string | undefined,
	liveSeq: number,
	structureKey: string,
	/** False for an app graph: it has no structure to read. */
	hasStructure = true,
): GraphView & {
	/** The shown graph's runs are read: until then a run of it may still come (experience-fixes#D13). */
	runsRead: boolean;
	/** Why the shown graph's runs could not be read, while they are read again. */
	runsProblem?: string;
	xray: GraphXray;
	setXray: (xray: GraphXray) => void;
} {
	const [view, setView] = useState<GraphView>({ served: null, runs: [] });
	const [xray, setXray] = useState<GraphXray>(1);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `structureKey` asks for the structure again when the server comes back.
	useEffect(() => {
		if (!graphId || !hasStructure) return;
		let current = true;
		// The structure is read again; the run and its runs stay shown meanwhile (V4-24: a cleared run emptied the pane).
		setView((held) => (held.served ? { ...held, served: null } : held));
		readStructure(graphId, xray).then((served) => {
			if (!current) return;
			setView((held) =>
				isProblem(served)
					? {
							...held,
							served: held.served,
							structureProblem: held.served ? undefined : served.problem,
						}
					: { ...held, served, servedXray: xray, structureProblem: undefined },
			);
		});
		return () => {
			current = false;
		};
	}, [graphId, structureKey, xray, hasStructure]);
	// T51: the run asked, read one read at a time; a live seq while one is in flight asks one more after it, never drops
	// it (a read slower than the seqs, as with a server going down, was dropped at each and the run never came)
	const asked = useRef({ graphId, runName });
	asked.current = { graphId, runName };
	const runsRead = useRef({ inFlight: false, isDue: false, isMounted: true });
	// a failed runs read asks again after a pause, as a live seq would
	const [runsRetry, setRunsRetry] = useState(0);
	useEffect(() => {
		runsRead.current.isMounted = true;
		return () => {
			runsRead.current.isMounted = false;
		};
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the runs again (see-graph#D25).
	useEffect(() => {
		if (!graphId) return;
		const reading = runsRead.current;
		reading.isDue = true;
		if (reading.inFlight) return;
		reading.inFlight = true;
		(async () => {
			while (reading.isDue) {
				reading.isDue = false;
				const { graphId: graph, runName: named } = asked.current;
				if (graph) await readRunsOf(graph, named);
			}
			reading.inFlight = false;
		})();
	}, [graphId, runName, liveSeq, runsRetry]);
	async function readRunsOf(graphId: string, runName: string | undefined) {
		const list = await readJson<RunSummary[]>(
			`/api/runs?graph=${encodeURIComponent(graphId)}`,
		);
		// the list could not be read: what is shown stays, the failure said, and it is read again
		if (isProblem(list)) {
			if (!runsRead.current.isMounted || asked.current.graphId !== graphId)
				return;
			setView((held) => ({
				...held,
				runsReadFailed: { graphId, problem: list.problem },
			}));
			setTimeout(() => {
				if (runsRead.current.isMounted) setRunsRetry((at) => at + 1);
			}, RUNS_RETRY_PAUSE_MS);
			return;
		}
		const name = runName ?? list[0]?.name;
		const run = name
			? await readJson<RunDetail>(
					`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(name)}`,
				)
			: undefined;
		const shown = run && !isProblem(run) ? run : undefined;
		// The run before it on the same thread: the interrupt a resume answered (the playback's first position).
		const earlier = shown
			? list
					.slice(list.findIndex((each) => each.name === shown.name) + 1)
					.find((each) => each.threadId === shown.threadId)
			: undefined;
		const earlierDetail = earlier
			? await readJson<RunDetail>(
					`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(earlier.name)}`,
				)
			: undefined;
		const isStillAsked =
			runsRead.current.isMounted &&
			asked.current.graphId === graphId &&
			asked.current.runName === runName;
		if (!isStillAsked) return;
		setView((held) => {
			const listed = {
				...held,
				runsReadFailed: undefined,
				runs: list,
				runsGraphId: graphId,
				runReadFor: runName,
			};
			// the run shown is still listed and its read failed: it stays
			if (
				!shown &&
				held.run?.graphId === graphId &&
				held.run.name === name &&
				list.some((each) => each.name === name)
			)
				return listed;
			return {
				...listed,
				run: shown,
				resumedFrom:
					earlierDetail && !isProblem(earlierDetail)
						? earlierDetail.interrupt
						: undefined,
			};
		});
	}
	// Until the structure at the chosen xray arrives, none is handed on: the graph keeps its last drawing (V4-24).
	const served = view.servedXray === xray ? view.served : null;
	// A run read for another graph or another run name is never handed on, even for one frame (experience-fixes#D13).
	const runIsAsked =
		view.run?.graphId === graphId &&
		(runName === undefined || view.run?.name === runName);
	const runsAreAsked = view.runsGraphId === graphId;
	return {
		...view,
		runs: runsAreAsked ? view.runs : [],
		run: runIsAsked ? view.run : undefined,
		resumedFrom: runIsAsked ? view.resumedFrom : undefined,
		runsRead: runsAreAsked,
		runsProblem:
			view.runsReadFailed?.graphId === graphId
				? view.runsReadFailed?.problem
				: undefined,
		served,
		xray,
		setXray,
	};
}
