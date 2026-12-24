// What a conversation opens on, in a few words: how a person knows it among others.
import { ChatMessages } from "@graph-bench/langgraph";

const WORDS_SHOWN = 6;

/** The first text a value holds, however deep. */
function firstTextIn(value: unknown): string {
	if (typeof value === "string") return value.trim();
	if (typeof value !== "object" || value === null) return "";
	for (const each of Object.values(value)) {
		const found = firstTextIn(each);
		if (found) return found;
	}
	return "";
}

/** `I ran the kitchen of a…`: the person's first message in a state, else the first text it holds; none in an empty one. */
export function firstWordsOf(state: unknown): string {
	const lists =
		typeof state === "object" && state !== null
			? Object.values(state).filter(Array.isArray)
			: [];
	const said = lists
		.flatMap((list) => ChatMessages.of(list))
		.filter(({ role }) => role === "user")
		.flatMap(({ parts }) =>
			parts.flatMap((part) => (part.type === "text" ? [part.text] : [])),
		)
		.find((text) => text.trim());
	const words = (said ?? firstTextIn(state)).trim().split(/\s+/);
	return words.length > WORDS_SHOWN
		? `${words.slice(0, WORDS_SHOWN).join(" ")}…`
		: words.join(" ");
}
