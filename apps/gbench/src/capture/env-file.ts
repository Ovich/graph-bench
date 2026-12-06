// The server's env file as `capture on` and `capture off` change it (capture-hook#D20, D32): lines added or taken out
// by key, the others kept byte for byte, `NODE_OPTIONS` merged rather than duplicated.
import {
	hasOurFlag,
	importFlagFor,
	withOurFlag,
	withoutOurFlag,
} from "./node-options";

export const NODE_OPTIONS_KEY = "NODE_OPTIONS";
export const CAPTURE_DIR_KEY = "GBENCH_CAPTURE_DIR";

interface EnvLine {
	index: number;
	/** What stands before the key: indentation, `export `. */
	lead: string;
	/** The `=` with the spaces around it. */
	equals: string;
	quote: '"' | "'" | "";
	/** The value without the quotes that wrapped it. */
	value: string;
}

function eolOf(text: string): string {
	return text.includes("\r\n") ? "\r\n" : "\n";
}

function linesOf(text: string): string[] {
	return text === "" ? [] : text.split(/\r?\n/);
}

function envLineAt(
	raw: string,
	index: number,
	key: string,
): EnvLine | undefined {
	const found = raw.match(
		new RegExp(String.raw`^(\s*(?:export\s+)?)${key}(\s*=\s*)(.*)$`, "s"),
	);
	if (!found) return undefined;
	const rest = (found[3] ?? "").trimEnd();
	const first = rest[0];
	const wrapped =
		(first === '"' || first === "'") &&
		rest.length >= 2 &&
		rest.endsWith(first);
	return {
		index,
		lead: found[1] ?? "",
		equals: found[2] ?? "=",
		quote: wrapped ? (first as '"' | "'") : "",
		value: wrapped ? rest.slice(1, -1) : rest,
	};
}

/** The last line that sets `key`: the one an env loader keeps. */
function lastLineOf(lines: string[], key: string): EnvLine | undefined {
	return lines
		.map((raw, index) => envLineAt(raw, index, key))
		.filter((line): line is EnvLine => line !== undefined)
		.at(-1);
}

const rendered = (line: EnvLine, key: string, value: string): string =>
	`${line.lead}${key}${line.equals}${line.quote}${value}${line.quote}`;

/** The text with a final newline, so an appended line starts on its own. */
function endingInNewline(lines: string[]): string[] {
	return lines.at(-1) === "" ? lines : [...lines, ""];
}

/** Sets `key` to `value`, replacing the line that sets it or adding one at the end. */
export function withVariable(text: string, key: string, value: string): string {
	const eol = eolOf(text);
	const lines = linesOf(text);
	const existing = lastLineOf(lines, key);
	if (existing) {
		lines[existing.index] = rendered(existing, key, value);
		return lines.join(eol);
	}
	return [...endingInNewline(lines).slice(0, -1), `${key}=${value}`, ""].join(
		eol,
	);
}

/** The text without any line that sets `key`. */
export function withoutVariable(text: string, key: string): string {
	const eol = eolOf(text);
	return linesOf(text)
		.filter((raw) => !envLineAt(raw, 0, key))
		.join(eol);
}

export function variableValue(text: string, key: string): string | undefined {
	return lastLineOf(linesOf(text), key)?.value;
}

/** What the file holds of `NODE_OPTIONS` once our flag is in: the whole line, as it will be written. */
export function withNodeImport(text: string, hookFileUrl: string): string {
	const lines = linesOf(text);
	const existing = lastLineOf(lines, NODE_OPTIONS_KEY);
	if (!existing) {
		return withVariable(text, NODE_OPTIONS_KEY, importFlagFor(hookFileUrl));
	}
	// inside double quotes a quote cannot be written: the file URL goes in percent-encoded, which Node reads the same
	const flag =
		existing.quote === '"'
			? `--import ${hookFileUrl.replaceAll(" ", "%20")}`
			: importFlagFor(hookFileUrl);
	lines[existing.index] = rendered(
		existing,
		NODE_OPTIONS_KEY,
		withOurFlag(existing.value, flag),
	);
	return lines.join(eolOf(text));
}

/** The text with our flag out of `NODE_OPTIONS`, the line gone when nothing else was in it. */
export function withoutNodeImport(text: string): string {
	const lines = linesOf(text);
	const existing = lastLineOf(lines, NODE_OPTIONS_KEY);
	if (!existing || !hasOurFlag(existing.value)) return text;
	const rest = withoutOurFlag(existing.value);
	if (rest.trim() === "") lines.splice(existing.index, 1);
	else lines[existing.index] = rendered(existing, NODE_OPTIONS_KEY, rest);
	return lines.join(eolOf(text));
}

/** Whether `NODE_OPTIONS` in the file carries our flag. */
export function hasNodeImport(text: string): boolean {
	const value = variableValue(text, NODE_OPTIONS_KEY);
	return value !== undefined && hasOurFlag(value);
}
