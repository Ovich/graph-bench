import {
	type AgentServerState,
	type GraphMark,
	type GraphServingState,
	type InstanceState,
	isFailedModelCall,
} from "@graph-bench/contracts";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type PageAddress, usePageAttention } from "../attention";
import { CacheTool } from "../cache";
import { CallsTool, nodeCallsOf, useRunCalls } from "../calls";
import { CostTool } from "../cost";
import { GraphTool, useGraphView } from "../graph";
import {
	LabsScreen,
	labAddressOf,
	labNameOf,
	useLabList,
	variantAddressOf,
} from "../lab";
import { useBrowserHistory } from "../lib/browser-history";
import { releaseFocusAfterPointer } from "../lib/page-key";
import {
	RunFailedBanner,
	RunPicker,
	runDurationOf,
	SummaryStrip,
} from "../runs";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { AddressField, GraphSwitcher } from "./keyboard-places";
import { PAGE_TOOLS, type PageTool, usePageTool } from "./page-tools";
import { useBenchConnection } from "./use-bench-connection";
import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";

import "./app-shell.css";

/** The page's frame as the prototype v17 draws it: top bar (tools, run picker), sidebar, the tool shown, Activity (see-graph#D27, calls#D22). */
export function AppShell() {
	const liveSeq = useLiveSeq();
	const { lastState, disconnected } = useBenchConnection(liveSeq);
	const { theme, toggleTheme } = useThemeToggle();
	const graphs = (lastState?.servers ?? []).flatMap((server) => server.graphs);
	const firstGraph = graphs.map((graph) => graph.graph_id).sort()[0];
	const { page, rows, show, restore } = usePageAttention(liveSeq, firstGraph);
	// A lab's place is carried as `lab:<name>` (call-labs#D26); the graph's own reads then read nothing.
	const labName = labNameOf(page.shown?.graphId);
	const onLabs = labName !== undefined;
	const labs = useLabList(liveSeq);
	// The round the person opened, kept with its lab: following to another lab, or any following, shows the newest round,
	// and the address names what is shown (v2-F11).
	const [openedRound, setOpenedRound] = useState<{
		lab: string;
		round: string;
	}>();
	const labRound =
		!page.following && openedRound && openedRound.lab === labName
			? openedRound.round
			: undefined;
	const setLabRound = (round: string | undefined) =>
		setOpenedRound(
			round === undefined || labName === undefined
				? undefined
				: { lab: labName, round },
		);
	const shownGraphId = onLabs ? undefined : page.shown?.graphId;
	const openLab = (name: string) => {
		setLabRound(undefined);
		show({ graphId: labAddressOf(name) });
	};
	/** `<graph>/<run>/<0001>`: the lab's call, opened in its graph's Calls. */
	const openCall = (address: string) => {
		const [graphId = "", run, call] = address.split("/");
		show({ graphId, run, call });
	};
	const shownGraph = graphs.find(
		(graph) => graph.graph_id === page.shown?.graphId,
	);
	const view = useGraphView(
		shownGraphId,
		page.shown?.run,
		liveSeq,
		// The structure is read again when the graph's server comes back, moves (a re-point) or changes state (v2-F6).
		`${shownGraph?.state ?? ""}|${shownGraph?.since ?? ""}|${page.shown ? (serverOf(lastState, page.shown.graphId)?.url ?? "") : ""}`,
	);
	const projectName = lastState?.project.name ?? "";
	const opened = useOpenedPlace();
	// The run read for another graph is never shown over this one, even for a moment (v2-F20).
	const shownRun =
		view.run?.graphId === page.shown?.graphId ? view.run : undefined;
	const runName = page.shown?.run ?? shownRun?.name;
	const [tool, setTool] = usePageTool();
	const openedCall = page.shown?.call;
	const calls = useRunCalls(shownGraphId, runName, openedCall, liveSeq);
	// An address naming a call opens it in the Calls tool (calls#D21); one opened from a Cache row opens there (cost-cache#D20).
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a newly named call switches the tool.
	useEffect(() => {
		if (openedCall && tool !== "cache") setTool("calls");
	}, [openedCall]);
	// Back and Forward move through the person's moves; following and the page's own moves replace the entry (D36).
	useBrowserHistory<HistoryPlace>(
		{ address: page.shown, tool, labRound },
		JSON.stringify,
		!page.following,
		(place) => {
			if (place.address) restore(place.address);
			setTool(place.tool);
			const restoredLab = labNameOf(place.address?.graphId);
			setOpenedRound(
				place.labRound && restoredLab !== undefined
					? { lab: restoredLab, round: place.labRound }
					: undefined,
			);
		},
	);
	const nodeCalls = useMemo(() => nodeCallsOf(calls.rows), [calls.rows]);
	const failedCalls = calls.rows.filter(isFailedModelCall).length;
	// A paused page keeps the run it shows: a new run of its graph never takes its place until `f` (V4-1, sprint 2 D28).
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a pause, or a run first shown while paused, pins it.
	useEffect(() => {
		if (!page.following && page.shown && !page.shown.run && shownRun)
			show({ graphId: shownRun.graphId, run: shownRun.name });
	}, [page.following, page.shown, shownRun?.name]);
	const pickableRuns =
		page.shown &&
		(shownRun || view.runs.every((run) => run.graphId === page.shown?.graphId))
			? view.runs
			: [];
	return (
		<div className="app" data-testid="app-shell">
			<TopBar
				state={lastState}
				address={
					onLabs
						? [
								projectName,
								labRound
									? variantAddressOf(labRound.split("#")[0] ?? "")
									: labAddressOf(labName),
							].join("/")
						: [projectName, page.shown?.graphId, runName, openedCall]
								.filter(Boolean)
								.join("/")
				}
				graphName={shownGraphId}
				tool={tool}
				onTool={setTool}
				runPicker={
					page.shown && !onLabs ? (
						<RunPicker
							graphId={page.shown.graphId}
							runs={pickableRuns}
							picked={runName}
							onPick={(run) =>
								show({ graphId: page.shown?.graphId ?? "", run })
							}
						/>
					) : undefined
				}
				following={page.following}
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
				labCount={labs.length}
				onLabs={onLabs}
				onExperiments={() => openLab(labName ?? "")}
				marks={page.marks}
				shownGraph={page.shown?.graphId}
				onShow={(graphId) => show({ graphId })}
			/>
			<main className="main">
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
				{onLabs ? (
					<LabsScreen
						labName={labName}
						liveSeq={liveSeq}
						following={page.following}
						round={labRound}
						onRound={setLabRound}
						onPickLab={openLab}
						onOpenCall={openCall}
					/>
				) : page.shown ? (
					<>
						{shownGraph &&
							shownGraph.state !== undefined &&
							shownGraph.state !== "up" && (
								<div className="banner" data-testid="graph-state-banner">
									{stateWords(
										shownGraph.state,
										serverOf(lastState, shownGraph.graph_id)?.url ?? "",
									)}
								</div>
							)}
						{shownRun && <RunFailedBanner run={shownRun} calls={calls.rows} />}
						{/* The Graph tool holds the strip in its own right pane, above Tasks (prototype v17). */}
						{shownRun && tool !== "graph" && (
							<SummaryStrip run={shownRun} failedCalls={failedCalls} />
						)}
						<ShownTool
							tool={tool}
							graph={
								<GraphTool
									nodeCalls={nodeCalls}
									served={view.served}
									structureProblem={view.structureProblem}
									run={shownRun}
									resumedFrom={view.resumedFrom}
									xray={view.xray}
									onXray={view.setXray}
									summaryStrip={
										shownRun && (
											<SummaryStrip run={shownRun} failedCalls={failedCalls} />
										)
									}
									runTime={shownRun && runDurationOf(shownRun)}
								/>
							}
							calls={
								shownRun ? (
									<CallsTool
										run={shownRun}
										rows={calls.rows}
										opened={calls.opened}
										openedNumber={openedCall}
										following={page.following}
										onOpenLab={openLab}
										onOpen={(call) =>
											show({
												graphId: shownRun.graphId,
												run: shownRun.name,
												call,
											})
										}
									/>
								) : (
									<NoRunYet graphId={page.shown.graphId} tool="calls" />
								)
							}
							cost={
								shownRun ? (
									<CostTool
										graphId={shownRun.graphId}
										runName={shownRun.name}
										liveSeq={liveSeq}
										callsFrom={shownRun.callsFrom}
									/>
								) : (
									<NoRunYet graphId={page.shown.graphId} tool="cost" />
								)
							}
							cache={
								shownRun ? (
									<CacheTool
										graphId={shownRun.graphId}
										runName={shownRun.name}
										liveSeq={liveSeq}
										callsFrom={shownRun.callsFrom}
										opened={calls.opened}
										openedNumber={openedCall}
										onOpen={(call) =>
											show({
												graphId: shownRun.graphId,
												run: shownRun.name,
												call,
											})
										}
									/>
								) : (
									<NoRunYet graphId={page.shown.graphId} tool="cache" />
								)
							}
						/>
					</>
				) : (
					<NoGraphYet />
				)}
			</main>
			<ActivityPanel rows={rows} newSeen={page.newSeen} />
		</div>
	);
}

