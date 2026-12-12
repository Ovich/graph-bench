import type {
	AgentServerState,
	ExperimentList,
	GraphMark,
	GraphServingState,
	InstanceState,
} from "@graph-bench/contracts";
import { isAppServer } from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import {
	isExperimentsMarked,
	isLabPlace,
	type LabPlace,
	type PageAddress,
	usePageAttention,
} from "../attention";
import {
	type ExperimentsPick,
	ExperimentsScreen,
	useExperimentList,
} from "../experiment";
import { labScreenAddressOf } from "../lab";
import { useBrowserHistory } from "../lib/browser-history";
import { CellOverflow } from "../lib/cell-overflow";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { NotRecordingBanner, RecordBar } from "../recording";
import { RunPicker } from "../runs";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { ClientMismatchMark } from "./client-mismatch-mark";
import { GraphScreen } from "./graph-screen";
import {
	type HistoryPlace,
	historyKeyOf,
	historyPlaceAtLoad,
} from "./history-place";
import { AddressField, GraphSwitcher } from "./keyboard-places";
import { landingGraphOf } from "./landing-graph";
import { NoGraphYet } from "./no-graph-yet";
import { PAGE_TOOLS, type PageTool, usePageTool } from "./page-tools";
import {
	attachSourceWordsOf,
	captureStatusWordsOf,
} from "./server-status-words";
import { stateWords } from "./serving-state-words";
import { useBenchConnection } from "./use-bench-connection";
import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";
import { useShownGraph } from "./use-shown-graph";

import "./app-shell.css";

