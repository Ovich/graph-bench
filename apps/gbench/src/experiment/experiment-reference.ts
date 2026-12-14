// What the next versions are compared with (the compare spec §1): the original, until a confirmed keep or `--against`
// names another. The latest of them holds; go on never sets it.
import type {
	ExperimentComparisons,
	Finding,
	VersionKey,
} from "@graph-bench/contracts";
import type { ExperimentRecord, VerdictRecord } from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import {
	criteriaOf,
	type HeldVersion,
	ORIGINAL,
	versionsOf,
} from "./experiment-versions";

/** The decisions of the agent or the human that hold on a version, oldest first. */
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

/**
 * Its keep, while no later decision took it back. Its `comparison` is the one it stands on, a human's keep too: the answers
 * that one read carry its luck.
 */
export const keepOf = (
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

/** Every comparison a keep ever stood on: what it read is no new answer for any of them. */
export const keptOnAll = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number[] =>
	context.records.verdicts
		.of(experiment.id)
		.flatMap((each) =>
			each.kind === "keep" && each.state === "held"
				? (each.comparison ?? [])
				: [],
		);

/**
 * Whether new answers bear a keep out: `waiting` until it was compared with the original on them; then what that found.
 * Undefined for a version not kept, for a rubric without a judge, and once the human kept it again knowing it.
 */
export function confirmationOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): "waiting" | { n: number; found: Finding } | undefined {
	const keep = keepOf(context, experiment, key);
	// a rubric that scripts count alone has no judge to bear anything out
	if (!keep || criteriaOf(experiment.mandate).length === 0) return undefined;
	const done = context.records.comparisons
		.of(experiment.id)
		.findLast((each) => each.setup.confirms && each.ended && each.a === key);
	if (!done?.setup.found) return "waiting";
	return keep.restsOn?.on === "human" && keep.at > (done.ended ?? "")
		? undefined
		: { n: done.id, found: done.setup.found };
}

/** The version kept last, whatever was named the one to beat since. */
export const lastKept = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): HeldVersion | undefined =>
	[...versionsOf(context, experiment).values()]
		.flatMap((version) => {
			const keep = keepOf(context, experiment, version.key);
			return keep ? [{ version, at: keep.at }] : [];
		})
		.sort((one, other) => (one.at < other.at ? -1 : 1))
		.at(-1)?.version;
