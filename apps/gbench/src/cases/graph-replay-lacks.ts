// What a replay of a whole graph's cases can't reproduce (store-capture §6, §7): told a line each, never silently, never
// refused.
import { LARGE_NAMESPACE_ITEMS, type StoreItem } from "@graph-bench/contracts";
import {
	isUnder,
	searchOutsideSeedHint,
	seedDeclaredIn,
	seedMissLines,
} from "../capture";
import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import {
	type CaseRecord,
	type EntryRecord,
	type Records,
	runIdsOf,
	seedTemplated,
} from "../records";

/** T113: what a replay sends without, said by start and by show: the configurable's keys left out at capture,
 * named, never their values. */
export const secretShapedLine = (paths: readonly string[]): string =>
	`configurable: ${paths.length} key${paths.length === 1 ? "" : "s"} left out at capture (secret-shaped): ${paths.map((path) => path.replace(/^configurable\./, "")).join(", ")}; a replay sends it without them`;

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

/** What a replay of these cases won't reproduce, each reason said once with the cases it holds for; and the hosts their runs
 * reached outside the process, `node → host`. A step's case has nothing to say here. */
export function graphReplayLacks(
	records: Records,
	cases: readonly CaseRecord[],
): { told: string[]; outside: string[] } {
	const kept = cases.flatMap((found) => {
		const entry = found.seed && records.entries.get(found.taskId);
		return entry ? [{ found, entry }] : [];
	});
	const [first] = kept;
	if (!first) return { told: [], outside: [] };
	const byReason = new Map<string, string[]>();
	const tell = (why: string, name: string) =>
		byReason.set(why, [...(byReason.get(why) ?? []), name]);
	const outside = new Set<string>();
	// V8-5: what the seed in force declares already is told to be recorded again, never to be declared
	const declarations = seedDeclaredIn(records);
	for (const { found, entry } of kept) {
		for (const op of records.entries.storeOps(entry.entry))
			if (op.op === "search" && op.query)
				tell(
					`semantic query not reproduced (search ${JSON.stringify(op.namespace)} ${JSON.stringify(op.query)}): the private store has no vectors`,
					found.name,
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
			tell(searchOutsideSeedHint(declarations, namespace), found.name);
		for (const [namespace, size] of namespaceSizes(taken.items))
			if (size > LARGE_NAMESPACE_ITEMS)
				tell(
					`${namespace} has ${size.toLocaleString("en-US")} items: it looks shared; scope it in gbench.json: { "store": { "seed": [${namespace.replace(/]$/, ', "{userId}"]')}] } }`,
					found.name,
				);
		const templated = seedTemplated(taken, runIdsOf(entry)).namespaces;
		for (const namespace of templated.filter(
			(each, at) =>
				JSON.stringify(each) !== JSON.stringify(taken.namespaces[at]),
		))
			tell(
				`store namespace ${JSON.stringify(namespace)} is keyed by the run's own id: seeded through its placeholder, each replay reading its own`,
				found.name,
			);
		if (entry.notHermetic) tell(notHermeticWords(records, entry), found.name);
		// T137: a function the input carried is what a replay can't give back: a likely blocker, said first
		const functions = Object.entries(entry.droppedKinds ?? {})
			.filter(([, kind]) => kind === "function")
			.map(([path]) => path);
		for (const path of functions)
			tell(
				`${LIKELY_BLOCKER}${path} was a function: a replay can't call it; pass data instead ${REPLAYABLE_GRAPHS_HINT}`,
				found.name,
			);
		const others = (entry.dropped ?? []).filter(
			(path) => !functions.includes(path),
		);
		if (others.length)
			tell(
				`configurable values that aren't data dropped: ${others.join(", ")}`,
				found.name,
			);
		if (entry.secretShaped?.length)
			tell(secretShapedLine(entry.secretShaped), found.name);
		for (const read of records.entries.outsideReads(entry.entry)) {
			const at = `${read.node ?? "?"} → ${read.host}${read.path ?? ""}`;
			outside.add(at);
			tell(
				`outside traffic, replayed against the world as it is now: ${at}`,
				found.name,
			);
		}
	}
	const reasons = [...byReason].map(
		([why, names]) => `${why} (${[...new Set(names)].join(", ")})`,
	);
	return {
		told: [
			...earlierRunsLeftOut(records, cases),
			...reasons.filter((each) => each.startsWith(LIKELY_BLOCKER)),
			...seedMissLines(
				records,
				kept.map(({ entry }) => entry),
			),
			...reasons.filter((each) => !each.startsWith(LIKELY_BLOCKER)),
		],
		outside: [...outside],
	};
}

/** The whole-graph cases replayed on an empty thread though runs came before on theirs, a line each: no state of
 * the thread was recorded. It changes nothing for an app that gives the whole history in its input. */
export function earlierRunsLeftOut(
	records: Records,
	cases: readonly CaseRecord[],
): string[] {
	const alone = cases.filter(({ seed, threadBefore }) => seed && !threadBefore);
	const [first] = alone;
	const runs = first ? records.runs.withThreads(first.graph, RUNS_READ) : [];
	return alone.flatMap(({ name, sourceRun }) => {
		const at = runs.findIndex(({ run }) => run === sourceRun);
		const before = runs
			.slice(at + 1)
			.filter(({ thread }) => thread === runs[at]?.thread).length;
		if (at < 0 || !before) return [];
		return [
			`${name}: the ${before === 1 ? "earlier run" : `${before} earlier runs`} of its thread ${before === 1 ? "is" : "are"} not in the replay: it starts on an empty thread, with what its input holds`,
		];
	});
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
