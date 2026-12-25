import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { SummaryStrip } from "./summary-strip";

const runOf = (threadStatus?: string, interrupt?: unknown): RunDetail =>
	({
		graphId: "review_js",
		name: "review",
		threadId: "thread-0123456789",
		status: "success",
		threadStatus,
		interrupt,
		startedBy: "graph-bench",
		byBench: true,
		startedAt: "2026-12-06T10:00:00.000Z",
		endedAt: "2026-12-06T10:00:02.000Z",
		calls: 0,
		callsFrom: "stream",
	}) as RunDetail;

test("a run whose own question its thread waits on shows the interrupt pill beside its status", () => {
	const markup = renderToStaticMarkup(
		<SummaryStrip
			failedCalls={[]}
			onOpenCall={() => {}}
			run={runOf("interrupted", { kind: "dynamic", node: "ask" })}
		/>,
	);
	expect(markup).toContain('data-component="interrupt-pill"');
	expect(markup).toContain("thread interrupted");
	expect(markup).toContain('data-component="run-header"');
});

test("a run whose thread waits on a later run's question says its own status, no pill", () => {
	const markup = renderToStaticMarkup(
		<SummaryStrip
			failedCalls={[]}
			onOpenCall={() => {}}
			run={runOf("interrupted")}
		/>,
	);
	expect(markup).not.toContain("interrupt-pill");
	expect(markup).toContain(">finished<");
});

test("a run that is not interrupted shows no interrupt pill", () => {
	expect(
		renderToStaticMarkup(
			<SummaryStrip
				failedCalls={[]}
				onOpenCall={() => {}}
				run={runOf("idle")}
			/>,
		),
	).not.toContain("interrupt-pill");
});

test("L-6: a nested run's header leads to the run it is nested in, at the call there it made first", () => {
	const nested = {
		...runOf(),
		startedBy: "app",
		byBench: false,
		nestedIn: {
			graphId: "application",
			name: "r249",
			startedBy: "app",
			byBench: false,
			call: "application/r249/0012",
		},
	} as RunDetail;
	const html = renderToStaticMarkup(
		<SummaryStrip
			failedCalls={[]}
			onOpenCall={() => {}}
			onOpenRun={() => {}}
			run={nested}
		/>,
	);
	expect(html).toContain('data-testid="nested-in-link"');
	expect(html).toContain("application/r249");
	expect(html).toContain("0012");
});

test("calls that were not kept are no zero, and a failed run whose words are not known says so", () => {
	const pane = (over: Partial<RunDetail>) =>
		renderToStaticMarkup(
			<SummaryStrip
				failedCalls={[]}
				notPriced={1}
				onOpenCall={() => {}}
				run={{ ...runOf(), ...over }}
			/>,
		);
	const unkept = pane({ callsFrom: "state", cost: null });
	expect(unkept).toContain("no model call kept in its state");
	expect(unkept).not.toContain("$0");
	expect(pane({ status: "error" })).toContain("no error text was kept");
	expect(pane({ status: "error", error: "boom" })).not.toContain("was kept");
	// one of its two calls has no price: at least this much, as on its line
	expect(pane({ calls: 2, cost: 0.0013 })).toMatch(/\$0\.0013\+/);
});
