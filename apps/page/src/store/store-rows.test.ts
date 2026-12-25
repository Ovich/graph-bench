// The Store tool's rows (store-capture §5): one per item touched, what the run did to it against the seed, its steps, its
// node; written and missed first, the reads folded; one per operation in order; the lead facts.
import { expect, test } from "bun:test";
import {
	itemAddressOf,
	type StoreRead,
	type StoreView,
} from "@graph-bench/contracts";
import { rangeRun } from "../runs/range.fixture";
import { MANY_READS, RUN_STORE } from "./store.fixture";
import {
	byItemOf,
	itemsOf,
	kindCountsOf,
	opLeadOf,
	opRowsOf,
	opWordsOf,
	rowWordsOf,
	seedWordsOf,
	sharedSegmentsOf,
	storeCountsOf,
	storeRowsOf,
	storeStepsOf,
} from "./store-rows";
import { storeTotalsOf } from "./store-totals.fixture";

const rows = storeRowsOf(RUN_STORE);
const rowOf = (key: string) => {
	const row = rows.find((each) => each.key === key);
	if (!row) throw new Error(`no row ${key}`);
	return row;
};
const said = (key: string) => {
	const { mark, text, rest, quiet } = rowWordsOf(rowOf(key));
	return { said: [mark, text, rest].filter(Boolean).join(" "), quiet };
};

test("the lead facts (SH3-14): 3 changes, by kind as the CLI's `changes (3)` line says them, 6 operations, 1 miss", () => {
	expect(storeCountsOf(storeTotalsOf(RUN_STORE))).toEqual({
		changed: 3,
		changeKinds: "1 added, 1 edited, 1 removed",
		operations: 6,
		// G-8: what the operations are, so they add up beside the items the changes count
		opKinds: "2 get, 2 put, 1 search, 1 delete",
	});
});

test("each item says what the run did to it against the seed", () => {
	expect(said("bio")).toEqual({
		said: '~ edited text "…sailing…"',
		quiet: undefined,
	});
	expect(said("tier").said).toBe('+ added {tier: "gold", since: "2026-12-01"}');
	// the removed value is said after, in the quieter tone
	expect(rowWordsOf(rowOf("theme"))).toEqual({
		mark: "−",
		text: "removed",
		rest: '"dark"',
	});
	// a read that found nothing is a read, said grey
	expect(said("last_seen")).toEqual({ said: "nothing", quiet: true });
	expect(rows.map((row) => [row.key ?? "search", row.kind])).toEqual([
		["bio", "edited"],
		["search", "read"],
		["tier", "added"],
		["theme", "removed"],
		["last_seen", "missed"],
	]);
});

test("a search names no item: one row for its namespace, what it found", () => {
	const search = rows.find((row) => row.search);
	expect(search?.namespace).toEqual(["documents", "u-7f3a"]);
	expect(search && rowWordsOf(search).text).toBe("→ 2,000 items");
	expect(search?.key).toBeUndefined();
});

test("the step strip: a write wins over a read at the same step; a miss is its own mark", () => {
	expect([...rowOf("bio").marks]).toEqual([
		[1, "read"],
		[2, "write"],
	]);
	const both = storeRowsOf({
		...RUN_STORE,
		ops: [
			{
				seq: 1,
				step: 3,
				node: "n",
				op: "get",
				namespace: ["a"],
				key: "k",
				found: 1,
			},
			{ seq: 2, step: 3, node: "n", op: "put", namespace: ["a"], key: "k" },
		],
		changes: [],
	});
	expect([...(both[0]?.marks ?? [])]).toEqual([[3, "write"]]);
	expect([...rowOf("last_seen").marks]).toEqual([[4, "miss"]]);
	// every step up to the last with a store call, those with none among them
	expect(storeStepsOf(RUN_STORE)).toEqual([1, 2, 3, 4]);
});

test("the node that wrote it, and those that only read", () => {
	expect(rowOf("bio").writers).toEqual(["enrich"]);
	expect(rowOf("bio").readers).toEqual(["load_profile"]);
	expect(rowOf("last_seen").writers).toEqual([]);
});

test("D1-1, by item as its prototype: what the run wrote or missed first, in the order touched, then the reads folded by namespace", () => {
	const byItem = byItemOf(storeRowsOf(MANY_READS));
	expect(
		byItem.first.map((row) => [row.namespace.join(" › "), row.key ?? "search"]),
	).toEqual([
		["profile_writes › u-7f3a", "bio"],
		["profile_writes › u-7f3a", "tier"],
		["prefs › u-7f3a", "theme"],
		["audit › u-7f3a", "last_seen"],
	]);
	expect(
		byItem.folds.map((fold) => [fold.namespace.join(" › "), fold.reads.length]),
	).toEqual([["documents › u-7f3a", 121]]);
});

