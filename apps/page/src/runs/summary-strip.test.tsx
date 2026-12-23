import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { runDurationOf, SummaryStrip } from "./summary-strip";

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
	expect(markup).toContain(">success<");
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

test("only a run still going says 'so far'; one ended with no end time says none", () => {
	const noEnd = (status: string) =>
		({ ...runOf(), status, endedAt: undefined }) as RunDetail;
	expect(runDurationOf(noEnd("running"))).toContain("so far");
	expect(runDurationOf(noEnd("pending"))).toContain("so far");
	for (const status of ["success", "error", "unknown", "cut", "interrupted"])
		expect(runDurationOf(noEnd(status))).toBe("—");
	expect(runDurationOf(runOf())).toBe("2.0 s");
});

test("L-c: a run with no Store tab says why among its details; one with store calls says nothing of it", () => {
	const markup = renderToStaticMarkup(
		<SummaryStrip
			failedCalls={[]}
			onOpenCall={() => {}}
			run={runOf()}
			storeAbsence="no store call in this run: Store shows for a run with store calls"
		/>,
	);
	expect(markup).toContain('data-testid="run-store"');
	expect(markup).toContain("no store call in this run");
	expect(
		renderToStaticMarkup(
			<SummaryStrip failedCalls={[]} onOpenCall={() => {}} run={runOf()} />,
		),
	).not.toContain("run-store");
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
