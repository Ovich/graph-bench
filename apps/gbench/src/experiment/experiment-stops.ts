// The stops `involve` makes due (D4, D15): read from the experiment's rounds and events, never stored. Rounds count
// from the agreement or the last answer; an answer lifts every due stop; a keep waits for the person's yes.
import type { InvolveTrigger, Mandate } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";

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
	rounds: RoundFact[];
	events: EventFact[];
	/** What the question's other experiments spent (D14). */
	spentBefore: number;
	/** The variants whose keep holds with the person's yes. */
	keptVariants: Set<string>;
}

const LIFTS = new Set(["agreed", "answered"]);

const spendOf = (rounds: RoundFact[]): number =>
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

/** Why the person is waited on now, each reason once; none when the agent may go on. */
export function dueStops(facts: StopFacts): string[] {
	const liftAt = facts.events.findLastIndex((event) => LIFTS.has(event.kind));
	if (liftAt < 0) return [];
	const liftRound = facts.events[liftAt]?.round ?? 0;
	const since = facts.events.slice(liftAt + 1);
	const roundsSince = facts.rounds.length - liftRound;
	// D16: a keep filed without the yes waits until it holds or an answer is recorded
	const keeps = since
		.filter(
			(event) =>
				event.kind === "stop" &&
				event.text.startsWith("keep v:") &&
				!facts.keptVariants.has(event.text.slice("keep v:".length)),
		)
		.map(
			(event) =>
				`a keep of v:${event.text.slice("keep v:".length)} waits for the person's yes`,
		);
	const mode = facts.mandate.involve;
	const byMode = (): string[] => {
		switch (mode.mode) {
			case "together":
				return roundsSince >= 1 ? ["together: after each round"] : [];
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
	return [...byMode(), ...keeps];
}
