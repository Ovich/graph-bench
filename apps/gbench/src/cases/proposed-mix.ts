// The mix `start <file> --dry-run` proposes from a graph's pool (store-capture §3a): the entries every asked tag matches,
// even across the balance key's values seen, one of each conversation before a second of any (PK-1), the oldest first, at most as
// many as asked; what the mix lacks is said (`0 picked of 2 recorded with stage:full · 8 short`). Stale entries are never in it.
import type { PoolEntry, PoolPick, ProposedMix } from "@graph-bench/contracts";
import { plural } from "../lib/plural";

/** The value an entry's tags give a key, `""` for none. */
export const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

/**
 * PK-1: the verdict's unit is the conversation, so one case of each conversation, the groups (a balance value each)
 * taken in turn, oldest first, before a second of any conversation; past the first round, a group stops at `perGroup`, so
 * the mix stays even. Each group spread on its own took the same oldest conversations in every group and packed them.
 */
function spreadOverConversations<Entry extends PoolEntry>(
	groups: readonly (readonly Entry[])[],
	cap: number,
	perGroup: number,
	conversationOf: (entry: Entry) => string,
): Entry[] {
	const casesOfConversation = new Map<string, number>();
	const left = groups.map((held) => [...held]);
	const takenOfGroup = groups.map(() => 0);
	const chosen: Entry[] = [];
	const most = Math.max(0, ...groups.map((held) => held.length));
	for (let round = 0; round < most && chosen.length < cap; ) {
		let isTaken = false;
		for (const [group, held] of left.entries()) {
			if (chosen.length >= cap) break;
			if (round > 0 && (takenOfGroup[group] ?? 0) >= perGroup) continue;
			const at = held.findIndex(
				(entry) =>
					(casesOfConversation.get(conversationOf(entry)) ?? 0) <= round,
			);
			const [entry] = at < 0 ? [] : held.splice(at, 1);
			if (!entry) continue;
			const conversation = conversationOf(entry);
			casesOfConversation.set(
				conversation,
				(casesOfConversation.get(conversation) ?? 0) + 1,
			);
			takenOfGroup[group] = (takenOfGroup[group] ?? 0) + 1;
			chosen.push(entry);
			isTaken = true;
		}
		if (!isTaken) round++;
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
		const chosen = spreadOverConversations(
			[fit],
			atMost ?? fit.length,
			fit.length,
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
							`only ${plural(chosen.length, "case")} recorded, at most: ${atMost} asked`,
						]
					: []),
			],
		};
	}
	const byValue = new Map(
		values.map((value) => [
			value,
			fit.filter((entry) => tagValueOf(entry.tags, balance) === value),
		]),
	);
	const most = Math.max(0, ...[...byValue.values()].map((each) => each.length));
	const wanted = atMost ? Math.ceil(atMost / Math.max(1, values.length)) : most;
	const chosen = spreadOverConversations(
		[...byValue.values()],
		atMost ?? fit.length,
		wanted,
		conversationOf,
	).map((entry) => entry.case);
	return {
		chosen,
		missing: [...byValue]
			.filter(([, held]) => held.length < wanted)
			.map(([value, held]) => {
				const picked = held.filter((entry) =>
					chosen.includes(entry.case),
				).length;
				// stale ones counted, as the page's mix counts them
				const recorded = pool.filter(
					(entry) => tagValueOf(entry.tags, balance) === value,
				).length;
				return `${picked} picked of ${recorded} recorded with ${balance}:${value} · ${wanted - picked} short`;
			}),
	};
}
