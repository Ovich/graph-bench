// The instance's one watch (plan D12, D39): every second, per attached server, `Discovery.check`, then, when it is up, `Runs.observe` (D19).
import {
	ATTACH_EVERY_TICKS,
	Discovery,
	SERVER_WATCH_EVERY_MS,
} from "../discovery";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { START_ATTACH_BOUND_MS } from "./consts";

type InstanceContext = VerbContext<Records>;

import { Recording } from "../recording";
import { Runs } from "../runs";

interface ServerWatch {
	stop(): void;
	/**
	 * Settles once the start attach and the first checks are done, or at its bound: the verb that started the instance waits on it, so the
	 * attach's rows come before that verb's row and Activity reads them as its one line (experience-fixes#D16, w3-R18).
	 */
	startAttached: Promise<void>;
}

/**
 * Starts one checkout's watch; while nothing is attached, looks every few ticks for the checkout's own server, then at
 * `127.0.0.1:2024` and `[::1]:2024`, each attached when it answers (graph-bench-connect#D2); each up check is told to `on.serverAnswered` (the instance's lifetime, #D20).
 */
export function startServerWatch(
	context: InstanceContext,
	on: { serverAnswered(): void } = { serverAnswered: () => undefined },
	options: {
		/** Whether a server is attached by itself. */
		attaches: boolean;
		/** Whether one at a default address may be, asked each time. */
		defaults(): boolean;
		/** The checkout's first watch in this instance: its runs left running are joined again. */
		isFirst: boolean;
	} = { attaches: true, defaults: () => true, isFirst: true },
): ServerWatch {
	const discovery = Discovery.open(context.records, context);
	const checking = new Set<string>();
	let attaching: Promise<unknown> | undefined;
	const attachWhenNothingAttached = () => {
		if (attaching || !options.attaches || !discovery.isEmpty())
			return attaching;
		attaching = discovery
			.attachFound(options.defaults())
			.catch(() => undefined)
			.finally(() => {
				attaching = undefined;
			});
		return attaching;
	};
	if (options.isFirst) Runs.rejoinRunning(context);
	// recording#D5: the capture hook's flag follows the records' switch from the instance's start
	Recording.syncFlag(context.records);
	const checkEach = () =>
		discovery.serverUrls().map((url) => {
			if (checking.has(url)) return undefined;
			checking.add(url);
			const check = discovery.check(url);
			check
				.then((reachability) => {
					// a miss still counted up (hysteresis) is no answer
					if (reachability.kind !== "up" || reachability.misses) return;
					on.serverAnswered();
					return Runs.observe(context, url);
				})
				.catch(() => undefined)
				.finally(() => checking.delete(url));
			return check;
		});
	// what the records last knew of a server is not the present: each is asked before the first verb reads it
	const startAttached = Promise.race([
		Promise.allSettled([attachWhenNothingAttached(), ...checkEach()]),
		Bun.sleep(START_ATTACH_BOUND_MS),
	]).then(() => undefined);
	let ticks = 0;
	const timer = setInterval(() => {
		if (++ticks % ATTACH_EVERY_TICKS === 0) attachWhenNothingAttached();
		Recording.stopWhenItsRecordIsGone(context, Runs.cutRecording);
		checkEach();
	}, SERVER_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), startAttached };
}
