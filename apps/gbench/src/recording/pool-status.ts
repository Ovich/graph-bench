// The pool as kept (store-capture §3a; CLI decisions 1, 11): per served graph, how many runs can fill a case, from the app or a graph server, their tags,
// and the size of each namespace their seeds hold. Said by `gbench record` and given to the page's overview.
import { type PoolGraph, unkeptWordsOf } from "@graph-bench/contracts";
import { Calls } from "../calls";
import {
	Capture,
	isAnotherBuildsHook,
	seedDeclaredIn,
	seedMissLines,
	thisBuildsHook,
} from "../capture";
import { plural } from "../lib/plural";
import { Project } from "../project";
import {
	earlierHookErrorsText,
	type HookErrorsSplit,
	hookErrorsAdvice,
	hookErrorsText,
	type Records,
} from "../records";
import { Versions } from "../versions";

type Pooled = ReturnType<Records["poolOf"]>[number];

/** One row per served graph, none kept included; none at all where the project serves no graph. */
export function poolGraphsOf(records: Records): PoolGraph[] {
	return Versions.servedGraphIdsOf(records.project.folder).map((graph) => {
		const pool = records.poolOf(graph);
		const tags: PoolGraph["tags"] = {};
		for (const tag of pool.flatMap((entry) => entry.tags)) {
			const [key, ...value] = tag.split(":");
			const counts = tags[key as string] ?? {};
			const named = value.join(":");
			counts[named] = (counts[named] ?? 0) + 1;
			tags[key as string] = counts;
		}
		const parents = new Set(pool.map((entry) => entry.parentGraph));
		const inside = parents.size === 1 ? [...parents][0] : undefined;
		const lastKept = pool
			.map(({ keptAt }) => keptAt)
			.reduce<string | undefined>(
				(last, at) => (last && last > at ? last : at),
				undefined,
			);
		const runs = pool.length ? 0 : records.runs.countOf(graph);
		const seeded = pool.filter((entry) => entry.origin === "seeded").length;
		return {
			graph,
			kept: pool.length,
			from: {
				app: pool.filter((entry) => entry.origin === "app").length,
				server: pool.filter((entry) => entry.origin === "server").length,
				...(seeded ? { seeded } : {}),
			},
			...(inside ? { inside } : {}),
			tags,
			...(lastKept ? { lastKept } : {}),
			...(runs
				? { unkept: { runs, why: unkeptWhyOf(records, graph, runs) } }
				: {}),
		};
	});
}

/** T51: why a graph's runs left no case: they all failed (T105), its graph is Python (V4-1), else what its server's hook
 * says, as doctor reads it. */
function unkeptWhyOf(records: Records, graph: string, runs: number): string {
	const failed = records.runs
		.list({ graphId: graph, limit: runs })
		.filter((run) => run.status === "error").length;
	if (failed === runs)
		return `${runs === 1 ? "its run" : `all ${runs} of its runs`} failed: a failed run fills no case`;
	const gap = Project.storeGapOf(records.project.folder, graph);
	if (gap) return gap;
	const capture = Capture.stateOfGraphs(records, (id) => id, [graph]);
	if (capture.storeIdle) return `store capture idle: ${capture.storeIdle}`;
	return capture.kind === "off"
		? "its server runs without the capture hook"
		: "no invocation of it reached the hook";
}

/** `documents 12 · profile_writes 0`: each namespace the graph's seeds hold, at its largest. */
function namespaceSizesOf(records: Records, pool: readonly Pooled[]): string {
	const sizes = new Map<string, number>();
	for (const { entry } of pool) {
		const held = records.entries.get(entry);
		if (!held) continue;
		const seed = records.entries.seedOf(held);
		for (const namespace of seed.namespaces) {
			const name = namespace.length ? namespace.join("/") : "[]";
			const size = seed.items.filter(
				(item) => JSON.stringify(item.namespace) === JSON.stringify(namespace),
			).length;
			sizes.set(name, Math.max(size, sizes.get(name) ?? 0));
		}
	}
	const named = [...sizes].map(([name, size]) => `${name} ${size}`);
	// one line however many: the rest counted, each run's own seed in `show --store` (T124)
	return [
		...named.slice(0, NAMESPACES_NAMED),
		...(named.length > NAMESPACES_NAMED
			? [`… ${named.length - NAMESPACES_NAMED} more: gbench show <run> --store`]
			: []),
	].join(" · ");
}

