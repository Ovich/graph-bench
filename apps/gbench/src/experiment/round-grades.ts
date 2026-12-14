// The grades an experiment counts (exp-reading-3#1253, ideas-and-judge#1265): those filed from its agreement to its end,
// newest per grader, target and check; a trial of the rubric before the agreement is left out.
import {
	figuresOfTries,
	type Mandate,
	type RoundFigures,
	type RoundGrades,
	type TryGrade,
} from "@graph-bench/contracts";
import { ChatUsage } from "@graph-bench/langgraph";
import { type Reply, replyValueAt } from "../lib/reply-paths";
import {
	type ExperimentRecord,
	type GradeRecord,
	gradesOfTarget,
	roundGradeCounts,
	type TryRecord,
} from "../records";
import type { ExperimentContext, HeldRound } from "./experiment-rounds";

/** What the counted marks are read from: the records alone. */
type RecordsContext = Pick<ExperimentContext, "records">;

/** A variant's grades the experiment counts, or every variant's; every one, with no experiment. */
export function countedGradesOf(
	context: RecordsContext,
	experiment: ExperimentRecord | undefined,
	variant: string | undefined,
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

/** The grades the experiment counts, by variant: one read, then again only those of the variants a write touched. */
export const gradesByVariantOf = (
	context: RecordsContext,
	experiment: ExperimentRecord,
): ReadonlyMap<string, GradeRecord[]> =>
	context.records.broughtForward<ReadonlyMap<string, GradeRecord[]>>(
		`grades ${experiment.id} ${experiment.agreedAt} ${experiment.ended}`,
		() =>
			Map.groupBy(countedGradesOf(context, experiment, undefined), (grade) =>
				"variant" in grade.target ? grade.target.variant : "",
			),
		(held, touched) =>
			new Map([
				...held,
				...[...touched].map(
					(variant) =>
						[variant, countedGradesOf(context, experiment, variant)] as const,
				),
			]),
	);

/** A try round's counts per grader and check, over that round's answered tries. */
export function roundGradesOf(
	experiment: ExperimentRecord,
	round: HeldRound,
	grades: ReadonlyMap<string, GradeRecord[]>,
): RoundGrades[] {
	if (round.kind === "ask") return [];
	return roundGradeCounts(
		grades.get(round.variant) ?? [],
		new Set(
			round.held
				.filter((each) => each.status !== "failed")
				.map((each) => each.n),
		),
		independentIn(experiment.mandate),
	);
}

/** What a try round's tries came to; nothing for an ask. */
export const roundFiguresOf = (
	round: HeldRound,
	grades: GradeRecord[],
): RoundFigures =>
	figuresOfTries(
		round.kind === "ask"
			? []
			: round.held.map((each) => {
					const reply = replyValueAt(each as Reply, "response.text");
					return {
						status: each.status,
						...(each.usage === undefined
							? {}
							: { output: ChatUsage.ofProvider(each.usage).output }),
						...(typeof reply === "string" ? { reply } : {}),
						grades: gradesOfTarget(grades, "try", each.n).map((grade) => ({
							check: grade.check,
							pass: grade.ok,
						})),
					};
				}),
	);
