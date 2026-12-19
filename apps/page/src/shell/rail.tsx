// The rail: what does not change with the run. The project and its recording, the Experiments entry, the graphs, the
// servers. Below 1024 px it narrows to its icons; nothing in it goes away (the graphs open with `g`).
import {
	type AgentServerState,
	type GraphMark,
	type GraphServingState,
	type GraphState,
	type InstanceState,
	isAppServer,
	type VersionServing,
} from "@graph-bench/contracts";
import { isLabPlace, type PageAddress } from "../attention";
import { SpendingCapLine } from "../cost";
import { countOf } from "../lib/amount-words";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { RecordBar } from "../recording";
import { graphsOnce } from "./graphs-once";
import {
	CallLabsIcon,
	ExperimentsIcon,
	NewExperimentIcon,
	ProjectsIcon,
	TOOL_ICONS,
} from "./icons";
import {
	attachSourceWordsOf,
	captureStatusWordsOf,
} from "./server-status-words";
import { stateWords } from "./serving-state-words";
import { FOLD_RAIL_KEY } from "./use-rail-folded";

/** A server with more graphs than this folds the ones that never ran. */
const GRAPHS_WHOLE_MAX = 5;

const AGENT_HERE = "your agent's newest act was here";

/** A graph's state in a word, beside its name. */
const graphStateShort: Record<GraphServingState, string> = {
	up: "up",
	reloading: "no answer",
	"cant-reach": "stopped",
	unhealthy: "unhealthy",
	"needs-credentials": "credentials",
	gone: "gone",
};

const GRAPH_MARK_WORDS: Record<GraphMark, string> = {
	down: "failed",
	interrupted: "waiting",
	running: "running",
	new: "new",
};

