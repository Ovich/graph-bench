// What the next versions are compared with (the compare spec §1): the original, until a confirmed keep or `--against`
// names another. The latest of them holds; go on never sets it.
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";
import type { ExperimentRecord, VerdictRecord } from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import { ORIGINAL, versionsOf } from "./experiment-versions";

/** The decisions of the agent or the person that hold on a version, oldest first. */
const heldOn = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): VerdictRecord[] => {
	const variants = new Set(
		versionsOf(context, experiment)
			.get(key)
			?.variants.map((variant) => variant.name),
	);
	return context.records.verdicts
		.of(experiment.id)
		.filter(
			(each) =>
				each.by === "agent" &&
				each.state === "held" &&
				each.kind !== "ask" &&
				variants.has(each.variant),
		)
		.sort((x, y) => (x.at < y.at ? -1 : 1));
};

/** Its keep, while no later decision took it back. */
const keepOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): VerdictRecord | undefined => {
	const held = heldOn(context, experiment, key);
	const keep = held.findLast((each) => each.kind === "keep");
	return held.some((each) => each.kind === "drop" && keep && each.at > keep.at)
		? undefined
		: keep;
};

export function referenceOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentComparisons["reference"] {
	const set = [
		...[...versionsOf(context, experiment).keys()].flatMap((version) => {
			const keep = keepOf(context, experiment, version);
			return keep ? [{ version, by: "keep" as const, at: keep.at }] : [];
		}),
		...context.records.experimentEvents.of(experiment.id).flatMap((event) =>
			event.kind === "against"
				? [
						{
							version: event.text ?? ORIGINAL,
							by: "against" as const,
							at: event.at,
						},
					]
				: [],
		),
	];
	return set.reduce<ExperimentComparisons["reference"]>(
		(latest, each) => (each.at >= (latest.at ?? "") ? each : latest),
		{ version: ORIGINAL, by: "start" },
	);
}

/** The comparison a version was kept on: the answers it read chose the version, and carry its luck. */
export const keptOnOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): number | undefined => {
	const keep = keepOf(context, experiment, key);
	return keep?.restsOn?.on === "comparison" ? keep.restsOn.n : undefined;
};
