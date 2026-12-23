// A whole graph's cases (store-capture §3, §3a, §6): chosen from its pool by `cases: { from, tags, balance, at most }`,
// each an invocation kept while recording was on, replayed as its input on a new thread on a private store seeded as it
// started. Stale entries are kept apart and named; what a replay can't reproduce is told per case, never silently.
import {
	type CasesFromPool,
	LARGE_NAMESPACE_ITEMS,
	type PoolEntry,
	type StoreItem,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import {
	type CaseRecord,
	type CaseSeed,
	type EntryRecord,
	type Records,
	type RunFacts,
	runIdsOf,
	seedTemplated,
} from "../records";
import type { CaseRefusal } from "./case-extraction";
import { type CaseSource, caseSourcesOf, sourceText } from "./case-sources";
import { proposedMix, tagValueOf } from "./proposed-mix";
import type { RecordedCases } from "./recorded-cases";
import {
	isUnder,
	searchOutsideSeedHint,
	seedDeclaredIn,
	seedMissLines,
} from "./seed-placeholders";

/** T113: what a replay sends without, said by the dry run and by show: the configurable's keys left out at capture,
 * named, never their values. */
export const secretShapedLine = (paths: readonly string[]): string =>
	`configurable: ${paths.length} key${paths.length === 1 ? "" : "s"} left out at capture (secret-shaped): ${paths.map((path) => path.replace(/^configurable\./, "")).join(", ")}; a replay sends it without them`;

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

export interface PooledCases extends RecordedCases {
	/** What a replay of the chosen cases does not reproduce, a line each: told, never refused. */
	told: string[];
	/** The pool's entries `from` and `tags` gave, stale ones included. */
	of: number;
	stale: number;
	/** What the mix lacks (`0 picked of 2 recorded with stage:full · 8 short`). */
	lacking: string[];
	balance?: {
		key: string;
		values: { value: string; chosen: number; wanted: number; kept: number }[];
	};
	/** The hosts and nodes the chosen cases reached outside the process, `node → host`. */
	outside: string[];
	/** Pinning a dry run's list: how many the mix would choose now beside it. */
	grew?: number;
	/** PK-1: the conversations the chosen cases come from, of those the replayable entries `from` and `tags` gave. */
	conversations: { chosen: number; of: number };
}

export interface PoolAsked {
	/** The `dataVersion` of the version replays run at, and its name (`the original`, `v4`). */
	dataVersion?: string;
	/** The dataVersion is the version's committed gbench.json's, not this checkout's: recording again cannot reach it (T69). */
	isCommitsOwn?: boolean;
	versionName: string;
	/** Kept in the records, the seed pinned; else only told. */
	isKept: boolean;
	/** The cases a dry run chose, by run: those pinned, whatever the pool kept since. */
	only?: readonly string[];
}

type Pooled = PoolEntry & { entry: string; startedAt: string };

export function pooledCases(
	records: Records,
	graph: string,
	pick: CasesFromPool,
	asked: PoolAsked,
): PooledCases {
	const sources = caseSourcesOf(pick.from) ?? [];
	const heads = records.runs.heads({ graphId: graph, limit: RUNS_READ });
	const runOf = new Map(heads.map((run) => [run.name, run]));
	const missing = sources.flatMap((source) =>
		source.kind === "graph" && source.graph !== graph
			? [`${source.graph} is another graph than work_on ${graph}`]
			: [],
	);
	const pool = records
		.poolOf(graph, asked.dataVersion)
		.filter((entry) =>
			sources.some((source) => isFromSource(source, entry, runOf, records)),
		);
	for (const source of sources)
		if (
			source.kind !== "graph" &&
			!pool.some((entry) => isFromSource(source, entry, runOf, records))
		)
			missing.push(`${sourceText(source)} holds no recorded case of ${graph}`);
	const tagged = pool.filter((entry) =>
		(pick.tags ?? []).every((tag) => entry.tags.includes(tag)),
	);
	// T131: a conversation is its group, else its root application entry's thread, as Cases.threadsOf counts them
	const conversationKeyOf = (entry: Pooled) =>
		tagValueOf(entry.tags, "group") ||
		conversationOf(records, records.entries.get(entry.entry)) ||
		entry.entry;
	const mix = proposedMix(tagged, pick, conversationKeyOf);
	const pinned = asked.only && caseNow(records, graph, tagged, asked.only);
	const chosen = new Set(pinned?.chosen ?? mix.chosen);
	const picked = tagged.filter((entry) => chosen.has(entry.case));
	const stale = tagged.filter((entry) => entry.stale);
	const nameOf = freeNamesOf(records, graph, picked);
	const found: PooledCases = {
		cases: picked.map((entry) =>
			caseOf(records, graph, entry, asked.isKept, nameOf),
		),
		refused: stale.map((entry) => staleRefusal(entry, asked)),
		silent: [],
		runs: [],
		missing,
		told: pinned?.told ?? [],
		of: tagged.length,
		stale: stale.length,
		lacking: [
			...mix.missing,
			...staleLacking(stale, pick.balance, mix.missing, asked.dataVersion),
		],
		...(pick.balance ? { balance: balanceOf(tagged, pick, mix.chosen) } : {}),
		outside: [],
		conversations: {
			chosen: new Set(picked.map(conversationKeyOf)).size,
			of: new Set(tagged.filter((entry) => !entry.stale).map(conversationKeyOf))
				.size,
		},
		...(asked.only
			? { grew: mix.chosen.filter((name) => !chosen.has(name)).length }
			: {}),
	};
	toldOf(records, found, picked, runOf);
	return found;
}

/**
 * A dry run's list as the pool counts it now: a case it named that is another's history since (T89: the same case on
 * another thread) taken as that one, told; never lost.
 */
function caseNow(
	records: Records,
	graph: string,
	pool: readonly Pooled[],
	names: readonly string[],
): { chosen: string[]; told: string[] } {
	const told: string[] = [];
	const chosen = names.map((name) => {
		if (pool.some((entry) => entry.case === name)) return name;
		const run = records.runs.get({ graphId: graph, name });
		const entry = run && records.entries.ofRun(run.runId);
		if (!entry) return name;
		const { inputHash, snapshotHash } = records.entries.hashesOf(entry);
		const same = pool.find(
			(each) =>
				each.inputHash === inputHash && each.snapshotHash === snapshotHash,
		);
		if (!same) return name;
		told.push(
			`${name} is now the same case as ${same.case} (another thread): ${same.case} taken`,
		);
		return same.case;
	});
	return { chosen, told };
}

/** Whether an entry is one an address of `from` names. */
function isFromSource(
	source: CaseSource,
	entry: Pooled,
	runOf: ReadonlyMap<string, RunFacts>,
	records: Records,
): boolean {
	switch (source.kind) {
		case "graph":
			return source.graph === entry.graph;
		case "recording":
			return runOf.get(entry.case)?.recording === source.n;
		case "thread": {
			const thread =
				records.entries.get(entry.entry)?.thread ??
				runOf.get(entry.case)?.threadId;
			return Boolean(thread?.startsWith(source.id));
		}
		case "run":
			return source.graph === entry.graph && source.run === entry.case;
	}
}

/** `r4 recorded under dataVersion "3", the original declares "4": stale; record it again`; never advice that cannot help. */
const staleRefusal = (
	entry: PoolEntry,
	{ dataVersion, versionName, isCommitsOwn }: PoolAsked,
): CaseRefusal => ({
	source: entry.case,
	why: `recorded under ${entry.dataVersion === undefined ? "no dataVersion" : `dataVersion "${entry.dataVersion}"`}, ${versionName} declares ${dataVersion === undefined ? "none" : `"${dataVersion}"`}: stale; ${isCommitsOwn ? `declare "${dataVersion}" in this checkout's gbench.json and record it again` : "record it again"}`,
});

/**
 * `stale: 6 of 8 with stage:full; the mix lacks stage:full`, for each value stale entries took from the mix; every one
 * kept before a dataVersion was declared, said so and why first (T85).
 */
function staleLacking(
	stale: readonly PoolEntry[],
	balance: string | undefined,
	lacking: readonly string[],
	dataVersion: string | undefined,
): string[] {
	if (!stale.length) return [];
	const isFirstDeclared =
		dataVersion !== undefined &&
		stale.every((entry) => entry.dataVersion === undefined);
	const first = isFirstDeclared
		? [
				`stale: ${stale.length} recorded before dataVersion "${dataVersion}" was declared, never replayed: a store recorded under none is not known to hold what "${dataVersion}" says; record them again`,
			]
		: [];
	if (!balance)
		return first.length ? first : [`stale: ${stale.length}, never replayed`];
	const byValue = Map.groupBy(stale, (entry) =>
		tagValueOf(entry.tags, balance),
	);
	return [
		...first,
		...[...byValue].map(([value, held]) => {
			const tag = `${balance}:${value}`;
			return `stale: ${held.length} with ${tag}${lacking.some((each) => each.includes(` with ${tag} · `)) ? `; the mix lacks ${tag}` : ""}`;
		}),
	];
}

function balanceOf(
	tagged: readonly PoolEntry[],
	{ balance = "" }: CasesFromPool,
	chosen: readonly string[],
): NonNullable<PooledCases["balance"]> {
	const values = [
		...new Set(
			tagged.map((entry) => tagValueOf(entry.tags, balance)).filter(Boolean),
		),
	];
	const isChosen = new Set(chosen);
	const wanted = Math.ceil(chosen.length / Math.max(1, values.length));
	return {
		key: balance,
		values: values.map((value) => {
			const held = tagged.filter(
				(entry) => tagValueOf(entry.tags, balance) === value,
			);
			return {
				value,
				chosen: held.filter((entry) => isChosen.has(entry.case)).length,
				wanted,
				kept: held.length,
			};
		}),
	};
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
/** The case of a pool entry: held already when an experiment pinned it, else drafted, and pinned when kept. */
/** T131: an entry's conversation is its root application entry's thread, else that root's run id; never the nested
 * call's own config or anything of its input. */
function conversationOf(
	records: Records,
	entry: EntryRecord | undefined,
): string | undefined {
	if (!entry) return undefined;
	const root =
		entry.root === entry.entry ? entry : records.entries.get(entry.root);
	return root?.thread ?? root?.runId ?? entry.thread;
}

function caseOf(
	records: Records,
	graph: string,
	pooled: Pooled,
	isKept: boolean,
	nameOf: (run: string) => string,
): CaseRecord {
	const held = records.cases.ofTask(graph, pooled.case, pooled.entry);
	if (held) return held;
	const entry = records.entries.get(pooled.entry) as EntryRecord;
	const run = records.runs.get({ graphId: graph, name: pooled.case });
	const group = tagValueOf(pooled.tags, "group");
	const draft: Omit<CaseRecord, "added"> = {
		name: nameOf(pooled.case),
		graph,
		node: graph,
		namespace: "",
		sourceRun: pooled.case,
		...(conversationOf(records, entry)
			? { thread: conversationOf(records, entry) }
			: {}),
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
	};
	if (isKept) records.cases.add(draft);
	return { ...draft, added: "" };
}

/** The names a scheme gives a run: `r4`, then `<graph>-r4`, then `<graph>-r4-<k>`. */
const namingsOf = (graph: string, run: string) => (k: number) =>
	([run, `${graph}-${run}`][k - 1] ?? `${graph}-${run}-${k}`).replace(
		/[^\w.-]+/g,
		"-",
	);

/**
 * V5-m9: the names of one draw's new cases, one scheme for them all: `r4`; `<graph>-r4` for every one where a step case
 * has one of their names already; past that, each the first free.
 */
function freeNamesOf(
	records: Records,
	graph: string,
	picked: readonly Pooled[],
): (run: string) => string {
	const isFree = (name: string) => !records.cases.get(name);
	const fresh = picked
		.filter(({ case: run, entry }) => !records.cases.ofTask(graph, run, entry))
		.map(({ case: run }) => namingsOf(graph, run));
	const scheme = [1, 2].find((k) => fresh.every((named) => isFree(named(k))));
	return (run) => {
		const named = namingsOf(graph, run);
		if (scheme) return named(scheme);
		for (let k = 1; ; k++) if (isFree(named(k))) return named(k);
	};
}

/** What a replay of the chosen cases won't reproduce (§6, §7), each said once with the cases it holds for. */
function toldOf(
	records: Records,
	found: PooledCases,
	picked: readonly Pooled[],
	runOf: ReadonlyMap<string, RunFacts>,
): void {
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
