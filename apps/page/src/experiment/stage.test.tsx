// T123 (V2-20): a stage whose count is all in is done, as the CLI says it ("v1 judged"): never under way, never late.
import { expect, test } from "bun:test";
import type { ExperimentStage } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { HaltWords, OriginalStages, StageSteps, StageTrack } from "./stage";

const judged: ExperimentStage = {
	at: 3,
	words: "v1 judged",
	done: 72,
	of: 72,
	unit: "replays judged",
	since: "2026-12-22T10:00:00.000Z",
	times: [{ at: 3, name: "judging", done: 72, of: 72 }],
};

test("T123 (V2-20): judging with every replay judged reads done, and says no last progress", () => {
	const steps = renderToStaticMarkup(
		<StageSteps stage={judged} version="v1" />,
	);
	expect(steps).toMatch(
		/<div class="done"[^>]*><b>judging<\/b><span class="count">72 of 72 replays judged<\/span>/,
	);
	expect(steps).not.toContain('class="now"');
	const track = renderToStaticMarkup(<StageTrack stage={judged} />);
	expect(track).not.toContain('class="now"');
	expect(track).not.toContain("last progress");
	// V1-20: kept from before, or nothing to ask, it is judged too
	const boxWith = (count: { done: number; of: number; reused?: number }) =>
		renderToStaticMarkup(
			<StageSteps
				stage={{
					...judged,
					...count,
					times: [{ at: 3, name: "judging", ...count }],
				}}
				version="v1"
			/>,
		);
	expect(boxWith({ done: 72, of: 72, reused: 72 })).toMatch(
		/<div class="done"[^>]*><b>judging<\/b><span class="count">reused<\/span>/,
	);
	expect(boxWith({ done: 0, of: 0 })).toMatch(
		/<div class="done"[^>]*><b>judging<\/b><span class="count">done<\/span>/,
	);
	// under way, it is under way
	const under = renderToStaticMarkup(
		<StageSteps
			stage={{ ...judged, done: 70, words: "v1 judging" }}
			version="v1"
		/>,
	);
	expect(under).toMatch(/<div class="now"[^>]*><b>judging<\/b>/);
});

