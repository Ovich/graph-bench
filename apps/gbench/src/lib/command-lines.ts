// `gbench` command lines that run as printed in sh, PowerShell 7 and Windows PowerShell 5.1 (D15, fixes#D1, D10).
import { relative, resolve } from "node:path";
import type { VerbContext } from "./verb-handler";
import { GBENCH_VERSION } from "./version";

/** A graph_id the bench attaches (SECURITY.md): it goes bare into addresses and printed command lines. */
export const COMMAND_SAFE_GRAPH_ID = /^[A-Za-z0-9_.-]+$/;

/** A word that needs no quote in any of the three shells. */
// `,` makes an array and `%` is ForEach-Object in PowerShell: both quoted (w3-R3)
const BARE_WORD = /^[\w./:=+-]+$/;
/** What a double-quoted word would still expand or break on in one of the shells. */
const DOUBLE_QUOTE_UNSAFE = /[$`"\\!]/;
/**
 * What no quoting carries safely (SECURITY.md): a control character, or any non-ASCII one, PowerShell ending a quote
 * on the typographic quotes U+2018–U+201E as on `'` and `"`.
 */
const UNQUOTABLE = /[^\x20-\x7e]/;

/**
 * A word as it runs in all three shells, or undefined when no quoting does: bare when plain, single-quoted
 * otherwise (an `@…` included, so PowerShell does not splat it), double-quoted when it holds a `'`.
 */
export function quotedWord(value: string): string | undefined {
	if (UNQUOTABLE.test(value)) return undefined;
	if (value !== "" && BARE_WORD.test(value) && !value.startsWith("@"))
		return value;
	if (!value.includes("'")) return `'${value}'`;
	return DOUBLE_QUOTE_UNSAFE.test(value) ? undefined : `"${value}"`;
}

/**
 * A `gbench` line from its words, each quoted as it needs; inline JSON never reaches here (D15). One with a word no
 * quoting runs as printed is a hint naming its verb, never a line that runs as something else (fixes#D1).
 */
export function gbenchLine(...words: string[]): string {
	return runnableLine(words) ?? notRunnableLine(words[0]);
}

/**
 * A path as the folder the command was typed in reaches it, `/`-separated: every path a printed line names goes through
 * here (T39, T47), so it runs as printed where the agent is; tests/conventions/caller-paths.test.ts holds the rest to it.
 */
export const pathFromCaller = (
	{
		folder,
		callerFolder,
	}: Pick<VerbContext<unknown>, "folder" | "callerFolder">,
	path: string,
): string =>
	relative(callerFolder ?? folder, path).replaceAll("\\", "/") || ".";

/** The command the agent runs gbench with (T15): `npx -y graph-bench@<version>`, the dev shim, or `gbench` on PATH. */
export function invokedCommand(env = process.env): string {
	if (env.npm_command === "exec") return `npx -y graph-bench@${GBENCH_VERSION}`;
	return env.GBENCH_BUILD === undefined ? "gbench" : "gbench-dev";
}

/**
 * A printed line's `gbench` command as the agent invoked it, so it runs as printed: a `next:`, an `ask:` or a `fill:`,
 * one after its `cd '<folder>'; ` too. `gbench 0.3.0` is no command: the bench's name and its version.
 */
export const invokedLine = (line: string, command = invokedCommand()): string =>
	line.replace(
		/^((?:\s*(?:ask|fill|next|hint): )?(?:cd (?:'[^']*'|\S+); )?)gbench(?= (?!\d+\.\d)|$)/,
		`$1${command}`,
	);

/** A line that is the person's to say yes to (CLI decision 2): printed as `ask:`, their words riding on it (V1-44). */
export const askLine = (...words: string[]): string =>
	`${gbenchLine(...words)} --ok '<their words>'`;

/** What keeps the runs to come; it asks for nobody's yes (runs-cases-waves#D8). */
export const RECORD_ON_LINE = gbenchLine("record", "on");
/** What keeps the model calls of an app played: its server loads the capture hook. */
export const CAPTURE_ON_LINE = gbenchLine("capture", "on");

/** The hint in a `next:` line's place when a value cannot be printed to run (fixes#D1, w3-R9). */
export function notRunnableLine(verb: string | undefined): string {
	return `gbench ${verb ? `${verb} ` : ""}… (a value no shell quoting carries: not runnable as printed)`;
}

/** A `gbench` line that runs as printed in all three shells, or undefined when one of its words cannot (fixes#D8). */
export function runnableLine(words: string[]): string | undefined {
	const quoted = words.map(quotedWord);
	if (quoted.some((word) => word === undefined)) return undefined;
	return ["gbench", ...quoted].join(" ");
}

/** What a `next:` line may begin with: the bench, and what a person's project is served, kept or installed with. */
const PROGRAMS =
	/^(gbench|git|npx|npm|pnpm|yarn|bun|uv|poetry|langgraph|cd|\.venv\S*)(\s|$)/;
/** A word still to be filled in (`<dollars>`, `'<their words>'`), or one no quoting carries. */
const TO_FILL = /(^|[\s/:=])['"]?<[^<>\n]+>['"]?(?=[\s/:\]]|$)|(^|\s)…(\s|$)/;

/** Whether a line runs as printed: a program, with nothing left to fill in. Any other is told as a `hint:`. */
export const runsAsPrinted = (line: string): boolean =>
	PROGRAMS.test(line) && !TO_FILL.test(line);

/** A printed word's value, its outer single quotes taken off. */
const unquoted = (word: string): string =>
	word.startsWith("'") ? word.slice(1, -1) : word;

/**
 * The flags a line may echo inline JSON after, and what it prints instead (D15): the file flag that gives it, or, for
 * resend's `--set <path>=<json>`, which has none, its path kept and its JSON a placeholder.
 */
const JSON_OUT_OF: Record<string, (value: string) => string> = {
	"--input": () => "--input-file '<path>'",
	"--value": () => "--value-file '<path>'",
	"--set": (value) => `--set '${unquoted(value).split("=")[0]}=<json>'`,
};
/** `--input`, `--value` or `--set <word>` in a printed line, its word bare, '…' or "…" as `quotedWord` writes it. */
const INLINE_VALUE = /(?<=^|\s)(--input|--value|--set) ('[^']*'|"[^"]*"|\S+)/g;

/**
 * V4-2: a line that echoes an inline value holding a double quote (JSON) gives it otherwise: Windows PowerShell 5.1
 * strips the inner quotes, so the line as typed is not JSON there. Every printed line passes here.
 */
function withJsonFromFile(line: string): string {
	return line.replace(INLINE_VALUE, (word, flag: string, value: string) =>
		// a "…" word holds no inner double quote; a '…' or bare one may
		!value.startsWith('"') && value.includes('"')
			? (JSON_OUT_OF[flag]?.(value) ?? word)
			: word,
	);
}

/** How a line of an answer's is printed (CLI decision 2). */
export type LineKind = "next" | "ask" | "fill" | "hint";

/**
 * `next:` runs as printed; `ask:` waits on the person's yes, in their words; `fill:` is a command with a value the
 * agent writes in; any other line a `hint:`. A line its verb already said `ask: …` or `fill: …` stays so.
 */
export function lineKindOf(given: string): { kind: LineKind; line: string } {
	const line = withJsonFromFile(given);
	const said = /^(ask|fill): (.*)$/s.exec(line);
	if (said) return { kind: said[1] as LineKind, line: said[2] ?? "" };
	if (runsAsPrinted(line)) return { kind: "next", line };
	if (!PROGRAMS.test(line)) return { kind: "hint", line };
	return { kind: line.includes("'<their words>'") ? "ask" : "fill", line };
}

/** A value that holds JSON: given from a file, never printed inline (G2-D15). */
const holdsJson = (value: string): boolean => /[{["]/.test(value);

/**
 * The command as typed, minus `--dry` (fixes#D8): its `--set` and `--patch <file>` kept. Undefined when it cannot
 * run as printed: `--patch -` read from stdin, or a `--set` value holding JSON.
 */
export function sendLineAfterDry(typed: string[]): string | undefined {
	const words = typed.filter((word) => word !== "--dry");
	for (const [at, word] of words.entries()) {
		const value = words[at + 1] ?? "";
		if (word === "--patch" && value === "-") return undefined;
		if (word === "--set" && holdsJson(value.split("=").slice(1).join("=")))
			return undefined;
	}
	return runnableLine(words);
}

/** The flags whose value is a file the CLI reads: echoed by its absolute path (fixes#D16, v2-F2). */
const FILE_FLAGS = [
	"--input-file",
	"--value-file",
	"--state-file",
	"--config-file",
	"--from-request",
	"--why-file",
	"--patch",
];

/** The command as typed, its file values made absolute, quoted to re-run; undefined when it cannot run as printed. */
export function typedCommandLine(
	typed: string[],
	folder: string,
): string | undefined {
	const words = typed.map((word, at) => {
		const flag = typed[at - 1] ?? "";
		return FILE_FLAGS.includes(flag) && word !== "-"
			? resolve(folder, word)
			: word;
	});
	return runnableLine(words);
}

/** ANSI escape sequences (CSI, OSC and the two-character ones): a terminal acts on them. */
const ANSI_ESCAPE =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: the escapes are what is matched
	/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_])/g;

/**
 * A server's or a model's string on one printed line (SECURITY.md): its escapes and control characters dropped, so it
 * can neither start a line of its own (a forged `next:`) nor drive the terminal.
 */
export function oneLine(value: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is dropped
	return value.replace(ANSI_ESCAPE, "").replace(/[\x00-\x1f\x7f]/g, "");
}

/**
 * An answer's text as printed (SECURITY.md): escapes and control characters but newlines and tabs dropped, and a
 * line of it that would read as a `next:`, `ask:`, `fill:` or `hint:` line indented, so only the answer's own start one (T96 #8).
 */
export function printableText(text: string): string {
	return (
		text
			.replace(ANSI_ESCAPE, "")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is dropped
			.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
			.replace(/^(next|ask|fill|hint):/gm, "  $1:")
	);
}
