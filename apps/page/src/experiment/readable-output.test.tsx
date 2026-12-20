import { expect, test } from "bun:test";
import { reasonInNames } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Answer } from "./calibration-screen";
import { askedIn, ReadableOutput } from "./readable-output";

test("a messages state reads as a transcript: roles, text, tool calls as chips, never the stored JSON", () => {
	const html = renderToStaticMarkup(
		<ReadableOutput
			output={{
				messages: [
					{ type: "human", content: "count the words please" },
					{
						content: [
							{ type: "text", text: "Counting." },
							{ type: "tool_use", name: "word_count", input: { text: "abc" } },
						],
						additional_kwargs: { role: "assistant", id: "msg_1" },
						response_metadata: { usage: { input_tokens: 3 } },
					},
					{
						type: "tool",
						name: "word_count",
						tool_call_id: "t1",
						content: "3",
					},
				],
				turns: 2,
			}}
		/>,
	);
	expect(html).toContain('data-testid="transcript"');
	expect(html).toContain("count the words please");
	expect(html).toContain("Counting.");
	expect(html).toContain(">word_count<");
	expect(html).toContain("role-tool");
	expect(html).not.toContain("additional_kwargs");
	expect(html).not.toContain("response_metadata");
	// what stands beside the conversation, in the JSON viewer
	expect(html).toMatch(/data-testid="json-viewer".*turns/s);
	expect(html).toContain('data-testid="raw-output-toggle"');
});

test("a LangChain serialized message ({lc, id, kwargs}) reads by its class's role", () => {
	const html = renderToStaticMarkup(
		<ReadableOutput
			output={[
				{
					lc: 1,
					type: "constructor",
					id: ["langchain_core", "messages", "AIMessage"],
					kwargs: { content: "hello there" },
				},
			]}
		/>,
	);
	expect(html).toContain("role-assistant");
	expect(html).toContain("hello there");
});

test("an answer alone is read as it is: no role over it, nor the key it stands under", () => {
	const messages = [{ type: "ai", content: "It comes Monday." }];
	const html = renderToStaticMarkup(<ReadableOutput output={{ messages }} />);
	expect(html).toContain("It comes Monday.");
	expect(html).not.toContain('class="role"');
	expect(html).not.toContain(">messages<");
	// with more beside it, the rest in the JSON viewer under it, the conversation not again
	const more = renderToStaticMarkup(
		<ReadableOutput output={{ messages, turns: 2 }} />,
	);
	expect(more).toMatch(
		/data-testid="transcript".*data-testid="json-viewer".*turns/s,
	);
	expect(more.match(/It comes Monday\./g)).toHaveLength(1);
});

test("what was asked: the last thing a person wrote in the input, itself or under a key; nothing where none did", () => {
	const messages = [
		{ type: "human", content: "Where is it?" },
		{ type: "ai", content: "On its way." },
		{ type: "human", content: "When?" },
		{ type: "ai", content: "Monday." },
	];
	expect(askedIn(messages)).toBe("When?");
	expect(askedIn({ order: 12, messages })).toBe("When?");
	expect(askedIn({ order: 12 })).toBeUndefined();
	expect(askedIn(null)).toBeUndefined();
});

test("a pairwise reason in A/B terms reads in the versions' names for its order", () => {
	expect(
		reasonInNames("A calls the tool; B ignores it", "a", "original", "v2"),
	).toBe("original calls the tool; v2 ignores it");
	expect(reasonInNames("reply A ignores; B calls", "b", "original", "v2")).toBe(
		"v2 ignores; original calls",
	);
});

test("the labels page reads an output as the case panel does: a step's fields as what they hold, a text as it is", () => {
	const html = (text: string) => renderToStaticMarkup(<Answer text={text} />);
	const sent = html(JSON.stringify({ sent: "It comes Monday.\n\nThe shop" }));
	// structured: the JSON viewer, with its own raw, folds and copy
	expect(sent).toContain('data-testid="json-viewer"');
	expect(sent).toContain("sent");
	expect(sent).toContain("It comes Monday.");
	expect(sent).not.toContain('data-testid="raw-output-toggle"');
	for (const text of ["It comes Monday.", "{ not json", "12"])
		expect(html(text)).toBe(`<div class="cal-text">${text}</div>`);
});
