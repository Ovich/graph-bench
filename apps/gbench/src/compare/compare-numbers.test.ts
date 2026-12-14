// The numbers of a comparison: on cases worked out by hand, then on the judges' answers of the proof, whose results another
// program worked out before this one was written.
import { expect, test } from "bun:test";
import type { Side } from "@graph-bench/contracts";
import { intervalOf, type JudgedPair, numbersOf } from "./compare-numbers";
import { PROOF } from "./compare-proof.fixture";

const CRITERIA = ["clarity", "voice"];
let made = 0;
const pair = (
	of: string,
	better: Side | "tie" | undefined,
	more: Partial<JudgedPair> = {},
): JudgedPair => ({
	case: of,
	first: "a",
	...(better ? { better } : {}),
	words: { a: 10, b: 10 },
	answers: `pair ${made++}`,
	...more,
});
const of = (
	pairs: JudgedPair[],
	kind: "full" | "look" | "same" = "full",
	isShort = false,
) => {
	const numbers = numbersOf(pairs, { kind, criteria: CRITERIA, isShort });
	if (!numbers) throw new Error("no numbers");
	return numbers;
};
/** One pair a case, by its letters: a won, b lost, t tied. */
const cases = (letters: string) =>
	[...letters].map((letter, at) =>
		pair(`c${at}`, letter === "t" ? "tie" : (letter as Side)),
	);

test("by hand: 1, 1, 1, 0 has mean 0.75, spread 0.5, and t 3.182 for 3 degrees: ± 0.7955", () => {
	const { value, low, high } = intervalOf([1, 1, 1, 0]);
	expect(value).toBe(0.75);
	expect(low).toBeCloseTo(0.75 - (3.182 * 0.5) / 2, 10);
	expect(high).toBeCloseTo(0.75 + 0.7955, 10);
});

test("a case counts once however many pairs it has", () => {
	const numbers = of([
		pair("one", "a"),
		pair("one", "a"),
		pair("one", "a"),
		pair("two", "b"),
	]);
	expect(numbers.share.value).toBe(0.5);
	expect(numbers.cases).toBe(2);
	expect(numbers.pairs).toEqual({ won: 3, lost: 1, tied: 0, noPick: 0 });
	expect(numbers.answersEach).toBeUndefined();
	expect(of([...cases("ab"), ...cases("ab")]).answersEach).toBe(2);
});

test("a tie is half to each: it pulls towards even and never counts as won", () => {
	const numbers = of(cases("aaaatttt"));
	expect(numbers.share.value).toBe(0.75);
	expect(numbers.uneven).toBe(4);
});

test("better and worse are the same numbers seen from the other side", () => {
	const won = of(cases("aaaaaaaaab"));
	const lost = of(cases("bbbbbbbbba"));
	expect(won.verdict).toBe("better");
	expect(lost.verdict).toBe("worse");
	expect(won.share.value + lost.share.value).toBeCloseTo(1, 10);
	expect(won.share.low + lost.share.high).toBeCloseTo(1, 10);
	// 0.9, spread 0.31623, t 2.262 for 9 degrees
	expect(won.share.low).toBeCloseTo(
		0.9 - (2.262 * 0.316228) / Math.sqrt(10),
		5,
	);
	expect(won.share.high).toBe(1);
});

test("even inside the interval: not certain", () => {
	const numbers = of(cases("aaaaaabbbb"));
	expect(numbers.verdict).toBe("not certain");
	expect(numbers.share.low).toBeLessThan(0.5);
	expect(numbers.share.high).toBeGreaterThan(0.5);
});

test("never certain under 6 cases that are not even", () => {
	expect(of(cases("aaaaa")).verdict).toBe("not certain");
	expect(of(cases("aaaaaa")).verdict).toBe("better");
	expect(of(cases("bbbbbb")).verdict).toBe("worse");
	// 4 won and 17 even: the interval leaves even out, and 4 that agree happen 1 time in 8
	const even = of(cases(`aaaa${"t".repeat(17)}`));
	expect(even.share.low).toBeGreaterThan(0.5);
	expect(even.verdict).toBe("not certain");
});

