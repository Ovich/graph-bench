// The store capture's rows (store-capture §3, §3a, §4): each served-graph invocation the hook saw (an entry, a run of its
// own or the server run it joins), its store calls, the namespaces it took at first touch, the items they hold once
// each by hash, the reads that left its process. What they mean for a case is `cases/`'s; this is only the rows, and the
// pool's read of them.

import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type {
	DroppedKind,
	InvokeLine,
	ItemLine,
	NotHermeticLine,
	OutsideReadLine,
	PoolEntry,
	RunOrigin,
	SeedResolved,
	SnapshotLine,
	StoreItem,
	StoreLine,
} from "@graph-bench/contracts";
import { codeWords } from "../lib/code-words";
import { type CaseHashes, caseHashesOf } from "./case-hashes";
import { runIdsOf, seedTemplated } from "./seed-templated";

/** One served-graph invocation as kept: `runId` is the run row it lives on, its own (`entry`) or the server run it joins. */
export interface EntryRecord {
	entry: string;
	/** The root call's entry: first touches, and so the seed, are counted per root call. */
	root: string;
	parentEntry?: string;
	/** A nested entry's root seq at its start (T97 #3): its seed takes the root's writes up to it; none from older hooks. */
	rootSeq?: number;
	runId: string;
	thread?: string;
	graph: string;
	origin: RunOrigin;
	input: unknown;
	configurable: Record<string, unknown>;
	dropped?: string[];
	/** What each dropped value was (T137), by path; none from older hooks. */
	droppedKinds?: Record<string, DroppedKind>;
	/** The invoke's recursion limit (T139); none when it gave none, or from older hooks. */
	recursionLimit?: number;
	/** T113: the configurable's paths left out at capture as secret-shaped. */
	secretShaped?: string[];
	replay?: string;
	/** The invoke line's time, ISO. */
	startedAt: string;
	tags?: string[];
	tagsHash?: string;
	/** What gave its tags (T52): the tags program's mark and the tagging rule's version; a change of either re-tags it. */
	taggedBy?: TaggedBy;
	/** Its root call read what it had not taken nor written (another writer touched the store): the read named. */
	notHermetic?: Omit<NotHermeticLine, "type" | "t" | "pid">;
	/** A root's `store.seed` declarations as the hook resolved them (T76); none from older hooks. */
	seedResolved?: SeedResolved[];
}

/** The tags program's mark and the tagging rule's version an entry's tags were computed under (T52). */
interface TaggedBy {
	program: string;
	rule: number;
}

/** A pool entry with what the pool shows of its run: whose graph it ran inside, the checkout and commit it ran at. */
type PoolEntryShown = PoolEntry & {
	entry: string;
	/** Its own thread, or its run's; empty for none. */
	thread: string;
	/** The conversation it was in: its root application entry's thread, else that root's run (T131); never anything of the
	 * nested call's own config or input. */
	rootThread: string;
	/** What the tags of that conversation's turns say, in the order they were said, whichever of them are cases. */
	threadTags: string[];
	recording?: number;
	/** `fixes@1a2b3c4` (T15b): every checkout's runs are one pool, a case from changed code is told by it. */
	code: string;
	parentGraph?: string;
	startedAt: string;
	/** T51: when it was kept, its run's end (the invocation started earlier, a run of a minute earlier still). */
	keptAt: string;
	notHermetic?: true;
};

/** The run a pool entry is, as one is asked for: its start is the invocation's. */
export interface PoolRun {
	graphId: string;
	name: string;
	threadId: string;
	startedAt: string;
	recording?: number;
}

interface EntryRow {
	entry: string;
	root: string;
	parent_entry: string | null;
	root_seq: number | null;
	run_id: string;
	thread_id: string | null;
	graph_id: string;
	origin: RunOrigin;
	input: string | null;
	configurable: string;
	dropped: string | null;
	dropped_kinds: string | null;
	recursion_limit: number | null;
	secret_shaped: string | null;
	replay: string | null;
	started_at: string;
	tags: string | null;
	tags_hash: string | null;
	tags_program: string | null;
	tags_rule: number | null;
	not_hermetic: string | null;
	seed_resolved: string | null;
}

