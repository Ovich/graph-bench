// The rail: what does not change with the run. The project, the Runs entry and the switch that records them, the
// Experiments and Call labs entries, the servers. Below 1024 px it narrows to its icons; nothing in it goes away.
import {
	type ActivityMark,
	type AgentServerState,
	type CliStatus,
	type InstanceState,
	isAppServer,
} from "@graph-bench/contracts";
import { isLabPlace, type PageAddress } from "../attention";
import { countOf } from "../lib/amount-words";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { isRunning } from "../lib/server-running";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { RecorderErrors } from "../recording";
import {
	graphMarkOf,
	graphMarkWordsOf,
	notServedGraphsOf,
} from "./graph-mark-words";
import { graphsShown } from "./graphs-once";
import {
	CallLabsIcon,
	ExperimentsIcon,
	FeedbackIcon,
	ProjectsIcon,
	RunsIcon,
} from "./icons";
import { factsOf, SERVING_WORD, SourcesLine } from "./sources-line";
import { FOLD_RAIL_KEY } from "./use-rail-folded";

const AGENT_HERE = "your agent's newest act was here";

export function Rail(props: {
	state: InstanceState | null;
	disconnected: boolean;
	theme: string;
	onToggleTheme: () => void;
	folded: boolean;
	onFold: () => void;
	/** The Runs page is shown. */
	onRunsShown: boolean;
	onRuns: () => void;
	/** The Experiments screen is shown. */
	onLabs: boolean;
	onExperiments: () => void;
	/** The call labs are shown (node-replay T11: the scratch pad, browsable again). */
	onCallLabsShown: boolean;
	onCallLabs: () => void;
	/** Agent feedback is shown. */
	onFeedbackShown: boolean;
	onFeedback: () => void;
	/** What Activity marks on the graphs. */
	marks: Record<string, ActivityMark>;
	/** Where the agent's newest act was, and a ring for each act the page learns of. */
	agentAt?: PageAddress;
	beat: number;
}) {
	/** Nothing read of the bench yet: no budget or server is claimed before its answer (V2-10). */
	const reading = props.state === null;
	const pulse = (
		<Pulse beat={props.beat} off={props.disconnected} title={AGENT_HERE} />
	);
	const onExperiments = props.agentAt && isLabPlace(props.agentAt);
	const servers = props.state?.servers ?? [];
	// several checkouts: the graphs are the project's, listed once, and each server is a checkout's
	const isShared = servers.some((server) => server.checkout);
	// the narrow rail has one icon for every run: it wears the strongest of the graphs' marks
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
					<span className="menu-name">
						<UnderscoreBreaks name={props.state?.project.name ?? ""} />
					</span>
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
				className={props.onRunsShown ? "rail-x on" : "rail-x"}
				title={[
					"Runs",
					...graphMarks.map(
						(each) =>
							`${each.graph.name}: ${graphMarkWordsOf(each.mark, each.graph, notServed)}`,
					),
				].join("\n")}
				data-testid="runs-entry"
				data-component="runs-nav"
				onClick={props.onRuns}
			>
				<RunsIcon />
				<span className="rail-words">Runs</span>
				{props.agentAt && !onExperiments && pulse}
				{strongest && <i className={`rail-flag gmark ${strongest}`} />}
			</button>
			<RecorderErrors recording={props.state?.recording} />
			{!reading &&
				servers.length + (props.state?.notAttached ?? []).length === 0 &&
				props.state?.langgraphConfig !== null && (
					<div className="empty2" data-testid="sidebar-no-graph">
						no graph attached yet
					</div>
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
				title="Call labs: see exactly what the model saw, and run it again"
				data-testid="call-labs-entry"
				onClick={props.onCallLabs}
			>
				<CallLabsIcon />
				<span className="rail-words">Call labs</span>
			</button>
			<span className="grow" />
			{isShared && (
				<CheckoutServers servers={servers} status={props.state?.status} />
			)}
			<button
				type="button"
				className={
					props.onFeedbackShown ? "rail-x rail-about on" : "rail-x rail-about"
				}
				title="Agent feedback: what agents noted about graph-bench itself"
				data-testid="feedback-entry"
				data-component="FeedbackNav"
				onClick={props.onFeedback}
			>
				<FeedbackIcon />
				<span className="rail-words">Agent feedback</span>
				{props.state?.feedback && (
					<span
						className="c"
						data-testid="feedback-count"
						title={countOf(props.state.feedback.open, "open note")}
					>
						{props.state.feedback.open}
					</span>
				)}
			</button>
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
					<i className={isRunning(server) ? "dot" : "dot off"} />
					<span className="rail-v-name menu-name">{server.checkout?.name}</span>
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
