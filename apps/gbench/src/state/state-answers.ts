// The state's `show` answers (graph-bench-state#D5–#D7, #D19–#D22): every line its address, bounded by default,
// the `--json` shape `StateAnswer` with `next` ranked.
import {
	type ChangeBaseline,
	EXIT,
	type ExitCode,
	type ItemChange,
	type RunChannelChange,
	type StateAnswer,
	type StateAnswerKind,
	type SubgraphChannelChange,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf } from "../lib/verb-answers";
import {
	countedChange,
	itemCountText,
	itemStepsOf,
	occurrenceKeyOf,
} from "./state-diff";
import { valueAt } from "./state-paths";
import {
	canonicalStepRef,
	StateReading,
	type StateStep,
	turnOf,
	wroteNothing,
} from "./state-reading";
import type { RunRef, StateSource, ThreadRef } from "./state-source";

interface AnswerContext {
	records: { project: { name: string } };
}

/** How long an answer may be (graph-bench-state#D20): characters / 4, `--max <tokens>`, `--full`. */
export interface StateBounds {
	maxTokens?: number;
	full?: boolean;
}

/** graph-bench-state#D20: about 4k tokens. */
export const STATE_ANSWER_CHARS = 16_000;
const CHARS_PER_TOKEN = 4;
/** graph-bench-state#D5: a string cut here, its full value at its address. */
export const VALUE_CHARS = 200;
const APPENDED_SHOWN = 3;
const FIRST_LINE_CHARS = 100;

export const runAddress = (run: RunRef) => `${run.graphId}/${run.name}`;
export const threadAddress = (thread: ThreadRef) =>
	`${thread.graphId}/thread:${thread.threadId}`;
const showLine = (address: string, ...flags: string[]) =>
	gbenchLine("show", address, ...flags);

/** Dollars to four places; a cost below that is `< $0.0001`, never `$0.0000` (V1-12). */
const SMALLEST_DOLLARS = 0.0001;
function dollarsText(dollars: number): string {
	return dollars > 0 && dollars < SMALLEST_DOLLARS
		? `< $${SMALLEST_DOLLARS}`
		: `$${dollars.toFixed(4)}`;
}

/** A value as one line: JSON cut at 200 characters, then where the whole value is. */
function valueText(value: unknown, fullAddress: string): string {
	if (value === undefined) return "(absent)";
	const json = JSON.stringify(value);
	return json.length <= VALUE_CHARS
		? json
		: `${json.slice(0, VALUE_CHARS)}… (${json.length} chars: ${showLine(fullAddress, "--full")})`;
}

function firstLineOf(value: unknown): string {
	const text = typeof value === "string" ? value : JSON.stringify(value);
	const line = (text ?? "").split("\n")[0] ?? "";
	return line.length > FIRST_LINE_CHARS
		? `${line.slice(0, FIRST_LINE_CHARS)}…`
		: line;
}

/** A path's old → new; an appended list as its count and the first line of its last items (graph-bench-state#D5). */
function changeValuesText(old: unknown, now: unknown, address: string): string {
	if (Array.isArray(old) && Array.isArray(now) && now.length > old.length) {
		const appended = now.slice(old.length);
		const last = appended
			.slice(-APPENDED_SHOWN)
			.map((item) => firstLineOf(item))
			.join(" | ");
		return `appended ${appended.length} (${old.length} → ${now.length}): ${last}`;
	}
	return `${valueText(old, address)} → ${valueText(now, address)}`;
}

const ITEMS_SHOWN = 3;
const ITEM_MARK: Record<ItemChange["how"], string> = {
	added: "+",
	removed: "-",
	changed: "~",
};

/**
 * A list's or object's changes counted, then the first items, keyed, never the whole value
 * (graph-bench-field-fixes-2#D2): `2 added, 1 removed: +[id=r1#2] … | -[id=r3] …`.
 */
function itemChangesText(items: ItemChange[], isList: boolean): string {
	const shown = items
		.slice(0, ITEMS_SHOWN)
		.map(
			(item) =>
				`${ITEM_MARK[item.how]}${item.step}${item.how === "removed" ? "" : ` ${firstLineOf(item.value)}`}`,
		)
		.join(" | ");
	const more =
		items.length > ITEMS_SHOWN ? ` | … ${items.length - ITEMS_SHOWN} more` : "";
	return `${itemCountText(items, isList ? "item" : "key")}: ${shown}${more}`;
}

