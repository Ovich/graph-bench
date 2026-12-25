// What each reason a server did not answer means, said the same by attach, brief and doctor.
import type { Unreachable } from "@graph-bench/langgraph";

export const unreachableWords: Record<Unreachable["why"], string> = {
	refused:
		"can't reach: nothing answered (the server is not started, is reloading, or one of its graphs failed to import: see its console)",
	timeout:
		"something there accepts the connection but does not answer as an Agent Server",
	"not-agent-server":
		"answers, but is not an Agent Server (no LangGraph version in /info)",
	"scheme-mismatch":
		"can't reach on this scheme: the server answers on the other one (http or https); use that URL",
	unhealthy:
		"unhealthy: /ok fails (a server restarted on Windows may answer through a stale worker; restart it)",
};

/**
 * V9-2: the next line for a server that answers, but not as an Agent Server: something else holds its address, so the
 * fix is the Agent Server's own URL, or that address freed for it; never a start hint, which fits a silent one.
 */
export const notAgentServerNext = (url: string): string =>
	`something else answers at ${url}: attach your Agent Server's own URL (gbench attach <its url>), or free that address for your Agent Server`;

/** A server that does not answer now, as bare `gbench` says it: in its server line, in Activity and at the page's foot alike
 * (round 2). What is known and no guess at why: `gbench doctor` says what it can come of. */
export const notAnsweringWords = {
	reloading: "does not answer now",
	cantReach: (url: string) => `can't reach ${url}`,
};
