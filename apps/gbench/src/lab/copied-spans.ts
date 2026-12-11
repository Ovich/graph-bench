// Copied from input (exp-reading-2#1250): an answer's spans of at least COPY_MIN_WORDS words found verbatim in the
// request it was sent with, each named by the first block holding it. A fact about text: counts and places, no judgement.
import type { SpannedBody } from "./request-body";

export const COPY_MIN_WORDS = 8;

export interface CopiedSpan {
	words: number;
	block: string;
}

const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** The request's COPY_MIN_WORDS-word windows, each keyed to the first text block holding it (a text span is a JSON
 * string literal; any other block holds no text to match). Built once per variant. */
export function inputWindowsOf(stored: SpannedBody): Map<string, string> {
	const windows = new Map<string, string>();
	for (const span of stored.spans) {
		if (span.type !== "text") continue;
		const raw = stored.body.subarray(span.start, span.end).toString("utf8");
		const words = wordsOf(String(JSON.parse(raw)));
		for (let i = 0; i + COPY_MIN_WORDS <= words.length; i++) {
			const key = words.slice(i, i + COPY_MIN_WORDS).join(" ");
			if (!windows.has(key)) windows.set(key, span.address);
		}
	}
	return windows;
}

/** A structured answer's string values, depth first; prose stays one text. */
export function answerTextsOf(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap(answerTextsOf);
	if (value && typeof value === "object")
		return Object.values(value).flatMap(answerTextsOf);
	return [];
}

/** Maximal runs of windows found in the request, merged where they overlap, longest first. */
export function copiedSpansOf(
	texts: string[],
	windows: Map<string, string>,
): (CopiedSpan & { text: string })[] {
	const spans: (CopiedSpan & { text: string })[] = [];
	for (const text of texts) {
		const words = wordsOf(text);
		let i = 0;
		while (i + COPY_MIN_WORDS <= words.length) {
			const block = windows.get(words.slice(i, i + COPY_MIN_WORDS).join(" "));
			if (!block) {
				i++;
				continue;
			}
			let end = i + COPY_MIN_WORDS;
			while (
				end < words.length &&
				windows.has(words.slice(end - COPY_MIN_WORDS + 1, end + 1).join(" "))
			)
				end++;
			spans.push({
				words: end - i,
				block,
				text: words.slice(i, end).join(" "),
			});
			i = end;
		}
	}
	return spans.sort((a, b) => b.words - a.words);
}

/** The line under a try: at most three spans, longest first, each with its first six words. */
export const copiedLines = (spans: (CopiedSpan & { text: string })[]) =>
	spans
		.slice(0, 3)
		.map(
			(span) =>
				`    copied from input: ${span.words} words from ${span.block}: "${wordsOf(span.text).slice(0, 6).join(" ")}…"`,
		);
