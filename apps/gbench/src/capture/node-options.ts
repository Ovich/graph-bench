// The `NODE_OPTIONS` value as capture-hook#D32 handles it: our `--import` flag appended to what is there, or taken
// out again, the rest of the value left byte for byte as it was.

interface Word {
	start: number;
	end: number;
	text: string;
}

/** The words of a `NODE_OPTIONS` value, a double-quoted stretch counting as part of its word (as Node reads it). */
function wordsOf(value: string): Word[] {
	const words: Word[] = [];
	let at = 0;
	while (at < value.length) {
		if (/\s/.test(value[at] ?? "")) {
			at++;
			continue;
		}
		const start = at;
		let quoted = false;
		while (at < value.length && (quoted || !/\s/.test(value[at] ?? ""))) {
			if (value[at] === '"') quoted = !quoted;
			at++;
		}
		words.push({ start, end: at, text: value.slice(start, at) });
	}
	return words;
}

const withoutQuotes = (text: string): string => text.replaceAll('"', "");

/** The hook's own file wherever it was pinned: `…/capture/<version>/node/capture.mjs`, as a path or a file URL. */
const OUR_HOOK_FILE = /\/capture\/[^/]+\/node\/capture\.mjs$/;

/** Where our flag sits in the value: from its `--import` word to the end of the file it names; the other forms are not ours. */
function ourFlagRange(
	value: string,
): { start: number; end: number } | undefined {
	const words = wordsOf(value);
	for (const [index, word] of words.entries()) {
		const inline = word.text.match(/^--import=(.*)$/s);
		if (inline && OUR_HOOK_FILE.test(withoutQuotes(inline[1] ?? ""))) {
			return { start: word.start, end: word.end };
		}
		const next = words[index + 1];
		if (
			word.text === "--import" &&
			next &&
			OUR_HOOK_FILE.test(withoutQuotes(next.text))
		) {
			return { start: word.start, end: next.end };
		}
	}
	return undefined;
}

/** `--import "file:///…/capture.mjs"`: quoted so a path with spaces stays one word (D22). */
export function importFlagFor(hookFileUrl: string): string {
	return `--import "${hookFileUrl}"`;
}

/** The value with our flag in it: appended after what is there, or put in place of an older one of ours. */
export function withOurFlag(value: string, flag: string): string {
	const range = ourFlagRange(value);
	if (range) return value.slice(0, range.start) + flag + value.slice(range.end);
	return value === "" ? flag : `${value} ${flag}`;
}

/** The value as it was before our flag: its one joining space goes with it, nothing else. */
export function withoutOurFlag(value: string): string {
	const range = ourFlagRange(value);
	if (!range) return value;
	const spaceBefore = range.start > 0 && value[range.start - 1] === " ";
	const spaceAfter = !spaceBefore && value[range.end] === " ";
	return (
		value.slice(0, spaceBefore ? range.start - 1 : range.start) +
		value.slice(spaceAfter ? range.end + 1 : range.end)
	);
}

export const hasOurFlag = (value: string): boolean =>
	ourFlagRange(value) !== undefined;

/** A `NODE_OPTIONS` value without any gbench hook's flag, of this version or an older one. */
export function withoutAnyHook(value: string): string {
	let left = value;
	while (hasOurFlag(left)) left = withoutOurFlag(left);
	return left.trim();
}
