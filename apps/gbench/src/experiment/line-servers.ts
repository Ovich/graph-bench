// What a line of replays knows of its versions' servers: where each serves now, a check having perhaps started one anew,
// and how many times one was started in a row, a line stopped once restarts only reload its graphs (C3-3).
import { EXIT } from "@graph-bench/contracts";
import type { ReplayTarget } from "../replay";
import { Versions } from "../versions";
import { Stopped } from "./stopped";

/**
 * A version's targets on the server its latest check found: a check may start the server anew, on another port (its
 * copied files changed meanwhile), and a replay sent to the port before meets nothing.
 */
export function onServerNow<Each extends { version: string }>(
	targets: Map<string, ReplayTarget>,
	toSend: readonly Each[],
	keyOf: (each: Each) => string,
	version: string,
	now: ReplayTarget,
): void {
	for (const each of toSend.filter((one) => one.version === version)) {
		const target = targets.get(keyOf(each));
		// a stand-in's targets may hold no connection
		if (target && target.connection?.url !== now.connection?.url)
			targets.set(keyOf(each), {
				...target,
				served: now.served,
				connection: now.connection,
			});
	}
}

/** Restarts of one version's server in a line before it stops: one that never stays up only reloads its graphs. */
const RESTARTS_MOST = 2;
/** The server log's last lines a stopped line shows. */
const LOG_TAIL_SHOWN = 10;

/** The servers a line's checks started: the version started last, and how many times in a row. */
export class ServerStarts {
	private version = "";
	private inARow = 0;

	/**
	 * A check's server counted when it was started, not reused: started again past `RESTARTS_MOST` times in a row, the line
	 * stops, exit 4, naming that server's own log and its last lines. Versions sharing the bench's one worktree stop each
	 * other's servers: those starts are no restarts.
	 */
	count(version: string, { served }: ReplayTarget): void {
		if (served?.reused !== false) return;
		this.inARow = this.version === version ? this.inARow + 1 : 1;
		this.version = version;
		if (this.inARow <= RESTARTS_MOST) return;
		const { log } = served;
		throw new Stopped(
			[
				`${version}'s server was started ${this.inARow} times in this line and never kept for a replay; nothing more is sent${log ? `; its log: ${log}` : ""}`,
				...(log
					? Versions.logTailOf(log, LOG_TAIL_SHOWN).map((line) => `  ${line}`)
					: []),
			].join("\n"),
			["gbench show"],
			EXIT.noProgress,
		);
	}
}
