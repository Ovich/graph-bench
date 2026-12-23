// The words of a sequenced round (sequential-testing §3, §4), exact, the same on the CLI and the page.
import { expect, test } from "bun:test";
import {
	budgetLineWordsOf,
	caseLabelFallbackOf,
	confirmationsLeftWordsOf,
	conversationLabelOf,
	decidedStopWordsOf,
	fullPastOutOfReachWordsOf,
	guardVetoWordsOf,
	judgedBeforeWavesWordsOf,
	moreConversationsHintOf,
	notReplayedWordsOf,
	notWonLineOf,
	outOfReachBeforeWordsOf,
	outOfReachTipOf,
	partialQuestionWordsOf,
	quickLookWordsOf,
	recordedOutputShortOf,
	replayUnitsWordsOf,
	roundPlanWordsOf,
	roundSendsWordsOf,
	roundTimeWordsOf,
	roundWavesWordsOf,
	stopHintOf,
	stopWordsOf,
	tooFewJudgedWordsOf,
	tryPlanWordsOf,
	unreachableAtBarWordsOf,
	waveJudgedWordsOf,
	waveNameOf,
	waveSpanOf,
	waveTallyWordsOf,
	wonEveryCaseWordsOf,
} from ".";

test("waves are named: wave 0 the quick look, wave 2 of 3, a span with an en dash", () => {
	expect(waveNameOf(0)).toBe("quick look");
	expect(waveNameOf(1)).toBe("wave 1");
	expect(waveNameOf(2, 3)).toBe("wave 2 of 3");
	expect(waveSpanOf(2, 3)).toBe("waves 2–3");
	expect(waveSpanOf(3, 3)).toBe("wave 3");
});

test("a wave's tally: so far while the round is open; won n of n, else not won, once it closed", () => {
	expect(waveTallyWordsOf({ won: 3, of: 3, roundOpen: true })).toBe(
		"won 3 of 3 so far · not a verdict yet",
	);
	expect(waveTallyWordsOf({ won: 5, of: 7, roundOpen: true })).toBe(
		"won 5 of 7 so far · not a verdict yet",
	);
	expect(waveTallyWordsOf({ won: 1, of: 3, roundOpen: false })).toBe(
		"not won: 2 of 3 judged",
	);
	expect(waveTallyWordsOf({ won: 6, of: 7, roundOpen: false })).toBe(
		"not won: 1 of 7 judged",
	);
	expect(waveTallyWordsOf({ won: 2, of: 2, roundOpen: false })).toBe(
		"won 2 of 2",
	);
});

test("said after each wave", () => {
	const soFar = (won: number, of: number) =>
		waveTallyWordsOf({ won, of, roundOpen: true });
	expect(
		waveJudgedWordsOf({
			version: "v2",
			wave: 0,
			waves: 3,
			tally: soFar(5, 7),
		}),
	).toBe("v2 · quick look · won 5 of 7 so far · not a verdict yet");
	expect(
		waveJudgedWordsOf({
			version: "v2",
			wave: 1,
			waves: 3,
			tally: soFar(3, 3),
		}),
	).toBe("v2 · wave 1 of 3 · won 3 of 3 so far · not a verdict yet");
});

test("the stop line and its hint, for futility and for a breached guard", () => {
	const reached = { afterWave: 1, counted: 3, worked: 7, won: 1 };
	expect(stopWordsOf({ why: "futility", ...reached })).toBe(
		"better out of reach after wave 1 (3 of 7 conversations): stopped for futility · not won: 2 of 3 judged",
	);
	expect(
		stopWordsOf({ why: "guard", guard: "facts-kept-intact", ...reached }),
	).toBe(
		"facts-kept-intact breached after wave 1 whatever the rest gives (3 of 7 conversations): stopped · not won: 2 of 3 judged",
	);
	expect(
		stopWordsOf({ why: "futility", ...reached, afterWave: 0, counted: 7 }),
	).toBe(
		"better out of reach after the quick look (7 of 7 conversations): stopped for futility · not won: 6 of 7 judged",
	);
	expect(stopHintOf({ why: "futility" })).toBe(
		"stopped: better out of reach · commit a new idea, then gbench try",
	);
	expect(stopHintOf({ why: "guard", guard: "facts-kept-intact" })).toBe(
		"stopped: facts-kept-intact breached · commit a new idea, then gbench try",
	);
});

