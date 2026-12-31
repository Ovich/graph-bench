// `gbench show` (D22): a graph, its input example, a run (and its checkpoints), `@interrupted`; `--read`, `--max`.

import {
	type CallKind,
	EXIT,
	type GraphServingState,
	isAppServer,
	isModelCall,
	type RunParent,
	resumeLineOf,
	shownStatusOf,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { type GraphDrawing, Threads } from "@graph-bench/langgraph";
import { CacheReading } from "../cache/reading";
import { Calls } from "../calls";
import { CallReading } from "../calls/reading";
import { Capture } from "../capture";
import { secretShapedLine } from "../cases";
import { Client } from "../client/reading";
import { storeViewLines } from "../compare";
import { Cost } from "../cost";
import { Discovery } from "../discovery";
import { Lab } from "../lab";
import { aboutAddress, answerOf, refused } from "../lib/verb-answers";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { Project } from "../project";
import type { Records } from "../records";
import { State, VALUE_CHARS } from "../state/reading";

type InstanceContext = VerbContext<Records>;
type VerbHandler = VerbHandlerOf<Records>;

import { CHARS_PER_TOKEN, SHOW_MAX_DEFAULT } from "../lib/answer-cap";
import { codeWords } from "../lib/code-words";
import { gbenchLine } from "../lib/command-lines";
import { isRangeAddress } from "../lib/local-range";
import { localTimeText } from "../lib/local-time";
import { isHookRun, type RunFacts, type RunRow } from "../records";
import {
	RUNS_SCAN_MAX,
	SHOW_MAX_EXAMPLE,
	SHOW_RUNS_MAX,
	SPRINT_OF_FORM,
} from "./consts";
import { type FolderRuns, folderRunsOf } from "./folder-runs";
import { firstRunLineOf, skeletonFileOf } from "./next-lines";
import { showRange } from "./range-show";
import { outerRunOf, parentCallOf, runParentOf } from "./reading/run-nesting";
import { runStoreOf } from "./reading/run-store";
import { configHashOf } from "./run-labels";
import { BLANK_THREAD_WHY, isBlankThread, runAddressOf } from "./run-names";
import { inputExampleOf, knownGraph, runOfAddress } from "./run-verbs";
import {
	interruptWords,
	nodesText,
	ranInWords,
	startedWords,
	THREAD_GONE_WORDS,
	threadGone,
} from "./run-words";
import { isServedByApp } from "./served-by-app";

function runLine(
	run: RunFacts & { parent?: RunParent },
	hasSeveralCheckouts: boolean,
): string {
	const code = hasSeveralCheckouts ? codeWords(run) : "";
	// L-13: a nested run's row names the run it sits in
	const parent = run.parent ? `  in ${run.parent.graph}/${run.parent.run}` : "";
	return `  ${run.graphId}/${run.name}  ${threadGone(run) ? "ended (thread gone)" : shownStatusOf(run)}${run.threadStatus === "interrupted" && shownStatusOf(run) !== "interrupted" ? " (thread interrupted)" : ""}  ${startedWords(run)}${parent}  ${localTimeText(run.startedAt)}${code && `  ${code}`}`;
}

/** L-13: a graph's listed runs, each nested one with the run it sits in, as its row and `--json` name it. */
const withParents = <Run extends { runId: string }>(
	records: Records,
	runs: Run[],
): (Run & { parent?: RunParent })[] =>
	runs.map((run) => {
		const parent = runParentOf(records, run.runId);
		return parent ? { ...run, parent } : run;
	});

/** Nodes as text, a subgraph's nodes (`parent:child` ids from xray) nested under their parent. */
function drawingText(drawing: GraphDrawing): string {
	const lines = drawing.nodes.map((node) => {
		const depth = node.id.split(":").length - 1;
		return `${"  ".repeat(depth + 1)}${node.id}`;
	});
	const edges = drawing.edges.map(
		(edge) =>
			`  ${edge.source} ${edge.conditional ? "-?->" : "-->"} ${edge.target}`,
	);
	return ["steps:", ...lines, "edges:", ...edges].join("\n");
}

/** A graph the app alone runs: no line can start it here. */
const isRunByApp = ({ discovery }: FolderRuns, graphId: string): boolean => {
	const row = discovery.graphRow(graphId);
	return row !== undefined && isAppServer(row);
};

/** What follows a graph shown: the line that runs it, `runLine` where the caller has one; of the app's own, its newest run, if any. */
async function nextOfGraph(
	runs: FolderRuns,
	graphId: string,
	runLine?: string,
): Promise<string[]> {
	if (!isRunByApp(runs, graphId))
		return [runLine ?? (await firstRunLineOf(runs, graphId))];
	const [newest] = runs.records.runs.list({ graphId, limit: 1 });
	return newest ? [gbenchLine("show", `${graphId}/${newest.name}`)] : [];
}

/** `show <graph_id> --read schema` (fixes#D7): the whole input schema, `$defs` included; any other path is refused. */
async function graphSchemaAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	read: string,
) {
	if (read !== "schema")
		return refused(
			context,
			"show",
			`a graph reads --read schema, not ${read}\nusage: gbench show <graph_id> --read schema`,
			[gbenchLine("show", graphId, "--read", "schema")],
		);
	const schemas = await Discovery.schemas(runs.discovery, graphId).catch(
		() => undefined,
	);
	return answerOf(
		context,
		"graph-schema",
		schemas
			? JSON.stringify(schemas.input_schema, null, 2)
			: `${graphId}'s schemas can't be read now`,
		await nextOfGraph(runs, graphId),
		schemas ? EXIT.done : EXIT.serverUnreachable,
		{ schema: schemas?.input_schema },
	);
}

/** A graph's serving state in words, never its token (V1-32). */
const SERVING_WORDS: Record<GraphServingState, string> = {
	up: "up",
	reloading: "does not answer now: reloading, or stopped",
	"cant-reach": "can't reach its server now: stopped, or moved",
	unhealthy: "its server answers, unhealthy",
	"not-agent-server": "its server answers, but not as an Agent Server",
	"needs-credentials": "needs credentials",
	gone: "gone from its server",
	"not-attached": "no attached server serves it",
};

