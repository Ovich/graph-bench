// PD42's output rules: `next:` lines runnable as printed in sh and PowerShell; the person's yes an `ask:`, a value to
// write a `fill:`, any other line a `hint:` (CLI decision 2); `--json` prints one envelope.
import { EXIT, isStateAnswer, type VerbAnswer } from "@graph-bench/contracts";
import {
	invokedCommand,
	invokedLine,
	type LineKind,
	lineKindOf,
	oneLine,
	printableText,
	sendLineAfterDry,
} from "./command-lines";

import { VERB_NAMES } from "./verb-table";

export { EXIT } from "@graph-bench/contracts";

/** A `gbench <verb>` inside a line (after a `: `, a `cd …; `, an `or `), or a bare `gbench` ending one after `: `. */
const EMBEDDED_COMMAND = new RegExp(
	`(?<![\\w@/.'-])gbench(?= (?:${VERB_NAMES.join("|")})(?: |$))|(?<=: )gbench$`,
	"g",
);

/**
 * A printed line with every command in it as gbench was invoked (T15): the one leading it, and those embedded in it, a
 * capture line's restart or doctor's start line, so they run as printed as the `next:` lines do. Prose keeps `gbench`.
 */
export const invokedText = (
	line: string,
	command = invokedCommand(),
): string =>
	command === "gbench"
		? line
		: invokedLine(line, command).replace(EMBEDDED_COMMAND, command);

/** An answer the CLI builds itself, refusing what it typed (exit 2). */
export function refusalAnswer(
	kind: string,
	address: string,
	text: string,
	next: string[],
): VerbAnswer {
	return {
		kind,
		address,
		text,
		data: { refused: text },
		truncated: false,
		next,
		exit: EXIT.refused,
	};
}

/**
 * A `next:` line that only repeats the command that just failed teaches nothing (v3-F9); one still running is no failure:
 * its repeat is how its result is read once in, never a dead end (v2-F15).
 */
export function nextLinesBeyond(
	answer: VerbAnswer,
	typedCommand: string,
): string[] {
	if (answer.exit === EXIT.done || answer.exit === EXIT.stillRunning)
		return answer.next;
	const beyond = answer.next.filter(
		(line) => line.trim() !== typedCommand.trim(),
	);
	// what is refused is fixed and typed again: that line alone is still the next one
	return beyond.length ? beyond : answer.next;
}

/**
 * fixes#D8: a dry send the instance found sendable is followed by the same command minus `--dry`, its `--set` and
 * `--patch <file>` kept; one that cannot run as printed gets a hint instead.
 */
function afterDry(answer: VerbAnswer, typed: string[]): VerbAnswer {
	const data = answer.data as { dry?: unknown; sendable?: unknown } | null;
	if (data?.dry !== true || data.sendable !== true) return answer;
	const line = sendLineAfterDry(typed);
	return line
		? { ...answer, next: [line, ...answer.next] }
		: { ...answer, text: `${answer.text}\nhint: send the same without --dry` };
}

/** The keys under which the project's own values stand, copied as they are (findings#B-d). */
const PROJECT_VALUE_KEYS = new Set([
	"values",
	"value",
	"payload",
	"old",
	"new",
	"before",
	"after",
	"result",
	"response",
	"body",
	"sent",
	"declared",
	"parameters",
	"otherParams",
	"toolChoice",
	"thinking",
]);

/** `input` and `output` are the project's where they hold an object or a list; `items` beside `shape: "appended"`. */
function holdsProjectValue(
	key: string,
	value: unknown,
	parent: object,
): boolean {
	if (PROJECT_VALUE_KEYS.has(key)) return true;
	if (key === "input" || key === "output")
		return typeof value === "object" && value !== null;
	return key === "items" && "shape" in parent && parent.shape === "appended";
}

/** Our own fraction: eight significant digits, never fewer than four decimals. */
function figureOf(value: number): number {
	if (Number.isInteger(value) || !Number.isFinite(value)) return value;
	const decimals = Math.max(4, 7 - Math.floor(Math.log10(Math.abs(value))));
	return Number(value.toFixed(Math.min(decimals, 100)));
}

/** The answer's data with our own figures cut to `figureOf`, the project's values untouched (fixes#D11, F8). */
function withFigures(value: unknown, key?: string, parent?: object): unknown {
	if (key !== undefined && parent && holdsProjectValue(key, value, parent))
		return value;
	if (typeof value === "number") return figureOf(value);
	if (Array.isArray(value)) return value.map((each) => withFigures(each));
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(
		Object.entries(value).map(([each, held]) => [
			each,
			withFigures(held, each, value),
		]),
	);
}

