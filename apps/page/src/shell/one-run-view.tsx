// The views that draw one run of the range, until each draws the whole of it: which run, and its screen.
import { type ComponentProps, useMemo } from "react";
import type { GraphPlace } from "../attention";
import { Loading } from "../lib/loading";
import { holderOf } from "../runs";
import { GraphScreen } from "./graph-screen";
import { isOverRange, type OneRunTool, type PageTool } from "./page-tools";
import type { useRunsPage } from "./use-runs-page";

/** The run the address names, else the one the list was at, else the newest: chosen once, for the next is not to take over until the newest is asked for. */
export function useOneRunPlace(page: {
	graphPlace?: GraphPlace;
	tool: PageTool;
	runs: ReturnType<typeof useRunsPage>;
}): GraphPlace | undefined {
	const { graphPlace, tool, runs } = page;
	const hasRuns = (runs.answer?.runs.length ?? 0) > 0;
	const isOneRun = !isOverRange(tool);
	const asked = JSON.stringify(runs.asked);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time a view of one run comes with none named.
	const chosen = useMemo((): GraphPlace | undefined => {
		const listed = runs.answer?.runs ?? [];
		const seen = runs.seen.current;
		const run =
			(seen &&
				!seen.atEnd &&
				listed.find(({ address }) => address === seen.address)) ||
			listed.at(-1);
		return run && { graphId: run.graphId, run: run.name };
	}, [hasRuns, isOneRun, asked, runs.place.toNewest]);
	if (!isOneRun) return undefined;
	if (graphPlace?.run || (graphPlace && tool === "graph")) return graphPlace;
	return chosen &&
		holderOf(runs.answer?.runs ?? [], chosen.graphId, chosen.run ?? "")
		? chosen
		: undefined;
}

export function OneRunView(
	props: Omit<
		ComponentProps<typeof GraphScreen>,
		"graphId" | "fromClient" | "onBackToClient" | "tool"
	> & {
		place?: GraphPlace;
		/** Why which runs there are could not be read. */
		problem?: string;
		tool: OneRunTool;
		onOpenClient: () => void;
	},
) {
	const { place, problem, onOpenClient, ...rest } = props;
	if (!place)
		return problem ? (
			<div className="empty" data-testid="range-read-failed">
				The runs could not be read: {problem.split("\n")[0]}. Trying again.
			</div>
		) : (
			<Loading testId="range-reading" what="reading the runs…" />
		);
	return (
		<GraphScreen
			{...rest}
			graphId={place.graphId}
			fromClient={place.fromClient}
			onBackToClient={onOpenClient}
		/>
	);
}
