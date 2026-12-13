// PD42's output rules: `next:` lines runnable as printed in sh and PowerShell; `--json` prints one envelope.
import { EXIT, isStateAnswer, type VerbAnswer } from "@graph-bench/contracts";
import { oneLine, printableText, sendLineAfterDry } from "./command-lines";

export { EXIT } from "@graph-bench/contracts";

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

/** A `next:` line that only repeats the command that just failed teaches nothing (v3-F9). */
function nextLinesBeyond(answer: VerbAnswer, typedCommand: string): string[] {
	if (answer.exit === EXIT.done) return answer.next;
	return answer.next.filter((line) => line.trim() !== typedCommand.trim());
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

/** Keys whose numbers are dollars (fixes#D11): rounded to 8 decimals, other fractions to 4. `read`, `written`, `plain` and `output` are a cost's parts (`DollarsByKind`); their token counts are whole, so never rounded. */
const isMoneyKey = (key: string): boolean =>
	[
		"cost",
		"spent",
		"budget",
		"price",
		"read",
		"written",
		"plain",
		"output",
	].includes(key) || key.endsWith("Cost");

const roundedNumbers = (key: string, value: unknown): unknown =>
	typeof value === "number" && !Number.isInteger(value)
		? Number(value.toFixed(isMoneyKey(key) ? 8 : 4))
		: value;

/** The `--json` envelope (fixes#D11): compact unless stdout is a terminal or `--pretty` is given. */
export function envelopeText(
	answer: VerbAnswer,
	next: string[],
	pretty: boolean,
): string {
	// graph-bench-state#D7 (V1-4): a state answer is its own envelope, flat, never nested in `data`
	if (isStateAnswer(answer.data))
		return JSON.stringify(
			{ ...answer.data, next },
			roundedNumbers,
			pretty ? 2 : undefined,
		);
	const envelope = {
		kind: answer.kind,
		address: answer.address,
		data: answer.data,
		truncated: answer.truncated,
		next,
	};
	return JSON.stringify(envelope, roundedNumbers, pretty ? 2 : undefined);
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
];

/**
 * Redirected or piped text is read back in a codepage on Windows (`Â·` for `·`): there the marks become ASCII.
 * The person's own words in an answer are left as they are; `--json` stays UTF-8 for a parser.
 */
export function plainMarks(text: string): string {
	let plain = text;
	for (const [mark, ascii] of ASCII_OF_MARK)
		plain = plain.replaceAll(mark, ascii);
	return plain;
}

/** Prints the answer's text then its `next:` lines, or the envelope with `--json`, and exits with its code. */
export function printAnswer(given: VerbAnswer, typed: string[]): never {
	const answer = afterDry(given, typed);
	// SECURITY.md: whatever a server or a model put in a line, only the answer's own `next:` lines start one
	const next = nextLinesBeyond(answer, ["gbench", ...typed].join(" ")).map(
		oneLine,
	);
	if (typed.includes("--json")) {
		const pretty = typed.includes("--pretty") || process.stdout.isTTY === true;
		console.log(envelopeText(answer, next, pretty));
	} else {
		const shown =
			process.stdout.isTTY === true ? (text: string) => text : plainMarks;
		console.log(shown(printableText(answer.text)));
		for (const line of next) console.log(shown(`next: ${line}`));
	}
	process.exit(answer.exit);
}
