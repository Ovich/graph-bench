// The grades an experiment counts (exp-reading-3#1253, ideas-and-judge#1265): those filed from its agreement to its end,
// newest per grader, target and check; a trial of the rubric before the agreement is left out.
import type { Mandate, RoundGrades } from "@graph-bench/contracts";
import {
	type ExperimentRecord,
	type GradeRecord,
	roundGradeCounts,
} from "../records";
import type { ExperimentContext, HeldRound } from "./experiment-rounds";

/** A variant's grades the experiment counts; every one, with no experiment. */
export function countedGradesOf(
	context: ExperimentContext,
	experiment: ExperimentRecord | undefined,
	variant: string,
): GradeRecord[] {
	if (!experiment) return context.records.grades.list({ variant });
	if (!experiment.agreedAt) return [];
	return context.records.grades.list({
		variant,
		since: experiment.agreedAt,
		...(experiment.ended ? { until: experiment.ended } : {}),
	});
}

/** Whether a grade backs the main agent's verdict: not its own, and filed blind, by a peer, or by the script a check names. */
const independentIn =
	(mandate: Mandate) =>
	(grade: GradeRecord): boolean => {
		if (grade.by === "agent") return false;
		if (grade.blind || mandate.peers.some((peer) => peer.name === grade.by))
			return true;
		const check = mandate.checks?.find((each) => each.name === grade.check);
		return (
			grade.source !== undefined &&
			(mandate.checks ? check?.by === "script" : grade.check === undefined)
		);
	};

/** A try round's counts per grader and check, over that round's answered tries. */
export function roundGradesOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	round: HeldRound,
): RoundGrades[] {
	if (round.kind === "ask") return [];
	const tryNs = new Set(
		context.records.tries
			.ofVariant(round.variant)
			.filter(
				(each) =>
					each.kind === "try" &&
					each.round === round.round &&
					each.status !== "failed",
			)
			.map((each) => each.n),
	);
	return roundGradeCounts(
		countedGradesOf(context, experiment, round.variant),
		tryNs,
		independentIn(experiment.mandate),
	);
}