export function Rail(props: {
	state: InstanceState | null;
	disconnected: boolean;
	theme: string;
	onToggleTheme: () => void;
	folded: boolean;
	onFold: () => void;
	/** The Experiments screen is shown. */
	onLabs: boolean;
	onExperiments: () => void;
	/** The open draft's start wizard is shown (node-replay T10); a started experiment's setup is not (GP1 GUI-14). */
	onWizardShown: boolean;
	onNewExperiment: () => void;
	/** The call labs are shown (node-replay T11: the scratch pad, browsable again). */
	onCallLabsShown: boolean;
	onCallLabs: () => void;
	marks: Record<string, GraphMark>;
	shownGraph?: string;
	onShow: (graphId: string) => void;
	onGraphs: () => void;
	/** Where the agent's newest act was, and a ring for each act the page learns of. */
	agentAt?: PageAddress;
	beat: number;
}) {
	const pulse = (
		<Pulse beat={props.beat} off={props.disconnected} title={AGENT_HERE} />
	);
	const onExperiments = props.agentAt && isLabPlace(props.agentAt);
	const servers = props.state?.servers ?? [];
	// the narrow rail has one icon for every graph: it wears the strongest of their marks
	const graphMarks = graphsOnce(servers).flatMap((graph) => {
		const mark = props.marks[graph.graph_id];
		return mark && mark !== "new" ? [{ name: graph.name, mark }] : [];
	});
	// several checkouts: the graphs are the project's, listed once, and each server is a checkout's
	const isShared = servers.some((server) => server.checkout);
	const strongest = (["down", "interrupted", "running"] as const).find((mark) =>
		graphMarks.some((each) => each.mark === mark),
	);
	return (
		<nav className="rail" data-component="sidebar-servers">
			<div className="rail-project" data-component="instance-switcher">
				<button
					type="button"
					className="rail-icon fold"
					aria-expanded={!props.folded}
					aria-label="the menu at the left"
					title={`${props.folded ? "open" : "fold"} the menu (${FOLD_RAIL_KEY})`}
					data-testid="fold-rail"
					onClick={(event) => {
						props.onFold();
						releaseFocusAfterPointer(event);
					}}
				>
					{props.folded ? "»" : "«"}
				</button>
				<span
					className={props.disconnected ? "dot off" : "dot"}
					data-testid="bench-dot"
					title={props.disconnected ? "disconnected" : "the bench answers"}
				/>
				<b data-testid="project-name" title={props.state?.project.folder}>
					{props.state?.project.name ?? ""}
					{props.state?.home && (
						<span className="rail-home" title={props.state.home}>
							{props.state.home.split(/[\\/]/).at(-1)}
						</span>
					)}
				</b>
				<a
					className="rail-icon all-projects"
					href="http://localhost:4174/"
					title={`opens the hub: all projects on this machine${props.state ? ` · this bench is on port ${props.state.instance.port}` : ""}`}
					aria-label="all projects"
					data-component="all-projects-link"
				>
					<ProjectsIcon />
				</a>
			</div>
			<button
				type="button"
				className={
					props.onLabs && !props.onCallLabsShown && !props.onWizardShown
						? "rail-x on"
						: "rail-x"
				}
				title="Experiments"
				data-testid="experiments-entry"
				data-component="experiments-nav"
				onClick={props.onExperiments}
			>
				<ExperimentsIcon />
				<span className="rail-words">Experiments</span>
				{onExperiments && pulse}
				{props.state?.experiments && (
					<span
						className="c"
						data-testid="experiments-count"
						title={countOf(props.state.experiments.count, "experiment")}
					>
						{props.state.experiments.count}
					</span>
				)}
			</button>
			<button
				type="button"
				className={props.onWizardShown ? "rail-x on" : "rail-x"}
				title="New experiment: the open draft's start wizard"
				data-testid="new-experiment-entry"
				onClick={props.onNewExperiment}
			>
				<NewExperimentIcon />
				<span className="rail-words">New experiment</span>
			</button>
			<button
				type="button"
				className={props.onCallLabsShown ? "rail-x on" : "rail-x"}
				title="Call labs: a scratch pad, never part of an experiment"
				data-testid="call-labs-entry"
				onClick={props.onCallLabs}
			>
				<CallLabsIcon />
				<span className="rail-words">Call labs</span>
			</button>
			<SpendingCapLine spending={props.state?.spending} />
			{/* the switch records the graphs' runs only: it stands with them, under their heading */}
			<section className="rail-group" data-component="graphs-group">
				<h2 className="rail-head">Graphs</h2>
				<button
					type="button"
					className="rail-x rail-graphs"
					title={[
						"graphs (g)",
						...graphMarks.map(
							(each) => `${each.name}: ${GRAPH_MARK_WORDS[each.mark]}`,
						),
					].join("\n")}
					onClick={props.onGraphs}
				>
					{TOOL_ICONS.graph}
					{props.agentAt && !onExperiments && pulse}
					{strongest && <i className={`rail-flag gmark ${strongest}`} />}
				</button>
				<RecordBar
					recording={props.state?.recording}
					disconnected={props.disconnected}
				/>
				<div className="rail-servers">
					{servers.length === 0 && props.state?.langgraphConfig !== null && (
						<div className="empty2" data-testid="sidebar-no-graph">
							no graph attached yet
						</div>
					)}
					{isShared ? (
						<Graphs
							graphs={graphsOnce(servers)}
							rail={props}
							titleOf={(graphId) => servedByWords(servers, graphId)}
						/>
					) : (
						servers.map((server) => (
							<Server key={server.url} server={server} rail={props} />
						))
					)}
				</div>
			</section>
			{isShared && <CheckoutServers servers={servers} />}
			<VersionServers versions={props.state?.versions} />
			<div
				className="rail-foot"
				data-testid="sources-line"
				data-component="sources-status"
			>
				<ServersSummary
					servers={servers}
					app={props.state?.langgraphConfig === null}
				/>
				<button
					type="button"
					className="rail-icon theme"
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
			</div>
		</nav>
	);
}

