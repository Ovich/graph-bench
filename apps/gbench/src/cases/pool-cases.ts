// A whole graph's cases (store-capture §3, §3a, §6): all of its pool, narrowed by `cases: { from, tags }`,
// each an invocation kept while recording was on, replayed as its input on a new thread on a private store seeded as it
// started. What a replay can't reproduce is told per case, never silently.
import {
	type CasesFromPool,
	LARGE_NAMESPACE_ITEMS,
	type StoreItem,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import {
	type CaseRecord,
	type CaseSeed,
	type EntryRecord,
	type Records,
	runIdsOf,
	seedTemplated,
} from "../records";
import { caseSourcesOf, isRunOf, type WhileOpen } from "./case-sources";
import { type ListedCase, sameOf, tagValueOf } from "./fair-order";
import type { RecordedCases } from "./recorded-cases";
import {
	isUnder,
	searchOutsideSeedHint,
	seedDeclaredIn,
	seedMissLines,
} from "./seed-placeholders";

/** T113: what a replay sends without, said by start and by show: the configurable's keys left out at capture,
 * named, never their values. */
export const secretShapedLine = (paths: readonly string[]): string =>
	`configurable: ${paths.length} key${paths.length === 1 ? "" : "s"} left out at capture (secret-shaped): ${paths.map((path) => path.replace(/^configurable\./, "")).join(", ")}; a replay sends it without them`;

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

export interface PooledCases extends RecordedCases {
	/** Every case that can be replayed, the oldest first; `cases` holds those looked into. */
	listed: ListedCase[];
	/** What a replay of the cases looked into does not reproduce, a line each: told, never refused. */
	told: string[];
	/** The hosts and nodes those cases reached outside the process, `node → host`. */
	outside: string[];
}

export interface PoolAsked extends WhileOpen {
	/** The cases looked into, by name, their seeds and their runs read whole; none, only listed. */
	only?: readonly string[];
}

type Pooled = ReturnType<Records["poolOf"]>[number];

export function pooledCases(
	records: Records,
	graph: string,
	pick: CasesFromPool,
	{ only = [], ...open }: PoolAsked,
): PooledCases {
	const sources = caseSourcesOf(pick.from) ?? [];
	const pool = records.poolOf(graph, (run) =>
		sources.some((source) => isRunOf(source, run, open)),
	);
	const tagged = pool.filter((entry) =>
		(pick.tags ?? []).every((tag) => entry.tags.includes(tag)),
	);
	const nameOf = namesOf(records, graph, tagged);
	const listed = tagged.map((entry): ListedCase => {
		const group = tagValueOf(entry.tags, "group");
		return {
			name: nameOf(entry),
			run: entry.case,
			// T131: its group, else its root application entry's thread, as `conversationOf` reads the case it makes
			conversation: group || entry.rootThread,
			...(group ? { group } : {}),
			startedAt: entry.startedAt,
			sameAs: sameOf(entry),
		};
	});
	const looked = new Set(only);
	const picked = tagged.filter((entry) => looked.has(nameOf(entry)));
	const found: PooledCases = {
		cases: picked.map((entry) => caseOf(records, graph, entry, nameOf(entry))),
		listed,
		refused: [],
		silent: [],
		told: [],
		outside: [],
	};
	if (picked.length) toldOf(records, graph, found, picked);
	return found;
}

/** The store as the invocation started on it, and what that covers: each namespace whole, each searched prefix's subtree,
 * each get that found nothing; a namespace keyed by its thread or run id by its placeholder (T82). */
function seedOf(records: Records, entry: EntryRecord): CaseSeed {
	const { namespaces, subtrees, items } = records.entries.seedOf(entry);
	// every get of the root call's tree that found a key the tree had not written: a nested graph's too (T111)
	const written = new Set<string>();
	const absent = records.entries
		.ofRoot(entry.root)
		.flatMap(({ entry: each }) => records.entries.storeOps(each))
		.sort((one, other) => one.seq - other.seq)
		.flatMap((op) => {
			if (op.op === "search") return [];
			const address = JSON.stringify([op.namespace, op.key]);
			if (op.op !== "get") written.add(address);
			return op.op === "get" && op.result === null && !written.has(address)
				? [{ namespace: op.namespace, key: op.key }]
				: [];
		});
	return seedTemplated(
		{
			namespaces,
			...(subtrees.length ? { subtrees } : {}),
			...(absent.length ? { absent } : {}),
			items,
		},
		runIdsOf(entry),
	);
}

/** The case of a pool entry: held already when an experiment pinned it, else drafted. */
function caseOf(
	records: Records,
	graph: string,
	pooled: Pooled,
	name: string,
): CaseRecord {
	const held = records.cases.ofTask(graph, pooled.case, pooled.entry);
	if (held) return held;
	const entry = records.entries.get(pooled.entry) as EntryRecord;
	const run = records.runs.get({ graphId: graph, name: pooled.case });
	const group = tagValueOf(pooled.tags, "group");
	return {
		name,
		graph,
		node: graph,
		namespace: "",
		sourceRun: pooled.case,
		thread: pooled.rootThread,
		taskId: entry.entry,
		step: 0,
		input: entry.input,
		asNode: "__start__",
		configurable: entry.configurable,
		startedAt: entry.startedAt,
		calls: run
			? Calls.read(records, run).filter(({ record }) => record.kind === "model")
					.length
			: 0,
		seed: seedOf(records, entry),
		...(group ? { group } : {}),
		...(entry.recursionLimit ? { recursionLimit: entry.recursionLimit } : {}),
		added: "",
	};
}

/** The names a scheme gives a run: `r4`, then `<graph>-r4`, then `<graph>-r4-<k>`. */
const namingsOf = (graph: string, run: string) => (k: number) =>
	([run, `${graph}-${run}`][k - 1] ?? `${graph}-${run}-${k}`).replace(
		/[^\w.-]+/g,
		"-",
	);

/**
 * V5-m9: the names of a pool's cases, those pinned already theirs, the others by one scheme for them all: `r4`;
 * `<graph>-r4` for every one where a step case has one of their names already; past that, each the first free.
 */
function namesOf(
	records: Records,
	graph: string,
	pool: readonly Pooled[],
): (entry: Pooled) => string {
	const there = records.cases.names();
	const taken = new Set(there.map(({ name }) => name));
	const isFree = (name: string) => !taken.has(name);
	const heldAs = new Map(
		there
			.filter((each) => each.graph === graph)
			.map(({ sourceRun, taskId, name }) => [`${sourceRun}\n${taskId}`, name]),
	);
	const heldName = ({ case: run, entry }: Pooled) =>
		heldAs.get(`${run}\n${entry}`);
	const fresh = pool
		.filter((each) => !heldName(each))
		.map(({ case: run }) => namingsOf(graph, run));
	const scheme = [1, 2].find((k) => fresh.every((named) => isFree(named(k))));
	const names = new Map(
		pool.map((each) => {
			const named = namingsOf(graph, each.case);
			let k = scheme ?? 1;
			while (!scheme && !isFree(named(k))) k++;
			return [each.entry, heldName(each) ?? named(k)] as const;
		}),
	);
	return ({ entry }) => names.get(entry) ?? "";
}

/** What a replay of the chosen cases won't reproduce (§6, §7), each said once with the cases it holds for. */
function toldOf(
	records: Records,
	graph: string,
	found: PooledCases,
	picked: readonly Pooled[],
): void {
	const runOf = new Map(
		records.runs
			.heads({ graphId: graph, limit: RUNS_READ })
			.map((run) => [run.name, run]),
	);
	const byReason = new Map<string, string[]>();
	const tell = (why: string, name: string) =>
		byReason.set(why, [...(byReason.get(why) ?? []), name]);
	const outside = new Set<string>();
	// V8-5: what the seed in force declares already is told to be recorded again, never to be declared
	const declarations = seedDeclaredIn(records);
	for (const pooled of picked) {
		const entry = records.entries.get(pooled.entry);
		if (!entry) continue;
		const run = runOf.get(pooled.case);
		const thread = entry.thread ?? run?.threadId;
		if (
			thread &&
			[...runOf.values()].some(
				(each) =>
					each.threadId === thread &&
					each.startedAt < (run?.startedAt ?? entry.startedAt),
			)
		)
			tell(
				"earlier turns not replayed: replayed as its input on a new thread",
				pooled.case,
			);
		for (const op of records.entries.storeOps(entry.entry))
			if (op.op === "search" && op.query)
				tell(
					`semantic query not reproduced (search ${JSON.stringify(op.namespace)} ${JSON.stringify(op.query)}): the private store has no vectors`,
					pooled.case,
				);
		const taken = records.entries.seedOf(entry);
		const searchedOutside = new Map(
			records.entries
				.storeOps(entry.entry)
				.filter(
					(op) =>
						op.op === "search" &&
						!taken.subtrees.some((prefix) => isUnder(op.namespace, prefix)),
				)
				.map((op) => [JSON.stringify(op.namespace), op.namespace]),
		);
		for (const namespace of searchedOutside.values())
			tell(searchOutsideSeedHint(declarations, namespace), pooled.case);
		for (const [namespace, size] of namespaceSizes(taken.items))
			if (size > LARGE_NAMESPACE_ITEMS)
				tell(
					`${namespace} has ${size.toLocaleString("en-US")} items: it looks shared; scope it in gbench.json: { "store": { "seed": [${namespace.replace(/]$/, ', "{userId}"]')}] } }`,
					pooled.case,
				);
		const templated = seedTemplated(taken, runIdsOf(entry)).namespaces;
		for (const namespace of templated.filter(
			(each, at) =>
				JSON.stringify(each) !== JSON.stringify(taken.namespaces[at]),
		))
			tell(
				`store namespace ${JSON.stringify(namespace)} is keyed by the run's own id: seeded through its placeholder, each replay reading its own`,
				pooled.case,
			);
		if (entry.notHermetic) tell(notHermeticWords(records, entry), pooled.case);
		// T137: a function the input carried is what a replay can't give back: a likely blocker, said first
		const functions = Object.entries(entry.droppedKinds ?? {})
			.filter(([, kind]) => kind === "function")
			.map(([path]) => path);
		for (const path of functions)
			tell(
				`${LIKELY_BLOCKER}${path} was a function: a replay can't call it; pass data instead ${REPLAYABLE_GRAPHS_HINT}`,
				pooled.case,
			);
		const others = (entry.dropped ?? []).filter(
			(path) => !functions.includes(path),
		);
		if (others.length)
			tell(
				`configurable values that aren't data dropped: ${others.join(", ")}`,
				pooled.case,
			);
		if (entry.secretShaped?.length)
			tell(secretShapedLine(entry.secretShaped), pooled.case);
		for (const read of records.entries.outsideReads(entry.entry)) {
			const at = `${read.node ?? "?"} → ${read.host}${read.path ?? ""}`;
			outside.add(at);
			tell(
				`outside traffic, replayed against the world as it is now: ${at}`,
				pooled.case,
			);
		}
	}
	found.outside = [...outside];
	const reasons = [...byReason].map(
		([why, names]) => `${why} (${[...new Set(names)].join(", ")})`,
	);
	found.told = [
		...reasons.filter((each) => each.startsWith(LIKELY_BLOCKER)),
		...found.told,
		...seedMissLines(
			records,
			picked.flatMap((pooled) => records.entries.get(pooled.entry) ?? []),
		),
		...reasons.filter((each) => !each.startsWith(LIKELY_BLOCKER)),
	];
}

/** What a told line starts with when it likely stops every replay (T137): said before the others. */
const LIKELY_BLOCKER = "likely blocker: ";

/** Each namespace's item count, by its text. */
function namespaceSizes(items: readonly StoreItem[]): Map<string, number> {
	const sizes = new Map<string, number>();
	for (const { namespace } of items) {
		const name = JSON.stringify(namespace);
		sizes.set(name, (sizes.get(name) ?? 0) + 1);
	}
	return sizes;
}

/** T138: a not-hermetic entry's line: the namespace its read found changed (by its run's own ids' placeholders), and the
 * shape, when its run had put that key before: the store used as an RPC, the outcome written beside the change outside. */
function notHermeticWords(records: Records, entry: EntryRecord): string {
	const flagged = entry.notHermetic;
	if (!flagged) return "";
	const [namespace] = seedTemplated(
		{ namespaces: [flagged.namespace], items: [] },
		runIdsOf(entry),
	).namespaces;
	const at = `not hermetic: store namespace ${JSON.stringify(namespace)}`;
	const same = JSON.stringify(flagged.namespace);
	const ops = [entry.entry, flagged.entry]
		.filter((each, index, all) => all.indexOf(each) === index)
		.flatMap((each) => records.entries.storeOps(each));
	const isOwnPutFirst = ops.some(
		(op) =>
			op.op === "put" &&
			op.key === flagged.key &&
			op.step <= flagged.step &&
			JSON.stringify(op.namespace) === same,
	);
	return isOwnPutFirst
		? `${at}: a ${flagged.op} after the run's own put read a value the run didn't write (written outside the graph); a replay can't reproduce it. Keep the outcome under its own key ${REPLAYABLE_GRAPHS_HINT}`
		: `${at}: a ${flagged.op} read a value another writer changed during the run; its replay may read otherwise ${REPLAYABLE_GRAPHS_HINT}`;
}
