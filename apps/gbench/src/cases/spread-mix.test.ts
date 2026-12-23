// PK-1: `at most` spreads over conversations before it takes a second of any, the verdict's unit being the conversation,
// in the client's shape: 25 conversations, 4 domains, uneven cases per conversation (synthetic).
import { expect, test } from "bun:test";
import type { PoolEntry } from "@graph-bench/contracts";
import { proposedMix } from "./proposed-mix";

const DOMAINS = ["hotel", "nurse", "it", "warehouse"];

/** The client's shape: conversation c holds 2 to 10 cases, oldest first, each tagged one of the 4 domains in turn. */
function clientPool(): {
	pool: PoolEntry[];
	conversationOf: (entry: PoolEntry) => string;
} {
	const conversationByCase = new Map<string, string>();
	const pool: PoolEntry[] = [];
	for (let conversation = 0; conversation < 25; conversation++)
		for (let turn = 0; turn < 2 + ((conversation * 7) % 9); turn++) {
			const name = `r${pool.length + 1}`;
			conversationByCase.set(name, `c${conversation}`);
			pool.push({
				case: name,
				graph: "profile_reading",
				origin: "app",
				tags: [`domain:${DOMAINS[(conversation + turn) % 4]}`],
				inputHash: name,
				snapshotHash: name,
			});
		}
	return {
		pool,
		conversationOf: (entry) => conversationByCase.get(entry.case) ?? entry.case,
	};
}

test("PK-1: balance domain, at most 36 of 25 conversations takes one of each before a second of any, the domains even", () => {
	const { pool, conversationOf } = clientPool();
	const byName = new Map(pool.map((entry) => [entry.case, entry]));
	const mix = proposedMix(
		pool,
		{ balance: "domain", atMost: 36 },
		conversationOf,
	);
	const conversations = Map.groupBy(mix.chosen, (name) =>
		conversationOf(byName.get(name) as PoolEntry),
	);
	expect(mix.chosen).toHaveLength(36);
	expect(conversations.size).toBe(25);
	expect(
		Math.max(...[...conversations.values()].map((held) => held.length)),
	).toBe(2);
	const byDomain = Map.groupBy(mix.chosen, (name) => byName.get(name)?.tags[0]);
	expect([...byDomain.values()].map((held) => held.length)).toEqual([
		9, 9, 9, 9,
	]);
});

test("PK-1: a cap below the conversations takes each at most once", () => {
	const { pool, conversationOf } = clientPool();
	const byName = new Map(pool.map((entry) => [entry.case, entry]));
	for (const pick of [{ balance: "domain", atMost: 13 }, { atMost: 13 }]) {
		const mix = proposedMix(pool, pick, conversationOf);
		expect(
			new Set(
				mix.chosen.map((name) => conversationOf(byName.get(name) as PoolEntry)),
			).size,
		).toBe(13);
	}
});