/** A subgraph's first write against the turn before: ` vs turn N` (graph-bench-field-fixes#D11). */
const baselineText = (baseline: ChangeBaseline | null) =>
	baseline ? ` vs turn ${baseline.turn}` : "";

/** graph-bench-field-fixes#D12: the summary's channels past this are counted, not listed. */
const SUMMARY_CHANNELS = 40;

/** One line per channel the run changed, its count and writers (graph-bench-field-fixes#D2). */
function channelChangeLines(changed: RunChannelChange[]): string[] {
	return [
		...changed
			.slice(0, SUMMARY_CHANNELS)
			.map(
				(each) =>
					`${each.channel}: ${each.summary}${each.writers.length ? ` by ${each.writers.join(", ")}` : ""}`,
			),
		...(changed.length > SUMMARY_CHANNELS
			? [`… ${changed.length - SUMMARY_CHANNELS} more channels changed`]
			: []),
	];
}

/** graph-bench-field-fixes-2#D5: a subgraph's channel lines past this are counted, not listed. */
const SUBGRAPH_CHANNELS = 20;

const writerRunsText = (writers: SubgraphChannelChange["writers"]) =>
	writers
		.map(({ node, runs }) => (runs > 1 ? `${node} ×${runs}` : node))
		.join(", ");

/**
 * Per subgraph, a line per channel it changed, indented under the parent node, and whether the parent took it up
 * (graph-bench-field-fixes-2#D4, #D5): `  offer_phase › requirements: 2 items changed by judge_requirements ×2 →
 * parent: unchanged`.
 */
function subgraphChangeLines(changed: SubgraphChannelChange[]): string[] {
	const bySubgraph = new Map<string, SubgraphChannelChange[]>();
	for (const each of changed)
		bySubgraph.set(each.subgraph, [
			...(bySubgraph.get(each.subgraph) ?? []),
			each,
		]);
	return [...bySubgraph].flatMap(([subgraph, channels]) => [
		...channels.slice(0, SUBGRAPH_CHANNELS).map((each) => {
			const by = each.writers.length
				? ` by ${writerRunsText(each.writers)}`
				: "";
			const parent = each.parent
				? `${each.parent.summary}${each.parent.writers.length ? ` by ${each.parent.writers.join(", ")}` : ""}`
				: "unchanged";
			return `  ${subgraph} › ${each.channel}: ${each.summary}${by} → parent: ${parent}`;
		}),
		...(channels.length > SUBGRAPH_CHANNELS
			? [`  … ${channels.length - SUBGRAPH_CHANNELS} more in ${subgraph}`]
			: []),
	]);
}

/** The node a subgraph runs as in its parent: the last of its node path. */
const subgraphNodeOf = (subgraph: string) =>
	(subgraph.split(" › ").at(-1) ?? subgraph).split("#")[0] ?? subgraph;

/** What an answer prints beside its lines (summary, address, next): kept out of the lines' budget (V1-4). */
const ANSWER_FRAME_CHARS = 1_000;

/** The lines of a bounded answer and what was left (graph-bench-state#D20). */
function within<I>(
	lines: { text: string; item: I }[],
	bounds: StateBounds,
	headChars = 0,
) {
	const budget = bounds.full
		? Number.POSITIVE_INFINITY
		: (bounds.maxTokens ?? STATE_ANSWER_CHARS / CHARS_PER_TOKEN) *
				CHARS_PER_TOKEN -
			ANSWER_FRAME_CHARS -
			headChars;
	let used = 0;
	const kept: typeof lines = [];
	for (const line of lines) {
		// the larger of the line and its --json item: the bound holds for both forms (V1-4)
		const size =
			Math.max(line.text.length, JSON.stringify(line.item).length) + 1;
		if (kept.length > 0 && used + size > budget) break;
		used += size;
		kept.push(line);
	}
	return { kept, total: lines.length };
}

