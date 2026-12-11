// show's call forms (calls#D19): a run's calls listed, a call whole, a block, `--read` on a call; refusals exit 2.
import {
	type Block,
	type CallDetail,
	type CallRow,
	type CallTools,
	callNumberOf,
	EXIT,
	isFailedModelCall,
	isLiveRow,
	isModelCall,
	REQUEST_NOT_CAPTURED,
	TOOLS_FROM_TOOL_USE,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import {
	blockNotesOf,
	replyMissNote,
	replyOfBlocks,
	replyValueAt,
	structuredOf,
} from "../lib/reply-paths";
import { aboutAddress, answerOf, refused } from "../lib/verb-answers";
import {
	type CallRecord,
	gradeLine,
	gradesOfTarget,
	type RunRow,
} from "../records";
import type { CallsContext } from "./call-fold";
import {
	callCountsOf,
	callsFromOf,
	detailOf,
	type RunFacts,
	rowsOf,
} from "./call-views";
import { captureLine } from "./capture-counts";
import {
	CHARS_PER_TOKEN,
	FRAME_MARGIN_CHARS,
	MIN_BLOCK_CHARS,
	NOT_IN_STREAM,
	PREVIEW_CHARS,
	SHOW_CHARS_DEFAULT,
} from "./consts";
import { type ContextDiffAgainst, contextDiffAnswer } from "./context-diff";
import { type ReadCall, readCallsOf } from "./read-calls";
import { type RunStats, runStatsOf } from "./run-stats";
import { stopsLine, stopWordOf } from "./stop-reasons";

export interface ShowOptions {
	read?: string;
	max?: number;
	/** graph-bench-state#D8: diff the call's context against the previous call of its node or run. */
	contextDiff?: ContextDiffAgainst;
	/** What cache/ and cost/ found, handed in by the caller (cost-cache §3 *Composition*). */
	facts?: RunFacts;
}

/** A `gbench show` line, its address quoted as sh and both PowerShells take it (calls#D19), else a hint (SECURITY.md). */
export function showLineOf(address: string, ...more: string[]): string {
	return gbenchLine("show", address, ...more);
}

/** `<graph>/<run>/<call>[:<block>]`, the project prefix dropped. */
/** What follows a run in a call's address, `<call>[:<block>]`: `0002`, `0002:messages[2].content[0]`. */
function callPartOf(part: string): { call: string; block?: string } {
	const colon = part.indexOf(":");
	if (colon < 0) return { call: part };
	return { call: part.slice(0, colon), block: part.slice(colon + 1) };
}

const clockOf = (iso: string | undefined): string =>
	iso ? (iso.split("T")[1]?.slice(0, 8) ?? "—") : "—";
const msOf = (ms: number | undefined): string =>
	ms === undefined ? "—" : `${ms} ms`;
const tokensOf = (n: number | undefined): string =>
	n === undefined ? "—" : String(n);
const pathText = (row: CallRow): string => row.path.join(" › ");
const oneLine = (text: string, most: number): string => {
	const flat = text.replace(/\s+/g, " ");
	return flat.length > most ? `${flat.slice(0, most - 1)}…` : flat;
};

/** One line of the trace: a model call or a tool; custom events are the Client's (client/), not the trace's. */
function rowLine(row: CallRow): string {
	switch (row.kind) {
		case "model":
			return [
				row.number ?? "—",
				clockOf(row.sentAt),
				pathText(row),
				row.model ?? "not in state",
				msOf(row.tookMs),
				`in ${tokensOf(row.inputTokens)} / out ${tokensOf(row.outputTokens)}`,
				...row.tags,
				...(row.capture ? [`capture ${row.capture}`] : []),
				row.stopAbnormal
					? stopWordOf(row.stopReason)
					: `stop ${row.stopReason ?? "—"}`,
				...(isLiveRow(row) ? ["answering…"] : []),
				...(row.error ? [`failed: ${oneLine(row.error, PREVIEW_CHARS)}`] : []),
			].join("  ");
		default:
			return [
				"—   ",
				clockOf(row.sentAt),
				pathText(row),
				`tool ${row.name ?? "?"}`,
				msOf(row.tookMs),
				row.error
					? `failed: ${oneLine(row.error, PREVIEW_CHARS)}`
					: `→ ${row.preview ?? (isLiveRow(row) ? "running…" : "")}`,
			].join("  ");
	}
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** `calls: 2 model calls, 1 tool` (calls#D19, D34). */
export function countsLine(counts: { calls: number; tools: number }): string {
	return `calls: ${plural(counts.calls, "model call")}, ${plural(counts.tools, "tool")}`;
}

/** What an outside run's calls are, and the run that gives them whole (calls#D18). */
function outsideNote(
	run: RunRow,
	rows: CallRow[],
): { lines: string[]; next: string[] } {
	const from = callsFromOf(run);
	if (from === "stream") return { lines: [], next: [] };
	if (from === "pending")
		return {
			lines: ["calls: read from its state when it ends"],
			next: [],
		};
	// fixes#D7: with no input to reuse, the graph view names a first run that works
	const again =
		run.input === undefined
			? gbenchLine("show", run.graphId)
			: gbenchLine("run", run.graphId, "--input", "@last");
	if (rows.length > 0)
		return {
			lines: [
				`started by ${run.startedBy} · its calls as its state keeps them: model, usage and answer · their requests and timing come with a run the bench starts`,
			],
			next: [again],
		};
	if (run.status === "running" || run.status === "pending")
		return { lines: [], next: [] };
	return {
		lines: [
			from === "no-state"
				? "calls: no state kept by the server"
				: "calls: no model call kept in its state",
		],
		next: [again],
	};
}

/** D35: a bench run whose calls were completed from its state says from which call on, and why. */
function readWhileDownLine(context: CallsContext, run: RunRow): string[] {
	const read = readFromStateOf(context, run);
	if (!read) return [];
	return [
		`calls ${read.after ? `after ${read.after} ` : ""}read from its state: the bench was down while it ran`,
	];
}

/** D35, decided here only for the CLI's line and the read API: from which call on a bench run's calls came from state. */
export function readFromStateOf(
	context: CallsContext,
	run: RunRow,
): { after: string | null } | null {
	if (callsFromOf(run) !== "stream") return null;
	// read from state, as recorded on the row: added from it, or a streamed call completed from it (state-calls.ts)
	const fromState = (call: CallRecord) =>
		call.source === "state" ||
		(call.params as { readFromState?: unknown } | undefined)?.readFromState ===
			true;
	const models = context.records.calls.of(run).filter(isModelCall);
	const first = models.findIndex(fromState);
	if (first < 0) return null;
	const before = models[first - 1]?.n;
	return { after: before === undefined ? null : callNumberOf(before) };
}

/** A run's calls for its show: the lines after sprint 2's, their `next:`, and the rows for its JSON. */
export interface RunCallsPart {
	lines: string[];
	next: string[];
	rows: CallRow[];
	/** The run's stop counts and capture counts, served in its `--json` beside the rows (field-019#D2, #D3). */
	stats: RunStats;
}

const allExact = ({ captureCounts }: RunStats): boolean =>
	captureCounts.stream + captureCounts.state === 0;

/** The run's calls, after sprint 2's lines: the list and its `next:` (calls#D19). */
export function runCallsPart(
	context: CallsContext,
	run: RunRow,
	facts?: RunFacts,
	captureOffNow = false,
): RunCallsPart {
	const all = rowsOf(run, readCallsOf(context.records, run), facts);
	const rows = all.filter((row) => row.kind !== "custom");
	const customEvents = all
		.filter((row) => row.kind === "custom")
		.reduce((sum, row) => sum + (row.events ?? 1), 0);
	const note = outsideNote(run, rows);
	const stats = runStatsOf(rows);
	const clientLine = customEvents
		? [
				`${plural(customEvents, "custom event")} → ${gbenchLine("show", `${run.graphId}/${run.name}`, "--client")}`,
			]
		: [];
	if (rows.length === 0)
		return { ...note, lines: [...note.lines, ...clientLine], rows, stats };
	const target = rows.find(isFailedModelCall) ?? rows.find(isModelCall);
	const exactnessLine = captureLine(stats.captureCounts);
	const stopLine = stopsLine(stats.stops);
	// grades#1252: the run's own grades, then each call's under it, one line per grader
	const grades = context.records.grades.list({
		graphId: run.graphId,
		run: run.name,
	});
	const gradeLines = (kind: "run" | "call", n?: number) =>
		gradesOfTarget(grades, kind, n).map((grade) => `    ${gradeLine(grade)}`);
	return {
		rows,
		stats,
		lines: [
			countsLine(callCountsOf(context, run)),
			...(stopLine ? [stopLine] : []),
			...(exactnessLine ? [exactnessLine] : []),
			...clientLine,
			...readWhileDownLine(context, run),
			...note.lines,
			...gradeLines("run"),
			...rows.flatMap((row) => [
				`  ${rowLine(row)}`,
				...(row.number ? gradeLines("call", Number(row.number)) : []),
			]),
		],
		next: [
			...note.next,
			...(target?.address ? [showLineOf(target.address)] : []),
			...(captureOffNow && !allExact(stats)
				? [gbenchLine("capture", "on")]
				: []),
		],
	};
}

/** A block's text under its header, every line indented. */
const indented = (text: string): string =>
	text
		.split("\n")
		.map((line) => `    ${line}`)
		.join("\n");

function blockHeader(block: Block): string {
	const label = block.address.startsWith("tools[") ? "tools" : block.role;
	return `  ${block.address}  ${label}  ${block.type}  ${block.chars} chars${block.cacheControl ? "  ▲ cache_control" : ""}`;
}

/** The tools a call could use (large-state#D7): their definitions' names, or the names `tool_use` asked for. */
function toolsLine(tools: CallTools): string {
	if (tools.from === "request")
		return tools.definitions.length
			? `  tools: ${tools.definitions.length} defined in the request`
			: "  tools: none in the request";
	return `  ${TOOLS_FROM_TOOL_USE}: ${tools.names.length ? tools.names.join(", ") : "none"}`;
}

function parametersLine(detail: CallDetail): string {
	const p = detail.parameters;
	return [
		"parameters:",
		`model ${p.model ?? "not in state"}`,
		...(p.provider ? [`provider ${p.provider}`] : []),
		`max_tokens ${p.maxTokens ?? "—"}`,
		`temperature ${p.temperature ?? "—"}`,
		...(detail.capture !== "exact"
			? [`· not in the stream: ${NOT_IN_STREAM.join(", ")}`]
			: [
					`tool_choice ${p.toolChoice === undefined ? "—" : JSON.stringify(p.toolChoice)}`,
					`thinking ${p.thinking === undefined ? "—" : JSON.stringify(p.thinking)}`,
					`effort ${p.effort ?? "—"}`,
					...Object.entries(p.otherParams ?? {}).map(
						([key, value]) => `${key} ${JSON.stringify(value)}`,
					),
				]),
	].join("  ");
}

function headerLine(
	address: string,
	detail: CallDetail,
	costText?: string,
): string {
	const row = detail.row;
	return [
		address,
		pathText(row),
		row.model ?? "not in state",
		`sent ${clockOf(row.sentAt)}`,
		`took ${msOf(row.tookMs)}`,
		`first token ${msOf(row.firstTokenMs)}`,
		`in ${tokensOf(row.inputTokens)}`,
		`out ${tokensOf(row.outputTokens)}`,
		row.stopAbnormal
			? stopWordOf(row.stopReason)
			: `stop ${detail.stopReason ?? "—"}`,
		...cacheAndCostOf(detail, costText),
		row.state,
		`capture ${detail.capture}`,
		...(row.error ? [`error: ${row.error}`] : []),
	].join("  ");
}

/** What the hook saw of the call besides its bytes: where it went, how it ended, whether the SDK retried. */
function capturedLine(detail: CallDetail): string[] {
	const seen = detail.captured;
	if (!seen) return [];
	const retries = seen.attempts.length - 1;
	return [
		[
			`captured: POST ${seen.host}${seen.path}`,
			`status ${seen.status ?? "—"}`,
			`first byte ${msOf(seen.firstByteMs)}`,
			`took ${msOf(seen.tookMs)}`,
			`retries ${retries}${retries > 0 ? ` (${seen.attempts.map((attempt) => attempt.status ?? attempt.error ?? "—").join(", ")})` : ""}`,
			...(seen.taskId ? [`task ${seen.taskId}`] : []),
			...(seen.error ? [`hook: ${seen.error}`] : []),
		].join("  "),
	];
}

/** The request's tools as blocks to show, cut and read like any block (`tools[0]`); the API's order puts them first. */
function toolBlocksOf(tools: CallTools): Block[] {
	if (tools.from !== "request") return [];
	return tools.definitions.map((definition, index) => {
		const text = JSON.stringify(definition, null, 2);
		const marked =
			typeof definition === "object" &&
			definition !== null &&
			"cache_control" in definition;
		return {
			address: `tools[${index}]`,
			role: "system" as const,
			type: "json" as const,
			chars: text.length,
			cacheControl: marked,
			text,
		};
	});
}

/** cost-cache#D18: `cache read <r>`, `cache written <w>` with its split, `cost $<x>` or its why; absent without facts. */
function cacheAndCostOf(
	detail: CallDetail,
	costText: string | undefined,
): string[] {
	const row = detail.row;
	if (row.outcome === undefined || row.outcome === null) return [];
	const split =
		(row.written ?? 0) === 0 || !detail.split
			? ""
			: detail.split === "not reported"
				? " (split not reported)"
				: ` (5m ${detail.split.fiveMin} · 1h ${detail.split.oneHour})`;
	return [
		`cache read ${row.read ?? "—"}`,
		`cache written ${row.written ?? "—"}${split}`,
		// D15: a failed call has no cost; its failure follows, in the provider's words
		...(row.state === "failed" || costText === undefined
			? []
			: [`cost ${costText}`]),
		...(detail.outputFrom === "provider"
			? ["output from the provider's usage"]
			: []),
	];
}

/** The call's JSON that `--read` masks (calls#D19). */
function callJsonOf(detail: CallDetail): Record<string, unknown> {
	return {
		row: detail.row,
		capture: detail.capture,
		captured: detail.captured ?? null,
		tools: detail.tools,
		parameters: detail.parameters,
		timing: detail.timing,
		context: detail.context,
		response: detail.response,
		stopReason: detail.stopReason ?? null,
		usage: {
			usage_metadata: detail.usage ?? null,
			"response_metadata.usage": detail.responseUsage ?? null,
		},
	};
}

function readAt(value: unknown, path: string): unknown {
	const keys = path.match(/[^.[\]]+/g) ?? [];
	return keys.reduce<unknown>((at, key) => {
		if (Array.isArray(at)) return at[Number(key)];
		if (at && typeof at === "object")
			return (at as Record<string, unknown>)[key];
		return undefined;
	}, value);
}

interface ShownCall {
	context: CallsContext;
	run: RunRow;
	read: ReadCall;
	address: string;
	options: ShowOptions;
}

function callAnswer({
	context,
	run,
	read,
	address,
	options,
}: ShownCall): VerbAnswer {
	const call = read.record;
	const detail = detailOf(run, read, options.facts);
	const costText = options.facts?.get(callNumberOf(call.n ?? 0))?.costText;
	const runAddress = `${run.graphId}/${run.name}`;
	if (options.read) {
		const json = callJsonOf(detail);
		// a call's `response.*` paths read as a try's do (lib/reply-paths): `response.text` the answer's text blocks
		const reply = replyOfBlocks(detail.response, json.usage);
		const lines: string[] = [];
		const read: Record<string, unknown> = {};
		for (const path of options.read.split(",").map((part) => part.trim())) {
			const isReply = path.startsWith("response.");
			const value = isReply ? replyValueAt(reply, path) : readAt(json, path);
			if (value === undefined)
				return refused(
					context,
					"show",
					isReply
						? `${address} has no ${path}: ${replyMissNote(reply, path)}`
						: `${address} has no ${path}; its keys: ${Object.keys(json).join(", ")}`,
					[showLineOf(address)],
				);
			read[path] = structuredOf(value);
			lines.push(
				`${path}: ${typeof read[path] === "string" ? read[path] : JSON.stringify(read[path], null, 2)}`,
			);
		}
		return aboutAddress(
			context,
			answerOf(
				context,
				"call",
				lines.join("\n"),
				[showLineOf(address)],
				EXIT.done,
				{ ...detail, read },
			),
			address,
		);
	}
	const budget =
		(options.max ?? SHOW_CHARS_DEFAULT / CHARS_PER_TOKEN) * CHARS_PER_TOKEN;
	const toolBlocks = toolBlocksOf(detail.tools);
	const blocks = [...toolBlocks, ...detail.context, ...detail.response];
	// T8: the frame (header, parameters, each block's header and cut line, the address) taken out first, so the
	// default line cap never drops a block the call form has budgeted
	const frame =
		headerLine(address, detail, costText).length +
		parametersLine(detail).length +
		blocks.reduce((sum, block) => sum + blockHeader(block).length + 40, 0) +
		FRAME_MARGIN_CHARS;
	const share = Math.max(
		MIN_BLOCK_CHARS,
		Math.floor((budget - frame) / Math.max(1, blocks.length)),
	);
	const cuts: string[] = [];
	const notes = blockNotesOf(detail.context);
	const prefixEnd = detail.cachedPrefixEnd;
	const blockLines = (block: Block) => {
		const left = block.text.length - share;
		if (left > 0) cuts.push(`${address}:${block.address}`);
		return [
			blockHeader(block) +
				(prefixEnd?.address === block.address
					? `  ◆ cached prefix ends here${prefixEnd.inferred ? " (inferred from token counts)" : ""}`
					: ""),
			indented(left > 0 ? block.text.slice(0, share) : block.text),
			...(left > 0 ? [`    cut: ${left} chars left`] : []),
		];
	};
	const contextLines =
		detail.capture === "state"
			? ["context: the request is not in the run's state", REQUEST_NOT_CAPTURED]
			: [
					"context:",
					...(detail.capture !== "exact" ? [REQUEST_NOT_CAPTURED] : []),
					toolsLine(detail.tools),
					...toolBlocks.flatMap(blockLines),
					...detail.context.flatMap(blockLines),
					...notes.lines,
				];
	const text = [
		headerLine(address, detail, costText),
		...notes.header,
		...capturedLine(detail),
		parametersLine(detail),
		...contextLines,
		"response:",
		...(detail.response.length
			? detail.response.flatMap(blockLines)
			: [`  ${isLiveRow(call) ? "still answering" : "no answer"}`]),
	].join("\n");
	const nextCall = readCallsOf(context.records, run).find(
		(each) =>
			each.record.kind === "model" && each.record.n === (call.n ?? 0) + 1,
	);
	const next = [
		...(cuts[0] ? [showLineOf(cuts[0])] : []),
		nextCall?.record.n
			? showLineOf(`${runAddress}/${callNumberOf(nextCall.record.n)}`)
			: showLineOf(runAddress),
	];
	return aboutAddress(
		context,
		{
			...answerOf(context, "call", text, next, EXIT.done, {
				...detail,
				emptyBlocks: notes.emptyBlocks,
				unrendered: notes.unrendered,
			}),
			truncated: cuts.length > 0,
		},
		address,
	);
}

function blockAnswer(shown: ShownCall, blockAddress: string): VerbAnswer {
	const { context, run, read, address, options } = shown;
	const detail = detailOf(run, read, options.facts);
	const blocks = [
		...toolBlocksOf(detail.tools),
		...detail.context,
		...detail.response,
	];
	const block = blocks.find((each) => each.address === blockAddress);
	if (!block)
		return refused(
			context,
			"show",
			`${address} has blocks: ${blocks.map((each) => each.address).join(", ") || "none"}`,
			[showLineOf(address)],
		);
	const budget =
		(options.max ?? SHOW_CHARS_DEFAULT / CHARS_PER_TOKEN) * CHARS_PER_TOKEN;
	// T8: the block's text up to the cap, its header, cut line and address left room under it
	const room = Math.max(
		MIN_BLOCK_CHARS,
		budget - blockHeader(block).length - FRAME_MARGIN_CHARS,
	);
	const left = block.text.length - room;
	const text = [
		blockHeader(block).trim(),
		left > 0
			? `${block.text.slice(0, room)}\ncut: ${left} chars left`
			: block.text,
	].join("\n");
	return aboutAddress(
		context,
		{
			...answerOf(
				context,
				"block",
				text,
				[
					...(left > 0
						? [
								showLineOf(
									`${address}:${blockAddress}`,
									"--max",
									String(
										Math.ceil(
											(block.text.length + FRAME_MARGIN_CHARS) /
												CHARS_PER_TOKEN,
										),
									),
								),
							]
						: []),
					showLineOf(address),
				],
				EXIT.done,
				block,
			),
			truncated: left > 0,
		},
		`${address}:${blockAddress}`,
	);
}

/** `show <graph>/<run>/<call>[:<block>]` on a run the records hold, given what follows the run. */
export function showCallForm(
	context: CallsContext,
	run: RunRow,
	part: string,
	options: ShowOptions,
): VerbAnswer {
	const runAddress = `${run.graphId}/${run.name}`;
	const parsed = callPartOf(part);
	const calls = readCallsOf(context.records, run).filter((each) =>
		isModelCall(each.record),
	);
	const numbers = calls.flatMap((each) =>
		each.record.n === undefined ? [] : [each.record.n],
	);
	const n = /^\d+$/.test(parsed.call) ? Number(parsed.call) : undefined;
	const read =
		n === undefined ? undefined : calls.find((each) => each.record.n === n);
	if (!read) {
		const has = numbers.length
			? `${runAddress} has calls ${callNumberOf(Math.min(...numbers))}–${callNumberOf(Math.max(...numbers))}`
			: `${runAddress} has no model call`;
		return refused(context, "show", has, [showLineOf(runAddress)]);
	}
	const address = `${runAddress}/${callNumberOf(read.record.n ?? 0)}`;
	if (options.contextDiff)
		return contextDiffAnswer(
			context,
			run,
			read.record,
			address,
			options.contextDiff,
		);
	const shown = { context, run, read, address, options };
	return parsed.block ? blockAnswer(shown, parsed.block) : callAnswer(shown);
}
