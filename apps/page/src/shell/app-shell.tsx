import type { RangeAnswer, ServerCaptureState } from "@graph-bench/contracts";
import {
	type CSSProperties,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	isFeedbackPlace,
	isGraphPlace,
	isLabPlace,
	isOffRuns,
	type LabPlace,
	newestActOf,
	type PageAddress,
	placeOf,
	usePageAttention,
} from "../attention";
import { CacheTool } from "../cache";
import { type CallPlace, CallsTool } from "../calls";
import { ClientTool, type StateWriteLink } from "../client";
import { CostTool, DailyBudget } from "../cost";
import { LABS_ADDRESS } from "../experiment";
import { FeedbackPage } from "../feedback";
import { keyInAddress, useBrowserHistory } from "../lib/browser-history";
import { CellOverflow } from "../lib/cell-overflow";
import {
	type GraphOpened,
	graphKeyOf,
	keep,
	keptAt,
	stateOpenedText,
} from "../lib/kept";
import { localTimeOf } from "../lib/local-time";
import { useBeat } from "../lib/pulse";
import { isAppUp } from "../lib/server-running";
import { TopLineEndGiven } from "../lib/top-line-end";
import {
	lastMinutes,
	openedKeyOf,
	type RangeReading,
	TimeRangeButton,
} from "../runs";
import { StateTool } from "../state";
import { StoreTool } from "../store";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { withAppRunRows } from "./activity-runs";
import { SILENCE_SAID_AFTER_MS } from "./bench-connection";
import { ExperimentsPane, isCallLabsAddress } from "./experiments-pane";
import { GatheredBanner } from "./gathered-banner";
import { notServedGraphsOf } from "./graph-mark-words";
import { GraphScreen } from "./graph-screen";
import { GraphsFilter } from "./graphs-filter";
import { graphsShown, serverOf } from "./graphs-once";
import {
	type HistoryPlace,
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
	isSamePlace,
	type RunsAsked,
} from "./history-place";
import { AddressBar, AddressField, GraphSwitcher } from "./keyboard-places";
import { landingPlaceOf, newestRunOf } from "./landing-place";
import { MenuEdge } from "./menu-edge";
import { useMenuWidth } from "./menu-width";
import { NothingToShow } from "./nothing-to-show";
import { addressFrom, RUNS_ADDRESS } from "./page-address";
import { type PageTool, usePageTool } from "./page-tools";
import { Rail } from "./rail";
import { ReplayPath } from "./replay-path";
import { RestartedBanner } from "./restarted-banner";
import { RunPane } from "./run-pane";
import { RunsHeader } from "./runs-header";
import { useBenchConnection } from "./use-bench-connection";
import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";
import { useRestartSeen } from "./use-restart-seen";
import { useRunsPage } from "./use-runs-page";
import { ViewBoundary } from "./view-boundary";

import "./app-shell.css";
import { Loading } from "../lib/loading";
import { useRailFolded } from "./use-rail-folded";