type RailProps = Parameters<typeof Rail>[0];

function Server(props: { server: AgentServerState; rail: RailProps }) {
	const { server, rail } = props;
	const capture = isAppServer(server)
		? undefined
		: captureStatusWordsOf(server);
	return (
		<section data-testid="sidebar-server">
			<div
				className="srv"
				data-component="server-row"
				title={serverFacts(server).join(" · ")}
			>
				<span className={server.up ? "dot" : "dot off"} />
				<span className="srv-url">
					{isAppServer(server)
						? "the app"
						: server.url.replace(/^https?:\/\//, "")}
				</span>
				<span className="srv-lang">{server.language}</span>
			</div>
			{capture && server.capture !== "active" && (
				<div
					className="sst"
					data-testid="server-capture"
					data-component="capture-status"
				>
					{capture}
				</div>
			)}
			{server.state && server.state !== "up" && (
				<div className="sst warn" data-testid="server-state">
					{stateWords(server.state, server.url)}
				</div>
			)}
			<Graphs graphs={server.graphs} rail={rail} />
		</section>
	);
}

/** A server in full, as its tooltip says it. */
const serverFacts = (server: AgentServerState): string[] =>
	[
		isAppServer(server) ? "the app" : server.url,
		server.language,
		isAppServer(server) ? "" : (captureStatusWordsOf(server) ?? ""),
		isAppServer(server) ? "" : attachSourceWordsOf(server),
	].filter(Boolean);

/** Whose servers give a graph, when not all of them do. */
function servedByWords(
	servers: AgentServerState[],
	graphId: string,
): string | undefined {
	const giving = servers.filter(({ graphs }) =>
		graphs.some((each) => each.graph_id === graphId && each.state !== "gone"),
	);
	return giving.length === servers.length
		? undefined
		: `served by ${giving.map(({ checkout }) => checkout?.name).join(", ") || "no server now"}`;
}

/** Each checkout's server, as a version's: its branch, its port, its state when it is not up. */
function CheckoutServers(props: { servers: AgentServerState[] }) {
	return (
		<section
			className="rail-versions rail-checkouts"
			data-testid="rail-checkouts"
		>
			<h2 className="rail-head">Servers</h2>
			{props.servers.map((server) => (
				<div
					className="rail-v"
					key={`${server.checkout?.folder} ${server.url}`}
					data-testid="checkout-server"
					title={[
						server.checkout?.folder,
						...serverFacts(server),
						server.graphs
							.filter((graph) => graph.state !== "gone")
							.map((graph) => graph.name)
							.join(", "),
					]
						.filter(Boolean)
						.join("\n")}
				>
					<i className={server.up ? "dot" : "dot off"} />
					<span className="rail-v-name">{server.checkout?.name}</span>
					{server.state && server.state !== "up" && (
						<span className="rail-v-state">
							{graphStateShort[server.state]}
						</span>
					)}
					<code>
						{isAppServer(server)
							? "app"
							: server.url.replace(
									/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])?/,
									"",
								)}
					</code>
				</div>
			))}
		</section>
	);
}

/** Graphs as rows; past a few, those that never ran are folded. */
function Graphs(props: {
	graphs: GraphState[];
	rail: RailProps;
	titleOf?: (graphId: string) => string | undefined;
}) {
	const { graphs, rail, titleOf } = props;
	const ranOrShown = (graph: GraphState) =>
		graphs.length <= GRAPHS_WHOLE_MAX ||
		graph.runCount !== 0 ||
		graph.graph_id === rail.shownGraph;
	const never = graphs.filter((graph) => !ranOrShown(graph));
	const row = (graph: GraphState) => (
		<GraphRow
			key={graph.graph_id}
			graph={graph}
			rail={rail}
			title={titleOf?.(graph.graph_id)}
		/>
	);
	return (
		<>
			{graphs.filter(ranOrShown).map(row)}
			{never.length > 0 && (
				<details className="never">
					<summary>{countOf(never.length, "graph")} with no run</summary>
					{never.map(row)}
				</details>
			)}
		</>
	);
}