interface Built<K extends StateAnswerKind> {
	kind: K;
	address: string;
	summary: string;
	lines: { text: string; item: StateAnswer<K>["items"][number] }[];
	next: string[];
	/** the narrower command a cut answer names first */
	narrower?: string;
	/** the same answer uncut; default `show <address> --full` */
	fullLine?: string;
	exit?: ExitCode;
	/** `--state`'s head: the run's changes, counted (graph-bench-field-fixes#D2) */
	changed?: RunChannelChange[];
	/** `--state`'s head: each channel a subgraph changed (graph-bench-field-fixes-2#D4) */
	subgraphChanged?: SubgraphChannelChange[];
	/** `--state`'s steps folded; printed after the steps */
	folded?: { steps: number; nodes: string[]; line: string };
}

function answer<K extends StateAnswerKind>(
	context: AnswerContext,
	built: Built<K>,
	bounds: StateBounds,
): VerbAnswer {
	const head = [
		...(built.changed ? channelChangeLines(built.changed) : []),
		...(built.subgraphChanged
			? subgraphChangeLines(built.subgraphChanged)
			: []),
	];
	const { kept, total } = within(
		built.lines,
		bounds,
		head.join("\n").length +
			JSON.stringify(built.changed ?? []).length +
			JSON.stringify(built.subgraphChanged ?? []).length,
	);
	const cut = kept.length < total;
	const next = cut
		? [
				...(built.narrower ? [built.narrower] : []),
				built.fullLine ?? showLine(built.address, "--full"),
				...built.next,
			]
		: built.next;
	// V1-14: each next once
	const nextOnce = [...new Set(next)];
	const state: StateAnswer<K> = {
		address: built.address,
		kind: built.kind,
		summary: built.summary,
		items: kept.map((line) => line.item),
		truncated: cut ? { path: "items", total, shown: kept.length } : null,
		next: nextOnce,
		...(built.changed ? { changed: built.changed } : {}),
		...(built.subgraphChanged
			? { subgraphChanged: built.subgraphChanged }
			: {}),
		...(built.folded
			? {
					folded: {
						steps: built.folded.steps,
						nodes: built.folded.nodes,
					},
				}
			: {}),
	};
	const text = [
		built.summary,
		...head,
		...kept.map((line) => line.text),
		...(built.folded ? [built.folded.line] : []),
		...(cut
			? [`… ${total - kept.length} of ${total} left: ${nextOnce[0]}`]
			: []),
		`address: gbench://${context.records.project.name}/${built.address}`,
	].join("\n");
	const verbAnswer = answerOf(
		context,
		built.kind,
		text,
		nextOnce,
		built.exit ?? EXIT.done,
		state,
	);
	return {
		...verbAnswer,
		address: `gbench://${context.records.project.name}/${built.address}`,
		truncated: cut,
	};
}

function changeWords(
	step: StateStep,
	change: StateStep["changes"][number],
	address: string,
): string[] {
	const at = `${address}:${change.channel}`;
	const by = `${change.writer ? ` by ${change.writer}` : ""}${baselineText(change.baseline)}`;
	const keyed =
		change.keyedBy === null &&
		(change.change === "items added" || change.change === "items changed")
			? ", by index"
			: "";
	if (change.change === "items added" && change.appended.length) {
		const list =
			(step.checkpoint.values?.[change.channel] as unknown[] | undefined) ?? [];
		const total = list.length;
		const first = total - change.appended.length;
		const shownFrom = Math.max(0, change.appended.length - APPENDED_SHOWN);
		const itemSteps = itemStepsOf(list, occurrenceKeyOf(list));
		return [
			`${at}  appended ${change.appended.length} (${first} → ${total})${by}${keyed}`,
			...change.appended
				.slice(shownFrom)
				.map(
					(item, index) =>
						`  ${at}${itemSteps[first + shownFrom + index] ?? ""}  + ${firstLineOf(item)}`,
				),
		];
	}
	// graph-bench-field-fixes-2#D2: a list's or object's change counted, never "value replaced"
	const how =
		change.change === "keys changed"
			? countedChange(change.old, change.new)
			: change.change === "items changed"
				? `items changed: ${countedChange(change.old, change.new)}`
				: change.change;
	return [`${at}  ${how} (${change.size} chars)${by}${keyed}`];
}

