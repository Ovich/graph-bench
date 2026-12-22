// The mix `start <file> --dry-run` proposes from a graph's pool (store-capture §3a): the entries every asked tag matches,
// even across the balance key's values seen, the oldest first, at most as many as asked; what the mix lacks is said
// (`0 of 8 with stage:full`). Stale entries are never in it.
import type { PoolEntry, PoolPick, ProposedMix } from "@graph-bench/contracts";

/** The value an entry's tags give a key, `""` for none. */
export const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

export function proposedMix(
	pool: readonly PoolEntry[],
	{ tags = [], balance, atMost }: PoolPick,
): ProposedMix {
	const fit = pool.filter(
		(entry) => !entry.stale && tags.every((tag) => entry.tags.includes(tag)),
	);
	if (!balance) {
		const chosen = fit.slice(0, atMost ?? fit.length);
		return {
			chosen: chosen.map((entry) => entry.case),
			missing:
				atMost && chosen.length < atMost
					? [`${chosen.length} of ${atMost}`]
					: [],
		};
	}
	// every value the pool shows the key, stale entries' too: a value only stale ones hold is one the mix lacks
	const values = [
		...new Set(
			pool.map((entry) => tagValueOf(entry.tags, balance)).filter(Boolean),
		),
	];
	const byValue = new Map(
		values.map((value) => [
			value,
			fit.filter((entry) => tagValueOf(entry.tags, balance) === value),
		]),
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
