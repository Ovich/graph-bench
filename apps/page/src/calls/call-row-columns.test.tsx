// A Calls row at narrow widths (prototype `call-row`, field-019 v1-F3, m1, m2): model and in / out hide before node@step
// does, the model cell carries `effort <level>` and no cache tag, and the stylesheet holds the pane's own width rules.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CallsTool } from "./calls-tool";

const run = {
	graphId: "agent",
	name: "r1",
	threadId: "thread-0123456789",
	status: "success",
	startedBy: "graph-bench",
	byBench: true,
	startedAt: "2026-12-10T10:00:00.000Z",
	calls: 1,
	callsFrom: "stream",
} as RunDetail;

const row: CallRow = {
	seq: 1,
	kind: "model",
	n: 1,
	number: "0001",
	node: "think",
	path: ["think"],
	step: 3,
	model: "claude-sonnet-5-5",
	effort: "high",
	state: "ended",
	tags: [],
	source: "live",
	capture: "exact",
	outcome: "read",
	read: 4000,
	inputTokens: 5000,
	outputTokens: 300,
};

const html = renderToStaticMarkup(
	<CallsTool run={run} rows={[row]} onOpen={() => {}} />,
);

test("the model cell says `effort <level>` and carries no cache tag; model and in / out are the cells that can hide", () => {
	expect(html).toContain("claude-sonnet-5-5</b> · effort high");
	expect(html).not.toContain('data-testid="cache-outcome"');
	expect(html).toMatch(/class="calls-call calls-model"/);
	expect(html).toMatch(/class="r calls-io"/);
	// node@step is the cell that never hides
	expect(html).toMatch(/<code class="calls-node"[^>]*>think@3<\/code>/);
});

test("the stylesheet hides model and in / out, never node@step, as the pane narrows, and sets no sideways scroll", () => {
	const css = readFileSync(join(import.meta.dir, "calls-tool.css"), "utf8");
	const hiding = css.match(
		/@container \(max-width: \d+px\) \{[^@]*?\.calls-model,\s*\.calls-io \{\s*display: none;/,
	);
	expect(hiding).not.toBeNull();
	expect(css).not.toMatch(/\.calls-node\s*\{[^}]*display:\s*none/);
	expect(css).toContain("container-type: inline-size");
	expect(css).not.toMatch(/overflow-x:\s*(auto|scroll)/);
});
