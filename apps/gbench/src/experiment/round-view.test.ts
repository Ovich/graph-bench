// sequential-testing §4.0, SQ6: a version's round as the overview tells it (RoundView), from the facts its records give, for
// the prototype's variants A–E and v1: their waves' counts, tallies, times and stop data, the stage under way named by its
// wave, and `show exp:N`'s round lines (§3.6).
import { expect, test } from "bun:test";
import { roundShowLinesOf, roundViewOf, waveUnderwayOf } from "./round-view";
import { A, B, B_NOW, C, D, E, V1 } from "./round-view.fixture";

/** The clock to the minute, in UTC as the fixture's times are. */
const clockOf = (iso: string) => iso.slice(11, 16);

const at = (clock: string) => `2026-12-23T${clock}:00.000Z`;

const statesOf = (view: ReturnType<typeof roundViewOf>) =>
	view.waves.map(({ state }) => state);
const talliesOf = (view: ReturnType<typeof roundViewOf>) =>
	view.waves.map(({ tally }) => tally?.words);

test("A: better out of reach after wave 1: two waves judged, waves 2–3 not replayed, the stop and what it saved", () => {
	const view = roundViewOf(A);
	expect(statesOf(view)).toEqual([
		"judged",
		"judged",
		"not replayed",
		"not replayed",
	]);
	expect(talliesOf(view)).toEqual([
		"not won: 6 of 7 judged",
		"not won: 2 of 3 judged",
		undefined,
		undefined,
	]);
	expect(view.waves.map(({ decidedStop }) => decidedStop)).toEqual([
		undefined,
		true,
		undefined,
		undefined,
	]);
	expect(view.replays).toEqual({ done: 31, of: 63 });
	expect(view.judgments).toEqual({ done: 248, of: 504 });
	expect(view.stopped).toEqual({
		afterWave: 1,
		why: "futility",
		notReplayed: { conversations: 4, cases: 12, replays: 32, judgments: 256 },
	});
	expect(view.outcome).toEqual({
		kind: "steer",
		word: "better out of reach",
		final: true,
	});
	expect(view.next).toEqual({
		kind: "show",
		line: "gbench show v2 --not-won",
	});
	expect(view.startedAt).toBe(at("13:41"));
	expect(view.endedAt).toBe(at("14:06"));
	const [quick, first] = view.waves;
	expect(quick).toMatchObject({
		wave: 0,
		cases: [
			"dec20-7a10-a",
			"dec19-0b3e-a",
			"today-e35c-a",
			"dec20-c4f1-a",
			"dec18-aa07-a",
			"dec19-5d22-a",
			"dec17-3e6d-a",
		],
		replays: { done: 7, of: 7 },
		judgments: { done: 56, of: 56 },
		replayed: { startedAt: at("13:43"), endedAt: at("13:45") },
		judged: { startedAt: at("13:45"), endedAt: at("13:49") },
		round: 1,
	});
	expect(first).toMatchObject({
		wave: 1,
		conversations: [
			{ key: "dec20-7a10", tag: "hotel" },
			{ key: "dec19-0b3e", tag: "nurse" },
			{ key: "today-e35c", tag: "it" },
		],
		replays: { done: 24, of: 24 },
		judgments: { done: 192, of: 192 },
		tally: { won: 1, of: 3 },
	});
	// so far: $0.07 for 31 replays · 25 min since the round started
	expect(first?.soFar?.replays).toBe(31);
	expect(first?.soFar?.dollars).toBeCloseTo(0.0682, 6);
	expect(first?.soFar?.sinceRoundMs).toBe(25 * 60_000);
	expect(view.waves[2]).toMatchObject({
		replays: { done: 0, of: 16 },
		judgments: { done: 0, of: 128 },
	});
	expect(waveUnderwayOf(view)).toBeUndefined();
});

