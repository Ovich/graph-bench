// SQ9 (sequential-testing §4.0, §4.1 item 2): the boxes count what each variant's round made, its waves cut into the
// replays and judging bars, the deciding wave ringed even after --full, a hollow segment's tip never a cost, and the
// track one height in every state.
import { expect, test } from "bun:test";
import type { ExperimentStage, RoundView } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ROUND_VARIANTS } from "./experiment.fixture";
import { StageSteps } from "./stage";
import {
	decidingWaveOf,
	hollowTipOf,
	segmentOf,
	segmentTipOf,
	waveBandIdOf,
} from "./wave-segments";

const ended: ExperimentStage = { kind: "ended", at: 5, words: "v2 judged" };
const judging: ExperimentStage = {
	kind: "judging",
	at: 3,
	words: "judging v2 · 320 of 504 judgments",
	done: 320,
	of: 504,
	unit: "judgments",
};

const stepsOf = (round: RoundView, stage = ended) =>
	renderToStaticMarkup(
		<StageSteps
			stage={stage}
			version="v2"
			round={round}
			confirmationsLeft={2}
		/>,
	);

/** Each box's name and count words, its time line left out. */
const boxesOf = (html: string) =>
	[...html.matchAll(/<b>([^<]+)<\/b><span class="count">([^<]*)/g)].map(
		([, name, count]) => `${name}: ${count}`,
	);

test("SQ9: the boxes count what the round made, per §4.0's variants; a stop is never said by their words", () => {
	const { A, B, C, D, E } = ROUND_VARIANTS;
	expect(boxesOf(stepsOf(A))).toEqual([
		"dry run: done",
		"original replays: reused",
		"v2 replays: 31 of 63 replays",
		"judging: 248 judgments",
		"held-back check: —",
	]);
	expect(boxesOf(stepsOf(B, judging)).slice(2, 4)).toEqual([
		"v2 replays: 47 of 63 replays",
		"judging: 320 of 504 judgments",
	]);
	expect(boxesOf(stepsOf(C)).slice(2)).toEqual([
		"v2 replays: 63 replays",
		"judging: 504 judgments",
		"held-back check: waits for finish",
	]);
	expect(stepsOf(C)).toContain(
		'<span class="long">confirmations left: 2</span><span class="short">left: 2</span>',
	);
	expect(boxesOf(stepsOf(D))[3]).toBe("judging: 504 judgments · --full");
	expect(boxesOf(stepsOf(E)).slice(2, 4)).toEqual([
		"v2 replays: quick look · 7 replays",
		"judging: 56 judgments · won 5 of 7 so far",
	]);
	for (const html of [stepsOf(A), stepsOf(E)])
		expect(textOf(boxesOf(html).join(" "))).not.toContain("out of reach");
});

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");

test("SQ9: a segment a wave on both bars: done, under way by its share, to come, not needed", () => {
	const { A, B } = ROUND_VARIANTS;
	expect(A.waves.map((wave) => segmentOf(wave, "replays").state)).toEqual([
		"done",
		"done",
		"not-needed",
		"not-needed",
	]);
	expect(B.waves.map((wave) => segmentOf(wave, "judging"))).toEqual([
		{ state: "done" },
		{ state: "done" },
		{ state: "now", share: 56.25 },
		{ state: "to-come" },
	]);
	expect(B.waves.map((wave) => segmentOf(wave, "replays").state)).toEqual([
		"done",
		"done",
		"done",
		"to-come",
	]);
	const html = stepsOf(B, judging);
	expect(html.match(/data-component="WaveSegments"/g)).toHaveLength(2);
	expect(html).toContain('class="noise-tip-mark wave-segment now"');
	expect(html).toContain("--share:56.25%");
	// the quick look's segment leads, narrower
	expect(html).toContain('class="noise-tip-mark wave-segment done quick-look"');
});

