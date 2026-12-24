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

/** As much of a message as a page's line may hold. */
const MESSAGE_SHOWN = 400;

/** What the person said in a state, each message on one line, the oldest first; none where it holds no conversation. */
function saidByPerson(state: unknown): string[] {
	const lists =
		typeof state === "object" && state !== null
			? Object.values(state).filter(Array.isArray)
			: [];
	return lists
		.flatMap((list) => ChatMessages.of(list))
		.filter(({ role }) => role === "user")
		.flatMap(({ parts }) =>
			parts.flatMap((part) => (part.type === "text" ? [part.text] : [])),
		)
		.map(onOneLine)
		.filter(Boolean);
}

const onOneLine = (text: string) =>
	text.trim().replace(/\s+/g, " ").slice(0, MESSAGE_SHOWN);

/** The person's first message in a state, else the first text it holds; none in an empty one. */
export const firstMessageOf = (state: unknown): string =>
	saidByPerson(state)[0] ?? onOneLine(firstTextIn(state));

/** The person's last message in a state, the one it is answered at, else the first text it holds. */
export const lastMessageOf = (state: unknown): string =>
	saidByPerson(state).at(-1) ?? onOneLine(firstTextIn(state));

/** `I ran the kitchen of a…`: the first message in a few words, as a line of the CLI says it. */
export function firstWordsOf(state: unknown): string {
	const words = firstMessageOf(state).split(" ");
	return words.length > WORDS_SHOWN
		? `${words.slice(0, WORDS_SHOWN).join(" ")}…`
		: words.join(" ");
}
