// The mix `start <file> --dry-run` proposes from a graph's pool (store-capture §3a): the entries every asked tag matches,
// even across the balance key's values seen, the oldest first, at most as many as asked; what the mix lacks is said
// (`0 of 8 with stage:full`). Stale entries are never in it.
import type { PoolEntry, PoolPick, ProposedMix } from "@graph-bench/contracts";
import { plural } from "../lib/plural";

/** The value an entry's tags give a key, `""` for none. */
export const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

/**
 * T131: with no balance tag to go by, one case of each conversation in turn, oldest first, before a second of any: a cap
 * never takes one conversation's turns alone. `conversationOf` none, each case its own.
 */
function acrossConversations<Entry extends PoolEntry>(
	fit: readonly Entry[],
	cap: number,
	conversationOf: (entry: Entry) => string,
): Entry[] {
	const byConversation = [...Map.groupBy(fit, conversationOf).values()];
	const chosen: Entry[] = [];
	for (let round = 0; chosen.length < Math.min(cap, fit.length); round++)
		for (const held of byConversation) {
			const entry = held[round];
			if (entry && chosen.length < cap) chosen.push(entry);
		}
	return chosen;
}

export function proposedMix<Entry extends PoolEntry>(
	pool: readonly Entry[],
	{ tags = [], balance, atMost }: PoolPick,
	conversationOf: (entry: Entry) => string = (entry) => entry.case,
): ProposedMix {
	const fit = pool.filter(
		(entry) => !entry.stale && tags.every((tag) => entry.tags.includes(tag)),
	);
	// every value the pool shows the key, stale entries' too: a value only stale ones hold is one the mix lacks
	const values = balance
		? [
				...new Set(
					pool.map((entry) => tagValueOf(entry.tags, balance)).filter(Boolean),
				),
			]
		: [];
	if (!balance || !values.length) {
		const chosen = acrossConversations(
			fit,
			atMost ?? fit.length,
			conversationOf,
		);
		return {
			chosen: chosen.map((entry) => entry.case),
			missing: [
				balance
					? `balance ${balance}: no case carries a ${balance} tag, picked across conversations`
					: "picked across conversations",
				...(atMost && chosen.length < atMost
					? [
							`only ${plural(chosen.length, "case")} kept, at most: ${atMost} asked`,
						]
					: []),
			],
		};
	}
	// within a value, one of each conversation in turn before a second of any (T131 reopened): never the first in order
	const byValue = new Map(
		values.map((value) => {
			const held = fit.filter(
				(entry) => tagValueOf(entry.tags, balance) === value,
			);
			return [value, acrossConversations(held, held.length, conversationOf)];
		}),
	);
	const most = Math.max(0, ...[...byValue.values()].map((each) => each.length));
	const wanted = atMost ? Math.ceil(atMost / Math.max(1, values.length)) : most;
	const cap = atMost ?? Number.POSITIVE_INFINITY;
	const chosen: string[] = [];
	// one of each value in turn, so a cap keeps the mix even
	for (let round = 0; round < wanted && chosen.length < cap; round++)
		for (const held of byValue.values()) {
			const entry = held[round];
			if (entry && chosen.length < cap) chosen.push(entry.case);
		}
	return {
		chosen,
		missing: [...byValue]
			.filter(([, held]) => held.length < wanted)
			.map(
				([value, held]) =>
					`${held.length} of ${wanted} with ${balance}:${value}`,
			),
	};
}