export const ENTRIES_TABLES = `
CREATE TABLE IF NOT EXISTS entries (
	entry TEXT PRIMARY KEY, root TEXT NOT NULL, parent_entry TEXT, run_id TEXT NOT NULL, thread_id TEXT, graph_id TEXT NOT NULL,
	origin TEXT NOT NULL, input TEXT, configurable TEXT NOT NULL, dropped TEXT, replay TEXT,
	started_at TEXT NOT NULL, tags TEXT, tags_hash TEXT, not_hermetic TEXT, tags_program TEXT, tags_rule INTEGER, seed_resolved TEXT, root_seq INTEGER, secret_shaped TEXT, dropped_kinds TEXT, recursion_limit INTEGER
);
CREATE INDEX IF NOT EXISTS entries_by_run ON entries (run_id);
CREATE INDEX IF NOT EXISTS entries_by_root ON entries (root);
CREATE TABLE IF NOT EXISTS store_ops (
	entry TEXT NOT NULL, seq INTEGER NOT NULL, node TEXT NOT NULL, step INTEGER NOT NULL, op TEXT NOT NULL,
	namespace TEXT NOT NULL, key TEXT, call TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (entry, seq)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS snapshots (
	entry TEXT NOT NULL, namespace TEXT NOT NULL, items TEXT NOT NULL, large INTEGER, subtree INTEGER, taken_at TEXT NOT NULL,
	PRIMARY KEY (entry, namespace)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS items (
	hash TEXT PRIMARY KEY, namespace TEXT NOT NULL, key TEXT NOT NULL, value TEXT, created_at TEXT, updated_at TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outside_reads (
	entry TEXT NOT NULL, node TEXT NOT NULL DEFAULT '', step INTEGER, kind TEXT NOT NULL, host TEXT NOT NULL,
	path TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, PRIMARY KEY (entry, at, kind, host, path)
) WITHOUT ROWID;
`;

/**
 * The run row an invoke line lives on, and where it came from (store-capture §3): a root entry of a server run joins
 * that run (its `run_id`, one run, never two); any other is a run of its own, keyed by its entry.
 */
export function entryRunOf(line: InvokeLine): {
	runId: string;
	origin: RunOrigin;
	joinsServerRun: boolean;
} {
	const joinsServerRun = Boolean(line.run_id && !line.parentEntry);
	return {
		runId: joinsServerRun ? (line.run_id as string) : line.entry,
		origin: line.run_id ? "server" : "app",
		joinsServerRun,
	};
}

const isoOf = (epochMs: number) => new Date(epochMs).toISOString();
const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");

/** An entry without what it was given: its input and `configurable`, most of its row, are parsed for no list. */
type EntryHead = Omit<EntryRecord, "input" | "configurable">;

const entryOf = (row: EntryRow): EntryRecord => ({
	...headOf(row),
	input: row.input === null ? undefined : JSON.parse(row.input),
	configurable: JSON.parse(row.configurable),
});

/** The columns `headOf` reads. */
const HEAD_COLUMNS = [
	"entry",
	"root",
	"parent_entry",
	"root_seq",
	"run_id",
	"thread_id",
	"graph_id",
	"origin",
	"dropped",
	"dropped_kinds",
	"recursion_limit",
	"secret_shaped",
	"replay",
	"started_at",
	"tags",
	"tags_hash",
	"tags_program",
	"tags_rule",
	"not_hermetic",
	"seed_resolved",
] as const;

