// Every answer a comparison's judges and checks gave, laid on its pairs (node-replay T11): which pair and side each is on,
// read from the judge files' items, never from the judges' blind ids alone. `show compare:<n>/<pair>` says one pair's in
// lines; the page reads them per pair and summed for the cases list.

import type {
	PairJudgement,
	PairReadingSummary,
	PairRow,
} from "@graph-bench/contracts";
import type {
	ComparisonRecord,
	DrawnPair,
	JudgedSide,
	JudgementRecord,
	RecordsReader,
} from "../../records/reader";
import { pairsRead, withItself } from "./drawn-pairs";
import { answersNameOf } from "./judges-answers";

/** Where an answer lands: its pair, and its side there (or the pair itself, for a pick). */
interface Landing {
	pair: string;
	side: PairJudgement["side"];
	shownFirst?: JudgedSide;
}

/** Where each answer of the comparison lands, and the pairs every judge's item is on, by its key (`<from>\n<item>`). */
function landingsOf(comparison: ComparisonRecord) {
	const { pairs, alone = [], files } = comparison.setup;
	const bySample = new Map<string, Landing[]>();
	const land = (sample: string, landing: Landing) =>
		bySample.set(sample, [...(bySample.get(sample) ?? []), landing]);
	for (const pair of pairs) {
		const isShared = pair.a === pair.b;
		land(pair.a, { pair: pair.id, side: isShared ? "both" : "a" });
		if (!isShared) land(pair.b, { pair: pair.id, side: "b" });
	}
	for (const { sample } of alone) land(sample, { pair: sample, side: "a" });
	const byItem = new Map<string, Landing[]>();
	for (const file of files)
		for (const item of file.items) {
			const key = `${answersNameOf(file)}\n${item.id}`;
			if ("pair" in item)
				byItem.set(key, [
					{ pair: item.pair, side: "pair", shownFirst: item.first },
				]);
			else
				byItem.set(
					key,
					sidesOfSamples(item.samples.flatMap((s) => bySample.get(s) ?? [])),
				);
		}
	const of = (each: JudgementRecord): Landing[] => {
		if (each.from === "settled") return [{ pair: each.item, side: "pair" }];
		if (each.from === "checks") return bySample.get(each.item) ?? [];
		if (each.from === "failed")
			return bySample.get(each.item) ?? [{ pair: each.item, side: "pair" }];
		return byItem.get(`${each.from}\n${each.item}`) ?? [];
	};
	return { of, byItem };
}

/** One reply read for several samples: on a pair where both its samples gave it, it is on both sides. */
function sidesOfSamples(landings: Landing[]): Landing[] {
	const byPair = Map.groupBy(landings, (each) => each.pair);
	return [...byPair].map(([pair, held]) => ({
		pair,
		side: held.length > 1 ? "both" : (held[0]?.side ?? "both"),
	}));
}

/** Every answer of the comparison, by pair: read once for all of them. */
export function answersByPair(
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): Map<string, PairJudgement[]> {
	const graderOf = new Map(
		comparison.setup.criteria.map(({ name, grader }) => [name, grader]),
	);
	const landings = landingsOf(comparison);
	const byPair = new Map<string, PairJudgement[]>();
	for (const each of records.comparisons.judgements(comparison.n)) {
		const grader = graderOf.get(each.reading);
		if (!grader) continue;
		for (const landing of landings.of(each))
			byPair.set(landing.pair, [
				...(byPair.get(landing.pair) ?? []),
				{
					reading: each.reading,
					grader,
					side: landing.side,
					value: each.value,
					...(each.why ? { why: each.why } : {}),
					...(landing.shownFirst ? { shownFirst: landing.shownFirst } : {}),
					...(each.from === "settled" ? { settled: true as const } : {}),
					...(each.from === "failed" ? { failed: true as const } : {}),
				},
			]);
	}
	return byPair;
}

/**
 * The cases a version was judged on whose line was taken out of the experiment's file since, by name, whichever of its
 * comparisons judged them: counted nowhere, and what is left was chosen after a verdict (runs-page, Cases are named).
 */
