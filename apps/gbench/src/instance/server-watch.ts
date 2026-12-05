// The instance's one watch (plan D12, D39): every second, per attached server, `Discovery.check`, then, when it is up, `Runs.observe` (D19).
import { DEFAULT_SERVER, Discovery, SERVER_WATCH_EVERY_MS } from "../discovery";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { START_ATTACH_BOUND_MS } from "./consts";

type InstanceContext = VerbContext<Records>;

import { Runs } from "../runs";

interface ServerWatch {
	stop(): void;
	/**
	 * Settles once the start attach is done, or at its bound: the verb that started the instance waits on it, so the
	 * attach's rows come before that verb's row and Activity reads them as its one line (experience-fixes#D16, w3-R18).
	 */
	startAttached: Promise<void>;
}

/** Starts the watch; at the start, while nothing is attached, tries `localhost:2024` once (D40 (4)). */
export function startServerWatch(context: InstanceContext): ServerWatch {
	const discovery = Discovery.open(context.records, context);
	const checking = new Set<string>();
	const attaching = discovery.isEmpty()
		? discovery.attach(DEFAULT_SERVER).then(
				() => undefined,
				() => undefined,
			)
		: Promise.resolve();
	const startAttached = Promise.race([
		attaching,
		new Promise<void>((done) => setTimeout(done, START_ATTACH_BOUND_MS)),
	]);
	Runs.rejoinRunning(context);
	const tick = () => {
		for (const url of discovery.serverUrls()) {
			if (checking.has(url)) continue;
			checking.add(url);
			discovery
				.check(url)
				.then((reachability) =>
					reachability.kind === "up" ? Runs.observe(context, url) : undefined,
				)
				.catch(() => undefined)
				.finally(() => checking.delete(url));
		}
	};
	const timer = setInterval(tick, SERVER_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), startAttached };
}
