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

/** What a read of versions and rounds needs: no time. */
export type RecordsContext = Pick<ExperimentContext, "records">;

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
	context: RecordsContext,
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

/**
 * Kept over writes, and shared: a write makes the rounds of the variants it touched again, in their place, and no reader
 * changes one. Every send's gate asks for them.
 */
export const roundsOf = (
	context: RecordsContext,
	id: number,
): readonly HeldRound[] =>
	context.records.broughtForward<readonly HeldRound[]>(
		`rounds ${id}`,
		() => readRoundsOf(context, id),
		(held, touched) => {
			const again = new Map(
				readRoundsOf(context, id, touched).map((round) => [
					roundKeyOf(round),
					round,
				]),
			);
			if (again.size === 0) return held;
			const kept = held.map((round) => {
				const key = roundKeyOf(round);
				const now = again.get(key);
				again.delete(key);
				return now ?? round;
			});
			// what is left had no try before, and a new try is the newest row
			return [...kept, ...again.values()];
		},
	);

const roundKeyOf = (round: { variant: string; round: number }): string =>
	`${round.variant}\u0000${round.round}`;

function readRoundsOf(
	context: RecordsContext,
	id: number,
	variants?: ReadonlySet<string>,
): HeldRound[] {
	const rounds = new Map<string, HeldRound>();
	for (const each of context.records.tries.ofExperiment(id, variants)) {
		const key = roundKeyOf(each);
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

interface HeldIdeas {
	readonly groups: readonly IdeaGroup<HeldRound>[];
	/** The idea each variant is a case of, once it has a round. */
	readonly ofVariant: ReadonlyMap<string, IdeaGroup<HeldRound>>;
	readonly facts: WaitFacts;
}

/** The experiment's ideas and what their verdicts wait for, from its records; read once between two writes. */
export const heldIdeasOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): HeldIdeas =>
	context.records.kept(
		// a caller may hold the experiment as it was before its own write
		`ideas ${experiment.id} ${experiment.ended} ${JSON.stringify(experiment.mandate.involve)}`,
		() => readIdeasOf(context, experiment),
	);

function readIdeasOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): HeldIdeas {
	const answers = answersOf(context.records.experimentEvents.of(experiment.id));
	const groups = ideaGroupsOf(
		roundsOf(context, experiment.id),
		context.records.verdicts.of(experiment.id),
		answers,
	);
	return {
		groups,
		ofVariant: new Map(
			groups.flatMap((group) =>
				group.rounds.map((round) => [round.variant, group] as const),
			),
		),
		facts: waitFactsOf(
			experiment.mandate.involve,
			answers,
			groups,
			experiment.ended,
		),
	};
}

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