/** The page's frame: the rail (project, Runs, Experiments), one header line (the time and the graphs shown, the tools, what is shown in figures), the tool, the foot (Activity, the address). */
export function AppShell() {
	const liveSeq = useLiveSeq();
	const { lastState, disconnected, silentMs, answeredAt, pollNow } =
		useBenchConnection(liveSeq);
	const restart = useRestartSeen(
		lastState?.instance.startedAt,
		lastState
			? `${lastState.instance.version} ${lastState.instance.build ?? ""}`
			: undefined,
	);
	const restartedAt = restart.at;
	const content = useRef<HTMLElement>(null);
	const { theme, toggleTheme } = useThemeToggle();
	const graphs = graphsShown(lastState);
	const [placeAtLoad] = useState(() => {
		const key = keyInAddress();
		const place = key === undefined ? undefined : historyPlaceOfKey(key);
		if (place) keepOpened(place);
		return place;
	});
	const { page, rows, show } = usePageAttention(
		liveSeq,
		(read) => landingPlaceOf(lastState, read),
		placeAtLoad?.address,
	);
	const labPlace = labPlaceShown(page.shown);
	const [tool, setTool] = usePageTool(placeAtLoad?.tool);
	const [linkProblem, setLinkProblem] = useState<string>();
	/** What could not be opened, the page going elsewhere for it: the bar's words stay. */
	const keepSaid = useRef(false);
	const runs = useRunsPage({
		shown: page.shown,
		show,
		tool,
		askedAtLoad: placeAtLoad?.asked,
		liveSeq,
		answeredAt,
		onProblem: (words, isLeft) => {
			keepSaid.current = isLeft;
			setLinkProblem(words);
		},
		runPane: (run) => (
			<RunPane
				key={`${run.graphId}/${run.name}`}
				graphId={run.graphId}
				run={run.name}
				liveSeq={liveSeq}
				threadWord={(threadId) => runs.place.threadWord(threadId)}
				onOpen={(graphId, name, call) =>
					call
						? goTo({ graphId, run: name, call })
						: runs.place.onOpenRun({ graphId, name })
				}
			/>
		),
	});
	const { asked, at } = runs;
	/** A graph named with no run: the Graph view's to draw. */
	const graphPlace =
		page.shown && isGraphPlace(page.shown) ? page.shown : undefined;
	const isGraphAlone = graphPlace !== undefined && !graphPlace.run;
	useEffect(() => {
		if (isGraphAlone && tool !== "graph") show({ runs: true });
	});
	const openLab = (lab: string) => show({ lab });
	/** A place named from elsewhere: one with a call opens on Calls, unless a page that lists calls is shown. */
	const goTo = async (place: PageAddress, by?: RunsAsked) => {
		if (isOffRuns(place)) return show(place);
		if (!isGraphPlace(place)) return runs.arrive(place, by ?? asked);
		if (!place.run) {
			show(place);
			return setTool("graph");
		}
		const isFound = await runs.goToRun({ ...place, run: place.run }, by);
		if (isFound && place.call && tool !== "cost" && tool !== "cache")
			setTool("calls");
	};
	/** `n` (L-4, G-6): the newest place, as the page lands: the run started last, or the agent's last act when newer. */
	const goToNewest = (newestLine: PageAddress | undefined) => {
		const newest = landingPlaceOf(lastState, rows) ?? newestLine;
		if (newest && !isOffRuns(newest))
			runs.goToNewest(newestRunOf(lastState?.runs ?? [])?.startedAt);
		else if (newest) show(newest);
	};
	// G-7: the foot says the app's own runs among the acts, newest last, so its line is the turn's newest run
	const footRows = useMemo(
		() => withAppRunRows(rows, lastState?.runs ?? []),
		[rows, lastState?.runs],
	);
	const projectName = lastState?.project.name ?? "";
	const opened = useOpenedPlace();
	// where the agent is, and a ring each time the records change: an act, or a reply come in for a send under way
	const newestAct = newestActOf(rows);
	const rail = useRailFolded();
	const menuWidth = useMenuWidth();
	const agentAt = newestAct && placeOf(newestAct);
	const beat = useBeat(liveSeq);
	// Back and Forward move through the human's moves (D36), the runs asked for among them.
	const restore = (place: HistoryPlace) => {
		const { address, tool: named } = place;
		if (address && isOffRuns(address)) return show(address);
		if (named) setTool(named);
		// a graph with no run, in a view of every graph's runs: that graph's
		if (address && isGraphPlace(address) && !address.run && named !== "graph")
			return runs.arrive(
				{ runs: true },
				{
					range: place.asked?.range ?? lastMinutes(),
					graphs: [address.graphId],
				},
			);
		keepOpened(place);
		runs.orderBy(place.asked?.order, named);
		if (place.asked) runs.arrive(address ?? { runs: true }, place.asked, named);
		else if (address) void goTo(address);
	};
	// a link that names nothing keeps the page where it is, and says so at the bar, as a typed address does
	const followLink = (key: string) => {
		const reading = addressFrom(
			key,
			projectName,
			graphs.map((graph) => graph.graph_id),
		);
		if ("problem" in reading) {
			// L-a: an address kept from records since gone lands where a new visit does, said quietly at the bar
			const instead = landingPlaceOf(lastState, rows);
			if (instead && !page.shown) {
				keepSaid.current = true;
				show(instead);
			}
			return setLinkProblem(`${key}: ${reading.problem}`);
		}
		setLinkProblem(undefined);
		void goTo(reading.goTo);
	};
	useBrowserHistory<HistoryPlace>(
		historyPlaceOf(
			page.shown,
			tool,
			{ ...asked, filter: runs.filter, order: runs.order },
			openedIn(page.shown, tool),
		),
		historyKeyOf,
		historyPlaceOfKey,
		restore,
		followLink,
		isSamePlace,
	);
	// the link the page was opened at, once the graphs it may name are read
	const atLoad = useRef(keyInAddress());
	useEffect(() => {
		const key = atLoad.current;
		if (key === undefined || !lastState) return;
		atLoad.current = undefined;
		const known = historyPlaceOfKey(key);
		if (!known?.address) followLink(key);
		else if (isGraphPlace(known.address) && !known.address.run) restore(known);
	});
	// the bar says it until the page goes elsewhere
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the place changes.
	useEffect(() => {
		if (keepSaid.current) keepSaid.current = false;
		else setLinkProblem(undefined);
	}, [page.shown]);
	const offRuns = page.shown && isOffRuns(page.shown) ? page.shown : undefined;
	const isFeedbackShown = offRuns !== undefined && isFeedbackPlace(offRuns);
	const shownAddress = offRuns
		? historyKeyOf({ address: offRuns })
		: graphPlace
			? [graphPlace.graphId, graphPlace.run, graphPlace.call]
					.filter(Boolean)
					.join("/")
			: RUNS_ADDRESS;
	// from one page of the run to another: the thing is opened there first, then the page; Back undoes both at once
	const openCall = (call: CallPlace) => {
		runs.arrive(call, asked);
		setTool("calls");
	};
	/** The call opened, or none: its run stays named. */
	const showCall = (call: CallPlace | undefined) =>
		call ? show(call) : at && show({ graphId: at.graphId, run: at.run });
	const goToStep = (
		run: { graphId: string; run: string },
		step: number,
		channel?: string,
	) => {
		keep(
			openedKeyOf("state", run.graphId, run.run),
			stateOpenedText({ step, channel }),
		);
		show(run);
		setTool("state");
	};
	/** Client's `change` row to the state write it names: State opens there (one-design#D4). */
	const goToStateWrite = ({
		graphId,
		run,
		channel,
		step,
		row,
	}: StateWriteLink) => {
		keep(
			openedKeyOf("state", graphId, run),
			stateOpenedText({ step, channel }),
		);
		show({ graphId, run, fromClient: { channel, step, row } });
		setTool("state");
	};
	/** Back to the row State was opened from. */
	const backToClient = () => {
		if (at?.fromClient)
			keep(
				openedKeyOf("client", at.graphId, at.run),
				`${at.graphId}/${at.run}/client/out/${at.fromClient.row}`,
			);
		setTool("client");
	};
	const notServed = useMemo(() => notServedGraphsOf(lastState), [lastState]);
	const captureKey = JSON.stringify(
		graphs.map(({ graph_id }) => [
			graph_id,
			serverOf(lastState, graph_id)?.capture,
		]),
	);
	const captureOf = useMemo(() => {
		const states = new Map(
			JSON.parse(captureKey) as [string, ServerCaptureState | undefined][],
		);
		return (graphId: string) => states.get(graphId);
	}, [captureKey]);
	const nothingToShow = runs.answer?.runs.length === 0 && !isGraphAlone && (
		<NothingToShow
			asked={asked}
			answer={runs.answer as RangeAnswer<never>}
			threadWord={runs.place.threadWord}
			hasRuns={(lastState?.runs.length ?? 0) > 0}
			hasGraphs={graphs.length > 0}
			isAppRunning={isAppUp(lastState?.servers)}
			onAsked={runs.ask}
		/>
	);
	const isRunsShown = page.shown !== undefined && !offRuns;
	/** `g`: from graph to graph where one is drawn; elsewhere, which graphs' runs are shown. */
	const isSwitching =
		opened.place === "graphs" && (tool === "graph" || !isRunsShown);
	return (
		<TopLineEndGiven
			value={lastState && <DailyBudget spending={lastState.spending} />}
		>
			<div
				className={rail.folded ? "app folded" : "app"}
				style={{ "--rail": `${menuWidth.width}px` } as CSSProperties}
				data-testid="app-shell"
			>
				{/* V2-9: the first Tab stop leads past the menu and its graphs, straight to what is shown */}
				<button
					type="button"
					className="skip"
					data-testid="skip-to-content"
					onClick={() => content.current?.focus()}
				>
					Skip to the content
				</button>
				<CellOverflow />
				{isSwitching && (
					<GraphSwitcher
						graphs={graphs}
						ran={runs.answer?.graphs.map(({ graphId }) => graphId) ?? []}
						marks={page.marks}
						notServed={notServed}
						onGo={(graphId) => void goTo({ graphId })}
						onClose={opened.close}
					/>
				)}
				<Rail
					state={lastState}
					disconnected={disconnected}
					theme={theme}
					onToggleTheme={toggleTheme}
					folded={rail.folded}
					onFold={rail.toggle}
					onRunsShown={isRunsShown && !runs.replay}
					onRuns={() => (!isRunsShown || runs.replay) && show({ runs: true })}
					onLabs={labPlace !== undefined || runs.replay !== undefined}
					onExperiments={() => show({ lab: "" })}
					onCallLabsShown={isCallLabsAddress(labPlace?.lab)}
					onCallLabs={() => show({ lab: LABS_ADDRESS })}
					onFeedbackShown={isFeedbackShown}
					onFeedback={() => show({ feedback: true })}
					marks={page.marks}
					agentAt={agentAt}
					beat={beat}
				/>
				<MenuEdge width={menuWidth.width} onWidth={menuWidth.choose} />
				{isRunsShown && (
					<RunsHeader
						shown={
							runs.replay ? (
								<ReplayPath run={runs.replay} onLab={openLab} />
							) : (
								<>
									<TimeRangeButton
										range={asked.range}
										onRange={(range) => runs.ask({ ...asked, range })}
									/>
									<GraphsFilter
										ran={runs.answer?.graphs}
										state={lastState}
										marks={page.marks}
										kept={asked.graphs}
										onKept={(kept) => runs.ask({ ...asked, graphs: kept })}
										isOpen={
											opened.place === "filter" ||
											(opened.place === "graphs" && !isSwitching)
										}
										onOpen={(isOpen) =>
											isOpen ? opened.openFilter() : opened.close()
										}
									/>
								</>
							)
						}
						kept={runs.replay ? [] : asked.graphs}
						tool={tool}
						onTool={(next) => {
							// leaving State and Client drops the Client row State was opened from
							if (at?.fromClient && next !== "state" && next !== "client")
								show({ graphId: at.graphId, run: at.run });
							setTool(next);
						}}
						totals={runs.answer?.totals}
						onNext={runs.goToNext}
					/>
				)}
				<main
					className={disconnected ? "main stale" : "main"}
					ref={content}
					tabIndex={-1}
				>
					{!disconnected && silentMs >= SILENCE_SAID_AFTER_MS && (
						<div className="banner" role="status" data-testid="silent-banner">
							No answer from the bench for {Math.floor(silentMs / 60_000)} min:
							what you see is the last state it gave.
						</div>
					)}
					{disconnected && (
						<div
							className="banner err with-retry"
							role="status"
							data-testid="disconnected-banner"
							data-component="DisconnectedBanner"
						>
							<span>
								<b>The bench is not answering</b>
								{answeredAt !== undefined &&
									` since ${localTimeOf(new Date(answeredAt).toISOString())}`}
								. What you see is the last it gave; the page tries again every 2
								s.
							</span>
							<button type="button" data-testid="try-now" onClick={pollNow}>
								try now
							</button>
						</div>
					)}
					{!disconnected && restartedAt && (
						<RestartedBanner at={restartedAt} newBuild={restart.newBuild} />
					)}
					<GatheredBanner polled={lastState?.gathered} />
					<ViewBoundary
						place={`${offRuns ? "" : tool} ${labPlace?.lab ?? shownAddress}`}
					>
						{labPlace && (
							<ExperimentsPane
								address={labPlace.lab}
								liveSeq={liveSeq}
								onAddress={(lab) => show({ lab })}
								onLink={(href) =>
									followLink(
										decodeURIComponent(
											href.replace(/^#/, "").replace(/\?.*$/, ""),
										),
									)
								}
								onReplay={({ graphId, name }) => show({ graphId, run: name })}
								instance={lastState}
							/>
						)}
						{isFeedbackShown && <FeedbackPage liveSeq={liveSeq} />}
						{isRunsShown && nothingToShow}
						{isRunsShown && !nothingToShow && tool === "calls" && (
							<div className="toolwrap">
								<CallsTool
									place={runs.place}
									range={runs.range as RangeReading<"calls">}
									liveSeq={liveSeq}
									captureOf={captureOf}
									onOpen={showCall}
									onOpenLab={openLab}
									onOpenClient={() => setTool("client")}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "client" && (
							<div className="toolwrap">
								<ClientTool
									place={runs.place}
									range={runs.range as RangeReading<"client">}
									liveSeq={liveSeq}
									onOpenStateWrite={goToStateWrite}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "state" && (
							<div className="toolwrap">
								<StateTool
									place={runs.place}
									range={runs.range as RangeReading<"state">}
									liveSeq={liveSeq}
									fromClient={at?.fromClient}
									onBackToClient={backToClient}
									onOpenCall={openCall}
									onOpenNode={(of, node, { step, taskId } = {}) => {
										const task =
											taskId ??
											of.steps
												.find((each) => !each.namespace && each.step === step)
												?.tasks.find((each) => each.node === node)?.taskId;
										keep(graphKeyOf(of.graphId, of.run), {
											node,
											task,
										} satisfies GraphOpened);
										show({ graphId: of.graphId, run: of.run });
										setTool("graph");
									}}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "cost" && (
							<div className="toolwrap">
								<CostTool
									place={runs.place}
									range={runs.range as RangeReading<"cost">}
									liveSeq={liveSeq}
									onOpen={showCall}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "cache" && (
							<div className="toolwrap">
								<CacheTool
									place={runs.place}
									range={runs.range as RangeReading<"cache">}
									liveSeq={liveSeq}
									onOpen={showCall}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "store" && (
							<div className="toolwrap">
								<StoreTool
									place={runs.place}
									range={runs.range as RangeReading<"store">}
									liveSeq={liveSeq}
									onOpenCall={openCall}
								/>
							</div>
						)}
						{isRunsShown && !nothingToShow && tool === "graph" && (
							<GraphScreen
								place={runs.place}
								range={runs.range as RangeReading<"graph">}
								named={graphPlace?.graphId}
								kept={asked.graphs}
								graphs={graphs}
								state={lastState}
								marks={page.marks}
								notServed={notServed}
								liveSeq={liveSeq}
								onGraph={(graphId) => show({ graphId })}
								// arrived at, so that another view then stands at it
								onPick={(run) =>
									runs.arrive(run, { ...asked, filter: runs.filter })
								}
								onOpenCall={openCall}
								onOpenStep={goToStep}
								onOpenIn={(view, filter) => {
									runs.arrive({ runs: true }, { ...asked, filter }, view);
									// where each of the step's rows is one of what its pane counts
									runs.orderBy(undefined, view);
									setTool(view);
								}}
							/>
						)}
					</ViewBoundary>
					{!page.shown && (
						<Loading testId="bench-reading" what="reading the bench…" />
					)}
				</main>
				<ActivityPanel
					rows={footRows}
					newSeen={page.newSeen}
					onGo={(place) => void goTo(place)}
					onGoNewest={goToNewest}
					liveSeq={liveSeq}
					beat={beat}
					stopped={disconnected}
					address={
						opened.place === "address" ? (
							<AddressField
								projectName={projectName}
								graphIds={graphs.map((graph) => graph.graph_id)}
								onGo={(place) => void goTo(place)}
								onClose={opened.close}
							/>
						) : (
							<AddressBar
								address={[projectName, shownAddress].join("/")}
								isAgents={shownAddress !== RUNS_ADDRESS}
								problem={linkProblem}
								onOpen={opened.openAddress}
							/>
						)
					}
				/>
			</div>
		</TopLineEndGiven>
	);
}

/** The views that open a thing of a run that is no call. */
const OPENING: readonly PageTool[] = ["client", "state", "store"];

/** What the view shown has opened of the run named. */
const openedIn = (shown: PageAddress | undefined, tool: PageTool) =>
	shown && isGraphPlace(shown) && shown.run && !shown.pane
		? OPENING.includes(tool)
			? keptAt<string>(openedKeyOf(tool, shown.graphId, shown.run))
			: undefined
		: undefined;

/** An address read: what it says is opened, or nothing. */
const keepOpened = ({ address, tool, opened }: HistoryPlace) => {
	if (tool && address && isGraphPlace(address) && address.run)
		keep(openedKeyOf(tool, address.graphId, address.run), opened);
};

/** The Experiments screen's place. */
function labPlaceShown(shown: PageAddress | undefined): LabPlace | undefined {
	return shown && isLabPlace(shown) ? shown : undefined;
}
