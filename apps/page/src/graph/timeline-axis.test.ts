// D1-9: at a phone's width the Graph tool's timeline names its start and its span only; the marks between, and their
// hairlines, would be drawn over each other.
import { expect, test } from "bun:test";

const sheet = () =>
	Bun.file(new URL("./graph-tool.css", import.meta.url)).text();

/** The rules of the block that opens with `query`. */
const blockOf = (css: string, query: string) => {
	const at = css.indexOf(query);
	if (at < 0) return "";
	let depth = 0;
	for (let end = css.indexOf("{", at); end < css.length; end++) {
		if (css[end] === "{") depth++;
		if (css[end] === "}" && --depth === 0) return css.slice(at, end);
	}
	return "";
};

test("a timeline row is measured as a container of its own width", async () => {
	expect(await sheet()).toMatch(
		/\.task-line \{[^}]*container: task-line \/ inline-size/,
	);
});

test("a narrow timeline keeps its 0 and its span, the marks between and their hairlines go", async () => {
	const narrow = blockOf(
		await sheet(),
		"@container task-line (max-width: 400px)",
	);
	expect(narrow).toMatch(
		/\.clock-axis i:not\(:first-of-type\),\s*\.clock-grid:not\(:first-of-type\) \{[^}]*display: none/,
	);
});
