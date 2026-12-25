// A run's store as the Store tool lists it (store-capture §5): one row per item the run touched, what it did to it against
// the seed, at which steps, by which node; a search, which names no item, one row per namespace and query. Or one row per
// operation, in the order they ran. A read that found nothing is a read.
import {
	BEFORE_NOT_READ,
	changeKindsText,
	opKindsText,
	type RangeRun,
	type RangeStore,
	type RangeStoreOp,
	type StoreOp,
	type StoreView,
} from "@graph-bench/contracts";
import {
	briefWords,
	isSame,
	type PathChange,
	pathChangesOf,
	pathWords,
} from "./value-change";

/** What the run did to a row, the chips' words; `written`, written back as it was: no change, as the CLI's changes say (T128). */
export type StoreKind =
	| "added"
	| "edited"
	| "removed"
	| "written"
	| "read"
	| "missed";

const STORE_KINDS: readonly StoreKind[] = [
	"added",
	"edited",
	"removed",
	"written",
	"read",
	"missed",
];

/** An item's address, as copied: the namespace's segments, then the key. */
export const itemAddressOf = (namespace: string[], key: string): string =>
	JSON.stringify([...namespace, key]);

const namespaceKeyOf = (namespace: string[]) => JSON.stringify(namespace);

/** `profile_writes › u-7f3a`. */
export const namespaceWords = (namespace: string[]): string =>
	namespace.join(" › ");

/** What the CLI says of a search outside the seed that found items (T105): never a miss, its own words. */
export const SEARCHED_OUTSIDE_WORDS =
	"a version may find items the original never read; declare it under store.seed";

/** A step's mark on a row's strip: a write wins over a read at the same step, a miss over a read. */
export type StepMark = "write" | "miss" | "read";

/** An operation; in a range, one of a run that was called names it. */
export type StoreRowOp = StoreOp &
	Partial<Pick<RangeStoreOp, "at" | "nestedRun">>;

export interface StoreRow {
	/** Its `data-open-key`: the item's address, or a search's namespace and query. */
	open: string;
	namespace: string[];
	/** An item's key; none for a search. */
	key?: string;
	/** A search, which names no item: its query, when it had one, and what the last one found. */
	search?: { query?: string; found: number };
	kind: StoreKind;
	/** Written or removed before the app read it (H-1): what it replaced is not known, never shown as absent. */
	beforeNotRead?: true;
	/** In the seed, with its value there. */
	had: boolean;
	before?: unknown;
	/** There at the run's end, with its value; unknown for an item read outside the seed. */
	has: boolean;
	after?: unknown;
	ops: StoreRowOp[];
	/** Its ops that searched outside the seed and found items (T105, T112): told apart from a miss. */
	outside: ReadonlySet<number>;
	marks: ReadonlyMap<number, StepMark>;
	writers: string[];
	readers: string[];
}

const writes = (op: StoreOp) => op.op === "put" || op.op === "delete";

/** V4-6: a delete of an item the store did not hold, said alike in both views: nothing removed. */
const NOTHING_THERE: RowWords = {
	text: "deleted, nothing was there",
	quiet: true,
};

function marksOf(ops: readonly StoreOp[]): Map<number, StepMark> {
	const rank: Record<StepMark, number> = { read: 0, miss: 1, write: 2 };
	const marks = new Map<number, StepMark>();
	for (const op of ops) {
		const mark: StepMark = writes(op) ? "write" : op.miss ? "miss" : "read";
		const held = marks.get(op.step);
		if (!held || rank[mark] > rank[held]) marks.set(op.step, mark);
	}
	return marks;
}

/** An operation's node; one of a run this one called, after that run's graph. */
export const nodeWordsOf = (op: StoreRowOp): string =>
	op.nestedRun
		? `${op.nestedRun.slice(0, op.nestedRun.lastIndexOf("/"))} › ${op.node}`
		: op.node;

const nodesOf = (ops: readonly StoreOp[]) => [...new Set(ops.map(nodeWordsOf))];

