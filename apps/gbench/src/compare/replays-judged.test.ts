// runs-cases-waves#D39: judging told in replays, one judged once every question asked of it is answered; and the sum from
// them to the judgments, whose lines add up whatever fell short.
import { expect, test } from "bun:test";
import type { SumLine } from "@graph-bench/contracts";
import type {
	ComparisonRecord,
	ComparisonSetup,
	JudgeFileRecord,
	RecordsReader,
} from "../records";
import { judgingSumOf, judgmentsIn, replaysJudged } from "./replays-judged";

const TONE = { name: "tone", asks: "Warmer?", grader: "pairwise" as const };
const TRUE = { name: "true", asks: "So?", grader: "yes or no" as const };
const SHORT = { name: "short", asks: "words 1-9", grader: "programmatic" };

/** Replays of one case, `r1`: the original's `a1`…, the version's `b1`…. */
const pairsOf = (count: number) =>
	Array.from({ length: count }, (_, at) => ({
		id: `p${at + 1}`,
		case: "r1",
		a: `a${at + 1}`,
		b: `b${at + 1}`,
	}));

const toneFile = (
	name: string,
	pairs: string[],
	more: Partial<JudgeFileRecord> = {},
): JudgeFileRecord =>
	({
		grader: "pairwise",
		path: `${name}.txt`,
		answers: `${name}.jsonl`,
		reading: "tone",
		items: pairs.map((pair) => ({ id: `${name}-${pair}`, pair, first: "a" })),
		...more,
	}) as JudgeFileRecord;

const trueFile = (
	name: string,
	outputs: Record<string, string[]>,
	more: Partial<JudgeFileRecord> = {},
): JudgeFileRecord =>
	({
		grader: "single",
		isYesOrNo: true,
		path: `${name}.txt`,
		answers: `${name}.jsonl`,
		reading: "true",
		items: Object.entries(outputs).map(([id, samples]) => ({ id, samples })),
		...more,
	}) as JudgeFileRecord;

/** A comparison, the answers in, and how often each file was handed out. */
function judging(
	setup: Partial<ComparisonSetup>,
	{
		unanswered = [],
		atDraw = [],
		handed = {},
	}: {
		unanswered?: string[];
		atDraw?: { from: string; item: string; reading: string }[];
		handed?: Record<string, number>;
	} = {},
) {
	const comparison = {
		n: 1,
		setup: {
			selfCheck: false,
			criteria: [TONE, TRUE, SHORT],
			leftOut: [],
			files: [],
			pairs: [],
			...setup,
		},
	} as unknown as ComparisonRecord;
	const judgements = [
		...atDraw,
		...comparison.setup.files.flatMap(({ answers, reading, items }) =>
			items
				.filter(({ id }) => !unanswered.includes(id))
				.map(({ id }) => ({ from: answers, item: id, reading })),
		),
	];
	const records = {
		comparisons: { judgements: () => judgements },
		meta: {
			get: () =>
				JSON.stringify(
					Object.entries(handed).map(([path, times]) => [
						path,
						{ at: 1, times },
					]),
				),
		},
	} as unknown as RecordsReader;
	const sum = judgingSumOf(records, comparison) ?? [];
	return {
		sum,
		lines: sum.map(({ says, count }) => `${count} ${says}`),
		judged: replaysJudged(records, comparison).map(({ isJudged }) => isJudged),
		answers: judgmentsIn(records, comparison),
	};
}

/** The lines worked down as they are printed: what they come to, the total they say, and its parts together. */
const workedDown = (sum: readonly SumLine[]) => {
	let comes = 0;
	let [is, parts] = [0, 0];
	for (const { count, by } of sum)
		if (!by) comes = count;
		else if (by === "times") comes *= count;
		else if (by === "less") comes -= count;
		else if (by === "more") comes += count;
		else if (by === "is") is = count;
		else parts += count;
	return { comes, is, parts };
};
const addsUp = ({ sum, answers }: ReturnType<typeof judging>) =>
	expect(workedDown(sum)).toEqual({
		comes: answers.done,
		is: answers.done,
		parts: answers.done,
	});

test("with ties, identical answers and some carried over, the lines add up to the judgments", () => {
	const told = judging(
		{
			pairs: pairsOf(4),
			files: [
				toneFile("kept", ["p1"], { reused: true }),
				toneFile("kept-turned", ["p1"], { reused: true }),
				toneFile("tone-1", ["p2", "p3"]),
				toneFile("tone-2", ["p2", "p3"]),
				// the original said the same twice; on p4 the version said it too
				trueFile("true-1", {
					same: ["a1", "a2", "a4", "b4"],
					x: ["b1"],
					y: ["b2"],
					z: ["a3"],
					w: ["b3"],
				}),
			],
		},
		{ atDraw: [{ from: "settled", item: "p4", reading: "tone" }] },
	);
	addsUp(told);
	expect(told.lines).toEqual([
		"4 replays judged",
		"2 questions a judge answers",
		"2 each better, worse or same takes 2",
		// p4 side by side both ways, and three of the four that said the same
		"5 same answer twice, judged once",
		"11 judgments",
		"2 carried over",
		"9 new, by 3 judges",
	]);
});

