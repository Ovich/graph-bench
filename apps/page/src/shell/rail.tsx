// The rail: what does not change with the run. The project and its recording, the Experiments entry, the graphs, the
// servers. Below 1024 px it narrows to its icons; nothing in it goes away (the graphs open with `g`).
import {
	type ActivityMark,
	type AgentServerState,
	type CliStatus,
	type GraphState,
	type InstanceState,
	isAppServer,
} from "@graph-bench/contracts";
import { isLabPlace, type PageAddress } from "../attention";
import { countOf } from "../lib/amount-words";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { RecordBar } from "../recording";
import {
	graphMarkOf,
	graphMarkWordsOf,
	notServedGraphsOf,
} from "./graph-mark-words";
import { graphFactsOf, graphMenuOf, graphsShown } from "./graphs-once";
import {
	CallLabsIcon,
	ExperimentsIcon,
	ProjectsIcon,
	TOOL_ICONS,
} from "./icons";
import { factsOf, SERVING_WORD, SourcesLine } from "./sources-line";
import { FOLD_RAIL_KEY } from "./use-rail-folded";

/** More graphs than this, and those that never ran are folded. */
const GRAPHS_WHOLE_MAX = 5;

const AGENT_HERE = "your agent's newest act was here";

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
	/** The call labs are shown (node-replay T11: the scratch pad, browsable again). */
	onCallLabsShown: boolean;
	onCallLabs: () => void;
	/** What Activity marks on the graphs. */
	marks: Record<string, ActivityMark>;
	shownGraph?: string;
	onShow: (graphId: string) => void;
	onGraphs: () => void;
	/** Where the agent's newest act was, and a ring for each act the page learns of. */
	agentAt?: PageAddress;
	beat: number;
}) {
	/** Nothing read of the bench yet: no budget, recording or server is claimed before its answer (V2-10). */
	const reading = props.state === null;
	const pulse = (
		<Pulse beat={props.beat} off={props.disconnected} title={AGENT_HERE} />
	);
	const onExperiments = props.agentAt && isLabPlace(props.agentAt);
	const servers = props.state?.servers ?? [];
	// several checkouts: the graphs are the project's, listed once, and each server is a checkout's
	const isShared = servers.some((server) => server.checkout);
	const menu = graphMenuOf(servers, props.state?.notAttached ?? []);
	const ranOrShown = (graph: GraphState) =>
		menu.own.length <= GRAPHS_WHOLE_MAX ||
		graph.runCount !== 0 ||
		graph.graph_id === props.shownGraph;
	const neverRan = menu.own.filter((graph) => !ranOrShown(graph));
	// the narrow rail has one icon for every graph: it wears the strongest of their marks
	const graphMarks = graphsShown(props.state).flatMap((graph) => {
		const mark = graphMarkOf(graph, props.marks);
		return mark && mark !== "new" ? [{ graph, mark }] : [];
	});
	// T126 V2-17, V3-1: a graph its server does not serve now is said so, in the CLI's words; one served, its mark's cause
	const notServed = notServedGraphsOf(props.state);
	const strongest = (["interrupted", "running", "failed"] as const).find(
		(mark) => graphMarks.some((each) => each.mark === mark),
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
					<UnderscoreBreaks name={props.state?.project.name ?? ""} />
					{props.state?.home && (
						<span className="rail-home" title={props.state.home}>
							{props.state.home.split(/[\\/]/).at(-1)}
						</span>
					)}
				</b>
				{/* T121: this home's own index alone, never a default port another home's may hold; none, no button */}
				{props.state?.hub && (
					<a
						className="rail-icon all-projects"
						href={props.state.hub}
						title={`opens the hub: all projects on this machine · this bench is on port ${props.state.instance.port}`}
						aria-label="all projects"
						data-component="all-projects-link"
					>
						<ProjectsIcon />
					</a>
				)}
			</div>
			<button
				type="button"
				className={
					props.onLabs && !props.onCallLabsShown ? "rail-x on" : "rail-x"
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
				className={props.onCallLabsShown ? "rail-x on" : "rail-x"}
				title="Call labs: a scratch pad, never part of an experiment"
				data-testid="call-labs-entry"
				onClick={props.onCallLabs}
			>
				<CallLabsIcon />
				<span className="rail-words">Call labs</span>
			</button>
			{/* the switch records the graphs' runs only: it stands with them, under their heading */}
			<section className="rail-group" data-component="graphs-group">
				<button
					type="button"
					className="rail-x rail-graphs"
					title={[
						"graphs (g)",
						...graphMarks.map(
							(each) =>
								`${each.graph.name}: ${graphMarkWordsOf(each.mark, each.graph, notServed)}`,
						),
					].join("\n")}
					onClick={props.onGraphs}
				>
					{TOOL_ICONS.graph}
					{props.agentAt && !onExperiments && pulse}
					{strongest && <i className={`rail-flag gmark ${strongest}`} />}
				</button>
				<div className="rail-graphs-head">
					<h2 className="rail-head">Graphs</h2>
					{!reading && (
						<RecordBar
							recording={props.state?.recording}
							disconnected={props.disconnected}
						/>
					)}
				</div>
				<div className="rail-list">
					{!reading &&
						servers.length + (props.state?.notAttached ?? []).length === 0 &&
						props.state?.langgraphConfig !== null && (
							<div className="empty2" data-testid="sidebar-no-graph">
								no graph attached yet
							</div>
						)}
					<Graphs graphs={menu.own.filter(ranOrShown)} rail={props} />
					<FoldedGraphs
						graphs={neverRan}
						says={`${countOf(neverRan.length, "graph")} with no run`}
						rail={props}
					/>
					{menu.called.length > 0 && (
						<>
							<h3
								className="rail-head"
								title="graphs that other graphs call, most of the time"
							>
								Subgraphs
							</h3>
							<Graphs graphs={menu.called} rail={props} />
						</>
					)}
					<FoldedGraphs
						graphs={menu.notAvailable}
						says={`${menu.notAvailable.length} not available now`}
						title="graphs your app no longer runs, or whose server is stopped; their runs are kept"
						rail={props}
					/>
				</div>
			</section>
			{isShared && (
				<CheckoutServers servers={servers} status={props.state?.status} />
			)}
			<div
				className="rail-foot"
				data-testid="sources-line"
				data-component="sources-status"
			>
				{/* a menu still reading shows nothing new (0.3.0): the summary comes with the bench's first answer */}
				{props.state && <SourcesLine state={props.state} />}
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

/** Whose servers give a graph, when not all of them do. */
function servedByWords(
	servers: AgentServerState[],
	graphId: string,
): string | undefined {
	const giving = servers.filter(({ graphs }) =>
		graphs.some((each) => each.graph_id === graphId && each.state !== "gone"),
	);
	return !giving.length || giving.length === servers.length
		? undefined
		: `served by ${giving.map(({ checkout }) => checkout?.name).join(", ")}`;
}

/** Each checkout's server: its branch, its port, its state when it is not up. */
function CheckoutServers(props: {
	servers: AgentServerState[];
	status: CliStatus | undefined;
}) {
	return (
		<section className="rail-checkouts" data-testid="rail-checkouts">
			<h2 className="rail-head">Servers</h2>
			{props.servers.map((server) => (
				<div
					className="rail-v"
					key={`${server.checkout?.folder} ${server.url}`}
					data-testid="checkout-server"
					title={[
						server.checkout?.folder,
						factsOf(server, props.status),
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
						<span className="rail-v-state">{SERVING_WORD[server.state]}</span>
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

/** Graphs as rows. */
const Graphs = (props: { graphs: GraphState[]; rail: RailProps }) =>
	props.graphs.map((graph) => (
		<GraphRow key={graph.graph_id} graph={graph} rail={props.rail} />
	));

/** Graphs put away under what they are; the one shown opens them. */
const FoldedGraphs = (props: {
	graphs: GraphState[];
	says: string;
	title?: string;
	rail: RailProps;
}) =>
	props.graphs.length > 0 && (
		<details
			className="rail-fold"
			open={props.graphs.some(
				({ graph_id }) => graph_id === props.rail.shownGraph,
			)}
		>
			<summary title={props.title}>{props.says}</summary>
			<Graphs graphs={props.graphs} rail={props.rail} />
		</details>
	);

/** A graph's name, whole: a long one breaks only after an underscore, never inside a word (T127 round 2, V2-12). */
function GraphName(props: { name: string }) {
	return (
		<span className="gname">
			<UnderscoreBreaks name={props.name} />
		</span>
	);
}

function GraphRow(props: { graph: GraphState; rail: RailProps }) {
	const { graph, rail } = props;
	const servers = rail.state?.servers ?? [];
	// several checkouts: whose servers give it
	const servedBy = servers.some((server) => server.checkout)
		? servedByWords(servers, graph.graph_id)
		: undefined;
	// a graph that never ran is in no need of a mark
	const held = graphMarkOf(graph, rail.marks);
	const mark = held === "new" && !graph.runCount ? undefined : held;
	const markWords =
		mark && graphMarkWordsOf(mark, graph, notServedGraphsOf(rail.state));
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
			title={[graphFactsOf(graph), servedBy].filter(Boolean).join("\n")}
			onClick={() => rail.onShow(graph.graph_id)}
		>
			{/* the mark left of the name; an empty slot keeps the names in line */}
			<span
				className={mark ? `gmark ${mark}` : "gmark"}
				data-testid={mark ? `mark-${graph.graph_id}` : undefined}
				title={markWords}
			/>
			<GraphName name={graph.name} />
			{agentHere && (
				<Pulse beat={rail.beat} off={rail.disconnected} title={AGENT_HERE} />
			)}
			{/* its server stopped, or gone, is said once, by the fold it is in and at the menu's foot */}
			{graph.state &&
				!["up", "cant-reach", "not-attached", "gone"].includes(graph.state) && (
					<span className="gstate">{SERVING_WORD[graph.state]}</span>
				)}
			{graph.runCount !== undefined && (
				<span className="c" data-testid="graph-run-count">
					{graph.runCount}
				</span>
			)}
		</button>
	);
}
