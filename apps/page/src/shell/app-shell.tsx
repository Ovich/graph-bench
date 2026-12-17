import type { ExperimentList } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import {
	isExperimentsMarked,
	isLabPlace,
	type LabPlace,
	newestActOf,
	type PageAddress,
	placeOf,
	usePageAttention,
} from "../attention";
import {
	CalibrationPage,
	EMPTY_LIST,
	type ExperimentsPick,
	ExperimentsScreen,
	useExperimentList,
} from "../experiment";
import { labScreenAddressOf } from "../lab";
import { keyInAddress, useBrowserHistory } from "../lib/browser-history";
import { CellOverflow } from "../lib/cell-overflow";
import {
	type GraphOpened,
	graphKeyOf,
	keep,
	type StateOpened,
	stateKeyOf,
} from "../lib/kept";
import { useBeat } from "../lib/pulse";
import { readJson } from "../lib/read-json";
import { NotRecordingBanner } from "../recording";
import { RunPicker } from "../runs";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { SILENCE_SAID_AFTER_MS } from "./bench-connection";
import { GraphScreen } from "./graph-screen";
import {
	type HistoryPlace,
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
} from "./history-place";
import { AddressBar, AddressField, GraphSwitcher } from "./keyboard-places";
import { landingGraphOf } from "./landing-graph";
import { NoGraphYet } from "./no-graph-yet";
import { addressFrom, checkedAddress } from "./page-address";
import { usePageTool } from "./page-tools";
import { Rail } from "./rail";
import { RunHeader } from "./run-header";
import { useBenchConnection } from "./use-bench-connection";
import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";
import { useRunState } from "./use-run-channels";
import { useShownGraph } from "./use-shown-graph";

import "./app-shell.css";
import { useRailFolded } from "./use-rail-folded";

