// What the longer reads of `show` have in common: an answer made of parts that go in whole while they fit its cap, and how
// a case and a version are named in it.
import type { VerbAnswer } from "@graph-bench/contracts";
import { Cases, firstMessageOf, inFewWords } from "../cases";
import { CHARS_PER_TOKEN, SHOW_MAX_DEFAULT } from "../lib/answer-cap";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

/** A part of the answer: its line, then what stands under it. */
export interface Part {
	/** What is typed to read it alone. */
	address: string;
	head: string;
	lines: string[];
}

/** The parts that fit, how many of them whole; the first one cut where it alone is too long. */
export function partsWithin(
	parts: readonly Part[],
	chars: number,
): { lines: string[]; whole: number } {
	const lines: string[] = [];
	let used = 0;
	for (const [at, { head, lines: its }] of parts.entries()) {
		const whole = [head, ...its];
		const size = whole.reduce((sum, line) => sum + line.length + 1, 0);
		if (used + size <= chars) {
			lines.push(...whole);
			used += size;
			continue;
		}
		if (at > 0) return { lines, whole: at };
		lines.push(head);
		used += head.length + 1;
		for (const [index, line] of its.entries()) {
			const room = Math.max(0, chars - used);
			if (line.length + 1 > room) {
				const more = its.length - index - 1;
				lines.push(
					`${line.slice(0, room)}… ${plural(line.length - room, "character")}${more ? ` and ${plural(more, "line")}` : ""} more`,
				);
				return { lines, whole: 0 };
			}
			lines.push(line);
			used += line.length + 1;
		}
	}
	return { lines, whole: parts.length };
}

/** `--max <tokens>`, about 2k where none is given; nothing where it is no number of them. */
export function charsAsked(
	max: string | boolean | undefined,
): number | undefined {
	const tokens = max === undefined ? SHOW_MAX_DEFAULT : Number(max);
	return typeof max !== "boolean" && Number.isInteger(tokens) && tokens > 0
		? tokens * CHARS_PER_TOKEN
		: undefined;
}

/** A `--max` that is no number of tokens, with the line that is one. */
export const maxRefused = (
	context: VerbContext<Records>,
	max: string | boolean | undefined,
	words: readonly string[],
): VerbAnswer =>
	refused(
		context,
		"show",
		`--max takes a whole number of tokens above 0, not ${String(max)}`,
		[gbenchLine(...words, "--max", String(SHOW_MAX_DEFAULT))],
	);

/** The same line with room for four times as much. */
export const widerLine = (words: readonly string[], chars: number): string =>
	gbenchLine(...words, "--max", String((chars / CHARS_PER_TOKEN) * 4));

/** ` · "Where is my order?"`: a case by what it opens with. */
export const openingWordsOf = (
	records: Records,
	experiment: number,
	name: string,
): string => {
	const [found] = Cases.named(records, experiment, [name]);
	const words = found && inFewWords(firstMessageOf(found.input));
	return words ? ` · "${words}"` : "";
};

/** A version as a sentence names it. */
export const inWords = (records: Records, version: string) =>
	records.versions.get(version)?.original ? "the original" : version;
