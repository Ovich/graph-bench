// A reader's text by its type: what draws it, and what its badge's tip says to who never saw the bench.
import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type ReadBy, ReaderTip, TextRead } from "./read-forms";

const drawn = (text: string, form?: "markdown" | "json") =>
	renderToStaticMarkup(<TextRead read={{ text, ...(form ? { form } : {}) }} />);

const by: ReadBy = {
	reader: "./readers/delivery-note.mjs",
	step: "send",
	shown: "send",
	isOverOutput: true,
};
const tipOf = (props: Parameters<typeof ReaderTip>[0]) =>
	renderToStaticMarkup(<ReaderTip {...props} />)
		.replace(/<\/(b|p)>/g, "\n")
		.replace(/<[^>]*>/g, "")
		.replaceAll("&#x27;", "'")
		.trim();

test("the tip says where the text comes from, what made it, as what, and where the whole output is", () => {
	expect(tipOf({ by, form: "markdown" })).toBe(
		[
			"Your workflow's output, prepared for judging",
			"This comes from what send gave. delivery-note, a reader file in your project, keeps the part to judge, as text, Markdown or JSON: here, Markdown. The judges read the same content.",
			"The full output is below, under send's output.",
		].join("\n"),
	);
	const elsewhere = tipOf({ by: { ...by, isOverOutput: false }, form: "text" });
	expect(elsewhere).toContain("here, text. The judges");
	expect(elsewhere).toEndWith("The full output is at the step send.");
	// read of send, while another step's output is the one below
	expect(tipOf({ by: { ...by, shown: "write" }, form: "text" })).toEndWith(
		"The full output is at the step send.",
	);
});

test("the tip names no step where the reader may have been given several, and says where the output of the step shown is", () => {
	const { step: _, ...several } = by;
	const below = tipOf({ by: several, form: "json" });
	expect(below).toContain("This comes from what your workflow gave. delivery-");
	expect(below).toEndWith(
		"The full output of send is below, under send's output.",
	);
	expect(
		tipOf({ by: { ...several, isOverOutput: false }, form: "json" }),
	).toEndWith("The full output of send is above.");
	// a replay that did not reach the step shown has none to point at
	expect(
		tipOf({ by: { ...several, shown: undefined }, form: "json" }),
	).toEndWith("The judges read the same content.");
});

test("a text is formatted, or its tree made, once: the page read again with the same text draws nothing anew", () => {
	for (const form of ["markdown", "json"] as const) {
		const asDrawn = () =>
			TextRead({ read: { text: "3", form } }) as ReactElement<object>;
		const [once, again] = [asDrawn(), asDrawn()];
		expect(once.type).toHaveProperty("$$typeof", Symbol.for("react.memo"));
		expect(again.type).toBe(once.type);
		for (const [name, value] of Object.entries(once.props))
			expect(again.props).toHaveProperty(name, value);
	}
});

test("Markdown nested as no text is, or too long to format while a page waits, stands as written", () => {
	const plain = (text: string) =>
		`<pre class="xd-output">${text.replaceAll(">", "&gt;")}</pre>`;
	expect(drawn(`${"> ".repeat(20)}a`, "markdown")).toContain("<blockquote>");
	for (const text of [
		`${">".repeat(200)}a`,
		`${">".repeat(4000)}a`,
		`${"- ".repeat(500)}a`,
		"*a _b ".repeat(500) + "c_ d*".repeat(500),
		"**so** ".repeat(20_000),
	])
		expect(drawn(text, "markdown")).toBe(plain(text));
});

test("a footnote stands as written, where it was: no heading the judges never read", () => {
	const html = drawn("Leave it at 16[^1].\n\n[^1]: The Hallorans.", "markdown");
	expect(html.replace(/<[^>]*>/g, "")).toBe(
		"Leave it at 16[^1].\n[^1]: The Hallorans.",
	);
});

test("Markdown is formatted: headings, lists, a table", () => {
	const html = drawn(
		"## Where\n\n1. **Number 16**\n2. ~~the porch~~\n\n| Door | Bell |\n| --- | --- |\n| green | works |",
		"markdown",
	);
	for (const each of [
		"<h2>Where</h2>",
		"<strong>Number 16</strong>",
		"<del>the porch</del>",
		"<th>Door</th>",
		"<td>works</td>",
	])
		expect(html).toContain(each);
});

test("Markdown loads nothing and leads nowhere: raw HTML is its own text, a link and an image their words and address", () => {
	const html = drawn(
		'<img src="https://x.example/a.png" onerror="alert(1)">\n\nRing <b>twice</b>. [The plan](https://x.example/plan) ![the door](https://x.example/door.png) [run](javascript:alert(1)) https://x.example/bare',
		"markdown",
	);
	expect(html).not.toMatch(/<(img|a|b|script|iframe)\b/);
	expect(html).toContain("&lt;img src=&quot;https://x.example/a.png&quot;");
	expect(html).toContain("&lt;b&gt;twice&lt;/b&gt;");
	const words = html.replace(/<[^>]*>/g, "");
	for (const each of [
		"The plan https://x.example/plan",
		"the door https://x.example/door.png",
		"run javascript:alert(1)",
	])
		expect(words).toContain(each);
	// an address written as itself is there once
	expect(words.match(/x\.example\/bare/g)).toHaveLength(1);
});

test("JSON is the page's tree, any value of it; a plain text is as it was before there were types", () => {
	const html = drawn('{\n  "at": "depot",\n  "days": [\n    1\n  ]\n}', "json");
	expect(html).toContain('data-testid="json-viewer"');
	expect(html).toContain('<span class="jv-key">at</span>');
	for (const value of ["null", "3", '"a"', "[]"])
		expect(drawn(value, "json")).toContain('data-testid="json-viewer"');
	expect(drawn("# not said to be Markdown")).toBe(
		'<pre class="xd-output"># not said to be Markdown</pre>',
	);
});
