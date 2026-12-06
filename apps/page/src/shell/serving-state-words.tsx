// A server's or a graph's state in words (see-graph#D12), as the sidebar and the graph's banner say it.
import type { GraphServingState } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { localTimeOf } from "../lib/local-time";

export function stateWords(state: GraphServingState, url: string): ReactNode {
	switch (state) {
		case "up":
			return "up";
		case "reloading":
			return "reloading";
		case "cant-reach":
			return `can't reach ${url}: stopped, moved, or a graph failed to import`;
		case "unhealthy":
			// As the CLI says it (v2-F8).
			return "unhealthy: /ok fails (a server restarted on Windows may answer through a stale worker; restart it)";
		case "needs-credentials":
			// Names and commands whole, in mono (v2-F17).
			return (
				<>
					needs credentials: set{" "}
					<code className="whole">GBENCH_ATTACH_AUTHORIZATION</code>, then{" "}
					<code className="whole">gbench --stop</code> and{" "}
					<code className="whole">gbench</code>
				</>
			);
		case "gone":
			return `not served by ${url} any more`;
	}
}

/** The banner a graph's state puts over its screen, as the prototype words it (one-design v2-F4, F5): its text, and whether it is an error. */
export function graphBannerOf(graph: {
	graphId: string;
	state: GraphServingState;
	url: string;
	since?: string;
}): { words: ReactNode; isError: boolean } {
	switch (graph.state) {
		case "cant-reach":
			return {
				isError: true,
				words: (
					<>
						{graph.url} can't be reached
						{graph.since ? ` since ${localTimeOf(graph.since)}` : ""} · what you
						see is the history the bench stored · when it is back on another
						URL: <b>gbench attach &lt;url&gt;</b>
					</>
				),
			};
		case "gone":
			return {
				isError: false,
				words: (
					<>
						<b>{graph.graphId}</b> is no longer served at its URL · its history
						is kept ·{" "}
						<code className="whole">gbench doctor --url {graph.url}</code>
					</>
				),
			};
		default:
			return { isError: false, words: stateWords(graph.state, graph.url) };
	}
}
