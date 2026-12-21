// The store a case reads (store-capture §3–§5, §11): what the capture hook writes of a run's store calls, the seed a
// replay starts from, the case pool, and what readers, checks, judges and the page get of a run's store. Types only.

/** One op vocabulary everywhere (store-capture §5): on the hook's lines, in the view, on the page. */
export type StoreOpName = "get" | "search" | "put" | "delete" | "list";

export interface StoreItem {
	namespace: string[];
	key: string;
	value: unknown;
}

/** A read as a node made it, with what it found (store-capture §11). */
export type StoreRead =
	| { op: "get"; namespace: string[]; key: string; result: StoreItem | null }
	| {
			op: "search";
			namespace: string[];
			/** A semantic query: not reproduced on replay, the private store has no vectors (store-capture §4). */
			query?: string;
			filter?: Record<string, unknown>;
			offset?: number;
			limit?: number;
			result: StoreItem[];
	  }
	| { op: "list"; prefix: string[]; result: string[][] };

/** A write as a node made it (store-capture §11): `value: null` is a delete. */
export type StoreWrite = {
	op: "put";
	namespace: string[];
	key: string;
	value: unknown | null;
};

/** Where a run, and so a pool entry, came from (store-capture §3): the app's in-process hook, or an Agent Server. */
export type RunOrigin = "captured" | "served";

// ---------- the capture hook's lines (apps/gbench/capture/FORMAT.md, "Store capture lines") ----------

/** Every line's head, as FORMAT.md has it: `t` is epoch ms. */
interface CaptureLineHead {
	t: number;
	pid: number;
}

/** A served graph's invocation, nested or not: one pool entry (store-capture §3, §5). */
export interface InvokeLine extends CaptureLineHead {
	type: "invoke";
	/** The invocation's own LangGraph run id. */
	entry: string;
	/** The innermost served-graph invocation this one ran inside. */
	parentEntry?: string;
	/** A served graph id: `metadata.graph_id`, else the compiled graph's name. */
	graph: string;
	input: unknown;
	/** Ids removed; values that aren't data dropped. */
	configurable: Record<string, unknown>;
}

/** One store call, flat (store-capture §5), on the store as nodes see it, attributed to the innermost entry. */
export interface StoreLine extends CaptureLineHead {
	type: "store";
	entry: string;
	node: string;
	step: number;
	/** The call's order within its entry. */
	seq: number;
	op: StoreOpName;
	/** For `list`, the prefix listed. */
	namespace: string[];
	key?: string;
	query?: string;
	filter?: Record<string, unknown>;
	offset?: number;
	limit?: number;
	/** What a read found: `get` an item or null, `search` items, `list` namespaces. */
	result?: StoreItem | null | StoreItem[] | string[][];
	/** What a `put` wrote. */
	value?: unknown;
}

/** A namespace's content at its first touch within an entry, before the entry's first write there (store-capture §4). */
export interface Snapshot {
	namespace: string[];
	/** Item hashes, each written once as an item line. */
	items: string[];
	/** Set to the namespace's size when it holds more than 2,000 items: told, never cut. */
	large?: number;
}

export interface SnapshotLine extends CaptureLineHead, Snapshot {
	type: "snapshot";
	entry: string;
}

/** An item, written once per hash; no `entry` (store-capture §5). */
export interface ItemLine extends CaptureLineHead, StoreItem {
	type: "item";
	/** The hash of its namespace, key and value. */
	hash: string;
}

/** The size over which a snapshot's namespace is told as probably shared (store-capture §4, §14 decision 2). */
export const LARGE_NAMESPACE_ITEMS = 2000;

// ---------- the project's gbench.json, its store part (store-capture §4, §11) ----------

export interface ProjectSettings {
	/** Bumped by the project when its stored data's shape changes: a case recorded under another is stale. */
	dataVersion?: string;
	/** `{field}` is a value of the invocation's input; a declaration replaces the default scope for its literal prefix. */
	store?: { seed?: string[][] };
	/** `./case-labels.mjs`: `({ input, seed }) => string[]` of `key:value` tags, run once per entry at intake. */
	label?: string;
}

