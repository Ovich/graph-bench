// Whether a later step was given something the replayed step wrote: several words in a row, found in what it read. Words the
// replayed step was itself given say nothing: both may have them from the conversation.

/** So many words in a row are no chance. */
const RUN = 5;
/** A text of fewer words, a label or a number, is found everywhere: it shows nothing. */
const LEAST = 3;

/** Every text a value holds, however deep; an id or a model's name, written without a space, is none. */
function textsIn(value: unknown): string[] {
	if (typeof value === "string") return /\s/.test(value.trim()) ? [value] : [];
	if (Array.isArray(value)) return value.flatMap(textsIn);
	return value && typeof value === "object"
		? Object.values(value).flatMap(textsIn)
		: [];
}

const wordsOf = (text: string): string[] =>
	text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The runs of words of a text: `RUN` at a time, a shorter text whole. */
function runsOf(text: string): string[] {
	const words = wordsOf(text);
	if (words.length < LEAST) return [];
	return Array.from({ length: Math.max(1, words.length - RUN + 1) }, (_, at) =>
		words.slice(at, at + RUN).join(" "),
	);
}

/** One text of every word a value holds, its texts kept apart. */
const asWords = (value: unknown): string =>
	textsIn(value)
		.map((text) => ` ${wordsOf(text).join(" ")} `)
		.join("|");

export function isUsed({
	wrote,
	given,
	read,
}: {
	/** What the replayed step wrote, and what it was given to write it from. */
	wrote: unknown;
	given: unknown;
	/** What the later step was given. */
	read: unknown;
}): boolean {
	const [known, seen] = [given, read].map(asWords) as [string, string];
	return textsIn(wrote)
		.flatMap(runsOf)
		.some((run) => seen.includes(` ${run} `) && !known.includes(` ${run} `));
}
