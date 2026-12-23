import { useEffect, useRef, useState } from "react";
import {
	isGraphPlace,
	isLabPlace,
	isNowPlace,
	type LabPlace,
	NOW_PLACE,
	newestActOf,
	type PageAddress,
	placeOf,
	usePageAttention,
} from "../attention";
import type { OpenRun } from "../calls";
import { LABS_ADDRESS } from "../experiment";
import { keyInAddress, useBrowserHistory } from "../lib/browser-history";
import { CellOverflow } from "../lib/cell-overflow";
import {
	type GraphOpened,
	graphKeyOf,
	keep,
	type StateOpened,
	stateKeyOf,
} from "../lib/kept";
import { localTimeOf } from "../lib/local-time";
import { useBeat } from "../lib/pulse";
import { NotRecordingBanner } from "../recording";
import { liveRunsOf, NowView, RunPicker } from "../runs";
import { useRunStore } from "../store";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { SILENCE_SAID_AFTER_MS } from "./bench-connection";
import { ExperimentsPane, isCallLabsAddress } from "./experiments-pane";
import { GatheredBanner } from "./gathered-banner";
import { notServedGraphsOf } from "./graph-mark-words";
import { GraphScreen } from "./graph-screen";
import { graphsShown } from "./graphs-once";
import {
	type HistoryPlace,
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
} from "./history-place";
import { AddressBar, AddressField, GraphSwitcher } from "./keyboard-places";
import { isLandingOnNowAt, landingPlaceOf } from "./landing-place";
import { LiveNow, NowHeader } from "./live-now";
import { NoGraphYet } from "./no-graph-yet";
import { addressFrom, type HeldPlaces } from "./page-address";
import { usePageTool } from "./page-tools";
import { Rail } from "./rail";
import { RestartedBanner } from "./restarted-banner";
import { RunHeader } from "./run-header";
import { useBenchConnection } from "./use-bench-connection";
import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";
import { useRestartSeen } from "./use-restart-seen";
import { useRunState } from "./use-run-channels";
import { useShownGraph } from "./use-shown-graph";

import "./app-shell.css";
import { Loading } from "../lib/loading";
import { useRailFolded } from "./use-rail-folded";

