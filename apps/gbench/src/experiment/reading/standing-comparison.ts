// Which comparison says what a version came to: the newest on the questions in force. A further wave's holds every answer of
// those before it, so it takes their place from the start and fills as its own come in; one on changed questions begins
// from nothing, so the last one judged stands until it is judged too (runs-cases-waves#D4). Read from the records alone: no judge file is read here.

import { aloneRowsOf, CompareReading, pairRowsOf } from "../../compare/reading";
import type {
	ComparisonRecord,
	ExperimentRecord,
	RecordsReader,
} from "../../records/reader";
import { rubricsOf } from "./rubric-history";
import { judgingTimedOf, replaysTimedOf } from "./stage-times";
import { wavesOf } from "./waves";

/** How many of its judge files answers are still to come of: not answered whole, nor given up. */
export const filesLeftOf = (
	records: RecordsReader,
	comparison: ComparisonRecord,
): number => {
	const unanswered = CompareReading.judgeFilesOf(records, comparison).filter(
		({ items, answered }) => answered < items,
	);
	if (!unanswered.length) return 0;
	const handed = CompareReading.handedIn(records);
	const now = Date.now();
	return unanswered.filter(
		({ path }) => !CompareReading.isGivenUp(path, handed, now),
	).length;
};

/** Whether nothing more is coming in: each of its judge files answered, or given up, read then on the answers there are. */
export const isJudged = (
	records: RecordsReader,
	comparison: ComparisonRecord,
): boolean => filesLeftOf(records, comparison) === 0;

/** The questions its judges are still to answer, by pair, or by the replay left alone, `<pair>\n<question>`; none once each
 * file is answered or given up. */
export const stillToJudge = (
	records: RecordsReader,
	comparison: ComparisonRecord,
): ReadonlySet<string> =>
	new Set(
		isJudged(records, comparison)
			? []
			: [
					...pairRowsOf(records, comparison),
					...aloneRowsOf(records, comparison),
				].flatMap(({ id, readings }) =>
					readings.flatMap((each) =>
						each.pending ? [`${id}\n${each.reading}`] : [],
					),
				),
	);

/** Those that say something of the two: the judged ones, and one being judged that carries on the last of them. */
const saying = (
	records: RecordsReader,
	its: readonly ComparisonRecord[],
): ComparisonRecord[] => {
	const judged = its.filter((each) => isJudged(records, each));
	return its.filter(
		(each) =>
			judged.includes(each) ||
			judged.findLast(({ n }) => n < each.n)?.setup.rubric ===
				each.setup.rubric,
	);
};

type InExperiment = Pick<ExperimentRecord, "n" | "setup">;

const underQuestionsInForce = (
	its: readonly ComparisonRecord[],
	{ setup }: InExperiment,
): ComparisonRecord | undefined =>
	its.findLast((each) => each.setup.rubric === rubricsOf(setup).length) ??
	its.at(-1);

/** Every comparison of two versions on the cases worked on, whatever the rubric it was judged on. */
export const workedOnBy = (
	records: RecordsReader,
	{ n }: InExperiment,
	a: string,
	b: string,
): ComparisonRecord[] =>
	records.comparisons
		.of(n)
		.filter(
			({ setup }) => setup.a === a && setup.b === b && !setup.isConfirming,
		);

/** Two versions' newest comparison on the cases worked on, judged or not: under the questions in force, else the last asked. */
export const newestComparisonOf = (
	records: RecordsReader,
	experiment: InExperiment,
	a: string,
	b: string,
): ComparisonRecord | undefined =>
	underQuestionsInForce(workedOnBy(records, experiment, a, b), experiment);

/** The one that says what the version came to; the newest, where none is judged yet. */
export function comparisonOf(
	records: RecordsReader,
	experiment: InExperiment,
	a: string,
	b: string,
): ComparisonRecord | undefined {
	const its = workedOnBy(records, experiment, a, b);
	const said = saying(records, its);
	return underQuestionsInForce(said.length ? said : its, experiment);
}

/** What the judges are at again on a rubric changed since the result was judged: the result stands in the list until this is
 * judged; the version opened is read here, so that what is being asked is seen as it is answered. */
export function judgedAnewIn(
	records: RecordsReader,
	experiment: InExperiment,
	a: string,
	b: string,
): ComparisonRecord | undefined {
	const newest = newestComparisonOf(records, experiment, a, b);
	const standing = comparisonOf(records, experiment, a, b);
	return newest && standing && standing.setup.rubric < newest.setup.rubric
		? newest
		: undefined;
}

/** The two versions compared, on the cases worked on or on those that confirm: a wave each, those of one are alike. */
const ofTheSame = ({ setup }: ComparisonRecord): string =>
	[setup.a, setup.b, setup.isConfirming === true].join("\n");

/**
 * The comparisons a reader is shown, each with those it took on: the newest of two versions judged or not, one left unjudged
 * under questions changed again stays out.
 */
export function comparisonsShown(
	records: RecordsReader,
	comparisons: readonly ComparisonRecord[],
): { comparison: ComparisonRecord; tookOn: number[] }[] {
	const standing = new Set(
		[...Map.groupBy(comparisons, ofTheSame).values()].flatMap((alike) => {
			const said = saying(records, alike);
			return alike.filter(
				(each) =>
					said.includes(each) ||
					!said.some(({ n }) => n < each.n) ||
					!alike.some(({ n }) => n > each.n),
			);
		}),
	);
	const shown = CompareReading.notOutgrown(
		comparisons.filter((each) => standing.has(each)),
	);
	const shownAlike = Map.groupBy(shown, ofTheSame);
	const tookOnBy = Map.groupBy(
		comparisons.filter((each) => !shown.includes(each)),
		(gone) => shownAlike.get(ofTheSame(gone))?.find(({ n }) => n > gone.n),
	);
	return shown.map((comparison) => ({
		comparison,
		tookOn: (tookOnBy.get(comparison) ?? []).map(({ n }) => n),
	}));
}

/** When the work a comparison came of began, its last wave's first replay, and when its last judgment was in. */
export function comparisonTimesOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	comparison: ComparisonRecord,
): { startedAt: string; judgedAt?: string } {
	const { at, setup } = comparison;
	const waves = setup.isConfirming
		? (experiment.setup.asked?.[setup.b]?.confirm ?? [])
		: wavesOf(experiment.setup, setup.b);
	const lastWaveAt = waves.findLast((wave) => wave.at <= at)?.at;
	const ofItsWave = lastWaveAt
		? replaysTimedOf(
				records,
				{ opened: lastWaveAt },
				[...new Set(setup.pairs.flatMap(({ a, b }) => [a, b]))].map(
					(sampleId) => ({ sampleId }),
				),
			).startedAt
		: undefined;
	const lastIn = judgingTimedOf(records, [comparison]).doneAt.at(-1);
	return {
		startedAt: ofItsWave === undefined ? at : new Date(ofItsWave).toISOString(),
		...(isJudged(records, comparison)
			? {
					judgedAt: lastIn === undefined ? at : new Date(lastIn).toISOString(),
				}
			: {}),
	};
}

/** The comparison that confirms a version under the questions in force, when it was drawn. */
export function confirmingOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
): ComparisonRecord | undefined {
	const rubric = rubricsOf(experiment.setup).length;
	return records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) =>
				setup.b === version && setup.isConfirming && setup.rubric === rubric,
		);
}
