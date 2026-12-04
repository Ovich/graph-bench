// What the Graph tool shows: the graph's structure, live (see-graph#D6), its runs and the picked run, refetched at each live seq.
import type { RunDetail, RunSummary } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import type { ServedGraph } from "./graph-drawing";

/** The graph drawn with each subgraph as one node (0) or with its insides (1), as the server's `xray` (calls#D36). */
export type GraphXray = 0 | 1;

interface GraphView {
	served: ServedGraph | null;
	structureProblem?: string;
	runs: RunSummary[];
	run?: RunDetail;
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

/** `structureKey` changes when the graph's server comes back or the graph is re-pointed, so its structure is read again. */
export function useGraphView(
	graphId: string | undefined,
	runName: string | undefined,
	liveSeq: number,
	structureKey: string,
): GraphView & { xray: GraphXray; setXray: (xray: GraphXray) => void } {
	const [view, setView] = useState<GraphView>({ served: null, runs: [] });
	const [xray, setXray] = useState<GraphXray>(1);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `structureKey` asks for the structure again when the server comes back.
	useEffect(() => {
		if (!graphId) return;
		let current = true;
		setView((held) => (held.served ? { served: null, runs: held.runs } : held));
		readJson<ServedGraph>(
			`/api/graphs/${encodeURIComponent(graphId)}/structure?xray=${xray}`,
		).then((served) => {
			if (!current) return;
			setView((held) =>
				isProblem(served)
					? {
							...held,
							served: held.served,
							structureProblem: held.served ? undefined : served.problem,
						}
					: { ...held, served, structureProblem: undefined },
			);
		});
		return () => {
			current = false;
		};
	}, [graphId, structureKey, xray]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the runs again (see-graph#D25).
	useEffect(() => {
		if (!graphId) return;
		let current = true;
		(async () => {
			const runs = await readJson<RunSummary[]>(
				`/api/runs?graph=${encodeURIComponent(graphId)}`,
			);
			const list = isProblem(runs) ? [] : runs;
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
			if (current)
				setView((held) => ({
					...held,
					runs: list,
					run: shown,
					resumedFrom:
						earlierDetail && !isProblem(earlierDetail)
							? earlierDetail.interrupt
							: undefined,
				}));
		})();
		return () => {
			current = false;
		};
	}, [graphId, runName, liveSeq]);
	return { ...view, xray, setXray };
}
