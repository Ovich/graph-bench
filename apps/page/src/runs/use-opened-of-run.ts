// What a view has opened of a run: kept by run and named by the address's run, so Back, a link or another view and back
// finds it. The run itself opened closes it.
import type { RangeRun } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { keep, keptAt } from "../lib/kept";
import type { RunsPlace } from "./runs-place";

/** Where what a view opened of a run is kept: a link from another view leaves its thing there. */
export const openedKeyOf = (view: string, graphId: string, run: string) =>
	`${view}:${graphId}/${run}`;

export function useOpenedOfRun<Kept = string>(
	view: string,
	{ at, onRun }: Pick<RunsPlace, "at" | "onRun">,
): [
	Kept | undefined,
	(run: Pick<RangeRun, "graphId" | "name">, opened: Kept | undefined) => void,
] {
	const [, setTold] = useState(0);
	const key = at && openedKeyOf(view, at.graphId, at.run);
	const isRun = at?.pane === "run";
	useEffect(() => {
		if (key && isRun) keep(key, undefined);
	}, [key, isRun]);
	return [
		key && !isRun ? keptAt<Kept>(key) : undefined,
		(run, opened) => {
			keep(openedKeyOf(view, run.graphId, run.name), opened);
			setTold((count) => count + 1);
			onRun(run);
		},
	];
}
