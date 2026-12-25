// Whether what gives the runs runs now, one rule for every place that says so.
import {
	type AgentServerState,
	type CliStatus,
	isAppServer,
} from "@graph-bench/contracts";

/** The end of the CLI's recording line while the app doesn't run (T116a). */
const APP_NOT_RUNNING = "(no hooked app running)";

/** A server that answers; the app's own entry, up as long as it has runs, only while a hooked process of it runs. */
export const isRunning = (
	server: Pick<AgentServerState, "url" | "up">,
	status?: CliStatus,
): boolean =>
	server.up &&
	!(isAppServer(server) && status?.recording.endsWith(APP_NOT_RUNNING));
