// `gbench start <graph>` (store-capture §15 step 3, CLI decision 4): the experiment file drafted from what is kept, written
// as `experiments/<graph>.yaml` beside the project's gbench.json, else its langgraph.json (T85), untracked, every value the agent writes left as a `<fill: …>` `start`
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
import { Versions } from "../versions";
import { placeholderOf } from "./experiment-file";
import { nearGraphOf } from "./store-plan";

/** Where drafts are written, in the checkout. */
const DRAFTS = "experiments";
const draftsFolderOf = (folder: string) =>
	join(Versions.benchFilesFolderOf(folder), DRAFTS);

/** What the pool keeps of a graph, as a draft is written from it. */
function keptOf(records: Records, graph: string) {
	const pool = records.poolOf(graph);
	const models = new Set<string>();
	const touched = new Set<string>();
	const outside = new Set<string>();
	for (const entry of pool) {
		const run = records.runs.get({ graphId: graph, name: entry.case });
		for (const { record } of run ? Calls.read(records, run) : [])
			if (record.kind === "model" && record.model) models.add(record.model);
		const held = records.entries.get(entry.entry);
		for (const namespace of held ? records.entries.seedOf(held).namespaces : [])
			touched.add(namespace[0] ?? "");
		for (const read of records.entries.outsideReads(entry.entry))
			outside.add(`${read.node ?? "?"} → ${read.host}`);
	}
	return {
		count: pool.length,
		models: [...models],
		touched: [...touched],
		outside: [...outside],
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
			...(meant ? [gbenchLine("start", meant)] : []),
			...(graph ? [gbenchLine("start", graph)] : []),
		],
	);
}

/** What the pool keeps of each served graph. */
function keptByGraph({ records, folder }: VerbContext<Records>) {
	return new Map(
		Versions.servedGraphIdsOf(folder).map((graph) => [
			graph,
			keptOf(records, graph),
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
 * Bare `start` (T85): the graph with the most kept runs, proposed as a line, never drafted. A failure is the caller's to
 * say.
 */
export function mostKeptGraphOf(
	context: VerbContext<Records>,
): ReturnType<typeof mostKeptOf> {
	return mostKeptOf(keptByGraph(context));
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
	const graph = typed;
	const path = join(draftsFolderOf(folder), `${graph}.yaml`);
	const file = Versions.benchFileOf(folder, DRAFTS, `${graph}.yaml`);
	const shown = pathFromCaller(context, path);
	if (existsSync(path))
		return answerOf(
			context,
			"start",
			`${shown} is there already: not drafted again`,
			[gbenchLine("start", shown)],
			EXIT.stillRunning,
		);
	const ofGraph = keptOf(records, graph);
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
		questions: { written: 0, of: 1 },
	});
	return answerOf(
		context,
		"start",
		[
			`drafted ${shown}, untracked, in your checkout: graph ${graph}${ofGraph.count ? ` (${ofGraph.count} recorded)` : ""}${ofGraph.touched.length ? `, store touched (${ofGraph.touched.join(", ")})` : ""}${ofGraph.models.length ? `, may pay for ${ofGraph.models.join(", ")}` : ""}`,
			"its rubric, under better and must not worsen, can wait: it opens without",
			goal
				? "see: your goal stands under agent:, a proposal, until the person says it, under person: five words at most, clear at first glance"
				: "fill: see, what the person wants to see, in five words at most",
			...(ofGraph.outside.length
				? [
						`fill: safe to replay, all once replaying writes and sends nothing for real; its recorded runs reached outside: ${ofGraph.outside.join(", ")}`,
					]
				: []),
		].join("\n"),
		[gbenchLine("start", shown)],
		EXIT.done,
		{ drafted: file, graph, kept: ofGraph.count },
	);
}

/**
 * The file: the person's lines, then the agent's; every value left to write a `<fill: …>`. A goal the agent passed is
 * its proposal, under `agent:` (T85), as are the models recorded: `person:` holds the person's words alone.
 */
function draftText(
	graph: string,
	{ models, outside }: ReturnType<typeof keptOf>,
	goal: string,
	shown: string,
): string {
	const quoted = (text: string) => JSON.stringify(text);
	return [
		`# drafted by gbench start ${graph}: write each value left to fill, then gbench start ${shown}`,
		"person:",
		goal
			? "  # see: what the person wants to see, five words at most, once they say it; the agent's proposal stands under agent: until then"
			: `  see: ${quoted(placeholderOf("what the person wants to see, in five words at most"))}`,
		"agent:",
		...(goal
			? [
					`  see: ${quoted(goal)}  # five words at most, clear at first glance: the experiment's name on the page`,
				]
			: []),
		`  work_on: ${graph}`,
		"  cases:  # each by a name, with what it should show; gbench case then names the run that fills it",
		'    # <name>: { shows: "…" }',
		models.length
			? `  may pay for: [${models.join(", ")}]`
			: "  # may pay for: [<model>, …], the models its replays may call; gbench try names those its cases called",
		`  safe to replay: ${outside.length ? quoted(placeholderOf(`all, once replaying writes and sends nothing for real; reached outside: ${outside.join(", ")}`)) : "all"}`,
		"  better:",
		`    ${quoted(placeholderOf("a name"))}: ${quoted(placeholderOf("which of two is better, a criterion in plain words"))}`,
		"    # or a grade 1 to 5, each grade described, for how good and by how much; a yes or no; a check: gbench start --help",
		"",
	].join("\n");
}
