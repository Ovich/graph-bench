// The gate every send asks before it goes (D5, D12, D14, D15, D35 (5)): one ordered list of checks, the first that
// stops the send answers. Without an open experiment, only the baseline's free tries and asks go.
import {
	EXIT,
	ideaKeyOf,
	isDecided,
	newestIdeaOf,
} from "@graph-bench/contracts";
import { Cost } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import { HELP_LINE, WAIT_LINE } from "./consts";
import {
	type ExperimentContext,
	heldIdeasOf,
	roundsOf,
	stopFactsOf,
} from "./experiment-rounds";
import { selfCheckDue, selfCheckOf, setupNext } from "./experiment-setup";
import { dueStops, settleHints } from "./experiment-stops";
import type { ExperimentVerbContext } from "./experiment-verbs";

/** What a send is, as lab/ decides it (§3): the unchanged baseline within its 3 tries is free. */
export interface GatedSend {
	lab: string;
	variant: string;
	kind: "free" | "counted" | "ask";
	/** The `why` it is sent with; absent for none and for a re-import's own. */
	why?: string;
	/** `editOf` its variant's changes. */
	edit?: string;
	/** The lab's recorded call, unchanged: more than its free tries are counted, so `free` does not say it. */
	baseline?: boolean;
	/** What the sends now in flight under the open experiment may cost, in dollars, by estimate. */
	inFlight?: number;
	/** Its model, when no price is known for it. */
	unpriced?: string;
}

export type GateAnswer =
	| { go: true; experiment?: number }
	| { go: false; exit: 2 | 7; why: string; next: string[] };

const waiting = (why: string, hint: string): GateAnswer => ({
	go: false,
	exit: EXIT.waitingOnHuman,
	why: `waiting for the human: ${why}\n${hint}`,
	next: [WAIT_LINE],
});

const AGREE_HINT =
	"hint: show the human the mandate (gbench show '@exp'); once they agree: gbench experiment --agreed '<their words>'";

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
				exit: EXIT.waitingOnHuman,
				why: "paused by the human: the next send waits for Continue on the page",
				next: [WAIT_LINE],
			}
		: undefined;

const notAgreed: GateCheck = (_context, experiment, send) =>
	experiment.state === "draft" && send.kind === "counted"
		? waiting("the mandate is not agreed", AGREE_HINT)
		: undefined;

const stopDue: GateCheck = (context, experiment, _send, mode) => {
	if (experiment.state !== "agreed") return undefined;
	const facts = stopFactsOf(context, experiment);
	const reasons = dueStops(facts);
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
	return waiting(why, settleHints(facts).join("\n"));
};

/** `together`: while an idea has no decision, only its own cases and baselines go (ideas-and-judge#1265). */
const ideaOpen: GateCheck = (context, experiment, send) => {
	if (
		experiment.state !== "agreed" ||
		experiment.mandate.involve.mode !== "together" ||
		send.baseline
	)
		return undefined;
	const newest = newestIdeaOf(heldIdeasOf(context, experiment).groups);
	if (!newest || isDecided(newest) || ideaKeyOf(send) === newest.key)
		return undefined;
	const variant = newest.rounds.at(-1)?.variant;
	return {
		go: false,
		exit: EXIT.refused,
		why: `no decision yet on ${newest.why ? `"${newest.why}"` : `v:${variant}`}: file it, then the human decides; the same --why adds a case to it`,
		next: [`gbench show v:${variant} --brief`],
	};
};

/** No version before the self-check holds: the baseline and its own draws go. */
/** What the last self-check said, after the gate's words: why it failed or could not be measured, and what to do. */
const selfCheckSaid = (
	last: { n: number; state: string; why?: string } | undefined,
): string =>
	!last
		? ""
		: last.state === "unmeasured"
			? `; compare:${last.n} ${last.why ?? "not measured"}: gbench compare baseline baseline`
			: `; compare:${last.n} failed: ${last.why ?? "revise the rubric with the person's yes, then check again"}`;

const selfCheckFirst: GateCheck = (context, experiment, send) =>
	send.baseline || !selfCheckDue(context as ExperimentVerbContext, experiment)
		? undefined
		: {
				go: false,
				exit: EXIT.refused,
				why: `no version before the self-check holds: the baseline of exp:${experiment.id} drawn, then judged against itself by fresh judges${selfCheckSaid(selfCheckOf(context as ExperimentVerbContext, experiment))}`,
				next: [setupNext(context as ExperimentVerbContext, experiment)],
			};

