import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChangeSummary, TextDiff, whereOf } from "./lab-context";

test("a changed block's unchanged lines fold in changes, and all read in whole, its marks kept", () => {
	const lines = Array.from({ length: 20 }, (_, index) => `line ${index}`);
	const text = [...lines, "new"].join("\n");
	const htmlOf = (whole?: boolean) =>
		renderToStaticMarkup(
			<TextDiff
				whole={whole}
				block={{
					address: "system[0]",
					role: "system",
					type: "text",
					chars: text.length,
					cacheControl: false,
					text,
					change: "text",
					parentText: [...lines, "old"].join("\n"),
				}}
			/>,
		);
	expect(htmlOf()).toContain("18 unchanged lines");
	expect(htmlOf()).not.toContain("line 3");
	for (const html of [htmlOf(), htmlOf(true)]) {
		expect(html).toContain("+ new");
		expect(html).toContain("- old");
	}
	expect(htmlOf(true)).toContain("line 3");
	expect(htmlOf(true)).not.toContain("unchanged");
});

const changed = (parentText: string, text: string) =>
	renderToStaticMarkup(
		<TextDiff
			block={{
				address: "messages[0].content[0]",
				role: "user",
				type: "text",
				chars: text.length,
				cacheControl: false,
				text,
				change: "text",
				parentText,
			}}
		/>,
	);

test("a changed JSON text is read by the paths that changed, what did not being counted", () => {
	const held = { city: "Rome", days: 3, notes: "n".repeat(900) };
	const html = changed(
		`The trip: ${JSON.stringify({ trip: held, stops: ["a quiet museum"] })}`,
		`The trip: ${JSON.stringify({ trip: held, stops: ["a quiet museum near the river"], year: 2026 })}`,
	);
	expect(html).toContain("stops[0]");
	expect(html).toContain("<ins>museum near the river</ins>");
	expect(html).toContain("year");
	expect(html).toContain("1 unchanged");
	// the two texts are never written out one after the other
	expect(html.split("a quiet ").length).toBe(2);
});

test("JSON that differs only in its spaces, or stands after other words, is compared as text", () => {
	expect(changed('{"a": 1}', '{"a":1}')).toContain("- {");
	expect(changed('One: {"a": 1}', 'Two: {"a": 2}')).toContain("+ Two");
});

test("a long line that changed is read once, its changed words marked; short ones stay a line each", () => {
	const line = (word: string) => `${"plan the day ".repeat(40)}${word} tonight`;
	const html = changed(line("early"), line("late"));
	expect(html).toContain("<del>early </del><ins>late </ins>");
	expect(html.length).toBeLessThan(600);
	expect(changed("be brief", "be kind")).toContain("- be brief");
});

test("GP1 GUI-17: a what-if's diff carries its path label, a short change and a long one alike", () => {
	const block = (parentText: string, text: string) => ({
		address: "messages[2].content[0]",
		role: "user" as const,
		type: "text" as const,
		chars: text.length,
		cacheControl: false,
		text,
		change: "text" as const,
		parentText,
	});
	const short = renderToStaticMarkup(
		<ChangeSummary
			brief
			context={{
				variant: "v2",
				parent: "v1",
				parameters: {},
				missing: [],
				blocks: [
					block(
						'{"words":123,"lines":6,"per_line":17}',
						'{"words":123,"lines":6}',
					),
				],
			}}
		/>,
	);
	expect(short).toMatch(
		/<span class="ctx-where"[^>]*>message 3 · user<\/span><code class="del">/,
	);
	const long = renderToStaticMarkup(
		<ChangeSummary
			brief
			context={{
				variant: "v2",
				parent: "v1",
				parameters: {},
				missing: [],
				blocks: [block("a\nb\nc\nd", "w\nx\ny\nz")],
			}}
		/>,
	);
	expect(long).toContain(">message 3 · user</span>");
	expect(
		whereOf({ ...block("", ""), address: "system[0]", role: "system" }),
	).toBe("system");
	expect(whereOf({ ...block("", ""), file: "tools.json" })).toBe("tools.json");
});
