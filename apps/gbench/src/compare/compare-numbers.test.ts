// The numbers of a comparison, criterion by criterion (criterion-verdicts#D1, D3): on cases worked out by hand, then on the
// judges' answers of the proof, whose grade results another program worked out before this one was written.
import { expect, test } from "bun:test";
import {
	type CriterionEvidence,
	type Side,
	sharePercent,
} from "@graph-bench/contracts";
import {
	criterionEvidence,
	evidenceLine,
	foundOnTargets,
	intervalOf,
	type JudgedPair,
	numbersOf,
} from "./compare-numbers";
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
	...(better ? { picks: { clarity: better, voice: better } } : {}),
	words: { a: 10, b: 10 },
	isEqual: false,
	grades: { a: { clarity: 6, voice: 6 }, b: { clarity: 6, voice: 6 } },
	answers: `pair ${made++}`,
	...more,
});
const of = (
	pairs: JudgedPair[],
	kind: "full" | "look" | "selfCheck" = "full",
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
	expect(numbers.evidence[0]?.winRate).toBe(0.5);
	expect(numbers.cases).toBe(2);
	expect(numbers.pairs).toEqual({ noPick: 0 });
	expect(numbers.answersEach).toBeUndefined();
	expect(of([...cases("ab"), ...cases("ab")]).answersEach).toBe(2);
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

const unread = { grades: undefined, isEqual: true, better: "tie" as const };

test("two equal replies are no difference in the grades too; an empty one is in none, and the grades say their cases", () => {
	const won = [...Array(7)].map((_, at) => graded(at, [8, 8], [6, 6]));
	const equal = [...Array(14)].map((_, at) => pair(`e${at}`, "tie", unread));
	const numbers = of([...won, ...equal]);
	// 7 cases at +2 and 14 at 0: two thirds of a point, not two
	expect(numbers.grades).toMatchObject({ cases: 21, a: 8, b: 6, clear: true });
	expect(numbers.grades?.value).toBeCloseTo(2 / 3, 10);
	const empty = [...Array(8)].map((_, at) =>
		pair(`m${at}`, "a", { grades: undefined }),
	);
	expect(of([...won, ...empty])).toMatchObject({
		cases: 15,
		grades: { cases: 7, value: 2 },
	});
});

test("a criterion is certain only where 6 cases differ", () => {
	const two = of([
		graded(1, [8, 8], [4, 4]),
		graded(2, [8, 8], [4, 4]),
		...[...Array(4)].map((_, at) => graded(at + 3, [7, 7], [7, 7])),
	]);
	expect(two.criteria.every(({ clear }) => !clear)).toBe(true);
	const same = of([graded(1, [8, 8], [4, 4]), graded(2, [8, 8], [4, 4])]);
	// no spread at all between two cases: still not certain
	expect(same.criteria[0]).toMatchObject({ low: 4, high: 4, clear: false });
});

test("a share is a whole percent, and never stands on a limit it does not reach", () => {
	const said = (...shares: number[]) => shares.map(sharePercent);
	expect(said(0, 0.23, 0.5, 0.723, 1)).toEqual(["0", "23", "50", "72", "100"]);
	// even, nothing and everything: from either side
	expect(said(0.504, 0.496, 0.002, 0.997)).toEqual(["51", "49", "1", "99"]);
	// a look leans from 60 and to 40: one short of it is moved away, one past it may round onto it
	expect(said(0.595, 0.5996, 0.6, 0.604)).toEqual(["59", "59", "60", "60"]);
	expect(said(0.403, 0.4004, 0.4, 0.396)).toEqual(["41", "41", "40", "40"]);
	// three fifths, summed a hair short
	expect(sharePercent(0.6 - 1e-12)).toBe("60");
});

const clarity = (numbers: { evidence: CriterionEvidence[] }) =>
	numbers.evidence.find((each) => each.criterion === "clarity");

test("a case counts once on a criterion, a tie as half; wins, ties and losses are cases", () => {
	const numbers = of([
		pair("one", "a"),
		pair("one", "a"),
		pair("one", "a"),
		...cases("btt"),
	]);
	expect(clarity(numbers)).toMatchObject({
		wins: 1,
		ties: 2,
		losses: 1,
		cases: 4,
		winRate: 0.5,
	});
});

test("the win rate's 95 % CI is over the cases: 0.9, spread 0.31623, t 2.262 for 9 degrees", () => {
	const won = clarity(of(cases("aaaaaaaaab")));
	expect(won?.winRate).toBeCloseTo(0.9, 10);
	expect(won?.ci95[0]).toBeCloseTo(0.9 - (2.262 * 0.316228) / Math.sqrt(10), 5);
	expect(won?.ci95[1]).toBe(1);
	const lost = clarity(of(cases("bbbbbbbbba")));
	expect((won?.ci95[0] ?? 0) + (lost?.ci95[1] ?? 0)).toBeCloseTo(1, 10);
});

test("every case won: the interval's far end is 0.025 to the power 1/cases, not certainty", () => {
	expect(clarity(of(cases("aaaaaa")))?.ci95).toEqual([0.025 ** (1 / 6), 1]);
});

test("each criterion has its own evidence, picked per criterion: no overall pick", () => {
	const split = [...Array(8)].map((_, at) =>
		pair(`c${at}`, undefined, { picks: { clarity: "a", voice: "b" } }),
	);
	const numbers = of(split);
	expect(
		numbers.evidence.map(({ criterion, wins, losses }) => [
			criterion,
			wins,
			losses,
		]),
	).toEqual([
		["clarity", 8, 0],
		["voice", 0, 8],
	]);
	expect(numbers).not.toHaveProperty("verdict");
	expect(numbers).not.toHaveProperty("share");
	expect(numbers.evidenceLine).toBe(
		"better on clarity 100 % (63–100) · worse on voice 0 % (0–37)",
	);
});

test("a pick of before reads from the grades, criterion by criterion; a single grader's from its own grades", () => {
	const old = [...Array(6)].map((_, at) =>
		pair(`o${at}`, undefined, {
			grades: { a: { clarity: 8, voice: 5 }, b: { clarity: 6, voice: 5 } },
			ownGrades: { a: { tone: 2 }, b: { tone: 4 } },
		}),
	);
	const evidence = criterionEvidence(old, {
		criteria: [
			{ name: "clarity" },
			{ name: "voice" },
			{ name: "tone", own: true },
		],
	});
	expect(
		evidence.map(({ criterion, grader, wins, ties, losses }) => [
			criterion,
			grader,
			wins,
			ties,
			losses,
		]),
	).toEqual([
		["clarity", "pairwise", 6, 0, 0],
		["voice", "pairwise", 0, 6, 0],
		["tone", "single", 0, 0, 6],
	]);
	expect(evidence.every(({ trust }) => trust === "not calibrated")).toBe(true);
	expect(
		criterionEvidence(
			old,
			{ criteria: [{ name: "clarity" }] },
			{ clarity: "not trusted" },
		)[0]?.trust,
	).toBe("not trusted");
});

test("a guardrail is breached when its cases go down clearly more often than up; nothing read, not checked", () => {
	const down = [...Array(6)].map((_, at) =>
		pair(`d${at}`, undefined, { picks: { clarity: "a", voice: "b" } }),
	);
	const evidence = criterionEvidence(down, {
		criteria: [{ name: "clarity" }, { name: "voice", guardrail: true }],
		checks: [{ name: "years", guardrail: true }],
	});
	expect(evidence.map(({ guardrail }) => guardrail)).toEqual([
		undefined,
		"breached",
		"not checked",
	]);
	expect(evidenceLine(evidence)).toContain("guardrail breached on voice");
	const held = criterionEvidence(cases("aaaaaa"), {
		criteria: [{ name: "clarity", guardrail: true }],
	});
	expect(evidenceLine(held)).toBe(
		"better on clarity 100 % (54–100) · guardrails held",
	);
});

test("the targets lead the line, whatever they say; no overall pick is said", () => {
	const numbers = numbersOf(
		[...Array(8)].map((_, at) =>
			pair(`c${at}`, undefined, {
				picks: { clarity: "a", voice: at % 2 ? "a" : "b" },
			}),
		),
		{ kind: "full", criteria: CRITERIA, isShort: false, targets: ["voice"] },
	);
	expect(numbers?.evidenceLine).toBe(
		"same on voice · better on clarity 100 % (63–100)",
	);
	expect(numbers?.evidenceLine).not.toMatch(/winner|improved|inconclusive/i);
	expect(evidenceLine(numbers?.evidence ?? [])).toBe(
		"better on clarity 100 % (63–100) · same on voice",
	);
});

test("the gate's standing reads the targets alone: better only when every target is, never without targets", () => {
	const { evidence } = of(cases("aaaaaaaa"));
	expect(foundOnTargets("full", { evidence }, ["clarity"])).toBe("better");
	expect(foundOnTargets("full", { evidence }, [])).toBe("not certain");
	expect(foundOnTargets("look", { evidence }, ["clarity"])).toBe(
		"leans better",
	);
	expect(foundOnTargets("full", of(cases("bbbbbbbb")), ["voice"])).toBe(
		"worse",
	);
});

test("a pair no judge read is in no number; more than 1 in 10 of them is a caveat", () => {
	const few = of([
		...cases("aaaaaaaaa"),
		pair("x", undefined, { grades: undefined }),
	]);
	expect([few.pairs.noPick, few.cases, few.caveat]).toEqual([1, 9, undefined]);
	const many = of([
		...cases("aaaaaaaa"),
		pair("x", undefined, { grades: undefined }),
		pair("y", undefined, { grades: undefined }),
	]);
	expect(many.caveat).toBe("pairs without a pick");
	expect(of(cases("aaaaaaaa"), "full", true).caveat).toBe("failed sends");
	expect(
		numbersOf([pair("x", undefined, { grades: undefined })], {
			kind: "full",
			criteria: [],
			isShort: false,
		}),
	).toBeUndefined();
});

test("how a judge leans: every pairwise pick on a criterion is a witness, a tie aside", () => {
	const numbers = of([
		pair("1", "b", { first: "a", words: { a: 100, b: 50 } }),
		pair("2", "a", { first: "a", words: { a: 100, b: 50 } }),
		pair("3", "a", { first: "b", words: { a: 7, b: 7 } }),
		pair("4", "tie", { first: "b" }),
	]);
	// two criteria a pair: the second shown won on 1 and 3, on both criteria
	expect(numbers.second).toEqual({ count: 4, of: 6 });
	expect(numbers.longer).toEqual({ count: 2, of: 4 });
});

test("a self-check: the two orders of a pair agree criterion by criterion", () => {
	const numbers = of(
		[
			pair("1", "a", { answers: "x" }),
			pair("1", "a", { answers: "x", first: "b" }),
			pair("2", "a", { answers: "y" }),
			pair("2", undefined, {
				answers: "y",
				first: "b",
				picks: { clarity: "a", voice: "b" },
			}),
		],
		"selfCheck",
	);
	expect(numbers.consistency).toEqual({ count: 3, of: 4 });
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
			isEqual: false,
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

test.each([
	["a20", [0.5, -0.14, 1.14]],
	["a5", [0.55, -0.41, 1.51]],
	["b20", [-0.04, -0.61, 0.52]],
	["b5", [-0.28, -0.94, 0.39]],
] as const)(
	"the proof's %s: its grade difference as the other program found, and evidence on every criterion",
	(part, grades) => {
		const numbers = proofOf(part);
		const { value, low, high } = numbers.grades ?? {
			value: 0,
			low: 0,
			high: 0,
		};
		expect([value, low, high].map((each) => Number(each.toFixed(2)))).toEqual([
			...grades,
		]);
		expect(numbers.evidence.map(({ criterion }) => criterion)).toEqual(FOUR);
		expect(numbers.evidence.every(({ cases }) => cases === numbers.cases)).toBe(
			true,
		);
	},
);

test("the proof's criterion steps, as the other program found", () => {
	const { criteria } = proofOf("a20");
	const specificity = criteria.find(({ name }) => name === "specificity");
	expect(specificity?.value).toBeCloseTo(1.3, 2);
	expect(specificity?.clear).toBe(true);
	expect(criteria.find(({ name }) => name === "voice")?.clear).toBe(false);
});
