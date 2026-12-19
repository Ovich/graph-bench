// The step the person finally sees, later in the graph than the one worked on. Every replay runs on to it, so each of its
// outputs comes from an output of the step worked on. Where nothing that step writes is seen there, improving it may change
// nothing the person sees: told before anything else is paid for, and again until a version has changed it.
import type { ExperimentFile, RubricCriterion } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { plural } from "../lib/plural";
import type { Records, SampleRecord } from "../records";
import {
	type FiledExperiment,
	originalIn,
	samplesOf,
} from "./experiment-state";

/** The final step's name, when it is another than the one worked on. */
export const finalStepOf = ({
	final,
	workOn,
}: Pick<ExperimentFile, "final" | "workOn">): string | undefined =>
	final && final.step !== workOn.step ? final.step : undefined;

/** Every question of a file, those at the final step first. */
export const questionsOf = ({
	better,
	mustNotWorsen,
	atFinal,
}: Pick<
	ExperimentFile,
	"better" | "mustNotWorsen" | "atFinal"
>): RubricCriterion[] => [
	...(atFinal?.better ?? []),
	...(atFinal?.mustNotWorsen ?? []),
	...better,
	...mustNotWorsen,
];

const finalOutput = (sample: SampleRecord, step: string) =>
	sample.nodes.find(({ node }) => node === step);

/** On how many cases a version's replays show the final step given words the step worked on wrote. */
function useOf(samples: readonly SampleRecord[], step: string) {
	const byCase = [...Map.groupBy(samples, (each) => each.caseName).values()];
	const uses = byCase.map((held) =>
		held.map((each) => finalOutput(each, step)?.isUsing),
	);
	return {
		seen: uses.filter((each) => each.includes(true)).length,
		// where it never ran, or what it was given could not be read, nothing is known
		of: uses.filter((each) => each.some((use) => use !== undefined)).length,
	};
}

/**
 * Whether a version changed what the final step gives: its judges say so, words of the step are seen there now, or a case
 * whose output never varied over the original's replays gives another.
 */
function isChangedBy(
	records: Records,
	experiment: FiledExperiment,
	step: string,
	version: string,
	before: ReadonlyMap<string, SampleRecord[]>,
): boolean {
	const samples = samplesOf(records, experiment.n, version);
	if (useOf(samples, step).seen) return true;
	const original = originalIn(records, experiment);
	const isJudgedOtherwise = records.comparisons
		.of(experiment.n)
		.filter(({ setup }) => setup.a === original && setup.b === version)
		.some(({ n }) =>
			Compare.stateOf(records, n)?.verdicts.some(
				({ nodes, standing }) =>
					nodes !== "*" &&
					nodes.includes(step) &&
					(standing === "better" || standing === "worse"),
			),
		);
	if (isJudgedOtherwise) return true;
	const textOf = (sample: SampleRecord) =>
		JSON.stringify(finalOutput(sample, step)?.output);
	return samples.some((sample) => {
		const texts = (before.get(sample.caseName) ?? []).map(textOf);
		return (
			texts.length > 1 &&
			new Set(texts).size === 1 &&
			!sample.failed &&
			textOf(sample) !== texts[0]
		);
	});
}

/** How far what the step worked on writes reaches the final step. */
export interface FinalUse {
	/** `9 of 12 cases where what write_reply writes reaches send_reply`. */
	text: string;
	/** None is, and no version has changed it: what the agent is asked, or said of it already. */
	doubt?: string;
}

export function finalUseOf(
	records: Records,
	experiment: FiledExperiment,
): FinalUse | undefined {
	const { setup } = experiment;
	const { read, path } = setup.file;
	const step = finalStepOf(read);
	if (!step) return undefined;
	const { step: own } = read.workOn;
	const original = samplesOf(
		records,
		experiment.n,
		originalIn(records, experiment),
	).filter(({ through }) => through === step);
	const { seen, of } = useOf(original, step);
	if (!of)
		return original.length
			? {
					text: `${step} ran on none of these cases: nothing improved here is seen there`,
					doubt: "record conversations that come to it",
				}
			: undefined;
	const text = `${seen} of ${plural(of, "case")} where what ${own} writes reaches ${step}`;
	// a program is given the whole state: what it makes of it shows in its output alone
	const isProgram = !original.some(({ calls }) =>
		calls.some((call) => call.step === step),
	);
	if (seen)
		return {
			text: isProgram
				? `${text}, a program: only its output tells what it uses`
				: text,
		};
	const before = Map.groupBy(original, (each) => each.caseName);
	if (
		setup.versions.some(
			(version) =>
				version !== originalIn(records, experiment) &&
				isChangedBy(records, experiment, step, version, before),
		)
	)
		return undefined;
	return {
		text: `${text}, and no version has changed ${step} yet`,
		doubt: read.howItGetsThere
			? `the file says: ${read.howItGetsThere}`
			: `can improving ${own} change what is finally seen? Say how in ${path}, under agent: — how it gets there: <one line>`,
	};
}

export const finalUseLine = ({ text, doubt }: FinalUse): string =>
	[text, doubt].filter(Boolean).join(": ");
