// The rail: what does not change with the run. The project and its recording, the Experiments entry, the graphs, the
// servers. Below 1024 px it narrows to its icons; nothing in it goes away (the graphs open with `g`).
import {
	type AgentServerState,
	type CliStatus,
	type GraphMark,
	type GraphServingState,
	type GraphState,
	type InstanceState,
	isAppServer,
	type MarkCause,
	OLDER_HOOK_WORDS,
} from "@graph-bench/contracts";
import { isGraphPlace, isLabPlace, type PageAddress } from "../attention";
import { SpendingCapLine } from "../cost";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { useKeyboardTip } from "../lib/explained";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { Live, Pulse } from "../lib/pulse";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { RecordBar } from "../recording";
import { agoWordsOf, liveRunsOf } from "../runs";
import "./now-entries.css";
import { graphMarkWordsOf, notServedGraphsOf } from "./graph-mark-words";
import {
	graphsOnce,
	graphsShown,
	menuGroupsOf,
	runCountWordsOf,
} from "./graphs-once";
import {
	CallLabsIcon,
	ExperimentsIcon,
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
	"not-agent-server": "not an Agent Server",
	"needs-credentials": "credentials",
	gone: "gone",
	"not-attached": "not attached",
};

export function Rail(props: {
	state: InstanceState | null;
	disconnected: boolean;
	theme: string;
	onToggleTheme: () => void;
	folded: boolean;
	onFold: () => void;
	/** Now is shown (doc 1374). */
	onNowShown: boolean;
	onNow: () => void;
	/** The Experiments screen is shown. */
	onLabs: boolean;
	onExperiments: () => void;
	/** The call labs are shown (node-replay T11: the scratch pad, browsable again). */
	onCallLabsShown: boolean;
	onCallLabs: () => void;
	marks: Record<string, GraphMark>;
	/** Each mark's cause, where its row named one (V3-13). */
	markCauses: Record<string, MarkCause>;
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
	// L-7: one checkout's menu, the app's graphs first, the servers down last
	const menu = isShared
		? { servers, notAttached: props.state?.notAttached ?? [] }
		: menuGroupsOf(servers, props.state?.notAttached ?? []);
	const notAttached = menu.notAttached;
	// the narrow rail has one icon for every graph: it wears the strongest of their marks
	const graphMarks = graphsShown(props.state).flatMap((graph) => {
		const mark = props.marks[graph.graph_id];
		return mark && mark !== "new" ? [{ graph, mark }] : [];
	});
	// T126 V2-17, V3-1: a graph its server does not serve now is said so, in the CLI's words; one served, its mark's cause
	const notServed = notServedGraphsOf(props.state);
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
			{/* the project's own, so under its name: never beside one screen's entry */}
			{!reading && <SpendingCapLine spending={props.state?.spending} />}
			<NowEntry
				liveCount={liveRunsOf(props.state?.runs ?? []).length}
				isRecording={props.state?.recording?.on ?? false}
				isShown={props.onNowShown}
				onNow={props.onNow}
			/>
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
				<h2 className="rail-head">Graphs</h2>
				<button
					type="button"
					className="rail-x rail-graphs"
					title={[
						"graphs (g)",
						...graphMarks.map(
							(each) =>
								`${each.graph.name}: ${graphMarkWordsOf(each.mark, each.graph, notServed, props.markCauses[each.graph.graph_id])}`,
						),
					].join("\n")}
					onClick={props.onGraphs}
				>
					{TOOL_ICONS.graph}
					{props.agentAt && !onExperiments && pulse}
					{strongest && <i className={`rail-flag gmark ${strongest}`} />}
				</button>
				{!reading && (
					<RecordBar
						recording={props.state?.recording}
						said={props.state?.status?.recording}
						disconnected={props.disconnected}
					/>
				)}
				<div className="rail-servers">
					{!reading &&
						servers.length + notAttached.length === 0 &&
						props.state?.langgraphConfig !== null && (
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
						menu.servers.map((server) => (
							<Server key={server.url} server={server} rail={props} />
						))
					)}
					{notAttached.length > 0 && (
						<section data-testid="sidebar-not-attached">
							<div
								className="srv"
								data-component="server-row"
								title="their runs are recorded; no server attached now gives them"
							>
								<span className="dot off" />
								<span className="srv-url">
									{graphStateShort["not-attached"]}
								</span>
							</div>
							<Graphs graphs={notAttached} rail={props} />
						</section>
					)}
				</div>
			</section>
			{isShared && <CheckoutServers servers={servers} />}
			<div
				className="rail-foot"
				data-testid="sources-line"
				data-component="sources-status"
			>
				{/* a menu still reading shows nothing new (0.3.0): the summary comes with the bench's first answer */}
				{!reading && (
					<ServersSummary
						servers={servers}
						app={props.state?.langgraphConfig === null}
						status={props.state?.status}
					/>
				)}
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

/** doc 1374, now-nav: Now, above Experiments; the live pulse while runs record, else a still dot. */
function NowEntry(props: {
	liveCount: number;
	isRecording: boolean;
	isShown: boolean;
	onNow: () => void;
}) {
	const says =
		props.liveCount > 0
			? `${countOf(props.liveCount, "run")} recording now, across every graph. Opens Now: every run as it is recorded, by turn.`
			: props.isRecording
				? "Recording is on; no run right now. Opens Now: the last runs, by turn."
				: "Recording is off. Opens Now: the runs already kept.";
	return (
		<button
			type="button"
			className={props.isShown ? "rail-x on" : "rail-x"}
			title={says}
			data-testid="now-entry"
			data-component="now-nav"
			onClick={props.onNow}
		>
			<span className="rail-now-mark">
				{props.liveCount > 0 ? (
					<Live />
				) : (
					<span className="rail-still" aria-hidden="true" />
				)}
			</span>
			<span className="rail-words">Now</span>
		</button>
	);
}

/** When a graph last ran: its own field, else the newest of its runs the state lists. */
function lastRunAtOf(
	graph: GraphState,
	state: InstanceState | null,
): string | undefined {
	return (
		graph.lastRunAt ??
		state?.runs?.find((run) => run.graphId === graph.graph_id)?.startedAt
	);
}

/** The recording line's end while no hooked app runs (T116a): the app's row says it. */
const NO_HOOKED_APP = " (no hooked app running)";

/** How long a server not answering on its own URL is said to be restarting, before "not back". */
const RESTART_MS = 60_000;

/**
 * A server not answering on its own URL, said calmly where its language stands (T50): "restarting…", then "not back";
 * any other state on a line of its own.
 */
function restartOf(server: AgentServerState, now: number) {
	if (server.state !== "reloading" && server.state !== "cant-reach")
		return undefined;
	const since = Math.min(
		...server.graphs.flatMap(({ since }) => (since ? [Date.parse(since)] : [])),
	);
	return Number.isFinite(since) && now - since < RESTART_MS
		? { words: "restarting…", dot: "restarting" }
		: { words: "not back", dot: "dot some-down" };
}

function Server(props: { server: AgentServerState; rail: RailProps }) {
	const { server, rail } = props;
	// T126: the CLI's own words of this server, when the bench gives them: the page words none of its own
	const status = rail.state?.status;
	// the app is no server: gone, it is what the recording line says of it, never restarting (T126 V2-2)
	const said = isAppServer(server)
		? status && {
				state: status.recording.endsWith(NO_HOOKED_APP)
					? NO_HOOKED_APP.slice(2, -1)
					: "up",
			}
		: status?.servers[server.url];
	const ownRestart = restartOf(server, useNow(5_000));
	const restart = said ? undefined : ownRestart;
	// active needs no word under the row, unless its hook is an older build's: its restart line is said (V3-9)
	const capture = said
		? said.capture?.startsWith("capture active") &&
			!said.capture.includes(OLDER_HOOK_WORDS)
			? undefined
			: said.capture
		: isAppServer(server) || server.capture === "active"
			? undefined
			: captureStatusWordsOf(server);
	const facts = serverFacts(
		server,
		isAppServer(server) ? undefined : said?.capture,
	).join(" · ");
	// the server's facts reached by the keyboard too, in the tip the criteria's names have (D1-3)
	const { reached, tip } = useKeyboardTip(facts);
	return (
		<section data-testid="sidebar-server">
			<div
				className="srv"
				data-component="server-row"
				title={facts}
				{...reached}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a row whose detail the keyboard reaches
				tabIndex={0}
			>
				{restart?.dot === "restarting" ? (
					<Pulse waits beat={0} title="restarting on its own URL" />
				) : (
					<span className={restart?.dot ?? (server.up ? "dot" : "dot off")} />
				)}
				<span className="srv-url">
					{isAppServer(server)
						? "the app"
						: server.url.replace(/^https?:\/\//, "")}
				</span>
				<span
					className={restart ? "srv-lang srv-restart" : "srv-lang"}
					{...(restart ? { "data-component": "server-restart" } : {})}
				>
					{restart?.words ?? server.language}
				</span>
				{tip}
			</div>
			{capture && (
				<div
					className="sst"
					data-testid="server-capture"
					data-component="capture-status"
				>
					{capture}
				</div>
			)}
			{said && said.state !== "up" ? (
				<div className="sst warn" data-testid="server-state">
					{said.state}
				</div>
			) : (
				server.state &&
				server.state !== "up" &&
				!restart && (
					<div className="sst warn" data-testid="server-state">
						{stateWords(server.state, server.url)}
					</div>
				)
			)}
			{said?.notServed && (
				<div
					className="sst"
					data-testid="server-not-served"
					data-component="server-not-served"
				>
					{said.notServed}
				</div>
			)}
			{/* IS-3: a server down, what it served when last seen, as bare gbench says it */}
			{said?.lastSeen && (
				<div
					className="sst"
					data-testid="server-last-seen"
					data-component="server-last-seen"
				>
					{said.lastSeen}
				</div>
			)}
			<Graphs graphs={server.graphs} rail={rail} />
		</section>
	);
}

/** A server in full, as its tooltip says it. */
const serverFacts = (
	server: AgentServerState,
	saidCapture?: string,
): string[] =>
	[
		isAppServer(server) ? "the app" : server.url,
		server.language,
		// V2-3: the CLI's words when the bench gives them, as the row says them
		isAppServer(server)
			? ""
			: (saidCapture ?? captureStatusWordsOf(server) ?? ""),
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

/** Each checkout's server: its branch, its port, its state when it is not up. */
function CheckoutServers(props: { servers: AgentServerState[] }) {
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

/** A graph's name, whole: a long one breaks only after an underscore, never inside a word (T127 round 2, V2-12). */
function GraphName(props: { name: string }) {
	return (
		<span className="gname" title={props.name}>
			<UnderscoreBreaks name={props.name} />
		</span>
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
	const markWords =
		mark &&
		graphMarkWordsOf(
			mark,
			graph,
			notServedGraphsOf(rail.state),
			rail.markCauses[graph.graph_id],
		);
	const agentHere =
		rail.agentAt &&
		isGraphPlace(rail.agentAt) &&
		rail.agentAt.graphId === graph.graph_id;
	// doc 1374: the live pulse beside a graph recording a run now; else when it last ran, its count in the tooltip
	const isRecordingRun = liveRunsOf(rail.state?.runs ?? []).some(
		(run) => run.graphId === graph.graph_id,
	);
	const lastRunAt = lastRunAtOf(graph, rail.state);
	const nowMs = useNow(5_000);
	const runsSaid =
		graph.runCount === undefined ? undefined : runCountWordsOf(graph);
	return (
		<button
			type="button"
			className={`g${graph.graph_id === rail.shownGraph ? " on" : ""}${graph.state && graph.state !== "up" ? " dim" : ""}`}
			data-testid={`sidebar-graph-${graph.graph_id}`}
			data-component="graph-row"
			title={[
				isRecordingRun
					? `${graph.name} is recording a run now`
					: lastRunAt &&
						`${graph.name}: last run ${agoWordsOf(nowMs - Date.parse(lastRunAt))}`,
				runsSaid,
				props.title,
			]
				.filter(Boolean)
				.join("\n")}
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
			{/* down says itself by the red dot, not attached by the line over it; the rarer states keep their word */}
			{graph.state &&
				!["up", "cant-reach", "not-attached"].includes(graph.state) && (
					<span className="gstate">{graphStateShort[graph.state]}</span>
				)}
			{isRecordingRun ? (
				<Live title={`${graph.name} is recording a run now`} />
			) : (
				lastRunAt && (
					<span className="c" data-testid="graph-last-run" title={runsSaid}>
						{agoWordsOf(nowMs - Date.parse(lastRunAt))}
					</span>
				)
			)}
		</button>
	);
}

/** All up, or how many are not. */
function ServersSummary(props: {
	servers: AgentServerState[];
	app?: boolean;
	status?: CliStatus;
}) {
	const total = props.servers.length;
	const notUp = props.servers.filter(
		(server) => (server.state ?? (server.up ? "up" : "cant-reach")) !== "up",
	).length;
	// T126: an app project says the CLI's own lines: its runs and whether the store is captured
	// only while no server of the project's own is shown (as the brief: with one attached, it says the server)
	const appSaid = props.servers.every(isAppServer)
		? props.status?.appProject
		: undefined;
	if (appSaid && props.status)
		return (
			<span
				className="srvsum"
				title={`${appSaid}\n${props.status.storeCapture}`}
				data-testid="app-project-status"
			>
				<i
					className={
						props.status.storeCapture.startsWith("store capture: on")
							? "dot"
							: "dot off"
					}
				/>
				<span>
					{appSaid} · {props.status.storeCapture}
				</span>
			</span>
		);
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
