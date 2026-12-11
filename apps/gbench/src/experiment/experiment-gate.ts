// The gate every send asks before it goes (D5, D12, D14, D15, D35 (5)): one ordered list of checks, the first that
// stops the send answers. Without an open experiment, only the baseline's free tries and asks go.
import { EXIT } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import { ASK_HINT, HELP_LINE, WAIT_LINE } from "./consts";
import {
	type ExperimentContext,
	roundsOf,
	stopFactsOf,
} from "./experiment-rounds";
import { dueStops } from "./experiment-stops";

/** What a send is, as lab/ decides it (§3): the unchanged baseline within its 3 tries is free. */
export interface GatedSend {
	lab: string;
	variant: string;
	kind: "free" | "counted" | "ask";
}

export type GateAnswer =
	| { go: true; experiment?: number }
	| { go: false; exit: 2 | 7; why: string; next: string[] };

const waiting = (why: string, hint: string): GateAnswer => ({
	go: false,
	exit: EXIT.waitingOnPerson,
	why: `waiting on the person: ${why}\n${hint}`,
	next: [WAIT_LINE],
});

const AGREE_HINT =
	"hint: show the person the mandate (gbench show '@exp'); once they agree: gbench experiment --agreed '<their words>'";

/** Whether a check may write: the gate records a stop (G6-D21), its read-only twin never does (D8). */
interface GateMode {
	records: boolean;
}

type GateCheck = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	send: GatedSend,
	mode: GateMode,
) => GateAnswer | undefined;

const paused: GateCheck = (_context, experiment) =>
	experiment.paused
		? {
				go: false,
				exit: EXIT.waitingOnPerson,
				why: "paused by the person: the next send waits for Continue on the page",
				next: [WAIT_LINE],
			}
		: undefined;

const notAgreed: GateCheck = (_context, experiment, send) =>
	experiment.state === "proposed" && send.kind === "counted"
		? waiting("the mandate is not agreed", AGREE_HINT)
		: undefined;

const stopDue: GateCheck = (context, experiment, _send, mode) => {
	if (experiment.state !== "agreed") return undefined;
	const reasons = dueStops(stopFactsOf(context, experiment));
	if (reasons.length === 0) return undefined;
	const why = reasons.join("; ");
	const events = context.records.experimentEvents.of(experiment.id);
	const recorded = events.findLast((event) => event.kind === "stop");
	// D21: a stop is recorded once, when a send first meets it
	if (mode.records && recorded?.text !== why)
		context.records.experimentEvents.add({
			experiment: experiment.id,
			kind: "stop",
			text: why,
			by: "agent",
			round: roundsOf(context, experiment.id).length,
		});
	return waiting(why, ASK_HINT);
};

const budgetReached: GateCheck = (context, experiment) => {
	const spent = context.records.experiments.questionSpendOf(
		experiment.question,
	);
	const budget = experiment.mandate.budget;
	return spent >= budget
		? {
				go: false,
				exit: EXIT.refused,
				why: `budget reached: labs spent ${moneyText(spent)} of ${moneyText(budget)}`,
				next: ["gbench experiment --end"],
			}
		: undefined;
};

/** D27's order: paused, not agreed, a due stop, the budget. */
const CHECKS: GateCheck[] = [paused, notAgreed, stopDue, budgetReached];

function answerOf(
	context: ExperimentContext,
	send: GatedSend,
	mode: GateMode,
): GateAnswer {
	const experiment = context.records.experiments.current();
	if (!experiment)
		return send.kind === "counted"
			? {
					go: false,
					exit: EXIT.refused,
					why: "no experiment: without one, only the baseline's 3 free tries and asks go; a changed send (an edit, or --without) needs an agreed experiment",
					next: [HELP_LINE],
				}
			: { go: true };
	for (const check of CHECKS) {
		const stopped = check(context, experiment, send, mode);
		if (stopped) return stopped;
	}
	return { go: true, experiment: experiment.id };
}

/** The gate a send asks before it goes: the first check that stops it answers, a due stop recorded once (D21). */
export function gate(context: ExperimentContext, send: GatedSend): GateAnswer {
	return answerOf(context, send, { records: true });
}

/** The gate's read-only twin (fixes#D8): the same checks in the same order, nothing written; `next:` lines ask it. */
export function check(context: ExperimentContext, send: GatedSend): GateAnswer {
	return answerOf(context, send, { records: false });
}
