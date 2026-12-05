// An experiment's rounds read from the records (D13, D15): its tries grouped by variant and round, in the order sent,
// and the facts its stops are read from. Never from lab/ (§3): the experiment reads what the lab recorded.
import type {
	ExperimentEventRecord,
	ExperimentRecord,
	Records,
} from "../records";
import type { EventFact, RoundFact, StopFacts } from "./experiment-stops";

export interface ExperimentContext {
	records: Records;
	/** The instance's time, injected so a test can pin it. */
	clock: () => Date;
}

/** A round as the records hold it. */
export interface HeldRound extends RoundFact {
	lab: string;
	kind: "try" | "ask";
	/** Epoch ms its first try was sent. */
	sentMs: number;
	/** Whether any of its tries was priced. */
	priced: boolean;
	/** Its tries (an ask: 1). */
	tries: number;
}

export function roundsOf(context: ExperimentContext, id: number): HeldRound[] {
	const rounds = new Map<string, HeldRound>();
	for (const each of context.records.tries.ofExperiment(id)) {
		const key = `${each.variant}\u0000${each.round}`;
		const held = rounds.get(key);
		if (held) {
			held.cost += each.cost ?? 0;
			held.priced ||= each.cost !== undefined;
			held.tries += 1;
			continue;
		}
		rounds.set(key, {
			variant: each.variant,
			round: each.round,
			lab: context.records.variants.get(each.variant)?.lab ?? each.variant,
			kind: each.kind === "ask" ? "ask" : "try",
			sentMs: each.sentMs ?? 0,
			cost: each.cost ?? 0,
			priced: each.cost !== undefined,
			tries: 1,
		});
	}
	return [...rounds.values()];
}

const eventFactOf = (event: ExperimentEventRecord): EventFact => ({
	kind: event.kind,
	text: event.text ?? "",
	round: event.round ?? 0,
});

/** What the question's other experiments spent, this one aside (D14). */
export function spentBeforeOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number {
	return (
		context.records.experiments.questionSpendOf(experiment.question) -
		context.records.experiments.spendOf(experiment.id)
	);
}

export function stopFactsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): StopFacts {
	return {
		mandate: experiment.mandate,
		rounds: roundsOf(context, experiment.id),
		events: context.records.experimentEvents.of(experiment.id).map(eventFactOf),
		spentBefore: spentBeforeOf(context, experiment),
		keptVariants: new Set(
			context.records.verdicts
				.of(experiment.id)
				.filter(
					(verdict) =>
						verdict.by === "agent" &&
						verdict.kind === "keep" &&
						verdict.state === "held",
				)
				.map((verdict) => verdict.variant),
		),
	};
}