/** What one history entry restores (D36). */
interface HistoryPlace {
	address?: PageAddress;
	tool: PageTool;
	labRound?: string;
}

const serverOf = (
	state: InstanceState | null,
	graphId: string,
): AgentServerState | undefined =>
	state?.servers.find((server) =>
		server.graphs.some((graph) => graph.graph_id === graphId),
	);

/** A server's or a graph's state in words (see-graph#D12). */
/** The footer sums the servers: all up, or how many are not (v2-F14, prototype p-states 3). */
function ServersSummary(props: { servers: AgentServerState[] }) {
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

function stateWords(state: GraphServingState, url: string): ReactNode {
	switch (state) {
		case "up":
			return "up";
		case "reloading":
			return "reloading";
		case "cant-reach":
			return `can't reach ${url}: stopped, moved, or a graph failed to import`;
		case "unhealthy":
			// As the CLI says it (v2-F8).
			return "unhealthy: /ok fails (a server restarted on Windows may answer through a stale worker; restart it)";
		case "needs-credentials":
			// Names and commands whole, in mono (v2-F17).
			return (
				<>
					needs credentials: set{" "}
					<code className="whole">GBENCH_ATTACH_AUTHORIZATION</code>, then{" "}
					<code className="whole">gbench --stop</code> and{" "}
					<code className="whole">gbench</code>
				</>
			);
		case "gone":
			return `not served by ${url} any more`;
	}
}

function TopBar(props: {
	state: InstanceState | null;
	address: string;
	following: boolean;
	/** The `/` field, in place of the address while it is open. */
	addressField?: ReactNode;
	onOpenAddress: () => void;
	theme: string;
	onToggleTheme: () => void;
	graphName?: string;
	tool: PageTool;
	onTool: (tool: PageTool) => void;
	runPicker?: ReactNode;
}) {
	const projectName = props.state?.project.name ?? "";
	return (
		<header className="tb">
			<div className="inst" title={props.state?.project.folder}>
				<span className="dot" />
				<b data-testid="project-name">{projectName}</b>
				{props.state && <span className="f">:{props.state.instance.port}</span>}
			</div>
			{props.graphName && (
				<div className="name" data-testid="graph-name" title="g: switch graph">
					{props.graphName}
				</div>
			)}
			{props.graphName && (
				<div className="tabs" role="tablist">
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
				className={props.following ? "follow on" : "follow"}
				data-testid="follow-state"
			>
				{props.following ? "following" : "paused · f to follow"}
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

/** The tool chosen (calls#D22). */
function ShownTool(props: {
	tool: PageTool;
	graph: ReactNode;
	calls: ReactNode;
	cost: ReactNode;
	cache: ReactNode;
}) {
	switch (props.tool) {
		case "graph":
			return props.graph;
		case "calls":
			return props.calls;
		case "cost":
			return props.cost;
		case "cache":
			return props.cache;
		default: {
			const unknownTool: never = props.tool;
			throw new Error(`an unknown tool: ${String(unknownTool)}`);
		}
	}
}

/** A tool of a graph with no run yet: the command that makes one (calls#D21). */
function NoRunYet(props: { graphId: string; tool: PageTool }) {
	return (
		<div className="empty" data-testid={`${props.tool}-no-run`}>
			No run of <span className="m mono">{props.graphId}</span> yet:{" "}
			<span className="m mono">
				gbench run {props.graphId} --input '@example'
			</span>
		</div>
	);
}

function Sidebar(props: {
	state: InstanceState | null;
	labCount: number;
	onLabs: boolean;
	onExperiments: () => void;
	marks: Record<string, GraphMark>;
	shownGraph?: string;
	onShow: (graphId: string) => void;
}) {
	const servers = props.state?.servers ?? [];
	return (
		<nav className="sb">
			<button
				type="button"
				className={props.onLabs ? "xnav on" : "xnav"}
				title="the project's call labs"
				data-testid="experiments-entry"
				onClick={props.onExperiments}
			>
				<ExperimentsIcon />
				<span className="xnl">Experiments</span>
				{labMarked(props.marks) && (
					<span
						className="gmark new"
						data-testid="experiments-mark"
						title="a lab acted on while paused"
					/>
				)}
				<span className="c" data-testid="experiments-count">
					{props.labCount}
				</span>
			</button>
			{servers.length === 0 && (
				<div className="empty2" data-testid="sidebar-no-graph">
					no graph attached yet
					<span className="cmd">gbench attach &lt;url&gt;</span>
					with your graph server's URL
				</div>
			)}
			{servers.map((server) => (
				<div key={server.url} data-testid="sidebar-server">
					<div className="srv">
						<span className={server.up ? "dot" : "dot off"} />
						{server.url} · {server.language}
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
			<div className="sbstat" data-testid="sources-line">
				<ServersSummary servers={servers} />
			</div>
		</nav>
	);
}

/** A lab acted on while the page was paused marks the Experiments entry (D35 (5)). */
const labMarked = (marks: Record<string, GraphMark>): boolean =>
	Object.keys(marks).some((key) => labNameOf(key) !== undefined);

function NoGraphYet() {
	return (
		<div className="empty" data-testid="empty-state">
			No graph attached yet. The bench never starts your server: run it your own
			way, then attach its URL.
			<br />
			<br />
			The agent gets the same on its terminal:{" "}
			<span className="m mono">gbench attach http://localhost:2024</span>
		</div>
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
