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
} from "@graph-bench/contracts";
import { isLabPlace, type PageAddress } from "../attention";
import { SpendingCapLine } from "../cost";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { RecordBar } from "../recording";
import { graphsOnce, graphsShown } from "./graphs-once";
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
	"needs-credentials": "credentials",
	gone: "gone",
	"not-attached": "not attached",
};

const GRAPH_MARK_WORDS: Record<GraphMark, string> = {
	down: "failed",
	interrupted: "waiting",
	running: "running",
	new: "new",
};

/** The graphs the CLI says its servers do not serve now, from each server's `not served now: a, b (<url>)` line. */
function notServedGraphsOf(state: InstanceState | null): Set<string> {
	return new Set(
		Object.values(state?.status?.servers ?? {}).flatMap(
			({ notServed }) =>
				/^not served now: (.*) \(/.exec(notServed ?? "")?.[1]?.split(", ") ??
				[],
		),
	);
}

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
	marks: Record<string, GraphMark>;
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
	const notAttached = props.state?.notAttached ?? [];
	// the narrow rail has one icon for every graph: it wears the strongest of their marks
	const graphMarks = graphsShown(props.state).flatMap((graph) => {
		const mark = props.marks[graph.graph_id];
		return mark && mark !== "new" ? [{ name: graph.name, mark }] : [];
	});
	// T126 V2-17: a graph its server does not serve now is said so, in the CLI's words, never "failed"
	const notServed = notServedGraphsOf(props.state);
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
			{reading ? (
				<i className="rail-sk" />
			) : (
				<SpendingCapLine spending={props.state?.spending} />
			)}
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
								`${each.name}: ${notServed.has(each.name) ? "not served now" : GRAPH_MARK_WORDS[each.mark]}`,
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
					{reading && <GraphsReading />}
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
						servers.map((server) => (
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
				{reading ? (
					<span className="srvsum" data-testid="rail-reading">
						Reading the bench…
					</span>
				) : (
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

/** The graphs before the bench's first answer: lines where they will be, never "no graph attached yet". */
function GraphsReading() {
	return (
		<div
			className="rail-reading"
			data-component="GraphsReading"
			role="status"
			aria-label="reading the graphs"
		>
			<i className="rail-sk" />
			<i className="rail-sk" />
			<i className="rail-sk" />
		</div>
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
		? { words: "restarting…", dot: "dot restarting" }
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
	const capture = said
		? said.capture?.startsWith("capture active")
			? undefined
			: said.capture
		: isAppServer(server) || server.capture === "active"
			? undefined
			: captureStatusWordsOf(server);
	return (
		<section data-testid="sidebar-server">
			<div
				className="srv"
				data-component="server-row"
				title={serverFacts(server).join(" · ")}
			>
				<span className={restart?.dot ?? (server.up ? "dot" : "dot off")} />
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
				<div className="sst" data-testid="server-not-served">
					{said.notServed}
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
	const shared = sharedEndsOf(graphs.map((graph) => graph.name));
	const row = (graph: GraphState) => (
		<GraphRow
			key={graph.graph_id}
			graph={graph}
			rail={rail}
			shared={shared}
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

/** How many of a long name's last characters stay in sight when it shares no start and end with its neighbours (V2-2). */
const NAME_END = 8;

/** Where a name's words part: a cut between two never splits one. */
const WORD_EDGE = /[_\-.]/;

/** What the names of one list start and end with alike, cut at a word's edge: the part between tells them apart (V2-12). */
function sharedEndsOf(names: string[]): { start: number; end: number } {
	if (names.length < 2) return { start: 0, end: 0 };
	const [first = "", ...rest] = names;
	let start = 0;
	while (
		start < first.length &&
		rest.every((name) => name[start] === first[start])
	)
		start++;
	let end = 0;
	while (
		end < first.length - start &&
		rest.every(
			(name) =>
				end < name.length - start && name.at(-1 - end) === first.at(-1 - end),
		)
	)
		end++;
	// back to the nearest word edge, the edge itself kept with the shared part
	while (start > 0 && !WORD_EDGE.test(first[start - 1] ?? "")) start--;
	while (end > 0 && !WORD_EDGE.test(first.at(-end) ?? "")) end--;
	return { start, end };
}

/** A long name in three: its shared start, cut first; the part that tells it from its neighbours, always whole; its end. */
function namePartsOf(name: string, shared: { start: number; end: number }) {
	const differs = name.slice(shared.start, name.length - shared.end);
	return differs && shared.start + shared.end > 0
		? {
				head: name.slice(0, shared.start),
				keep: differs,
				tail: name.slice(name.length - shared.end),
			}
		: { head: name.slice(0, -NAME_END), keep: name.slice(-NAME_END), tail: "" };
}

/** A graph's name, cut where its neighbours' are alike when it must be; whole in its title. */
function GraphName(props: {
	name: string;
	shared: { start: number; end: number };
}) {
	const { name } = props;
	if (name.length <= 2 * NAME_END)
		return (
			<span className="gname" title={name}>
				{name}
			</span>
		);
	const { head, keep, tail } = namePartsOf(name, props.shared);
	return (
		<span className="gname cut" title={name}>
			{head && <span className="ghead">{head}</span>}
			<span className="gkeep">{keep}</span>
			{tail && <span className="gtail">{tail}</span>}
		</span>
	);
}

function GraphRow(props: {
	graph: GraphState;
	rail: RailProps;
	shared: { start: number; end: number };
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
			<GraphName name={graph.name} shared={props.shared} />
			{agentHere && (
				<Pulse beat={rail.beat} off={rail.disconnected} title={AGENT_HERE} />
			)}
			{/* down says itself by the red dot, not attached by the line over it; the rarer states keep their word */}
			{graph.state &&
				!["up", "cant-reach", "not-attached"].includes(graph.state) && (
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
	const appSaid = props.status?.appProject;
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