/** LangGraph's own entry and exit tasks, never a narrower command's node. */
const FRAMEWORK_NODES = new Set(["__start__", "__end__"]);

/**
 * The nodes by how many channel paths they changed, most first; a node that wrote nothing never (V1-4,
 * graph-bench-field-fixes#D3).
 */
function nodesByChanges(steps: StateStep[]): string[] {
	const counts = new Map<string, number>();
	// the run's input is no node (writerOf's "input")
	for (const change of steps.flatMap((step) => step.changes))
		if (
			change.writer &&
			change.writer !== "input" &&
			!FRAMEWORK_NODES.has(change.writer)
		)
			counts.set(change.writer, (counts.get(change.writer) ?? 0) + 1);
	return [...counts]
		.sort((left, right) => right[1] - left[1])
		.map(([node]) => node);
}

/** The steps whose tasks wrote no channel, as one line: `3 steps wrote nothing: next_step, route ×2` (D2). */
function foldedOf(steps: StateStep[], unfoldLine: string) {
	const nodes = steps.flatMap((step) => step.nodes);
	return {
		steps: steps.length,
		nodes,
		line: `${steps.length} step${steps.length === 1 ? "" : "s"} wrote nothing${nodes.length ? `: ${nextNodesText(nodes)}` : ""} (${unfoldLine})`,
	};
}

/** `next` as one name per node, a repeated one counted: `research ×40` (V1-14). */
function nextNodesText(next: string[]): string {
	const counts = new Map<string, number>();
	for (const node of next) counts.set(node, (counts.get(node) ?? 0) + 1);
	return [...counts]
		.map(([node, count]) => (count > 1 ? `${node} ×${count}` : node))
		.join(", ");
}

/**
 * `show <run> --state [--node <name>] [--steps]` (US1, US4): the run's changes counted first, then its steps, those
 * that wrote nothing folded into one line unless `--steps` or `--node` (graph-bench-field-fixes#D2).
 */