const headOf = (row: Omit<EntryRow, "input" | "configurable">): EntryHead => ({
	entry: row.entry,
	root: row.root,
	...(row.parent_entry ? { parentEntry: row.parent_entry } : {}),
	...(row.root_seq !== null ? { rootSeq: row.root_seq } : {}),
	runId: row.run_id,
	...(row.thread_id ? { thread: row.thread_id } : {}),
	graph: row.graph_id,
	origin: row.origin,
	...(row.dropped ? { dropped: JSON.parse(row.dropped) } : {}),
	...(row.dropped_kinds ? { droppedKinds: JSON.parse(row.dropped_kinds) } : {}),
	...(row.recursion_limit !== null && row.recursion_limit !== undefined
		? { recursionLimit: row.recursion_limit }
		: {}),
	...(row.secret_shaped ? { secretShaped: JSON.parse(row.secret_shaped) } : {}),
	...(row.replay ? { replay: row.replay } : {}),
	startedAt: row.started_at,
	...(row.tags ? { tags: JSON.parse(row.tags) } : {}),
	...(row.tags_hash ? { tagsHash: row.tags_hash } : {}),
	...(row.tags_program && row.tags_rule !== null
		? { taggedBy: { program: row.tags_program, rule: row.tags_rule } }
		: {}),
	...(row.not_hermetic ? { notHermetic: JSON.parse(row.not_hermetic) } : {}),
	...(row.seed_resolved ? { seedResolved: JSON.parse(row.seed_resolved) } : {}),
});

/** An item of a seed, with its own times when the hook gave them (a replay keeps its recency order). */
type SeedItem = StoreItem & { created_at?: string; updated_at?: string };

/** The store an entry started on (store-capture §4): what a replay's private store is seeded with. */
interface EntrySeed {
	/** The namespaces taken, each whole: a read there finding nothing is no miss. */
	namespaces: string[][];
	/** Those taken with everything under them: a search under one is covered. */
	subtrees: string[][];
	items: SeedItem[];
}

/** An item's key in a seed: its namespace and key. */
const itemKeyOf = ({ namespace, key }: Pick<StoreItem, "namespace" | "key">) =>
	JSON.stringify([namespace, key]);

/** A seed in one word: its namespaces and items, each in a fixed order. */
const seedHashOf = (seed: EntrySeed) =>
	sha256(
		JSON.stringify([
			seed.namespaces.map((each) => JSON.stringify(each)).sort(),
			seed.items
				.map((each) => JSON.stringify([each.namespace, each.key, each.value]))
				.sort(),
		]),
	);