/** The page's frame: the rail (project, recording, the Experiments entry, graphs), one header line (graph, run, tools, the run's facts), the tool, the foot (Activity, the address). */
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
	const landing = landingPlaceOf(lastState);
	const [placeAtLoad] = useState(() => {
		const key = keyInAddress();
		return key === undefined ? undefined : historyPlaceOfKey(key);
	});
	const { page, rows, show } = usePageAttention(
		liveSeq,
		landing,
		placeAtLoad?.address,
	);
	const labPlace = labPlaceShown(page.shown);
	const graphPlace =
		page.shown && isGraphPlace(page.shown) ? page.shown : undefined;
	const isNowShown = page.shown !== undefined && isNowPlace(page.shown);
	const [tool, setTool] = usePageTool(placeAtLoad?.tool);
	const shown = useShownGraph({
		place: graphPlace,
		graphs,
		lastState,
		liveSeq,
		tool,
		setTool,
	});
	const openLab = (lab: string) => show({ lab });
	// the shown graph's runs, when the list read holds all of them (it is the newest few): a typed run missing from it does not exist
	const shownRunCount = graphs.find(
		(graph) => graph.graph_id === graphPlace?.graphId,
	)?.runCount;
	const runsHeldWhole =
		graphPlace &&
		shown.view.runsRead &&
		shownRunCount !== undefined &&
		shown.view.runs.length >= shownRunCount
			? {
					graphId: graphPlace.graphId,
					names: shown.view.runs.map((run) => run.name),
				}
			: undefined;
	/** A place named from elsewhere: one with a call opens on Calls, unless a page that lists calls is shown. */
	const goTo = (place: PageAddress) => {
		show(place);
		if (
			isGraphPlace(place) &&
			place.call &&
			tool !== "cost" &&
			tool !== "cache"
		)
			setTool("calls");
	};
	/** L-4: the newest act names no run (a graph attached, say): the newest run instead, as the page lands. */
	const goToNewest = (place: PageAddress) =>
		goTo(
			!isGraphPlace(place) || place.run
				? place
				: (landingPlaceOf(lastState, { isNewestRunAsked: true }) ?? place),
		);
	const projectName = lastState?.project.name ?? "";
	const opened = useOpenedPlace();
	// where the agent is, and a ring each time the records change: an act, or a reply come in for a send under way
	const newestAct = newestActOf(rows);
	const rail = useRailFolded();
	const agentAt = newestAct && placeOf(newestAct);
	const beat = useBeat(liveSeq);
	// Back and Forward move through the human's moves (D36).
	// a link that names nothing keeps the page where it is, and says so at the bar, as a typed address does
	const [linkProblem, setLinkProblem] = useState<string>();
	const restore = (place: HistoryPlace) => {
		if (place.address) {
			if (isGraphPlace(place.address) && place.tool)
				shown.keepTool(place.address.graphId);
			show(place.address);
		}
		if (place.tool) setTool(place.tool);
	};
	/** The landing the page goes to when the link it was opened at names nothing: the bar's words stay. */
	const keepSaid = useRef(false);
	const followLink = (key: string, held?: HeldPlaces) => {
		const reading = addressFrom(
			key,
			projectName,
			graphs.map((graph) => graph.graph_id),
			held,
		);
		if ("problem" in reading) {
			// L-a: an address kept from records since gone lands on the newest recorded run, said quietly at the bar
			const instead = landingPlaceOf(lastState, { isNewestRunAsked: true });
			if (instead) {
				keepSaid.current = true;
				show(instead);
			}
			return setLinkProblem(
				`${key}: ${reading.problem}${instead?.run ? "; the newest run shown" : ""}`,
			);
		}
		keepSaid.current = false;
		setLinkProblem(undefined);
		restore({ address: reading.goTo });
	};
	// L-5: the run shown is in the hash even where the page chose it, so a reload keeps it
	const placeWithRun =
		graphPlace && !graphPlace.run && shown.runName
			? { ...graphPlace, run: shown.runName }
			: page.shown;
	useBrowserHistory<HistoryPlace>(
		historyPlaceOf(placeWithRun, tool),
		historyKeyOf,
		historyPlaceOfKey,
		restore,
		(key) => followLink(key),
	);
	// the link the page was opened at, once the graphs it may name are read
	const atLoad = useRef(keyInAddress());
	const nowLandingTaken = useRef(false);
	useEffect(() => {
		const key = atLoad.current;
		if (!lastState) return;
		// doc 1374: a page opened at no address lands on Now while recording is on and runs are arriving; decided once, at
		// the first state read (the key read below is cleared after, so a later pass is no page opened at no address)
		if (!nowLandingTaken.current) {
			nowLandingTaken.current = true;
			if (key === undefined && isLandingOnNowAt(lastState, Date.now()))
				show(NOW_PLACE);
		}
		if (key === undefined) return;
		atLoad.current = undefined;
		const known = historyPlaceOfKey(key)?.address;
		if (!known) followLink(key);
		// L-a: a place the page wrote, its graph since gone, is followed as its words, so it lands as a link does
		else if (
			isGraphPlace(known) &&
			!graphs.some((graph) => graph.graph_id === known.graphId)
		)
			followLink([known.graphId, known.run].filter(Boolean).join("/"));
	});
	// L-5: a run the address named at load, its graph still here, the run read and answered by none: it is gone, and
	// lands as a gone address does (L-a)
	const runAtLoad = useRef(placeAtLoad?.address);
	useEffect(() => {
		const named = runAtLoad.current;
		if (!named || !isGraphPlace(named) || !named.run) return;
		if (!lastState || named.graphId !== graphPlace?.graphId) return;
		if (shown.runReading) return;
		runAtLoad.current = undefined;
		if (!shown.shownRun && shown.runName === named.run)
			followLink(`${named.graphId}/${named.run}`, {
				shownRuns: {
					graphId: named.graphId,
					names: shown.view.runs.map((run) => run.name),
				},
			});
	});
	// the bar says it until the page goes elsewhere
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the place changes.
	useEffect(() => {
		if (keepSaid.current) keepSaid.current = false;
		else setLinkProblem(undefined);
	}, [page.shown]);
	const shownAddress = labPlace
		? historyKeyOf({ address: labPlace })
		: isNowShown
			? historyKeyOf({ address: NOW_PLACE })
			: [graphPlace?.graphId, shown.runName, shown.openedCall]
					.filter(Boolean)
					.join("/");
	const runState = useRunState(
		graphPlace?.graphId ?? "",
		graphPlace ? shown.shownRun?.name : undefined,
		liveSeq,
	);
	const runStore = useRunStore(
		graphPlace?.graphId ?? "",
		graphPlace ? shown.shownRun?.name : undefined,
		liveSeq,
	);
	/** The run shown, without the Client row State was opened from. */
	const runPlace = () => ({
		graphId: graphPlace?.graphId ?? "",
		run: shown.runName,
		...(shown.openedCall ? { call: shown.openedCall } : {}),
	});
	// from one page of the run to another: the thing is opened there first, then the page; Back undoes both at once
	const goToCall = (call: string) => {
		show({ ...runPlace(), call });
		setTool("calls");
	};
	// L-6: a nested run and the run it is nested in lead to each other; a call named there opens in Calls
	const followNesting: OpenRun = (graphId, run, call) => {
		show(call ? { graphId, run, call } : { graphId, run });
		if (call) setTool("calls");
	};
	const goToNode = (node: string, task?: string) => {
		const opened: GraphOpened = { node, task, call: shown.openedCall };
		keep(graphKeyOf(graphPlace?.graphId ?? "", shown.runName ?? ""), opened);
		show(runPlace());
		setTool("graph");
	};
	const goToStep = (step: number, channel?: string) => {
		const opened: StateOpened = { step, channel: channel ?? null };
		keep(stateKeyOf(graphPlace?.graphId ?? "", shown.runName ?? ""), opened);
		show(runPlace());
		setTool("state");
	};
	const liveNow = (
		<LiveNow
			liveCount={liveRunsOf(lastState?.runs ?? []).length}
			isRecording={lastState?.recording.on ?? false}
			onOpenNow={() => show(NOW_PLACE)}
		/>
	);
	return (
		<div className={rail.folded ? "app folded" : "app"} data-testid="app-shell">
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
			{opened.place === "graphs" && (
				<GraphSwitcher
					graphs={graphs}
					marks={page.marks}
					markCauses={page.markCauses}
					notServed={notServedGraphsOf(lastState)}
					onGo={(graphId) => show({ graphId })}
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
				onNowShown={isNowShown}
				onNow={() => show(NOW_PLACE)}
				onLabs={labPlace !== undefined}
				onExperiments={() => show({ lab: "" })}
				onCallLabsShown={isCallLabsAddress(labPlace?.lab)}
				onCallLabs={() => show({ lab: LABS_ADDRESS })}
				marks={page.marks}
				markCauses={page.markCauses}
				shownGraph={graphPlace?.graphId}
				onShow={(graphId) => show({ graphId })}
				onGraphs={opened.openGraphs}
				agentAt={agentAt}
				beat={beat}
			/>
			{graphPlace && (
				<RunHeader
					graphName={graphPlace.graphId}
					run={shown.shownRun}
					runName={shown.runName}
					failedCalls={shown.failedCalls}
					runState={runState}
					onOpenCall={goToCall}
					onFollowNesting={followNesting}
					liveSeq={liveSeq}
					tool={tool}
					liveNow={liveNow}
					onGraphs={opened.openGraphs}
					onTool={(next) => {
						// leaving State and Client drops the Client row State was opened from
						if (graphPlace.fromClient && next !== "state" && next !== "client")
							show({ graphId: graphPlace.graphId, run: shown.runName });
						setTool(next);
					}}
					runPicker={
						<RunPicker
							reading={!shown.view.runsRead}
							readProblem={shown.view.runsProblem}
							runs={shown.pickableRuns}
							runCount={shownRunCount}
							thread={runState}
							picked={shown.runName}
							open={shown.shownRun}
							liveSeq={liveSeq}
							onPick={(graphId, run) => show({ graphId, run })}
						/>
					}
				/>
			)}
			{isNowShown && <NowHeader liveNow={liveNow} />}
			<main
				className={disconnected ? "main stale" : "main"}
				ref={content}
				tabIndex={-1}
			>
				{/* a lab's sends are kept, recording or not */}
				{lastState && !lastState.recording.on && !labPlace && (
					<NotRecordingBanner keptBefore={lastState.runs.length > 0} />
				)}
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
				{labPlace && (
					<ExperimentsPane
						address={labPlace.lab}
						liveSeq={liveSeq}
						onAddress={(lab) => show({ lab })}
						instance={lastState}
					/>
				)}
				{isNowShown && lastState && (
					<NowView
						runs={lastState.runs}
						isRecording={lastState.recording.on}
						onOpenRun={(run) => show({ graphId: run.graphId, run: run.name })}
					/>
				)}
				{graphPlace && (
					<GraphScreen
						graphId={graphPlace.graphId}
						shown={shown}
						liveSeq={liveSeq}
						tool={tool}
						store={runStore}
						onOpenLab={openLab}
						onGoToCall={goToCall}
						onGoToNode={goToNode}
						onGoToStep={goToStep}
						onOpenRun={(run) => show({ graphId: graphPlace.graphId, run })}
						onFollowNesting={followNesting}
						onOpenClient={() => setTool("client")}
						fromClient={graphPlace.fromClient}
						onOpenStateWrite={(link) => {
							keep(stateKeyOf(graphPlace.graphId, shown.runName ?? ""), {
								step: link.step,
								channel: link.channel,
							} satisfies StateOpened);
							show({
								graphId: graphPlace.graphId,
								run: shown.runName,
								fromClient: link,
							});
							setTool("state");
						}}
						onBackToClient={() => setTool("client")}
						onOpenCall={(call) =>
							shown.shownRun &&
							show({
								graphId: shown.shownRun.graphId,
								run: shown.shownRun.name,
								call,
							})
						}
					/>
				)}
				{!page.shown &&
					(lastState ? (
						<NoGraphYet
							langgraphConfig={lastState.langgraphConfig}
							status={lastState.status}
						/>
					) : (
						<Loading testId="bench-reading" what="reading the bench…" />
					))}
			</main>
			<ActivityPanel
				rows={rows}
				newSeen={page.newSeen}
				onGo={goTo}
				onGoNewest={goToNewest}
				beat={beat}
				stopped={disconnected}
				address={
					opened.place === "address" ? (
						<AddressField
							projectName={projectName}
							graphIds={graphs.map((graph) => graph.graph_id)}
							held={{ shownRuns: runsHeldWhole }}
							onGo={goTo}
							onClose={opened.close}
						/>
					) : (
						<AddressBar
							address={[projectName, shownAddress].join("/")}
							problem={linkProblem}
							onOpen={opened.openAddress}
						/>
					)
				}
			/>
		</div>
	);
}

/** The Experiments screen's place. */
function labPlaceShown(shown: PageAddress | undefined): LabPlace | undefined {
	return shown && isLabPlace(shown) ? shown : undefined;
}
