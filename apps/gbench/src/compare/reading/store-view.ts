// A run's store as readers, checks, judges and the page see it (store-capture §5): the seed it started on, each key's net
// change against it (one per key, a key left as it was not listed), the reads the seed did not cover, every store call in
// order. Keys are paired by namespace and key only: the bench never guesses two keys are one item.
import {
	BEFORE_NOT_READ,
	LARGE_NAMESPACE_ITEMS,
	opKindsOf,
	opKindsText,
	type StoreChange,
	type StoreItem,
	type StoreLine,
	type StoreRead,
	type StoreView,
	writeKindsText,
} from "@graph-bench/contracts";
import { seedResolved, undeclaredSearchHint } from "../../capture/reading";
import { plural } from "../../lib/plural";
import type { CaseSeed } from "../../records/reader";

/** What LangGraph's store returns of a search that gives no `limit`. */
const SEARCH_LIMIT = 10;

/** What a run started on: the namespaces taken whole, and their items. */
interface StartedOn {
	namespaces: string[][];
	/** The prefixes taken with everything under them. */
	subtrees?: string[][];
	items: StoreItem[];
}

const nsOf = (namespace: string[]) => JSON.stringify(namespace);
const keyOf = ({ namespace, key }: { namespace: string[]; key: string }) =>
	JSON.stringify([namespace, key]);

/**
 * A whole graph's case run as its readers and judges get it (T57): against the case's seed, its store lines after; none
 * where nothing was seeded or written. `start` reads the recorded run with its own lines, a replay with its own; the
 * seed's `{configurable.thread_id}` and `{configurable.run_id}` as the thread and run it ran on (T82, T97).
 */
export function caseStoreView(
	{ name, seed }: { name: string; seed?: CaseSeed },
	lines: readonly StoreLine[] = [],
	ran: { thread_id?: string; run_id?: string } = {},
	{ isReplay = false }: { isReplay?: boolean } = {},
): StoreView | undefined {
	return lines.length || seed?.namespaces.length
		? storeViewOf(
				seed
					? seedResolved(seed, { input: {}, configurable: ran })
					: { namespaces: [], items: [] },
				lines,
				{ seededFrom: name },
				{ isReplay },
			)
		: undefined;
}

/**
 * A search outside the seed's walked prefixes, said apart, never a miss: in a recorded run when it found items (T105,
 * V1-47); in a replay whatever it found, its store holding the seed alone (T128, V2-9). A semantic search stays a miss.
 */
const isSearchedOutside = (line: StoreLine, isReplay: boolean) =>
	Boolean(line.miss) &&
	line.op === "search" &&
	!line.query &&
	(isReplay || line.result.length > 0);

/**
 * The namespaces the seed is listed by (V4-5): those taken, then each an item sits in that none of them names (an item
 * taken under a subtree), so the list's sizes add up to the seed's items.
 */
const seedNamespacesOf = ({ namespaces, items }: StartedOn) => {
	const named = new Map(namespaces.map((each) => [JSON.stringify(each), each]));
	for (const { namespace } of items)
		if (!named.has(JSON.stringify(namespace)))
			named.set(JSON.stringify(namespace), namespace);
	return [...named.values()];
};

/** A search that lists its namespace whole, so what it left out is not there: no query, filter or offset, not full. */
const isWholeList = (line: StoreLine) =>
	line.op === "search" &&
	!line.query &&
	!line.filter &&
	!line.offset &&
	line.result.length < (line.limit ?? SEARCH_LIMIT);

