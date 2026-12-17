// What waits for the human's word in an experiment, each named: what `wait '@exp'` waits for and `show '@exp'` names, the
// same things the page marks. A keep under `at-end` stops no send, yet it waits for them all the same.
import { waitingOf } from "@graph-bench/contracts";
import type { ExperimentRecord } from "../records";
import { isKeepInDoubt, lastKept } from "./experiment-confirmation";
import {
	type ExperimentContext,
	heldIdeasOf,
	stopFactsOf,
} from "./experiment-rounds";
import { rubricProposed } from "./experiment-rubric";
import { dueStops } from "./experiment-stops";
import { versionOfVariant } from "./experiment-versions";

export function humanWaitsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] {
	if (experiment.state !== "agreed" || experiment.ended) return [];
	const { groups, facts } = heldIdeasOf(context, experiment);
	const addressOf = (variant: string) =>
		versionOfVariant(context, experiment, variant)?.address ?? `v:${variant}`;
	const verdicts = groups.flatMap((group) => {
		const verdict = waitingOf(group, facts)?.verdict;
		if (!verdict) return [];
		const kind = verdict.kind === "next" ? "continue" : verdict.kind;
		return [
			verdict.kind === "ask"
				? `${addressOf(verdict.variant)} asks: ${verdict.what}`
				: `${kind} ${addressOf(verdict.variant)}? human decides`,
		];
	});
	const kept = isKeepInDoubt(context, experiment)
		? lastKept(context, experiment)
		: undefined;
	const proposal = rubricProposed(experiment);
	const now = context.records.comparisons.calibratingNow();
	const calibrating = context.records.comparisons
		.of(experiment.id)
		.filter((each) => now.includes(each.id));
	// the person's calibration labels: a draw not labelled whole waits for them (criterion-verdicts#D4)
	const labelling = context.records.calibrations
		.of(experiment.id)
		.flatMap((each) =>
			each.kind !== "skip" &&
			each.pairs.some((pair) =>
				each.criteria.some((criterion) => !pair.labels[criterion]),
			)
				? [each]
				: [],
		)
		.at(-1);
	// what the mandate's involvement makes due, the verdicts apart: they are named below
	const due = dueStops({ ...stopFactsOf(context, experiment), waiting: [] });
	return [
		...due,
		...verdicts,
		...(kept
			? [
					`${kept.address} failed confirmation: human needed, keep it or go back`,
				]
			: []),
		...(proposal ? [`a change of the rubric: ${proposal.why}`] : []),
		...calibrating.map((each) => `correcting the judges on compare:${each.id}`),
		...(labelling
			? [`labelling ${labelling.pairs.length} pairs on the Calibration page`]
			: []),
	];
}