export function entryReadsOf(database: Database) {
	/** The entries a `WHERE` clause (its order and limit too) gives. */
	const entriesWhere = (where: string, ...values: string[]): EntryRecord[] =>
		database
			.query<EntryRow, string[]>(`SELECT * FROM entries WHERE ${where}`)
			.all(...values)
			.map(entryOf);
	const get = (entry: string): EntryRecord | undefined =>
		entriesWhere("entry = ?", entry)[0];
	/**
	 * The store as the entry started on it (store-capture §4): its root call's snapshots, each namespace as first
	 * touched, the items of its partial snapshots unioned (T94 #1); a nested entry also the writes its call tree made
	 * before it started, by `seq`. Only a namespace taken whole is listed as covered.
	 */
	const seedOf = (
		entry: EntryRecord,
		/** Told of an item a snapshot names that is not held: written after it, or never. */
		onMissing: () => void = () => undefined,
	): EntrySeed => {
		const taken = database
			.query<
				{
					namespace: string;
					items: string;
					subtree: number | null;
					partial: number | null;
				},
				[string]
			>(
				`SELECT s.namespace, s.items, s.subtree, s.partial FROM snapshots s JOIN entries e ON e.entry = s.entry
				WHERE e.root = ? ORDER BY s.taken_at, s.namespace`,
			)
			.all(entry.root);
		const namespaces = new Map<
			string,
			{ items: string[]; subtree: boolean; whole: boolean }
		>();
		for (const each of taken) {
			const items = JSON.parse(each.items) as string[];
			const held = namespaces.get(each.namespace);
			if (!held)
				namespaces.set(each.namespace, {
					items,
					subtree: each.subtree === 1,
					whole: each.partial !== 1,
				});
			else if (!held.whole) {
				// taken in part, then whole (a declared walk after an undeclared read): whole wins, items unioned (T111 R1)
				held.items = [...new Set([...held.items, ...items])];
				held.whole = each.partial !== 1;
				held.subtree ||= each.subtree === 1;
			}
		}
		const byKey = new Map<string, SeedItem>();
		const item = database.query<
			{
				namespace: string;
				key: string;
				value: string | null;
				created_at: string | null;
				updated_at: string | null;
			},
			[string]
		>(
			"SELECT namespace, key, value, created_at, updated_at FROM items WHERE hash = ?",
		);
		for (const { items } of namespaces.values())
			for (const hash of items) {
				const row = item.get(hash);
				if (!row) {
					onMissing();
					continue;
				}
				const held = {
					namespace: JSON.parse(row.namespace) as string[],
					key: row.key,
					value: row.value === null ? null : JSON.parse(row.value),
					...(row.created_at ? { created_at: row.created_at } : {}),
					...(row.updated_at ? { updated_at: row.updated_at } : {}),
				};
				byKey.set(itemKeyOf(held), held);
			}
		if (entry.entry !== entry.root)
			for (const write of database
				.query<
					{
						op: string;
						namespace: string;
						key: string;
						call: string;
						at: string;
					},
					[string, string | number]
				>(
					`SELECT o.op, o.namespace, o.key, o.call, o.at FROM store_ops o JOIN entries e ON e.entry = o.entry
					WHERE e.root = ? AND ${entry.rootSeq === undefined ? "o.at < ?" : "o.seq <= ?"} AND o.op IN ('put', 'delete') ORDER BY o.seq`,
				)
				// by seq (T97 #3): a put in the nested invoke's own millisecond is before it; by time from older hooks
				.all(entry.root, entry.rootSeq ?? entry.startedAt)) {
				const written = {
					namespace: JSON.parse(write.namespace) as string[],
					key: write.key,
				};
				const before = byKey.get(itemKeyOf(written));
				if (write.op === "delete") byKey.delete(itemKeyOf(written));
				else
					byKey.set(itemKeyOf(written), {
						...written,
						value: (JSON.parse(write.call) as { value?: unknown }).value,
						created_at: before?.created_at ?? write.at,
						updated_at: write.at,
					});
			}
		const parsed = [...namespaces]
			.filter(([, held]) => held.whole)
			.map(([name, held]) => ({
				namespace: JSON.parse(name) as string[],
				...held,
			}));
		return {
			namespaces: parsed.map(({ namespace }) => namespace),
			subtrees: parsed
				.filter(({ subtree }) => subtree)
				.map(({ namespace }) => namespace),
			items: [...byKey.values()],
		};
	};
	/** Two entries with the same input on the same seed are one case, whatever thread they ran on: the seed hashed with
	 * the run's own thread and run id named by their placeholders (T89). */
	const keptHashesOf = caseHashesOf(database);
	const hashesOf = (
		at: Pick<EntryRecord, "entry" | "root">,
		/** The whole entry, read only when its hashes are worked out. */
		read: () => EntryRecord,
	): CaseHashes =>
		keptHashesOf(at, () => {
			const entry = read();
			let isSettled = true;
			const seed = seedOf(entry, () => {
				isSettled = false;
			});
			return {
				hashes: {
					inputHash: sha256(JSON.stringify(entry.input ?? null)),
					snapshotHash: seedHashOf(seedTemplated(seed, runIdsOf(entry))),
				},
				isSettled,
			};
		});
	return {
		entries: {
			get,
			seedOf: (entry: EntryRecord): EntrySeed => seedOf(entry),
			hashesOf: (entry: EntryRecord): CaseHashes =>
				hashesOf(entry, () => entry),
			/** The hashes of an entry read without its input, which is read only when they are worked out. */
			hashesOfHead: (head: EntryHead): CaseHashes =>
				hashesOf(head, () => get(head.entry) as EntryRecord),
			/** The runs of the entries nested in a root run's call tree (T105: a failed seeded root fails them too). */
			nestedRunsOf: (runId: string): string[] =>
				database
					.query<{ run_id: string }, [string]>(
						`SELECT n.run_id FROM entries r JOIN entries n ON n.root = r.entry AND n.entry != r.entry
						WHERE r.run_id = ? AND r.parent_entry IS NULL`,
					)
					.all(runId)
					.map((row) => row.run_id),
			/** How many items are held, each once by hash. */
			itemCount: (): number =>
				database
					.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM items")
					.get()?.count ?? 0,
			/** The entries of a root call: what a new line of it may change. */
			ofRoot: (root: string): EntryRecord[] => entriesWhere("root = ?", root),
			/** The run an entry was made in, nothing else of it read. */
			runIdOf: (entry: string): string | undefined =>
				database
					.query<{ run_id: string }, [string]>(
						"SELECT run_id FROM entries WHERE entry = ?",
					)
					.get(entry)?.run_id,
			/** The size of an output the hook kept none of, past its cap (T134); none otherwise. */
			outputCutOf: (entry: string): number | undefined =>
				database
					.query<{ output_cut: number | null }, [string]>(
						"SELECT output_cut FROM entries WHERE entry = ?",
					)
					.get(entry)?.output_cut ?? undefined,
			/** Why the hook kept no step of an app's run, a run's id being its entry; none when it kept them or never said. */
			stepsOutOf: (runId: string): string | undefined =>
				database
					.query<{ steps_out: string | null }, [string]>(
						"SELECT steps_out FROM entries WHERE entry = ?",
					)
					.get(runId)?.steps_out ?? undefined,
			/** Each reason the hook gave for keeping no step of a run, and of how many. */
			stepsOut: (): { why: string; runs: number }[] =>
				database
					.query<{ why: string; runs: number }, []>(
						"SELECT steps_out AS why, COUNT(*) AS runs FROM entries WHERE steps_out IS NOT NULL GROUP BY steps_out",
					)
					.all(),
			/** The entry and every one nested under it: their store calls are its run's, numbered across them (T124, T130). */
			treeOf: (entry: EntryRecord): string[] => {
				const children = Map.groupBy(
					entriesWhere("root = ?", entry.root),
					(each) => each.parentEntry ?? "",
				);
				const tree = [entry.entry];
				for (const at of tree)
					for (const child of children.get(at) ?? []) tree.push(child.entry);
				return tree;
			},
			/** The tags an entry was given under this hash and rule, when one was: a duplicate takes them, the program not run. */
			tagsUnder: (tagsHash: string, rule: number): string[] | undefined => {
				const row = database
					.query<{ tags: string }, [string, number]>(
						"SELECT tags FROM entries WHERE tags_hash = ? AND tags_rule = ? AND tags IS NOT NULL LIMIT 1",
					)
					.get(tagsHash, rule);
				return row ? JSON.parse(row.tags) : undefined;
			},
			/** Every entry kept with a run, none of a replay. */
			kept: (): EntryRecord[] =>
				entriesWhere("replay IS NULL ORDER BY started_at"),
			/** T115: the kept entries no tags program has tagged yet. */
			untagged: (): EntryRecord[] =>
				entriesWhere(
					"replay IS NULL AND tags_hash IS NULL ORDER BY started_at",
				),
			/** A replay's entries: its store lines become the sample's store. */
			ofReplay: (replay: string): EntryRecord[] =>
				entriesWhere("replay = ?", replay),
			/** The run whose node invoked the entry `ofRun` gives, as only its id: nothing of either entry parsed (P-2). */
			outerRunIdOf: (runId: string): string | undefined =>
				database
					.query<{ outer: string | null }, [string]>(
						`SELECT (SELECT p.run_id FROM entries p WHERE p.entry = e.parent_entry) AS outer FROM entries e
						WHERE e.run_id = ? ORDER BY e.parent_entry IS NOT NULL, e.started_at LIMIT 1`,
					)
					.get(runId)?.outer ?? undefined,
			/** The entry a run row is: its own, or the server run's root entry. */
			ofRun: (runId: string): EntryRecord | undefined =>
				entriesWhere(
					"run_id = ? ORDER BY parent_entry IS NOT NULL, started_at LIMIT 1",
					runId,
				)[0],
			/** What a run was given: an app's run is given its input by the app, and the hook's line of it holds what it was. */
			inputOf: (run: { runId: string; input?: unknown }): unknown =>
				run.input === undefined
					? entriesWhere(
							"run_id = ? ORDER BY parent_entry IS NOT NULL, started_at LIMIT 1",
							run.runId,
						)[0]?.input
					: run.input,
			/** Its store calls, in order, as the hook wrote them. */
			storeOps: (entry: string): StoreLine[] =>
				database
					.query<
						{
							seq: number;
							node: string;
							step: number;
							op: string;
							namespace: string;
							key: string | null;
							call: string;
							at: string;
						},
						[string]
					>("SELECT * FROM store_ops WHERE entry = ? ORDER BY seq")
					.all(entry)
					.map(
						(row) =>
							({
								...(JSON.parse(row.call) as object),
								type: "store",
								t: Date.parse(row.at),
								pid: 0,
								entry,
								seq: row.seq,
								node: row.node,
								step: row.step,
								op: row.op,
								namespace: JSON.parse(row.namespace),
								...(row.key === null ? {} : { key: row.key }),
							}) as StoreLine,
					),
			outsideReads: (
				entry: string,
			): Omit<OutsideReadLine, "type" | "t" | "pid">[] =>
				database
					.query<
						{
							node: string;
							step: number | null;
							kind: "http" | "tcp";
							host: string;
							path: string;
						},
						[string]
					>(
						"SELECT node, step, kind, host, path FROM outside_reads WHERE entry = ? ORDER BY at",
					)
					.all(entry)
					.map((row) => ({
						entry,
						...(row.node ? { node: row.node } : {}),
						...(row.step === null ? {} : { step: row.step }),
						kind: row.kind,
						host: row.host,
						...(row.path ? { path: row.path } : {}),
					})),
		},
	};
}

