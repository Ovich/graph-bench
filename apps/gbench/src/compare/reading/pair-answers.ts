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
	ComparisonSetup,
	DrawnPair,
	JudgedSide,
	JudgementRecord,
	RecordsReader,
} from "../../records/reader";
import { pairsRead, withItself } from "./drawn-pairs";
import { answersNameOf } from "./judges-answers";
import { oncePerAnswers } from "./once-per-answers";

/** Where an answer lands: its pair, and its side there (or the pair itself, for a pick). */
interface Landing {
	pair: string;
	side: PairJudgement["side"];
	shownFirst?: JudgedSide;
}

/** Where each answer of the comparison lands, and the pairs every judge's item is on, by its key (`<from>\n<item>`). */
function landingsOf({ pairs, alone = [], files }: ComparisonSetup) {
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
	for (const file of files) {
		const from = answersNameOf(file);
		for (const item of file.items) {
			const key = `${from}\n${item.id}`;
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
function answersOnPairs(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): ReadonlyMap<string, readonly PairJudgement[]> {
	const graderOf = new Map(
		setup.criteria.map(({ name, grader }) => [name, grader]),
	);
	const landings = landingsOf(setup);
	const byPair = new Map<string, PairJudgement[]>();
	for (const each of judgements) {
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

/** Every answer of the comparison, by pair. */
export const answersByPair = oncePerAnswers(answersOnPairs);

interface WithTakenOut {
	counted: ComparisonRecord;
	drawn: ComparisonRecord;
}

/** By the list each was looked for in, which is another as soon as a comparison or the cases change. */
const withTakenOutIn = new WeakMap<
	readonly ComparisonRecord[],
	readonly WithTakenOut[]
>();

/** The comparisons of an experiment with cases taken out of its list since: few, where any, and asked of every one of them. */
function withTakenOut(
	records: Pick<RecordsReader, "comparisons">,
	experiment: number,
): readonly WithTakenOut[] {
	const all = records.comparisons.of(experiment);
	const known = withTakenOutIn.get(all);
	if (known) return known;
	const its = all.flatMap((counted): WithTakenOut[] => {
		const drawn = records.comparisons.drawn(counted.n);
		return drawn && drawn.setup.pairs.length !== counted.setup.pairs.length
			? [{ counted, drawn }]
			: [];
	});
	withTakenOutIn.set(all, its);
	return its;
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
	const names = withTakenOut(records, experiment).flatMap(
		({ counted, drawn }) => {
			const { a, b, pairs } = counted.setup;
			if (b !== version || a === b) return [];
			const left = new Set(pairs.map(({ id }) => id));
			const answered = answersByPair(records, drawn);
			return drawn.setup.pairs.flatMap((pair) =>
				!left.has(pair.id) && answered.has(pair.id) ? [pair.case] : [],
			);
		},
	);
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
	return [...(answersByPair(records, comparison).get(pairId) ?? [])];
}

/** An answer on one side in words: a grade, yes or no, whether a check passes or how much of it is right. */
export function answerWords({ grader, value }: PairJudgement): string {
	if (grader === "single") return String(value);
	const [yes, no] =
		grader === "yes or no" ? ["yes", "no"] : ["passes", "fails"];
	if (value === 1) return yes ?? "";
	return value === 0 ? (no ?? "") : `${Math.round(100 * value)} % right`;
}

/** What stands behind an answer, by who gave it: a check says what it found, a judge its reasoning. */
export const behindWords = (
	{ grader }: Pick<PairJudgement, "grader">,
	why: string,
): string => `${grader === "programmatic" ? "found" : "reasoning"}: ${why}`;

const meanOf = (values: number[]): number | undefined =>
	values.length
		? values.reduce((sum, value) => sum + value, 0) / values.length
		: undefined;

/** A pair's answers on one question summed: each side's mean grade or pass, or the second version's share of the picks. */
export function summedOn(
	on: readonly PairJudgement[],
): Omit<PairReadingSummary, "grader" | "reading"> {
	const sideValues = (side: "a" | "b") =>
		on
			.filter((each) => each.side === side || each.side === "both")
			.map((each) => each.value);
	const picks = on.filter((each) => each.side === "pair");
	const a = meanOf(sideValues("a"));
	const b = meanOf(sideValues("b"));
	const aShare = meanOf(picks.map((each) => each.value));
	return {
		...(a === undefined ? {} : { a }),
		...(b === undefined ? {} : { b }),
		...(aShare === undefined ? {} : { bShare: 1 - aShare }),
		...ordersOf(picks),
	};
}

/** The second version's share of the picks with it shown first and shown second, where both were asked (T146); the two
 * not saying the same: the pair's two judgments disagreed. */
export function ordersOf(
	picks: readonly PairJudgement[],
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
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): ReadonlySet<string> {
	const keyOf = (from: string, item: string) => `${from}\n${item}`;
	const answered = new Set(
		judgements.map(({ from, item }) => keyOf(from, item)),
	);
	const left = setup.files.flatMap((file) => {
		const from = answersNameOf(file);
		return file.items
			.map(({ id }) => keyOf(from, id))
			.filter((key) => !answered.has(key))
			.map((key) => ({ key, reading: file.reading }));
	});
	if (!left.length) return new Set();
	const { byItem } = landingsOf(setup);
	return new Set(
		left.flatMap(({ key, reading }) =>
			(byItem.get(key) ?? []).map(({ pair }) => `${pair}\n${reading}`),
		),
	);
}

/** Its pairs, and its replays left alone, each with its answers summed per reading. */
const rowsOf = oncePerAnswers((setup, judgements) => {
	const { criteria, pairs, alone = [] } = setup;
	const byPair = answersOnPairs(setup, judgements);
	const pending = pendingIn(setup, judgements);
	const rowOf = (pair: DrawnPair): PairRow => {
		const answers = byPair.get(pair.id) ?? [];
		return {
			id: pair.id,
			case: pair.case,
			readings: criteria.map(({ name, grader }) =>
				pending.has(`${pair.id}\n${name}`)
					? { reading: name, grader, pending: true as const }
					: {
							reading: name,
							...summedOn(answers.filter(({ reading }) => reading === name)),
							grader,
						},
			),
		};
	};
	return {
		pairs: pairs.map(rowOf),
		alone: alone.map((each) => rowOf(withItself(each))),
	};
});

/** Every pair of the comparison with its answers summed per reading, in the order of the draw. */
export const pairRowsOf = (
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): readonly PairRow[] => rowsOf(records, comparison).pairs;

/** The same of each replay left alone, by its id: nothing on a question side by side, which has no other to show beside it. */
export const aloneRowsOf = (
	records: Pick<RecordsReader, "comparisons">,
	comparison: ComparisonRecord,
): readonly PairRow[] => rowsOf(records, comparison).alone;
