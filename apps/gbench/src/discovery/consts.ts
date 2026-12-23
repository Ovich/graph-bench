/** Refused for less than this since the last answer reads reloading; this long or more, can't reach (plan D12, PD75). */
export const CANT_REACH_AFTER_MS = 5_000;
/** Consecutive failed checks (a slow `/ok`, one refused connection) before an up server reads reloading or unhealthy. */
export const MISSES_BEFORE_DOWN = 3;
/**
 * The addresses tried while nothing is attached (D23, D40 (4)), each on its own (graph-bench-connect#D25): the JS CLI
 * binds `[::1]` while another server may hold `127.0.0.1`, and `localhost` reaches either.
 */
export const DEFAULT_SERVERS = ["127.0.0.1:2024", "[::1]:2024"] as const;
/** While nothing is attached, how often the watch looks for a server to attach. */
export const ATTACH_EVERY_TICKS = 3;
/** The longest the machine's process list is waited for: about 0.3 s on Windows, the first reading after a boot more. */
export const PROCESS_LIST_LIMIT_MS = 2_500;
/** The longest a brief waits for the servers it names; one without an answer by then is not up. */
export const BRIEF_CHECK_MS = 2_000;
/** The environment variable whose value is sent as `Authorization` to every attached server (D13). */
export const AUTH_ENV = "GBENCH_ATTACH_AUTHORIZATION";
/** The instance watch's period, per attached server (D12). */
export const SERVER_WATCH_EVERY_MS = 1_000;
/** The records' meta key of the last Activity seq the bare verb's brief covered (D23), and the most notices it lists. */
export const LAST_BRIEF_SEQ = "last_brief_seq";
export const BRIEF_NOTICES_MAX = 50;
/** The records' meta key of the last runs rowid the brief covered: the app's captured runs since it (L-e). */
export const LAST_BRIEF_RUN = "last_brief_run";
/** The most app runs the brief names before it counts the rest. */
export const BRIEF_APP_RUNS_NAMED = 5;
/** The most Activity rows a brief looks through for them, the newest. */
export const BRIEF_ROWS_MOST = 2_000;
/** How deep an input schema is followed to build an example (R18). */
export const SCHEMA_DEPTH_MOST = 8;
/** How many of a graph's newest runs are read for an input to reuse (D16). */
export const RECORDED_INPUTS_SCAN = 50;

/**
 * GBENCH_NO_DISCOVER: no server is looked for, the checkout's own processes nor a default address, so a test home never probes a graph server (port 2024)
 * unless one is attached by name.
 */
export function discoveryOff(
	env: Record<string, string | undefined> = process.env,
): boolean {
	return Boolean(env.GBENCH_NO_DISCOVER);
}
