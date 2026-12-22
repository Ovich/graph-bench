// The pool as kept (store-capture §3a; CLI decisions 1, 11): per served graph, how many entries are kept (an identical
// input on an identical seed once), from the app or a graph server, stale against the working tree's `dataVersion`, their
// tags, and the size of each namespace their seeds hold. Said by `gbench record` and given to the page's overview.
import type { PoolGraph } from "@graph-bench/contracts";
import { Calls } from "../calls";
import type { Records } from "../records";
import { Versions } from "../versions";

/** The working tree's served graph ids and `dataVersion`; none where gbench.json does not parse. */
function servedOf(records: Records): {
	graphs: string[];
	dataVersion?: string;
} {
	try {
		const settings = Versions.hookSettingsOf(records.project.folder);
		return { graphs: settings.servedGraphs, dataVersion: settings.dataVersion };
	} catch {
		return { graphs: [] };
	}
}

/** One row per served graph, none kept included; none at all where the project serves no graph. */
export function poolGraphsOf(records: Records): PoolGraph[] {
	const served = servedOf(records);
	return served.graphs.map((graph) => {
		const pool = records.poolOf(graph, served.dataVersion);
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
		const lastKept = pool.at(-1)?.startedAt;
		return {
			graph,
			kept: pool.length,
			from: {
				app: pool.filter((entry) => entry.origin === "app").length,
				server: pool.filter((entry) => entry.origin === "server").length,
			},
			...(inside ? { inside } : {}),
			tags,
			stale: pool.filter((entry) => entry.stale).length,
			...(lastKept ? { lastKept } : {}),
		};
	});
}

/** `documents 12 · profile_writes 0`: each namespace the graph's seeds hold, at its largest. */
function namespaceSizesOf(records: Records, graph: string): string {
	const sizes = new Map<string, number>();
	for (const { entry } of records.poolOf(graph)) {
		const held = records.entries.get(entry);
		if (!held) continue;
		const seed = records.entries.seedOf(held);
		for (const namespace of seed.namespaces) {
			const name = namespace.join("/");
			const size = seed.items.filter(
				(item) => item.namespace.join("/") === name,
			).length;
			sizes.set(name, Math.max(size, sizes.get(name) ?? 0));
		}
	}
	return [...sizes].map(([name, size]) => `${name} ${size}`).join(" · ");
}

/** `2 not hermetic`: entries whose root call read what another writer changed meanwhile (store-capture §4). */
function notHermeticOf(records: Records, graph: string): string {
	const count = records
		.poolOf(graph)
		.filter((entry) => entry.notHermetic).length;
	return count ? `${count} not hermetic` : "";
}

/**
 * `a run of graph "LangGraph" (not in langgraph.json): name it, …` (store-capture §15): each name a recorded run or the
 * app's hook gave that no served graph has; a hook's line only while no case was kept after it, so naming the graph ends it.
 */
export function unnamedGraphLines(records: Records, graph?: string): string[] {
	const served = servedOf(records).graphs;
	if (!served.length) return [];
	const lastKept = Math.max(
		0,
		...served.flatMap((each) =>
			records.poolOf(each).map((entry) => Date.parse(entry.startedAt)),
		),
	);
	const named = graph ?? (served.length === 1 ? served[0] : "<its id>");
	return [
		...new Set([
			...records.runs.graphsRecorded(),
			...Calls.captured
				.unservedGraphsIn(records.project.captureFolder)
				.filter(({ at }) => at > lastKept)
				.map((each) => each.graph),
		]),
	]
		.filter((each) => !served.includes(each))
		.map(
			(each) =>
				`a run of graph "${each}" (not in langgraph.json): name it, compile({ name: "${named}" })`,
		);
}

/** The pool's lines for `gbench record`: a graph a line, with what it keeps. */
export function poolLines(records: Records): string[] {
	const rows = poolGraphsOf(records);
	if (!rows.length) return [];
	return [
		...unnamedGraphLines(records),
		"cases kept, by served graph:",
		...rows.map((row) => {
			if (!row.kept) return `  ${row.graph}: none kept`;
			const from = [
				row.from.app ? `${row.from.app} app` : "",
				row.from.server ? `${row.from.server} server` : "",
			]
				.filter(Boolean)
				.join(", ");
			const tags = Object.entries(row.tags)
				.map(
					([key, values]) =>
						`${key} ${Object.entries(values)
							.map(([value, count]) => `${value} ${count}`)
							.join(", ")}`,
				)
				.join("; ");
			const sizes = namespaceSizesOf(records, row.graph);
			return [
				`  ${row.graph}: ${row.kept} kept (${from})`,
				row.inside ? `inside ${row.inside}` : "",
				row.stale ? `${row.stale} stale` : "",
				notHermeticOf(records, row.graph),
				tags ? `tags ${tags}` : "",
				sizes ? `store ${sizes}` : "",
			]
				.filter(Boolean)
				.join(" · ");
		}),
	];
}
