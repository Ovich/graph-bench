// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the test cases, at each judging
// again of the same samples, and over the versions tried when no conversation is held back to confirm on. The fewest cases follow.
import {
	CONFIDENCE,
	leastCasesAt,
	tuningConfidence,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { ComparisonRecord, ComparisonSetup, Records } from "../records";
import type { Asked } from "./comparison-for";
import { handedOutIn } from "./hand-outs";
import { answersNameOf, isByJudge } from "./judge-files";

type BarAsked = Pick<Asked, "experiment" | "set" | "a" | "b" | "samples"> & {
	/** The cases read, by name. */
	cases: readonly string[];
};

type Bar = Pick<
	ComparisonSetup,
	"confidence" | "least" | "tried" | "look" | "lookedIn" | "judging" | "rubric"
>;

type ReadForBar = Pick<Records, "comparisons" | "cases">;

/** The looks any experiment took at one of these recorded inputs held back as test cases. */
export function looksBefore(
	records: ReadForBar,
	{ cases }: Pick<BarAsked, "cases">,
) {
	const inputOf = (name: string) => {
		const found = records.cases.get(name);
		return found ? Cases.inputOf(found) : name;
	};
	const inputs = new Set(cases.map(inputOf));
	return records.comparisons
		.onTest()
		.filter(({ setup }) =>
			[...new Set(setup.pairs.map((pair) => pair.case))].some((name) =>
				inputs.has(inputOf(name)),
			),
		);
}

/** The hand-outs of a comparison its judges answered. */
function answeredIn(
	records: ReadForBar,
	{ n, setup }: ComparisonRecord,
): string[] {
	const said = new Set(
		records.comparisons
			.judgements(n)
			.filter(isByJudge)
			.map((each) => `${each.from}\n${each.item}`),
	);
	return setup.files.flatMap((file) =>
		file.items.flatMap((item) =>
			item.handedOutAs && said.has(`${answersNameOf(file)}\n${item.id}`)
				? [item.handedOutAs]
				: [],
		),
	);
}

/**
 * sequential-testing §2.7: a comparison drawn on a round's waves so far whose every answer is carried, into a later one
 * of the same versions or into the one drawn now (`handedOut`), gave no chance of its own: the waves of one round, and a
 * later round that only continues, raise no bar. One stopped and judged again with new answers counts, once.
 */
function isCarriedOn(
	records: ReadForBar,
	comparison: ComparisonRecord,
	later: readonly ComparisonRecord[],
	handedOut: ReadonlySet<string>,
): boolean {
	if (comparison.setup.wave?.complete !== false) return false;
	const handOuts = [
		handedOut,
		...later.map(({ setup }) => handedOutIn(setup.files)),
	];
	return answeredIn(records, comparison).every((each) =>
		handOuts.some((held) => held.has(each)),
	);
}

/**
 * The comparisons of the same versions that gave these cases a chance already: on fresh samples, each try at confirming
 * the version; else those whose judges read one of these samples, by a criterion of this one, under this rubric.
 */
function judgingsBefore(
	records: ReadForBar,
	{ experiment, set, a, b, samples }: BarAsked,
	handedOut: ReadonlySet<string>,
) {
	if (a === b) return [];
	const read = new Set(samples.b.map(({ id }) => id));
	const byJudges = experiment.criteria
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.name);
	const of = records.comparisons
		.of(experiment.n)
		.filter(({ setup }) => setup.a === a && setup.b === b);
	if (set === "fresh") return of.filter(({ setup }) => setup.set === "fresh");
	const isJudgingOf = ({ n, setup }: ComparisonRecord) =>
		!setup.set &&
		// T49: one judged before whole reads, asked again, gave them no chance that counts
		setup.wholeReads === true &&
		setup.rubric === experiment.rubric &&
		setup.criteria.some((each) => byJudges.includes(each.name)) &&
		setup.pairs.some((pair) => read.has(pair.b)) &&
		records.comparisons.judgements(n).some(isByJudge);
	return of.filter(
		(comparison, at) =>
			isJudgingOf(comparison) &&
			!isCarriedOn(records, comparison, of.slice(at + 1), handedOut),
	);
}

/**
 * `n`: the comparison drawn, its own number never an earlier look of itself; `handedOut`: what it hands out, each item's
 * fingerprint, none when it is not drawn yet.
 */
export function verdictBarOf(
	records: ReadForBar,
	asked: BarAsked,
	n: number,
	handedOut: ReadonlySet<string> = new Set(),
): Bar {
	const { experiment, set } = asked;
	const tried = experiment.versions.filter((each) => !each.original).length;
	const isTest = set === "test";
	const earlier = (
		isTest
			? looksBefore(records, asked)
			: judgingsBefore(records, asked, handedOut)
	).filter((each) => each.n !== n);
	const first = isTest
		? CONFIDENCE
		: // questions changed are another try at reading better by chance
			tuningConfidence(
				experiment.cases.test !== undefined,
				tried + experiment.rubric - 1,
			);
	const confidence = 1 - (1 - first) / 2 ** earlier.length;
	const lookedIn = [
		...new Set(earlier.map(({ setup }) => setup.experiment)),
	].filter((each) => each !== experiment.n);
	return {
		confidence,
		least: leastCasesAt(confidence),
		tried,
		rubric: experiment.rubric,
		...(isTest ? { look: earlier.length + 1 } : {}),
		...(isTest && lookedIn.length ? { lookedIn } : {}),
		...(!isTest && earlier.length ? { judging: earlier.length + 1 } : {}),
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried: number): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