test("the start's box says done; its tip when it started, ended and what it took, a confirmation open too", () => {
	const stage: ExperimentStage = {
		...judged,
		start: {
			startedAt: "2026-12-22T10:00:00.000Z",
			endedAt: "2026-12-22T10:02:00.000Z",
		},
	};
	for (const confirmation of [undefined, { replays: 264 }]) {
		const [box = ""] = renderToStaticMarkup(
			<StageSteps stage={stage} version="v1" confirmation={confirmation} />,
		).split("<b>original replays</b>");
		expect(box).toMatch(
			/<b>start<\/b><span class="count">done<span class="stage-time"[^>]*><span class="long">2 min · \d\d:00–\d\d:02</,
		);
		expect(box.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toMatch(
			/start · done.* started \w{3} 22 Dec, \d\d:00 ended \w{3} 22 Dec, \d\d:02 took 2 min/,
		);
	}
});

test("V2-29: replays that wait for a judge say so in the box they wait at, never a stalled 'last progress'", () => {
	const waiting: ExperimentStage = {
		at: 3,
		words: "judging v1 · 0 of 48 replays judged",
		done: 0,
		of: 48,
		unit: "replays judged",
		since: "2026-12-22T10:00:00.000Z",
	};
	const steps = renderToStaticMarkup(
		<StageSteps stage={waiting} version="v1" isJudgeAwaited />,
	);
	expect(steps).toContain("waits</dt><dd>waiting for a judge");
	expect(steps).not.toContain("last progress");
});

test("a version stopped says so in its row whole, in one line; at its head in the box it stopped at, with who acts next", () => {
	const stopped: ExperimentStage = {
		at: 2,
		words: "replaying v2 · 13 of 16 replays, stopped",
		done: 13,
		of: 16,
		unit: "replays",
		halt: { cause: "v2 failed 3 in a row: TypeError: day", who: "agent" },
	};
	const words = "stopped · failed 3 in a row, TypeError";
	expect(
		renderToStaticMarkup(<StageTrack stage={stopped} stoppedWords={words} />),
	).toContain(words);
	const steps = renderToStaticMarkup(
		<StageSteps stage={stopped} version="v2" />,
	);
	expect(steps).toMatch(
		/<div class="halt"[^>]*><b>v2 replays<\/b><span class="count">13 of 16 replays<span class="stage-time"[^>]*><span class="long">stopped</,
	);
	expect(steps).toContain("why</dt><dd>v2 failed 3 in a row: TypeError: day");
	expect(steps).toContain(
		"next</dt><dd>your agent fixes this, then runs the line again.",
	);
});

test("the original's replays none was sent for: reused, from when they were", () => {
	const steps = renderToStaticMarkup(
		<StageSteps
			stage={{
				...judged,
				times: [
					{
						at: 1,
						name: "original replays",
						done: 9,
						of: 9,
						reusedFrom: "2026-12-22T10:00:00.000Z",
					},
				],
			}}
			version="v1"
		/>,
	);
	expect(steps).toMatch(
		/<b>original replays<\/b><span class="count">reused<span class="stage-time"[^>]*><span class="long">from \d\d:\d\d</,
	);
});

test("what confirmed a version, opened: its replays judged in its own box, the four before it only done", () => {
	const steps = renderToStaticMarkup(
		<StageSteps
			stage={{ ...judged, at: 5 }}
			version="v1"
			confirmation={{
				replays: 2640,
				startedAt: "2026-12-22T10:00:00.000Z",
				judgedAt: "2026-12-22T10:02:00.000Z",
			}}
		/>,
	);
	expect(steps.match(/<span class="count">done<\/span>/g)).toHaveLength(4);
	expect(steps).toMatch(
		/<b>confirmation<\/b><span class="count">2,640 replays judged<span class="stage-time"[^>]*><span class="long">2 min · /,
	);
});

test("V5-m3: what stopped a line says who acts next in a plain sentence", () => {
	const textOf = (who: "agent" | "person") =>
		renderToStaticMarkup(<HaltWords halt={{ cause: "no key", who }} />)
			.replace(/<[^>]*>/g, " ")
			.replaceAll(/\s+/g, " ")
			.trim();
	expect(textOf("agent")).toBe(
		"no key Next: your agent fixes this, then runs the line again.",
	);
	expect(textOf("person")).toBe("no key Next: your agent waits for your yes.");
});

test("D2-2: a line stopped with its judge files waiting has a judge as its next", () => {
	const said = renderToStaticMarkup(
		<HaltWords
			halt={{
				cause: "12 files to judge and no judging panel asked for them in 60 s",
				who: "agent",
			}}
			isJudgeAwaited
		/>,
	)
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
	expect(said).toBe(
		"12 files to judge and no judging panel asked for them in 60 s Next: your agent has the rest judged, with gbench judge --panel.",
	);
});

test("D5-2: a halt's log path is in the tooltip of the words that name it, off the panel's body", () => {
	const log =
		"C:\\Users\\x\\.graph-bench-test\\projects\\p\\versions\\logs\\d17bb62.log";
	const said = renderToStaticMarkup(
		<HaltWords
			halt={{
				cause: `v1 stopped, 3 replays in a row failed: exp:1/r3/v1/1 never came back: v1's server at http://localhost:8544 does not answer; its log: ${log}, ending:`,
				who: "agent",
			}}
		/>,
	);
	const text = said.replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'");
	expect(text).not.toContain(log);
	expect(text).toContain("does not answer; its log, ending:");
	expect(said).toContain(`title="${log}"`);
});

test("D4-1: the original's replays still coming in beside a version's read their count, as show's stage line does, never done", () => {
	const replaying: ExperimentStage = {
		at: 2,
		words: "replaying v1 · 380 of 480 replays",
		done: 380,
		of: 480,
		unit: "replays",
		times: [
			{
				at: 1,
				name: "original replays",
				done: 400,
				of: 480,
				startedAt: "2026-12-23T08:18:00.000Z",
				reused: 18,
			},
			{
				at: 2,
				name: "v1 replays",
				done: 380,
				of: 480,
				startedAt: "2026-12-23T08:18:00.000Z",
				left: { words: "about 2 min left", how: "100 replays to go" },
			},
		],
	};
	const steps = renderToStaticMarkup(
		<StageSteps stage={replaying} version="v1" />,
	);
	expect(steps).toMatch(
		/<div class="now"[^>]*><b>original replays<\/b><span class="count">400 of 480 replays/,
	);
	expect(steps).not.toMatch(/<b>original replays<\/b><span class="count">done/);
	expect(steps).toContain("original replays · 400 of 480 replays");
	// all in, it is done
	const allIn = renderToStaticMarkup(
		<StageSteps
			stage={{
				...replaying,
				times: replaying.times?.map((each) => ({ ...each, done: each.of })),
			}}
			version="v1"
		/>,
	);
	expect(allIn).toMatch(
		/<div class="done"[^>]*><b>original replays<\/b><span class="count">480 replays/,
	);
});

const boxesOf = (stage: Partial<ExperimentStage>) => {
	const html = renderToStaticMarkup(
		<StageSteps
			stage={{ at: 2, words: "", done: 0, of: 3, ...stage }}
			version="v1"
		/>,
	);
	return [
		...html.matchAll(
			/<div class="(\w*)"[^>]*><b>([^<]+)<\/b><span class="count">([^<]+)(?:<span class="stage-time"[^>]*><span class="long">([^<]+))?/g,
		),
	].map(([, place, name, count, time]) =>
		[place, name, count, time?.replace(/\d\d:\d\d/g, "hh:mm")]
			.filter(Boolean)
			.join(" · "),
	);
};
const replays = (at: 1 | 2, done: number, of: number) => ({
	at,
	name: "",
	done,
	of,
});
const began = "2026-12-22T10:00:00.000Z";

test("V1-32, V1-29: the start under way, nothing else begun; then the original's replays count those being sent", () => {
	const times = [replays(1, 0, 3), replays(2, 0, 3)];
	expect(boxesOf({ start: { startedAt: began }, times })).toEqual([
		"now · start · under way · since hh:mm",
		"original replays · —",
		"v1 replays · —",
		"judging · —",
		"confirmation · —",
	]);
	expect(
		boxesOf({ start: { startedAt: began, endedAt: began }, times }),
	).toEqual([
		"done · start · done · 1 s · hh:mm",
		"now · original replays · 0 of 3 replays",
		"now · v1 replays · 0 of 3 replays",
		"judging · —",
		"confirmation · —",
	]);
});

test("V1-30: while a further wave is replayed the judging box keeps what is judged, a bar a wave", () => {
	const stage = {
		judged: {
			done: 18,
			of: 18,
			waves: [
				{ done: 18, of: 18 },
				{ done: 0, of: 0 },
			],
		},
	};
	expect(boxesOf(stage)[3]).toBe("now · judging · 18 of 18 replays judged");
	// a line stopped there, or none at work: nothing of it is under way
	expect(
		boxesOf({ ...stage, halt: { cause: "TypeError", who: "agent" } })[3],
	).toBe("judging · 18 of 18 replays judged");
	expect(boxesOf({ judged: { ...stage.judged, of: 60 } })[3]).toBe(
		"now · judging · 18 of 60 replays judged",
	);
	const html = renderToStaticMarkup(
		<StageSteps
			stage={{ at: 2, words: "", done: 9, of: 18, ...stage }}
			version="v1"
		/>,
	);
	expect(
		[...html.matchAll(/<button([^>]*)aria-label="(Wave \d · [^"]+)"/g)].map(
			([, button = "", told]) => [button.includes('class="done"'), told],
		),
	).toEqual([
		[true, "Wave 1 · 18 of 18 replays judged"],
		[false, "Wave 2 · not judged"],
	]);
});

