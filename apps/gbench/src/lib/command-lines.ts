// `gbench` command lines that run as printed in sh, PowerShell 7 and Windows PowerShell 5.1 (D15, fixes#D1, D10).
import { resolve } from "node:path";

/** A word that needs no quote in any of the three shells. */
// `,` makes an array and `%` is ForEach-Object in PowerShell: both quoted (w3-R3)
const BARE_WORD = /^[\w./:=+-]+$/;
/** What a double-quoted word would still expand or break on in one of the shells. */
const DOUBLE_QUOTE_UNSAFE = /[$`"\\!]/;

/**
 * A word as it runs in all three shells, or undefined when no quoting does: bare when plain, single-quoted
 * otherwise (an `@…` included, so PowerShell does not splat it), double-quoted when it holds a `'`.
 */
export function quotedWord(value: string): string | undefined {
	if (value !== "" && BARE_WORD.test(value) && !value.startsWith("@"))
		return value;
	if (!value.includes("'")) return `'${value}'`;
	return DOUBLE_QUOTE_UNSAFE.test(value) ? undefined : `"${value}"`;
}

/** A value quoted for a printed line; one no quoting runs as printed keeps single quotes (hint lines only). */
export function shellValue(value: string): string {
	return quotedWord(value) ?? `'${value}'`;
}

/** A `gbench` line from its words, each quoted as it needs; inline JSON never reaches here (D15). */
export function gbenchLine(...words: string[]): string {
	return ["gbench", ...words.map(shellValue)].join(" ");
}

/** A `gbench` line that runs as printed in all three shells, or undefined when one of its words cannot (fixes#D8). */
export function runnableLine(words: string[]): string | undefined {
	const quoted = words.map(quotedWord);
	if (quoted.some((word) => word === undefined)) return undefined;
	return ["gbench", ...quoted].join(" ");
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
const FILE_FLAGS = ["--input-file", "--value-file", "--patch", "--mandate"];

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
