// The stops `involve` makes due (D4, D15): read from the experiment's rounds and events, never stored. Rounds count
// from the agreement or the last answer to a question, which lifts every due stop. A verdict that waits for the human
// stops too, by `waitingOf`, the one rule the gate, `show` and the page read (ideas-and-judge#1265).
import type {
	ExperimentVerdict,
	InvolveTrigger,
	Mandate,
} from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { ANSWER_HINT, ASK_HINT, decideHint } from "./consts";

/** One round of the experiment, in the order sent: a variant's tries of one `resend`, or one ask. */
export interface RoundFact {
	variant: string;
	round: number;
	/** Dollars its tries cost. */
	cost: number;
}

/** One event, in the order recorded; `round` is how many rounds the experiment had when it was. */
export interface EventFact {
	kind: string;
	text: string;
	round: number;
}

export interface StopFacts {
	mandate: Mandate;
	rounds: readonly RoundFact[];
	events: EventFact[];
	/** What the question's other experiments spent (D14). */
	spentBefore: number;
	/** The verdicts that stop sends until the human answers. */
	waiting: Pick<ExperimentVerdict, "variant" | "kind" | "what">[];
}

const spendOf = (rounds: readonly RoundFact[]): number =>
	rounds.reduce((sum, round) => sum + round.cost, 0);

/** The first round count at which the question's spend reached `share` of the budget, if it did. */
function shareReachedAt(facts: StopFacts, share: number): number | undefined {
	const line = share * facts.mandate.budget;
	let spent = facts.spentBefore;
	if (spent >= line) return 0;
	for (const [index, round] of facts.rounds.entries()) {
		spent += round.cost;
		if (spent >= line) return index + 1;
	}
	return undefined;
}

function triggerStops(
	facts: StopFacts,
	trigger: InvolveTrigger,
	liftRound: number,
	flagsSince: EventFact[],
): string[] {
	switch (trigger.trigger) {
		case "keep":
			// a keep always waits for the yes (D16): no added effect
			return [];
		case "out-of-mandate":
		case "against-good":
			return flagsSince
				.filter((flag) => flag.text.startsWith(`${trigger.trigger}:`))
				.map((flag) => `flagged ${flag.text}`);
		case "budget": {
			const reached = shareReachedAt(facts, trigger.share);
			return reached !== undefined && reached > liftRound
				? [
						`the question's spend reached ${Math.round(trigger.share * 100)}% of its budget`,
					]
				: [];
		}
	}
}

/** A waiting verdict's reason, as the human is told it. */
function waitingReason(verdict: StopFacts["waiting"][number]): string {
	if (verdict.kind === "ask")
		return `v:${verdict.variant} asks: ${verdict.what}`;
	// as the page says it: the decision with a question mark, and who decides
	return `${verdict.kind === "next" ? "continue" : verdict.kind} v:${verdict.variant}? human decides`;
}

/** How each stop due is settled, once each: a verdict by the human's decision, an `ask` by their answer, the rest by a question. */
export function settleHints(facts: StopFacts): string[] {
	const hints = facts.waiting.map((verdict) =>
		verdict.kind === "ask" ? ANSWER_HINT : decideHint(`v:${verdict.variant}`),
	);
	const others = dueStops(facts).length > facts.waiting.length;
	return [...new Set([...hints, ...(others ? [ASK_HINT] : [])])];
}

/** Why the human is waited on now, each reason once; none when the agent may go on. */
export function dueStops(facts: StopFacts): string[] {
	// words the human gave unasked lift nothing here: an `answered` with no `asked` before it
	const liftAt = facts.events.findLastIndex(
		(event, index) =>
			event.kind === "agreed" ||
			(event.kind === "answered" && facts.events[index - 1]?.kind === "asked"),
	);
	if (liftAt < 0) return [];
	const liftRound = facts.events[liftAt]?.round ?? 0;
	const since = facts.events.slice(liftAt + 1);
	const roundsSince = facts.rounds.length - liftRound;
	const mode = facts.mandate.involve;
	const byMode = (): string[] => {
		switch (mode.mode) {
			case "together":
				// the human is waited on once the agent has proposed, not at the send
				return [];
			case "at-end":
				return [];
			case "every rounds":
				return roundsSince >= mode.rounds
					? [`every ${mode.rounds} rounds`]
					: [];
			case "every dollars": {
				const crossed = (spent: number) => Math.floor(spent / mode.dollars);
				return crossed(spendOf(facts.rounds)) >
					crossed(spendOf(facts.rounds.slice(0, liftRound)))
					? [`every ${moneyText(mode.dollars)} spent`]
					: [];
			}
			case "on": {
				const flags = since.filter((event) => event.kind === "flag");
				return mode.triggers.flatMap((trigger) =>
					triggerStops(facts, trigger, liftRound, flags),
				);
			}
		}
	};
	// a question to the human on the experiment, not yet answered: `asked` is its last event
	const question = since.at(-1)?.kind === "asked" ? since.at(-1) : undefined;
	return [
		...byMode(),
		...(question ? [`asked: ${question.text}`] : []),
		...facts.waiting.map(waitingReason),
	];
}
