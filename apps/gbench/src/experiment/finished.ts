// What an experiment came to, read from the records alone: a version confirmed or not, on which conversations, by the
// questions in force and by those first asked; or, with no version, what each one showed.
import {
	type ComparisonState,
	type CriterionVerdict,
	standingWordOf,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import {
	type CaseSet,
	Compare,
	type Confirmation,
	confirmationOf,
} from "../compare";
import { plural } from "../lib/plural";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { referenceOf } from "./experiment-state";
import { isFirstAsked, underFirst } from "./first-asked";
import { rubricsOf } from "./rubric-history";
import { comparisonOf, type VersionVerdict, verdictOf } from "./verdict";
import { judgingIn } from "./version-standing";
import { confirmingOn, isGrowing } from "./waves";

export interface Finished extends Confirmation {
	version: string;
	what?: string;
	/** `the 6 conversations held back`. */
	on: string;
	/** There were too few conversations to look at all, and nothing was sent: what it would take. */
	toSettle?: string;
	/** What it was confirmed on, in a word or two: `held back`, `new cases`, `new replays`. */
	label: string;
	/** None was held back: new replays of the cases worked on stand in, which proves less. */
	provesLess: boolean;
	/** On what confirms it, the first questions left out; none when there were too few conversations to look at all. */
	held?: VersionVerdict;
	/** On the cases it was made on. */
	workedOn: VersionVerdict;
	/** The questions first asked, where they say otherwise. */
	first?: Confirmation;
	/** Every comparison of it that reads worse somewhere. */
	worse: string[];
}

export const confirmingSet = ({ setup }: ExperimentRecord): CaseSet =>
	setup.cases.test || isGrowing(setup) ? "test" : "fresh";

/** The comparison that confirms a version under the questions in force, when it was drawn. */
export function confirmingOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): ComparisonRecord | undefined {
	const rubric = rubricsOf(experiment.setup).length;
	const set = confirmingSet(experiment);
	return records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) =>
				setup.b === version && setup.set === set && setup.rubric === rubric,
		);
}

/** What a version is confirmed on, in words. */
function confirmedOn(
	records: Records,
	{ setup }: ExperimentRecord,
	version: string,
): string {
	const names = [...confirmingOn(setup, version).keys()];
	const { threads } = Cases.countedOf(Cases.named(records, names));
	const conversations = plural(threads, "conversation");
	if (isGrowing(setup)) return `${conversations} no version had run on`;
	return setup.cases.test
		? `the ${conversations} held back`
		: `new replays of the same ${conversations}, which proves less`;
}

const labelOf = ({ setup }: ExperimentRecord): string =>
	isGrowing(setup)
		? "new cases"
		: setup.cases.test
			? "held back"
			: "new replays";

const verdictsOf = (records: Records, { n }: ComparisonRecord) =>
	(Compare.stateOf(records, n) as ComparisonState).verdicts;

/** A bad reading of the same replays stands, whatever a later judging of them says. */
function badBefore(
	records: Records,
	{ n, setup }: ComparisonRecord,
): CriterionVerdict[] {
	const read = new Set(setup.pairs.map(({ b }) => b));
	return Compare.notOutgrown(records.comparisons.of(setup.experiment))
		.filter(
			(each) =>
				each.n !== n &&
				each.setup.a === setup.a &&
				each.setup.b === setup.b &&
				each.setup.set === setup.set &&
				each.setup.rubric === setup.rubric &&
				each.setup.pairs.some(({ b }) => read.has(b)),
		)
		.flatMap((each) => verdictsOf(records, each))
		.filter((each) => standingWordOf(each) === "worse");
}

const SET_WORDS = {
	tuning: "the cases worked on",
	test: "the conversations held back",
	fresh: "new replays of the cases worked on",
} as const;

/** `v3 against v2 on the cases worked on: kind`, for each comparison of it that reads worse somewhere; V6-4: versions named,
 * never the comparison's internal id. */
function worseOf(
	records: Records,
	experiment: ExperimentRecord,
	version?: string,
): string[] {
	const rubric = rubricsOf(experiment.setup).length;
	const { cases } = experiment.setup;
	return Compare.notOutgrown(records.comparisons.of(experiment.n))
		.filter(
			({ setup }) =>
				!setup.selfCheck &&
				setup.rubric === rubric &&
				(version === undefined || setup.b === version),
		)
		.flatMap((each) => {
			const worse = verdictsOf(records, each).filter(
				(verdict) =>
					standingWordOf(verdict) === "worse" && !isFirstAsked(verdict.reading),
			);
			const { a, b, set = "tuning" } = each.setup;
			return worse.length
				? [
						`${b} against ${a} on ${set === "test" && !cases.test ? "the cases no version had run on" : SET_WORDS[set]}: ${worse.map(({ reading }) => reading).join(", ")}`,
					]
				: [];
		});
}

/** Why a version could not be looked at, too few conversations being left for it, and what it would take. */
export interface Unsettled {
	why: string;
	toSettle: string;
}

/** What a version came to; `unsettled` when it could not be looked at. */
export function finishedOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	unsettled?: Unsettled,
): Finished | undefined {
	const tried = comparisonOf(
		records,
		experiment,
		referenceOf(records, experiment, version),
		version,
	);
	const workedOn = verdictOf(records, experiment, version);
	const confirming = confirmingOf(records, experiment, version);
	if (!tried || !workedOn || (!confirming && !unsettled)) return undefined;
	const { setup } = experiment;
	const common = {
		version,
		...(workedOn.what ? { what: workedOn.what } : {}),
		on: confirmedOn(records, experiment, version),
		label: labelOf(experiment),
		provesLess: !setup.cases.test && !isGrowing(setup),
		workedOn,
		worse: worseOf(records, experiment, version),
	};
	if (!confirming)
		return { ...common, isConfirmed: false, ...(unsettled as Unsettled) };
	const state = Compare.stateOf(records, confirming.n) as ComparisonState;
	const asked = state.verdicts.filter(({ reading }) => !isFirstAsked(reading));
	const now = confirmationOf(verdictsOf(records, tried), [
		...asked,
		...badBefore(records, confirming).filter(
			({ reading }) => !isFirstAsked(reading),
		),
	]);
	const first = underFirst(setup, state);
	const held = verdictOf(records, experiment, version, confirming);
	// what confirms it may be judged in part: its count beside what it says, as show's stage has it
	const { done, of } = judgingIn(records, [confirming], 0);
	return {
		...common,
		isConfirmed: now.isConfirmed,
		why: `${now.why}${done < of ? ` · ${done} of ${of} judgments` : ""}`,
		...(held
			? {
					held: {
						...held,
						questions: held.questions.filter(({ name }) => !isFirstAsked(name)),
					},
				}
			: {}),
		...(first && first.isConfirmed !== now.isConfirmed ? { first } : {}),
	};
}

/** Every comparison of the experiment that reads worse somewhere. */
export const worseEverywhere = (
	records: Records,
	experiment: ExperimentRecord,
): string[] => worseOf(records, experiment);
