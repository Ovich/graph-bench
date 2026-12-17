// What waits for the human's word in an experiment, each named: what `wait '@exp'` waits for and `show '@exp'` names, the
// same things the page marks. A keep under `at-end` stops no send, yet it waits for them all the same.
import { type CalibrationSet, waitingOf } from "@graph-bench/contracts";
import type { ExperimentRecord } from "../records";
import { goldenSetOf, isApproved } from "../records/golden-records";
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
	const labelling = labellingOf(context, experiment);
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
		...(labelling
			? [`labelling ${labelling.pairs.length} pairs on the Calibration page`]
			: []),
		...goldenWaits(context),
	];
}

/** Golden samples stored but not approved as they are: they wait for the person's ok in the chat (golden-set). */
function goldenWaits(context: ExperimentContext): string[] {
	const folder = context.records.project?.recordsFolder;
	const set = folder ? goldenSetOf(folder) : undefined;
	return set?.samples.length && !isApproved(set)
		? [`${set.samples.length} golden samples wait for the person's ok`]
		: [];
}

/** The person's calibration draw not labelled whole: it waits for them (criterion-verdicts#D4). */
export const labellingOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): CalibrationSet | undefined =>
	openDrawOf(context.records.calibrations.of(experiment.id));

/** The draw being labelled: the newest not labelled whole, unless a skip came after it (criterion-verdicts#D8). */
export function openDrawOf(
	all: readonly (CalibrationSet | { kind: "skip"; n: number })[],
): CalibrationSet | undefined {
	const lastSkip = all.findLast(({ kind }) => kind === "skip")?.n ?? 0;
	return all.findLast(
		(each): each is CalibrationSet =>
			each.kind !== "skip" &&
			each.n > lastSkip &&
			each.pairs.some((pair) =>
				each.criteria.some((criterion) => !pair.labels[criterion]),
			),
	);
}
