// Whether a version's round stops after the wave a comparison was drawn on (sequential-testing §2.5): what each worked
// conversation holds of it read as the futility rule's input, each question by conversation, each case its judged pairs
// (or grades) of its final count, then `futilityStopOf` at the bar capped by the one recomputed now. A question whose
// figures can't be told in full (an original's grade not known) never stops the round.
import type { RubricCriterion } from "@graph-bench/contracts";
import type { ComparisonRecord, JudgementRecord, Records } from "../records";
import { originalItselfOf } from "./comparison-state";
import {
	type FutilityBar,
	type FutilityStop,
	futilityBarOf,
	futilityStopOf,
	type GradesHeld,
	type PairsHeld,
	type QuestionHeld,
} from "./futility";
import { mean } from "./intervals";
import { pairSharesOf, sampleValues, verdictsOf } from "./verdicts";

/** A worked conversation: its key and its cases, those not replayed yet too. */
export interface WorkedConversation {
	key: string;
	cases: readonly string[];
}

interface RoundStopAsked {
	/** Every conversation worked on, in the plan's order. */
	worked: readonly WorkedConversation[];
	/** How many replays a case asks in all: its final pair count, up to the original's draws. */
	replays: number;
	/** The bar as a comparison drawn now would have it. */
	recomputed: FutilityBar;
}

type Answers = { question: RubricCriterion; judgements: JudgementRecord[] };

/** Each case's judged pairs of its final count, by the version's share over both orders as p in −1…1. */
function pairsHeldOf(
	{ setup }: ComparisonRecord,
	answers: Answers,
	pairsOf: (name: string) => number,
): (name: string) => PairsHeld {
	const shares = pairSharesOf({ setup, ...answers });
	return (name) => ({
		pairs: pairsOf(name),
		judged: setup.pairs
			.filter((pair) => pair.case === name && shares.has(pair.id))
			.map((pair) => 2 * (1 - mean(shares.get(pair.id) ?? [])) - 1),
	});
}

/**
 * Each case's version grades of its final count, beside the original's mean over its draws counted; undefined where one
 * of those draws has no grade in this comparison nor in the A/A one.
 */
function gradesHeldOf(
	records: Records,
	{ setup }: ComparisonRecord,
	answers: Answers,
	pairsOf: (name: string) => number,
): (name: string) => GradesHeld | undefined {
	const values = sampleValues({ setup, ...answers }, false);
	const itself = originalItselfOf(records, setup);
	const itsValues = itself
		? sampleValues(
				{
					setup: itself.setup,
					question: answers.question,
					judgements: records.comparisons
						.judgements(itself.n)
						.filter((each) => each.reading === answers.question.name),
				},
				false,
			)
		: new Map<string, number>();
	const originals = Map.groupBy(
		records.experiments
			.held(setup.experiment)
			.filter((each) => each.version === setup.a)
			.toSorted((one, other) => one.k - other.k),
		(each) => each.caseName,
	);
	return (name) => {
		const counted = (originals.get(name) ?? []).slice(0, pairsOf(name));
		const grades = counted.map(
			({ sampleId }) => values.get(sampleId) ?? itsValues.get(sampleId),
		);
		if (grades.some((grade) => grade === undefined)) return undefined;
		return {
			samples: counted.length,
			grades: setup.pairs.flatMap((pair) => {
				const grade = pair.case === name ? values.get(pair.b) : undefined;
				return grade === undefined ? [] : [grade];
			}),
			originalMean: grades.length ? mean(grades as number[]) : 0,
		};
	};
}

/**
 * The band a question's result is held to (C3-5): the A/A self-check's spread around no change, as heldToSpread reads it
 * (a win rate for pairwise), its bounds finite; none without an A/A comparison.
 */
export function bandHeldTo(
	records: Records,
	{ setup }: ComparisonRecord,
	question: string,
): QuestionHeld["spread"] {
	const itself = originalItselfOf(records, setup);
	if (!itself) return undefined;
	const band = verdictsOf(
		itself.setup,
		records.comparisons.judgements(itself.n),
	).find((each) => each.reading === question)?.spread;
	return band && [band.low, band.high].every(Number.isFinite)
		? { low: band.low, high: band.high }
		: undefined;
}

/** One question as the wave leaves it; undefined when a case's figures can't be told in full. */
function questionHeldOf(
	records: Records,
	comparison: ComparisonRecord,
	question: RubricCriterion,
	{ worked, replays }: RoundStopAsked,
): QuestionHeld | undefined {
	const answers = {
		question,
		judgements: records.comparisons
			.judgements(comparison.n)
			.filter((each) => each.reading === question.name),
	};
	const originals = Map.groupBy(
		records.experiments
			.held(comparison.setup.experiment)
			.filter((each) => each.version === comparison.setup.a),
		(each) => each.caseName,
	);
	const pairsOf = (name: string) =>
		Math.min(replays, originals.get(name)?.length ?? 0);
	const { name, guardrail, grader } = question;
	const spread = bandHeldTo(records, comparison, name);
	const about = {
		name,
		...(guardrail ? { guardrail } : {}),
		...(spread ? { spread } : {}),
	};
	if (grader === "pairwise") {
		const heldOn = pairsHeldOf(comparison, answers, pairsOf);
		return {
			...about,
			grader,
			conversations: worked.map(({ cases }) => cases.map(heldOn)),
		};
	}
	const heldOn = gradesHeldOf(records, comparison, answers, pairsOf);
	const conversations = worked.map(({ cases }) => cases.map(heldOn));
	if (conversations.some((cases) => cases.some((held) => !held)))
		return undefined;
	return {
		...about,
		grader,
		conversations: conversations as GradesHeld[][],
	};
}

/**
 * Whether the round stops after the wave this comparison (original against the version) was drawn on: a guard breached
 * whatever the rest gives, or better out of reach on every better question. A better question not told in full keeps
 * the round going; a guard not told in full stops nothing.
 */
export function roundStopOf(
	records: Records,
	comparison: ComparisonRecord,
	asked: RoundStopAsked,
): FutilityStop | undefined {
	const { setup } = comparison;
	const held = setup.criteria.map((question) => ({
		question,
		held: questionHeldOf(records, comparison, question, asked),
	}));
	const isBetterUntold = held.some(
		({ question, held }) => !question.guardrail && !held,
	);
	const told = held.flatMap(({ question, held }) =>
		held && (question.guardrail || !isBetterUntold) ? [held] : [],
	);
	return futilityStopOf(
		told,
		futilityBarOf(
			{ confidence: setup.confidence, least: setup.least },
			asked.recomputed,
		),
	);
}
