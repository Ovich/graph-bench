// T123 (V2-20): a stage whose count is all in is done, as the CLI says it ("v1 judged"): never under way, never late.
import { expect, test } from "bun:test";
import type { ExperimentStage } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { HaltWords, StageSteps, StageTrack } from "./stage";

const judged: ExperimentStage = {
	kind: "judging",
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
		kind: "judging",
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
	// at a version's head, in the tip of the box under way (sequential-testing §4.1: no line under the steps)
	const steps = renderToStaticMarkup(
		<StageSteps stage={waiting} version="v1" />,
	);
	expect(steps).toMatch(
		/<div class="now"[^>]*>.*data-component="StageTip".*3 judge files waiting: gbench judge/,
	);
});

test("T144: judging under way holds room for its rate and time left from its first answer, so nothing moves when they come", () => {
	const judging: ExperimentStage = {
		kind: "judging",
		at: 3,
		words: "judging v1 · 4 of 48 judgments",
		countWords: "judging v1 · 4 of 48 judgments",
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
			<StageTrack
				stage={{
					...judging,
					kind: "version-replays",
					at: 2,
					words: "replaying v1",
				}}
			/>,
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

test("SQ8: a halted line's cause and who acts next stand in the tip of the box it stopped at, never in a line under the steps", () => {
	const halted = renderToStaticMarkup(
		<StageSteps
			stage={{
				...judged,
				done: 10,
				words: "v1 judging",
				halt: { cause: "no key: set one", who: "person" },
			}}
			version="v1"
		/>,
	);
	expect(halted).toMatch(
		/<div class="halt"[^>]*><b>judging<\/b>.*data-component="StageTip".*data-component="HaltWords".*no key: set one.*your agent waits for your yes\./,
	);
	expect(halted).not.toContain("StageLine");
});