/** How many namespaces the pool line names before it counts the rest. */
const NAMESPACES_NAMED = 8;

/** `at fixes@1a2b3c4 3, main@9f8e7d6 1` (T15b): where the recorded cases' code was, every checkout's runs one pool. */
function codesOf(pool: readonly Pooled[]): string {
	const counts = new Map<string, number>();
	for (const { code } of pool) counts.set(code, (counts.get(code) ?? 0) + 1);
	const known = [...counts].filter(([code]) => code);
	return known.length
		? `at ${known.map(([code, count]) => `${code} ${count}`).join(", ")}`
		: "";
}

/** A hook build is the one loaded now: this bench's, or the repository's source; one naming none is older. */
const isLoadedNow = (hook: string | null): boolean =>
	hook !== null && !isAnotherBuildsHook(hook);

/** The capture hooks' errors since the bench before this one stopped (T101): never only in a capture file; those of the
 * hook loaded now apart from an older hook's (an error from before an upgrade never counts as now's). */
export const hookErrorsOf = (records: {
	hookStatuses: Records["hookStatuses"];
	recordings: Pick<Records["recordings"], "keptSince">;
}): HookErrorsSplit =>
	records.hookStatuses.errorsSince(records.recordings.keptSince(), isLoadedNow);

/** The lines the hooks' errors are said in, for `record` (the advice for doctor): now's, then an older hook's folded. */
function hookErrorLines(
	split: HookErrorsSplit,
	nowWords: (now: NonNullable<HookErrorsSplit["now"]>) => string,
): string[] {
	const { now, earlier } = split;
	return [
		...(now ? [nowWords(now)] : []),
		...(earlier
			? [
					`hook errors: ${earlierHookErrorsText({ ...split, earlier }, thisBuildsHook())}; the last: ${earlier.last}`,
				]
			: []),
	];
}

/**
 * `the hook lists ["documents"], ["profile","{userId}"] once per run (declared in gbench.json)` (H-1): the one call the hook
 * makes to the app's store, said by the record banner and doctor alike; none with nothing declared.
 */
export function declaredWalkWords(records: {
	project: { folder: string };
}): string | undefined {
	const declared = seedDeclaredIn(records);
	return declared.length
		? `the hook lists ${declared.map((prefix) => JSON.stringify(prefix)).join(", ")} once per run (declared in gbench.json)`
		: undefined;
}

/** Doctor's lines of the hooks' errors: now's, what fails and what to do (L-d); an older hook's, folded; none without. */
export function hookErrorsLines(
	records: Parameters<typeof hookErrorsOf>[0] & {
		entries: Pick<Records["entries"], "stepsOut">;
	},
): string[] {
	return [
		...hookErrorLines(hookErrorsOf(records), hookErrorsAdvice),
		...records.entries
			.stepsOut()
			.map(
				({ why, runs }) =>
					`steps not recorded for ${runs} ${runs === 1 ? "run" : "runs"} of the app: ${why}`,
			),
	];
}

/** `2 app, 3 seeded`: where a graph's recorded cases came from. */
const fromWords = (row: PoolGraph): string =>
	[
		row.from.app ? `${row.from.app} app` : "",
		row.from.server ? `${row.from.server} server` : "",
		row.from.seeded ? `${row.from.seeded} seeded` : "",
	]
		.filter(Boolean)
		.join(", ");

/** `lang en 3, fr 2; tier gold 1`: the recorded cases' tags, each value counted. */
const tagWords = (row: PoolGraph): string =>
	Object.entries(row.tags)
		.map(
			([key, values]) =>
				`${key} ${Object.entries(values)
					.map(([value, count]) => `${value} ${count}`)
					.join(", ")}`,
		)
		.join("; ");

