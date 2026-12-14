// An experiment's rounds read from the records (D13, D15): its tries grouped by variant and round, in the order sent,
// and the facts its stops are read from. Never from lab/ (§3): the experiment reads what the lab recorded.
import {
	answersOf,
	editOf,
	type IdeaGroup,
	type IdeaRound,
	ideaGroupsOf,
	type WaitFacts,
	waitFactsOf,
	waitingOf,
} from "@graph-bench/contracts";
import {
	type ExperimentEventRecord,
	type ExperimentRecord,
	isImportedWhy,
	type Records,
	type TryRecord,
} from "../records";
import type { EventFact, RoundFact, StopFacts } from "./experiment-stops";

export interface ExperimentContext {
	records: Records;
	/** The instance's time, injected so a test can pin it. */
	clock: () => Date;
}

/** A round as the records hold it. */
export interface HeldRound extends RoundFact, IdeaRound {
	lab: string;
	/** Epoch ms its first try was sent. */
	sentMs: number;
	/** Whether any of its tries was priced. */
	priced: boolean;
	/** Its tries (an ask: 1). */
	tries: number;
	/** Those not answered yet. */
	sending: number;
	/** Those that got no reply. */
	failed: number;
	/** The tries themselves, a reply only when it is one word. */
	held: TryRecord[];
}

/** What makes a variant a baseline or a case of an idea (ideas-and-judge#1265): a lab's first variant, sent as recorded. */
export function ideaFactsOf(
	context: ExperimentContext,
	name: string,
): Pick<IdeaRound, "variant" | "why" | "baseline" | "edit"> & { lab: string } {
	const variant = context.records.variants.get(name);
	const lab = variant?.lab ?? name;
	const why = variant?.why;
	return {
		variant: name,
		lab,
		...(why && !isImportedWhy(why) ? { why } : {}),
		...(variant && editOf(variant.changes)
			? { edit: editOf(variant.changes) }
			: {}),
		// call-labs#D14: a failed call's lab has no baseline
		...(variant &&
		!variant.parent &&
		name === lab &&
		!context.records.labs.get(lab)?.error
			? { baseline: true }
			: {}),
	};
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
			held.held.push(each);
			if (each.status === "sending") held.sending += 1;
			if (each.status === "failed") held.failed += 1;
			continue;
		}
		rounds.set(key, {
			...ideaFactsOf(context, each.variant),
			round: each.round,
			kind: each.kind === "ask" ? "ask" : "try",
			sentMs: each.sentMs ?? 0,
			at: new Date(each.sentMs ?? 0).toISOString(),
			sending: each.status === "sending" ? 1 : 0,
			failed: each.status === "failed" ? 1 : 0,
			cost: each.cost ?? 0,
			priced: each.cost !== undefined,
			tries: 1,
			held: [each],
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
function spentBeforeOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number {
	return (
		context.records.experiments.questionSpendOf(experiment.question) -
		context.records.experiments.spendOf(experiment.id)
	);
}

/** The experiment's ideas and what their verdicts wait for, from its records. */
export function heldIdeasOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): { groups: IdeaGroup<HeldRound>[]; facts: WaitFacts } {
	const answers = answersOf(context.records.experimentEvents.of(experiment.id));
	const groups = ideaGroupsOf(
		roundsOf(context, experiment.id),
		context.records.verdicts.of(experiment.id),
		answers,
	);
	return {
		groups,
		facts: waitFactsOf(
			experiment.mandate.involve,
			answers,
			groups,
			experiment.ended,
		),
	};
}

/** The idea a variant is a case of, once it has a round. */
export const ideaOfVariant = (
	groups: IdeaGroup<HeldRound>[],
	variant: string,
): IdeaGroup<HeldRound> | undefined =>
	groups.find((group) =>
		group.rounds.some((round) => round.variant === variant),
	);

export function stopFactsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): StopFacts {
	const { groups, facts } = heldIdeasOf(context, experiment);
	return {
		mandate: experiment.mandate,
		rounds: roundsOf(context, experiment.id),
		events: context.records.experimentEvents.of(experiment.id).map(eventFactOf),
		spentBefore: spentBeforeOf(context, experiment),
		waiting: groups.flatMap((group) => {
			const waits = waitingOf(group, facts);
			return waits?.stops ? [waits.verdict] : [];
		}),
	};
}
