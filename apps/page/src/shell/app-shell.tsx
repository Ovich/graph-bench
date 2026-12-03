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
			<div className="xnav">
				Experiments <span className="c">0</span>
			</div>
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
			<b>No graph attached yet.</b> The bench never starts your server: run it
			your own way, then check it answers.
			<br />
			<br />
			<span className="mono cmd">
				gbench doctor --url http://localhost:2024
			</span>
		</div>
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
