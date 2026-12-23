// The code column of the run list: only for runs of several checkouts, its commit never cut.
import { expect, test } from "bun:test";
import type { RunSummary } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	CodeOf,
	GraphRunRow,
	OtherGraphsByRecording,
	RecordingRuns,
	RunPicker,
	runCountWordsOf,
	runsReadProblemWords,
} from "./run-picker";

const shown = (at: string) =>
	renderToStaticMarkup(<CodeOf code={{ at, checkout: "C:/wt/fixes" }} />);

test("the branch may be cut, the commit apart from it; either alone when the other is not known", () => {
	expect(shown("fix-refunds@6afc915+")).toBe(
		'<span class="rrcode" title="fix-refunds@6afc915+ · C:/wt/fixes"><span>fix-refunds</span>@6afc915+</span>',
	);
	expect(shown("6afc915")).toContain("<span></span>6afc915</span>");
	expect(shown("main")).toContain("<span>main</span></span>");
	expect(renderToStaticMarkup(<CodeOf />)).toBe(
		'<span class="rrcode"><span></span></span>',
	);
});

test("T51: the graph's runs counted as the sidebar counts them, the list's newest said beside", () => {
	expect(runCountWordsOf(30, 20)).toBe("30 runs, the newest 20 here");
	expect(runCountWordsOf(3, 3)).toBe("3 runs");
	expect(runCountWordsOf(undefined, 1)).toBe("1 run");
});

const runOf = (
	name: string,
	origin: Pick<RunSummary, "byBench" | "startedBy">,
	status: RunSummary["status"] = "success",
) =>
	({
		graphId: "intake_js",
		name,
		address: `intake_js/${name}`,
		threadId: "t-1",
		runId: `id-${name}`,
		status,
		startedAt: "2026-12-22T09:00:00Z",
		endedAt: "2026-12-22T09:00:05Z",
		calls: 2,
		...origin,
	}) as RunSummary;

const originOf = (run: RunSummary) =>
	/data-testid="graph-run-origin">([^<]*)</.exec(
		renderToStaticMarkup(
			<GraphRunRow
				run={run}
				current={false}
				hasCode={false}
				onPick={() => {}}
			/>,
		),
	)?.[1];

test("V2-28: every row of the graph's runs says who started it, the failed seeded run too", () => {
	expect(originOf(runOf("r1", { byBench: false, startedBy: "app" }))).toBe(
		"app",
	);
	expect(originOf(runOf("r3", { byBench: true, startedBy: "seeded" }))).toBe(
		"seeded",
	);
	expect(
		originOf(runOf("r6", { byBench: true, startedBy: "seeded" }, "error")),
	).toBe("seeded");
	expect(
		originOf(runOf("r7", { byBench: true, startedBy: "graph-bench" })),
	).toBe("graph-bench");
});

const otherGraphs = (recordings?: []) =>
	renderToStaticMarkup(
		<OtherGraphsByRecording
			recordings={recordings}
			onChoose={() => {}}
			onPick={() => {}}
		/>,
	);

test("V2-31: a project with no recording says so once read, never a wait with no end", () => {
	const empty = otherGraphs([]);
	expect(empty).toContain("no recording yet");
	expect(empty).not.toContain("…");
	expect(empty).not.toContain("runs in");
	const reading = otherGraphs(undefined);
	expect(reading).toContain('rrempty">—</div>');
	expect(reading).not.toContain("no recording yet");
});

test("the other graphs' runs, by recording, say who started each in the picker's words", () => {
	const html = renderToStaticMarkup(
		<RecordingRuns
			name="rec 1"
			runs={[
				runOf("r1", { byBench: false, startedBy: "app" }),
				runOf("r2", { byBench: true, startedBy: "seeded" }),
				runOf("r3", { byBench: true, startedBy: "graph-bench" }),
			]}
			shownGraphId="other_graph"
			onPick={() => {}}
		/>,
	);
	const origins = [
		...html.matchAll(/data-testid="recording-run-origin"> · ([^<]*)</g),
	].map((match) => match[1]);
	// the listing comes newest first; a thread reads oldest first
	expect(origins).toEqual(["graph-bench", "seeded", "app"]);
});

test("V2-26: the header names the run that is open, never the newest when the open one is older than the list holds", () => {
	const newest = Array.from({ length: 20 }, (_, at) =>
		runOf(`r${24 - at}`, { byBench: true, startedBy: "graph-bench" }),
	);
	const header = (picked: string) =>
		renderToStaticMarkup(
			<RunPicker
				reading={false}
				runs={newest}
				runCount={24}
				picked={picked}
				liveSeq={0}
				onPick={() => {}}
			/>,
		);
	expect(header("r1")).toContain("<b>r1</b>");
	expect(header("r1")).not.toContain("<b>r24</b>");
	expect(header("r24")).toContain("<b>r24</b>");
});

test("V3-15: while a graph's runs are read the header says it reads them, never a half-address `graph/…`", () => {
	const reading = renderToStaticMarkup(
		<RunPicker reading runs={[]} runCount={0} liveSeq={0} onPick={() => {}} />,
	);
	expect(reading).toContain("reading runs…");
	expect(reading).not.toContain("no run yet");
});

test("a recording on now carries the live pulse; one ended, the still grey dot (0.3.0, two motions only)", () => {
	const html = renderToStaticMarkup(
		<OtherGraphsByRecording
			recordings={[
				{
					id: 2,
					name: "now",
					live: true,
					startedAt: "2026-12-22T09:00:00Z",
					runCount: 1,
					graphs: ["intake"],
					bytes: 0,
					cut: 0,
				},
				{
					id: 1,
					name: "before",
					live: false,
					startedAt: "2026-12-22T08:00:00Z",
					endedAt: "2026-12-22T08:10:00Z",
					runCount: 3,
					graphs: ["intake"],
					bytes: 0,
					cut: 0,
				},
			]}
			onChoose={() => {}}
			onPick={() => {}}
		/>,
	);
	expect(html.match(/class="pulse live"/g)).toHaveLength(1);
	expect(html.match(/class="pulse off"/g)).toHaveLength(1);
	expect(html).not.toContain("sonar");
});

test("a graph's runs that could not be read say why and that they are read again, never an endless 'reading runs…'", () => {
	const failed = renderToStaticMarkup(
		<RunPicker
			reading
			readProblem="500 records locked"
			runs={[]}
			liveSeq={0}
			onPick={() => {}}
		/>,
	);
	expect(failed).toContain("read runs: 500 records locked · retrying");
	expect(failed).not.toContain("reading runs…");
	expect(runsReadProblemWords(`<html>\n${"x".repeat(300)}`)).toBe(
		"couldn't read runs: <html> · retrying",
	);
	expect(runsReadProblemWords("y".repeat(300)).length).toBeLessThan(160);
});

test("doc 1374: a run in progress is tinted, pulses, says since when, its cost not known yet", () => {
	const row = renderToStaticMarkup(
		<GraphRunRow
			run={{
				...runOf("r235", { byBench: false, startedBy: "app" }, "running"),
				endedAt: undefined,
				cost: 0.012,
			}}
			current={false}
			hasCode={false}
			onPick={() => {}}
		/>,
	);
	expect(row).toContain('class="rrr live"');
	expect(row).toContain('data-testid="pulse"');
	expect(row).toMatch(/since \d\d:\d\d/);
	expect(row).toContain("…");
	expect(row).not.toContain("$0.012");
});