/** L-7: a graph the app captured runs of, no server serving it now. */
const APP_SERVED_WORDS = "served by the app (no graph server)";

async function graphAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
) {
	const row = runs.discovery.graphRow(graphId);
	if (!row) return undefined;
	const live = await Discovery.structure(runs.discovery, graphId).catch(
		() => undefined,
	);
	const kept = live
		? undefined
		: context.records.structures.at(graphId, { xray: true });
	const drawing = live ?? kept;
	const graphRuns = withParents(
		runs.records,
		runs.records.runs.list({ graphId, limit: SHOW_RUNS_MAX }),
	);
	// L-7: the app's runs, no server serving it now: said as the page's menu groups it, never its server's state
	const isAppServed = isServedByApp(
		runs.records.runs
			.countsByGraph()
			.find((counted) => counted.graphId === graphId),
		row.state,
	);
	const text = [
		isAppServed
			? `${graphId}  ${row.language}  ${APP_SERVED_WORDS}`
			: `${graphId}  ${row.url}  ${row.language}  ${SERVING_WORDS[row.state]}`,
		...(kept ? [`structure as recorded, from ${kept.since}:`] : []),
		drawing
			? drawingText(drawing)
			: isAppServed
				? "structure: none read, no graph server serves it"
				: `structure: can't be read from ${row.url} now`,
		graphRuns.length ? "runs, newest first:" : "no runs yet",
		...graphRuns.map((run) =>
			runLine(run, context.records.checkouts.haveRunsOfSeveral()),
		),
	].join("\n");
	return aboutAddress(
		context,
		answerOf(
			context,
			"graph",
			text,
			await nextOfGraph(runs, graphId),
			EXIT.done,
			{
				graph: isAppServed ? { ...row, servedBy: "app" } : row,
				structure: drawing,
				runs: graphRuns,
			},
		),
		graphId,
	);
}

async function inputExampleAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
) {
	const example = await inputExampleOf(runs, graphId);
	// fixes#D7 (v1-F3): the input, the required fields and the skeleton's file; the whole schema behind --read schema
	const file = skeletonFileOf(context, graphId, example.schema);
	const required = file.required.length ? file.required.join(", ") : "none";
	const head = example.found
		? [
				`an input for ${graphId} (its newest, or built from its defaults):`,
				JSON.stringify(example.value, null, 2),
			]
		: [
				file.required.length
					? `no example: required fields have no default (${required})`
					: "messages" in (file.skeleton as object)
						? "no example: a messages state needs its first message"
						: `no example: no run of ${graphId} kept its input, and its input schema gives no default`,
			];
	return answerOf(
		context,
		"input-example",
		[
			...head,
			`required: ${required}`,
			`skeleton: ${file.kept ? "kept" : "wrote"} ${file.path}`,
			...(example.found
				? []
				: [
						file.text.trimEnd(),
						...(isRunByApp(runs, graphId)
							? []
							: [`hint: edit ${file.path}, then run the line`]),
					]),
			`the whole input schema: ${gbenchLine("show", graphId, "--read", "schema")}`,
		].join(String.fromCharCode(10)),
		await nextOfGraph(
			runs,
			graphId,
			example.found
				? gbenchLine("run", graphId, "--input", "@example")
				: gbenchLine("run", graphId, "--input-file", file.path),
		),
		EXIT.done,
		{
			...(example.found ? { example: example.value } : {}),
			file: file.path,
			required: file.required,
			skeleton: file.skeleton,
		},
	);
}

/** `show <graph_id>` in its three forms (fixes#D7): the graph, `--input-example`, `--read schema`; none when not attached. */
async function graphFormAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	flags: Record<string, string | boolean>,
) {
	if (!runs.discovery.graphRow(graphId)) return undefined;
	if (typeof flags.read === "string")
		return graphSchemaAnswer(runs, context, graphId, flags.read);
	return flags["input-example"]
		? inputExampleAnswer(runs, context, graphId)
		: graphAnswer(runs, context, graphId);
}

/** A graph no server serves here now, with runs recorded of it: they are read without one. */
function recordedOnlyAnswer(
	{ records }: FolderRuns,
	context: InstanceContext,
	graphId: string,
): VerbAnswer | undefined {
	const held = withParents(
		records,
		records.runs.heads({
			graphId,
			limit: SHOW_RUNS_MAX,
		}),
	);
	const [newest] = held;
	if (!newest) return undefined;
	const isSeveral = context.records.checkouts.haveRunsOfSeveral();
	return answerOf(
		context,
		"graph",
		[
			`${graphId}  no server attached`,
			"its recorded runs, newest first:",
			...held.map((run) => runLine(run, isSeveral)),
		].join("\n"),
		[gbenchLine("show", `${graphId}/${newest.name}`)],
		EXIT.done,
		{ runs: held },
	);
}

function interruptedAnswer(runs: FolderRuns, context: InstanceContext) {
	const waiting = new Map<string, RunRow>();
	for (const run of runs.records.runs.list({ limit: 1_000 }))
		if (run.threadStatus === "interrupted" && !waiting.has(run.threadId))
			waiting.set(run.threadId, run);
	const rows = [...waiting.values()].slice(0, SHOW_RUNS_MAX);
	const text = rows.length
		? rows
				.map(
					(run) =>
						`${run.graphId}/thread:${run.threadId}  ${run.interrupt ? interruptWords(run.interrupt) : "interrupted"}  run ${run.graphId}/${run.name}  started by ${run.startedBy}${run.interrupt?.payload === undefined ? "" : `\n  asks: ${JSON.stringify(run.interrupt.payload)}`}`,
				)
				.join("\n")
		: "no thread waits on a resume";
	const first = rows[0];
	const next = first?.interrupt
		? [
				resumeLineOf(
					`${first.graphId}/thread:${first.threadId}`,
					first.interrupt,
				),
			]
		: [];
	return answerOf(context, "interrupted", text, next, 0, { threads: rows });
}