type EntryReads = ReturnType<typeof entryReadsOf>;

/**
 * A graph's entries kept with a run that succeeded, none of a replay, one per case: an identical input on an identical
 * seed counted once, the newest kept, the others its history (T89), each with the one it was counted as; newest first.
 * Of those `isAsked` alone: one asked for never stands behind one that was not.
 */
function casesOf(
	database: Database,
	reads: EntryReads,
	graph: string,
	isAsked: (run: PoolRun) => boolean = () => true,
) {
	const rows = database
		.query<
			Omit<EntryRow, "input" | "configurable"> & {
				case_name: string;
				parent_graph: string | null;
				kept_at: string | null;
				branch: string | null;
				commit_sha: string;
				recording: number | null;
				thread: string;
				root_thread: string;
			},
			[string]
		>(
			`SELECT ${HEAD_COLUMNS.map((column) => `e.${column}`).join(", ")}, r.name AS case_name, r.ended_at AS kept_at, p.graph_id AS parent_graph, r.branch, r.commit_sha, r.recording,
			COALESCE(NULLIF(e.thread_id, ''), r.thread_id) AS thread, COALESCE(NULLIF(t.thread_id, ''), t.run_id, NULLIF(e.thread_id, ''), e.entry) AS root_thread FROM entries e
			JOIN runs r ON r.run_id = e.run_id AND r.graph_id = e.graph_id
			LEFT JOIN entries p ON p.entry = e.parent_entry
			LEFT JOIN entries t ON t.entry = e.root
			WHERE e.graph_id = ? AND e.replay IS NULL AND r.status = 'success' ORDER BY e.started_at DESC, e.rowid DESC`,
		)
		.all(graph);
	const threadTags = new Map<string, string[]>();
	for (const { root_thread, tags } of rows.toReversed())
		if (tags)
			threadTags.set(root_thread, [
				...(threadTags.get(root_thread) ?? []),
				...JSON.parse(tags),
			]);
	const asked = rows.filter((row) =>
		isAsked({
			graphId: graph,
			name: row.case_name,
			threadId: row.thread,
			startedAt: row.started_at,
			...(row.recording === null ? {} : { recording: row.recording }),
		}),
	);
	const newest = new Map<string, EntryHead>();
	const history: { entry: EntryHead; countedAs: EntryHead }[] = [];
	const kept: {
		row: (typeof rows)[number];
		entry: EntryHead;
		hashes: CaseHashes;
	}[] = [];
	for (const row of asked) {
		const entry = headOf(row);
		const hashes = reads.entries.hashesOfHead(entry);
		const same = `${hashes.inputHash}/${hashes.snapshotHash}`;
		const countedAs = newest.get(same);
		if (countedAs) history.push({ entry, countedAs });
		else {
			newest.set(same, entry);
			kept.push({ row, entry, hashes });
		}
	}
	return { kept, history, threadTags };
}