function stepsAnswer(
	context: AnswerContext,
	source: StateSource,
	run: RunRef,
	options: { node?: string; steps?: boolean } & StateBounds,
): VerbAnswer {
	const at = runAddress(run);
	const steps = StateReading.steps(
		source,
		run,
		options.node ? { node: options.node } : {},
	);
	const address = options.node ? `${at}/node:${options.node}` : at;
	if (!source.checkpoints(run).length)
		return answer(
			context,
			{
				kind: "state-steps",
				address,
				summary: `${at}: no checkpoint state recorded (a run from before 0.1.2, or a server without the checkpoints stream)`,
				lines: [],
				next: [showLine(at)],
			},
			options,
		);
	const knownNodes = [
		...new Set(source.tasks(run).map((task) => task.node)),
	].filter((node) => !FRAMEWORK_NODES.has(node));
	if (options.node && !steps.length)
		return answer(
			context,
			{
				kind: "state-steps",
				address,
				summary: `${at}: no node ${options.node} ran; its nodes: ${knownNodes.join(", ") || "none"}`,
				lines: [],
				next: knownNodes
					.slice(0, 3)
					.map((node) => showLine(at, "--state", "--node", node)),
				exit: EXIT.refused,
			},
			options,
		);
	const unfolded = options.node || options.steps;
	const folded = unfolded ? [] : steps.filter(wroteNothing);
	const shownSteps = unfolded
		? steps
		: steps.filter((step) => !folded.includes(step));
	const lines = shownSteps.map((step) => {
		const stepAt = `${at}/${step.stepRef}`;
		const changes = step.changes.flatMap((change) =>
			changeWords(step, change, stepAt),
		);
		const head = `${stepAt}  ${step.checkpoint.source ?? "?"}  ${step.nodes.join(", ") || "-"}${changes.length ? "" : "  no change"}${step.checkpoint.next.length ? `  next: ${nextNodesText(step.checkpoint.next)}` : ""}`;
		const nodeIo = options.node
			? step.tasks
					.filter((task) => task.node === options.node)
					.flatMap((task) => [
						`  read: ${valueText(task.input, `${at}/node:${task.node}`)}`,
						`  wrote: ${valueText(task.result, `${at}/node:${task.node}`)}`,
					])
			: [];
		const task = step.tasks.find((each) => each.node === options.node);
		return {
			text: [head, ...changes.map((line) => `  ${line}`), ...nodeIo].join("\n"),
			item: {
				address: stepAt,
				step: step.checkpoint.step,
				namespace: step.checkpoint.namespace,
				source: step.checkpoint.source,
				nodes: step.nodes,
				changes: step.changes.map(({ appended, ...change }) => ({
					...change,
					summary: changeWords(step, { ...change, appended }, stepAt)[0] ?? "",
				})),
				next: step.checkpoint.next,
				...(task ? { input: task.input, result: task.result } : {}),
			},
		};
	});
	const firstChanged = steps.flatMap((step) => step.changes)[0]?.channel;
	const topNode = nodesByChanges(steps)[0];
	const changed = options.node
		? undefined
		: StateReading.channelsChangedBy(source, run);
	const subgraphChanged = options.node
		? undefined
		: StateReading.subgraphChannelsChangedBy(source, run);
	const crowded = subgraphChanged
		? [...new Set(subgraphChanged.map((each) => each.subgraph))].filter(
				(subgraph) =>
					subgraphChanged.filter((each) => each.subgraph === subgraph).length >
					SUBGRAPH_CHANNELS,
			)
		: [];
	return answer(
		context,
		{
			kind: "state-steps",
			address,
			summary: `${address}: ${steps.length} step${steps.length === 1 ? "" : "s"}${options.node ? ` of ${options.node}` : ""}${changed ? `, ${changed.length} channel${changed.length === 1 ? "" : "s"} changed` : ""}`,
			lines,
			...(changed ? { changed } : {}),
			...(subgraphChanged?.length ? { subgraphChanged } : {}),
			...(folded.length
				? {
						folded: foldedOf(folded, showLine(at, "--state", "--steps")),
					}
				: {}),
			next: [
				// graph-bench-field-fixes-2#D5: a subgraph whose lines were counted is read by its node
				...crowded.map((subgraph) =>
					showLine(at, "--state", "--node", subgraphNodeOf(subgraph)),
				),
				...(topNode && !options.node
					? [showLine(at, "--state", "--node", topNode)]
					: []),
				...(firstChanged ? [showLine(at, "--changed", firstChanged)] : []),
				showLine(at, "--check"),
				showLine(run.graphId, "--state-schema"),
			],
			fullLine: showLine(
				at,
				"--state",
				...(options.node ? ["--node", options.node] : []),
				...(options.steps ? ["--steps"] : []),
				"--full",
			),
			// a node's own answer is already the narrowest: its cut names --full alone
			...(options.node || !topNode
				? {}
				: { narrower: showLine(at, "--state", "--node", topNode) }),
		},
		options,
	);
}

