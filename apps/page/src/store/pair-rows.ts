// A pair's store, one row per item, aligned across the seed both sides started from, the original and the version
// (store-capture §5): what each side left there against the seed. Rows where the two differ first; those both left
// alike, and those neither changed, apart. While the version is not replayed, only what the original changed.
import type { StoreChange, StoreView } from "@graph-bench/contracts";
import { itemAddressOf } from "./store-rows";
import {
	addedPaths,
	briefWords,
	editedPaths,
	isSame,
	type PathChange,
	pathWords,
} from "./value-change";

/** A side's item at its end. */
export interface PairSide {
	has: boolean;
	value?: unknown;
	/** What the side did to it against the seed; none, left as it was. */
	change?: StoreChange["change"];
}

export type PairGroup = "differ" | "same" | "unchanged";

export interface PairRow {
	open: string;
	namespace: string[];
	key: string;
	seed: { had: boolean; value?: unknown };
	a: PairSide;
	/** None while the version is not replayed. */
	b?: PairSide;
	group: PairGroup;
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
	return [...items].map(([open, { namespace, key }]): PairRow => {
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
}

/** A side's changes counted: `+2 ~1 −1`, those with none left out. */
export function changeCountsOf(view: StoreView): string {
	const count = (change: StoreChange["change"]) =>
		view.changes.filter((each) => each.change === change).length;
	return [
		["+", count("add")],
		["~", count("edit")],
		["−", count("remove")],
	]
		.filter(([, n]) => Number(n) > 0)
		.map(([sign, n]) => `${sign}${n}`)
		.join(" ");
}

/** A cell's words: its mark, the paths it shows with their new values, how many more; `quiet`, a cell that says no change. */
export interface CellWords {
	mark?: "+" | "~" | "−";
	paths: PathChange[];
	text: string;
	quiet?: boolean;
}

/** A side's cell: the path it changed and its new value; an add its values; those where the other side differs first. */
export function sideCellOf(
	row: PairRow,
	side: PairSide,
	other?: PairSide,
): CellWords {
	const against = other && { value: other.has ? other.value : undefined };
	if (!side.change) return { paths: [], text: "unchanged", quiet: true };
	if (side.change === "remove")
		return { mark: "−", paths: [], text: "removed" };
	const paths =
		side.change === "add"
			? addedPaths(side.value, against)
			: editedPaths(row.seed.value, side.value, against);
	return {
		mark: side.change === "add" ? "+" : "~",
		paths,
		text: paths.map(pathWords).join(" · "),
	};
}

/** The seed's cell: its value, or that it held none. */
export function seedCellOf(row: PairRow): CellWords {
	return row.seed.had
		? { paths: [], text: briefWords(row.seed.value) }
		: { paths: [], text: "not in the seed", quiet: true };
}