test("out of reach before wave 0, and at the bar", () => {
	expect(outOfReachBeforeWordsOf({ conversations: 7, needed: 8 })).toBe(
		"better out of reach: 7 conversations, a result needs 8",
	);
	expect(unreachableAtBarWordsOf(7)).toBe(
		"better can't be reached with 7 conversations at this bar",
	);
});

test("the out-of-reach tips: the chip's and the stage's", () => {
	expect(outOfReachTipOf({ version: "v2", afterWave: 1, left: 4 })).toEqual({
		tip: "v2 can't beat the original any more: even if the 4 conversations left all went v2's way, the interval's low end would stay at or under 0.",
		stageTip:
			"After wave 1, no completion of the 4 conversations left could make v2 read better.",
	});
	expect(
		outOfReachTipOf({ version: "v1", afterWave: 2, left: 1 }).stageTip,
	).toBe(
		"After wave 2, no completion of the 1 conversation left could make v1 read better.",
	);
});

test("the quick look: its answer, its activity, its chip", () => {
	expect(
		quickLookWordsOf({
			version: "v2",
			replays: 7,
			judgments: 56,
			won: 5,
			of: 7,
		}),
	).toEqual({
		answer:
			"v2 · quick look · 7 replays · 56 judgments · won 5 of 7 so far · not a verdict",
		activity: "v2: quick look · 7 replays · won 5 of 7 so far · not a verdict",
		chip: "quick look · not a verdict",
	});
});

test("not replayed: after a stop, after the quick look", () => {
	expect(
		notReplayedWordsOf({
			version: "v2",
			first: 2,
			last: 3,
			conversations: 4,
			replays: 32,
			judgments: 256,
			after: "stop",
		}),
	).toEqual({
		answer:
			"not replayed: waves 2–3 · 4 conversations · 32 replays and 256 judgments not sent · optional: gbench try v2 --full",
		show: "waves 2–3 · 4 conversations · not replayed yet · a later round can add them, optional: gbench try v2 --full",
	});
	expect(
		notReplayedWordsOf({
			version: "v2",
			first: 1,
			last: 3,
			conversations: 7,
			replays: 56,
			judgments: 448,
			after: "quick look",
		}),
	).toEqual({
		answer:
			"not replayed: waves 1–3 · 56 replays · a later try continues from the quick look",
		show: "waves 1–3 · 7 conversations · not replayed yet · a later try continues from the quick look",
	});
});

test("the deciding wave's tag, --full past a stop, a complete round's waves", () => {
	expect(decidedStopWordsOf({})).toBe("decided the stop");
	expect(decidedStopWordsOf({ continuedFull: true })).toBe(
		"decided the stop · continued with --full",
	);
	expect(fullPastOutOfReachWordsOf(1)).toBe(
		"--full: no early stop; better was out of reach after wave 1",
	);
	expect(roundWavesWordsOf({ lastWave: 3, replays: 63, judgments: 504 })).toBe(
		"waves: quick look, 1–3 judged · 63 replays · 504 judgments",
	);
	expect(roundWavesWordsOf({ lastWave: 1, replays: 9, judgments: 72 })).toBe(
		"waves: quick look, 1 judged · 9 replays · 72 judgments",
	);
});

test("a version judged whole before waves, and a guard breached on a complete round", () => {
	expect(judgedBeforeWavesWordsOf()).toBe("judged before waves");
	expect(guardVetoWordsOf("facts-kept-intact")).toBe(
		"facts-kept-intact breached: finish will refuse; commit a fix, then gbench try",
	);
});

test("too few conversations judged for a result", () => {
	expect(tooFewJudgedWordsOf({ judged: 3, worked: 7, needed: 6 })).toEqual({
		words: "too few conversations · 3 of 7 judged",
		tip: "a result needs 6",
	});
});

