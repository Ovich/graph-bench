// The page's empty state while nothing is attached (graph-bench-connect#D15, #D24): the project's start command
// from the read API's `langgraphConfig`, or where to read how to connect one (#D19).
import type { LanggraphConfigState } from "@graph-bench/contracts";

const CONNECT_GUIDE_URL =
	"https://github.com/Ovich/graph-bench#connect-your-project";

export function NoGraphYet(props: {
	langgraphConfig: LanggraphConfigState | null | undefined;
}) {
	const config = props.langgraphConfig;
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
			{config === undefined ? null : config ? (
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
			) : (
				<>
					No langgraph.json found in this folder or above it.{" "}
					<a href={CONNECT_GUIDE_URL} target="_blank" rel="noreferrer">
						Connect your project
					</a>
				</>
			)}
			<br />
			<br />A server elsewhere is attached with{" "}
			<span className="mono">gbench &lt;url&gt;</span>.
		</div>
	);
}