/** `--changed <path> [--since turn:N]` on a run or a thread (US2, graph-bench-state#D21). */
function changedAnswer(
	context: AnswerContext,
	source: StateSource,
	at: RunRef | ThreadRef,
	path: string,
	options: { sinceTurn?: number } & StateBounds,
): VerbAnswer {
	const address = "threadId" in at ? threadAddress(at) : runAddress(at);
	const turns = "threadId" in at ? source.runsOfThread(at).length : 1;
	// V1-8: a turn the thread does not have is refused, never "not touched since"
	if (
		options.sinceTurn !== undefined &&
		(options.sinceTurn < 1 || options.sinceTurn > turns)
	)
		return answer(
			context,
			{
				kind: "path-history",
				address: `${address}/state:${path}`,
				summary: `${address}: no turn ${options.sinceTurn}; it has ${turns} turn${turns === 1 ? "" : "s"}`,
				lines: [],
				next: [
					showLine(address, "--changed", path, "--since", `turn:${turns}`),
				],
				exit: EXIT.refused,
			},
			options,
		);
	const history = StateReading.changed(source, at, path, options.sinceTurn);
	const lines = history.changes.map((change) => {
		const stepAt = `${runAddress(change.run)}/${change.stepRef}`;
		return {
			text: `${stepAt}:${path}  turn ${change.turn}  ${change.change}${change.writer ? ` by ${change.writer}` : ""}${baselineText(change.baseline)}  ${change.items?.length ? itemChangesText(change.items, Array.isArray(change.new) || Array.isArray(change.old)) : changeValuesText(change.old, change.new, `${stepAt}:${path}`)}`,
			item: {
				address: `${stepAt}:${path}`,
				run: runAddress(change.run),
				turn: change.turn,
				step: change.step,
				writer: change.writer,
				change: change.change,
				old: change.old,
				new: change.new,
				baseline: change.baseline,
				...(change.items ? { items: change.items } : {}),
			},
		};
	});
	const last = history.lastBefore;
	const since = options.sinceTurn;
	const summary =
		since !== undefined && history.changes.length === 0
			? `${address}: ${path} not touched since turn ${since}${last ? `; last written at turn ${last.turn} by ${last.writer ?? "an unknown task"} (${runAddress(last.run)}/${last.stepRef})` : "; never written before it"}`
			: `${address}: ${path} changed at ${history.changes.length} step${history.changes.length === 1 ? "" : "s"}${since !== undefined ? ` since turn ${since}` : ""}`;
	return answer(
		context,
		{
			kind: "path-history",
			address: `${address}/state:${path}`,
			summary,
			lines,
			next: [
				...(lines.length
					? [showLine(`${lines.at(-1)?.item.address}`, "--full")]
					: []),
				showLine(
					lines.at(-1)?.item.run ??
						("threadId" in at ? address : runAddress(at)),
					"--state",
				),
			],
			fullLine: showLine(address, "--changed", path, "--full"),
		},
		options,
	);
}

/** `--find <text>` (US3). */
function findAnswer(
	context: AnswerContext,
	source: StateSource,
	run: RunRef,
	text: string,
	bounds: StateBounds,
): VerbAnswer {
	const at = runAddress(run);
	const found = StateReading.find(source, run, text);
	const address = found ? `${at}/${found.stepRef}:${found.path}` : at;
	return answer(
		context,
		{
			kind: "found",
			address,
			summary: found
				? `${at}: "${text}" first at step ${found.step}, ${found.path}`
				: `${at}: "${text}" is in no recorded state`,
			lines: found
				? [
						{
							text: `${address}  ${found.excerpt}`,
							item: {
								address,
								step: found.step,
								path: found.path,
								excerpt: found.excerpt,
							},
						},
					]
				: [],
			next: found
				? [showLine(at, "--changed", found.path), showLine(address, "--full")]
				: [showLine(at, "--state")],
		},
		bounds,
	);
}

/** `--check [--all-steps]` (US6): exit 0 none, 1 mismatches, 2 no schema (graph-bench-state#D22). */
function checkAnswer(
	context: AnswerContext,
	source: StateSource,
	run: RunRef,
	options: { allSteps?: boolean } & StateBounds,
): VerbAnswer {
	const at = runAddress(run);
	const mismatches = StateReading.check(source, run, options.allSteps);
	if (!mismatches)
		return answer(
			context,
			{
				kind: "mismatches",
				address: at,
				// graph-bench-field-fixes#D5: a check that checked nothing is refused, never passed
				summary: `${at}: no state schema: the server's schema extraction returned none for ${run.graphId}`,
				lines: [],
				next: ["gbench doctor"],
				exit: EXIT.refused,
			},
			options,
		);
	const lines = mismatches.map((mismatch) => {
		const address = `${at}/${mismatch.stepRef}:${mismatch.path}`;
		return {
			text: `${address}  ${mismatch.rule}: expected ${mismatch.expected}, got ${mismatch.actual}`,
			item: {
				address,
				step: mismatch.step,
				path: mismatch.path,
				rule: mismatch.rule,
				expected: mismatch.expected,
				actual: mismatch.actual,
			},
		};
	});
	const scope = options.allSteps ? "every step" : "the last step";
	return answer(
		context,
		{
			kind: "mismatches",
			address: at,
			summary: mismatches.length
				? `${at}: ${mismatches.length} mismatch${mismatches.length === 1 ? "" : "es"} with ${run.graphId}'s state schema at ${scope}`
				: `${at}: the state matches ${run.graphId}'s state schema at ${scope}`,
			lines,
			next: mismatches[0]
				? [
						showLine(at, "--changed", mismatches[0].path),
						showLine(run.graphId, "--state-schema"),
					]
				: options.allSteps
					? [showLine(at, "--state")]
					: [showLine(at, "--check", "--all-steps")],
			exit: mismatches.length ? EXIT.failed : EXIT.done,
		},
		options,
	);
}