export function judgedTakenOut(
	records: Pick<RecordsReader, "comparisons">,
	experiment: number,
	version: string,
): string[] {
	const names = records.comparisons.of(experiment).flatMap((listed) => {
		const { a, b, pairs } = listed.setup;
		const drawn = records.comparisons.drawn(listed.n);
		if (b !== version || a === b || !drawn) return [];
		const counted = new Set(pairs.map(({ id }) => id));
		const gone = drawn.setup.pairs.filter(({ id }) => !counted.has(id));
		if (!gone.length) return [];
		const answered = answersByPair(records, drawn);
		return gone.flatMap((pair) => (answered.has(pair.id) ? [pair.case] : []));
	});
	return [...new Set(names)];
}

/** One pair's answers, or those on a replay left alone, by its id, every one; undefined when the comparison has no such pair. */
export function pairAnswersOf(
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
	pairId: string,
): PairJudgement[] | undefined {
	if (!pairsRead(comparison.setup).some((each) => each.id === pairId))
		return undefined;
	return answersByPair(records, comparison).get(pairId) ?? [];
}

const meanOf = (values: number[]): number | undefined =>
	values.length
		? values.reduce((sum, value) => sum + value, 0) / values.length
		: undefined;

/** A pair's answers on one reading summed: each side's mean grade or pass, or the second version's share of the picks. */
function summaryOf(
	reading: string,
	answers: PairJudgement[],
): Omit<PairReadingSummary, "grader"> {
	const on = answers.filter((each) => each.reading === reading);
	const sideValues = (side: "a" | "b") =>
		on
			.filter((each) => each.side === side || each.side === "both")
			.map((each) => each.value);
	const picks = on.filter((each) => each.side === "pair");
	const a = meanOf(sideValues("a"));
	const b = meanOf(sideValues("b"));
	const aShare = meanOf(picks.map((each) => each.value));
	return {
		reading,
		...(a === undefined ? {} : { a }),
		...(b === undefined ? {} : { b }),
		...(aShare === undefined ? {} : { bShare: 1 - aShare }),
		...ordersOf(picks),
	};
}

/** The second version's share of the picks with it shown first and shown second, where both were asked (T146); the two
 * not saying the same: the pair's two judgments disagreed. */
export function ordersOf(
	picks: PairJudgement[],
): Pick<PairReadingSummary, "orders" | "ordersDisagree"> {
	const bShareShown = (first: "a" | "b") => {
		const aShare = meanOf(
			picks
				.filter((each) => each.shownFirst === first)
				.map((each) => each.value),
		);
		return aShare === undefined ? undefined : 1 - aShare;
	};
	const bFirst = bShareShown("b");
	const bSecond = bShareShown("a");
	if (bFirst === undefined || bSecond === undefined) return {};
	return {
		...(bFirst !== bSecond ? { ordersDisagree: true as const } : {}),
		orders: { bFirst, bSecond },
	};
}

/** The questions still with the judges, by pair: `<pair>\n<reading>`. */
function pendingIn(
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): Set<string> {
	const keyOf = (each: { from: string; item: string }) =>
		`${each.from}\n${each.item}`;
	const answered = new Set(
		records.comparisons.judgements(comparison.n).map(keyOf),
	);
	const { byItem } = landingsOf(comparison);
	return new Set(
		comparison.setup.files.flatMap((file) =>
			file.items
				.map(({ id }) => keyOf({ from: answersNameOf(file), item: id }))
				.filter((key) => !answered.has(key))
				.flatMap((key) =>
					(byItem.get(key) ?? []).map(({ pair }) => `${pair}\n${file.reading}`),
				),
		),
	);
}

/** Every pair of the comparison with its answers summed per reading, in the draw's order. */
export const pairRowsOf = (
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): PairRow[] => rowsOn(records, comparison, comparison.setup.pairs);

/** The same of each replay left alone, by its id: nothing on a question side by side, which has no other to show beside it. */
export const aloneRowsOf = (
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): PairRow[] =>
	rowsOn(records, comparison, (comparison.setup.alone ?? []).map(withItself));

function rowsOn(
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
	pairs: readonly DrawnPair[],
): PairRow[] {
	const { criteria } = comparison.setup;
	const byPair = answersByPair(records, comparison);
	const pending = pendingIn(records, comparison);
	return pairs.map((pair) => {
		const answers = byPair.get(pair.id) ?? [];
		return {
			id: pair.id,
			case: pair.case,
			readings: criteria.map(({ name, grader }) =>
				pending.has(`${pair.id}\n${name}`)
					? { reading: name, grader, pending: true as const }
					: { ...summaryOf(name, answers), grader },
			),
		};
	});
}