/** The rows of a run's store, in the order their first operation ran. */
export function storeRowsOf(view: StoreView | RangeStore): StoreRow[] {
	const seed = new Map(
		view.seed.map((item) => [
			itemAddressOf(item.namespace, item.key),
			item.value,
		]),
	);
	const changes = new Map(
		view.changes.map((change) => [
			itemAddressOf(change.namespace, change.key),
			change,
		]),
	);
	const searchedOutside = new Set(
		view.searchedOutside?.map((read) => read.seq),
	);
	const held = new Map<string, StoreRowOp[]>();
	for (const op of [...(view.ops as StoreRowOp[])].sort(
		(one, other) => one.seq - other.seq,
	)) {
		const open =
			op.op === "search" || op.key === undefined
				? `search:${JSON.stringify([op.namespace, op.query ?? ""])}`
				: itemAddressOf(op.namespace, op.key);
		held.set(open, [...(held.get(open) ?? []), op]);
	}
	return [...held].map(([open, ops]): StoreRow => {
		const [first] = ops as [StoreRowOp];
		const marks = marksOf(ops);
		const writers = nodesOf(ops.filter(writes));
		const readers = nodesOf(ops.filter((op) => !writes(op)));
		const missed = ops.some((op) => op.miss);
		const outside = new Set(
			ops.map((op) => op.seq).filter((seq) => searchedOutside.has(seq)),
		);
		if (first.op === "search" || first.key === undefined)
			return {
				open,
				namespace: first.namespace,
				search: {
					...(first.query ? { query: first.query } : {}),
					found: ops.at(-1)?.found ?? 0,
				},
				kind: missed ? "missed" : "read",
				had: false,
				has: false,
				ops,
				outside,
				marks,
				writers,
				readers,
			};
		const had = seed.has(open);
		const change = changes.get(open);
		// an edit has both of its values whole, a seed's may come cut
		const before =
			change && "before" in change && change.before !== undefined
				? change.before
				: seed.get(open);
		const has = change ? change.change !== "remove" : had;
		const after = change && change.change !== "remove" ? change.after : before;
		const kind: StoreKind = change
			? (
					{
						add: "added",
						edit: "edited",
						remove: "removed",
						write: "written",
					} as const
				)[change.change]
			: writers.length > 0
				? "written"
				: missed
					? "missed"
					: "read";
		return {
			open,
			namespace: first.namespace,
			key: first.key,
			kind,
			...(change?.beforeNotRead ? { beforeNotRead: true as const } : {}),
			had,
			...(had ? { before } : {}),
			has,
			...(has ? { after } : {}),
			ops,
			outside,
			marks,
			writers,
			readers,
		};
	});
}

/** A row the run wrote, or a read the seed did not cover (a miss, a search outside it, T112): listed first, the reads under them. */
export const isFirst = (row: StoreRow): boolean =>
	row.kind !== "read" || row.outside.size > 0;

/** What a read found, as said: `found`, `nothing`, `2,000 items`. */
export function foundWords(op: Pick<StoreOp, "op" | "found">): string {
	const found = op.found ?? 0;
	if (found === 0) return "nothing";
	return op.op === "search"
		? `${found.toLocaleString("en")} ${found === 1 ? "item" : "items"}`
		: "found";
}

/** A row's words: its mark (`+`, `~`, `−`), what it says, a rest said in a quieter tone; `quiet`, all of it. */
export interface RowWords {
	mark?: "+" | "~" | "−";
	text: string;
	rest?: string;
	quiet?: boolean;
}

/** The paths an edit changed, against the seed. */
export const changedPathsOf = (row: StoreRow): PathChange[] =>
	pathChangesOf(row.before, row.after);

/** What the run did to the row: `+ added`, `~ edited bio "likes hiking"`, `− removed`, `read only`, `nothing`. */
export function rowWordsOf(row: StoreRow): RowWords {
	if (row.search)
		return {
			text: `→ ${foundWords({ op: "search", found: row.search.found })}`,
			quiet: row.search.found === 0,
		};
	switch (row.kind) {
		case "added":
			return { mark: "+", text: "added", rest: briefWords(row.after) };
		case "removed":
			return row.beforeNotRead
				? { mark: "−", text: `removed · ${BEFORE_NOT_READ}` }
				: { mark: "−", text: "removed", rest: briefWords(row.before) };
		case "written":
			if (row.beforeNotRead)
				return {
					text: `written · ${BEFORE_NOT_READ}`,
					rest: briefWords(row.after),
				};
			return !row.had &&
				row.ops.filter(writes).every((op) => op.op === "delete")
				? NOTHING_THERE
				: { text: "written, as it was", quiet: true };
		case "edited": {
			const [first, ...more] = changedPathsOf(row);
			return {
				mark: "~",
				text: `edited ${first ? pathWords(first) : ""}`.trim(),
				...(more.length ? { rest: `+${more.length}` } : {}),
			};
		}
		case "read":
		case "missed": {
			const found = row.ops.some((op) => (op.found ?? 0) > 0);
			return found ? { text: "read only" } : { text: "nothing", quiet: true };
		}
	}
}