/** What is left of the budget once the sends in flight are counted, at what they may cost. */
export const leftOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	inFlight = 0,
): number =>
	experiment.mandate.budget -
	context.records.experiments.questionSpendOf(experiment.question) -
	inFlight;

const budgetReached: GateCheck = (context, experiment, { inFlight }) => {
	const { budget } = experiment.mandate;
	const unspent = leftOf(context, experiment);
	if (unspent - (inFlight ?? 0) > 0) return undefined;
	// what is in flight costs less than its estimate as a rule: the experiment is not over
	const isHeld = unspent > 0;
	return {
		go: false,
		exit: EXIT.refused,
		why: `budget ${isHeld ? "held by what is in flight" : "reached"}: labs spent ${moneyText(budget - unspent)} of ${moneyText(budget)}${inFlight ? `, about ${moneyText(inFlight)} in flight` : ""}${isHeld ? ": wait until it is in, then send again" : ""}`,
		next: [isHeld ? "gbench show '@exp'" : "gbench experiment --end"],
	};
};

/** Why a model cannot go under a budget, and what is wrong with the project's own prices when that is why. */
export const noPriceWords = (
	context: ExperimentContext,
	model: string | null,
): string =>
	`no price for ${model ?? "a request that names no model"}${[Cost.unread(context)].flatMap((why) => (why ? [` (${why})`] : [])).join("")}`;

/** A budget holds only what has a price: without one, nothing goes under it. */
const noPrice: GateCheck = (context, { state, mandate }, { unpriced }) =>
	unpriced && state === "agreed"
		? {
				go: false,
				exit: EXIT.refused,
				why: `${noPriceWords(context, unpriced)}: the budget of ${moneyText(mandate.budget)} would stop nothing. Give it in dollars a million tokens, input/output`,
				next: [
					gbenchLine("experiment", "--price", `${unpriced}=<input>/<output>`),
				],
			}
		: undefined;

/** D27's order: paused, not agreed, a due stop, another idea still open, the budget. */
const CHECKS: GateCheck[] = [
	paused,
	notAgreed,
	stopDue,
	selfCheckFirst,
	ideaOpen,
	noPrice,
	budgetReached,
];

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
					why: "no experiment: without one, only the original context's 3 free samples and asks go; a changed send (an edit, or --without) needs an agreed experiment",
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

/** A batch asks for every send before the first one leaves: under `together`, its changed sends are one idea. */
export function gateAll(
	context: ExperimentContext,
	sends: GatedSend[],
	dry = false,
): GateAnswer {
	let answer: GateAnswer = { go: true };
	for (const send of sends) {
		answer = (dry ? check : gate)(context, send);
		if (!answer.go) return answer;
	}
	const ideas = new Set(
		sends.filter((send) => !send.baseline).map((send) => ideaKeyOf(send)),
	);
	const mandate = context.records.experiments.current()?.mandate;
	return ideas.size > 1 && mandate?.involve.mode === "together"
		? {
				go: false,
				exit: EXIT.refused,
				why: `${ideas.size} ideas in one batch: the human decides one at a time; give the batch one --why, or send each idea alone`,
				next: ["gbench resend --help"],
			}
		: answer;
}

/**
 * What stops a batch before its next lab: the experiment it runs under ended, the human's pause or a question they
 * have to answer, the budget with what is in flight and what this lab may cost. The involve counts are not asked: a
 * batch is one act.
 */
export function midway(
	context: ExperimentContext,
	under: number,
	inFlight: number,
	estimate: number,
): { exit: 2 | 7; why: string } | undefined {
	const experiment = context.records.experiments.current();
	if (experiment?.id !== under)
		return { exit: EXIT.refused, why: `exp:${under} ended` };
	if (experiment.paused)
		return { exit: EXIT.waitingOnHuman, why: "paused by the human" };
	if (stopFactsOf(context, experiment).waiting.length)
		return { exit: EXIT.waitingOnHuman, why: "waiting for the human" };
	const left = leftOf(context, experiment, inFlight);
	return estimate > left || left <= 0
		? {
				exit: EXIT.refused,
				why: `${moneyText(Math.max(0, left))} left of the budget of ${moneyText(experiment.mandate.budget)}`,
			}
		: undefined;
}

/** The gate's read-only twin (fixes#D8): the same checks in the same order, nothing written; `next:` lines ask it. */
export function check(context: ExperimentContext, send: GatedSend): GateAnswer {
	return answerOf(context, send, { records: false });
}
