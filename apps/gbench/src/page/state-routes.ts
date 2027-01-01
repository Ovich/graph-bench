// The page's poll: what the bench is now, as the machinery keeps it (`now.bench`), and what the records say.
import type { InstanceState } from "@graph-bench/contracts";
import { readSpendAhead } from "../cost/reading";
import { START_ATTACH_BOUND_MS } from "../instance/reading";
import { GBENCH_VERSION } from "../lib/version";
import { workSlices } from "../lib/work-slices";
import type { AskedOf } from "./answered-here";
import type { PageAnswers } from "./answers";
import { recordedStateOf } from "./recorded-state";

const LOOKED_FOR_EVERY_MS = 50;

export function stateRoutes(
	{ records, forPage }: PageAnswers,
	{ bench: { startedAt } }: Pick<AskedOf, "bench">,
) {
	/** A bench that has just started asks its servers first: until then their states are the last one's. */
	const isBenchThere = async (): Promise<boolean> => {
		const until = performance.now() + START_ATTACH_BOUND_MS;
		while (!records.now.bench()) {
			if (performance.now() > until) return false;
			await Bun.sleep(LOOKED_FOR_EVERY_MS);
		}
		return true;
	};
	const stateNow = (port: number): InstanceState | undefined => {
		const bench = records.now.bench();
		if (!bench) return undefined;
		const { folder: _, ...said } = bench;
		return {
			...said,
			...recordedStateOf(records),
			instance: {
				port,
				startedAt,
				version: GBENCH_VERSION,
				...(process.env.GBENCH_BUILD
					? { build: process.env.GBENCH_BUILD }
					: {}),
			},
		};
	};
	const starting = () =>
		new Response("the bench is starting: asked again, soon", {
			status: 503,
			headers: { "retry-after": "1" },
		});
	return {
		"/api/state": (request: Request, server: Bun.Server<undefined>) =>
			forPage(async () => {
				if (!(await isBenchThere())) return starting();
				// read from the checkout the bench has just named
				return forPage(async () => {
					await readSpendAhead(records, workSlices());
					const state = stateNow(server.port as number);
					return state ? Response.json(state) : starting();
				})(request, server);
			})(request, server),
	};
}
