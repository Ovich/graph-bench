// The state's `show` answers (graph-bench-state#D5–#D7, #D19–#D22): every line its address, bounded by default,
// the `--json` shape `StateAnswer` with `next` ranked.

import {
	type ChangeBaseline,
	type DiffShape,
	EXIT,
	type ExitCode,
	type RankedChange,
	type RankedSubgraphChange,
	type StateAnswer,
	type StateAnswerKind,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { CHARS_PER_TOKEN } from "../../lib/answer-cap";
import { gbenchLine } from "../../lib/command-lines";
import { plural } from "../../lib/plural";
import { answerOf } from "../../lib/verb-answers";
import { closestName } from "../../lib/verb-table";
import {
	countedChange,
	diffShapeOf,
	itemStepsOf,
	itemsChangedWords,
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
const STATE_ANSWER_CHARS = 16_000;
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
function dollarsToFourPlacesText(dollars: number): string {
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

/** A subgraph's first write against the thread's run before: ` vs run N` (graph-bench-field-fixes#D11). */
const baselineText = (baseline: ChangeBaseline | null) =>
	baseline ? ` vs run ${baseline.turn}` : "";

/** `  run 3 of its thread`; nothing for the one run of its thread (runs-cases-waves#D41). */
const runInThreadText = (nth: number, runs: number): string =>
	runs > 1 || nth > 1 ? `  run ${nth} of its thread` : "";

/** graph-bench-field-fixes#D12: the summary's channels past this are counted, not listed. */
const SUMMARY_CHANNELS = 40;

/** graph-bench-large-state#D1: the "other" tier, folded unless `--all`. */
const OTHER_FOLD_WORDS = "not read by a model call, not an output";

/** The ranked changes shown and the "other" ones folded (graph-bench-large-state#D1, #D4). */
function shownRanked<C extends { tier: RankedChange["tier"] }>(
	ranked: C[],
	all: boolean,
): { shown: C[]; folded: number } {
	const shown = all ? ranked : ranked.filter((each) => each.tier !== "other");
	return { shown, folded: ranked.length - shown.length };
}

const foldedOtherLine = (folded: number, unfoldLine: string) =>
	`+${folded} other channel${folded === 1 ? "" : "s"} changed (${OTHER_FOLD_WORDS}): ${unfoldLine}`;

/** One line per channel the run changed, ranked, its count and writers (graph-bench-field-fixes#D2, large-state#D1). */
function channelChangeLines(
	changed: RankedChange[],
	folded: number,
	unfoldLine: string,
): string[] {
	return [
		...changed
			.slice(0, SUMMARY_CHANNELS)
			.map(
				(each) =>
					`${each.channel}: ${each.summary}${each.writers.length ? ` by ${each.writers.join(", ")}` : ""}${each.tier === "other" ? "  (other)" : ""}`,
			),
		...(changed.length > SUMMARY_CHANNELS
			? [`… ${changed.length - SUMMARY_CHANNELS} more channels changed`]
			: []),
		...(folded ? [foldedOtherLine(folded, unfoldLine)] : []),
	];
}

/** graph-bench-field-fixes-2#D5: a subgraph's channel lines past this are counted, not listed. */
const SUBGRAPH_CHANNELS = 20;

const writerRunsText = (writers: RankedSubgraphChange["writers"]) =>
	writers
		.map(({ node, runs }) => (runs > 1 ? `${node} ×${runs}` : node))
		.join(", ");

/**
 * Per subgraph, a line per channel it changed, ranked, indented under the parent node, and whether the parent took it
 * up (graph-bench-field-fixes-2#D4, #D5; large-state#D1): `  offer_phase › requirements: 2 items changed by
 * judge_requirements ×2 → parent: unchanged`.
 */
function subgraphChangeLines(changed: RankedSubgraphChange[]): string[] {
	const bySubgraph = new Map<string, RankedSubgraphChange[]>();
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

/** graph-bench-large-state#D4: a shape's rows past this are counted, not listed. */
const SHAPE_ROWS = 5;
const SHAPE_MARK = { added: "+", removed: "-", changed: "~", same: "=" };

/**
 * A change in its D2 shape (graph-bench-large-state#D2, #D4): a head, then at most a few rows, each its address:
 * appended items, a keyed table's rows, a text's changed sentences, an object's keys, or `old → new`.
 */
function shapeText(
	shape: DiffShape,
	address: string,
): { head: string; rows: string[] } {
	const rowsOf = (rows: string[], noun: string) => [
		...rows.slice(0, SHAPE_ROWS).map((row) => `  ${address}  ${row}`),
		...(rows.length > SHAPE_ROWS
			? [`  ${address}  … ${rows.length - SHAPE_ROWS} more ${noun}`]
			: []),
	];
	switch (shape.shape) {
		case "appended":
			return {
				head: `appended ${shape.items.length}`,
				rows: rowsOf(
					shape.items.map((item) => `+ ${firstLineOf(item)}`),
					"items",
				),
			};
		case "keyed":
			return {
				head: `keyed by ${shape.keyedBy ?? "value"}: ${(
					["added", "removed", "changed"] as const
				)
					.map(
						(how) =>
							[
								how,
								shape.rows.filter((row) => row.how === how).length,
							] as const,
					)
					.filter(([, count]) => count)
					.map(([how, count]) => `${count} ${how}`)
					.join(", ")}`,
				rows: rowsOf(
					shape.rows.map((row) =>
						// a removed item by its key alone (graph-bench-field-fixes-2#D2); one matched by value shows it
						row.how === "removed" && row.key
							? `-${row.key}`
							: `${SHAPE_MARK[row.how]}${row.key ?? "(by value)"} ${firstLineOf(row.how === "removed" ? row.old : row.new)}`,
					),
					"rows",
				),
			};
		case "text": {
			const changed = shape.segments.filter((each) => each.how !== "same");
			return {
				head: `text: ${changed.length} passage${changed.length === 1 ? "" : "s"} changed`,
				rows: rowsOf(
					changed.map(
						(each) => `${SHAPE_MARK[each.how]} ${firstLineOf(each.text)}`,
					),
					"passages",
				),
			};
		}
		case "keys":
			return {
				head: `keys: ${shape.keys.map((each) => `${SHAPE_MARK[each.how]}${each.key}`).join(" ")}`,
				rows: rowsOf(
					shape.keys.map(
						(each) =>
							`${SHAPE_MARK[each.how]}${each.key} ${changeValuesText(each.old, each.new, address)}`,
					),
					"keys",
				),
			};
		case "scalar":
			return {
				head: changeValuesText(shape.old, shape.new, address),
				rows: [],
			};
	}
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
	/** `--state`'s head: the run's changes, ranked, "other" folded unless `--all` (graph-bench-large-state#D1, #D4) */
	changed?: { shown: RankedChange[]; folded: number; unfoldLine: string };
	/** `--state`'s head: each channel a subgraph changed (graph-bench-field-fixes-2#D4) */
	subgraphChanged?: RankedSubgraphChange[];
	/** `--state`'s steps folded; printed after the steps */
	folded?: { steps: number; nodes: string[]; line: string };
}

function answer<K extends StateAnswerKind>(
	context: AnswerContext,
	built: Built<K>,
	bounds: StateBounds,
): VerbAnswer {
	const head = [
		...(built.changed
			? channelChangeLines(
					built.changed.shown,
					built.changed.folded,
					built.changed.unfoldLine,
				)
			: []),
		...(built.subgraphChanged
			? subgraphChangeLines(built.subgraphChanged)
			: []),
	];
	const { kept, total } = within(
		built.lines,
		bounds,
		head.join("\n").length +
			JSON.stringify(built.changed?.shown ?? []).length +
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
		...(built.changed
			? {
					changed: built.changed.shown,
					...(built.changed.folded
						? { otherChanged: built.changed.folded }
						: {}),
				}
			: {}),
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
				? itemsChangedWords(change.old, change.new)
				: change.change;
	return [`${at}  ${how} (${plural(change.size, "char")})${by}${keyed}`];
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

/** `5 steps, 4 more inside subgraphs`: the run's own steps as the page counts them, then the subgraphs' besides. */
function stepCountWords(
	steps: { checkpoint: { namespace: string } }[],
): string {
	const own = steps.filter((step) => !step.checkpoint.namespace).length;
	const inside = steps.length - own;
	return `${own} step${own === 1 ? "" : "s"}${inside ? `, ${inside} more inside subgraphs` : ""}`;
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
	options: {
		node?: string;
		steps?: boolean;
		all?: boolean;
		/** Why the run kept no checkpoints, when the records know (T83). */
		noCheckpointsWhy?: string;
	} & StateBounds,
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
				summary: `${at}: no checkpoint state recorded (${options.noCheckpointsWhy ?? "a run from before 0.1.2, or a server without the checkpoints stream"})`,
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
				summary: `${at}: no step ${options.node} ran; its steps: ${knownNodes.join(", ") || "none"}`,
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
	// graph-bench-large-state#D1, #D4: ranked by facts, "other" folded unless --all
	const ranked = options.node ? undefined : StateReading.ranked(source, run);
	const changed = ranked && {
		...shownRanked(ranked.changes, options.all === true),
		unfoldLine: showLine(at, "--state", "--all"),
	};
	// subgraph lines keep every tier, ranked, under their node; past 20 they are counted (field-fixes-2#D5)
	const subgraphChanged = ranked?.subgraphs;
	const changedCount = ranked?.changes.length;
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
			summary: `${address}: ${stepCountWords(steps)}${options.node ? ` of ${options.node}` : ""}${changedCount !== undefined ? `, ${options.all ? "all " : ""}${changedCount} channel${changedCount === 1 ? "" : "s"} changed` : ""}`,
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
				...(options.all ? ["--all"] : []),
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

/** An unknown channel refused with the closest name and the channels held (V1-m2, as `--state-schema --channel`). */
function unknownChannelAnswer(
	context: AnswerContext,
	source: StateSource,
	at: RunRef | ThreadRef,
	channel: string,
	retry: (named: string) => string,
	bounds: StateBounds,
): VerbAnswer | null {
	const known = StateReading.channelsOf(source, at);
	if (known.includes(channel) || known.length === 0) return null;
	const guess = closestName(channel, known);
	const address = "threadId" in at ? threadAddress(at) : runAddress(at);
	return answer(
		context,
		{
			kind: "path-history",
			address: `${address}/state:${channel}`,
			summary: `${address}: no channel ${channel}${guess ? `; did you mean ${guess}?` : ""} its channels: ${known.join(", ")}`,
			lines: [],
			next: [retry(guess ?? known[0] ?? channel)],
			exit: EXIT.refused,
		},
		bounds,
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
	const unknown = unknownChannelAnswer(
		context,
		source,
		at,
		path.split(/[.[]/)[0] ?? path,
		(named) => showLine(address, "--changed", named),
		options,
	);
	if (unknown) return unknown;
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
				summary: `${address}: no run ${options.sinceTurn}; it has ${turns} run${turns === 1 ? "" : "s"}`,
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
		// graph-bench-large-state#D2, #D4: the change in the shape its values call for
		const shape = diffShapeOf(change.old, change.new);
		const shaped = shapeText(shape, `${stepAt}:${path}`);
		return {
			text: [
				`${stepAt}:${path}${runInThreadText(change.turn, turns)}  ${change.change}${change.writer ? ` by ${change.writer}` : ""}${baselineText(change.baseline)}${change.handedBackFrom ? `  handed back from ${change.handedBackFrom}` : ""}  ${shaped.head}`,
				...shaped.rows,
			].join("\n"),
			item: {
				shape,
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
			? `${address}: ${path} not touched since run ${since} of its thread${last ? `; last written at run ${last.turn} by ${last.writer ?? "an unknown task"} (${runAddress(last.run)}/${last.stepRef})` : "; never written before it"}`
			: `${address}: ${path} changed at ${history.changes.length} step${history.changes.length === 1 ? "" : "s"}${since !== undefined ? ` since run ${since} of its thread` : ""}`;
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
		// graph-bench-large-state#D1, #D3: each run's changes ranked; the thread's first run seeds it
		const ranked = StateReading.ranked(source, run);
		const { shown, folded } = shownRanked(ranked.changes, false);
		const changeLines = ranked.seeding
			? [`started with ${ranked.seeding.channels} channels`]
			: ranked.changes.length
				? channelChangeLines(shown, folded, showLine(at, "--state", "--all"))
				: ["changed: nothing"];
		return {
			text: [
				`${at}${runInThreadText(run.turn, runs.length)}  ${run.status}  ${run.calls} call${run.calls === 1 ? "" : "s"}${run.tokens === null ? "" : `  ${run.tokens} tokens`}${run.costUsd === null ? "" : `  ${dollarsToFourPlacesText(run.costUsd)}`}${ms === null ? "" : `  ${(ms / 1000).toFixed(1)} s`}`,
				`  input: ${input}`,
				...changeLines.map((line) => `  ${line}`),
			].join("\n"),
			item: {
				address: at,
				run: at,
				turn: run.turn,
				status: run.status,
				input,
				channelsChanged: run.channelsChanged,
				changes: ranked.changes.map(
					({ channel, tier, size, summary, shape }) => ({
						channel,
						tier,
						size,
						summary,
						shapeKind: shape.shape,
					}),
				),
				seeding: ranked.seeding,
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
			summary: `${address}: ${runs.length} run${runs.length === 1 ? "" : "s"}, ${calls} call${calls === 1 ? "" : "s"}${tokens === null ? "" : `, ${tokens} tokens`}${cost === null ? "" : `, ${dollarsToFourPlacesText(cost)}`}`,
			lines,
			next: last
				? [
						showLine(runAddress(last), "--state"),
						// SH3-5: a seeded run's thread is on the bench's own server of the original, not the one `run` talks to
						...(runs.some((run) => run.isSeeded)
							? []
							: [
									gbenchLine(
										"run",
										thread.graphId,
										"--thread",
										address,
										"--input",
										"-",
									),
								]),
					]
				: [showLine(thread.graphId)],
		},
		bounds,
	);
}

/**
 * `<graph>/thread:<id> --channel <c>` (graph-bench-large-state#D4, US3): the channel's log, every write over the
 * thread's runs: run, writer@step, address, change in its D2 shape.
 */
function channelLogAnswer(
	context: AnswerContext,
	source: StateSource,
	thread: ThreadRef,
	channel: string,
	bounds: StateBounds,
): VerbAnswer {
	const unknown = unknownChannelAnswer(
		context,
		source,
		thread,
		channel,
		(named) => showLine(threadAddress(thread), "--channel", named),
		bounds,
	);
	if (unknown) return unknown;
	const address = `${threadAddress(thread)}/state:${channel}`;
	const writes = StateReading.channelLog(source, thread, channel);
	const lines = writes.map((write) => {
		const at = `${write.address}:${channel}`;
		const shaped = shapeText(write.shape, at);
		return {
			text: [
				`${at}  ${write.run}  ${write.writer ?? "?"}@${write.step}  ${write.change}  ${shaped.head}`,
				...shaped.rows,
			].join("\n"),
			item: write,
		};
	});
	const last = writes.at(-1);
	return answer(
		context,
		{
			kind: "channel-log",
			address,
			summary: `${address}: ${writes.length} write${writes.length === 1 ? "" : "s"} over ${source.runsOfThread(thread).length} run${source.runsOfThread(thread).length === 1 ? "" : "s"}`,
			lines,
			next: last
				? [
						showLine(`${last.address}:${channel}`, "--full"),
						showLine(`${thread.graphId}/${last.run}`, "--changed", channel),
					]
				: [showLine(threadAddress(thread))],
			fullLine: showLine(threadAddress(thread), "--channel", channel, "--full"),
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
	const steps = StateReading.steps(source, run);
	const roots = steps.flatMap((each) =>
		each.checkpoint.namespace ? [] : [each.checkpoint.step],
	);
	// an address noted before a subgraph's writes had their node's step: the same end, at the next root step
	const next = stepRef.replace(/^state@(-?\d+)(?=\/ns:)/, (_, typed) => {
		const later = roots.find((root) => root > Number(typed));
		return `state@${later ?? typed}`;
	});
	const step =
		steps.find((each) => each.stepRef === stepRef) ??
		steps.find((each) => each.stepRef === next);
	const address = `${at}/${step?.stepRef ?? stepRef}${path ? `:${path}` : ""}`;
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
	channelLog: channelLogAnswer,
	value: valueAnswer,
	turnOf,
};
