import type {
	AgentServerState,
	GraphMark,
	GraphServingState,
	InstanceState,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { usePageAttention } from "../attention";
import { GraphTool, useGraphView } from "../graph";
import { RunPicker, SummaryStrip } from "../runs";
import { useThemeToggle } from "../theme";
import { ActivityPanel } from "./activity-panel";
import { AddressField, GraphSwitcher } from "./keyboard-places";
import { useBenchConnection } from "./use-bench-connection";

import { useLiveSeq } from "./use-live-seq";
import { useOpenedPlace } from "./use-opened-place";

import "./app-shell.css";

/** The page's frame as the prototype v17 draws it: top bar, sidebar, the tools, Activity (see-graph#D27). */
export function AppShell() {
	const liveSeq = useLiveSeq();
	const { lastState, disconnected } = useBenchConnection(liveSeq);
	const { theme, toggleTheme } = useThemeToggle();
	const graphs = (lastState?.servers ?? []).flatMap((server) => server.graphs);
	const firstGraph = graphs.map((graph) => graph.graph_id).sort()[0];
	const { page, rows, show } = usePageAttention(liveSeq, firstGraph);
	const shownGraph = graphs.find(
		(graph) => graph.graph_id === page.shown?.graphId,
	);
	const view = useGraphView(
		page.shown?.graphId,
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
	return (
		<div className="app" data-testid="app-shell">
			<TopBar
				state={lastState}
				address={[projectName, page.shown?.graphId, runName]
					.filter(Boolean)
					.join("/")}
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
				{page.shown ? (
					<>
						<ToolBar
							graphId={page.shown.graphId}
							runs={
								shownRun ||
								view.runs.every((run) => run.graphId === page.shown?.graphId)
									? view.runs
									: []
							}
							picked={runName}
							onPick={(run) =>
								show({ graphId: page.shown?.graphId ?? "", run })
							}
						/>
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
						{shownRun && <SummaryStrip run={shownRun} />}
						<GraphTool
							served={view.served}
							structureProblem={view.structureProblem}
							run={shownRun}
							resumedFrom={view.resumedFrom}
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
}) {
	const projectName = props.state?.project.name ?? "";
	return (
		<header className="tb">
			<div className="inst" title={props.state?.project.folder}>
				<span className="dot" />
				<b data-testid="project-name">{projectName}</b>
				{props.state && <span className="f">:{props.state.instance.port}</span>}
			</div>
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
				onClick={props.onToggleTheme}
			>
				{props.theme === "dark" ? "☀" : "☾"}
			</button>
		</header>
	);
}

function ToolBar(props: {
	graphId: string;
	runs: InstanceState["runs"];
	picked?: string;
	onPick: (run: string) => void;
}) {
	return (
		<div className="toolbar">
			<div className="tabs">
				<span className="tab on">Graph</span>
				{["Calls", "Cost", "Cache"].map((tool) => (
					<span
						key={tool}
						className="tab off"
						aria-disabled="true"
						title="not built yet"
					>
						{tool}
					</span>
				))}
			</div>
			<RunPicker
				graphId={props.graphId}
				runs={props.runs}
				picked={props.picked}
				onPick={props.onPick}
			/>
		</div>
	);
}

function Sidebar(props: {
	state: InstanceState | null;
	marks: Record<string, GraphMark>;
	shownGraph?: string;
	onShow: (graphId: string) => void;
}) {
	const servers = props.state?.servers ?? [];
	return (
		<nav className="sb">
			<div
				className="xnav"
				title="the project's experiments: steps on any graph's calls"
			>
				<ExperimentsIcon />
				<span className="xnl">Experiments</span>
				<span className="c">0</span>
			</div>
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
