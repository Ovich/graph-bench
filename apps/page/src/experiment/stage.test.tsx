// T123 (V2-20): a stage whose count is all in is done, as the CLI says it ("v1 judged"): never under way, never late.
import { expect, test } from "bun:test";
import type { ExperimentStage } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { HaltWords, StageLine, StageSteps, StageTrack } from "./stage";

const judged: ExperimentStage = {
	at: 3,
	words: "v1 judged",
	done: 72,
	of: 72,
	unit: "judgments",
	since: "2026-12-22T10:00:00.000Z",
};

test("T123 (V2-20): judging with every judgment in reads done, and says no last progress", () => {
	const steps = renderToStaticMarkup(
		<StageSteps stage={judged} version="v1" />,
	);
	expect(steps).toMatch(
		/<div class="done"[^>]*><b>judging<\/b><span class="count">done<\/span>/,
	);
	expect(steps).not.toContain('class="now"');
	const track = renderToStaticMarkup(<StageTrack stage={judged} />);
	expect(track).not.toContain('class="now"');
	expect(track).not.toContain("last progress");
	// under way, it is under way
	const under = renderToStaticMarkup(
		<StageSteps
			stage={{ ...judged, done: 70, words: "v1 judging" }}
			version="v1"
		/>,
	);
	expect(under).toMatch(/<div class="now"[^>]*><b>judging<\/b>/);
});

test("V2-29: judge files waiting are said on the track, the brief's words, never a stalled 'last progress'", () => {
	const waiting: ExperimentStage = {
		at: 3,
		words: "judging v1 · 0 of 48 judgments",
		done: 0,
		of: 48,
		unit: "judgments",
		since: "2026-12-22T10:00:00.000Z",
		waiting: "3 judge files waiting: gbench judge",
	};
	const track = renderToStaticMarkup(<StageTrack stage={waiting} />);
	expect(track).toContain("3 judge files waiting: gbench judge");
	expect(track).not.toContain("last progress");
	const line = renderToStaticMarkup(<StageLine stage={waiting} />);
	expect(line).toContain("3 judge files waiting: gbench judge");
});

test("T144: judging under way holds room for its rate and time left from its first answer, so nothing moves when they come", () => {
	const judging: ExperimentStage = {
		at: 3,
		words: "judging v1 · 4 of 48 judgments",
		done: 4,
		of: 48,
		unit: "judgments",
	};
	const room = 'data-room="judging v1 · 4 of 48 judgments, about 99 min left"';
	expect(renderToStaticMarkup(<StageTrack stage={judging} />)).toContain(room);
	// said, the room is the same: the count's words with the widest rate and time left
	const paced = renderToStaticMarkup(
		<StageTrack
			stage={{
				...judging,
				words: "judging v1 · 4 of 48 judgments, about 1 min left",
			}}
		/>,
	);
	expect(paced).toContain(room);
	expect(paced).toContain("about 1 min left");
	// replays and a halt hold none
	expect(
		renderToStaticMarkup(
			<StageTrack stage={{ ...judging, at: 2, words: "replaying v1" }} />,
		),
	).not.toContain("data-room");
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

test("D2-2: a line stopped with its judge files waiting says them as its next, in the experiment's words", () => {
	const said = renderToStaticMarkup(
		<HaltWords
			halt={{
				cause: "12 files to judge and no judging agent asked for them in 60 s",
				who: "agent",
			}}
			waiting="12 judge files waiting: gbench judge"
		/>,
	)
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
	expect(said).toBe(
		"12 files to judge and no judging agent asked for them in 60 s Next: 12 judge files waiting: gbench judge",
	);
});

test("D5-2: a no-progress stop's next is the line that goes on, never the earlier judge files; its log paths in the tooltip", () => {
	const log =
		"C:\\Users\\x\\.graph-bench-test\\projects\\p\\versions\\logs\\d17bb62.log";
	const said = renderToStaticMarkup(
		<HaltWords
			halt={{
				cause: `no progress for 4 min · its server's log: ${log} · 7 in flight: v1's server is up and answers nothing; what came in is kept, and gbench try v1 --until replays --replays 80 goes on`,
				next: "gbench try v1 --until replays --replays 80",
				goesOn: true,
				who: "agent",
			}}
			waiting="3 judge files waiting: gbench judge"
		/>,
	);
	const text = said
		.replace(/<[^>]*>/g, " ")
		.replaceAll("&#x27;", "'")
		.replaceAll(/\s+/g, " ")
		.trim();
	expect(text).toEndWith("Next: gbench try v1 --until replays --replays 80");
	expect(text).not.toContain("judge files waiting");
	// the path off the panel's body, in the tooltip of the words that name it
	expect(text).not.toContain(log);
	expect(text).toContain(
		"no progress for 4 min · its server's log · 7 in flight",
	);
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
		/<div class="done"[^>]*><b>original replays<\/b><span class="count">done/,
	);
});
