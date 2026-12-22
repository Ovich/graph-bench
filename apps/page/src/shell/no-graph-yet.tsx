// The page's empty state while nothing is attached (graph-bench-connect#D15, #D24): the project's start command
// from the read API's `langgraphConfig`; none found is an app project, whose runs come from its captured calls (app-project#1261).
import type { CliStatus, LanggraphConfigState } from "@graph-bench/contracts";

/** T126 V2-14: the CLI's own store capture line, under the empty state. */
function StoreCaptureSaid(props: { status?: CliStatus }) {
	return props.status ? (
		<p className="f" data-testid="empty-store-capture">
			{props.status.storeCapture}
		</p>
	) : null;
}

/** A command's words, each kept whole: a line breaks between them, never at a `-` inside one (T127, V2-22). */
const commandWordsOf = (command: string) =>
	command.split(" ").map((word, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a command's words are fixed in order
		<span key={at}>
			{at > 0 && " "}
			<span className="cmd-word">{word}</span>
		</span>
	));

export function NoGraphYet(props: {
	langgraphConfig: LanggraphConfigState | null | undefined;
	status?: CliStatus;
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
				{props.status?.appProject ?? "App project: no run yet."}
				<StoreCaptureSaid status={props.status} />
			</div>
		);
	return (
		<div
			className="empty"
			data-testid="empty-state"
			data-component="no-graph-yet"
		>
			No graph attached yet. The bench never starts your server: run it your own
			way; it attaches by itself once it answers.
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
						{commandWordsOf(config.startCommand)}
					</span>
				</>
			)}
			<br />
			<br />A server elsewhere is attached by your agent, with its URL.
			<StoreCaptureSaid status={props.status} />
		</div>
	);
}