/** `<graph>/thread:<id> --check` (V1-5): every run of the thread checked; 1 when any run mismatches. */
function threadCheckAnswer(
	context: AnswerContext,
	source: StateSource,
	thread: ThreadRef,
	options: { allSteps?: boolean } & StateBounds,
): VerbAnswer {
	const address = threadAddress(thread);
	const runs = source.runsOfThread(thread);
	const checked = runs.map((run) => ({
		run,
		mismatches: StateReading.check(source, run, options.allSteps),
	}));
	if (checked.some((each) => !each.mismatches))
		return checkAnswer(
			context,
			source,
			runs[0] ?? { graphId: thread.graphId, name: "@last" },
			options,
		);
	const lines = checked.flatMap(({ run, mismatches }) =>
		(mismatches ?? []).map((mismatch) => {
			const at = `${runAddress(run)}/${mismatch.stepRef}:${mismatch.path}`;
			return {
				text: `${at}  ${mismatch.rule}: expected ${mismatch.expected}, got ${mismatch.actual}`,
				item: {
					address: at,
					step: mismatch.step,
					path: mismatch.path,
					rule: mismatch.rule,
					expected: mismatch.expected,
					actual: mismatch.actual,
				},
			};
		}),
	);
	const failing = checked.filter((each) => each.mismatches?.length).length;
	return answer(
		context,
		{
			kind: "mismatches",
			address,
			summary: lines.length
				? `${address}: ${lines.length} mismatch${lines.length === 1 ? "" : "es"} in ${failing} of ${runs.length} runs`
				: `${address}: every run's state matches ${thread.graphId}'s state schema (${runs.length} run${runs.length === 1 ? "" : "s"})`,
			lines,
			next: lines[0]
				? [showLine(lines[0].item.address, "--full")]
				: [showLine(address)],
			exit: lines.length ? EXIT.failed : EXIT.done,
		},
		options,
	);
}

/** `show <graph> --state-schema [--channel <c>]` (US7). */
function schemaAnswer(
	context: AnswerContext,
	source: StateSource,
	graphId: string,
	options: { channel?: string } & StateBounds,
): VerbAnswer {
	const channels = StateReading.schema(source, graphId, options.channel);
	const lines = (channels ?? []).map((channel) => {
		const address = `${graphId}/state:${channel.channel}`;
		return {
			text: `${address}  ${channel.type}  ${channel.role}${channel.description ? `  ${channel.description}` : ""}`,
			item: { address, ...channel },
		};
	});
	return answer(
		context,
		{
			kind: "channel-schema",
			address: options.channel
				? `${graphId}/state:${options.channel}`
				: graphId,
			summary: !channels
				? `${graphId}: its state schema is not known (attach or reload, then again)`
				: options.channel && !channels.length
					? `${graphId}: no channel ${options.channel} declared; its channels: ${(StateReading.schema(source, graphId) ?? []).map((each) => each.channel).join(", ")}`
					: `${graphId}: ${channels.length} channel${channels.length === 1 ? "" : "s"} declared`,
			lines,
			next: [
				showLine(`${graphId}/@last`, "--state"),
				...(options.channel && channels?.length
					? [showLine(`${graphId}/@last`, "--changed", options.channel)]
					: []),
			],
			// V1-7: an undeclared channel is refused with the declared ones
			exit:
				channels && (!options.channel || channels.length)
					? EXIT.done
					: EXIT.refused,
		},
		options,
	);
}

