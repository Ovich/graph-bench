// A pair's store, one row per item, aligned across the seed both sides started from, the original and the version
// (store-capture §5): what each side left there against the seed. Rows where the two differ first; those both left
// alike, and those neither changed, apart. While the version is not replayed, only what the original changed. An item each
// side wrote under an id of its own run is one item, said so (here only: readers and judges get the keys as they are).
import {
	isSame,
	itemAddressOf,
	type StoreChange,
	type StoreRead,
	type StoreView,
} from "@graph-bench/contracts";

/** A side's item at its end. */
export interface PairSide {
	has: boolean;
	value?: unknown;
	/** What the side did to it against the seed; none, left as it was. */
	change?: StoreChange["change"];
}

type PairGroup = "differ" | "same" | "unchanged";

export interface PairRow {
	open: string;
	namespace: string[];
	key: string;
	seed: { had: boolean; value?: unknown };
	a: PairSide;
	/** None while the version is not replayed. */
	b?: PairSide;
	group: PairGroup;
	/** The version's own key, where the two wrote the item under a name alike but for an id. */
	keyOfB?: string;
}

interface Item {
	namespace: string[];
	key: string;
}

function sideOf(
	seed: { had: boolean; value?: unknown },
	change: StoreChange | undefined,
): PairSide {
	if (!change)
		return { has: seed.had, ...(seed.had ? { value: seed.value } : {}) };
	return change.change === "remove"
		? { has: false, change: "remove" }
		: { has: true, value: change.after, change: change.change };
}

const sameEnd = (one: PairSide, other: PairSide) =>
	one.has === other.has && (!one.has || isSame(one.value, other.value));

/** A side's read outside the seed, as the CLI lists it: a search apart, or a miss (T128, V2-9). */
export interface OutsideRead {
	side: "a" | "b";
	kind: "searched outside the seed" | "miss";
	read: StoreRead;
}

/** Each side's reads outside the seed, the original's first: its searches apart, then its misses. */
export const outsideReadsOf = (a: StoreView, b?: StoreView): OutsideRead[] =>
	(
		[
			["a", a],
			["b", b],
		] as const
	).flatMap(([side, view]): OutsideRead[] =>
		view
			? [
					...(view.searchedOutside ?? []).map((read) => ({
						side,
						kind: "searched outside the seed" as const,
						read,
					})),
					...view.misses.map((read) => ({
						side,
						kind: "miss" as const,
						read,
					})),
				]
			: [],
	);

const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
/** A name with each id in it as `…`: `put_together:…/draft`. */
export const withoutIds = (name: string) => name.replace(ID, "…");

/** The rows, an item only the original wrote and one only the version wrote made one where their names are alike but for an
 * id, and no other is: never a guess between two. */
function joinedById(rows: PairRow[]): PairRow[] {
	const lone = Map.groupBy(
		rows.filter(({ seed, a, b }) => !seed.had && b && a.has !== b.has),
		({ namespace, key }) =>
			itemAddressOf(namespace.map(withoutIds), withoutIds(key)),
	);
	const itsOther = new Map<PairRow, PairRow>();
	for (const [one, other, ...more] of lone.values())
		if (one && other && !more.length && one.a.has !== other.a.has)
			itsOther.set(one.a.has ? one : other, one.a.has ? other : one);
	const joined = new Set(itsOther.values());
	return rows
		.filter((row) => !joined.has(row))
		.map((row) => {
			const other = itsOther.get(row);
			return other?.b
				? {
						...row,
						b: other.b,
						keyOfB: other.key,
						group: sameEnd(row.a, other.b) ? "same" : "differ",
					}
				: row;
		});
}

/** The pair's rows: the items either side changed and, both replayed, every other item of the seed. */
export function pairRowsOf(a: StoreView, b?: StoreView): PairRow[] {
	const seedItems = a.seed.length > 0 || !b ? a.seed : b.seed;
	const seed = new Map(
		seedItems.map((item) => [itemAddressOf(item.namespace, item.key), item]),
	);
	const changesOf = (view?: StoreView) =>
		new Map(
			(view?.changes ?? []).map((change) => [
				itemAddressOf(change.namespace, change.key),
				change,
			]),
		);
	const [changedA, changedB] = [changesOf(a), changesOf(b)];
	const items = new Map<string, Item>();
	const take = (each: Item) =>
		items.set(itemAddressOf(each.namespace, each.key), each);
	for (const change of a.changes) take(change);
	if (b) {
		for (const change of b.changes) take(change);
		for (const item of seedItems) take(item);
	}
	const rows = [...items].map(([open, { namespace, key }]): PairRow => {
		const held = seed.get(open);
		const before = held
			? { had: true, value: held.value }
			: { had: false as const };
		const sideA = sideOf(before, changedA.get(open));
		const sideB = b ? sideOf(before, changedB.get(open)) : undefined;
		const asSeed = { has: before.had, value: before.value };
		const group: PairGroup =
			!sideB || !sameEnd(sideA, sideB)
				? "differ"
				: sameEnd(sideA, asSeed)
					? "unchanged"
					: "same";
		return {
			open,
			namespace,
			key,
			seed: before,
			a: sideA,
			...(sideB ? { b: sideB } : {}),
			group,
		};
	});
	return joinedById(rows);
}