/** The run's steps, from its first to the last a store call was made at. */
export function storeStepsOf(view: Pick<StoreView, "ops">): number[] {
	const steps = view.ops.map((op) => op.step);
	const first = Math.min(1, ...steps);
	return Array.from(
		{ length: Math.max(first, ...steps) - first + 1 },
		(_, at) => first + at,
	);
}

/** An item as one run left it. */
export interface RunItem {
	run: RangeRun;
	row: StoreRow;
}

/** An item over every run that touched it: what it was before the first, what the last left. */
export interface ItemRow extends StoreRow {
	runs: RunItem[];
	/** The run whose `before` it has, and the one whose `after`. */
	ends: { first: RangeRun; last: RangeRun };
}

/** Every item the runs touched, in the order it was first touched; `items` in the order the runs started. */
export function itemsOf(items: RunItem[]): ItemRow[] {
	return [...Map.groupBy(items, ({ row }) => row.open).values()].map(acrossOf);
}

function acrossOf(runs: RunItem[]): ItemRow {
	const rows = runs.map(({ row }) => row);
	const first = rows[0] as StoreRow;
	const runOf = (of: StoreRow) =>
		(runs.find(({ row }) => row === of) ?? (runs[0] as RunItem)).run;
	if (rows.length === 1)
		return {
			...first,
			runs,
			ends: { first: runOf(first), last: runOf(first) },
		};
	const { before: _, after: __, beforeNotRead: ___, ...item } = first;
	const wrote = rows.filter((row) => row.writers.length > 0);
	// a run that only looked for it outside its seed knows nothing of it
	const known = rows.filter((row) => row.had || row.has);
	const start = wrote[0] ?? known[0] ?? first;
	const end = wrote.at(-1) ?? known.at(-1) ?? first;
	const { had, before } = start;
	const { has, after } = end;
	const kindOf = (): StoreKind => {
		if (wrote.length === 0)
			return rows.some(({ kind }) => kind === "missed") ? "missed" : "read";
		if (start.beforeNotRead) return has ? "written" : "removed";
		if (had && has) return isSame(before, after) ? "written" : "edited";
		if (had) return "removed";
		return has ? "added" : "written";
	};
	const nodes = (of: (row: StoreRow) => string[]) => [
		...new Set(rows.flatMap(of)),
	];
	const last = rows.at(-1) as StoreRow;
	return {
		...item,
		...(last.search && { search: last.search }),
		kind: kindOf(),
		...(start.beforeNotRead && { beforeNotRead: true as const }),
		had,
		...(had && { before }),
		has,
		...(has && { after }),
		ops: rows.flatMap(({ ops }) => ops),
		outside: new Set(rows.flatMap(({ outside }) => [...outside])),
		writers: nodes(({ writers }) => writers),
		readers: nodes(({ readers }) => readers),
		runs,
		ends: { first: runOf(start), last: runOf(end) },
	};
}

/** A namespace's reads, folded under the rows listed first. */
interface ReadFold<Row> {
	namespace: string[];
	reads: Row[];
}

/** The by-item list as its prototype draws it (D1-1): what the run wrote or missed first, each row its namespace and key,
 * in the order touched; then each namespace's reads, one fold, in the order the namespace was first read. */
export interface ByItem<Row> {
	first: Row[];
	folds: ReadFold<Row>[];
}

export function byItemOf<Row extends StoreRow>(
	rows: readonly Row[],
): ByItem<Row> {
	const folds = new Map<string, ReadFold<Row>>();
	const first: Row[] = [];
	for (const row of rows) {
		if (isFirst(row)) {
			first.push(row);
			continue;
		}
		const at = namespaceKeyOf(row.namespace);
		const fold = folds.get(at) ?? { namespace: row.namespace, reads: [] };
		folds.set(at, fold);
		fold.reads.push(row);
	}
	return { first, folds: [...folds.values()] };
}

/** One operation of the run, in order: what it did to its item, as a chip counts it. */
export interface OpRow {
	open: string;
	op: StoreRowOp;
	row: StoreRow;
	kind: StoreKind;
}

