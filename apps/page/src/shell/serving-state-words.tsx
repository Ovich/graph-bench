// A server's or a graph's state in words (see-graph#D12), as the sidebar and the graph's banner say it.
import type { GraphServingState } from "@graph-bench/contracts";
import type { ReactNode } from "react";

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
