// What a write did to an item's value, said the way a cell has room for: each path it changed, as the value viewer names
// paths, with its new value; the whole value where nothing of the old one stayed.
import type { PathChange } from "@graph-bench/contracts";
import { briefOf } from "../lib/json-viewer";
import { wordDiff } from "../lib/text-change";

/** The value at a path, as `pathChangesOf` names them; undefined where there is none. */
export function valueAt(value: unknown, path: string): unknown {
	const steps = path.match(/[^.[\]]+/g) ?? [];
	let at: unknown = value;
	for (const step of steps) {
		if (at === null || typeof at !== "object") return undefined;
		at = (at as Record<string, unknown>)[step];
	}
	return at;
}

/** A value in a cell: `"likes hiking"`, `12`, `{tier: "gold", …}`. */
export const briefWords = (value: unknown): string => briefOf(value);

/** The words a text gained, as a cell has room for: `"…likes sailing…"`; the text itself when it only lost some. */
function newWordsOf(old: string, now: string): string {
	const pieces = wordDiff(old, now);
	const came = pieces.flatMap((piece, at) =>
		piece.how === "came" && piece.text.trim() ? [at] : [],
	);
	const [first, last] = [came[0], came.at(-1)];
	if (first === undefined || last === undefined) return briefWords(now);
	const kept = (from: number, to: number) =>
		pieces
			.slice(from, to)
			.some((piece) => piece.how === "same" && piece.text.trim());
	const words = came
		.map((at) => pieces[at]?.text.trim())
		.join(" … ")
		.replace(/\s+/g, " ");
	const cut = briefWords(words).slice(1, -1);
	return `"${kept(0, first) ? "…" : ""}${cut}${kept(last + 1, pieces.length) ? "…" : ""}"`;
}

/** One path's change as a cell says it: the path, then what it is now (a text, the words it gained); a path gone says so. */
export function pathWords(change: PathChange): string {
	const now =
		change.how === "removed"
			? "removed"
			: typeof change.old === "string" && typeof change.now === "string"
				? newWordsOf(change.old, change.now)
				: briefWords(change.now);
	return change.path ? `${change.path} ${now}` : now;
}
