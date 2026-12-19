// The instance's one watch (plan D12, D39): every second, per attached server, `Discovery.check`, then, when it is up, `Runs.observe` (D19).
import { Discovery, SERVER_WATCH_EVERY_MS } from "../discovery";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { START_ATTACH_BOUND_MS } from "./consts";

type InstanceContext = VerbContext<Records>;

import { Recording } from "../recording";
import { Runs } from "../runs";

interface ServerWatch {
	stop(): void;
	/**
	 * Settles once the start attach is done, or at its bound: the verb that started the instance waits on it, so the
	 * attach's rows come before that verb's row and Activity reads them as its one line (experience-fixes#D16, w3-R18).
	 */
	startAttached: Promise<void>;
}

/**
 * Starts one checkout's watch; every tick while nothing is attached, tries `127.0.0.1:2024` and `[::1]:2024`, each attached when it answers
 * (graph-bench-connect#D2); each up check is told to `on.serverAnswered` (the instance's lifetime, #D20).
 */
export function startServerWatch(
	context: InstanceContext,
	on: { serverAnswered(): void } = { serverAnswered: () => undefined },
	options: {
		/** Whether a default server may be attached by itself, asked each time. */
		attach(): boolean;
		/** The checkout's first watch in this instance: its runs left running are joined again. */
		isFirst: boolean;
	} = { attach: () => true, isFirst: true },
): ServerWatch {
	const discovery = Discovery.open(context.records, context);
	const checking = new Set<string>();
	let defaultAttach: Promise<void> | undefined;
	const attachDefaultWhenNothingAttached = () => {
		if (defaultAttach || !discovery.isEmpty() || !options.attach())
			return defaultAttach;
		defaultAttach = discovery
			.attachDefaultServers()
			.then(
				() => undefined,
				() => undefined,
			)
			.finally(() => {
				defaultAttach = undefined;
			});
		return defaultAttach;
	};
	const attaching = attachDefaultWhenNothingAttached() ?? Promise.resolve();
	const startAttached = Promise.race([
		attaching,
		new Promise<void>((done) => setTimeout(done, START_ATTACH_BOUND_MS)),
	]);
	if (options.isFirst) Runs.rejoinRunning(context);
	// recording#D5: the capture hook's flag follows the records' switch from the instance's start
	Recording.syncFlag(context.records);
	const tick = () => {
		attachDefaultWhenNothingAttached();
		for (const url of discovery.serverUrls()) {
			if (checking.has(url)) continue;
			checking.add(url);
			discovery
				.check(url)
				.then((reachability) => {
					// a miss still counted up (hysteresis) is no answer
					if (reachability.kind !== "up" || reachability.misses) return;
					on.serverAnswered();
					return Runs.observe(context, url);
				})
				.catch(() => undefined)
				.finally(() => checking.delete(url));
		}
	};
	const timer = setInterval(tick, SERVER_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), startAttached };
}
