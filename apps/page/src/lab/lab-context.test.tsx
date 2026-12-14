import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TextDiff } from "./lab-context";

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
			changesOnly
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