test("the round's time: started so far, judged, quick look", () => {
	const clockOf = (iso: string) => iso.slice(11, 16);
	const now = Date.parse("2026-12-23T14:16:00Z");
	expect(
		roundTimeWordsOf({ startedAt: "2026-12-23T13:41:00Z" }, now, clockOf),
	).toBe("started 13:41 · 35 min so far");
	expect(
		roundTimeWordsOf(
			{ startedAt: "2026-12-23T13:41:00Z", endedAt: "2026-12-23T14:32:00Z" },
			now,
			clockOf,
		),
	).toBe("judged 14:32 · 51 min");
	expect(
		roundTimeWordsOf(
			{
				startedAt: "2026-12-23T13:41:00Z",
				endedAt: "2026-12-23T13:49:00Z",
				quick: true,
			},
			now,
			clockOf,
		),
	).toBe("quick look 13:49 · 8 min");
});

test("the budget line: under, near, over, no cap; and its narrow forms", () => {
	expect(budgetLineWordsOf({ spent: 0.38, cap: 5 })).toEqual({
		words: "$0.38 of $5.00",
		narrow: "$0.38",
		state: "under",
	});
	expect(budgetLineWordsOf({ spent: 4.1, cap: 5 })).toEqual({
		words: "$4.10 of $5.00 · near the cap",
		narrow: "$4.10 · near cap",
		state: "near",
	});
	expect(budgetLineWordsOf({ spent: 5.2, cap: 5 })).toEqual({
		words: "$5.20 of $5.00 · over the cap",
		narrow: "$5.20 · over cap",
		state: "over",
	});
	// a $0 cap: nothing paid goes, as gbench budget says of no cap; never "near" it
	expect(budgetLineWordsOf({ spent: 0, cap: 0 })).toEqual({
		words: "$0.00 of $0.00 · nothing paid is sent",
		narrow: "$0.00 · nothing paid",
		state: "near",
	});
	expect(budgetLineWordsOf({ spent: 0.38 })).toEqual({
		words: "no cap set",
		narrow: "$0.38 · no cap",
		state: "no cap",
	});
});

test("a case's label when none is described: its tag, its turn, its input's first 40 characters", () => {
	const input =
		"I have worked as a hotel receptionist for six years and now want to move up";
	expect(caseLabelFallbackOf({ tag: "hotel", turn: 3, input })).toBe(
		'hotel · turn 3 · "I have worked as a hotel receptionist fo…"',
	);
	expect(caseLabelFallbackOf({ turn: 1, input })).toBe(
		'turn 1 · "I have worked as a hotel receptionist fo…"',
	);
	expect(caseLabelFallbackOf({ turn: 2, input: "  short\n input " })).toBe(
		'turn 2 · "short input"',
	);
});

test("a conversation's label: its first case's description, else its tag and turns, else its key", () => {
	expect(
		conversationLabelOf({
			key: "dec20-7a10",
			description: "Hotel receptionist moving to front-office manager",
			tag: "hotel",
			turns: 9,
		}),
	).toBe("Hotel receptionist moving to front-office manager");
	expect(
		conversationLabelOf({ key: "dec20-7a10", tag: "hotel", turns: 9 }),
	).toBe("hotel · 9 turns");
	expect(conversationLabelOf({ key: "dec20-7a10", tag: "it", turns: 1 })).toBe(
		"it · 1 turn",
	);
	expect(conversationLabelOf({ key: "dec20-7a10", turns: 9 })).toBe(
		"dec20-7a10",
	);
});

