// Copied from input (exp-reading-2#1250): an answer's spans of at least COPY_MIN_WORDS words found verbatim in the
// request it was sent with, each named by the first block holding it. A fact about text: counts and places, no judgement.
import type { SpannedBody } from "./reading/request-body";

const COPY_MIN_WORDS = 8;
/** A span covering at least this share of the answer's words reads "mostly kept" (exp-reading-3#1253). */
export const MOSTLY_KEPT_SHARE = 0.6;

export interface CopiedSpan {
	words: number;
	block: string;
}

const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** The request's COPY_MIN_WORDS-word windows, each keyed to the first text block holding it (a text span is a JSON
 * string literal; any other block holds no text to match). Built once per variant. */
export function inputWindowsOf(stored: SpannedBody): Map<string, string> {
	const windows = new Map<string, string>();
	for (const [address, text] of inputTextsOf(stored)) {
		const words = wordsOf(text);
		for (let i = 0; i + COPY_MIN_WORDS <= words.length; i++) {
			const key = words.slice(i, i + COPY_MIN_WORDS).join(" ");
			if (!windows.has(key)) windows.set(key, address);
		}
	}
	return windows;
}

/** The request's text blocks, decoded from their JSON literal, by address (a text span only). */
export function inputTextsOf(stored: SpannedBody): Map<string, string> {
	const texts = new Map<string, string>();
	for (const { type, address, start, end } of stored.spans)
		if (type === "text")
			texts.set(
				address,
				String(JSON.parse(`${stored.body.subarray(start, end)}`)),
			);
	return texts;
}

const linesOf = (text: string): string[] =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);

const LINE_CHARS = 60;
const lineShown = (line: string): string =>
	line.length <= LINE_CHARS ? line : `${line.slice(0, LINE_CHARS - 1)}…`;

/** A block's lines found among the answer's lines (membership, not place) and the first two missing. */
export function linesKeptOf(
	blockText: string,
	answerTexts: string[],
): { kept: number; of: number; missing: string[] } {
	const found = new Set(answerTexts.flatMap(linesOf));
	const lines = linesOf(blockText);
	const missing = lines.filter((line) => !found.has(line));
	return { kept: lines.length - missing.length, of: lines.length, missing };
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

/** An answer's word count over its string values (no JSON keys), the share's denominator. */
export const answerWordsOf = (value: unknown): number =>
	answerTextsOf(value).reduce((sum, text) => sum + wordsOf(text).length, 0);

/** The span that covers most of the answer, if any (exp-reading-3#1253). */
const mostlyKeptOf = <S extends CopiedSpan>(
	spans: S[],
	answerWords: number,
): S | undefined =>
	answerWords > 0 &&
	spans[0] &&
	spans[0].words >= MOSTLY_KEPT_SHARE * answerWords
		? spans[0]
		: undefined;

/** The lines under a try: a "mostly kept" span once, first; then at most three other spans, longest first. */
export function copiedLines(
	spans: (CopiedSpan & { text: string })[],
	answerWords: number,
	blockTexts?: Map<string, string>,
	answerTexts?: string[],
): string[] {
	const mostly = mostlyKeptOf(spans, answerWords);
	const block = mostly && blockTexts?.get(mostly.block);
	const lines =
		block && answerTexts ? linesKeptOf(block, answerTexts) : undefined;
	return [
		...(mostly
			? [
					`    mostly kept from ${mostly.block} (${mostly.words} of ${answerWords} words)`,
				]
			: []),
		...(lines && lines.kept < lines.of
			? [
					`    kept ${lines.kept} of ${lines.of} lines of ${mostly?.block} found in the answer; missing: ${lines.missing
						.slice(0, 2)
						.map((line) => `"${lineShown(line)}"`)
						.join(
							", ",
						)}${lines.missing.length > 2 ? ` (+${lines.missing.length - 2} more)` : ""}`,
				]
			: []),
		...spans
			.filter((span) => span !== mostly)
			.slice(0, 3)
			.map(
				(span) =>
					`    copied from input: ${span.words} words from ${span.block}: "${wordsOf(span.text).slice(0, 6).join(" ")}…"`,
			),
	];
}
