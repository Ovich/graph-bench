// `gbench start <graph>` (store-capture §15 step 3, CLI decision 4): the experiment file drafted from what is kept, written
// as `experiments/<graph>.yaml` beside the project's gbench.json, else its langgraph.json (T85), untracked, every value the agent writes left as a `<fill: …>` the dry run
// names by line. A path that is no file is refused with what it may have meant, never drafted.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { closestName } from "../lib/verb-table";
import type { Records } from "../records";
import { VersionRefused, Versions } from "../versions";
import { placeholderOf } from "./experiment-file";
import { nearGraphOf, noCaseLines } from "./store-plan";

/** Where drafts are written, in the checkout. */
const DRAFTS = "experiments";
const draftsFolderOf = (folder: string) =>
	join(Versions.benchFilesFolderOf(folder), DRAFTS);
/** How many cases a draft asks for. */
const DRAFT_AT_MOST = 24;

/** What the pool keeps of a graph, as a draft is written from it. */
function keptOf(records: Records, graph: string, dataVersion?: string) {
	const pool = records
		.poolOf(graph, dataVersion)
		.filter((entry) => !entry.stale);
	const models = new Set<string>();
	const touched = new Set<string>();
	const outside = new Set<string>();
	const tagKeys = new Set<string>();
	for (const entry of pool) {
		const run = records.runs.get({ graphId: graph, name: entry.case });
		for (const { record } of run ? Calls.read(records, run) : [])
			if (record.kind === "model" && record.model) models.add(record.model);
		const held = records.entries.get(entry.entry);
		for (const namespace of held ? records.entries.seedOf(held).namespaces : [])
			touched.add(namespace[0] ?? "");
		for (const read of records.entries.outsideReads(entry.entry))
			outside.add(`${read.node ?? "?"} → ${read.host}`);
		for (const tag of entry.tags) tagKeys.add(tag.split(":")[0] as string);
	}
	return {
		count: pool.length,
		models: [...models],
		touched: [...touched],
		outside: [...outside],
		tagKeys: [...tagKeys],
	};
}

const isPathLike = (typed: string) =>
	/[/\\]/.test(typed) || [".yaml", ".yml"].includes(extname(typed));

/** The experiment files there are, beside the checkout's root and in `experiments/` there and where drafts go, as from the project's folder. */
function filesThere(folder: string): string[] {
	return [
		...new Set([folder, join(folder, DRAFTS), draftsFolderOf(folder)]),
	].flatMap((each) =>
		existsSync(each)
			? readdirSync(each)
					.filter((name) => [".yaml", ".yml"].includes(extname(name)))
					.map((name) => pathFromCaller({ folder }, join(each, name)))
			: [],
	);
}

/** No file at the path: what it may have meant, a file there is or the graph to draft from. */
function missingFile(
	context: VerbContext<Records>,
	typed: string,
	path: string,
): VerbAnswer {
	const files = filesThere(context.folder);
	// as reached from the caller's folder, else as from the project root
	const guess =
		closestName(pathFromCaller({ folder: context.folder }, path), files) ??
		closestName(typed.replaceAll("\\", "/"), files);
	const stem = basename(path, extname(path));
	const served = Versions.servedGraphIdsOf(context.folder);
	// a file it may have meant first; else the served graph its name is near
	const graph = served.includes(stem)
		? stem
		: guess
			? undefined
			: nearGraphOf(stem, served);
	const meant = guess && pathFromCaller(context, join(context.folder, guess));
	return refused(
		context,
		"start",
		`no file ${typed}${meant ? `: did you mean ${meant}?` : ""}${graph ? `; gbench start ${graph} drafts ${pathFromCaller(context, join(draftsFolderOf(context.folder), `${graph}.yaml`))}` : ""}`,
		[
			...(meant ? [gbenchLine("start", meant, "--dry-run")] : []),
			...(graph ? [gbenchLine("start", graph)] : []),
		],
	);
}

