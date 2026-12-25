// The Graph view over the range: its graphs in a line, one of them drawn with what its runs come to, those runs listed
// beside it, and one of them picked drawn alone. The one view that goes from graph to graph.
import {
	type ActivityMark,
	type GraphServingState,
	type GraphState,
	type InstanceState,
	isAppServer,
	type RangeGraphSum,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import {
	GraphLine,
	GraphRuns,
	GraphTool,
	type RunOfGraph,
	runsOfGraph,
	type StepView,
	usePickedRun,
	useStructure,
} from "../graph";
import { Loading } from "../lib/loading";
import type { RangeReading, RunsPlace } from "../runs";
import { graphMarkOf, graphMarkWordsOf } from "./graph-mark-words";
import { serverOf } from "./graphs-once";
import { graphBannerOf } from "./serving-state-words";

/** A run of a graph; with a call, the one opened. */
interface PickedRun {
	graphId: string;
	run: string;
	call?: string;
}

const NO_RUN: RunOfGraph[] = [];

/**
 * The graph drawn when the address names none: of those kept by the filter, the most used, chosen once, for another that
 * runs more since is not to take its place.
 */
function useGraphDrawn(
	named: string | undefined,
	sums: RangeGraphSum[] | undefined,
	kept: string[],
): string | undefined {
	const first = (
		sums?.find(({ graphId }) => kept.includes(graphId)) ?? sums?.[0]
	)?.graphId;
	const [held, setHeld] = useState<{ kept: string; graphId: string }>();
	const asked = kept.join();
	const isHeld =
		held?.kept === asked &&
		(!sums || sums.some(({ graphId }) => graphId === held.graphId));
	if (!isHeld && first) setHeld({ kept: asked, graphId: first });
	return named ?? (isHeld ? held.graphId : first);
}

export function GraphScreen(props: {
	place: RunsPlace;
	range: RangeReading<"graph">;
	/** The graph the address names, with a run of it or none. */
	named?: string;
	/** The graphs the filter keeps; none, every one. */
	kept: string[];
	graphs: GraphState[];
	state: InstanceState | null;
	marks: Record<string, ActivityMark>;
	notServed: Set<string>;
	liveSeq: number;
	onGraph: (graphId: string) => void;
	onPick: (run: PickedRun) => void;
	onOpenCall: (call: Required<PickedRun>) => void;
	onOpenStep: (run: PickedRun, step: number, channel?: string) => void;
	onOpenIn: (view: StepView, filter: string) => void;
}) {
	const { place, graphs, state, liveSeq } = props;
	const { answer, problem } = props.range;
	const sums = answer?.totals.sums;
	const graphId = useGraphDrawn(props.named, sums, props.kept);
	const sum = sums?.find((each) => each.graphId === graphId);
	const at = place.at?.graphId === graphId ? place.at : undefined;
	const runs = useMemo(
		() => (answer && graphId ? runsOfGraph(answer, graphId) : NO_RUN),
		[answer, graphId],
	);
	const picked = usePickedRun(at, liveSeq);
	const shownGraph = graphs.find((graph) => graph.graph_id === graphId);
	const server = graphId ? serverOf(state, graphId) : undefined;
	const structure = useStructure({
		graphId,
		at:
			at && (runs.find(({ name }) => name === at.run) ?? picked.run)?.startedAt,
		// read again when the graph's server comes back, moves or changes state (v2-F6), and when a run had another
		readKey: [
			shownGraph?.state,
			shownGraph?.since,
			server?.url,
			sum?.definitionChanged.at(-1),
			sum === undefined,
		].join("|"),
	});
	if (!answer || !graphId)
		return problem ? (
			<div className="empty" data-testid="range-read-failed">
				The runs could not be read: {problem.split("\n")[0]}. Trying again.
			</div>
		) : (
			<Loading testId="range-reading" what="reading the runs…" />
		);
	const line = [
		...answer.totals.sums,
		...(sum ? [] : [{ graphId, runs: 0, calledOnly: false }]),
	].map((each) => {
		const graph = graphs.find(({ graph_id }) => graph_id === each.graphId);
		const kind = graph && graphMarkOf(graph, props.marks);
		return {
			graphId: each.graphId,
			runs: each.runs,
			calledOnly: each.calledOnly,
			...(kind && {
				mark: { kind, words: graphMarkWordsOf(kind, graph, props.notServed) },
			}),
		};
	});
	const isApp = !server || isAppServer(server);
	const pick = (name: string | undefined) =>
		name ? props.onPick({ graphId, run: name }) : props.onGraph(graphId);
	return (
		<>
			{shownGraph?.state !== undefined &&
				isServerBannered(shownGraph.state, isApp) && (
					<ServerBanner
						graphId={graphId}
						state={shownGraph.state}
						url={server?.url ?? ""}
						since={shownGraph.since}
					/>
				)}
			<GraphLine graphs={line} shown={graphId} onGraph={props.onGraph} />
			<div className="graph-range">
				<GraphRuns
					key={graphId}
					runs={runs}
					picked={at?.run}
					place={place}
					onPick={pick}
				/>
				<div className="graph-drawn">
					{at && picked.problem && !picked.run ? (
						<div className="empty" data-testid="run-read-failed">
							{graphId}/{at.run} could not be read:{" "}
							{picked.problem.split("\n")[0]}. Trying again.
						</div>
					) : (
						<GraphTool
							key={graphId}
							graphId={graphId}
							served={structure.served}
							{...(structure.problem && {
								notDrawn: notDrawnWordsOf(
									structure.problem,
									isApp,
									shownGraph?.state,
								),
							})}
							run={at && picked.run}
							picked={at?.run}
							sum={sum}
							place={place}
							unseen={runs.filter(({ nothing }) => nothing).length}
							storeStarts={picked.storeStarts}
							onOpenIn={(view, node) =>
								props.onOpenIn(view, `${graphId} › ${stepWordsIn(view, node)}`)
							}
							resumedFrom={picked.resumedFrom}
							xray={structure.xray}
							onXray={structure.setXray}
							calls={picked.calls}
							openedCall={at?.call}
							to={{
								onOpenCall: (call) =>
									at && props.onOpenCall({ graphId, run: at.run, call }),
								onOpenStep: (step, channel) =>
									at &&
									props.onOpenStep({ graphId, run: at.run }, step, channel),
							}}
							liveSeq={liveSeq}
						/>
					)}
				</div>
			</div>
		</>
	);
}

/** A step as each view's rows name it: its path in Calls and Cost, its own name where a write or a store operation says no more. */
const stepWordsIn = (view: StepView, node: string): string =>
	view === "calls" || view === "cost"
		? node.split(":").join(" › ")
		: (node.split(":").at(-1) ?? node);

/** Why there is no drawing; the runs stay readable beside it. */
function notDrawnWordsOf(
	problem: string,
	isApp: boolean,
	state: GraphServingState | undefined,
): string {
	if (state === "not-attached")
		return "The graph is drawn once its server is attached.";
	if (isApp)
		return "No definition of this graph was kept yet: the next run of it by your app keeps it, and it is drawn here.";
	return `The graph's definition can't be read now: ${problem.trim().replace(/\.$/, "")}.`;
}

function ServerBanner(props: Parameters<typeof graphBannerOf>[0]) {
	const banner = graphBannerOf(props);
	return (
		<div
			className={banner.isError ? "banner err" : "banner"}
			data-testid="graph-state-banner"
			data-component={bannerNameOf(props.state)}
		>
			{banner.words}
		</div>
	);
}

/**
 * A server restarting on its own URL is said in the menu's server row alone (T50): no banner over the screen; nor over
 * an app-captured graph, whose runs come from the hook, not from a server.
 */
export const isServerBannered = (
	state: GraphServingState,
	isAppCaptured: boolean,
): boolean =>
	!isAppCaptured &&
	state !== "up" &&
	state !== "reloading" &&
	state !== "cant-reach";

/** A graph state's banner by its prototype name: the server the graph is on is down, or the server no longer serves the graph. */
function bannerNameOf(state: GraphServingState): string | undefined {
	switch (state) {
		case "gone":
			return "not-served-banner";
		case "cant-reach":
		case "unhealthy":
		case "not-agent-server":
		case "needs-credentials":
			return "server-down-banner";
		case "up":
		case "reloading":
		case "not-attached":
			return undefined;
	}
}
