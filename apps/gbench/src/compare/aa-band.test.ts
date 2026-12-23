// C3-5: the original's own spread (the A/A noise band) is how far it moves against itself by chance, centred on no change:
// which of its two draws a self-check shows second is arbitrary, so the band is the same either way round and holds 0.
import { expect, test } from "bun:test";
import type { ComparisonSetup, JudgementRecord } from "../records";
import { heldToSpread, verdictsOf } from "./verdicts";

const THREADS = 10;

/**
 * The original against itself on one pairwise question, its judges consistent both ways round: on `bWins` of the cases they
 * prefer the draw shown as b, on the rest the one shown as a. `isSwapped`: the same answers, the draws labelled the other way.
 */
function selfCheckOf(bWins: number, isSwapped = false) {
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
		least: 6,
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
		pairs: names.map((of, at) => ({
			id: `p${at}`,
			case: of,
			a: `${of}/original/${isSwapped ? 2 : 1}`,
			b: `${of}/original/${isSwapped ? 1 : 2}`,
		})),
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
	return verdictsOf(setup, judgements);
}

test("C3-5: an original against itself whose second draws won 9 of 10 by chance still has a band around no change", () => {
	const [itself] = selfCheckOf(9);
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
		const [itself] = selfCheckOf(bWins);
		const { low, high } = itself?.winRate ?? { low: 0, high: 0 };
		const band = itself?.spread ?? { low: 0, high: 0 };
		expect(band.high - band.low).toBeGreaterThanOrEqual(high - low - 1e-12);
	}
});

test("C3-5: the band is the same whichever draw is labelled second", () => {
	const [one] = selfCheckOf(9);
	const [other] = selfCheckOf(9, true);
	expect(other?.winRate?.high).toBeLessThan(0.5);
	expect(other?.spread?.low).toBeCloseTo(one?.spread?.low as number, 9);
	expect(other?.spread?.high).toBeCloseTo(one?.spread?.high as number, 9);
});

test("C3-5: a version is held to that band, not to the A/A's chance interval", () => {
	const [itself] = selfCheckOf(9);
	const worse = {
		...(itself as NonNullable<typeof itself>),
		selfCheck: undefined,
		spread: undefined,
		standing: "worse" as const,
		winRate: { value: 0.3, low: 0.12, high: 0.48 },
	};
	const [held] = heldToSpread([worse], [itself as NonNullable<typeof itself>]);
	// 0.3 lies inside 0.14 to 0.86, the original against itself: can't tell, never worse
	expect(held).toMatchObject({
		standing: "no clear difference",
		withinSpread: true,
	});
});