function readPath(values: unknown, path: string): unknown {
	return path
		.split(".")
		.filter(Boolean)
		.reduce<unknown>(
			(value, key) =>
				value && typeof value === "object"
					? (value as Record<string, unknown>)[key]
					: undefined,
			values,
		);
}

/** v3-F1: a run's thread state read live from its server before it is shown, the same in every view of it. */
async function refreshThreadStatus(
	runs: FolderRuns,
	run: { graphId: string; name: string },
) {
	const row = runs.records.runs.get(run);
	const server = runs.connectionOf(run.graphId);
	if (!row || !server || threadGone(row)) return;
	const thread = await Threads.get(server, row.threadId).catch(() => undefined);
	// run-node#1247: our own stop after a node stays idle in the records, whatever the server says (Python: interrupted)
	const ourStop =
		row.startedAtNode !== undefined &&
		row.threadStatus === "idle" &&
		thread?.status === "interrupted";
	if (thread && thread.status !== row.threadStatus && !ourStop)
		runs.records.runs.update(run, { threadStatus: thread.status });
	// v1-F1: another client's run whose thread is no longer busy, its calls not read yet (the watcher reads them a
	// moment after the run ends): read them now, so show never prices an ended run as one that made no call
	if (outsideCallsUnread(row, thread?.status, runs.records.calls.of(run)))
		await Calls.fromState({ records: runs.records }, run, server);
}

/** v1-F1: another client's run, its thread no longer busy, none of its model calls read yet. */
export function outsideCallsUnread(
	run: { byBench: boolean },
	threadStatus: string | undefined,
	calls: { kind: CallKind }[],
): boolean {
	return (
		!run.byBench &&
		threadStatus !== undefined &&
		threadStatus !== "busy" &&
		!calls.some(isModelCall)
	);
}

/** One `--read` path: its line, and the `next:` that gives the value whole when the line cut it (field-019#D6). */
interface ReadPathPart {
	line: string;
	next?: string;
}

/**
 * `--read <path>`: its value, cut at the answer's bound with its length, or that the run's values do not hold it and
 * what they hold (v3-F6). `fullNext` is the command that gives a cut value whole.
 */
function readLine(
	values: unknown,
	path: string,
	boundChars: number,
	fullNext: (valueChars: number) => string,
): ReadPathPart {
	const value = readPath(values, path);
	if (value !== undefined) {
		const json = JSON.stringify(value);
		return json.length <= boundChars
			? { line: `${path}: ${json}` }
			: {
					line: `${path}: ${json.slice(0, boundChars)}… (${json.length} chars)`,
					next: fullNext(json.length),
				};
	}
	const held =
		values && typeof values === "object"
			? Object.keys(values).join(", ")
			: "nothing";
	return {
		line: `${path}: not in the run's values (they hold: ${held || "nothing"})`,
	};
}

/** The next line giving a cut `--read` value whole: its state at the run's last root step, else the run's `--max` (field-019#D6). */
function wholeValueNext(
	runs: FolderRuns,
	run: { graphId: string; name: string },
	path: string,
	valueChars: number,
): string {
	const lastStep = runs.records.checkpoints
		.list(run)
		.filter((checkpoint) => checkpoint.namespace === "")
		.reduce<number | undefined>(
			(highest, checkpoint) =>
				highest === undefined || checkpoint.step > highest
					? checkpoint.step
					: highest,
			undefined,
		);
	return lastStep === undefined
		? gbenchLine(
				"show",
				`${run.graphId}/${run.name}`,
				"--read",
				path,
				"--max",
				String(Math.ceil(valueChars / CHARS_PER_TOKEN)),
			)
		: gbenchLine(
				"show",
				`${run.graphId}/${run.name}/state@${lastStep}:${path}`,
				"--full",
				"--json",
			);
}

/**
 * Who started the run; a served graph's run nested in another's node takes its root's origin and names that run (T16):
 * its calls are still read as the app's, captured whole.
 */
function startedLine(records: Records, row: RunRow): string {
	const outer = outerRunOf(records, row.runId);
	if (outer)
		return `${startedLine(records, outer)}, nested in ${outer.graphId}/${outer.name}`;
	return `${startedWords(row)}${row.byBench ? `  ${ranInWords(row.worktree, row.commit)}` : ""}`;
}

/** L-6, L-13: the run a nested run sits in and the call there that it made first, as `show <run>` names them. */
function runParentWithCallOf(
	records: Records,
	runId: string,
): RunParent | undefined {
	const parent = runParentOf(records, runId);
	const call = parent && parentCallOf(records, runId);
	return parent && (call ? { ...parent, call } : parent);
}

/** The run's error line: the API's own error when a failed call's capture explains it, else what the server said. */
function runErrorOf(
	records: Records,
	run: { graphId: string; name: string },
	row: RunRow,
): string | undefined {
	if (row.status !== "error" && !row.error) return undefined;
	return CallReading.apiError(records, run) ?? row.error;
}

function runAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	run: { graphId: string; name: string },
	flags: Record<string, string | boolean>,
) {
	const row = runs.records.runs.get(run);
	if (!row) return undefined;
	const address = `${run.graphId}/${run.name}`;
	const tasks = runs.records.tasks.list(run);
	// run-node#1247: a node run lists the nodes that ran; the root task its stop left pending is its next, not a node
	const ran = (task: (typeof tasks)[number]) =>
		task.endedAt !== undefined || task.error !== undefined;
	const pending = row.startedAtNode
		? tasks.filter((task) => task.namespace === "" && !ran(task))
		: [];
	const byNamespace = new Map<string, string[]>();
	for (const task of tasks.filter((task) => !pending.includes(task)))
		byNamespace.set(task.namespace, [
			...(byNamespace.get(task.namespace) ?? []),
			`${task.node}${task.error ? " (failed)" : ""}`,
		]);
	const shown = shownStatusOf(row);
	const statusWords = threadGone(row) ? THREAD_GONE_WORDS : shown;
	const parent = runParentWithCallOf(runs.records, row.runId);
	const duration = row.endedAt
		? `${((Date.parse(row.endedAt) - Date.parse(row.startedAt)) / 1000).toFixed(1)} s`
		: "still running";
	const recording = row.status === "running" || row.status === "pending";
	const lines = [
		`${address}  ${statusWords}  ${row.threadId ? `thread ${row.threadId}` : "no thread"}${row.threadStatus && !threadGone(row) && row.threadStatus !== shown ? ` (${row.threadStatus})` : ""}`,
		// #fix-run-complete: a run still being recorded is never shown as if whole
		...(recording
			? [
					`still recording, ${tasks.length} step${tasks.length === 1 ? "" : "s"} so far`,
				]
			: []),
		startedLine(runs.records, row),
		// L-6: the parent's call this nested run began in, on a line of its own under the started line
		...(parent?.call ? [`nested at the call ${parent.call}`] : []),
		// grades#1252: the case it ran (its version is the commit above, `+<hash>` when the tree was dirty)
		...(row.caseName ? [`case: ${row.caseName}`] : []),
		// run-config#1254: the config it ran with, by its short hash; the whole in --json
		...(row.config ? [`config: ${configHashOf(row.config)}`] : []),
		// run-node#1247: a run started at one node, its thread seeded before it (that checkpoint is not the run's)
		...(row.startedAtNode
			? [`started at ${row.startedAtNode} (the thread seeded before the run)`]
			: []),
		`duration ${duration}`,
		...[...byNamespace].map(
			([namespace, nodes]) =>
				`steps${namespace ? ` in ${namespace}` : ""}: ${nodesText(nodes)}${row.byBench || isHookRun(row) ? "" : "  (root only, from the server's history)"}`,
		),
		...(pending.length
			? [
					`stopped after ${row.startedAtNode}; next: ${pending.map((task) => task.node).join(", ")}`,
				]
			: []),
		...(row.interrupt
			? [
					`${interruptWords(row.interrupt)}${row.interrupt.payload === undefined ? "" : `: ${JSON.stringify(row.interrupt.payload)}`}`,
				]
			: []),
		...(runErrorOf(runs.records, run, row)
			? [`error: ${runErrorOf(runs.records, run, row)}`]
			: []),
		...outputCutLine(runs.records, row),
	];
	if (flags.checkpoints)
		lines.push(
			"checkpoints:",
			...runs.records.checkpoints
				.list(run)
				.map(
					(checkpoint) =>
						`  ${checkpoint.namespace || "(root)"}  step ${checkpoint.step}  ${checkpoint.checkpointId}`,
				),
		);
	const wholeValueNexts: string[] = [];
	if (typeof flags.read === "string") {
		const max = typeof flags.max === "string" ? Number(flags.max) : 0;
		const boundChars = max > 0 ? max * CHARS_PER_TOKEN : VALUE_CHARS;
		for (const path of flags.read.split(",")) {
			const part = readLine(row.values, path, boundChars, (valueChars) =>
				wholeValueNext(runs, run, path, valueChars),
			);
			lines.push(part.line);
			if (part.next) wholeValueNexts.push(part.next);
		}
	}
	// calls#D19: the run's calls after sprint 2's lines, their `next:` after its wait or resume
	const calls = CallReading.runPart(
		context,
		row,
		CacheReading.facts(context, row),
		Capture.isOffFor(context.records, row.graphId),
	);
	lines.push(...calls.lines);
	const text = lines.join("\n");
	const threadRef = `${run.graphId}/thread:${row.threadId}`;
	const runNext =
		row.threadStatus === "interrupted" && row.interrupt
			? [resumeLineOf(threadRef, row.interrupt)]
			: row.status === "running"
				? [gbenchLine("wait", address)]
				: [];
	const next = [...wholeValueNexts, ...runNext, ...calls.next];
	// V3-16: a run with no call to follow whose state was recorded is read by its state, else by its graph
	if (next.length === 0)
		next.push(
			runs.records.checkpoints.list(run).length
				? gbenchLine("show", address, "--state")
				: gbenchLine("show", run.graphId),
		);
	return aboutAddress(
		context,
		answerOf(context, "run", text, next, 0, {
			run: row,
			...(parent ? { parent } : {}),
			...(row.config
				? { config: row.config, configHash: configHashOf(row.config) }
				: {}),
			calls: calls.rows,
			...calls.stats,
			tasks,
		}),
		`${run.graphId}/${run.name}`,
	);
}

/** The sprint that builds a show form not built yet (D22, G1-D21, R20): labs 5, experiments 6. */
function laterSprintOf(typed: string): number | undefined {
	const kind = /(?:^|\/)(call|block|lens|lab|variant|experiment):/.exec(
		typed,
	)?.[1];
	return kind === undefined ? undefined : SPRINT_OF_FORM[kind];
}

/** The address a later sprint's form was asked of, shown as it works today (v3-F7). */
function showLineBeforeLaterForm(typed: string): string {
	const base = typed.replace(
		/\/(call|block|lens|lab|variant|experiment):.*$/,
		"",
	);
	return /^(call|block|lens|lab|variant|experiment):/.test(base)
		? "gbench show '@interrupted'"
		: gbenchLine("show", base);
}

/** cost-cache#D18: `--cost`, `--cache [--node <path>]` on a run the records hold. */
function lensAnswer(
	context: InstanceContext,
	run: { graphId: string; name: string },
	flags: Record<string, string | boolean>,
) {
	const row = context.records.runs.get(run);
	if (!row) return undefined;
	if (flags.cost) return Cost.show(context, row);
	if (flags.store) return storeLensAnswer(context, row);
	if (!flags.cache) return undefined;
	const node = typeof flags.node === "string" ? flags.node : undefined;
	return CacheReading.show(context, row, node ? { node } : {});
}