test("a replay is judged once each of its questions is answered; what is in on the others has its own line", () => {
	const files = [
		toneFile("tone-1", ["p1", "p2"]),
		toneFile("tone-2", ["p1", "p2"]),
		trueFile("true-1", { a1: ["a1"], b1: ["b1"], a2: ["a2"], b2: ["b2"] }),
	];
	const none = judging(
		{ pairs: pairsOf(2), files },
		{ unanswered: ["a1", "b1", "a2", "b2"] },
	);
	expect(none.judged).toEqual([false, false]);
	addsUp(none);
	expect(none.lines).toContain("4 on replays not judged whole yet");
	const half = judging({ pairs: pairsOf(2), files }, { unanswered: ["b2"] });
	expect(half.judged).toEqual([true, false]);
	addsUp(half);
	expect(half.lines[0]).toBe("1 replays judged");
	expect(judging({ pairs: pairsOf(2), files }).judged).toEqual([true, true]);
});

test("checks alone are answered from the start, and no judge is asked: no sum", () => {
	const told = judging({ pairs: pairsOf(3), criteria: [SHORT] as never });
	expect(told.judged).toEqual([true, true, true]);
	expect(told.sum).toEqual([]);
});

test("a replay that failed, one with nothing to read, one no judge read whole: each short of two, said for what it is", () => {
	const told = judging(
		{
			pairs: [...pairsOf(3), { id: "p4", case: "r2", a: "a4", b: "b4" }],
			criteria: [TONE] as never,
			files: [toneFile("tone-1", ["p1"]), toneFile("tone-2", ["p1"])],
			leftOut: [{ sample: "a3", reading: "tone", why: "nothing" }],
			unreadWhole: [{ reading: "tone", case: "r2", item: "p-1" }],
		},
		{ atDraw: [{ from: "failed", item: "p2", reading: "tone" }] },
	);
	addsUp(told);
	expect(told.lines.slice(3, 5)).toEqual([
		"2 on replays that failed, no judge asked",
		"2 not read whole by any judge",
	]);
});

test("the original against itself: two replays side by side are read together, one read alone is read twice", () => {
	const told = judging({
		selfCheck: true,
		pairs: [{ id: "p1", case: "r1", a: "o1", b: "o2" }],
		files: [
			toneFile("tone-1", ["p1"]),
			toneFile("tone-2", ["p1"]),
			trueFile("true-1", { one: ["o1"], two: ["o2"] }),
			trueFile("true-1-again", { one: ["o1"], two: ["o2"] }, {
				again: true,
			} as never),
		],
	});
	addsUp(told);
	expect(told.judged).toEqual([true, true]);
	expect(told.lines).toEqual([
		"2 replays judged",
		"2 questions a judge answers",
		"2 each read twice",
		"2 side by side, two of its replays read together",
		"6 judgments",
		"0 carried over",
		"6 new, by 4 judges",
	]);
});

test("three replays of the original: the third, with none to stand beside, is judged by itself, read once, and counted", () => {
	const setup = {
		selfCheck: true as const,
		pairs: [{ id: "p1", case: "r1", a: "o1", b: "o2" }],
		alone: [{ case: "r1", sample: "o3" }],
		files: [
			toneFile("tone-1", ["p1"]),
			toneFile("tone-2", ["p1"]),
			trueFile("true-1", { one: ["o1"], two: ["o2"], three: ["o3"] }),
			trueFile("true-1-again", { one: ["o1"], two: ["o2"] }, {
				again: true,
			} as never),
		],
	};
	expect(judging(setup, { unanswered: ["three"] }).judged).toEqual([
		true,
		true,
		false,
	]);
	const told = judging(setup);
	addsUp(told);
	expect(told.judged).toEqual([true, true, true]);
	expect(told.lines).toEqual([
		"3 replays judged",
		"2 questions a judge answers",
		"2 each read twice",
		"2 side by side, two of its replays read together",
		"1 left over in its case, read once",
		"2 left over in its case, no other beside it",
		"7 judgments",
		"0 carried over",
		"7 new, by 4 judges",
	]);
	// side by side alone, no judge is given it
	const beside = judging({
		...setup,
		criteria: [TONE] as never,
		files: setup.files.slice(0, 2),
	});
	expect(beside.judged).toEqual([true, true]);
	addsUp(beside);
});

test("a file handed to a second judge, or left to a smaller one, took two judges", () => {
	const setup = {
		pairs: pairsOf(1),
		criteria: [TONE] as never,
		files: [
			toneFile("tone-1", ["p1"]),
			toneFile("tone-2", []),
			toneFile("tone-2-smaller-1", ["p1"], { smaller: 1 }),
		],
	};
	expect(judging(setup).lines.at(-1)).toBe("2 new, by 3 judges");
	expect(judging(setup, { handed: { "tone-1.txt": 2 } }).lines.at(-1)).toBe(
		"2 new, by 4 judges",
	);
});
