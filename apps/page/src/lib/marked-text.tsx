// A text with the words the person typed in Find marked in it, case apart.
import type { ReactNode } from "react";

/** Where the words stand in a text. */
export function foundIn(text: string, words: string): number[] {
	const needle = words.trim().toLowerCase();
	if (!needle) return [];
	const starts: number[] = [];
	const haystack = text.toLowerCase();
	for (
		let at = haystack.indexOf(needle);
		at !== -1;
		at = haystack.indexOf(needle, at + needle.length)
	)
		starts.push(at);
	return starts;
}

export function MarkedText(props: { text: string; find?: string }): ReactNode {
	const { text, find = "" } = props;
	const { length } = find.trim();
	const parts: ReactNode[] = [];
	let from = 0;
	for (const start of foundIn(text, find)) {
		parts.push(
			text.slice(from, start),
			<mark key={start} data-testid="find-mark">
				{text.slice(start, start + length)}
			</mark>,
		);
		from = start + length;
	}
	return from === 0 && parts.length === 0 ? text : [...parts, text.slice(from)];
}