/**
 * Every entry kept of the graph stale (T85): how many and why, and, where they share a dataVersion, that declaring it
 * takes them back; none when nothing at all is kept.
 */
function staleText(
	records: Records,
	graph: string,
	dataVersion: string | undefined,
): string[] | undefined {
	const stale = records.poolOf(graph, dataVersion);
	if (!stale.length) return undefined;
	const kept = new Set(stale.map((entry) => entry.dataVersion));
	const [only] = kept;
	const under = (version: string | undefined) =>
		version === undefined ? "no dataVersion" : `dataVersion "${version}"`;
	const declared = `gbench.json declares ${dataVersion === undefined ? "none" : `"${dataVersion}"`}`;
	return [
		`${stale.length} recorded of ${graph}, all stale: ${kept.size === 1 ? `recorded under ${under(only)}` : `recorded under ${[...kept].map(under).join(", ")}`}, ${declared}; a store recorded under another is never replayed`,
		...(kept.size === 1 && only !== undefined
			? [
					`fill: "dataVersion": "${only}" in gbench.json, if the store holds what it held then; else record them again`,
				]
			: []),
	];
}

/** What the pool keeps of each served graph, against the working tree's dataVersion. */
function keptByGraph({ records, folder }: VerbContext<Records>) {
	const { dataVersion } = Versions.placeOf(folder).config;
	return new Map(
		Versions.servedGraphIdsOf(folder).map((graph) => [
			graph,
			keptOf(records, graph, dataVersion),
		]),
	);
}

/** The served graph with the most kept runs; none when none is kept. */
function mostKeptOf(
	kept: ReturnType<typeof keptByGraph>,
): { graph: string; count: number } | undefined {
	const [graph, most] =
		[...kept].sort(([, one], [, other]) => other.count - one.count)[0] ?? [];
	return graph && most?.count ? { graph, count: most.count } : undefined;
}

/**
 * Bare `start` (T85): the graph with the most kept runs, proposed as a line, never drafted; none where gbench.json is
 * refused (its own line says why). Any other failure is the caller's to say.
 */
export function mostKeptGraphOf(
	context: VerbContext<Records>,
): ReturnType<typeof mostKeptOf> {
	try {
		return mostKeptOf(keptByGraph(context));
	} catch (error) {
		if (error instanceof VersionRefused) return undefined;
		throw error;
	}
}