export function storeViewOf(
	seed: StartedOn,
	lines: readonly StoreLine[],
	from: Pick<StoreView, "seededFrom" | "seedTakenAt"> = {},
	{ isReplay = false }: { isReplay?: boolean } = {},
): StoreView {
	// m4: a search under a namespace the seed holds (a declared prefix) is no read outside it, whatever the hook marked
	const isCovered = (line: StoreLine) =>
		line.op === "search" &&
		seed.namespaces.some((namespace) => isUnder(line.namespace, namespace));
	const isOutsideRead = (line: StoreLine) =>
		Boolean(line.miss) && !isCovered(line);
	const isFoundOutside = (line: StoreLine) =>
		isOutsideRead(line) && isSearchedOutside(line, isReplay);
	const before = new Map(
		seed.items.map(({ namespace, key, value }) => [
			keyOf({ namespace, key }),
			{ namespace, key, value },
		]),
	);
	const after = new Map<string, unknown>(
		[...before].map(([key, item]) => [key, item.value]),
	);
	const written = new Map<string, { namespace: string[]; key: string }>();
	// H-1: the keys written before the app read them: what the write replaced is not known, never guessed absent
	const unread = new Set<string>();
	const listed = [...(seed.subtrees ?? [])];
	const known = new Set([...before.keys(), ...seed.namespaces.map(nsOf)]);
	const unseen = new Set<StoreLine>();
	for (const line of lines) {
		if (isWholeList(line)) listed.push(line.namespace);
		if (line.op === "get") known.add(keyOf(line));
		if (line.op !== "put" && line.op !== "delete") continue;
		const at = keyOf(line);
		// from what the run did, not from the hook's mark alone: one before H-1 marked none
		const isKnown =
			known.has(at) ||
			known.has(nsOf(line.namespace)) ||
			listed.some((prefix) => isUnder(line.namespace, prefix)) ||
			(isReplay && !line.beforeNotRead);
		if (!isKnown) {
			unseen.add(line);
			unread.add(at);
		}
		known.add(at);
		written.set(at, { namespace: line.namespace, key: line.key });
		if (line.op === "put") after.set(at, line.value);
		else after.delete(at);
	}
	const changes = [...written].flatMap(([at, item]): StoreChange[] => {
		const was = before.get(at);
		const isThere = after.has(at);
		if (!was && unread.has(at))
			return [
				isThere
					? {
							...item,
							change: "write",
							beforeNotRead: true,
							after: after.get(at),
						}
					: { ...item, change: "remove", beforeNotRead: true },
			];
		if (!was)
			return isThere ? [{ ...item, change: "add", after: after.get(at) }] : [];
		if (!isThere) return [{ ...item, change: "remove", before: was.value }];
		return Bun.deepEquals(was.value, after.get(at))
			? []
			: [{ ...item, change: "edit", before: was.value, after: after.get(at) }];
	});
	const reads = lines.filter(
		(line): line is StoreRead =>
			isOutsideRead(line) && (line.op === "get" || line.op === "search"),
	);
	const foundOutside = reads.filter(isFoundOutside);
	return {
		seed: [...before.values()],
		seedNamespaces: seedNamespacesOf(seed).map((namespace) => {
			const size = seed.items.filter((item) =>
				Bun.deepEquals(item.namespace, namespace),
			).length;
			return {
				namespace,
				size,
				...(size > LARGE_NAMESPACE_ITEMS ? { large: size } : {}),
			};
		}),
		changes,
		misses: reads.filter((line) => !isFoundOutside(line)),
		...(foundOutside.length ? { searchedOutside: foundOutside } : {}),
		ops: lines.map((line) => ({
			step: line.step,
			node: line.node,
			seq: line.seq,
			op: line.op,
			namespace: line.namespace,
			...(line.op === "search"
				? {
						...(line.query ? { query: line.query } : {}),
						found: line.result.length,
					}
				: { key: line.key }),
			...(line.op === "get" ? { found: line.result ? 1 : 0 } : {}),
			...(isOutsideRead(line) && !isFoundOutside(line)
				? { miss: true as const }
				: {}),
			...(unseen.has(line) ? { beforeNotRead: true as const } : {}),
		})),
		...from,
	};
}

const text = (value: unknown) => JSON.stringify(value);

/** What a change line says after its address: `: {…}` added, `: before → after` edited, ` (was …)` removed; a write
 * whose before the app never read says so (H-1), `: {…} · before not read`. */
const changeWords = ({
	change,
	before,
	after,
	beforeNotRead,
}: StoreChange): string => {
	if (change === "remove")
		return beforeNotRead ? ` · ${BEFORE_NOT_READ}` : ` (was ${text(before)})`;
	if (change === "edit") return `: ${text(before)} → ${text(after)}`;
	return `: ${text(after)}${beforeNotRead ? ` · ${BEFORE_NOT_READ}` : ""}`;
};

/** `add ["profile_writes","u1"] "w-2": {…}` (keys and queries JSON-quoted, T96 #8), `edit … : before → after`, `remove … (was …)`,
 * `write … : {…} · before not read`. */
const changeLine = (change: StoreChange) =>
	`${change.change} ${text(change.namespace)} ${text(change.key)}${changeWords(change)}`;

/** `### store changes`, one line per change, for a reader that reads the run's final state (store-capture §5). */
export function storeChangesText({
	changes,
}: Pick<StoreView, "changes">): string {
	return ["### store changes", ...changes.map(changeLine)].join("\n");
}

const isUnder = (namespace: string[], prefix: string[]) =>
	prefix.every((part, at) => namespace[at] === part);

