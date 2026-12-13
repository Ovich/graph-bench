// The grades an experiment counts (exp-reading-3#1253, ideas-and-judge#1265): those filed from its agreement to its end,
// newest per grader, target and check; a trial of the rubric before the agreement is left out.
import type { Mandate, RoundGrades, TryGrade } from "@graph-bench/contracts";
import {
	type ExperimentRecord,
	type GradeRecord,
	roundGradeCounts,
	type TryRecord,
} from "../records";
import type { ExperimentContext, HeldRound } from "./experiment-rounds";

/** What the counted marks are read from: the records alone. */
type RecordsContext = Pick<ExperimentContext, "records">;

/** A variant's grades the experiment counts; every one, with no experiment. */
export function countedGradesOf(
	context: RecordsContext,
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

/**
 * The marks on a variant's tries, by try `n`: a try sent under an experiment carries the marks that experiment counts,
 * a try sent under none carries all of them. One read per distinct experiment, however many tries.
 */
export function triesGradesOf(
	context: RecordsContext,
	variant: string,
	tries: Pick<TryRecord, "kind" | "n" | "experiment">[],
): Map<number, TryGrade[]> {
	const counted = new Map<number | undefined, GradeRecord[]>();
	for (const each of tries) {
		if (each.kind !== "try" || counted.has(each.experiment)) continue;
		const experiment =
			each.experiment === undefined
				? undefined
				: context.records.experiments.get(each.experiment);
		counted.set(
			each.experiment,
			each.experiment !== undefined && !experiment
				? []
				: countedGradesOf(context, experiment, variant),
		);
	}
	const marks = new Map<number, TryGrade[]>();
	for (const each of tries) {
		if (each.kind !== "try") continue;
		const held = (counted.get(each.experiment) ?? []).filter(
			(grade) => grade.target.kind === "try" && grade.target.n === each.n,
		);
		if (held.length)
			marks.set(
				each.n,
				held.map((grade) => ({
					by: grade.by,
					...(grade.check ? { check: grade.check } : {}),
					pass: grade.ok,
				})),
			);
	}
	return marks;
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
