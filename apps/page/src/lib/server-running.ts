// Whether what gives the runs runs now, one rule for every place that says so.
import { type AgentServerState, isAppServer } from "@graph-bench/contracts";

/** A server that answers; the app's own entry, up as long as it has runs, only while a hooked process of its checkout runs. */
export const isRunning = (
	server: Pick<AgentServerState, "url" | "up" | "isAppRunning">,
): boolean =>
	server.up && (!isAppServer(server) || server.isAppRunning === true);

/** The project's app runs, in one checkout at least. */
export const isAppUp = (servers: readonly AgentServerState[] = []): boolean =>
	servers.some((server) => isAppServer(server) && isRunning(server));

/** Up without the hook: a run made there keeps neither its calls nor its store. */
export const isUnhooked = (
	server: Pick<AgentServerState, "url" | "capture">,
): boolean =>
	!isAppServer(server) &&
	(server.capture === "off" || server.capture === "not-loaded");