test("SQ14: the dry run's round lines, exact (§3.2): the waves, the units, what each part sends, the confirmations", () => {
	expect(roundPlanWordsOf([3, 2, 2])).toBe(
		"replays: a quick look (1 case a conversation, once), then 3 waves of 2–3 conversations; a version that can't win stops after the wave that shows it (--full: no early stop)",
	);
	expect(roundPlanWordsOf([3, 3])).toContain(
		"then 2 waves of 3 conversations;",
	);
	expect(roundPlanWordsOf([4])).toContain("then 1 wave of 4 conversations;");
	expect(replayUnitsWordsOf(3)).toBe(
		"1 conversation → several cases → 3 replays each",
	);
	expect(replayUnitsWordsOf(1)).toBe(
		"1 conversation → several cases → 1 replay each",
	);
	expect(
		roundSendsWordsOf({
			quickLook: { replays: 7, judgments: 56, dollars: 0.0154 },
			waves: { replays: 56, judgments: 448, dollars: 0.1232 },
		}),
	).toBe(
		"quick look 7 replays · 56 judgments · ~$0.015; waves up to 56 replays · 448 judgments · ~$0.12",
	);
	expect(confirmationsLeftWordsOf(2)).toBe("confirmations left: 2");
	expect(confirmationsLeftWordsOf(0)).toBe("confirmations left: 0");
	expect(confirmationsLeftWordsOf(undefined)).toBe(
		"none held back: new replays stand in",
	);
});

test("SQ14: show <version> --not-won, one line a case, and the answer when none was lost (§3.1)", () => {
	expect(
		notWonLineOf({
			case: "dec20-7a10-b",
			label: 'hotel · turn 2 · "I\'d like to move up"',
			delta: -0.5,
			lost: 2,
			of: 3,
		}),
	).toBe(
		'dec20-7a10-b · hotel · turn 2 · "I\'d like to move up" · −0.5 · lost 2 of 3',
	);
	expect(notWonLineOf({ case: "r1", delta: 0, lost: 0, of: 3 })).toBe(
		"r1 · 0 · lost 0 of 3",
	);
	expect(wonEveryCaseWordsOf("v2")).toBe("v2 won every case judged");
});

test("SQ5b: try's first line, the plan before anything is sent (§3.3)", () => {
	expect(
		tryPlanWordsOf({
			version: "v2",
			waveSizes: [3, 2, 2],
			replays: 63,
			dollars: 0.1386,
			judgments: 504,
			left: "left $4.62",
		}),
	).toBe(
		"v2 · quick look, then 3 waves of 2–3 conversations · up to 63 replays (~$0.14) and 504 judgments · left $4.62",
	);
	expect(
		tryPlanWordsOf({
			version: "v2",
			waveSizes: [3, 2, 2],
			replays: 7,
			dollars: 0.0154,
			judgments: 56,
			left: "left $4.62",
			isQuick: true,
		}),
	).toBe(
		"v2 · quick look only: 7 replays (~$0.015), 56 judgments · left $4.62",
	);
});

test("SQ5b: a question read on a round's waves so far, never better nor worse (§3.5, §2.6)", () => {
	const winRate = { value: 0.785, low: 0.35, high: 1 };
	expect(
		partialQuestionWordsOf({
			name: "holds-more-value",
			grader: "pairwise",
			winRate,
			n: 7,
			needed: 6,
			worked: 7,
		}),
	).toBe("holds-more-value: +57 (−30 to +100) · not a verdict");
	expect(
		partialQuestionWordsOf({
			name: "holds-more-value",
			grader: "pairwise",
			winRate,
			n: 7,
			needed: 6,
			worked: 7,
			isStopped: true,
		}),
	).toBe("holds-more-value: +57 (−30 to +100) · can't tell");
	expect(
		partialQuestionWordsOf({
			name: "facts-kept-intact",
			grader: "pairwise",
			n: 3,
			needed: 6,
			worked: 7,
		}),
	).toBe("facts-kept-intact: too few conversations · 3 of 7 judged");
	expect(moreConversationsHintOf(4)).toBe(
		"more conversations would settle it: record 4 more",
	);
});

test("a case's recorded output in its label's tip: on one line, cut at a word under 96 characters, with an ellipsis", () => {
	const output =
		"Thank you for writing. The parcel left our shop on Friday and the courier says it reaches you on Monday morning.";
	expect(recordedOutputShortOf(output)).toBe(
		"Thank you for writing. The parcel left our shop on Friday and the courier says it reaches you…",
	);
	expect(recordedOutputShortOf("  it comes\n Monday ")).toBe("it comes Monday");
});