test("in order: one row per operation, what it did there", () => {
	const ops = opRowsOf(RUN_STORE, rows);
	expect(
		ops.map((each) => [
			each.op.seq,
			each.kind,
			[opWordsOf(each).text].join(""),
		]),
	).toEqual([
		[1, "read", "→ found"],
		[2, "read", "→ 2,000 items"],
		[3, "edited", "written"],
		[4, "added", "written"],
		[5, "removed", "deleted"],
		[6, "missed", "→ nothing"],
	]);
	expect(ops[0]?.row.open).toBe(
		itemAddressOf(["profile_writes", "u-7f3a"], "bio"),
	);
});

test("the chips count what each did, a read that found nothing among the reads", () => {
	const quiet: StoreView = {
		...RUN_STORE,
		ops: RUN_STORE.ops.map((op) => ({ ...op, miss: undefined })),
	};
	const kinds = Object.groupBy(storeRowsOf(quiet), (row) => row.kind);
	expect(
		kindCountsOf(
			Object.fromEntries(
				Object.entries(kinds).map(([kind, rows]) => [kind, rows.length]),
			),
		),
	).toEqual([
		{ kind: "added", count: 1 },
		{ kind: "edited", count: 1 },
		{ kind: "removed", count: 1 },
		{ kind: "read", count: 2 },
	]);
});

test("an item written back as it was says so, quietly", () => {
	const view: StoreView = {
		...RUN_STORE,
		ops: [
			{
				seq: 1,
				step: 1,
				node: "n",
				op: "put",
				namespace: ["prefs", "u-7f3a"],
				key: "theme",
			},
		],
		changes: [],
	};
	const [row] = storeRowsOf(view);
	// the run saw it there: a write of an item it knew, whatever it left (`written` is said of one it had not seen)
	expect(row?.kind).toBe("edited");
	expect(row && rowWordsOf(row)).toEqual({
		text: "put back as it was",
		quiet: true,
	});
	expect(storeCountsOf(storeTotalsOf(view))).toMatchObject({
		changed: 1,
		changeKinds: "1 edited",
	});
});

test("T128 (V2-8, V2-19): the lead counts the CLI's changes, and its seed as the CLI's seed line does", () => {
	const counts = storeCountsOf(storeTotalsOf(RUN_STORE));
	expect(counts.changed).toBe(RUN_STORE.changes.length);
	expect(seedWordsOf(RUN_STORE)).toBe(
		`${RUN_STORE.seedNamespaces.length} namespace${RUN_STORE.seedNamespaces.length === 1 ? "" : "s"}, ${RUN_STORE.seed.length} item${RUN_STORE.seed.length === 1 ? "" : "s"}`,
	);
	expect(seedWordsOf({ ...RUN_STORE, seed: [], seedNamespaces: [] })).toBe(
		"0 namespaces, 0 items",
	);
});

test("the namespace segments every row shares, past the first: dropped on a narrow list", () => {
	expect(
		sharedSegmentsOf([
			["profile_writes", "u-7f3a"],
			["documents", "u-7f3a", "2026"],
			["prefs", "u-7f3a"],
		]),
	).toEqual(new Set([1]));
	expect(
		sharedSegmentsOf([
			["a", "x"],
			["a", "y"],
		]),
	).toEqual(new Set());
	expect(sharedSegmentsOf([["a", "x"]])).toEqual(new Set([1]));
});

/** The run with its documents search found outside the seed (T105): no longer a miss. */
const SEARCHED_OUTSIDE: StoreView = {
	...RUN_STORE,
	searchedOutside: [RUN_STORE.ops[1] as unknown as StoreRead],
};

test("T112: a search outside the seed that found items is counted and marked apart; the misses stay misses", () => {
	const outsideRows = storeRowsOf(SEARCHED_OUTSIDE);
	expect(
		outsideRows.map((row) => [row.key ?? "search", [...row.outside]]),
	).toEqual([
		["bio", []],
		["search", [2]],
		["tier", []],
		["theme", []],
		["last_seen", []],
	]);
	// still a read, never a miss
	expect(outsideRows[1]?.kind).toBe("read");
});

test("T128 (V2-8): an operation in order is numbered as the CLI numbers its calls, by its seq", () => {
	const ops = opRowsOf(RUN_STORE, rows);
	expect(ops.map((each) => opLeadOf(each.op))).toEqual(
		[...RUN_STORE.ops]
			.sort((one, other) => one.seq - other.seq)
			.map((op) => `${op.seq} ${op.op}`),
	);
});

