// What a case is called by where nothing names it: the person's own words in the state it was recorded with.
import { expect, test } from "bun:test";
import {
	firstMessageOf,
	inFewWords,
	inputInShort,
	lastMessageOf,
} from "./first-words";

const talked = {
	language: "en",
	messages: [
		{ role: "assistant", content: "Hello, what are you looking for?" },
		{ role: "user", content: "  " },
		// as LangChain writes a message down
		{
			lc: 1,
			id: ["langchain_core", "messages", "HumanMessage"],
			kwargs: { content: "I ran the night shift\nfor two years" },
		},
		{ role: "assistant", content: "And since when?" },
		{ role: "user", content: "From 2 February" },
	],
};

test("a conversation opens on the person's first message, whole and on one line; it is answered at their last", () => {
	expect(firstMessageOf(talked)).toBe("I ran the night shift for two years");
	expect(lastMessageOf(talked)).toBe("From 2 February");
	expect(inFewWords(firstMessageOf(talked))).toBe("I ran the night shift for…");
});

test("a state with no conversation: the first text it holds; an empty one, none; a message is cut where no line could hold it", () => {
	const form = { topic: "a delivery date", when: 3 };
	expect(firstMessageOf(form)).toBe("a delivery date");
	expect(lastMessageOf(form)).toBe("a delivery date");
	expect(firstMessageOf({})).toBe("");
	expect(firstMessageOf({ topic: "a".repeat(900) })).toHaveLength(400);
});

test("what a run was given, on one line, cut: its last message where there are messages, else its input's own values", () => {
	expect(
		inputInShort({
			lang: "en",
			messages: [
				{ role: "user", content: "hello" },
				{ role: "assistant", content: "how can I help?" },
				{ role: "user", content: "where is\nmy parcel?" },
			],
		}),
	).toBe("where is my parcel?");
	expect(
		inputInShort({ order: 41, late: true, note: "", lines: ["tea", null] }),
	).toBe("41, true, tea");
	expect(inputInShort({ text: "word ".repeat(40) })).toMatch(/^.{50,59}…$/);
	expect(inputInShort("plain")).toBe("plain");
	expect(inputInShort({})).toBe("");
});
