// The mandate's gate (node-replay §4): before a round sends anything, the experiment must be started and not paused, the
// person must not owe an answer, and what the round may cost must fit what is left of the budget.
import {
	EXIT,
	type ExitCode,
	type ExperimentState,
} from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { nextLinesOf } from "./experiment-show";

export interface GateRefusal {
	refused: string;
	next: string[];
	exit: ExitCode;
}

/** Whether the experiment may send at all; `undefined` when it may. */
export function sendGate(state: ExperimentState): GateRefusal | undefined {
	const waiting = (refused: string): GateRefusal => ({
		refused,
		next: nextLinesOf(state),
		exit: EXIT.waitingOnHuman,
	});
	switch (state.phase) {
		case "draft":
			return waiting(
				`no agreed mandate: ${state.address} is a draft at step ${state.open}; nothing is sent before the person's yes`,
			);
		case "paused":
			return waiting(
				`${state.address} is paused by the person: nothing is sent until they continue`,
			);
		case "waiting for the human":
			return waiting(
				`${state.address} waits for the person's answer: nothing is sent until it is given`,
			);
		case "ended":
			return {
				refused: `${state.address} ended`,
				next: nextLinesOf(state),
				exit: EXIT.refused,
			};
		case "budget reached":
		case "running":
			return undefined;
	}
}

/** Whether a round estimated at `estimate` fits the budget with what is spent; `undefined` when it does, or costs $0. */
export function budgetGate(
	state: ExperimentState,
	estimate: number,
	lessLine: string,
): GateRefusal | undefined {
	const budget = state.mandate?.budget ?? 0;
	// shakedown 2 NEW-1: a $0 round always goes; a priced one only when it would not exceed what is left
	if (estimate <= 0 || state.spent + estimate <= budget) return undefined;
	return {
		refused: `over budget: est. ${moneyText(estimate)} with ${moneyText(state.spent)} spent passes the ${moneyText(budget)} agreed; nothing sent`,
		next: [
			lessLine,
			"gbench experiment --budget <dollars> --why '<their words>'",
		],
		exit: EXIT.refused,
	};
}