test("V4-6: a delete of an item the store never held is one kind in both views, nothing removed, and says so", () => {
	const view: StoreView = {
		...RUN_STORE,
		seed: [],
		ops: [
			{
				seq: 1,
				step: 1,
				node: "n",
				op: "delete",
				namespace: ["profile", "u1"],
				key: "absent",
			},
		],
		changes: [],
	};
	const byItem = storeRowsOf(view);
	const inOrder = opRowsOf(view, byItem);
	expect(byItem.map((row) => row.kind)).toEqual(["written"]);
	expect(inOrder.map((row) => row.kind)).toEqual(["written"]);
	const nothingThere = { text: "deleted, nothing was there", quiet: true };
	expect(byItem[0] && rowWordsOf(byItem[0])).toEqual(nothingThere);
	expect(inOrder[0] && opWordsOf(inOrder[0])).toEqual(nothingThere);
});

test("H-1: a write or delete before the app read the item says `before not read`, as the CLI's changes", () => {
	const ns = ["profile_writes", "person", "u1"];
	const op = (seq: number, kind: "put" | "delete", key: string) => ({
		step: 1,
		node: "gather",
		seq,
		op: kind,
		namespace: ns,
		key,
		beforeNotRead: true as const,
	});
	const view: StoreView = {
		seed: [],
		seedNamespaces: [],
		changes: [
			{
				namespace: ns,
				key: "w-1",
				change: "write",
				beforeNotRead: true,
				after: { text: "b" },
			},
			{ namespace: ns, key: "w-2", change: "remove", beforeNotRead: true },
		],
		misses: [],
		ops: [op(1, "put", "w-1"), op(2, "delete", "w-2")],
	};
	const written = storeRowsOf(view);
	expect(written.map((row) => [row.key, row.kind, row.beforeNotRead])).toEqual([
		["w-1", "written", true],
		["w-2", "removed", true],
	]);
	expect(written.map((row) => rowWordsOf(row))).toEqual([
		{ text: "written · before not read", rest: '{text: "b"}' },
		{ mark: "−", text: "removed · before not read" },
	]);
	expect(storeCountsOf(storeTotalsOf(view)).changeKinds).toBe(
		"1 removed, 1 written",
	);
});

test("an item over several runs: from what the first that wrote it found to what the last left, its operations under each run", () => {
	const NOTES = ["notes"];
	const storeOf = (
		changes: StoreView["changes"],
		op: "get" | "put" | "delete",
		seed: StoreView["seed"] = [],
	): StoreView => ({
		seed,
		seedNamespaces: [{ namespace: NOTES, size: seed.length }],
		changes,
		misses: [],
		ops: [{ seq: 1, step: 1, node: op, op, namespace: NOTES, key: "a" }],
	});
	const item = { namespace: NOTES, key: "a" };
	const added = storeOf([{ ...item, change: "add", after: 1 }], "put");
	const read = storeOf([], "get", [{ ...item, value: 1 }]);
	const edited = storeOf(
		[{ ...item, change: "edit", before: 1, after: 2 }],
		"put",
		[{ ...item, value: 1 }],
	);
	const removed = storeOf(
		[{ ...item, change: "remove", before: 2 }],
		"delete",
		[{ ...item, value: 2 }],
	);
	const across = (...views: StoreView[]) =>
		itemsOf(
			views.flatMap((view, at) =>
				storeRowsOf(view).map((row) => ({ run: rangeRun(at + 1), row })),
			),
		);
	const [one, ...others] = across(added, read, edited, read);
	expect(others).toEqual([]);
	expect(one).toMatchObject({ kind: "added", had: false, has: true, after: 2 });
	expect(one?.runs.map(({ run }) => run.name)).toEqual([
		"r1",
		"r2",
		"r3",
		"r4",
	]);
	expect([one?.ends.first.name, one?.ends.last.name]).toEqual(["r1", "r3"]);
	expect(across(read, edited)[0]).toMatchObject({
		kind: "edited",
		before: 1,
		after: 2,
	});
	expect(across(edited, removed)[0]).toMatchObject({
		kind: "removed",
		before: 1,
		has: false,
	});
	expect(across(read, read)[0]?.kind).toBe("read");
	// added, then removed by a later run: nothing is left, and nothing was there
	const gone = across(added, removed)[0];
	expect(gone).toMatchObject({ kind: "removed", had: false, has: false });
	expect(gone && rowWordsOf(gone).text).toBe("added, then removed");
	// put by three runs, none of which had seen it: written, by one of them or by all
	const unread = storeOf(
		[{ ...item, change: "write", beforeNotRead: true, after: 1 }],
		"put",
	);
	const [put] = unread.ops;
	const blind = {
		...unread,
		ops: put ? [{ ...put, beforeNotRead: true as const }] : [],
	};
	expect(across(blind)[0]?.kind).toBe("written");
	expect(across(blind, blind, blind)[0]?.kind).toBe("written");
	expect(storeCountsOf(storeTotalsOf(blind, blind, blind)).changeKinds).toBe(
		"3 written",
	);
});