/** The `--json` envelope (fixes#D11): compact unless stdout is a terminal or `--pretty` is given. */
export function envelopeText(
	answer: VerbAnswer,
	next: string[],
	pretty: boolean,
	told: Partial<Record<Exclude<LineKind, "next">, string[]>> = {},
): string {
	// each kind of line beside `next`, only where the answer has one
	const hints = Object.fromEntries(
		Object.entries(told).filter(([, lines]) => lines.length),
	);
	// graph-bench-state#D7 (V1-4): a state answer is its own envelope, flat, never nested in `data`
	const envelope = isStateAnswer(answer.data)
		? { ...answer.data, ...hints, next }
		: {
				kind: answer.kind,
				address: answer.address,
				data: answer.data,
				truncated: answer.truncated,
				...(answer.page ? { page: answer.page } : {}),
				...hints,
				next,
			};
	return JSON.stringify(withFigures(envelope), null, pretty ? 2 : undefined);
}

/** The few non-ASCII marks the answers use, and what stands for each where the output is not a terminal. */
const ASCII_OF_MARK: ReadonlyArray<readonly [string, string]> = [
	["\u00b7", "|"],
	["\u2026", "..."],
	["\u2192", "->"],
	["\u2190", "<-"],
	["\u2014", "-"],
	["\u2013", "-"],
	["\u26a0", "!"],
	["\u2248", "~"],
	["\u00d7", "x"],
	["\u0394", "delta"],
	["\u2212", "-"],
];

/**
 * The marks as ASCII, where the reader asks for it (`GBENCH_ASCII=1`): a shell that reads a pipe in a codepage (Windows
 * PowerShell 5.1 shows `Â·` for `·`). Every other output is UTF-8, piped or not, so that the block for the human reaches
 * the chat as the page shows it. The human's own words are left as they are; `--json` is UTF-8 always.
 */
export function plainMarks(text: string): string {
	let plain = text;
	for (const [mark, ascii] of ASCII_OF_MARK)
		plain = plain.replaceAll(mark, ascii);
	return plain;
}

/** The answer's lines by how each is printed: `hint:`, `ask:`, `fill:`, then `next:`, each of these runs as printed. */
export function linesByKind(
	answer: VerbAnswer,
	typed: string[],
): Record<LineKind, string[]> {
	const byKind: Record<LineKind, string[]> = {
		hint: [],
		ask: [],
		fill: [],
		next: [],
	};
	// SECURITY.md: whatever a server or a model put in a line, only the answer's own `next:` lines start one
	for (const each of nextLinesBeyond(answer, ["gbench", ...typed].join(" "))) {
		const { kind, line } = lineKindOf(oneLine(each));
		byKind[kind].push(line);
	}
	return byKind;
}

/**
 * T116d: a verb's text answer that ends with nothing to do (done, no `next:`, `ask:` or `fill:`) points to the bare
 * `gbench`, the whole status; never bare `gbench` itself, a refusal, or `--json`.
 */
export function statusNextOf(
	answer: Pick<VerbAnswer, "exit">,
	typed: readonly string[],
	byKind: Pick<Record<LineKind, string[]>, "next" | "ask" | "fill">,
): string[] {
	const [verb] = typed.filter((word) => !word.startsWith("-"));
	const isBare = verb === undefined || /^https?:\/\//.test(verb);
	const nothingToDo =
		!byKind.next.length && !byKind.ask.length && !byKind.fill.length;
	return answer.exit === EXIT.done && !isBare && nothingToDo
		? ["gbench"]
		: byKind.next;
}

/** Prints the answer's text, then its lines by kind (`linesByKind`); or the envelope with `--json`, and exits with its code. */
export function printAnswer(given: VerbAnswer, typed: string[]): never {
	const answer = afterDry(given, typed);
	const { next, ...told } = linesByKind(answer, typed);
	if (typed.includes("--json")) {
		const pretty = typed.includes("--pretty") || process.stdout.isTTY === true;
		console.log(
			envelopeText(
				answer,
				next.map((each) => invokedLine(each)),
				pretty,
				Object.fromEntries(
					Object.entries(told).map(([kind, lines]) => [
						kind,
						lines.map((each) => invokedLine(each)),
					]),
				),
			),
		);
	} else {
		const shown =
			process.env.GBENCH_ASCII === "1" ? plainMarks : (text: string) => text;
		// T15: every command printed in the form gbench was invoked with
		const invoked = (text: string) =>
			shown(
				text
					.split("\n")
					.map((each) => invokedText(each))
					.join("\n"),
			);
		console.log(invoked(printableText(answer.text)));
		const shownNext = statusNextOf(answer, typed, { next, ...told });
		for (const [kind, lines] of Object.entries({ ...told, next: shownNext }))
			for (const line of lines) console.log(invoked(`${kind}: ${line}`));
	}
	process.exit(answer.exit);
}
