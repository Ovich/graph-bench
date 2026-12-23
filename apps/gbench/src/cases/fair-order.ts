// The one order an experiment's recorded cases are taken in, so the first of them, however many, stand for them all: one of
// each conversation before a second of any (the verdict's unit is the conversation), the newest first: the likeliest to run
// on the code as it is now.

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

/** Those not used yet, in the order that goes on from `used`: a list cut anywhere and gone on from there is the same list. */
export function inFairOrder(
	cases: readonly ListedCase[],
	used: ReadonlySet<string> = new Set(),
): ListedCase[] {
	const newestFirst = [...cases].sort(
		(one, other) =>
			other.startedAt.localeCompare(one.startedAt) ||
			other.name.localeCompare(one.name, "en", { numeric: true }),
	);
	const left = newestFirst.filter(({ name }) => !used.has(name));
	const takenOf = new Map<string, number>();
	const count = ({ conversation }: ListedCase) =>
		takenOf.set(conversation, (takenOf.get(conversation) ?? 0) + 1);
	for (const each of newestFirst) if (used.has(each.name)) count(each);
	const ordered: ListedCase[] = [];
	for (let round = 0; left.length; round++)
		for (;;) {
			const at = left.findIndex(
				({ conversation }) => (takenOf.get(conversation) ?? 0) <= round,
			);
			const [next] = at < 0 ? [] : left.splice(at, 1);
			if (!next) break;
			count(next);
			ordered.push(next);
		}
	return ordered;
}
