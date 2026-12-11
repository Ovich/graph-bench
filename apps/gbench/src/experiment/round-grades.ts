// A try round's grades per grader (exp-reading-3#1253): newest per target, over that round's tries only.
import { type RoundGrades, roundGradeCounts } from "../records";
import type { ExperimentContext, HeldRound } from "./experiment-rounds";

export function roundGradesOf(
	context: ExperimentContext,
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
		context.records.grades.list({ variant: round.variant }),
		tryNs,
	);
}