/** `typed` as the shell gave it; `resolved`, where it points: the shell hands a bare graph name over as a path too. */
export function drafted(
	context: VerbContext<Records>,
	typed: string,
	resolved: string,
	goal: string,
): VerbAnswer {
	if (isPathLike(typed)) return missingFile(context, typed, resolved);
	const { records, folder } = context;
	const served = Versions.servedGraphIdsOf(folder);
	// the working tree's dataVersion: an entry kept under another is stale, no case to draft from
	const { dataVersion } = Versions.placeOf(folder).config;
	const kept = keptByGraph(context);
	if (!served.includes(typed)) {
		const guess = nearGraphOf(typed, served);
		return refused(
			context,
			"start",
			`no served graph ${typed}${guess ? `: did you mean ${guess}?` : ""}; ${served.length ? `langgraph.json serves ${served.join(", ")}` : "no langgraph.json serves a graph here"}`,
			// always a line on (V1-36): the graph meant, else one of those served to fill in, else where graphs are served
			[
				guess
					? gbenchLine("start", guess)
					: served.length
						? "gbench start <graph>"
						: "gbench doctor",
			],
		);
	}
	// T85: only the graph named is ever drafted; none kept of it, why, and the graph that has some as another way
	const graph = typed;
	if (!kept.get(graph)?.count) {
		const most = mostKeptOf(kept);
		return refused(
			context,
			"start",
			[
				...(staleText(records, graph, dataVersion) ?? [
					`no recorded case of ${graph}: nothing to draft from`,
				]),
				...noCaseLines(records, graph),
				...(most
					? [
							`or another graph: ${most.graph} has ${most.count} recorded, ${gbenchLine("start", most.graph)} drafts it`,
						]
					: []),
			].join("\n"),
			[],
		);
	}
	const path = join(draftsFolderOf(folder), `${graph}.yaml`);
	const file = Versions.benchFileOf(folder, DRAFTS, `${graph}.yaml`);
	const shown = pathFromCaller(context, path);
	if (existsSync(path))
		return answerOf(
			context,
			"start",
			`${shown} is there already: not drafted again`,
			[gbenchLine("start", shown, "--dry-run")],
			EXIT.stillRunning,
		);
	const ofGraph = kept.get(graph) as ReturnType<typeof keptOf>;
	mkdirSync(draftsFolderOf(folder), { recursive: true });
	writeFileSync(path, draftText(graph, ofGraph, goal, shown));
	const at = new Date().toISOString();
	records.setups.put({
		path,
		file,
		graph,
		...(goal ? { goal } : {}),
		at,
		done: 1,
		drafted: { at, kept: ofGraph.count, models: ofGraph.models },
		questions: { written: 0, of: 1, better: 0, mustNotWorsen: 0 },
		budget: {},
	});
	const others = [...kept].filter(
		([name, each]) => name !== graph && each.count,
	);
	return answerOf(
		context,
		"start",
		[
			`drafted ${shown}, untracked, in your checkout: graph ${graph} (${ofGraph.count} recorded${others.length ? `; also recorded: ${others.map(([name, each]) => `${name} ${each.count}`).join(", ")}` : ""})${ofGraph.touched.length ? `, store touched (${ofGraph.touched.join(", ")})` : ""}${ofGraph.models.length ? `, may pay for ${ofGraph.models.join(", ")}` : ""}`,
			"fill: its questions, under better and must not worsen",
			goal
				? "see: your goal stands under agent:, a proposal, until the person says it in their words under person:"
				: "fill: see, what the person wants to see, in their words",
			...(ofGraph.outside.length
				? [
						`fill: safe to replay, all once replaying writes and sends nothing for real; its recorded runs reached outside: ${ofGraph.outside.join(", ")}`,
					]
				: []),
		].join("\n"),
		[gbenchLine("start", shown, "--dry-run")],
		EXIT.done,
		{ drafted: file, graph, kept: ofGraph.count },
	);
}

/**
 * The file: the person's lines, then the agent's; every value left to write a `<fill: …>`. A goal the agent passed is
 * its proposal, under `agent:` (T85): `see` under `person:` is the person's words alone.
 */
function draftText(
	graph: string,
	{ models, outside, tagKeys }: ReturnType<typeof keptOf>,
	goal: string,
	shown: string,
): string {
	const quoted = (text: string) => JSON.stringify(text);
	const cases = [
		`from: ${graph}`,
		...(tagKeys.length ? [`balance: ${tagKeys[0]}`] : []),
		`at most: ${DRAFT_AT_MOST}`,
	];
	return [
		`# drafted by gbench start ${graph}: write each value left to fill, then gbench start ${shown} --dry-run`,
		"person:",
		goal
			? "  # see: what the person wants to see, in their words, once they say it; the agent's proposal stands under agent: until then"
			: `  see: ${quoted(placeholderOf("what the person wants to see, in their words"))}`,
		`  may pay for: [${models.join(", ")}]`,
		"agent:",
		...(goal ? [`  see: ${quoted(goal)}`] : []),
		`  work_on: ${graph}`,
		`  cases: { ${cases.join(", ")} }`,
		`  safe to replay: ${outside.length ? quoted(placeholderOf(`all, once replaying writes and sends nothing for real; reached outside: ${outside.join(", ")}`)) : "all"}`,
		"  better:",
		`    ${quoted(placeholderOf("a name"))}: ${quoted(placeholderOf("which of two is better, a question in plain words"))}`,
		"",
	].join("\n");
}