/** `show <graph>/thread:<id>` (US9): one block per run, then totals. */
function threadAnswer(
	context: AnswerContext,
	source: StateSource,
	thread: ThreadRef,
	bounds: StateBounds,
): VerbAnswer {
	const address = threadAddress(thread);
	const { runs } = StateReading.thread(source, thread);
	const lines = runs.map((run) => {
		const at = runAddress(run);
		const ms = run.endedAt
			? Date.parse(run.endedAt) - Date.parse(run.startedAt)
			: null;
		const input = run.input === undefined ? "-" : firstLineOf(run.input);
		return {
			text: [
				`${at}  turn ${run.turn}  ${run.status}  ${run.calls} call${run.calls === 1 ? "" : "s"}${run.tokens === null ? "" : `  ${run.tokens} tokens`}${run.costUsd === null ? "" : `  ${dollarsText(run.costUsd)}`}${ms === null ? "" : `  ${(ms / 1000).toFixed(1)} s`}`,
				`  input: ${input}`,
				...(run.changes.length
					? channelChangeLines(run.changes).map((line) => `  ${line}`)
					: ["  changed: nothing"]),
			].join("\n"),
			item: {
				address: at,
				run: at,
				turn: run.turn,
				status: run.status,
				input,
				channelsChanged: run.channelsChanged,
				changes: run.changes,
				calls: run.calls,
				tokens: run.tokens,
				costUsd: run.costUsd,
				ms,
			},
		};
	});
	const calls = runs.reduce((sum, run) => sum + run.calls, 0);
	const tokens = runs.every((run) => run.tokens === null)
		? null
		: runs.reduce((sum, run) => sum + (run.tokens ?? 0), 0);
	const cost = runs.every((run) => run.costUsd === null)
		? null
		: runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0);
	const last = runs.at(-1);
	return answer(
		context,
		{
			kind: "thread-runs",
			address,
			summary: `${address}: ${runs.length} run${runs.length === 1 ? "" : "s"}, ${calls} call${calls === 1 ? "" : "s"}${tokens === null ? "" : `, ${tokens} tokens`}${cost === null ? "" : `, ${dollarsText(cost)}`}`,
			lines,
			next: last
				? [
						showLine(runAddress(last), "--state"),
						gbenchLine(
							"run",
							thread.graphId,
							"--thread",
							address,
							"--input",
							"-",
						),
					]
				: [showLine(thread.graphId)],
		},
		bounds,
	);
}

/** `<run>/state@<n>[/ns:<node>@<m>]:<path>` (graph-bench-state#D6, #D18): one value. */
function valueAnswer(
	context: AnswerContext,
	source: StateSource,
	run: RunRef,
	typedStepRef: string,
	path: string,
	bounds: StateBounds,
): VerbAnswer {
	const at = runAddress(run);
	const stepRef = canonicalStepRef(typedStepRef);
	const step = StateReading.steps(source, run).find(
		(each) => each.stepRef === stepRef,
	);
	const address = `${at}/${stepRef}${path ? `:${path}` : ""}`;
	const value = step
		? path
			? valueAt(step.checkpoint.values ?? {}, path)
			: step.checkpoint.values
		: undefined;
	const json = JSON.stringify(value, null, 2) ?? "undefined";
	const limit = bounds.full
		? Number.POSITIVE_INFINITY
		: (bounds.maxTokens ?? STATE_ANSWER_CHARS / CHARS_PER_TOKEN) *
			CHARS_PER_TOKEN;
	const shown = json.length > limit ? `${json.slice(0, limit)}…` : json;
	return answer(
		context,
		{
			kind: "value",
			address,
			summary: !step
				? `${at}: no ${stepRef}`
				: value === undefined
					? `${address}: not in the state at that step`
					: `${address}:`,
			lines:
				step && value !== undefined
					? [{ text: shown, item: { address, path, value } }]
					: [],
			next: [
				...(path ? [showLine(at, "--changed", path)] : []),
				showLine(at, "--state"),
			],
			exit: step && value !== undefined ? EXIT.done : EXIT.refused,
		},
		{ full: true },
	);
}

export const StateAnswers = {
	steps: stepsAnswer,
	changed: changedAnswer,
	find: findAnswer,
	check: checkAnswer,
	threadCheck: threadCheckAnswer,
	schema: schemaAnswer,
	thread: threadAnswer,
	value: valueAnswer,
	turnOf,
};
