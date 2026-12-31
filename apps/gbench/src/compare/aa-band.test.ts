// C3-5: the original's own spread (the A/A noise band) is how far it moves against itself by chance, centred on no change:
// which of its two draws a self-check shows second is arbitrary, so the band is the same either way round and holds 0.
import { expect, test } from "bun:test";
import type { ComparisonSetup, JudgementRecord } from "../records";
import { besideSpread, verdictsOf } from "./reading/verdicts";

const THREADS = 10;

/**
 * The original against itself on one pairwise question, its judges consistent both ways round: on `bWins` of the cases they
 * prefer the draw shown as b, on the rest the one shown as a. `isSwapped`: the same answers, the draws labelled the other way.
 * `pairs`: how many a case has.
 */
function selfCheckOf(bWins: number, { isSwapped = false, pairs = 1 } = {}) {
	const names = Array.from({ length: THREADS }, (_, at) => `c${at}`);
	const file = {
		grader: "pairwise" as const,
		path: "judge/pairwise-holds-more-value-1-1.txt",
		answers: "judge/pairwise-holds-more-value-1-1.jsonl",
		reading: "holds-more-value",
		items: names.flatMap((_, at) =>
			(["a", "b"] as const).map((first) => ({
				id: `i${at}${first}`,
				pair: `p${at}`,
				first,
				handedOutAs: `h${at}${first}`,
			})),
		),
	};
	const setup = {
		experiment: 1,
		a: "original",
		b: "original",
		selfCheck: true,
		rubric: 1,
		confidence: 0.95,
		tried: 0,
		threads: Object.fromEntries(names.map((name) => [name, name])),
		criteria: [
			{
				name: "holds-more-value",
				asks: "Which holds more value?",
				grader: "pairwise",
				nodes: ["reply"],
			},
		],
		folder: "judge",
		pairs: names.flatMap((of, at) =>
			Array.from({ length: pairs }, (_, more) => ({
				id: more ? `p${at}-${more}` : `p${at}`,
				case: of,
				a: `${of}/original/${isSwapped ? 2 : 1}`,
				b: `${of}/original/${isSwapped ? 1 : 2}`,
			})),
		),
		files: [file],
		leftOut: [],
		checksFailed: [],
		readTexts: [],
	} as unknown as ComparisonSetup;
	const judgements: JudgementRecord[] = file.items.map((item) => {
		const prefersDraw2 = Number(item.pair.slice(1)) < bWins;
		const prefersA = prefersDraw2 === isSwapped;
		// the first version's share: 1 when a's output is picked, whichever was shown first
		return {
			from: "pairwise-holds-more-value-1-1.jsonl",
			item: item.id,
			reading: "holds-more-value",
			value: prefersA ? 1 : 0,
		};
	});
	return { setup, verdicts: verdictsOf(setup, judgements) };
}

const casesOf = ({ setup }: ReturnType<typeof selfCheckOf>) =>
	new Set(setup.pairs.map((pair) => pair.case));

/** Its verdict with its band at the width of its own values. */
const drawnOf = (...asked: Parameters<typeof selfCheckOf>) => {
	const itself = selfCheckOf(...asked);
	return besideSpread(
		itself.verdicts,
		itself,
		asked[1]?.pairs ?? 1,
		casesOf(itself),
	);
};

test("C3-5: an original against itself whose second draws won 9 of 10 by chance still has a band around no change", () => {
	const [itself] = drawnOf(9);
	// its own interval sits off zero: the chance mean of an A/A
	expect(itself?.winRate?.low).toBeGreaterThan(0.5);
	const spread = itself?.spread as { low: number; high: number };
	expect(spread.low).toBeLessThan(0.5);
	expect(spread.high).toBeGreaterThan(0.5);
	expect(spread.low + spread.high).toBeCloseTo(1, 9);
	// 0 ± t(9, 95 %)·√((Σd²/(n − 1) + 0.2/n)/n), as a win rate
	expect(spread.high).toBeCloseTo(
		(1 + 2.262 * Math.sqrt((10 / 9 + 0.02) / 10)) / 2,
		3,
	);
});

test("C3-5: the band is never narrower than the A/A interval's half-width on the same values", () => {
	for (const bWins of [0, 2, 5, 7, 9, 10]) {
		const [itself] = drawnOf(bWins);
		const { low, high } = itself?.winRate ?? { low: 0, high: 0 };
		const band = itself?.spread ?? { low: 0, high: 0 };
		expect(band.high - band.low).toBeGreaterThanOrEqual(high - low - 1e-12);
	}
});

test("C3-5: the band is the same whichever draw is labelled second", () => {
	const [one] = drawnOf(9);
	const [other] = drawnOf(9, { isSwapped: true });
	expect(other?.winRate?.high).toBeLessThan(0.5);
	expect(other?.spread?.low).toBeCloseTo(one?.spread?.low as number, 9);
	expect(other?.spread?.high).toBeCloseTo(one?.spread?.high as number, 9);
});

test("runs-cases-waves#D15: a version keeps its word inside that band, which is only drawn beside it", () => {
	const itself = selfCheckOf(9);
	const worse = itself.verdicts.map((each) => ({
		...each,
		standing: "worse" as const,
		winRate: { value: 0.3, low: 0.12, high: 0.48 },
	}));
	const [beside] = besideSpread(worse, itself, 1, casesOf(itself));
	expect(beside).toMatchObject({ standing: "worse" });
	expect(beside?.spread?.low).toBeLessThan(0.3);
});

test("the band is drawn at the width of a result's own replays: √3 narrower at 3 a case against 1 pair, √2 at 10 against 5", () => {
	const halfAt = (replays: number, pairs: number) => {
		const itself = selfCheckOf(5, { pairs });
		const [drawn] = besideSpread(
			itself.verdicts,
			itself,
			replays,
			casesOf(itself),
		);
		const { low = 0, high = 0 } = drawn?.spread ?? {};
		return (high - low) / 2;
	};
	expect(halfAt(1, 1) / halfAt(3, 1)).toBeCloseTo(Math.sqrt(3), 9);
	expect(halfAt(5, 5) / halfAt(10, 5)).toBeCloseTo(Math.sqrt(2), 9);
});

test("a band from two cases, none on one", () => {
	const itself = selfCheckOf(5);
	const countedAs = (threads: number) => ({
		...itself.setup,
		threads: Object.fromEntries(
			Object.keys(itself.setup.threads).map((name, at) => [
				name,
				`t${at % threads}`,
			]),
		),
	});
	const drawnOn = (threads: number) =>
		besideSpread(
			itself.verdicts,
			{ setup: countedAs(threads), verdicts: itself.verdicts },
			3,
			casesOf(itself),
		)[0]?.spread;
	expect(drawnOn(1)).toBeUndefined();
	expect(drawnOn(2)).toBeDefined();
});

test("V1-22: the band comes from the cases read alone, and stands beside a question not judged yet", () => {
	const itself = selfCheckOf(5);
	const unread = itself.verdicts.map(({ winRate: _, ...each }) => ({
		...each,
		standing: "not judged yet" as const,
	}));
	const drawnOn = (cases: number) =>
		besideSpread(
			unread,
			itself,
			1,
			new Set([...casesOf(itself)].slice(0, cases)),
		)[0]?.spread;
	expect(drawnOn(1)).toBeUndefined();
	const [six, all] = [drawnOn(6), drawnOn(10)];
	expect((six?.high ?? 0) - (six?.low ?? 0)).toBeGreaterThan(
		(all?.high ?? 0) - (all?.low ?? 0),
	);
});
