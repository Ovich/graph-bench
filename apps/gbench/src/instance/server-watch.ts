// The instance's one watch (plan D12, D39): every second, per attached server, `Discovery.check`, then, when it is up, `Runs.observe` (D19).
import { DEFAULT_SERVER, Discovery, SERVER_WATCH_EVERY_MS } from "../discovery";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

type InstanceContext = VerbContext<Records>;

import { Runs } from "../runs";

interface ServerWatch {
	stop(): void;
}

/** Starts the watch; at the start, while nothing is attached, tries `localhost:2024` once (D40 (4)). */
export function startServerWatch(context: InstanceContext): ServerWatch {
	const discovery = Discovery.open(context.records, context);
	const checking = new Set<string>();
	if (discovery.isEmpty())
		void discovery.attach(DEFAULT_SERVER).catch(() => undefined);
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
	return { stop: () => clearInterval(timer) };
}