/** The page's frame as the prototype v17 draws it: top bar (tools, run picker), sidebar, the tool shown, Activity (see-graph#D27, calls#D22). */
export function AppShell() {
	const liveSeq = useLiveSeq();
	const { lastState, disconnected } = useBenchConnection(liveSeq);
	const { theme, toggleTheme } = useThemeToggle();
	const graphs = (lastState?.servers ?? []).flatMap((server) => server.graphs);
	const landingGraph = landingGraphOf(lastState?.servers ?? []);
	const [placeAtLoad] = useState(historyPlaceAtLoad);
	const { page, rows, show, restore } = usePageAttention(
		liveSeq,
		landingGraph,
		placeAtLoad?.address,
	);
	const experiments = useExperimentList(liveSeq);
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
		show,
	});
	const openLab = (lab: string) => show({ lab });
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
		show({ graphId, run, call });
	};
	const projectName = lastState?.project.name ?? "";
	const opened = useOpenedPlace();
	// Back and Forward move through the person's moves (D36).
	useBrowserHistory<HistoryPlace>(
		{ address: page.shown, tool },
		historyKeyOf,
		true,
		(place) => {
			if (place.address) restore(place.address);
			setTool(place.tool);
		},
	);
	const shownAddress = labPlace
		? labScreenAddressOf(labPlace)
		: [graphPlace?.graphId, shown.runName, shown.openedCall]
				.filter(Boolean)
				.join("/");
	return (
		<div className="app" data-testid="app-shell">
			<CellOverflow />
			<TopBar
				state={lastState}
				disconnected={disconnected}
				address={[projectName, shownAddress].join("/")}
				graphName={graphPlace?.graphId}
				runName={shown.runName}
				liveSeq={liveSeq}
				tool={tool}
				onTool={(next) => {
					// leaving State and Client drops the Client row State was opened from
					if (graphPlace?.fromClient && next !== "state" && next !== "client")
						show({ graphId: graphPlace.graphId, run: shown.runName });
					setTool(next);
				}}
				runPicker={
					graphPlace && (
						<RunPicker
							reading={!shown.view.runsRead}
							runs={shown.pickableRuns}
							picked={shown.runName}
							liveSeq={liveSeq}
							onPick={(graphId, run) => show({ graphId, run })}
						/>
					)
				}
				onOpenAddress={opened.openAddress}
				addressField={
					opened.place === "address" ? (
						<AddressField
							projectName={projectName}
							graphIds={graphs.map((graph) => graph.graph_id)}
							onGo={show}
							onClose={opened.close}
						/>
					) : undefined
				}
				theme={theme}
				onToggleTheme={toggleTheme}
			/>
			{opened.place === "graphs" && (
				<GraphSwitcher
					graphs={graphs}
					marks={page.marks}
					onGo={(graphId) => show({ graphId })}
					onClose={opened.close}
				/>
			)}
			<Sidebar
				state={lastState}
				experimentCount={experiments.experiments.length}
				onLabs={labPlace !== undefined}
				labsMarked={isExperimentsMarked(page) || isBudgetReached(experiments)}
				onExperiments={() =>
					show(
						labPlace
							? { lab: labPlace.lab, experiment: labPlace.experiment }
							: firstPlaceOf(experiments),
					)
				}
				marks={page.marks}
				shownGraph={graphPlace?.graphId}
				onShow={(graphId) => show({ graphId })}
			/>
			<main className="main">
				{lastState && !lastState.recording.on && (
					<NotRecordingBanner keptBefore={lastState.runs.length > 0} />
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
						round={labPlace.round}
						onRound={(round) =>
							show({
								lab: labPlace.lab,
								experiment: labPlace.experiment,
								round,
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
						onOpenRun={(run) => show({ graphId: graphPlace.graphId, run })}
						onOpenClient={() => setTool("client")}
						fromClient={graphPlace.fromClient}
						onOpenStateWrite={(link) => {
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
				onOpenExperiment={(experiment) => openPick({ experiment })}
			/>
		</div>
	);
}

/** An experiment at its budget marks the Experiments entry as "with you" does, until `--end` (experience-fixes#D18). */
const isBudgetReached = (list: ExperimentList): boolean =>
	list.experiments.some((each) => each.state === "budget reached");

/** The Experiments screen's first place: the open experiment first, else the newest, else the newest lab outside any (experiments#D35 (6)). */
function firstPlaceOf(list: ExperimentList): LabPlace {
	const experiment = list.experiments[0]?.id;
	return experiment
		? { lab: "", experiment }
		: { lab: list.labsOutside[0] ?? "" };
}

/** The Experiments screen's place; the round the person opened shows until the next act moves the page (v2-F11). */
function labPlaceShown(shown: PageAddress | undefined): LabPlace | undefined {
	return shown && isLabPlace(shown) ? shown : undefined;
}

/** The footer sums the servers: all up, or how many are not (v2-F14, prototype p-states 3). */
function ServersSummary(props: {
	servers: AgentServerState[];
	/** An app project: no Agent Server to attach. */
	app?: boolean;
}) {
	const total = props.servers.length;
	const notUp = props.servers.filter(
		(server) => (server.state ?? (server.up ? "up" : "cant-reach")) !== "up",
	);
	const light =
		total === 0
			? "dot off"
			: notUp.length === 0
				? "dot"
				: notUp.length === total
					? "dot down"
					: "dot some-down";
	// app-project#1261: an app project has no Agent Server, only its captured calls
	if (props.servers.every(isAppServer) && (total > 0 || props.app))
		return (
			<span title="an app project: runs built from the app's captured calls">
				<i className="dot" />
				app · calls captured
			</span>
		);
	const words =
		total === 0
			? "no server attached"
			: notUp.length === 0
				? `${total} ${total === 1 ? "server" : "servers"} up`
				: `${notUp.length} of ${total} ${total === 1 ? "server" : "servers"} not up`;
	return (
		<span title="the Agent Servers, by URL, as Studio connects">
			<i className={light} />
			{words}
		</span>
	);
}

/** A graph's state in a word, beside its name in the sidebar (v4-F15). */
const graphStateShort: Record<GraphServingState, string> = {
	up: "up",
	reloading: "reloading",
	"cant-reach": "down",
	unhealthy: "unhealthy",
	"needs-credentials": "credentials",
	gone: "gone",
};

function TopBar(props: {
	state: InstanceState | null;
	/** The bench no longer answers: a grey dot, "disconnected" in the follow slot (experience-fixes#D15). */
	disconnected: boolean;
	address: string;
	/** The `/` field, in place of the address while it is open. */
	addressField?: ReactNode;
	onOpenAddress: () => void;
	theme: string;
	onToggleTheme: () => void;
	graphName?: string;
	runName?: string;
	liveSeq: number;
	tool: PageTool;
	onTool: (tool: PageTool) => void;
	runPicker?: ReactNode;
}) {
	const projectName = props.state?.project.name ?? "";
	return (
		<header className="tb" data-component="top-bar">
			<div
				className="inst"
				title={props.state?.project.folder}
				data-component="instance-switcher"
			>
				<span
					className={props.disconnected ? "dot off" : "dot"}
					data-testid="bench-dot"
				/>
				<b data-testid="project-name">{projectName}</b>
				{props.state && <span className="f">:{props.state.instance.port}</span>}
				<a
					className="f all-projects"
					href="http://localhost:4174/"
					title="every project on this machine: the index"
					data-component="all-projects-link"
				>
					all projects
				</a>
			</div>
			<RecordBar
				recording={props.state?.recording}
				disconnected={props.disconnected}
			/>
			{props.graphName && (
				<div
					className="name"
					data-testid="graph-name"
					data-component="graph-switcher"
					title="g: switch graph"
				>
					{props.graphName}
				</div>
			)}
			{props.graphName && (
				<div className="tabs" role="tablist" data-component="tool-tabs">
					{PAGE_TOOLS.map((each, index) => (
						<button
							type="button"
							role="tab"
							key={each.tool}
							aria-selected={props.tool === each.tool}
							className={props.tool === each.tool ? "tab on" : "tab"}
							data-testid={`tool-tab-${each.tool}`}
							onClick={(event) => {
								props.onTool(each.tool);
								releaseFocusAfterPointer(event);
							}}
						>
							{each.label}
							{each.tool === "client" && props.graphName && props.runName && (
								<ClientMismatchMark
									graphId={props.graphName}
									runName={props.runName}
									liveSeq={props.liveSeq}
								/>
							)}
							<kbd>{index + 1}</kbd>
						</button>
					))}
				</div>
			)}
			{props.runPicker}
			{props.addressField ?? (
				// biome-ignore lint/a11y/useSemanticElements: the address bar holds the address and opens the field; a button would not hold the text as one.
				<div
					className="addr"
					title="the canonical address, to paste to the agent; / or Enter to go to another"
					data-testid="address-bar"
					data-component="address-bar"
					role="button"
					tabIndex={0}
					onKeyDown={(event) => {
						if (event.key === "Enter") props.onOpenAddress();
					}}
					onClick={props.onOpenAddress}
				>
					<span className="f">gbench://</span>
					<b>{props.address}</b>
				</div>
			)}
			<div
				className={props.disconnected ? "follow" : "follow on"}
				data-testid="follow-state"
			>
				{props.disconnected ? "disconnected" : "following"}
			</div>
			<button
				type="button"
				className="theme"
				title="theme"
				aria-label={
					props.theme === "dark"
						? "switch to light theme"
						: "switch to dark theme"
				}
				data-testid="theme-toggle"
				onClick={(event) => {
					props.onToggleTheme();
					releaseFocusAfterPointer(event);
				}}
			>
				{props.theme === "dark" ? "☀" : "☾"}
			</button>
		</header>
	);
}

export function Sidebar(props: {
	state: InstanceState | null;
	experimentCount: number;
	onLabs: boolean;
	labsMarked: boolean;
	onExperiments: () => void;
	marks: Record<string, GraphMark>;
	shownGraph?: string;
	onShow: (graphId: string) => void;
}) {
	const servers = props.state?.servers ?? [];
	return (
		<nav className="sb" data-component="sidebar-servers">
			<button
				type="button"
				className={props.onLabs ? "xnav on" : "xnav"}
				title="the project's experiments"
				data-testid="experiments-entry"
				data-component="experiments-nav"
				onClick={props.onExperiments}
			>
				<ExperimentsIcon />
				<span className="xnl">Experiments</span>
				{props.labsMarked && (
					<span
						className="gmark new"
						data-testid="experiments-mark"
						title="an experiment waits for you or reached its budget, or a lab acted on while the view was held"
					/>
				)}
				<span className="c" data-testid="experiments-count">
					{props.experimentCount}
				</span>
			</button>
			{servers.length === 0 && props.state?.langgraphConfig !== null && (
				<div className="empty2" data-testid="sidebar-no-graph">
					no graph attached yet
				</div>
			)}
			{servers.map((server) => (
				<div key={server.url} data-testid="sidebar-server">
					<div className="srv" data-component="server-row">
						<span className={server.up ? "dot" : "dot off"} />
						{isAppServer(server) ? "the app" : server.url} · {server.language}
						{!isAppServer(server) && captureStatusWordsOf(server) && (
							<span
								className="sst"
								data-testid="server-capture"
								data-component="capture-status"
								title={captureStatusWordsOf(server)}
							>
								{captureStatusWordsOf(server)}
							</span>
						)}
						<span
							className="sst attach-source"
							data-testid="server-attach-source"
							data-component="attach-source"
						>
							{isAppServer(server) ? "" : attachSourceWordsOf(server)}
						</span>
						{server.state && server.state !== "up" && (
							<span className="sst" data-testid="server-state">
								{stateWords(server.state, server.url)}
							</span>
						)}
					</div>
					{server.graphs.map((graph) => (
						<button
							type="button"
							className={`g${graph.graph_id === props.shownGraph ? " on" : ""}${graph.state && graph.state !== "up" ? " dim" : ""}`}
							key={graph.graph_id}
							data-testid={`sidebar-graph-${graph.graph_id}`}
							data-component="graph-row"
							onClick={() => props.onShow(graph.graph_id)}
						>
							<span className="gname">{graph.name}</span>
							{graph.runCount !== undefined && (
								<span className="c" data-testid="graph-run-count">
									{graph.runCount}r
								</span>
							)}
							{graph.state && graph.state !== "up" && (
								<span className="gstate">{graphStateShort[graph.state]}</span>
							)}
							{props.marks[graph.graph_id] && (
								<span
									className={`gmark ${props.marks[graph.graph_id]}`}
									data-testid={`mark-${graph.graph_id}`}
									title={props.marks[graph.graph_id]}
								/>
							)}
						</button>
					))}
				</div>
			))}
			<div
				className="sbstat"
				data-testid="sources-line"
				data-component="sources-status"
			>
				<ServersSummary
					servers={servers}
					app={props.state?.langgraphConfig === null}
				/>
			</div>
		</nav>
	);
}

/** The prototype's flask, its Experiments icon. */
function ExperimentsIcon() {
	return (
		<svg
			className="ic"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M6 2h4M6.75 2v4.4L3.2 12.6A1 1 0 0 0 4.07 14.1h7.86a1 1 0 0 0 .87-1.5L9.25 6.4V2M4.7 10.25h6.6" />
		</svg>
	);
}