/** T134: an app run whose output the hook did not keep, past its cap: its size said. */
function outputCutLine(records: Records, row: RunRow): string[] {
	const entry = records.entries.ofRun(row.runId);
	const cut = entry && records.entries.outputCutOf(entry.entry);
	return cut ? [`output too large to keep (${cut} bytes)`] : [];
}

/**
 * `--store` (CLI decision 11, store-capture §4, §7): the invocation the hook kept of the run, where it came from, the store
 * it started on, its store calls and changes, what it reached outside, and whether another writer touched its store.
 */
function storeLensAnswer(context: InstanceContext, row: RunRow) {
	const { records } = context;
	const address = `${row.graphId}/${row.name}`;
	const kept = runStoreOf(records, row);
	if (!kept)
		return refused(
			context,
			"show",
			`${address} has no store calls kept: ${Project.storeGapOf(records.project.folder, row.graphId) ?? "recorded without the store hook"}`,
			[gbenchLine("show", address)],
		);
	const { entry, view } = kept;
	const parent = entry.parentEntry && records.entries.get(entry.parentEntry);
	const parentRun = parent && records.runs.ofRunId(parent.runId);
	const outside = records.entries.outsideReads(entry.entry);
	const meddled = entry.notHermetic;
	return answerOf(
		context,
		"show",
		[
			`${address} · store · ${entry.origin === "seeded" ? "seeded" : `from the ${entry.origin}`}${parent ? ` · inside ${parent.graph}${parentRun ? `/${parentRun.name}` : ""}` : ""}`,
			...storeViewLines(view),
			...outside.map(
				(read) =>
					`outside: ${read.node ?? "?"}@${read.step ?? "?"} ${read.kind} ${read.host}${read.path ?? ""} (replayed against the world as it is now)`,
			),
			...(meddled
				? [
						`not hermetic: ${meddled.node}@${meddled.step} ${meddled.op} ${JSON.stringify(meddled.namespace)} ${JSON.stringify(meddled.key)} read otherwise than it was taken; another writer touched the store during the run`,
					]
				: []),
			...(entry.secretShaped?.length
				? [secretShapedLine(entry.secretShaped)]
				: []),
		].join("\n"),
		[gbenchLine("show", address, "--state")],
		EXIT.done,
		{ store: view },
	);
}

/** `lab:`, `v:`, `--up-to`, `--find`: lab/'s forms (call-labs#D15, #D22, #D23). */
function labFormAnswer(
	context: InstanceContext,
	typed: string,
	flags: Record<string, string | boolean>,
) {
	const text = (name: string) =>
		typeof flags[name] === "string" ? (flags[name] as string) : undefined;
	const options = {
		diff: flags.diff === true,
		...(text("read") ? { read: text("read") } : {}),
		varies: flags.varies === true,
		...(text("count") ? { count: text("count") } : {}),
		...(flags.answers === true ? { answers: true } : {}),
		...(text("with") ? { with: text("with") } : {}),
		...(text("group") ? { group: text("group") } : {}),
		...(text("max") ? { maxTokens: Number(text("max")) } : {}),
	};
	if (/^(lab|v):/.test(typed)) return Lab.show(context, typed, options);
	if (flags["up-to"])
		return Lab.copyUpTo(context, typed, {
			check: flags.check === true,
			...(text("out") ? { out: text("out") } : {}),
		});
	const words = text("find");
	if (words !== undefined) return Lab.find(context, typed, words);
	return undefined;
}

/** What `--answers` and `--group` refuse beside them (exp-reading#1249, exp-reading-3#1253). */
function answersFlagsRefusal(
	context: InstanceContext,
	typed: string,
	flags: Record<string, string | boolean>,
) {
	// exp-reading-3#1253: --group reads the answers
	if (flags.group !== undefined && flags.answers !== true)
		return refused(context, "show", "--group groups --answers: add --answers", [
			gbenchLine("show", typed, "--answers", "--group", String(flags.group)),
		]);
	// exp-reading#1249: --answers is its own read
	if (flags.answers === true && (flags.diff || flags.read))
		return refused(
			context,
			"show",
			"--answers is its own read: drop --diff and --read",
			[gbenchLine("show", typed, "--answers")],
		);
	return undefined;
}

/** The text a flag was given, undefined for a switch or when absent. */
function flagText(
	flags: Record<string, string | boolean>,
	name: string,
): string | undefined {
	const value = flags[name];
	return typeof value === "string" ? value : undefined;
}

/** Whether a run's show asks for its state (graph-bench-state US1–US4, US6), not another lens of it. */
function asksForState(flags: Record<string, string | boolean>): boolean {
	return (
		flags.state === true ||
		flags.steps === true ||
		flags.all === true ||
		flagText(flags, "changed") !== undefined ||
		flagText(flags, "find") !== undefined ||
		(flags.check === true && !flags["up-to"]) ||
		(flagText(flags, "node") !== undefined && !flags.cache)
	);
}

/** `--since turn:<n>`: its turn, or the refusal of what was typed (graph-bench-state#D21). */
function sinceTurnOf(
	context: InstanceContext,
	flags: Record<string, string | boolean>,
	thread: string,
	path: string,
): number | VerbAnswer | undefined {
	const since = flagText(flags, "since");
	if (since === undefined) return undefined;
	const turn = State.turnOfText(since);
	return (
		turn ??
		refused(
			context,
			"show",
			`--since takes turn:<n>, the nth run of the thread, not ${since}`,
			[gbenchLine("show", thread, "--changed", path, "--since", "turn:1")],
		)
	);
}

/** A state address's part after the run (graph-bench-state#D6, #D18), or undefined for any other form. */
type StateAddressPart =
	| { kind: "value"; stepRef: string; path?: string }
	| { kind: "node"; node: string; path?: string }
	| { kind: "changed"; path: string };