test("B: running wave 2: its judging under way, wave 3 waiting; the tallies so far, never a verdict", () => {
	const view = roundViewOf(B);
	expect(statesOf(view)).toEqual(["judged", "judged", "judging", "waiting"]);
	expect(talliesOf(view)).toEqual([
		"won 6 of 7 so far · not a verdict yet",
		"won 3 of 3 so far · not a verdict yet",
		undefined,
		undefined,
	]);
	expect(view.replays).toEqual({ done: 47, of: 63 });
	expect(view.judgments).toEqual({ done: 320, of: 504 });
	expect(view.waves[2]?.judgments).toEqual({ done: 72, of: 128 });
	expect(view.stopped).toBeUndefined();
	expect(view.endedAt).toBeUndefined();
	expect(view.outcome).toEqual({
		kind: "steer",
		word: "judging",
		final: false,
	});
	expect(view.next).toBeUndefined();
	expect(waveUnderwayOf(view)).toEqual({
		k: 2,
		of: 3,
		name: "wave 2 of 3",
		done: 72,
		count: 128,
		unit: "judgments",
	});
});

test("C: complete and better: every wave judged, their tallies closed, a verdict, finish next", () => {
	const view = roundViewOf(C);
	expect(statesOf(view)).toEqual(["judged", "judged", "judged", "judged"]);
	expect(talliesOf(view)).toEqual([
		"not won: 1 of 7 judged",
		"won 3 of 3",
		"won 2 of 2",
		"not won: 1 of 2 judged",
	]);
	expect(view.replays).toEqual({ done: 63, of: 63 });
	expect(view.judgments).toEqual({ done: 504, of: 504 });
	expect(view.outcome).toEqual({
		kind: "verdict",
		word: "better",
		final: true,
	});
	expect(view.next).toEqual({ kind: "finish", line: "gbench finish v2" });
	expect(view.endedAt).toBe(at("14:32"));
});

test("D: --full and worse: no stop, better out of reach after wave 1 kept, every tally not won", () => {
	const view = roundViewOf(D);
	expect(view.full).toBe(true);
	expect(view.stopped).toBeUndefined();
	expect(view.outOfReachAfter).toBe(1);
	expect(talliesOf(view)).toEqual([
		"not won: 6 of 7 judged",
		"not won: 2 of 3 judged",
		"not won: 2 of 2 judged",
		"not won: 2 of 2 judged",
	]);
	expect(view.replays).toEqual({ done: 63, of: 63 });
	expect(view.judgments).toEqual({ done: 504, of: 504 });
	expect(view.outcome).toEqual({ kind: "verdict", word: "worse", final: true });
});

test("E: the quick look alone: wave 0 judged, waves 1–3 not replayed, not a verdict, try next", () => {
	const view = roundViewOf(E);
	expect(view.quick).toBe(true);
	expect(statesOf(view)).toEqual([
		"judged",
		"not replayed",
		"not replayed",
		"not replayed",
	]);
	expect(talliesOf(view)[0]).toBe("won 5 of 7 so far · not a verdict yet");
	expect(view.replays).toEqual({ done: 7, of: 63 });
	expect(view.judgments).toEqual({ done: 56, of: 504 });
	expect(view.stopped).toBeUndefined();
	expect(view.outcome).toEqual({
		kind: "steer",
		word: "quick look · not a verdict",
		final: false,
	});
	expect(view.next).toEqual({ kind: "try", line: "gbench try v2" });
	expect(view.endedAt).toBe(at("13:49"));
	const left = view.waves.slice(1);
	expect({
		conversations: left.reduce(
			(sum, each) => sum + each.conversations.length,
			0,
		),
		cases: left.reduce((sum, each) => sum + each.cases.length, 0),
		replays: left.reduce((sum, each) => sum + each.replays.of, 0),
		judgments: left.reduce((sum, each) => sum + each.judgments.of, 0),
	}).toEqual({ conversations: 7, cases: 21, replays: 56, judgments: 448 });
});

