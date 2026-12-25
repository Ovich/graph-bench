// T149, T150 on the page (stage-timers prototype): each stage box's second quiet line, its tip with the time left and how
// it is computed; all from the instance's `times`, the page computes no rate.
import { expect, test } from "bun:test";
import type { ExperimentStage, StageTimes } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { localTimeOf } from "../lib/local-time";
import { CONFIRMATION_TIP } from "./mark-tips";
import { StageSteps, StageTrack } from "./stage";

const MINUTE = 60_000;
const now = Date.now();
const iso = (minutesAgo: number) =>
	new Date(now - minutesAgo * MINUTE).toISOString();
const hhmm = (at: string) => localTimeOf(at, "minutes");
const LEFT = {
	words: "about 15 min left",
	how: "19 replays to go at 1.3 a minute (the last 5 min)",
};

const times: StageTimes[] = [
	{
		at: 1,
		name: "original replays",
		done: 57,
		of: 57,
		startedAt: iso(37),
		endedAt: iso(33),
	},
	{
		at: 2,
		name: "v3 replays",
		done: 38,
		of: 57,
		startedAt: iso(21),
		left: LEFT,
	},
];
const running: ExperimentStage = {
	at: 2,
	words: "replaying v3 · 38 of 57 replays, about 15 min left",
	done: 38,
	of: 57,
	unit: "replays",
	times,
};

test("T149: a done box says how long it took and from when to when; the running one since when; one to come nothing", () => {
	const html = renderToStaticMarkup(
		<StageSteps stage={running} version="v3" />,
	);
	const [done, now] = times as [StageTimes, StageTimes];
	expect(html).toContain(
		`4 min · ${hhmm(done.startedAt as string)}–${hhmm(done.endedAt as string)}`,
	);
	expect(html).toContain(`>since ${hhmm(now.startedAt as string)}<`);
	// the short form a narrow box shows
	expect(html).toContain(`>4 min · ${hhmm(done.startedAt as string)}<`);
	expect(html.match(/data-component="StageTime"/g)).toHaveLength(2);
});

test("T149, T150: each box has its tip: a done one its start, end and how long; the running one its time left and how it is computed; one to come when it starts", () => {
	const html = renderToStaticMarkup(
		<StageSteps stage={running} version="v3" />,
	);
	expect(html.match(/data-component="StageTip"/g)).toHaveLength(5);
	expect(html).toContain("took</dt><dd>4 min");
	expect(html).toContain("so far</dt><dd>21 min");
	expect(html).toContain(`${LEFT.words}: ${LEFT.how}`);
	expect(html).toContain("starts</dt><dd>when v3&#x27;s replays are done");
	expect(html).toContain("judging · not started");
	// reached by Tab, told to whoever does not see the tip
	expect(html).toMatch(
		/<div class="now" tabindex="0" aria-describedby="[^"]+"/,
	);
});

test("T150: a version's row says the count without the time left: its box says it", () => {
	const track = renderToStaticMarkup(<StageTrack stage={running} />);
	expect(track).toContain(">replaying v3 · 38 of 57 replays<");
});

test("T149: the finished track stays, every box done with its time", () => {
	const all: StageTimes[] = [
		{ ...(times[0] as StageTimes) },
		{
			at: 2,
			name: "v3 replays",
			done: 57,
			of: 57,
			startedAt: iso(33),
			endedAt: iso(10),
		},
	];
	const finished: ExperimentStage = {
		at: 2,
		words: "v3 replayed",
		done: 57,
		of: 57,
		unit: "replays",
		times: all,
	};
	const html = renderToStaticMarkup(
		<StageSteps stage={finished} version="v3" />,
	);
	expect(html.match(/data-component="StageTime"/g)).toHaveLength(2);
});

test("F33: under a minute a box says its seconds, and one time where it began and ended in the same minute", () => {
	const at = (seconds: number) =>
		new Date(Date.UTC(2026, 11, 22, 10, 0, seconds)).toISOString();
	const html = renderToStaticMarkup(
		<StageSteps
			stage={{
				...running,
				start: { startedAt: at(0), endedAt: at(2) },
				times: [
					{
						...(times[0] as StageTimes),
						startedAt: at(2),
						endedAt: at(34),
					},
				],
			}}
			version="v3"
		/>,
	);
	expect(html).toContain(`class="long">2 s · ${hhmm(at(0))}<`);
	expect(html).toContain(`class="long">32 s · ${hhmm(at(2))}<`);
	expect(html).toContain("took</dt><dd>32 s");
	expect(html).not.toContain("1 min");
});