/** `state@<n>[/ns:<node>@<m|input>[#<id>]]…[:<path>]` (graph-bench-field-fixes-2#D10), `node:<n>[/state:<path>]`, `state:<path>`. */
function stateAddressPartOf(part: string): StateAddressPart | undefined {
	const value =
		/^(state@-?\d+(?:\/ns:[^@/:]+(?:\/ns:[^@/:]+)*@(?:-?\d+|input)(?:#[\w-]+)?)?)(?::(.+))?$/.exec(
			part,
		);
	if (value?.[1])
		return {
			kind: "value",
			stepRef: value[1],
			...(value[2] ? { path: value[2] } : {}),
		};
	const node = /^node:([^/:]+)(?:\/state:(.+))?$/.exec(part);
	if (node?.[1])
		return {
			kind: "node",
			node: node[1],
			...(node[2] ? { path: node[2] } : {}),
		};
	const changed = /^state:(.+)$/.exec(part)?.[1];
	return changed ? { kind: "changed", path: changed } : undefined;
}

/** `<graph>/turn:<n>/…` as the run of that turn on the graph's newest thread (graph-bench-state#D18, V1-2). */
function turnResolved(runs: FolderRuns, typed: string): string {
	const turn = /^([^/]+)\/turn:(\d+)(\/.*)?$/.exec(typed);
	if (!turn?.[1] || !turn[2]) return typed;
	const graphId = turn[1];
	const last = runs.records.runs.list({ graphId, limit: 1 })[0];
	if (!last) return typed;
	const onThread = runs.records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.filter((run) => run.threadId === last.threadId)
		.sort((left, right) => left.startedAt.localeCompare(right.startedAt));
	const run = onThread[Number(turn[2]) - 1];
	return run ? `${graphId}/${run.name}${turn[3] ?? ""}` : typed;
}

/** one-design#D5: `--client` on a run or a thread, and `<run>/client/out/<n>`, answered by client/ and bounded by it. */
function clientFormAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	typed: string,
	flags: Record<string, string | boolean>,
): VerbAnswer | undefined {
	const address = runAddressOf(typed);
	const max = flagText(flags, "max");
	const kind = flagText(flags, "kind");
	const options = {
		...(kind ? { kinds: kind.split(",").filter(Boolean) } : {}),
		...(max ? { maxChars: Number(max) * CHARS_PER_TOKEN } : {}),
	};
	if (address.kind === "inside-run") {
		const event = /^client\/out\/(.+)$/.exec(address.part)?.[1];
		if (event === undefined) return undefined;
		const run = runOfAddress(
			runs,
			context,
			"show",
			`${address.graphId}/${address.run}`,
		);
		return "exit" in run ? run : Client.showOut(context, run, event);
	}
	if (flags.client !== true) return undefined;
	if (address.kind === "thread")
		return Client.showThread(context, address, options);
	if (address.kind !== "run" && address.kind !== "last") return undefined;
	const run = runOfAddress(runs, context, "show", typed);
	return "exit" in run ? run : Client.showRun(context, run, options);
}

/** graph-bench-state: `show`'s state forms, answered by state/ and bounded by it (#D20); undefined for any other form. */
function stateFormAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	typed: string,
	flags: Record<string, string | boolean>,
): VerbAnswer | undefined {
	const max = flagText(flags, "max");
	const bounds = {
		...(max ? { maxTokens: Number(max) } : {}),
		full: flags.full === true,
	};
	const address = runAddressOf(turnResolved(runs, typed));
	const channel = flagText(flags, "channel");
	if (address.kind === "graph" && flags["state-schema"])
		return State.show.schema(context, address.graphId, {
			...bounds,
			...(channel ? { channel } : {}),
		});
	// `<graph>/state:<channel>`: a channel as declared, as --state-schema prints it (V1-2)
	if (address.kind === "run" && address.run.startsWith("state:"))
		return State.show.schema(context, address.graphId, {
			...bounds,
			channel: address.run.slice("state:".length),
		});
	const threadPart =
		address.kind === "inside-run" && address.run.startsWith("thread:")
			? /^state:(.+)$/.exec(address.part)?.[1]
			: undefined;
	if (address.kind === "thread" || threadPart !== undefined) {
		const thread = {
			graphId:
				address.kind === "thread"
					? address.graphId
					: (address as { graphId: string }).graphId,
			threadId:
				address.kind === "thread"
					? address.threadId
					: (address as { run: string }).run.slice("thread:".length),
		};
		const threadAt = `${thread.graphId}/thread:${thread.threadId}`;
		const path = threadPart ?? flagText(flags, "changed");
		// graph-bench-large-state#D4: `--channel <c>` on a thread is the channel's log
		if (path === undefined && channel !== undefined)
			return State.show.channelLog(context, thread, channel, bounds);
		if (path === undefined) {
			if (flags.check === true)
				return State.show.threadCheck(context, thread, {
					...bounds,
					allSteps: flags["all-steps"] === true,
				});
			// V1-5: a run's lens on a thread is refused, never ignored
			if (asksForState(flags))
				return refused(
					context,
					"show",
					"--state, --find and --node read one run: give a run of the thread",
					[
						gbenchLine("show", `${thread.graphId}/@last`, "--state"),
						gbenchLine("show", threadAt),
					],
				);
			return State.show.thread(context, thread, bounds);
		}
		const since = sinceTurnOf(context, flags, threadAt, path);
		if (typeof since === "object") return since;
		return State.show.changed(context, thread, path, {
			...bounds,
			...(since ? { sinceTurn: since } : {}),
		});
	}
	if (address.kind === "inside-run") {
		const part = stateAddressPartOf(address.part);
		if (!part) return undefined;
		const run = runOfAddress(
			runs,
			context,
			"show",
			`${address.graphId}/${address.run}`,
		);
		if ("exit" in run) return run;
		if (part.kind === "changed")
			return State.show.changed(context, run, part.path, bounds);
		if (part.kind === "node" && part.path === undefined)
			return State.show.steps(context, run, { ...bounds, node: part.node });
		// `node:<n>/state:<path>`: the value where the node last wrote, at its step (V1-2)
		const stepRef =
			part.kind === "node"
				? (State.steps(context, run, { node: part.node }).at(-1)?.stepRef ??
					`node:${part.node}`)
				: part.stepRef;
		return State.show.value(context, run, stepRef, part.path ?? "", bounds);
	}
	if (
		(address.kind !== "run" && address.kind !== "last") ||
		!asksForState(flags)
	)
		return undefined;
	const run = runOfAddress(runs, context, "show", typed);
	if ("exit" in run) return run;
	const changed = flagText(flags, "changed");
	if (changed !== undefined) {
		if (flags.since !== undefined) {
			const threadId = runs.records.runs.get(run)?.threadId ?? "<id>";
			const threadForm = `${run.graphId}/thread:${threadId}`;
			return refused(
				context,
				"show",
				"--since turn:<n> reads a thread's runs from its nth on: give the thread",
				[
					gbenchLine(
						"show",
						threadForm,
						"--changed",
						changed,
						"--since",
						String(flags.since),
					),
				],
			);
		}
		return State.show.changed(context, run, changed, bounds);
	}
	const find = flagText(flags, "find");
	if (find !== undefined) return State.show.find(context, run, find, bounds);
	if (flags.check === true)
		return State.show.check(context, run, {
			...bounds,
			allSteps: flags["all-steps"] === true,
		});
	const node = flagText(flags, "node");
	return State.show.steps(context, run, {
		...bounds,
		...(node ? { node } : {}),
		steps: flags.steps === true,
		all: flags.all === true,
	});
}