function GraphRow(props: {
	graph: GraphState;
	rail: RailProps;
	title?: string;
}) {
	const { graph, rail } = props;
	// a graph that never ran is in no need of a mark
	const held = rail.marks[graph.graph_id];
	const mark = held === "new" && !graph.runCount ? undefined : held;
	const agentHere =
		rail.agentAt &&
		!isLabPlace(rail.agentAt) &&
		rail.agentAt.graphId === graph.graph_id;
	return (
		<button
			type="button"
			className={`g${graph.graph_id === rail.shownGraph ? " on" : ""}${graph.state && graph.state !== "up" ? " dim" : ""}`}
			data-testid={`sidebar-graph-${graph.graph_id}`}
			data-component="graph-row"
			title={props.title}
			onClick={() => rail.onShow(graph.graph_id)}
		>
			{/* the mark left of the name; an empty slot keeps the names in line */}
			<span
				className={mark ? `gmark ${mark}` : "gmark"}
				data-testid={mark ? `mark-${graph.graph_id}` : undefined}
				title={mark}
			/>
			<span className="gname">{graph.name}</span>
			{agentHere && (
				<Pulse beat={rail.beat} off={rail.disconnected} title={AGENT_HERE} />
			)}
			{/* down says itself by the red dot; the rarer states keep their word */}
			{graph.state && graph.state !== "up" && graph.state !== "cant-reach" && (
				<span className="gstate">{graphStateShort[graph.state]}</span>
			)}
			{graph.runCount !== undefined && (
				<span
					className="c"
					data-testid="graph-run-count"
					title={countOf(graph.runCount, "run")}
				>
					{countOf(graph.runCount, "run")}
				</span>
			)}
		</button>
	);
}

/** The versions' own servers (node-replay T10): each with its port while it serves, then how many are up. */
function VersionServers(props: { versions?: VersionServing[] }) {
	const versions = props.versions ?? [];
	if (!versions.length) return null;
	const up = versions.filter((each) => each.state === "ready").length;
	return (
		<section
			className="rail-versions"
			data-component="Rail"
			data-testid="rail-versions"
		>
			<h2 className="rail-head">Versions</h2>
			{versions.map((version) => (
				<div
					className="rail-v"
					key={version.name}
					title={`${version.name}: ${version.state}${version.original ? " · the pinned original" : ""}`}
				>
					<i
						className={
							version.state === "ready"
								? "dot"
								: version.state === "starting"
									? "dot starting"
									: "dot off"
						}
					/>
					<span className="rail-v-name">{version.name}</span>
					{version.port !== undefined && <code>:{version.port}</code>}
				</div>
			))}
			<div className="rail-v-sum faint">
				{up === 0 ? "no version serving" : `${countOf(up, "server")} up`}
			</div>
		</section>
	);
}

/** All up, or how many are not. */
function ServersSummary(props: { servers: AgentServerState[]; app?: boolean }) {
	const total = props.servers.length;
	const notUp = props.servers.filter(
		(server) => (server.state ?? (server.up ? "up" : "cant-reach")) !== "up",
	).length;
	if (props.servers.every(isAppServer) && (total > 0 || props.app))
		return (
			<span
				className="srvsum"
				title="an app project: runs built from the app's captured calls"
			>
				<i className="dot" />
				<span>app · calls captured</span>
			</span>
		);
	const light =
		total === 0
			? "dot off"
			: notUp === 0
				? "dot"
				: notUp === total
					? "dot down"
					: "dot some-down";
	const words =
		total === 0
			? "no server attached"
			: notUp === 0
				? `${countOf(total, "server")} up`
				: `${notUp} of ${countOf(total, "server")} not up`;
	return (
		<span className="srvsum" title={words}>
			<i className={light} />
			<span>{words}</span>
		</span>
	);
}
