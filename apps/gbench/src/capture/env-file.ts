// The server's env file as `capture on` and `capture off` change it (capture-hook#D20, D32): lines added or taken out
// by key, the others kept byte for byte, `NODE_OPTIONS` merged rather than duplicated.
import {
	composedNodeOptions,
	hasOurFlag,
	importFlagFor,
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
	/** The spaces after it, a CRLF's `\r` included. */
	tail: string;
}

/** Each line as it is, a `\r` left on it: joined again, what no key changed is the same bytes. */
const linesOf = (text: string): string[] => text.split("\n");

function envLineAt(
	raw: string,
	index: number,
	key: string,
): EnvLine | undefined {
	const found = raw.match(
		new RegExp(String.raw`^(\s*(?:export\s+)?)${key}(\s*=\s*)(.*)$`, "s"),
	);
	if (!found) return undefined;
	const all = found[3] ?? "";
	const rest = all.trimEnd();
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
		tail: all.slice(rest.length),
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
	`${line.lead}${key}${line.equals}${line.quote}${value}${line.quote}${line.tail}`;

/**
 * Sets `key` to `value`, replacing the line that sets it or adding one at the end; a text with no final newline gets
 * none, so taking the line out leaves it as it was. `undefined` is no file yet.
 */
export function withVariable(
	text: string | undefined,
	key: string,
	value: string,
): string {
	if (text === undefined) return `${key}=${value}`;
	const lines = linesOf(text);
	const existing = lastLineOf(lines, key);
	if (existing) {
		lines[existing.index] = rendered(existing, key, value);
		return lines.join("\n");
	}
	const isCrlf = text.includes("\r\n");
	if (lines.at(-1) === "")
		lines.splice(-1, 0, `${key}=${value}${isCrlf ? "\r" : ""}`);
	else {
		if (isCrlf) lines.push(`${lines.pop()}\r`);
		lines.push(`${key}=${value}`);
	}
	return lines.join("\n");
}

/** The text without any line that sets `key`. */
export function withoutVariable(text: string, key: string): string {
	return withoutLines(linesOf(text), (raw) => !!envLineAt(raw, 0, key));
}

/** The lines `gone` names taken out; the last one's newline is the line's before it, taken with it. */
function withoutLines(
	lines: string[],
	gone: (raw: string, index: number) => boolean,
): string {
	const isLastGone = gone(lines.at(-1) ?? "", lines.length - 1);
	const kept = lines.filter((raw, index) => !gone(raw, index));
	const last = kept.at(-1);
	if (isLastGone && last !== undefined)
		kept[kept.length - 1] = last.replace(/\r$/, "");
	return kept.join("\n");
}

export function variableValue(text: string, key: string): string | undefined {
	return lastLineOf(linesOf(text), key)?.value;
}

/** What the file holds of `NODE_OPTIONS` once our flag is in: the whole line, as it will be written. */
export function withNodeImport(
	text: string | undefined,
	hookFileUrl: string,
): string {
	const lines = linesOf(text ?? "");
	const existing = lastLineOf(lines, NODE_OPTIONS_KEY);
	if (!existing) {
		return withVariable(text, NODE_OPTIONS_KEY, importFlagFor(hookFileUrl));
	}
	// inside double quotes a quote cannot be written: the file URL goes in percent-encoded, which Node reads the same
	const flag =
		existing.quote === '"'
			? `--import ${hookFileUrl.replaceAll(" ", "%20")}`
			: importFlagFor(hookFileUrl);
	// an empty value keeps a space before ours: what says the line was there, once ours is out again
	const line =
		existing.value === ""
			? { ...existing, equals: `${existing.equals} ` }
			: existing;
	lines[existing.index] = rendered(
		line,
		NODE_OPTIONS_KEY,
		composedNodeOptions({ file: existing.value, hookFlag: flag }),
	);
	return lines.join("\n");
}

/** The text with our flag out of `NODE_OPTIONS`, the line gone when nothing else was in it. */
export function withoutNodeImport(text: string): string {
	const lines = linesOf(text);
	const existing = lastLineOf(lines, NODE_OPTIONS_KEY);
	if (!existing || !hasOurFlag(existing.value)) return text;
	const rest = withoutOurFlag(existing.value);
	if (rest.trim() === "" && !existing.equals.endsWith(" "))
		return withoutLines(lines, (_, index) => index === existing.index);
	lines[existing.index] = rendered(
		rest.trim() === ""
			? { ...existing, equals: existing.equals.slice(0, -1) }
			: existing,
		NODE_OPTIONS_KEY,
		rest,
	);
	return lines.join("\n");
}

/** Whether `NODE_OPTIONS` in the file carries our flag. */
export function hasNodeImport(text: string): boolean {
	const value = variableValue(text, NODE_OPTIONS_KEY);
	return value !== undefined && hasOurFlag(value);
}