test("every case won: the interval's far end is 0.025 to the power 1/cases, not certainty", () => {
	expect(of(cases("aaaaaa")).share).toEqual({
		value: 1,
		low: 0.025 ** (1 / 6),
		high: 1,
	});
	expect(0.025 ** (1 / 6)).toBeCloseTo(0.5407, 4);
	expect(of(cases("bbbbbb")).share.high).toBeCloseTo(1 - 0.5407, 4);
});

test("one case: the interval is everything, and all of it is a number", () => {
	const one = of([
		pair("only", "a", {
			grades: { a: { clarity: 8, voice: 8 }, b: { clarity: 4, voice: 4 } },
		}),
		pair("only", "b"),
	]);
	expect(one.share).toEqual({ value: 0.5, low: 0, high: 1 });
	expect(one.grades).toMatchObject({
		value: 4,
		low: -9,
		high: 9,
		clear: false,
	});
	expect(JSON.parse(JSON.stringify(one))).toEqual(one);
});

test("a pair with no pick is in no number; more than 1 in 10 of them: not certain", () => {
	const few = of([...cases("aaaaaaaaa"), pair("x", undefined)]);
	expect(few.pairs.noPick).toBe(1);
	expect(few.cases).toBe(9);
	expect(few.verdict).toBe("better");
	const many = of([
		...cases("aaaaaaaa"),
		pair("x", undefined),
		pair("y", undefined),
	]);
	expect(many.verdict).toBe("not certain");
	expect(
		numbersOf([pair("x", undefined)], {
			kind: "full",
			criteria: [],
			isShort: false,
		}),
	).toBeUndefined();
});

test("a look and a comparison short of answers never say better; same against same neither", () => {
	expect(of(cases("aaaaaaaa"), "look").verdict).toBe("not certain");
	expect(of(cases("aaaaaaaa"), "full", true).verdict).toBe("not certain");
	expect(of(cases("aaaaaaaa"), "same").verdict).toBe("not certain");
});

const graded = (at: number, a: [number, number], b: [number, number]) =>
	pair(`g${at}`, "a", {
		grades: {
			a: { clarity: a[0], voice: a[1] },
			b: { clarity: b[0], voice: b[1] },
		},
	});

test("grades: a reply's is the mean of its criteria; the difference has its interval over the cases", () => {
	const numbers = of([
		graded(1, [8, 6], [6, 6]), // 7 against 6: +1
		graded(2, [8, 8], [5, 7]), // 8 against 6: +2
		graded(3, [9, 9], [6, 6]), // 9 against 6: +3
	]);
	expect(numbers.grades).toMatchObject({ value: 2, a: 8, b: 6 });
	// spread 1, t 4.303 for 2 degrees
	expect(numbers.grades?.low).toBeCloseTo(2 - 4.303 / Math.sqrt(3), 10);
	expect(numbers.grades?.clear).toBe(false);
	const [clarity, voice] = numbers.criteria;
	// clarity +2, +3, +3: spread 0.57735, and t 9.925 at 99 %
	expect(clarity).toMatchObject({ name: "clarity", a: 25 / 3, b: 17 / 3 });
	expect(clarity?.low).toBeCloseTo(
		8 / 3 - (9.925 * 0.5773503) / Math.sqrt(3),
		5,
	);
	expect(voice?.value).toBeCloseTo(4 / 3, 10);
});

test("the grades never change the verdict", () => {
	const numbers = of(
		[..."bbbbbbbb"].map((_, at) => ({
			...graded(at, [10, 10], [2, 2]),
			better: "b" as const,
		})),
	);
	expect(numbers.verdict).toBe("worse");
	expect(numbers.grades?.value).toBe(8);
});