/** `gbench show <address>` (D22); a later sprint's form says so, exit 2 (G1-D21). */
const showAnswer: VerbHandler = async (context, request) => {
	const runs = folderRunsOf(context);
	const typed = request.args[0];
	if (!typed)
		return answerOf(
			context,
			"show",
			"show needs an address: a graph_id, <graph_id>/<run> or '@interrupted'",
			["gbench show '@interrupted'"],
			EXIT.refused,
		);
	const flagsRefused = answersFlagsRefusal(context, typed, request.flags);
	if (flagsRefused) return flagsRefused;
	// call-labs#D15, #D23: a lab's and a variant's forms, Copy ↑ and --find, answered by lab/
	const labAnswer = labFormAnswer(context, typed, request.flags);
	if (labAnswer) return labAnswer;
	const later = laterSprintOf(typed);
	if (later !== undefined)
		return answerOf(
			context,
			"show",
			`not yet: sprint ${later}`,
			[showLineBeforeLaterForm(typed)],
			EXIT.refused,
		);
	const address = runAddressOf(typed);
	if (address.kind === "interrupted") return interruptedAnswer(runs, context);
	if (address.kind === "inside-run") {
		// calls#D19: a call or a block of a run the records hold (v1-F4)
		const run = runOfAddress(
			runs,
			context,
			"show",
			`${address.graphId}/${address.run}`,
		);
		if ("exit" in run) return run;
		const row = runs.records.runs.get(run);
		if (!row)
			return answerOf(
				context,
				"show",
				`no run ${run.graphId}/${run.name}`,
				["gbench show '@interrupted'"],
				EXIT.refused,
			);
		return CallReading.show(
			context,
			row,
			address.part,
			{
				...(typeof request.flags.read === "string"
					? { read: request.flags.read }
					: {}),
				...(typeof request.flags.max === "string"
					? { max: Number(request.flags.max) }
					: {}),
				...(request.flags.full ? { full: true } : {}),
				...(request.flags["context-diff"]
					? {
							contextDiff:
								request.flags.against === "run"
									? ("run" as const)
									: ("node" as const),
						}
					: {}),
			},
			CacheReading.facts(context, row),
		);
	}
	if (address.kind === "graph") {
		const answer = await graphFormAnswer(
			runs,
			context,
			address.graphId,
			request.flags,
		);
		if (answer) return answer;
		const recorded = recordedOnlyAnswer(runs, context, address.graphId);
		if (recorded) return recorded;
		const attached = knownGraph(runs, context, "show", address.graphId);
		if ("exit" in attached) return attached;
	}
	const run = runOfAddress(runs, context, "show", typed);
	if ("exit" in run) return run;
	await refreshThreadStatus(runs, run);
	const lens = lensAnswer(context, run, request.flags);
	if (lens) return lens;
	return (
		runAnswer(runs, context, run, request.flags) ??
		answerOf(
			context,
			"show",
			`no run ${typed}`,
			["gbench show '@interrupted'"],
			EXIT.refused,
		)
	);
};

/** `--max <tokens>` cuts at a line boundary and says what was left (D22, PD42, v1-F6); undefined keeps the whole text. */
export function cappedText(
	text: string,
	maxTokens: number | undefined,
): { text: string; truncated: boolean } {
	if (maxTokens === undefined) return { text, truncated: false };
	const lines = text.split("\n");
	const budget = maxTokens * CHARS_PER_TOKEN;
	let used = 0;
	let kept = 0;
	for (const line of lines) {
		if (kept > 0 && used + line.length + 1 > budget) break;
		used += line.length + 1;
		kept++;
	}
	if (kept >= lines.length) return { text, truncated: false };
	const left = lines.length - kept;
	return {
		text: [
			...lines.slice(0, kept),
			`… ${left} more line${left === 1 ? "" : "s"}: narrow with --read <path> or a higher --max`,
		].join("\n"),
		truncated: true,
	};
}

/**
 * The answer's data under the cap (D6, T7): each top-level value kept while the whole fits; a list that does not fit
 * keeps its first items that do; what was left is named in `cut` (`"calls: 140 of 158 left"`).
 */
function dataWithin(data: unknown, chars: number): unknown {
	if (!data || typeof data !== "object" || Array.isArray(data)) return data;
	let used = 0;
	const kept: Record<string, unknown> = {};
	const cut: string[] = [];
	for (const [key, value] of Object.entries(data)) {
		const size = JSON.stringify(value ?? null).length;
		if (used + size <= chars) {
			kept[key] = value;
			used += size;
			continue;
		}
		if (!Array.isArray(value)) {
			cut.push(key);
			continue;
		}
		const items: unknown[] = [];
		for (const item of value) {
			const itemSize = JSON.stringify(item ?? null).length + 1;
			if (used + itemSize > chars) break;
			items.push(item);
			used += itemSize;
		}
		kept[key] = items;
		cut.push(`${key}: ${value.length - items.length} of ${value.length} left`);
	}
	return cut.length ? { ...kept, cut } : kept;
}