test("a confirmation judged says in its box what it came to; one not read yet, that it is done", () => {
	const at4 = (cameTo?: ExperimentStage["cameTo"]) =>
		boxesOf({ at: 4, done: 6, of: 6, ...(cameTo ? { cameTo } : {}) })[4];
	expect(at4()).toBe("done · confirmation · done");
	expect(at4("confirmed")).toBe("done · confirmation · confirmed");
	expect(at4("can't tell")).toBe("done · confirmation · can&#x27;t tell");
});

const stoppedAt = (original: ExperimentStage["times"]) => ({
	done: 9,
	of: 18,
	start: { startedAt: began, endedAt: began },
	halt: { cause: "TypeError", who: "agent" as const },
	times: [...(original ?? []), { ...replays(2, 9, 18), startedAt: began }],
});

test("V1-44: no time under a box that isn't under way or done; the original's replays a stop left are counted", () => {
	const times = [
		{ ...replays(1, 0, 3), reusedFrom: began },
		{ ...replays(2, 0, 3), startedAt: began },
	];
	expect(boxesOf({ start: { startedAt: began }, times })).toEqual([
		"now · start · under way · since hh:mm",
		"original replays · —",
		"v1 replays · —",
		"judging · —",
		"confirmation · —",
	]);
	const left = { ...replays(1, 16, 18), startedAt: began };
	expect(boxesOf(stoppedAt([left])).slice(1, 3)).toEqual([
		"original replays · 16 of 18 replays",
		"halt · v1 replays · 9 of 18 replays · stopped",
	]);
});

test("a version no line is at work on, some of its replays never come: stopped, never since when", () => {
	const said = renderToStaticMarkup(
		<StageSteps
			version="v1"
			isStopped
			stage={{
				at: 2,
				done: 9,
				of: 18,
				unit: "replays",
				words: "replaying v1 · 9 of 18 replays, stopped",
				times: [{ ...replays(2, 9, 18), startedAt: began }],
			}}
		/>,
	);
	expect(said).toMatch(
		/<b>v1 replays<\/b><span class="count">9 of 18 replays<span[^>]*><span class="long">stopped</,
	);
	expect(said).not.toMatch(/class="(long|short)">since/);
});

