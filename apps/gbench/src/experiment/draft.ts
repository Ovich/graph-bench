// `gbench start <graph>` (store-capture §15 step 3, CLI decision 4): the experiment file drafted from what is kept, written
// as `experiments/<graph>.yaml` in the checkout, untracked, every value the agent writes left as a `<fill: …>` the dry run
// names by line. A path that is no file is refused with what it may have meant, never drafted.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { closestName } from "../lib/verb-table";
import type { Records } from "../records";
import { Versions } from "../versions";
import { placeholderOf } from "./experiment-file";
import { nearGraphOf, noCaseLines } from "./store-plan";

/** Where drafts are written, in the checkout. */
const DRAFTS = "experiments";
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

/** A path as the caller's folder reaches it, `/`-separated: what an answer or a `next:` line prints (T39). */
export const fromCaller = (callerFolder: string, path: string): string =>
	relative(callerFolder, path).replaceAll("\\", "/") || ".";

const isPathLike = (typed: string) =>
	/[/\\]/.test(typed) || [".yaml", ".yml"].includes(extname(typed));

/** The experiment files there are, beside the checkout's root and in `experiments/`. */
function filesThere(folder: string): string[] {
	return [folder, join(folder, DRAFTS)].flatMap((each) =>
		existsSync(each)
			? readdirSync(each)
					.filter((name) => [".yaml", ".yml"].includes(extname(name)))
					.map((name) =>
						relative(folder, join(each, name)).replaceAll("\\", "/"),
					)
			: [],
	);
}

/** No file at the path: what it may have meant, a file there is or the graph to draft from. */
function missingFile(
	context: VerbContext<Records>,
	typed: string,
	path: string,
	callerFolder: string,
): VerbAnswer {
	const files = filesThere(context.folder);
	// as reached from the caller's folder, else as from the project root
	const guess =
		closestName(relative(context.folder, path).replaceAll("\\", "/"), files) ??
		closestName(typed.replaceAll("\\", "/"), files);
	const stem = basename(path, extname(path));
	const served = Versions.servedGraphIdsOf(context.folder);
	// a file it may have meant first; else the served graph its name is near
	const graph = served.includes(stem)
		? stem
		: guess
			? undefined
			: nearGraphOf(stem, served);
	const meant = guess && fromCaller(callerFolder, join(context.folder, guess));
	return refused(
		context,
		"start",
		`no file ${typed}${meant ? `: did you mean ${meant}?` : ""}${graph ? `; gbench start ${graph} drafts ${fromCaller(callerFolder, join(context.folder, DRAFTS, `${graph}.yaml`))}` : ""}`,
		[
			...(meant ? [gbenchLine("start", meant, "--dry-run")] : []),
			...(graph ? [gbenchLine("start", graph)] : []),
		],
	);
}

/** `typed` as the shell gave it; `resolved`, where it points: the shell hands a bare graph name over as a path too. */
export function drafted(
	context: VerbContext<Records>,
	typed: string,
	resolved: string,
	goal: string,
	callerFolder: string,
): VerbAnswer {
	if (isPathLike(typed))
		return missingFile(context, typed, resolved, callerFolder);
	const { records, folder } = context;
	const served = Versions.servedGraphIdsOf(folder);
	// the working tree's dataVersion: an entry kept under another is stale, no case to draft from
	const { dataVersion } = Versions.placeOf(folder).config;
	const kept = new Map(
		served.map((graph) => [graph, keptOf(records, graph, dataVersion)]),
	);
	if (!served.includes(typed)) {
		const guess = nearGraphOf(typed, served);
		return refused(
			context,
			"start",
			`no served graph ${typed}${guess ? `: did you mean ${guess}?` : ""}; ${served.length ? `langgraph.json serves ${served.join(", ")}` : "no langgraph.json serves a graph here"}`,
			guess ? [gbenchLine("start", guess)] : [],
		);
	}
	const most = [...kept].sort(
		([, one], [, other]) => other.count - one.count,
	)[0];
	const graph = kept.get(typed)?.count
		? typed
		: most?.[1].count
			? (most[0] as string)
			: undefined;
	if (!graph)
		return refused(
			context,
			"start",
			[
				`no kept run of ${typed}: nothing to draft from`,
				...noCaseLines(typed),
			].join("\n"),
			[],
		);
	const file = `${DRAFTS}/${graph}.yaml`;
	const path = join(folder, file);
	const shown = fromCaller(callerFolder, path);
	if (existsSync(path))
		return answerOf(
			context,
			"start",
			`${shown} is there already: not drafted again`,
			[gbenchLine("start", shown, "--dry-run")],
			EXIT.stillRunning,
		);
	const ofGraph = kept.get(graph) as ReturnType<typeof keptOf>;
	mkdirSync(join(folder, DRAFTS), { recursive: true });
	writeFileSync(path, draftText(graph, ofGraph, goal));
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
			`drafted ${shown}, untracked, in your checkout: graph ${graph} (${ofGraph.count} kept${others.length ? `; also kept: ${others.map(([name, each]) => `${name} ${each.count}`).join(", ")}` : ""})${graph === typed ? "" : `, as ${typed} has none kept`}${ofGraph.touched.length ? `, store touched (${ofGraph.touched.join(", ")})` : ""}${ofGraph.models.length ? `, may pay for ${ofGraph.models.join(", ")}` : ""}`,
			"fill: its questions, under better and must not worsen",
			...(goal
				? []
				: ["fill: see, what the person wants to see, in their words"]),
			...(ofGraph.outside.length
				? [
						`fill: safe to replay, all once replaying writes and sends nothing for real; its kept runs reached outside: ${ofGraph.outside.join(", ")}`,
					]
				: []),
		].join("\n"),
		[gbenchLine("start", shown, "--dry-run")],
		EXIT.done,
		{ drafted: file, graph, kept: ofGraph.count },
	);
}

/** The file: the person's lines, then the agent's; every value left to write a `<fill: …>`. */
function draftText(
	graph: string,
	{ models, outside, tagKeys }: ReturnType<typeof keptOf>,
	goal: string,
): string {
	const quoted = (text: string) => JSON.stringify(text);
	const cases = [
		`from: ${graph}`,
		...(tagKeys.length ? [`balance: ${tagKeys[0]}`] : []),
		`at most: ${DRAFT_AT_MOST}`,
	];
	return [
		`# drafted by gbench start ${graph}: write each value left to fill, then gbench start ${DRAFTS}/${graph}.yaml --dry-run`,
		"person:",
		`  see: ${quoted(goal || placeholderOf("what the person wants to see, in their words"))}`,
		`  may pay for: [${models.join(", ")}]`,
		"agent:",
		`  work_on: ${graph}`,
		`  cases: { ${cases.join(", ")} }`,
		`  safe to replay: ${outside.length ? quoted(placeholderOf(`all, once replaying writes and sends nothing for real; reached outside: ${outside.join(", ")}`)) : "all"}`,
		"  better:",
		`    ${quoted(placeholderOf("a name"))}: ${quoted(placeholderOf("which of two is better, a question in plain words"))}`,
		"",
	].join("\n");
}
