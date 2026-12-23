// The one order an experiment's recorded cases are taken in, so the first of them, however many, stand for them all: one of
// each conversation before a second of any (the verdict's unit is the conversation), the values of the tag the file balances
// on in equal shares, the newest first: the likeliest to run on the code as it is now.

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
	balance?: string,
	used: ReadonlySet<string> = new Set(),
): ListedCase[] {
	const newestFirst = [...cases].sort(
		(one, other) =>
			other.startedAt.localeCompare(one.startedAt) ||
			other.name.localeCompare(one.name, "en", { numeric: true }),
	);
	const byValue = [
		...Map.groupBy(newestFirst, ({ tags }) =>
			balance ? tagValueOf(tags, balance) : "",
		).values(),
	].map((all) => {
		const left = all.filter(({ name }) => !used.has(name));
		return { left, taken: all.length - left.length };
	});
	const takenOf = new Map<string, number>();
	const count = ({ conversation }: ListedCase) =>
		takenOf.set(conversation, (takenOf.get(conversation) ?? 0) + 1);
	for (const each of newestFirst) if (used.has(each.name)) count(each);
	const ordered: ListedCase[] = [];
	for (let round = 0; byValue.some(({ left }) => left.length); round++)
		for (;;) {
			const isNext = ({ conversation }: ListedCase) =>
				(takenOf.get(conversation) ?? 0) <= round;
			const [value] = byValue
				.filter(({ left }) => left.some(isNext))
				.sort((one, other) => one.taken - other.taken);
			if (!value) break;
			const [next] = value.left.splice(value.left.findIndex(isNext), 1);
			if (!next) break;
			value.taken++;
			count(next);
			ordered.push(next);
		}
	return ordered;
}