test("V8-8: a box begun on an earlier line says since when this line is at it, its tip names the earlier one; one done over several lines says from when to when, never one duration across them", () => {
	const across: ExperimentStage = {
		...running,
		times: [
			{ ...(times[0] as StageTimes), lines: 3 },
			{ ...(times[1] as StageTimes), lineStartedAt: iso(6) },
		],
	};
	const html = renderToStaticMarkup(<StageSteps stage={across} version="v3" />);
	expect(html).toContain(`>${hhmm(iso(37))}–${hhmm(iso(33))}<`);
	expect(html).toContain("took</dt><dd>over 3 lines");
	expect(html).not.toContain("4 min · ");
	expect(html).toContain(`>since ${hhmm(iso(6))}<`);
	expect(html).toContain("so far</dt><dd>6 min");
	expect(html).toContain("<dt>this line</dt>");
});

test("T149: a stage its records never timed says no time, never a guess", () => {
	const html = renderToStaticMarkup(
		<StageSteps
			stage={{
				...running,
				times: [{ at: 1, name: "original replays", done: 57, of: 57 }],
			}}
			version="v3"
		/>,
	);
	expect(html).not.toContain('data-component="StageTime"');
});

test("D2-6: a stopped judging box's tip says when it stopped and why; the check after it waits on the stop; replays all reused say so", () => {
	const cause = "12 files to judge and no judging agent asked for them in 60 s";
	const halted: ExperimentStage = {
		at: 3,
		words: "judging v1 · 0 of 72 replays judged, stopped",
		done: 0,
		of: 72,
		unit: "replays judged",
		halt: { cause, who: "agent", at: iso(5) },
		times: [
			{ at: 1, name: "original replays", done: 18, of: 18, reused: 18 },
			{
				at: 2,
				name: "v1 replays",
				done: 18,
				of: 18,
				startedAt: iso(30),
				endedAt: iso(20),
			},
			{ at: 3, name: "judging", done: 0, of: 72, startedAt: iso(19) },
		],
	};
	const html = renderToStaticMarkup(<StageSteps stage={halted} version="v1" />);
	expect(html).toMatch(/stopped<\/dt><dd>\w{3} \d{1,2} \w{3}, \d\d:\d\d/);
	expect(html).toContain(`why</dt><dd>${cause}`);
	expect(html).not.toContain("when judging is done");
	expect(html).toContain("waits</dt><dd>on the stop at judging");
	// the original's replays, every one reused: the box and its tip say so
	expect(html).toMatch(/<b>original replays<\/b><span class="count">reused</);
	expect(html).toContain("reused</dt><dd>18 from other experiments");
});

test("the judging step counts replays judged; its tip adds up to the judgments, carried over and new (runs-cases-waves#D39)", () => {
	const html = renderToStaticMarkup(
		<StageSteps
			version="v3"
			stage={{
				at: 5,
				words: "",
				times: [
					{
						at: 3,
						name: "judging",
						done: 24,
						of: 24,
						sum: [
							{ says: "replays judged", count: 24 },
							{ says: "criteria a judge answers", count: 4, by: "times" },
							{ says: "same output twice, judged once", count: 14, by: "less" },
							{ says: "judgments", count: 1178, by: "is" },
							{ says: "carried over", count: 95, by: "part" },
						],
					},
				],
			}}
		/>,
	);
	expect(html).toContain('<span class="count">24 of 24 replays judged');
	const [, sum = ""] = html.split('class="stage-tip-sum"');
	expect(
		[...sum.matchAll(/<dt>([^<]*)<\/dt><dd>([^/]*)<\/dd>/g)].map(
			([, says, count = ""]) => `${says} ${count.replace(/<!-- -->/g, "")}`,
		),
	).toEqual([
		"replays judged 24",
		"criteria a judge answers × 4",
		"same output twice, judged once − 14",
		"judgments 1,178",
		"carried over 95",
	]);
});

test("the confirmation's box says in its tip what one is, and that somebody asks for it", () => {
	const html = renderToStaticMarkup(
		<StageSteps version="v3" stage={{ at: 3, words: "" }} />,
	);
	const last = html.split("<b>confirmation</b>")[1] ?? "";
	expect(last).toContain(CONFIRMATION_TIP);
	expect(last).toContain("once you or your agent ask for it");
	expect(html.split(CONFIRMATION_TIP)).toHaveLength(2);
});