/** What one operation did to its item, held (`was`) or not just before it: a delete of nothing is no removal (V4-6). */
function opKindOf(op: StoreOp, was: boolean): StoreKind {
	switch (op.op) {
		case "put":
			return was ? "edited" : "added";
		case "delete":
			return was ? "removed" : "written";
		default:
			return op.miss ? "missed" : "read";
	}
}

/** Every operation in the order it ran, each with the row of its item and what it did there. */
export function opRowsOf(
	view: StoreView | RangeStore,
	rows: readonly StoreRow[],
): OpRow[] {
	const rowOf = new Map(
		rows.flatMap((row) => row.ops.map((op) => [op.seq, row] as const)),
	);
	const there = new Map(
		rows
			.filter((row) => row.key !== undefined)
			.map((row) => [row.open, row.had]),
	);
	return [...(view.ops as StoreRowOp[])]
		.sort((one, other) => one.seq - other.seq)
		.flatMap((op): OpRow[] => {
			const row = rowOf.get(op.seq);
			if (!row) return [];
			const was = there.get(row.open) ?? false;
			const kind = opKindOf(op, was);
			if (op.op === "put") there.set(row.open, true);
			if (op.op === "delete") there.set(row.open, false);
			return [{ open: `op:${op.seq}`, op, row, kind }];
		});
}

/** An operation's lead in order: its number as the CLI's calls list numbers it, its seq, then what it was (T128). */
export const opLeadOf = (op: Pick<StoreOp, "seq" | "op">): string =>
	`${op.seq} ${op.op}`;

/** An operation's words after its address: `→ 2,000 items`, `→ nothing`, `written`, `deleted`. */
export function opWordsOf({ op, kind }: OpRow): RowWords {
	if (op.op === "put") return { text: "written" };
	if (op.op === "delete")
		return kind === "removed" ? { text: "deleted" } : NOTHING_THERE;
	const found = foundWords(op);
	return { text: `→ ${found}`, quiet: found === "nothing" };
}

/** What the lead facts count: the changes (the CLI's, T128) and their kinds as it says them (SH3-14), the operations,
 * the misses, the searches outside the seed; of every run given. */
export function storeCountsOf(views: readonly (StoreView | RangeStore)[]) {
	const changes = views.flatMap((view) => view.changes);
	const ops = views.flatMap((view) => view.ops);
	return {
		changed: changes.length,
		changeKinds: changeKindsText(changes),
		operations: ops.length,
		// G-8: what the operations are, so they add up beside the items the changes and the chips count
		opKinds: opKindsText(ops),
		misses: ops.filter((op) => op.miss).length,
		searchedOutside: views.reduce(
			(sum, view) => sum + (view.searchedOutside?.length ?? 0),
			0,
		),
	};
}

/** The seed as the CLI's `seed:` line counts it (T128, V2-19): `4 namespaces, 5 items`. */
export const seedWordsOf = ({
	seed,
	seedNamespaces,
}: Pick<StoreView, "seed" | "seedNamespaces">): string =>
	`${seedNamespaces.length} namespace${seedNamespaces.length === 1 ? "" : "s"}, ${seed.length} item${seed.length === 1 ? "" : "s"}`;

/** Each kind with its count, in the chips' order; those with none left out. */
export function kindCountsOf(
	kinds: readonly StoreKind[],
): { kind: StoreKind; count: number }[] {
	return STORE_KINDS.map((kind) => ({
		kind,
		count: kinds.filter((each) => each === kind).length,
	})).filter(({ count }) => count > 0);
}

/**
 * The namespace segments every row shares, past the first: below 1000 px a row drops them and keeps the first segment
 * and the key. Their places in the namespace.
 */
export function sharedSegmentsOf(namespaces: readonly string[][]): Set<number> {
	const [first] = namespaces;
	const shared = new Set<number>();
	if (!first) return shared;
	for (let at = 1; at < first.length; at++)
		if (namespaces.every((each) => each[at] === first[at])) shared.add(at);
	return shared;
}

/** The texts the filter reads in a row: its namespace, key, query, nodes and words. */
export const storeTextsOf = (row: StoreRow): string[] => [
	namespaceWords(row.namespace),
	row.key ?? "",
	row.search?.query ?? "",
	...row.writers,
	...row.readers,
	(() => {
		const words = rowWordsOf(row);
		return [words.mark, words.text, words.rest].filter(Boolean).join(" ");
	})(),
];
