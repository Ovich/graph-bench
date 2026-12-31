// Copy ↑ and `--find` on a call (call-labs#D6, #D23, D35 (3), (6), (7)): the context up to a block as `{headers,
// body}` from the call's rebuild, checked sendable or said why not; the blocks holding some words, as `--patch` takes them.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ASKED_INSTEAD } from "@graph-bench/anthropic";
import {
	type ContextCopy,
	EXIT,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { ANTHROPIC_VERSION_OF, COPIES_DIR } from "./consts";
import type { LabContext, LabReadContext } from "./lab-context";
import { type FoundCall, foundCall, rebuiltOf } from "./lab-opening";
import { callAddressOf } from "./reading/lab-addresses";

type Turn = { role: string; content: string | Record<string, unknown>[] };

const blocksOf = (turn: Turn): Record<string, unknown>[] =>
	typeof turn.content === "string" ? [] : turn.content;

/** Every `tool_use` answered by a later `tool_result` (D6). */
function unansweredToolUse(messages: Turn[]): boolean {
	const answered = new Set(
		messages.flatMap((turn) =>
			blocksOf(turn)
				.filter((block) => block.type === "tool_result")
				.map((block) => block.tool_use_id),
		),
	);
	return messages.some((turn) =>
		blocksOf(turn).some(
			(block) => block.type === "tool_use" && !answered.has(block.id),
		),
	);
}

/** The body up to a tool or the answer format: what stands after them left out, nothing added. */
function cutBeforeSystem(
	body: Record<string, unknown>,
	block: string,
): Record<string, unknown> | undefined {
	const { messages: _messages, ...kept } = body;
	const tool = /^tools\[(\d+)\]$/.exec(block);
	if (tool) {
		const { system: _system, output_config, ...rest } = kept;
		const { format: _format, ...output } = (output_config ?? {}) as Record<
			string,
			unknown
		>;
		const tools = (body.tools ?? []) as unknown[];
		if (!tools[Number(tool[1])]) return undefined;
		return {
			...rest,
			...(Object.keys(output).length ? { output_config: output } : {}),
			tools: tools.slice(0, Number(tool[1]) + 1),
		};
	}
	const format = (body.output_config as { format?: unknown } | undefined)
		?.format;
	return block === "output_config.format" && format !== undefined
		? kept
		: undefined;
}

/** The body with its messages up to and including the block, or why the address is none. */
function cutMessages(
	body: Record<string, unknown>,
	block: string,
): { body: Record<string, unknown>; messages: Turn[] } | string {
	const messages = (body.messages ?? []) as Turn[];
	const part = /^messages\[(\d+)\](?:\.content\[(\d+)\])?$/.exec(block);
	if (!part)
		return `${block} is not a block: tools[<i>], system[<j>], output_config.format or messages[<i>].content[<j>]`;
	const at = Number(part[1]);
	const turn = messages[at];
	if (!turn) return `no block ${block} in the call`;
	const kept =
		part[2] === undefined || typeof turn.content === "string"
			? turn
			: { ...turn, content: turn.content.slice(0, Number(part[2]) + 1) };
	return { body, messages: [...messages.slice(0, at), kept] };
}

const systemUpTo = (body: Record<string, unknown>, at: number): unknown[] =>
	((body.system ?? []) as unknown[]).slice(0, at + 1);

/** The body up to and including the block, and what was added to it. */
function cutBody(
	body: Record<string, unknown>,
	block: string,
): { body: Record<string, unknown>; added: string[] } | string {
	const before = cutBeforeSystem(body, block);
	if (before) return { body: before, added: [] };
	const system = /^system\[(\d+)\]$/.exec(block);
	if (system) {
		const messages = (body.messages ?? []) as Turn[];
		const firstUser = messages[0]?.role === "user" ? [messages[0]] : [];
		return {
			body: {
				...body,
				system: systemUpTo(body, Number(system[1])),
				messages: firstUser,
			},
			added: firstUser.length ? ["the call's first user turn"] : [],
		};
	}
	const upTo = cutMessages(body, block);
	if (typeof upTo === "string") return upTo;
	const cut = upTo.messages;
	const added: string[] = [];
	const last = cut.at(-1);
	const trailing =
		last?.role === "assistant"
			? blocksOf(last).filter((each) => each.type === "tool_use")
			: [];
	if (trailing.length) {
		cut.push({
			role: "user",
			content: trailing.map((each) => ({
				type: "tool_result",
				tool_use_id: each.id,
				content: ASKED_INSTEAD,
			})),
		});
		added.push("a placeholder tool_result");
	}
	return { body: { ...body, messages: cut }, added };
}

/** Why the copy is not sendable, if it is not (D6, D35 (3)). */
function notSendableWhy(body: Record<string, unknown>): string | undefined {
	const messages = (body.messages ?? []) as Turn[];
	if (messages.length === 0) return "no messages";
	const holdsToolUse = messages.some((turn) =>
		blocksOf(turn).some((block) => block.type === "tool_use"),
	);
	if (holdsToolUse && body.tools === undefined)
		return "tools not in the stream: a lab's tools.json holds them";
	if (unansweredToolUse(messages)) return "a tool_use is not answered";
	if (messages.at(-1)?.role !== "user") return "it ends on an assistant turn";
	return undefined;
}

/** The copy of a call's context up to a block (the read API's copy route too). */
export function contextCopyOf(
	context: LabReadContext,
	typedCall: string,
	block: string,
): ContextCopy | string {
	const address = callAddressOf(typedCall);
	if (!address) return `${typedCall} is not a call`;
	const found = foundCall(context, address);
	if (typeof found === "string") return found;
	const rebuilt = rebuiltOf(found);
	if (!rebuilt) return `${found.address}: its request is not in the stream`;
	return copyOfBody(
		JSON.parse(rebuilt.written.body.toString("utf8")),
		found.language,
		block,
	);
}

const headersOf = (language: keyof typeof ANTHROPIC_VERSION_OF) => ({
	"anthropic-version": ANTHROPIC_VERSION_OF[language],
	"content-type": "application/json",
});

/**
 * A lab's copy (call-lab#D6): exactly the blocks from the top down to and with this one, in the order the lab shows
 * them (tools, system, answer format, messages), nothing added and nothing said of whether it could be sent.
 */
export function labCopyOf(
	body: Record<string, unknown>,
	language: keyof typeof ANTHROPIC_VERSION_OF,
	block: string,
): ContextCopy | string {
	const copied = (cut: Record<string, unknown>): ContextCopy => ({
		sendable: true,
		headers: headersOf(language),
		body: cut,
		added: [],
	});
	const before = cutBeforeSystem(body, block);
	if (before) return copied(before);
	const system = /^system\[(\d+)\]$/.exec(block);
	if (system) {
		const { messages: _messages, output_config, ...kept } = body;
		const { format: _format, ...output } = (output_config ?? {}) as Record<
			string,
			unknown
		>;
		const at = Number(system[1]);
		const whole = typeof body.system === "string" && at === 0;
		if (!whole && !(body.system as unknown[] | undefined)?.[at])
			return `no block ${block} in the call`;
		return copied({
			...kept,
			...(Object.keys(output).length ? { output_config: output } : {}),
			system: whole ? body.system : systemUpTo(body, at),
		});
	}
	const upTo = cutMessages(body, block);
	return typeof upTo === "string"
		? upTo
		: copied({ ...upTo.body, messages: upTo.messages });
}

/** The copy of a request body up to a block, as `{headers, body}`. */
function copyOfBody(
	body: Record<string, unknown>,
	language: keyof typeof ANTHROPIC_VERSION_OF,
	block: string,
): ContextCopy | string {
	const cut = cutBody(body, block);
	if (typeof cut === "string") return cut;
	const headers = headersOf(language);
	const why = notSendableWhy(cut.body);
	return why === undefined
		? { sendable: true, headers, body: cut.body, added: cut.added }
		: { sendable: false, why, headers, body: cut.body, added: cut.added };
}

/** Writes the copy to `path`; what went wrong, in words, when it could not (v1-F1: refused, never a 500). */
export function copyWriteFailureOf(
	path: string,
	whole: string,
): string | undefined {
	const folder = dirname(path);
	if (!existsSync(folder))
		return `--out: no folder ${folder}: make it first, or name a file in a folder that exists`;
	try {
		writeFileSync(path, whole);
		return undefined;
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		return `--out: could not write ${path}: ${why}`;
	}
}

/** `gbench show '<call>:<block>' --up-to [--check] [--out <file>]`. */
export function copiedUpTo(
	context: LabContext,
	typed: string,
	options: { check?: boolean; out?: string },
): VerbAnswer {
	const address = callAddressOf(typed);
	if (!address?.block)
		return refused(
			context,
			"show",
			`--up-to takes a block: '<call>:messages[0].content[0]', not ${typed}`,
			["gbench show --help"],
		);
	const call = typed.slice(0, typed.lastIndexOf(":"));
	const copy = contextCopyOf(context, call, address.block);
	if (typeof copy === "string")
		return refused(context, "show", copy, ["gbench show --help"]);
	const verdict = copy.sendable
		? "sendable"
		: `context, not sendable: ${copy.why}`;
	const whole = JSON.stringify(
		{ headers: copy.headers, body: copy.body },
		null,
		2,
	);
	const lines = [
		...(options.check || options.out ? [verdict] : []),
		...copy.added.map((added) => `added: ${added}`),
	];
	if (options.out) {
		const path = resolve(context.folder, options.out);
		const failure = copyWriteFailureOf(path, whole);
		if (failure)
			return refused(context, "show", failure, [copyOutLine(context, typed)]);
		lines.push(`written ${path}`);
	} else lines.push(whole);
	return answerOf(
		context,
		"copy",
		lines.join("\n"),
		[gbenchLine("lab", call, "--as", `${address.graphId}_${address.n}`)],
		EXIT.done,
		copy,
	);
}

/** `gbench show '<call>[:<block>]' --find 'words'`: each block holding them and its `--patch` fragment. */
export function foundWords(
	context: LabContext,
	typed: string,
	words: string,
): VerbAnswer {
	const address = callAddressOf(typed);
	const found: FoundCall | string = address
		? foundCall(context, address)
		: `${typed} is not a call`;
	if (typeof found === "string")
		return refused(context, "show", found, ["gbench show --help"]);
	const rebuilt = rebuiltOf(found);
	if (!rebuilt)
		return refused(
			context,
			"show",
			`${found.address}: its request is not in the stream`,
			["gbench show --help"],
		);
	const body = rebuilt.written.body;
	const hits = rebuilt.written.spans.flatMap((span) => {
		if (address?.block && span.address !== address.block) return [];
		const value = JSON.parse(
			body.subarray(span.start, span.end).toString("utf8"),
		);
		const text = typeof value === "string" ? value : JSON.stringify(value);
		return text.includes(words) ? [span.address] : [];
	});
	const lines = hits.length
		? hits.flatMap((at) => [
				at,
				`  --patch: ${JSON.stringify([{ at, old: words, new: words }])}`,
			])
		: [`"${words}" is in no block of ${found.address}`];
	return answerOf(
		context,
		"find",
		lines.join("\n"),
		[
			gbenchLine(
				"lab",
				found.address,
				"--as",
				`${address?.graphId ?? "call"}_${address?.n ?? 1}`,
			),
		],
		EXIT.done,
		{ blocks: hits },
	);
}

/**
 * The `--out` form of a copy (fixes#D9, v1-X10): a file under the records folder's copies (never the project's,
 * PD85), the folder made so the line runs as printed.
 */
export function copyOutLine(context: LabContext, typed: string): string {
	const folder = join(context.records.project.recordsFolder, COPIES_DIR);
	mkdirSync(folder, { recursive: true });
	const call = typed.replace(/:[^/]*$/, "").replaceAll("/", "_");
	return gbenchLine(
		"show",
		typed,
		"--up-to",
		"--out",
		join(folder, `${call}.json`),
	);
}