/** Entries whose root call read what another writer changed meanwhile (store-capture §4). */
const notHermeticOf = (pool: readonly Pooled[]): number =>
	pool.filter((entry) => entry.notHermetic).length;

/**
 * The brief's pool (T116d): a line per served graph with recorded cases, `pool intake_js: 5 recorded (2 app, 3 seeded) · 1 not
 * hermetic · tags lang en 3, fr 2`; those with none folded into one `pool: no whole run recorded for a, b`.
 */
export function poolBriefLines(records: Records): string[] {
	const rows = poolGraphsOf(records);
	const none = rows.filter((row) => !row.kept).map((row) => row.graph);
	return [
		...rows
			.filter((row) => row.kept)
			.map((row) => {
				const notHermetic = notHermeticOf(records.poolOf(row.graph));
				const tags = tagWords(row);
				return [
					`pool ${row.graph}: ${row.kept} recorded (${fromWords(row)})`,
					notHermetic ? `${notHermetic} not hermetic` : "",
					tags ? `tags ${tags}` : "",
				]
					.filter(Boolean)
					.join(" · ");
			}),
		...(none.length
			? [`pool: no whole run recorded for ${none.join(", ")}`]
			: []),
	];
}

/** By served graph with runs and none whole to replay: the threads each of its steps called a model in, and whether runs came
 * in without their model calls, counted in the database alone. */
export const stepRunsByGraph = (records: Records) =>
	new Map(
		poolGraphsOf(records).flatMap(({ graph, unkept }) => {
			const { steps, callsUnkept } = unkept
				? records.runs.stepCallsOf(graph)
				: { steps: [], callsUnkept: 0 };
			if (!steps.length && !callsUnkept) return [];
			const text = [
				...steps.map(
					({ step, threads }) =>
						`${graph}/${step} called a model in ${plural(threads, "thread")}`,
				),
				...(callsUnkept
					? [
							`${plural(callsUnkept, "run")} came in without ${callsUnkept === 1 ? "its" : "their"} model calls, which capture keeps: none can be replayed`,
						]
					: []),
			].join("; ");
			return [[graph, { text, callsUnkept: callsUnkept > 0 }] as const];
		}),
	);

/** The pool's lines for `gbench record`: a graph a line, with what it keeps. */
export function poolLines(
	records: Records,
	ofSteps: ReturnType<typeof stepRunsByGraph> = new Map(),
): string[] {
	const rows = poolGraphsOf(records);
	if (!rows.length) return [];

	return [
		...hookErrorLines(hookErrorsOf(records), hookErrorsText),
		...Capture.olderHookLines(records.project.captureFolder),
		...Calls.captured.unnamedGraphLines(records),
		"runs that can fill a case, by served graph:",
		...rows.flatMap((row) => {
			if (row.unkept) {
				const said = ofSteps.get(row.graph);
				return `  ${row.graph}: ${said ? `${plural(row.unkept.runs, "run")}, ${said.text}` : unkeptWordsOf(row.unkept)}`;
			}
			if (!row.kept) return `  ${row.graph}: none recorded`;
			const from = fromWords(row);
			const tags = tagWords(row);
			const pool = records.poolOf(row.graph);
			const sizes = namespaceSizesOf(records, pool);
			const notHermetic = notHermeticOf(pool);
			const seedMisses = seedMissLines(
				records,
				pool.flatMap(({ entry }) => records.entries.get(entry) ?? []),
			);
			const line = [
				`  ${row.graph}: ${row.kept} recorded (${from})`,
				codesOf(pool),
				row.inside ? `inside ${row.inside}` : "",
				// T115: the flag in words: a read found what neither its seed nor its own writes held
				notHermetic
					? `${notHermetic} not hermetic (a store read found what another writer changed during the run; show <run> --store names it)`
					: "",
				tags ? `tags ${tags}` : "",
				sizes ? `store ${sizes}` : "",
			]
				.filter(Boolean)
				.join(" · ");
			return [line, ...seedMisses.map((miss) => `    ${miss}`)];
		}),
	];
}