test("v1: better out of reach after wave 2: wave 3 left, its counts the stop's", () => {
	const view = roundViewOf(V1);
	expect(statesOf(view)).toEqual([
		"judged",
		"judged",
		"judged",
		"not replayed",
	]);
	expect(talliesOf(view).slice(0, 3)).toEqual([
		"not won: 5 of 7 judged",
		"not won: 1 of 3 judged",
		"not won: 2 of 2 judged",
	]);
	expect(view.waves[2]?.decidedStop).toBe(true);
	expect(view.replays).toEqual({ done: 47, of: 63 });
	expect(view.judgments).toEqual({ done: 376, of: 504 });
	expect(view.stopped).toEqual({
		afterWave: 2,
		why: "futility",
		notReplayed: { conversations: 2, cases: 6, replays: 16, judgments: 128 },
	});
	expect(view.startedAt).toBe(at("12:31"));
	expect(view.endedAt).toBe(at("13:10"));
});

test("a stopped round continued with --full: the deciding wave keeps its tag, no stop left, a verdict", () => {
	const view = roundViewOf({
		...D,
		mainWord: "can't tell",
		record: {
			...A.record,
			tries: [
				...A.record.tries,
				{ at: at("14:10"), endedAt: at("14:32"), full: true },
			],
			done: [
				...A.record.done,
				...D.record.done.slice(2).map((each) => ({ ...each, round: 2 })),
			],
			continuedFull: true,
		},
	});
	expect(view.continuedFull).toBe(true);
	expect(view.stopped).toBeUndefined();
	expect(view.waves[1]?.decidedStop).toBe(true);
	expect(view.waves[2]?.round).toBe(2);
	expect(view.outcome).toEqual({
		kind: "verdict",
		word: "can't tell",
		final: true,
	});
	expect(roundShowLinesOf(view, "v2", B_NOW, clockOf)[2]).toEndWith(
		"· decided the stop · continued with --full",
	);
});

test("show exp:N's round lines (§3.6): A word for word, the head with its duration", () => {
	expect(roundShowLinesOf(roundViewOf(A), "v2", B_NOW, clockOf)).toEqual([
		"  v2 · round started 13:41 · 25 min",
		"    quick look · 7 conversations · 7 replays · 56 judgments · not won: 6 of 7 judged · 13:43–13:49",
		"    wave 1 · 3 conversations (hotel, nurse, it) · 24 replays · 192 judgments · not won: 2 of 3 judged · 13:49–14:06 · decided the stop",
		"    waves 2–3 · 4 conversations · not replayed yet · a later round can add them, optional: gbench try v2 --full",
	]);
});

test("show exp:N's round lines: B under way, E after the quick look, D past the wave that put better out of reach", () => {
	expect(roundShowLinesOf(roundViewOf(B), "v2", B_NOW, clockOf)).toEqual([
		"  v2 · round started 13:41 · 35 min so far",
		"    quick look · 7 conversations · 7 replays · 56 judgments · won 6 of 7 so far · not a verdict yet · 13:43–13:49",
		"    wave 1 · 3 conversations (hotel, nurse, it) · 24 replays · 192 judgments · won 3 of 3 so far · not a verdict yet · 13:49–14:06",
		"    wave 2 · 2 conversations (hotel, nurse) · 16 replays · 72 of 128 judgments · judging · since 14:06",
		"    wave 3 · 2 conversations (it, hotel) · waiting",
	]);
	expect(roundShowLinesOf(roundViewOf(E), "v2", B_NOW, clockOf)).toEqual([
		"  v2 · round started 13:41 · 8 min",
		"    quick look · 7 conversations · 7 replays · 56 judgments · won 5 of 7 so far · not a verdict yet · 13:43–13:49",
		"    waves 1–3 · 7 conversations · not replayed yet · a later try continues from the quick look",
	]);
	expect(roundShowLinesOf(roundViewOf(D), "v2", B_NOW, clockOf).at(-1)).toBe(
		"    --full: no early stop; better was out of reach after wave 1",
	);
});