/** The page's frame: the rail (project, recording, experiments, graphs), one header line (graph, run, tools, the run's facts), the tool, the foot (Activity, the address). */
export function AppShell() {
	const liveSeq = useLiveSeq();
	const { lastState, disconnected, silentMs } = useBenchConnection(liveSeq);
	const { theme, toggleTheme } = useThemeToggle();
	const graphs = (lastState?.servers ?? []).flatMap((server) => server.graphs);
	const experiments = useExperimentList(liveSeq);
	const landingGraph = landingGraphOf(lastState?.servers ?? []);
	// with no run to look at, the experiments are what there is
	const hasRuns = graphs.some((graph) => graph.runCount);
	const landing =
		!hasRuns && experiments.experiments.length > 0
			? firstPlaceOf(experiments)
			: landingGraph
				? { graphId: landingGraph }
				: undefined;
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
		page.shown && !isLabPlace(page.shown) ? page.shown : undefined;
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
		if (!isLabPlace(place) && place.call && tool !== "cost" && tool !== "cache")
			setTool("calls");
	};
	/** The Experiments screen at an experiment or at a lab outside any (experiments#D35 (6)). */
	const openPick = (pick: ExperimentsPick) =>
		show(
			"lab" in pick
				? { lab: pick.lab }
				: { lab: "", experiment: pick.experiment },
		);
	/** `<graph>/<run>/<0001>`: the lab's call, opened in its graph's Calls. */
	const openCall = (address: string) => {
		const [graphId = "", run, call] = address.split("/");
		goTo({ graphId, run, call });
	};
	const projectName = lastState?.project.name ?? "";
	const opened = useOpenedPlace();
	// where the agent is, and a ring each time the records change: an act, or a reply come in for a send under way
	const newestAct = newestActOf(rows);
	const rail = useRailFolded();
	const agentAt = newestAct && placeOf(newestAct);
	// the agent touched a draft: its start page comes into view, once per act
	const touchedId = newestAct?.experiment?.id;
	const draftTouched =
		newestAct &&
		touchedId &&
		experiments.experiments.some(
			(each) => each.id === touchedId && each.state === "draft",
		)
			? { seq: newestAct.seq, id: touchedId }
			: undefined;
	// the newest act when the page loaded is where it stood, not an act: only a later one moves the page, never the
	// address the person opened
	const loadedAt = useRef<number | undefined>(undefined);
	if (loadedAt.current === undefined && newestAct)
		loadedAt.current = newestAct.seq;
	const followed = useRef<number | undefined>(undefined);
	useEffect(() => {
		if (!draftTouched || followed.current === draftTouched.seq) return;
		followed.current = draftTouched.seq;
		if (draftTouched.seq <= (loadedAt.current ?? Number.POSITIVE_INFINITY))
			return;
		show({ lab: "", experiment: draftTouched.id });
	}, [draftTouched, show]);
	const beat = useBeat(liveSeq);
	// Back and Forward move through the human's moves (D36).
	// a link that names nothing keeps the page where it is, and says so at the bar, as a typed address does
	const [linkProblem, setLinkProblem] = useState<string>();
	const restore = (place: HistoryPlace) => {
		if (place.address) {
			if (!isLabPlace(place.address) && place.tool)
				shown.keepTool(place.address.graphId);
			show(place.address);
		}
		if (place.tool) setTool(place.tool);
	};
	/** The landing the page goes to when the link it was opened at names nothing: the bar's words stay. */
	const keepSaid = useRef(false);
	/** An experiment or a lab a link names: one read says whether the project has it. */
	const needsRead = (place: HistoryPlace | undefined): boolean => {
		const address = place?.address;
		return (
			!!address &&
			isLabPlace(address) &&
			!address.comparison &&
			!!(address.experiment || address.lab)
		);
	};
	const missingOf = async (
		place: HistoryPlace | undefined,
	): Promise<string | undefined> => {
		const address = place?.address;
		if (!needsRead(place) || !address || !isLabPlace(address)) return;
		const [path, words] = address.experiment
			? [
					`/api/experiments/${encodeURIComponent(address.experiment)}`,
					`no experiment ${address.experiment}`,
				]
			: [
					`/api/labs/${encodeURIComponent(address.lab)}`,
					`no lab ${address.lab} in this project`,
				];
		const read = await readJson(path);
		return "problem" in read && read.problem.startsWith("404")
			? words
			: undefined;
	};
	const followLink = async (
		key: string,
		known = historyPlaceOfKey(key),
		isAtLoad = false,
	) => {
		const comparison =
			known?.address && isLabPlace(known.address)
				? known.address.comparison
				: undefined;
		const missing = await missingOf(known);
		const reading = missing
			? { problem: missing }
			: await checkedAddress(
					known?.address && !comparison
						? { goTo: known.address }
						: comparison
							? {
									goTo: known?.address as LabPlace,
									check: { comparison: comparison.n },
								}
							: addressFrom(
									key,
									projectName,
									graphs.map((graph) => graph.graph_id),
									experiments.experiments,
									{ labsOutside: experiments.labsOutside },
									labPlace?.experiment ?? openExperiment?.id,
								),
				);
		if ("problem" in reading) {
			if (isAtLoad && landing) {
				keepSaid.current = true;
				show(landing);
			}
			return setLinkProblem(`${key}: ${reading.problem}`);
		}
		// what the address alone did not say stays said at the bar
		keepSaid.current = !!reading.said;
		setLinkProblem(reading.said && `${key}: ${reading.said}`);
		if (known && !comparison) return restore(known);
		restore({ ...(known ?? {}), address: reading.goTo });
	};
	useBrowserHistory<HistoryPlace>(
		historyPlaceOf(page.shown, tool),
		historyKeyOf,
		historyPlaceOfKey,
		(place) => {
			const comparison =
				place.address && isLabPlace(place.address)
					? place.address.comparison
					: undefined;
			if (comparison || needsRead(place))
				followLink(keyInAddress() ?? "", place);
			else restore(place);
		},
		(key) => followLink(key),
	);
	// the link the page was opened at, once what it may name is read
	const atLoad = useRef(keyInAddress());
	useEffect(() => {
		const key = atLoad.current;
		if (key === undefined || experiments === EMPTY_LIST || !lastState) return;
		atLoad.current = undefined;
		const known = historyPlaceOfKey(key);
		const comparison =
			known?.address && isLabPlace(known.address)
				? known.address.comparison
				: undefined;
		if (!known || comparison || needsRead(known))
			followLink(key, known, true).then(() => undefined);
	});
	// the bar says it until the page goes elsewhere
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time the place changes.
	useEffect(() => {
		if (keepSaid.current) keepSaid.current = false;
		else setLinkProblem(undefined);
	}, [page.shown]);
	const shownAddress = labPlace
		? labScreenAddressOf(labPlace)
		: [graphPlace?.graphId, shown.runName, shown.openedCall]
				.filter(Boolean)
				.join("/");
	const openExperiment = experiments.experiments.find(
		(each) => each.state !== "ended",
	);
	const runState = useRunState(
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
	// nothing else is drawn while the person labels: the rail, the list and Activity name versions and say how they did
	const calibrated = labPlace?.experiment ?? openExperiment?.id;
	if (labPlace?.calibration && calibrated) {
		const { calibration: _, disagreements, ...left } = labPlace;
		return (
			<CalibrationPage
				key={calibrated}
				experiment={calibrated}
				liveSeq={liveSeq}
				onLeft={() => show(left)}
				disagreements={disagreements}
				onDisagreements={(criterion) => {
					const { disagreements: __, ...here } = labPlace;
					show(
						criterion === undefined
							? here
							: { ...here, disagreements: criterion },
					);
				}}
			/>
		);
	}
	return (
		<div className={rail.folded ? "app folded" : "app"} data-testid="app-shell">
			<CellOverflow />
			{opened.place === "graphs" && (
				<GraphSwitcher
					graphs={graphs}
					marks={page.marks}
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
				experimentCount={experiments.experiments.length}
				openExperiment={openExperiment}
				waitingExperiment={waitingIn(experiments)}
				onLabs={labPlace !== undefined}
				labsMarked={isExperimentsMarked(page) || isBudgetReached(experiments)}
				onExperiments={() => show(experimentsPlaceOf(experiments, labPlace))}
				marks={page.marks}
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
					liveSeq={liveSeq}
					tool={tool}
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
							runs={shown.pickableRuns}
							thread={runState}
							picked={shown.runName}
							liveSeq={liveSeq}
							onPick={(graphId, run) => show({ graphId, run })}
						/>
					}
				/>
			)}
			<main className="main">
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
						className="banner err"
						role="status"
						data-testid="disconnected-banner"
					>
						The bench stopped: what you see is the last state the page had. Run{" "}
						<span className="mono">gbench</span> to start it again; retrying
						every 2 s.
					</div>
				)}
				{labPlace && (
					<ExperimentsScreen
						experimentId={labPlace.experiment}
						labName={labPlace.lab || undefined}
						liveSeq={liveSeq}
						place={labPlace}
						onPlace={(place) =>
							show({
								lab: labPlace.lab,
								experiment: labPlace.experiment,
								...place,
							})
						}
						onPick={openPick}
						onOpenCall={openCall}
					/>
				)}
				{graphPlace && (
					<GraphScreen
						graphId={graphPlace.graphId}
						shown={shown}
						liveSeq={liveSeq}
						tool={tool}
						onOpenLab={openLab}
						onGoToCall={goToCall}
						onGoToNode={goToNode}
						onGoToStep={goToStep}
						onOpenRun={(run) => show({ graphId: graphPlace.graphId, run })}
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
				{!page.shown && (
					<NoGraphYet langgraphConfig={lastState?.langgraphConfig} />
				)}
			</main>
			<ActivityPanel
				rows={rows}
				newSeen={page.newSeen}
				onGo={goTo}
				beat={beat}
				stopped={disconnected}
				address={
					opened.place === "address" ? (
						<AddressField
							projectName={projectName}
							graphIds={graphs.map((graph) => graph.graph_id)}
							experiments={experiments.experiments}
							held={{
								labsOutside: experiments.labsOutside,
								shownRuns: runsHeldWhole,
							}}
							current={labPlace?.experiment ?? openExperiment?.id}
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

/** An experiment at its budget marks the Experiments entry as "waiting for the human" does, until `--end` (experience-fixes#D18). */
const isBudgetReached = (list: ExperimentList): boolean =>
	list.experiments.some((each) => each.state === "budget reached");

/** The newest experiment, not ended, that needs the human. */
const waitingIn = (list: ExperimentList) =>
	list.experiments.find((each) => each.state !== "ended" && each.waitsForHuman);

/** Where the menu's Experiments goes: the one that waits for the human, the picker if several do; else where it was. */
function experimentsPlaceOf(
	list: ExperimentList,
	shown: LabPlace | undefined,
): LabPlace {
	const waiting = list.experiments.filter(
		(each) => each.state !== "ended" && each.waitsForHuman,
	);
	const [first] = waiting;
	if (waiting.length > 1)
		return {
			lab: "",
			experiment: waiting.some(({ id }) => id === shown?.experiment)
				? shown?.experiment
				: first?.id,
			choose: Date.now(),
		};
	if (first) return { lab: "", experiment: first.id };
	return shown
		? { lab: shown.lab, experiment: shown.experiment }
		: firstPlaceOf(list);
}

/** The Experiments screen's first place: the newest experiment that needs the human, else the newest, else the newest lab outside any (experiments#D35 (6)). */
function firstPlaceOf(list: ExperimentList): LabPlace {
	const experiment = (waitingIn(list) ?? list.experiments[0])?.id;
	return experiment
		? { lab: "", experiment }
		: { lab: list.labsOutside[0] ?? "" };
}

/** The Experiments screen's place; with the round the human opened (v2-F11). */
function labPlaceShown(shown: PageAddress | undefined): LabPlace | undefined {
	return shown && isLabPlace(shown) ? shown : undefined;
}
