// A Calls row at narrow widths (prototype `call-row`, field-019 v1-F3, m1, m2): model and in / out hide before node@step
// does, the model cell carries `effort <level>` and no cache tag, and the stylesheet holds the pane's own width rules.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callRow, rangeRun } from "../runs/range.fixture";
import { callsDrawn } from "./calls-tool.fixture";

const html = callsDrawn([rangeRun(1)], (run) => [
	callRow(run, 1, {
		node: "think",
		path: ["think"],
		model: "claude-sonnet-5-5",
		effort: "high",
		outcome: "read",
		read: 4000,
	}),
]);

test("the model cell names the model and carries no cache tag; model and in / out are the cells that can hide", () => {
	expect(html).toContain('<span class="calls-model">sonnet-5-5</span>');
	expect(html).not.toContain('data-testid="cache-outcome"');
	expect(html).toMatch(/class="r calls-io"/);
	// the node is the cell that never hides
	expect(html).toMatch(/class="name-start">think<\/span><\/code>/);
});

test("the stylesheet hides model and in / out, never node@step, as the pane narrows, and sets no sideways scroll", () => {
	const css = readFileSync(join(import.meta.dir, "calls-tool.css"), "utf8");
	const hiding = css.match(
		/@container list \(max-width: 700px\) \{\s*\.calls-list \.calls-io \{\s*display: none;/,
	);
	expect(hiding).not.toBeNull();
	expect(css).not.toMatch(/\.namecell\s*\{[^}]*display:\s*none/);
	expect(css).not.toMatch(/overflow-x:\s*(auto|scroll)/);
});
