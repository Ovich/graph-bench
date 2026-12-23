// Now's screen (doc 1374): turns as headings, nested rows indented, the pulse on what runs, the quiet states.
import { expect, test } from "bun:test";
import type { RunListing } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { NowView, spanWordsOf } from "./now-view";

const runOf = (
	graphId: string,
	name: string,
	more: Partial<RunListing> = {},
): RunListing => ({
	graphId,
	name,
	threadId: "8f2c41ad99",
	status: "success",
	startedAt: new Date(Date.now() - 60_000).toISOString(),
	endedAt: new Date(Date.now() - 22_000).toISOString(),
	byBench: false,
	startedBy: "the app",
	calls: 4,
	...more,
});

const nowOf = (runs: RunListing[], isRecording = true) =>
	renderToStaticMarkup(
		<NowView runs={runs} isRecording={isRecording} onOpenRun={() => {}} />,
	);

test("a live turn: its heading pulses and says running, its running row says how long so far", () => {
	const page = nowOf([
		runOf("profile_reading", "r171", {
			nestedIn: {
				graphId: "application",
				name: "r235",
				startedBy: "the app",
				byBench: false,
			},
		}),
		runOf("application", "r235", { status: "running", endedAt: undefined }),
	]);
	expect(page).toContain("thread 8f2c41ad · turn 1");
	expect(page).toContain('data-component="NowTurn"');
	expect(page).toMatch(/s so far/);
	expect(page).toContain("application/r235");
	expect(page).toContain("└");
	expect(page).toContain("padding-left:18px");
	expect(page).not.toContain("now-quiet");
	expect(page).toContain("opens profile_reading/r171 in today&#x27;s tools");
});

test("recording on with nothing running: said over the runs kept, with the last run's age", () => {
	const page = nowOf([runOf("intake", "r88")]);
	expect(page).toContain("no run right now");
	expect(page).toContain("last run 1 min ago");
	expect(page).toContain("intake/r88");
	expect(page).toContain(">done<");
	expect(page).toContain("…");
	expect(nowOf([runOf("intake", "r88", { cost: 0.0042 })])).toContain(
		"$0.0042",
	);
});

test("recording off: no new run is kept, the runs kept before still listed", () => {
	const page = nowOf([runOf("intake", "r88")], false);
	expect(page).toContain("Recording is <b>off</b>");
	expect(page).toContain("intake/r88");
});

test("the filter offers every conversation, then each thread once", () => {
	const page = nowOf([
		runOf("intake", "r89", { threadId: "41ad" }),
		runOf("intake", "r88"),
		runOf("intake", "r87"),
	]);
	expect(page.match(/<option/g)?.length).toBe(3);
	expect(page).toContain("every conversation");
});

test("a span in seconds, then minutes and seconds", () => {
	expect(spanWordsOf(38_200)).toBe("38 s");
	expect(spanWordsOf(78_000)).toBe("1 min 18 s");
	expect(spanWordsOf(66_000)).toBe("1 min 06 s");
});
