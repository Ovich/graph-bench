// The page's empty state while nothing is attached (graph-bench-connect#D15, #D24): the project's start command
// from the read API's `langgraphConfig`; none found is an app project, whose runs come from its captured calls (app-project#1261).
import type { LanggraphConfigState } from "@graph-bench/contracts";

export function NoGraphYet(props: {
	langgraphConfig: LanggraphConfigState | null | undefined;
}) {
	const config = props.langgraphConfig;
	// app-project#1261: no langgraph.json in the folder or above it is an app project: nothing to attach
	if (config === null)
		return (
			<div
				className="empty"
				data-testid="empty-state"
				data-component="no-graph-yet"
			>
				App project: runs appear here as the app makes model calls while
				recording is on.
			</div>
		);
	return (
		<div
			className="empty"
			data-testid="empty-state"
			data-component="no-graph-yet"
		>
			No graph attached yet. The bench never starts your server: run it your own
			way; it attaches by itself once{" "}
			<span className="mono">localhost:2024</span> answers.
			<br />
			<br />
			{/* undefined: the state not read yet, so neither the command nor "none found" */}
			{config && (
				<>
					<span className="mono">{config.configFile}</span> ({config.language})
					{config.graphs.length > 0 ? `: ${config.graphs.join(", ")}` : ""}.
					Serve it in its own terminal:
					<br />
					<span
						className="m mono"
						data-testid="start-command"
						data-component="start-command"
					>
						{config.startCommand}
					</span>
				</>
			)}
			<br />
			<br />A server elsewhere is attached by your agent, with its URL.
		</div>
	);
}
