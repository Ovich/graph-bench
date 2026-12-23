// The one order an experiment's recorded cases are taken in, so the first of them, however many, stand for them all: one of
// each conversation before a second of any (the verdict's unit is the conversation), the values of the tag the file balances
// on taken in turn, the oldest first.

/** A case that can be replayed, before any of it is pinned: enough to choose it by. */
export interface ListedCase {
	/** The name its record has, or will have once pinned. */
	name: string;
	/** The run it was recorded in. */
	run: string;
	tags: readonly string[];
	/** What a verdict counts it as. */
	conversation: string;
	startedAt: string;
	/** What the cases recorded of one input on one seed share; a step's has none. */
	sameAs?: string;
}

/** The value a case's tags give a key, `""` for none. */
export const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

export function inFairOrder(
	cases: readonly ListedCase[],
	balance?: string,
): ListedCase[] {
	const oldestFirst = [...cases].sort(
		(one, other) =>
			one.startedAt.localeCompare(other.startedAt) ||
			one.name.localeCompare(other.name, "en", { numeric: true }),
	);
	const byValue = [
		...Map.groupBy(oldestFirst, ({ tags }) =>
			balance ? tagValueOf(tags, balance) : "",
		).values(),
	];
	const takenOf = new Map<string, number>();
	const ordered: ListedCase[] = [];
	for (let round = 0; ordered.length < cases.length; ) {
		const before = ordered.length;
		for (const held of byValue) {
			const at = held.findIndex(
				({ conversation }) => (takenOf.get(conversation) ?? 0) <= round,
			);
			const [next] = at < 0 ? [] : held.splice(at, 1);
			if (!next) continue;
			takenOf.set(next.conversation, (takenOf.get(next.conversation) ?? 0) + 1);
			ordered.push(next);
		}
		if (ordered.length === before) round++;
	}
	return ordered;
}
