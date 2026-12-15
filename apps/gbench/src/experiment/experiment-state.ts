// An experiment's state as shown (D35 (4)): read from its stored state, the pause flag, the due stops and the spend.
import type { ExperimentState } from "@graph-bench/contracts";
import { Cost } from "../cost";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { ExperimentRecord } from "../records";
import { type ExperimentContext, stopFactsOf } from "./experiment-rounds";
import { dueStops } from "./experiment-stops";
import { versionOfVariant } from "./experiment-versions";

interface ShownState {
	state: ExperimentState;
	/** Why the human is waited on, when a stop is due; a decision names its request, `v:<variant>`, until it is printed. */
	reasons: string[];
	/** The requests a waiting decision or question was filed on. */
	waiting?: string[];
	/** The question's spend across its experiments (D14). */
	spent: number;
}

export function shownStateOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ShownState {
	const spent = context.records.experiments.questionSpendOf(
		experiment.question,
	);
	if (experiment.state === "ended")
		return { state: "ended", reasons: [], spent };
	if (experiment.paused) return { state: "paused", reasons: [], spent };
	if (experiment.state === "proposed")
		return { state: "proposed", reasons: [], spent };
	const facts = stopFactsOf(context, experiment);
	const reasons = dueStops(facts);
	if (reasons.length)
		return {
			state: "waiting for the human",
			reasons,
			waiting: facts.waiting.map(({ variant }) => variant),
			spent,
		};
	if (spent >= experiment.mandate.budget)
		return { state: "budget reached", reasons: [], spent };
	return { state: "running", reasons: [], spent };
}

/**
 * The reasons as they are printed: a decision or a question named by its version's number, as the page names it. Worked
 * out here, where it is said, not in every read of the state: the versions are no state's to read.
 */
export function namedReasons(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	shown: ShownState,
): ShownState {
	const waiting = shown.waiting ?? [];
	if (!waiting.length) return shown;
	const reasons = shown.reasons.map((reason) =>
		waiting.reduce((said, variant) => {
			const address = versionOfVariant(context, experiment, variant)?.address;
			return address
				? said
						.replaceAll(`v:${variant} `, `${address} `)
						.replaceAll(`v:${variant}?`, `${address}?`)
				: said;
		}, reason),
	);
	return { ...shown, reasons };
}

/** The state in the CLI's words, which speak of the human (D35 (4)). */
export function stateWords(shown: ShownState): string {
	switch (shown.state) {
		case "proposed":
			return "proposed, not agreed";
		case "paused":
			return "paused by the human";
		case "waiting for the human":
			return `waiting for the human: ${shown.reasons.join("; ")}`;
		case "running":
		case "budget reached":
		case "ended":
			return shown.state;
	}
}

export const spendWords = (spent: number, budget: number): string =>
	`samples ${moneyText(spent)} of ${moneyText(budget)} on the question`;

/** `, of which about $0.04 by estimate (2 tries)`: those that failed in a way that was probably billed; else nothing. */
export function estimatedWords(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string {
	const { byEstimate, estimated, unpriced } =
		context.records.experiments.estimatedSpendOf(experiment.question);
	const given = Cost.given(context);
	const typed = given.length ? `; ${given.join(", ")} as given` : "";
	const unknown = unpriced
		? `, and an unknown sum (${plural(unpriced, "answer")} of a model without a price)${typed}`
		: typed;
	return estimated
		? `${unknown}, of which about ${moneyText(byEstimate)} by estimate (${estimated} ${estimated === 1 ? "sample" : "samples"})`
		: unknown;
}

export const experimentAddress = (id: number): string => `exp:${id}`;