/** The seed items a run's reads reached, its sources (T55): a found get's key, a found search's namespace and under. */
function readItemsOf({ seed, ops }: Pick<StoreView, "seed" | "ops">) {
	const reads = ops.filter(
		(op) => (op.op === "get" || op.op === "search") && op.found,
	);
	return seed.filter((item) =>
		reads.some((read) =>
			read.op === "get"
				? read.key === item.key &&
					Bun.deepEquals(read.namespace, item.namespace)
				: isUnder(item.namespace, read.namespace),
		),
	);
}

/**
 * `### store read`: the seed items the runs of one pair read, each once (T55), what a judge checks an output against;
 * undefined when they read none.
 */
export function storeReadText(
	views: readonly (StoreView | undefined)[],
): string | undefined {
	const items = new Map(
		views
			.flatMap((view) => (view ? readItemsOf(view) : []))
			.map((item) => [keyOf(item), item]),
	);
	return items.size
		? [
				"### store read",
				...[...items.values()].map(
					({ namespace, key, value }) =>
						`${text(namespace)} ${text(key)}: ${text(value)}`,
				),
			].join("\n")
		: undefined;
}

/** The calls listed by `show … --store` before the rest are counted. */
const CALLS_SHOWN = 40;

/** The fix a miss or a large namespace is told with (store-capture §4). */
const SCOPE_FIX = 'gbench.json { "store": { "seed": [[…]] } }';

/** `show … --store` (CLI decision 11): the seed by namespace, every store call, the changes, the misses. */
export function storeViewLines(view: StoreView): string[] {
	const section = <T>(
		name: string,
		rows: readonly T[],
		line: (row: T) => string,
	) =>
		rows.length
			? [`${name} (${rows.length}):`, ...rows.map((row) => `  ${line(row)}`)]
			: [`${name}: none`];
	const callsLeft = view.ops.length - CALLS_SHOWN;
	const writes = opKindsOf(view).filter(
		({ op }) => op.op === "put" || op.op === "delete",
	);
	return [
		`seed: ${plural(view.seedNamespaces.length, "namespace")}, ${plural(view.seed.length, "item")}${view.seededFrom ? `, ${view.seededFrom}'s` : ""}${view.seedTakenAt ? `, taken ${view.seedTakenAt}` : ""}`,
		...view.seedNamespaces.map(
			({ namespace, size, large }) =>
				`  ${text(namespace)} ${size ? plural(size, "item") : "empty"}${large ? `: it looks shared; scope it in ${SCOPE_FIX}` : ""}`,
		),
		...section("calls", view.ops.slice(0, CALLS_SHOWN), (op) =>
			[
				`${op.seq} ${op.node}@${op.step} ${op.op} ${text(op.namespace)}`,
				op.key === undefined ? undefined : text(op.key),
				op.query ? text(op.query) : undefined,
				op.found === undefined ? undefined : `→ ${op.found}`,
				op.miss ? "miss" : undefined,
			]
				.filter(Boolean)
				.join(" "),
		).map((line, at) =>
			// G-8: every call counted, by op, whatever is listed
			at === 0 && view.ops.length
				? `calls (${view.ops.length}): ${opKindsText(view.ops)}`
				: line,
		),
		...(callsLeft > 0 ? [`  … ${callsLeft} more calls`] : []),
		// every write counted, as the page counts them; listed, what they left of each item
		writes.length
			? `changes (${writes.length}): ${writeKindsText(writes.map(({ kind }) => kind))}${writes.length === view.changes.length ? "" : ` · ${plural(view.changes.length, "item")} left changed`}`
			: "changes: none",
		...view.changes.map((change) => `  ${changeLine(change)}`),
		...(view.searchedOutside
			? section(
					"searched outside the seed",
					view.searchedOutside,
					(read) =>
						`${read.node}@${read.step} search ${text(read.namespace)}${read.op === "search" && read.filter ? ` ${text(read.filter)}` : ""}: a version may find items the original never read; declare it under store.seed`,
				)
			: []),
		...section(
			"misses",
			view.misses,
			(read) =>
				`${read.node}@${read.step} ${read.op} ${text(read.namespace)}${read.op === "get" ? ` ${text(read.key)}` : `${read.query ? ` ${text(read.query)}, a semantic search` : ""}${read.filter ? ` ${text(read.filter)}` : ""}`}: outside the seed; ${read.keyedBy ? `keyed by this run's own ${read.keyedBy}, which the seed names "{${read.keyedBy}}" (a kept run's seed does)` : read.op === "search" && !read.query ? `${undeclaredSearchHint(read.namespace)}, ${SCOPE_FIX}` : `widen it in ${SCOPE_FIX}`}`,
		),
	];
}
