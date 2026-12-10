// exp-spend: what the question cost in whole-graph runs, beside its labs. A bench run started while an experiment is
// open carries that experiment (`--no-exp` leaves it out; outside runs never do); its cost is computed when read, as
// every run's is. Reported only: the budget gate and the stop modes still count the lab sends alone.
import type { RunSpend } from "@graph-bench/contracts";
import { Cost } from "../cost";
import { moneyText } from "../lib/money-text";
import type { ExperimentContext } from "./experiment-rounds";

/** The question's runs, their priced cost summed, and the runs with a call no price covers. */
export function runSpendOf(
	context: ExperimentContext,
	question: string,
): RunSpend {
	let spent = 0;
	let unpriced = 0;
	const runs = context.records.runs.ofQuestion(question);
	for (const run of runs) {
		const cost = Cost.ofRun(context, run);
		spent += cost.cost ?? 0;
		if (cost.cost === null || cost.notPriced > 0) unpriced += 1;
	}
	return { spent, runs: runs.length, unpriced };
}

/** `labs $x · runs $y (m runs[, k unpriced]) · total $z of $b`: the budget holds the labs alone. */
export function spendLine(
	labsSpent: number,
	runs: RunSpend,
	budget: number,
): string {
	const counted = `${runs.runs} ${runs.runs === 1 ? "run" : "runs"}${runs.unpriced ? `, ${runs.unpriced} unpriced` : ""}`;
	return `labs ${moneyText(labsSpent)} · runs ${moneyText(runs.spent)} (${counted}) · total ${moneyText(labsSpent + runs.spent)} of ${moneyText(budget)}`;
}