/** `--answers` data under an explicit cap: whole tries dropped from each side's end, each side keeping at least one,
 * what went named in `cut` ("v:X t:12-15 cut: --max <n>"); never an empty side. */
function answersWithin(data: unknown, chars: number): unknown {
	const sides = (
		data as { sides?: { variant: string; tries: { n: number }[] }[] }
	)?.sides;
	if (!Array.isArray(sides)) return dataWithin(data, chars);
	const share = Math.floor(chars / Math.max(1, sides.length));
	const cut: string[] = [];
	const kept = sides.map((side) => {
		const tries: typeof side.tries = [];
		let used = 0;
		for (const each of side.tries) {
			const size = JSON.stringify(each).length + 1;
			if (tries.length > 0 && used + size > share) break;
			tries.push(each);
			used += size;
		}
		const gone = side.tries.slice(tries.length);
		if (gone.length)
			cut.push(
				`v:${side.variant} t:${gone[0]?.n}-${gone.at(-1)?.n} cut: a higher --max`,
			);
		return { ...side, tries };
	});
	return { ...(data as object), sides: kept, ...(cut.length ? { cut } : {}) };
}

/** The lens flags of a show, as typed: `--cost`, `--cache`, `--node <path>`. */
function lensFlagsOf(flags: Record<string, string | boolean>): string[] {
	return [
		...(flags.cost ? ["--cost"] : []),
		...(flags.cache ? ["--cache"] : []),
		...(typeof flags.read === "string" ? ["--read", flags.read] : []),
		// fixes#D7 (v1-F3): a capped --input-example stays one
		...(flags["input-example"] ? ["--input-example"] : []),
		...(typeof flags.node === "string" ? ["--node", flags.node] : []),
	];
}

/** `gbench show`. */
export const showVerb: VerbHandler = async (context, request) =>
	cappedShow(context, request);

/** `gbench show` with its `--max` checked first and applied to every form. */
const cappedShow: VerbHandler = async (context, request) => {
	// T106b: an empty id names no thread
	if (isBlankThread(request.args[0]))
		return refused(context, "show", BLANK_THREAD_WHY, ["gbench show"]);
	const typedMax = request.flags.max;
	let maxTokens: number | undefined;
	if (typedMax !== undefined) {
		maxTokens = Number(typedMax);
		if (
			typeof typedMax !== "string" ||
			!Number.isInteger(maxTokens) ||
			maxTokens <= 0
		)
			return answerOf(
				context,
				"show",
				`--max takes a whole number of tokens above 0, not ${String(typedMax)}`,
				[
					gbenchLine(
						"show",
						request.args[0] ?? "@interrupted",
						"--max",
						String(SHOW_MAX_EXAMPLE),
					),
				],
				EXIT.refused,
			);
	}
	// a run that has just ended is shown with its last call, which the hook's file alone may hold yet
	Calls.captured.takeIn(context.records);
	// graph-bench-state#D20: a state answer is bounded by state/ itself, at its own default
	const typed = request.args[0];
	const { out } = request.flags;
	// `--graph` narrows a time's runs: with no time it is refused there
	if (isRangeAddress(typed) || request.flags.graph !== undefined)
		return showRange(
			context,
			typed ?? "",
			request.flags,
			(maxTokens ?? SHOW_MAX_DEFAULT) * CHARS_PER_TOKEN,
		);
	if (typed?.startsWith("tag:"))
		return Lab.showTag(context, typed.slice("tag:".length), {
			maxTokens,
			...(typeof out === "string" ? { out } : {}),
		});
	const clientAnswer = typed
		? clientFormAnswer(folderRunsOf(context), context, typed, request.flags)
		: undefined;
	if (clientAnswer) return clientAnswer;
	const stateAnswer = typed
		? stateFormAnswer(folderRunsOf(context), context, typed, request.flags)
		: undefined;
	if (stateAnswer) return stateAnswer;
	const answer = await showAnswer(context, request);
	// D14 (v1-F21): the address line is kept whatever the cap cuts
	const lines = answer.text.split("\n");
	const addressLine = lines.at(-1)?.startsWith("address: ")
		? lines.pop()
		: undefined;
	// trace#1264: a call or a block budgets itself (`--max` its request blocks, its answer whole): not capped again
	if (answer.kind === "call" || answer.kind === "block") return answer;
	// D6, T7: with no `--max`, the cap is about 2k tokens, as every verb's output
	const cap = maxTokens ?? SHOW_MAX_DEFAULT;
	const capped = cappedText(lines.join("\n"), cap);
	const text = addressLine ? `${capped.text}\n${addressLine}` : capped.text;
	if (!capped.truncated) return { ...answer, text };
	const shownTyped = request.args[0] ?? "@interrupted";
	// fixes#D9 (v1-X10): a capped copy is JSON a paste would cut: its --out form, never a wider cap
	const widerLine = request.flags["up-to"]
		? Lab.copyOutLine(context, shownTyped)
		: [
				"gbench show",
				/^@|[[:]/.test(shownTyped) ? `'${shownTyped}'` : shownTyped,
				// V3-1: the lens asked for stays in the wider line
				...lensFlagsOf(request.flags),
				"--max",
				String(cap * 4),
			].join(" ");
	return {
		...answer,
		text,
		// fix-brief-counts: `--answers` data is read by graders: uncut unless `--max` is given, and then cut by whole tries
		data: request.flags.answers
			? maxTokens === undefined
				? answer.data
				: answersWithin(answer.data, cap * CHARS_PER_TOKEN)
			: dataWithin(answer.data, cap * CHARS_PER_TOKEN),
		next: [...answer.next, widerLine],
		truncated: true,
	};
};
