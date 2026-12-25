// What a graph says of itself on hover, wherever it is listed.
import { expect, test } from "bun:test";
import { localTimeOf } from "../lib/local-time";
import { graphFactsOf } from "./graphs-once";

test("a graph says how often it ran on its own and how often another graph called it, the more frequent first", () => {
	const factsOf = (
		name: string,
		runCount: number,
		nestedRunCounts?: Record<string, number>,
	) => graphFactsOf({ graph_id: name, name, runCount, nestedRunCounts });
	expect(factsOf("orders", 563)).toBe("orders: 563 runs");
	expect(factsOf("offer", 452, { orders: 452 })).toBe(
		"offer: 452 runs\ncalled by orders",
	);
	expect(factsOf("profile", 288, { orders: 280 })).toBe(
		"profile: 288 runs\n280 times called by orders, 8 on its own",
	);
	expect(factsOf("skills", 35, { orders: 13 })).toBe(
		"skills: 35 runs\n22 times on its own, 13 called by orders",
	);
});

test("several callers are each named; an app-captured graph says when the app's last capture of it was (L-7)", () => {
	expect(
		graphFactsOf({
			graph_id: "strategy",
			name: "strategy",
			runCount: 25,
			nestedRunCounts: { brief: 13, application: 12 },
		}),
	).toBe("strategy: 25 runs\n13 times called by brief, 12 by application");
	const at = "2026-12-23T10:42:52.000Z";
	expect(
		graphFactsOf({
			graph_id: "a",
			name: "a",
			runCount: 1,
			appRunCount: 1,
			lastRunAt: at,
		}),
	).toBe(`a: 1 run\nlast captured ${localTimeOf(at)}`);
});
