import { expect, test } from "bun:test";
import { reasonWithLetters } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Answer } from "./calibration-screen";
import { ReadableOutput } from "./readable-output";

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
	// F14: a long text beside it reads as a paragraph in the card's width, under its name, never in the tree's column
	const sent = `To the customer: ${"it comes Monday, thank you. ".repeat(9)}`;
	const long = renderToStaticMarkup(
		<ReadableOutput output={{ messages, sent }} />,
	);
	expect(long).toMatch(/data-testid="transcript".*>sent<.*xd-prose">To the/s);
	expect(long).not.toContain('data-testid="json-viewer"');
});

test("a pairwise reason is told in the judge's own words, after what A and B were in its order", () => {
	expect(
		reasonWithLetters(
			"A short line hides it; B is clear",
			"a",
			"original",
			"v2",
		),
	).toBe('A = original, B = v2: "A short line hides it; B is clear"');
	expect(reasonWithLetters("B calls", "b", "original", "v2")).toBe(
		'A = v2, B = original: "B calls"',
	);
	expect(reasonWithLetters("4 of 4", undefined, "original", "v2")).toBe(
		'"4 of 4"',
	);
});

test("a structured answer's words are read once: a lone text with no key over it, the whole JSON waiting behind raw", () => {
	const summary =
		"Electrician to network engineer, moving on. Worked six years on it.";
	const html = renderToStaticMarkup(<ReadableOutput output={{ summary }} />);
	expect(html.split("Worked six years").length).toBe(2);
	expect(html).not.toContain(">summary<");
	expect(html).not.toContain('data-testid="json-viewer"');
	expect(html).toContain('data-testid="raw-output-toggle"');
	const two = renderToStaticMarkup(
		<ReadableOutput output={{ summary, note: "two weeks" }} />,
	);
	expect(two).toContain(">summary<");
	expect(two).toContain(">note<");
});

const LONG =
	"Electrician to network engineer, moving on. Worked six years on it.";
const htmlOf = (output: unknown) =>
	renderToStaticMarkup(<ReadableOutput output={output} />);

test("F18: an output with more nested in it is read in the JSON viewer, never as a list of paths", () => {
	const nested = htmlOf({
		handed: { conversation: [{ content: LONG }, { content: "yes" }] },
	});
	expect(nested).toContain('data-testid="json-viewer"');
	expect(nested).not.toContain("ProseFields");
	expect(nested).not.toContain(">handed.conversation[0].content<");
	// nothing in it is no nesting: the text stays prose
	expect(htmlOf({ summary: LONG, tags: [], notes: {} })).toContain(
		"ProseFields",
	);
});

test("F18: a text that holds JSON, alone or after a line, shows it as a tree, the line kept", () => {
	const text = `--- application\n${JSON.stringify({ person: { role: LONG } })}`;
	for (const output of [text, { sent: text }]) {
		const html = htmlOf(output);
		expect(html).toContain('data-testid="json-viewer"');
		expect(html).toContain('<span class="jv-str">&quot;--- application&quot;<');
		expect(html).toContain('<span class="jv-key">person</span>');
	}
	// words that end on a mark in brackets are words
	expect(htmlOf("It comes Monday, see [1]")).not.toContain("json-viewer");
	expect(htmlOf({ sent: `${LONG} [1]` })).toContain("ProseFields");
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
