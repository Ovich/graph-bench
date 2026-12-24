// Which comparison says what a version came to: the last one judged, until the one a new wave or changed questions drew is
// judged too (runs-cases-waves#D4). Read from the records alone: no judge file is read here.
import { Compare } from "../compare";
import type {
	ComparisonRecord,
	ExperimentRecord,
	RecordsReader,
} from "../records";
import { rubricsOf } from "./rubric-history";
import { judgingTimedOf, replaysTimedOf } from "./stage-times";
import { wavesOf } from "./waves";
import { Work } from "./work";

/** Whether nothing more is coming in: each of its judge files answered, or given up, read then on the answers there are. */
export const isJudged = (
	records: RecordsReader,
	comparison: ComparisonRecord,
): boolean =>
	Compare.judgeFilesOf(records, comparison).every(
		({ path, items, answered }) =>
			answered >= items ||
			Compare.isGivenUp(path, Work.handed(records), Date.now()),
	);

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

/** The one that says what the version came to: the newest judged; the newest, where none is yet. */
export function comparisonOf(
	records: RecordsReader,
	experiment: InExperiment,
	a: string,
	b: string,
): ComparisonRecord | undefined {
	const its = workedOnBy(records, experiment, a, b);
	const judged = its.filter((each) => isJudged(records, each));
	return underQuestionsInForce(judged.length ? judged : its, experiment);
}

/** What the judges are at again on a rubric changed since the result was judged: the result stands until this is judged. */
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

const isOfTheSame = ({ setup }: ComparisonRecord, other: ComparisonRecord) =>
	setup.a === other.setup.a &&
	setup.b === other.setup.b &&
	setup.isConfirming === other.setup.isConfirming;

/**
 * The comparisons a reader is shown, each with those it took on: one still being judged stays out while an earlier one of
 * the same two is there.
 */
export function comparisonsShown(
	records: RecordsReader,
	comparisons: readonly ComparisonRecord[],
): { comparison: ComparisonRecord; tookOn: number[] }[] {
	const judged = comparisons.filter((each) => isJudged(records, each));
	const shown = Compare.notOutgrown(
		comparisons.filter(
			(each) =>
				judged.includes(each) ||
				!judged.some(
					(earlier) => earlier.n < each.n && isOfTheSame(earlier, each),
				),
		),
	);
	const replacedBy = (gone: ComparisonRecord) =>
		shown.find((each) => each.n > gone.n && isOfTheSame(each, gone));
	return shown.map((comparison) => ({
		comparison,
		tookOn: comparisons
			.filter(
				(each) => !shown.includes(each) && replacedBy(each) === comparison,
			)
			.map(({ n }) => n),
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