test("length: how often the longer reply wins; the share at similar length only past 60 %", () => {
	const long = { a: 100, b: 50 };
	const alike = { a: 100, b: 95 };
	const some = of([
		pair("1", "a", { words: long }),
		pair("2", "a", { words: long }),
		pair("3", "b", { words: alike }),
		pair("4", "tie", { words: alike }),
		pair("5", "a", { words: { a: 7, b: 7 } }),
	]);
	// the tie and the equal lengths choose between no two lengths
	expect(some.longer).toEqual({ count: 2, of: 3 });
	expect(some.alike).toEqual({ share: 0.5, pairs: 3 });
	const none = of([
		pair("1", "a", { words: long }),
		pair("2", "b", { words: long }),
	]);
	expect(none.alike).toBeUndefined();
});

test("the place: how often the reply shown second wins, a tie aside", () => {
	const numbers = of([
		pair("1", "b", { first: "a" }),
		pair("2", "a", { first: "a" }),
		pair("3", "a", { first: "b" }),
		pair("4", "tie", { first: "b" }),
	]);
	expect(numbers.second).toEqual({ count: 2, of: 3 });
});

test("same against same: the two orders of a pair, and how often they agree", () => {
	const numbers = of(
		[
			pair("1", "a", { answers: "x" }),
			pair("1", "a", { answers: "x", first: "b" }),
			pair("2", "a", { answers: "y" }),
			pair("2", "b", { answers: "y", first: "b" }),
		],
		"same",
	);
	expect(numbers.ordersAgree).toEqual({ count: 1, of: 2 });
	expect(of(cases("ab")).ordersAgree).toBeUndefined();
});

const FOUR = ["clarity", "specificity", "voice", "fidelity"];
const proofOf = (part: keyof typeof PROOF) => {
	const marks = (text = "") =>
		Object.fromEntries(
			FOUR.map((name, at) => [name, text[at] === "X" ? 10 : Number(text[at])]),
		);
	const pairs = PROOF[part].split("\n").map((line): JudgedPair => {
		const [of = "", pick = "", a, b, long, other] = line.split(" ");
		return {
			case: of,
			better: pick[0] === "t" ? "tie" : (pick[0] as Side),
			first: pick[1] as Side,
			grades: { a: marks(a), b: marks(b) },
			words: { a: Number(long), b: Number(other) },
			answers: of,
		};
	});
	const numbers = numbersOf(pairs, {
		kind: "full",
		criteria: FOUR,
		isShort: false,
	});
	if (!numbers) throw new Error("no numbers");
	return numbers;
};
const percents = ({
	value,
	low,
	high,
}: {
	value: number;
	low: number;
	high: number;
}) => [value, low, high].map((each) => Math.round(each * 100));
const points = ({
	value,
	low,
	high,
}: {
	value: number;
	low: number;
	high: number;
}) => [value, low, high].map((each) => Number(each.toFixed(2)));

test.each([
	["a20", "not certain", [64, 45, 82], 14, [0.5, -0.14, 1.14]],
	["a5", "better", [80, 55, 100], 8, [0.55, -0.41, 1.51]],
	["b20", "not certain", [50, 33, 67], 13, [-0.04, -0.61, 0.52]],
	["b5", "not certain", [50, 26, 74], 4, [-0.28, -0.94, 0.39]],
] as const)(
	"the proof's %s: %s, as the other program found",
	(part, verdict, share, uneven, grades) => {
		const numbers = proofOf(part);
		expect(numbers.verdict).toBe(verdict);
		expect(percents(numbers.share)).toEqual([...share]);
		expect(numbers.uneven).toBe(uneven);
		expect(points(numbers.grades as never)).toEqual([...grades]);
	},
);

test("the proof's lengths and places, as the other program found", () => {
	const { longer, second, criteria } = proofOf("a20");
	expect([longer?.count, longer?.of]).toEqual([17, 35]);
	expect([second?.count, second?.of]).toEqual([18, 35]);
	const specificity = criteria.find(({ name }) => name === "specificity");
	expect(specificity?.value).toBeCloseTo(1.3, 2);
	expect(specificity?.clear).toBe(true);
	// at 95 % it would have been clear: 0.03 to 1.62
	expect(criteria.find(({ name }) => name === "voice")?.clear).toBe(false);
});
