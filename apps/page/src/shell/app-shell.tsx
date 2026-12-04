import type { InstanceState } from "@graph-bench/contracts";
import { useThemeToggle } from "../theme";
import { useBenchConnection } from "./use-bench-connection";
import "./app-shell.css";

/** The page's frame as the prototype v16 draws it: top bar, sidebar, content, Activity line (grounding#D20). */
export function AppShell() {
	const { lastState, disconnected } = useBenchConnection();
	const { theme, toggleTheme } = useThemeToggle();
	return (
		<div className="app" data-testid="app-shell">
			<TopBar state={lastState} theme={theme} onToggleTheme={toggleTheme} />
			<Sidebar state={lastState} />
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
				<NoGraphYet />
			</main>
			<ActivityLine />
		</div>
	);
}

function TopBar(props: {
	state: InstanceState | null;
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
			<div
				className="addr"
				title="the canonical address, to paste to the agent"
			>
				<span className="f">gbench://</span>
				<b>{projectName.toLowerCase()}</b>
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

function Sidebar(props: { state: InstanceState | null }) {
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
				<div key={server.url}>
					<div className="srv">
						<span className={server.up ? "dot" : "dot off"} />
						{server.url} · {server.language}
					</div>
					{server.graphs.map((graph) => (
						<div className="g" key={graph.graph_id}>
							{graph.name}
						</div>
					))}
				</div>
			))}
			<div className="sbstat" data-testid="sources-line">
				<span title="the Agent Servers, by URL, as Studio connects">
					<i className={servers.length ? "dot" : "dot off"} />
					{servers.length ? "servers" : "no server attached"}
				</span>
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

function ActivityLine() {
	return (
		<footer className="con">
			<div className="ch">
				<b>Activity</b>
				<span className="lastcmd" />
			</div>
		</footer>
	);
}