test("V1-48: each box's bar is drawn at its own count", () => {
	const sharesOf = (stage: Partial<ExperimentStage>) =>
		[
			...renderToStaticMarkup(
				<StageSteps
					stage={{ at: 2, words: "", done: 9, of: 18, ...stage }}
					version="v1"
				/>,
			).matchAll(/data-tapped-tip="\d" style="--share:([\d.]+)%"/g),
		].map(([, share]) => Number(share));
	const under = { start: { startedAt: began, endedAt: began } };
	expect(
		sharesOf({
			...under,
			done: 0,
			of: 4,
			times: [replays(1, 1, 4), replays(2, 0, 4)],
		}),
	).toEqual([0, 25, 0, 0, 0]);
	expect(sharesOf(stoppedAt([replays(1, 9, 12)]))).toEqual([0, 75, 50, 0, 0]);
});

test("V1-43: a version whose server didn't start is stopped at its start", () => {
	expect(
		boxesOf({
			at: 0,
			start: { startedAt: began, endedAt: began },
			times: [replays(2, 0, 3)],
			halt: { cause: "stopped · server didn't start", who: "agent" },
		}),
	).toEqual([
		"halt · start · not started · stopped",
		"original replays · —",
		"v1 replays · —",
		"judging · —",
		"confirmation · —",
	]);
});

test("V1-49: the original with no line at work on it is under way nowhere: its replays counted, in no colour, no time", () => {
	const ownBoxes = (stage: Partial<ExperimentStage>, isAtRest: boolean) =>
		[
			...renderToStaticMarkup(
				<OriginalStages
					stage={{ at: 1, words: "", ...stage }}
					isAtRest={isAtRest}
					app={null}
					cases={null}
					toCome={{ replays: "", judging: "" }}
				/>,
			).matchAll(
				/<div class="(\w*)"[^>]*--share:([\d.]+)%[^>]*><b>([^<]+)<\/b><span class="count">([^<]+)(<span class="stage-time")?/g,
			),
		].map(([, place, share, name, count, time]) =>
			[place, name, count, `${share}%`, ...(time ? ["timed"] : [])].join(" · "),
		);
	const left = {
		done: 9,
		of: 12,
		start: { startedAt: began, endedAt: began },
		times: [{ ...replays(1, 9, 12), startedAt: began }],
	};
	expect(ownBoxes(left, false)[0]).toBe(
		"now · original replays · 9 of 12 replays · 75% · timed",
	);
	expect(ownBoxes(left, true)).toEqual([
		" · original replays · 9 of 12 replays · 75%",
		" · judging · — · 0%",
	]);
	// its line ended before its server was up
	expect(
		ownBoxes({ done: 0, of: 12, start: { startedAt: began } }, true)[0],
	).toBe(" · your app · not started · 0%");
});

test("D43: a version judged against another names that one's replays, never the original's", () => {
	const steps = renderToStaticMarkup(
		<StageSteps
			stage={{
				...judged,
				times: [
					{ at: 1, name: "v1 replays", done: 24, of: 24 },
					{ at: 2, name: "v2 replays", done: 24, of: 24 },
				],
			}}
			version="v2"
			against="v1"
		/>,
	);
	expect(steps).toContain('<b>v1 replays</b><span class="count">24 replays');
	expect(steps).not.toContain("original");
});

test("D39: judging's bar moves with every answer, its count once a replay has all of its own; of several waves, the last one's", () => {
	const under: ExperimentStage = {
		...judged,
		done: 0,
		of: 6,
		words: "judging v1",
		judgments: { done: 9, of: 36 },
	};
	const boxOf = (stage: ExperimentStage) =>
		renderToStaticMarkup(<StageSteps stage={stage} version="v1" />)
			.split("<b>v1 replays</b>")[1]
			?.split("<b>confirmation</b>")[0];
	const one = boxOf({
		...under,
		times: [{ at: 3, name: "judging", done: 0, of: 6 }],
	});
	expect(one).toContain("--share:25%");
	expect(one).toContain("0 of 6 replays judged");
	const waves = [
		{ done: 6, of: 6 },
		{ done: 0, of: 6 },
	];
	const two = boxOf({
		...under,
		done: 6,
		of: 12,
		times: [{ at: 3, name: "judging", done: 6, of: 12, waves }],
	});
	expect(two).toMatch(/class="done" style="--share:100%"/);
	expect(two).toMatch(/class="now" style="--share:25%"/);
});
