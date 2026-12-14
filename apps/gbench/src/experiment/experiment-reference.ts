// What the next versions are compared with (the compare spec §1): the original, until a confirmed keep or `--against`
// names another. The latest of them holds; go on never sets it.
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";
import type { ExperimentRecord, VerdictRecord } from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import { ORIGINAL, versionsOf } from "./experiment-versions";

/**
 * A version's keeps that nothing took back, oldest first, one the human has yet to confirm too. The first one's `comparison`
 * is what chose the version: the answers it read carry its luck.
 */
export const keepsOn = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): VerdictRecord[] => {
	const variants = new Set(
		versionsOf(context, experiment)
			.get(key)
			?.variants.map((variant) => variant.name),
	);
	const filed = context.records.verdicts
		.of(experiment.id)
		.filter((each) => each.by === "agent" && variants.has(each.variant))
		.sort((x, y) => (x.at < y.at ? -1 : 1));
	const dropped = filed.findLastIndex(
		(each) => each.kind === "drop" && each.state === "held",
	);
	return filed.slice(dropped + 1).filter(
		(each, at, since) =>
			each.kind === "keep" &&
			// the human decided something else than what was proposed
			(each.state === "held" ||
				!since.slice(at).some((later) => later.proposed === "keep")),
	);
};

export function referenceOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentComparisons["reference"] {
	const set = [
		...[...versionsOf(context, experiment).keys()].flatMap((version) => {
			const keep = keepsOn(context, experiment, version).findLast(
				(each) => each.state === "held",
			);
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
