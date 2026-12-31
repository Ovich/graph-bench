// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the cases that confirm a version,
// and at each judging again of the same samples. The fewest cases follow.

import { CONFIDENCE } from "@graph-bench/contracts";
import { CasesReading } from "../../cases/reading";
import type {
	ComparisonRecord,
	ComparisonSetup,
	DrawnPair,
	RecordsReader,
} from "../../records/reader";
import type { Asked } from "../comparison-for";
import { drawnPairs } from "./drawn-pairs";
import { isByJudge } from "./judges-answers";

type BarAsked = Pick<
	Asked,
	"experiment" | "isConfirming" | "a" | "b" | "samples"
> & {
	/** The cases read, by name. */
	cases: readonly string[];
};

type Bar = Pick<
	ComparisonSetup,
	"confidence" | "tried" | "look" | "lookedIn" | "judging" | "rubric"
>;

type ReadForBar = Pick<RecordsReader, "comparisons" | "cases">;

/** The looks any experiment took at one of these recorded inputs to confirm a version. */
export function looksBefore(
	records: ReadForBar,
	{ experiment, cases }: Pick<BarAsked, "experiment" | "cases">,
) {
	const inputIn = (n: number) => (name: string) => {
		const found = records.cases.get(n, name);
		return found ? CasesReading.inputOf(found) : name;
	};
	const inputs = new Set(cases.map(inputIn(experiment.n)));
	return records.comparisons.confirming().filter(
		({ setup }) =>
			// the original against itself looks at no version
			!setup.selfCheck &&
			[...new Set(setup.pairs.map((pair) => pair.case))].some((name) =>
				inputs.has(inputIn(setup.experiment)(name)),
			),
	);
}

/**
 * The comparisons of the same versions that gave these cases a chance already: those whose judges read one of these
 * samples, by a criterion of this one, under this rubric; one that a later one holds whole, cases or replays added, was
 * judged no second time.
 */
function judgingsBefore(
	records: ReadForBar,
	{ experiment, a, b, samples }: BarAsked,
) {
	if (a === b) return [];
	const read = new Set(samples.b.map(({ id }) => id));
	const byJudges = experiment.criteria
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.name);
	const drawn = records.comparisons.of(experiment.n).filter(
		({ n, setup }) =>
			setup.a === a &&
			setup.b === b &&
			!setup.isConfirming &&
			// T49: one judged before whole reads, asked again, gave them no chance that counts
			setup.wholeReads === true &&
			setup.rubric === experiment.rubric &&
			setup.criteria.some((each) => byJudges.includes(each.name)) &&
			setup.pairs.some((pair) => read.has(pair.b)) &&
			records.comparisons.judgements(n).some(isByJudge),
	);
	// the pairs there are now are those one drawn already holds, until the replays still to come are in
	const now = drawnPairs(samples.a, samples.b, false);
	const pairs = drawn.map(({ setup }) => setup.pairs);
	return drawn.filter(
		(_, at) =>
			!isHeldBy(now, pairs[at]) &&
			!pairs.slice(at + 1).some((later) => isGrownTo(later, pairs[at])),
	);
}

type Sides = Pick<DrawnPair, "a" | "b">;

const isHeldBy = (later: readonly Sides[], before: readonly Sides[] = []) => {
	const there = new Set(later.map(({ a, b }) => `${a}\n${b}`));
	return before.every(({ a, b }) => there.has(`${a}\n${b}`));
};

/** The same pairs, beside others: the answers there were stand, so nothing was judged again. */
const isGrownTo = (later: readonly Sides[], before: readonly Sides[] = []) =>
	later.length > before.length && isHeldBy(later, before);

/** The comparisons but those a later one took on, with more cases or replays: that one says all they said. */
export const notOutgrown = (
	comparisons: readonly ComparisonRecord[],
): ComparisonRecord[] =>
	comparisons.filter(
		({ n, setup }) =>
			!comparisons.some(
				(later) =>
					later.n > n &&
					later.setup.a === setup.a &&
					later.setup.b === setup.b &&
					later.setup.isConfirming === setup.isConfirming &&
					later.setup.rubric === setup.rubric &&
					isGrownTo(later.setup.pairs, setup.pairs),
			),
	);

/** `n`: the comparison drawn, its own number never an earlier look of itself. */
export function verdictBarOf(
	records: ReadForBar,
	asked: BarAsked,
	n: number,
): Bar {
	const { experiment } = asked;
	const isConfirming = asked.isConfirming && asked.a !== asked.b;
	const tried = experiment.versions.filter((each) => !each.original).length;
	const drawnNow = drawnPairs(asked.samples.a, asked.samples.b, false);
	const earlier = (
		isConfirming
			? looksBefore(records, asked).filter(
					({ setup }) =>
						setup.rubric !== experiment.rubric ||
						!isGrownTo(drawnNow, setup.pairs),
				)
			: judgingsBefore(records, asked)
	).filter((each) => each.n !== n);
	const confidence = 1 - (1 - CONFIDENCE) / 2 ** earlier.length;
	const lookedIn = [
		...new Set(earlier.map(({ setup }) => setup.experiment)),
	].filter((each) => each !== experiment.n);
	return {
		confidence,
		tried,
		rubric: experiment.rubric,
		...(isConfirming ? { look: earlier.length + 1 } : {}),
		...(isConfirming && lookedIn.length ? { lookedIn } : {}),
		...(!isConfirming && earlier.length ? { judging: earlier.length + 1 } : {}),
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried: number): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