test("SQ9: the wave that decided a stop is ringed, and stays so after --full", () => {
	const { A, B, D } = ROUND_VARIANTS;
	expect(decidingWaveOf(A)).toBe(1);
	expect(decidingWaveOf(D)).toBe(1);
	expect(decidingWaveOf(B)).toBeUndefined();
	for (const round of [A, D])
		expect(stepsOf(round).match(/wave-segment done decides/g)).toHaveLength(2);
	expect(stepsOf(D)).toContain(
		'aria-label="wave 1 replays: done, decided the stop. Show its cases"',
	);
});

test("SQ9: a segment links to its band, a hollow one to the waves not replayed", () => {
	expect(waveBandIdOf(2)).toBe("wave-band-2");
	expect(waveBandIdOf("not replayed")).toBe("wave-band-not-replayed");
	expect(stepsOf(ROUND_VARIANTS.A)).toContain(
		'aria-label="wave 2: not replayed yet. Show them in the cases"',
	);
});

test("SQ9: a segment's tip: conversations, replays, judgments, the original reused, time, tally, what the round cost so far", () => {
	const wave = ROUND_VARIANTS.A.waves[1];
	if (!wave) throw new Error("wave 1");
	const replays = segmentTipOf({
		wave,
		bar: "replays",
		version: "v2",
		originalAt: "2026-12-23T12:33:00.000Z",
		now: Date.now(),
	});
	expect(replays.title).toBe("wave 1 · v2 replays");
	expect(replays.rows?.map(([what]) => what)).toEqual([
		"conversations",
		"replays",
		"judgments",
		"original",
		"time",
		"so far",
	]);
	expect(replays.rows?.at(-1)?.[1]).toBe(
		// spent money in the product's one way of writing it (T15: two significant figures)
		"$0.070 for 31 replays · 25 min since the round started",
	);
	const judged = segmentTipOf({
		wave,
		bar: "judging",
		version: "v2",
		now: Date.now(),
	});
	expect(judged.rows).toContainEqual(["tally", "not won: 2 of 3 judged"]);
});

test("SQ9: a hollow segment's tip says what a later round could add, never at what cost", () => {
	const tip = hollowTipOf({ round: ROUND_VARIANTS.A, version: "v2" });
	expect(tip).toEqual({
		title: "waves 2–3 · not replayed yet",
		rows: [
			["conversations", "4: w2-c1, w2-c2, w3-c1, w3-c2"],
			["replays", "32, and 256 judgments"],
			["time", "about 26 min"],
		],
		says: ["a later round can add them"],
		commands: ["gbench try v2 --full"],
	});
	expect(JSON.stringify(tip)).not.toContain("$");
	expect(
		hollowTipOf({ round: ROUND_VARIANTS.E, version: "v2" }).commands,
	).toEqual(["gbench try v2"]);
});

test("SQ9: the track one height in every variant: five boxes, each one bar row, whatever it holds", () => {
	for (const [stage, round] of [
		[ended, ROUND_VARIANTS.A],
		[judging, ROUND_VARIANTS.B],
		[ended, ROUND_VARIANTS.C],
		[ended, ROUND_VARIANTS.D],
		[ended, ROUND_VARIANTS.E],
	] as const) {
		const html = stepsOf(round, stage);
		expect(html.match(/class="stage-bar"/g)).toHaveLength(5);
		expect(html.match(/class="count"/g)).toHaveLength(5);
	}
	// a version before rounds came in waves: the same rows
	const plain = renderToStaticMarkup(<StageSteps stage={ended} version="v2" />);
	expect(plain.match(/class="stage-bar"/g)).toHaveLength(5);
	expect(plain).not.toContain("WaveSegments");
});

test("SQ9: the judging box's tip says each wave's part and why the round stopped", () => {
	const html = stepsOf(ROUND_VARIANTS.A);
	expect(html).toContain("<dt>wave 2</dt><dd>not needed</dd>");
	expect(html).toContain(
		"After wave 1, no completion of the 4 conversations left could make v2 read better.",
	);
	expect(stepsOf(ROUND_VARIANTS.D)).toContain(
		"--full: no early stop; better was out of reach after wave 1",
	);
	expect(stepsOf(ROUND_VARIANTS.C)).toContain(
		'aria-label="Copy gbench finish v2"',
	);
});