/** The pool (store-capture §3a): a graph's cases, those of the runs asked for, oldest first. */
export function poolOf(
	database: Database,
	reads: EntryReads,
	graph: string,
	isAsked?: (run: PoolRun) => boolean,
): PoolEntryShown[] {
	const { kept, threadTags } = casesOf(database, reads, graph, isAsked);
	return kept.reverse().map(({ row, entry, hashes }) => {
		return {
			case: row.case_name,
			entry: entry.entry,
			thread: row.thread,
			rootThread: row.root_thread,
			...(row.recording === null ? {} : { recording: row.recording }),
			code: codeWords({
				commit: row.commit_sha,
				...(row.branch ? { branch: row.branch } : {}),
			}),
			graph,
			origin: entry.origin,
			tags: entry.tags ?? [],
			threadTags: threadTags.get(row.root_thread) ?? [],
			...hashes,
			...(row.parent_graph ? { parentGraph: row.parent_graph } : {}),
			startedAt: entry.startedAt,
			keptAt: row.kept_at ?? entry.startedAt,
			...(entry.notHermetic ? { notHermetic: true as const } : {}),
		};
	});
}

/** The meta mark of the case hash that names the run's own ids by placeholder (T89): the pool re-hashed once under it. */
const CASE_HASH_KEY = "case_hash";