// ---------- the case pool (store-capture §3a, §11) ----------

export interface PoolEntry {
	case: string;
	graph: string;
	origin: RunOrigin;
	labels: string[];
	dataVersion?: string;
	inputHash: string;
	snapshotHash: string;
	/** Recorded under another `dataVersion` than the version's under test: named at `--check`, never replayed. */
	stale?: true;
}

/** A choice of cases from the pool, as `cases: { from, labels, balance, at most }` asks it. */
export interface PoolPick {
	labels?: string[];
	/** A label key the mix is balanced across. */
	balance?: string;
	atMost?: number;
}

/** The mix `--check` proposes: the cases chosen, and what is missing (`0 of 8 with stage:full`). */
export interface ProposedMix {
	chosen: string[];
	missing: string[];
}

/** A pool entry as the records keep it (`entries`): one served-graph invocation kept while recording was on. */
export interface PoolEntryRecord extends PoolEntry {
	/** The invocation's own LangGraph run id. */
	entry: string;
	parentEntry?: string;
	/** The run it was kept with: purged with it unless an experiment pinned it. */
	sourceRun: string;
	commitSha: string;
	input: unknown;
	configurable: Record<string, unknown>;
	/** The invocation's start, ISO: given back on replay as `configurable.gbench.at`. */
	startedAt: string;
	/** The label program's hash the labels were computed with: recomputed when it changes. */
	labelsHash?: string;
}

/** An item as the records keep it (`items`): once per hash of its namespace, key and value. */
export interface PoolItemRecord extends StoreItem {
	hash: string;
}

/** One namespace of an entry's snapshot as the records keep it (`snapshots`). */
export interface EntrySnapshotRecord extends Snapshot {
	entry: string;
}

// The pool's reads, declared here, written behind the records (`apps/gbench/src/records/`, with the schema bump, T6):
//   poolOf(records: Records, graph: string): PoolEntry[]        deduped by input and snapshot hash; stale kept apart
//   proposedMix(pool: PoolEntry[], pick: PoolPick): ProposedMix
//   seedOf(records: Records, caseName: string): StoreItem[]     the case's snapshot's items

// ---------- what readers, checks, judges and the page get of a run's store (store-capture §5) ----------

/** A key's net effect over the run, against the seed; a key left as it was is not listed. */
export interface StoreChange {
	namespace: string[];
	key: string;
	change: "add" | "edit" | "remove";
	/** The seed's value. */
	before?: unknown;
	/** The run's last write. */
	after?: unknown;
}

/** A namespace the seed holds, as taken: the page's seed headings. */
export interface SeedNamespace {
	namespace: string[];
	/** Items it held when taken; 0: taken whole and empty, so a read there finds nothing and is not a miss. */
	size: number;
	/** Over 2,000 items and not scoped in gbench.json: "looks shared", with the fix. */
	large?: number;
}

/** One store call of the run, in order: the Store tool's log and each item's operations. */
export interface StoreOp {
	step: number;
	node: string;
	seq: number;
	op: StoreOpName;
	namespace: string[];
	key?: string;
	query?: string;
	/** What a read found: 0 or 1 for `get`, the count for `search` and `list`. */
	found?: number;
	/** A read in a namespace the seed does not hold. */
	miss?: true;
}

/** A run's store as readers, checks, judges and the page see it (store-capture §5). */
export interface StoreView {
	/** "Before": the snapshot's items. */
	seed: StoreItem[];
	/** The seed's namespaces with their sizes, empty ones included. */
	seedNamespaces: SeedNamespace[];
	/** The run's net effect, one per key. */
	changes: StoreChange[];
	/** Reads outside the snapshot. */
	misses: StoreRead[];
	/** Every store call, in order. */
	ops: StoreOp[];
	/** A replay: the case whose seed it started from. */
	seededFrom?: string;
	/** A captured or served run: when its first namespace was taken, ISO. */
	seedTakenAt?: string;
}