/** T89, once per records: how many kept runs were told apart from another's case only by their own thread or run id in
 * the seed's hash, and are counted as it now; 0 after. */
export function casesFoldedOnce(database: Database, reads: EntryReads): number {
	const isFirst =
		database.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", [
			CASE_HASH_KEY,
			"thread-templated",
		]).changes > 0;
	if (!isFirst) return 0;
	const literalHashOf = ({ entry }: EntryHead) =>
		seedHashOf(reads.entries.seedOf(reads.entries.get(entry) as EntryRecord));
	const literalsOf = new Map<string, Set<string>>();
	let folded = 0;
	for (const { graph_id } of database
		.query<{ graph_id: string }, []>(
			"SELECT DISTINCT graph_id FROM entries WHERE replay IS NULL",
		)
		.all())
		for (const { entry, countedAs } of casesOf(database, reads, graph_id)
			.history) {
			const literals =
				literalsOf.get(countedAs.entry) ?? new Set([literalHashOf(countedAs)]);
			literalsOf.set(countedAs.entry, literals);
			const literal = literalHashOf(entry);
			if (literals.has(literal)) continue;
			literals.add(literal);
			folded++;
		}
	return folded;
}

export function entryWritesOf(database: Database) {
	return {
		entries: {
			/** An invoke line, on the run row it lives on; false when it is held already (its file read again). `seeded`: a
			 * `run --seed` run's line, its replay mark taken off by the intake (T83). */
			add: (line: InvokeLine, seeded = false): boolean => {
				const { runId, origin: lineOrigin } = entryRunOf(line);
				const origin: RunOrigin = seeded ? "seeded" : lineOrigin;
				return (
					database.run(
						`INSERT OR IGNORE INTO entries (entry, root, parent_entry, run_id, thread_id, graph_id, origin, input,
						configurable, dropped, replay, started_at, seed_resolved, root_seq, secret_shaped, dropped_kinds, recursion_limit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						[
							line.entry,
							line.root_run_id,
							line.parentEntry ?? null,
							runId,
							line.thread ?? null,
							line.graph,
							origin,
							line.input === undefined ? null : JSON.stringify(line.input),
							JSON.stringify(line.configurable ?? {}),
							line.dropped?.length ? JSON.stringify(line.dropped) : null,
							line.replay ?? null,
							isoOf(line.t),
							line.seedResolved ? JSON.stringify(line.seedResolved) : null,
							line.parentEntry ? (line.seq ?? null) : null,
							line.secretShaped?.length
								? JSON.stringify(line.secretShaped)
								: null,
							line.droppedKinds ? JSON.stringify(line.droppedKinds) : null,
							line.recursionLimit ?? null,
						],
					).changes > 0
				);
			},
			addStoreCall: (line: StoreLine) => {
				const { type, t, pid, entry, seq, node, step, op, namespace, ...call } =
					line;
				const key = "key" in call ? call.key : null;
				database.run(
					"INSERT OR IGNORE INTO store_ops (entry, seq, node, step, op, namespace, key, call, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
					[
						entry,
						seq,
						node,
						step,
						op,
						JSON.stringify(namespace),
						key,
						JSON.stringify(call),
						isoOf(t),
					],
				);
			},
			addSnapshot: (line: SnapshotLine) => {
				const namespace = JSON.stringify(line.namespace);
				// a snapshot of a namespace the entry took in part joins it, its items unioned (T94 #1); a whole one makes it
				// whole (T111 R1)
				const held = database
					.query<{ items: string }, [string, string]>(
						"SELECT items FROM snapshots WHERE entry = ? AND namespace = ? AND partial = 1",
					)
					.get(line.entry, namespace);
				if (held) {
					const items = [
						...new Set([
							...(JSON.parse(held.items) as string[]),
							...line.items,
						]),
					];
					database.run(
						`UPDATE snapshots SET items = ?, partial = ?, subtree = COALESCE(?, subtree), large = COALESCE(?, large)
						WHERE entry = ? AND namespace = ?`,
						[
							JSON.stringify(items),
							line.partial ? 1 : null,
							line.subtree ? 1 : null,
							line.large ?? null,
							line.entry,
							namespace,
						],
					);
					return;
				}
				database.run(
					"INSERT OR IGNORE INTO snapshots (entry, namespace, items, large, subtree, partial, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					[
						line.entry,
						namespace,
						JSON.stringify(line.items),
						line.large ?? null,
						line.subtree ? 1 : null,
						line.partial ? 1 : null,
						isoOf(line.t),
					],
				);
			},
			addItem: (line: ItemLine) =>
				database.run(
					"INSERT OR IGNORE INTO items (hash, namespace, key, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
					[
						line.hash,
						JSON.stringify(line.namespace),
						line.key,
						line.value === undefined ? null : JSON.stringify(line.value),
						line.created_at ?? null,
						line.updated_at ?? null,
					],
				),
			addOutsideRead: (line: OutsideReadLine) =>
				database.run(
					"INSERT OR IGNORE INTO outside_reads (entry, node, step, kind, host, path, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					[
						line.entry,
						line.node ?? "",
						line.step ?? null,
						line.kind,
						line.host,
						line.path ?? "",
						isoOf(line.t),
					],
				),
			/** The root call read what it had not taken nor written: kept on the entry the read was of. */
			/** An output past the hook's cap: its size kept, to be said (T134). */
			setOutputCut: (entry: string, bytes: number) =>
				database.run("UPDATE entries SET output_cut = ? WHERE entry = ?", [
					bytes,
					entry,
				]),
			setStepsOut: (entry: string, why: string) =>
				database.run("UPDATE entries SET steps_out = ? WHERE entry = ?", [
					why,
					entry,
				]),
			setNotHermetic: ({ type, t, pid, ...read }: NotHermeticLine) =>
				database.run("UPDATE entries SET not_hermetic = ? WHERE entry = ?", [
					JSON.stringify(read),
					read.entry,
				]),
			setTags: (
				entry: string,
				tags: string[],
				tagsHash: string,
				by: TaggedBy,
			) =>
				database.run(
					"UPDATE entries SET tags = ?, tags_hash = ?, tags_program = ?, tags_rule = ? WHERE entry = ?",
					[JSON.stringify(tags), tagsHash, by.program, by.rule, entry],
				),
		},
	};
}
