// The person's calibration of the graders (criterion-verdicts#D4–D9): after the self-check, 30 baseline pairs, half by
// lot and half where the judges split, labelled A / tie / B per criterion with no overall pick; then per criterion how far
// its grader agrees (Cohen's κ, its range by bootstrap), trusted from 0.6. A fix is verified on 20 fresh pairs; a change of
// rubric, judge model or brief asks for it again. Hides the draw, the κ range and the reset rules. The labels live in
// their own records and never reach a judge's file (criterion-verdicts#D6).
import { createHash, randomBytes, randomInt } from "node:crypto";
import {
	type ActivityRow,
	type BlindReply,
	CALIBRATION_PAIRS,
	CALIBRATION_TRUSTED_FROM,
	type Calibration,
	type CalibrationAct,
	type CalibrationBasis,
	type CalibrationCriterion,
	type CalibrationHalf,
	type CalibrationLabel,
	type CalibrationLabelAct,
	type CalibrationPairs,
	type CalibrationRefusal,
	type CalibrationSet,
	type CalibrationSetPair,
	type CalibrationSummary,
	type CalibrationView,
	type CaseFacts,
	CORRECTION_PAIRS,
	type CriterionAgreement,
	type CriterionPick,
	type HalfAgreement,
	type Rubric,
	type Side,
	type Trust,
	VERIFY_PAIRS,
} from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import { Experiment, ORIGINAL } from "../experiment";
import {
	type CalibrationPicks,
	type CalibrationRecord,
	type CalibrationSkipRecord,
	type ComparisonRecord,
	type ComparisonSetup,
	type ExperimentRecord,
	type PairRecord,
	sidePicked,
} from "../records";
import { addressOf, otherOf, shuffled } from "./compare-pairs";

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const BOOTSTRAP_RESAMPLES = 1000;

/** A pair a judge read under the rubric, with its comparison. */
interface BaselinePair {
	comparison: number;
	pair: PairRecord;
	pairs: readonly PairRecord[];
}

const isCalibrationSet = (
	record: CalibrationRecord,
): record is CalibrationSet => record.kind !== "skip";

const fingerprint = (value: unknown): string =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

/** What the graders are told now: a set drawn under another basis is due again. */
function basisOf(
	rubric: Rubric,
	judgeModel: string | undefined,
): CalibrationBasis {
	return {
		rubric: rubric.n,
		criteria: Object.fromEntries(
			rubric.criteria.map(({ name, asks, scale, brief, own }) => [
				name,
				fingerprint({ asks, scale, brief, own }),
			]),
		),
		...(rubric.judge ? { judgeBrief: rubric.judge } : {}),
		...(judgeModel ? { judgeModel } : {}),
	};
}

/** Their mean grade, by side; undefined where the judge gave none. */
const meanOf = (grades: Record<string, number> | undefined) => {
	const all = Object.values(grades ?? {});
	return all.length
		? all.reduce((sum, each) => sum + each, 0) / all.length
		: undefined;
};

/** A call the judges could have made otherwise: split among them on its case, picked twice, against their own grades, or graded within 1. */
function isClose(pair: PairRecord, pairs: readonly PairRecord[]): boolean {
	const picks = new Set(
		pairs
			.filter((each) => each.case === pair.case && each.better)
			.map((each) => each.better),
	);
	const [a, b] = [meanOf(pair.grades?.a), meanOf(pair.grades?.b)];
	if (picks.size > 1 || pair.twice || a === undefined || b === undefined)
		return true;
	const isAgainst =
		(pair.better === "a" && a < b) || (pair.better === "b" && b < a);
	return isAgainst || Math.abs(a - b) <= 1;
}

/** The grader's pick on one criterion of a pair: its own pick, else the side graded higher. */
export function graderPickOf(
	pair: PairRecord,
	criterion: string,
): CriterionPick | undefined {
	const picked = (
		pair as PairRecord & {
			criteria?: Record<string, { pick: CriterionPick }>;
		}
	).criteria?.[criterion]?.pick;
	if (picked) return picked;
	const [a, b] = [
		pair.grades?.a[criterion] ?? pair.own?.a[criterion]?.grade,
		pair.grades?.b[criterion] ?? pair.own?.b[criterion]?.grade,
	];
	if (a === undefined || b === undefined) return undefined;
	return a === b ? "tie" : a > b ? "a" : "b";
}

const labelOf = (pick: CriterionPick, first: Side): CalibrationLabel =>
	pick === "tie" ? "tie" : pick === first ? "A" : "B";

/** The pairs judges read of the baseline under this rubric, none asked in an earlier draw. */
function baselinePairsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
): BaselinePair[] {
	const asked = new Set(
		context.records.calibrations
			.of(experiment.id)
			.filter(isCalibrationSet)
			.flatMap((set) =>
				set.pairs.map((pair) => `${pair.comparison}/${pair.n}`),
			),
	);
	return context.records.comparisons
		.of(experiment.id)
		.filter(
			({ ended, a, b, setup }) =>
				ended &&
				!setup.imported &&
				(a === ORIGINAL || b === ORIGINAL) &&
				(setup.rubric ?? 1) === rubric.n,
		)
		.flatMap(({ id }) => {
			const pairs = context.records.comparisons.pairsOf(id);
			return pairs
				.filter(
					(pair) => pair.file !== undefined && !asked.has(`${id}/${pair.n}`),
				)
				.map((pair) => ({ comparison: id, pair, pairs }));
		});
}

/** `count` pairs: half where the judges split, half by lot from the rest; fewer when fewer were read. */
function drawnPairs(
	open: readonly BaselinePair[],
	count: number,
): CalibrationSetPair[] {
	const split = shuffled(
		open.filter(({ pair, pairs }) => isClose(pair, pairs)),
	);
	const splitTaken = split.slice(0, Math.ceil(count / 2));
	const rest = shuffled(open.filter((each) => !splitTaken.includes(each)));
	const randomTaken = rest.slice(0, count - splitTaken.length);
	const asPair =
		(half: CalibrationHalf) =>
		({ comparison, pair }: BaselinePair): CalibrationSetPair => ({
			id: randomBytes(6).toString("hex"),
			comparison,
			n: pair.n,
			first: randomInt(2) ? "a" : "b",
			half,
			labels: {},
		});
	return shuffled([
		...splitTaken.map(asPair("split")),
		...randomTaken.map(asPair("random")),
	]);
}

/** Why a draw cannot be made, or the draw kept. */
function kept(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	set: Omit<CalibrationSet, "n" | "experiment" | "at">,
): CalibrationSet {
	const n = context.records.calibrations.add(experiment.id, set.kind, set);
	return context.records.calibrations
		.of(experiment.id)
		.find((each) => each.n === n) as CalibrationSet;
}

export interface CalibrationRefused {
	refused: string;
}

/** Draws `kind`'s pairs for `criteria`; refused when no baseline pair is left. */
function drawnSet(
	context: ExperimentContext,
	rubric: Rubric,
	kind: CalibrationSet["kind"],
	criteria: string[],
	count: number,
	judgeModel?: string,
): CalibrationSet | CalibrationRefused {
	const experiment = context.records.experiments.current();
	if (!experiment) return { refused: "no experiment is open" };
	const open = baselinePairsOf(context, experiment, rubric);
	if (open.length === 0)
		return {
			refused: `no baseline pair judged under rubric ${rubric.n} is left to label: run the self-check first`,
		};
	return kept(context, experiment, {
		kind,
		criteria,
		basis: basisOf(rubric, judgeModel ?? judgeModelOf(context, experiment)),
		pairs: drawnPairs(open, count),
	});
}

/** The judges' model as the newest draw named it. */
const judgeModelOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string | undefined =>
	context.records.calibrations.of(experiment.id).at(-1)?.basis.judgeModel;

/** 30 baseline pairs, 15 by lot and 15 where the judges split, on every judged criterion (criterion-verdicts#D4). */
export const draw = (
	context: ExperimentContext,
	rubric: Rubric,
	judgeModel?: string,
): CalibrationSet | CalibrationRefused =>
	drawnSet(
		context,
		rubric,
		"calibrate",
		rubric.criteria.map(({ name }) => name),
		CALIBRATION_PAIRS,
		judgeModel,
	);

/** 20 pairs never asked before, on the criterion a rubric fix changed (criterion-verdicts#D5). */
export const verify = (
	context: ExperimentContext,
	rubric: Rubric,
	criterion: string,
): CalibrationSet | CalibrationRefused =>
	rubric.criteria.some(({ name }) => name === criterion)
		? drawnSet(context, rubric, "verify", [criterion], VERIFY_PAIRS)
		: { refused: `${criterion} is no judged criterion of rubric ${rubric.n}` };

/** One label of the person's; refused for a pair or a criterion not in the set. */
export function label(
	context: ExperimentContext,
	set: CalibrationSet,
	pair: string,
	criterion: string,
	pick: CalibrationLabel,
): CalibrationRefused | undefined {
	if (!LABELS.includes(pick)) return { refused: "a label is A, B or tie" };
	if (!set.criteria.includes(criterion))
		return { refused: `${criterion} is not labelled in this draw` };
	if (!set.pairs.some(({ id }) => id === pair))
		return { refused: "no such pair in this draw" };
	context.records.calibrations.label(set.n, pair, criterion, pick);
	return undefined;
}

/** The person's words, kept: the rubric shows "not calibrated" (criterion-verdicts#D8). */
export function skip(
	context: ExperimentContext,
	rubric: Rubric,
	words: string,
): CalibrationSkipRecord | CalibrationRefused {
	const experiment = context.records.experiments.current();
	if (!experiment) return { refused: "no experiment is open" };
	if (!words.trim()) return { refused: "a skip needs the person's words" };
	const n = context.records.calibrations.add(experiment.id, "skip", {
		words: words.trim(),
		basis: basisOf(rubric, judgeModelOf(context, experiment)),
	} as never);
	return context.records.calibrations
		.of(experiment.id)
		.find((each) => each.n === n) as CalibrationSkipRecord;
}

// ── agreement ────────────────────────────────────────────────────────────

/** Labels both gave, by pair: the person's and the grader's. */
type Both = {
	person: CalibrationLabel;
	grader: CalibrationLabel;
	half: CalibrationHalf;
};

/** A seeded draw for the bootstrap: the same set gives the same range. */
function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const shareOf = (count: number, of: number) => (of ? count / of : 0);

/** Cohen's κ on A / tie / B: 1 where both agree on all and chance says so too. */
export function kappaOf(both: readonly Both[]): number {
	if (both.length === 0) return 0;
	const observed = shareOf(
		both.filter(({ person, grader }) => person === grader).length,
		both.length,
	);
	const chance = LABELS.reduce(
		(sum, each) =>
			sum +
			shareOf(
				both.filter(({ person }) => person === each).length,
				both.length,
			) *
				shareOf(
					both.filter(({ grader }) => grader === each).length,
					both.length,
				),
		0,
	);
	return chance === 1
		? observed === 1
			? 1
			: 0
		: (observed - chance) / (1 - chance);
}

/** κ's 95 % range: 1,000 resamples of the pairs, the 2.5th and 97.5th percentiles. */
function kappaRangeOf(both: readonly Both[], seed: number): [number, number] {
	if (both.length === 0) return [0, 0];
	const random = seeded(seed);
	const kappas = Array.from({ length: BOOTSTRAP_RESAMPLES }, () =>
		kappaOf(both.map(() => both[Math.floor(random() * both.length)] as Both)),
	).sort((one, other) => one - other);
	const at = (share: number) =>
		kappas[
			Math.min(kappas.length - 1, Math.floor(share * kappas.length))
		] as number;
	return [at(0.025), at(0.975)];
}

const halfOf = (both: readonly Both[]): HalfAgreement => ({
	n: both.length,
	agreement: shareOf(
		both.filter(({ person, grader }) => person === grader).length,
		both.length,
	),
	kappa: kappaOf(both),
});

/** Trusted from κ 0.6 (criterion-verdicts#D4). */
export const trustOfKappa = (kappa: number): Trust =>
	kappa >= CALIBRATION_TRUSTED_FROM ? "trusted" : "not trusted";

/** The person's labels and the grader's, pair by pair, on one criterion of a set. */
function bothOf(
	context: ExperimentContext,
	set: CalibrationSet,
	criterion: string,
): (Both & { pair: CalibrationSetPair })[] {
	const pairsOf = new Map<number, Map<number, PairRecord>>();
	const recordOf = (comparison: number, n: number) => {
		if (!pairsOf.has(comparison))
			pairsOf.set(
				comparison,
				new Map(
					context.records.comparisons
						.pairsOf(comparison)
						.map((pair) => [pair.n, pair]),
				),
			);
		return pairsOf.get(comparison)?.get(n);
	};
	return set.pairs.flatMap((pair) => {
		const person = pair.labels[criterion];
		const record = recordOf(pair.comparison, pair.n);
		const pick = record ? graderPickOf(record, criterion) : undefined;
		return person && pick
			? [{ person, grader: labelOf(pick, pair.first), half: pair.half, pair }]
			: [];
	});
}

/** Per criterion of the set, how far its grader agrees with the person. */
export function agreement(
	context: ExperimentContext,
	set: CalibrationSet,
): CriterionAgreement[] {
	return set.criteria.map((criterion) => {
		const both = bothOf(context, set, criterion);
		const decided = both.filter(
			({ person, grader }) => person !== "tie" && grader !== "tie",
		);
		const kappa = kappaOf(both);
		const confusion = Object.fromEntries(
			LABELS.map((person) => [
				person,
				Object.fromEntries(
					LABELS.map((grader) => [
						grader,
						both.filter(
							(each) => each.person === person && each.grader === grader,
						).length,
					]),
				),
			]),
		) as CriterionAgreement["confusion"];
		return {
			criterion,
			n: both.length,
			agreement: halfOf(both).agreement,
			...(decided.length
				? {
						agreementNoTies: shareOf(
							decided.filter(({ person, grader }) => person === grader).length,
							decided.length,
						),
					}
				: {}),
			kappa,
			kappaCi: kappaRangeOf(both, set.n * 7919 + criterion.length),
			confusion,
			half: {
				random: halfOf(both.filter(({ half }) => half === "random")),
				split: halfOf(both.filter(({ half }) => half === "split")),
			},
			trust: trustOfKappa(kappa),
		};
	});
}

/** The pairs the person and the grader labelled otherwise on one criterion. */
export const disagreementsOf = (
	context: ExperimentContext,
	set: CalibrationSet,
	criterion: string,
) =>
	bothOf(context, set, criterion).filter(
		({ person, grader }) => person !== grader,
	);

// ── where it stands ──────────────────────────────────────────────────────

/** Whether every pair has every criterion labelled. */
export const isLabelled = (set: CalibrationSet): boolean =>
	set.pairs.every((pair) => set.criteria.every((each) => pair.labels[each]));

/** Pairs with every criterion labelled. */
export const labelledCount = (set: CalibrationSet): number =>
	set.pairs.filter((pair) => set.criteria.every((each) => pair.labels[each]))
		.length;

/** Where the experiment's calibration stands under its rubric in force. */
export interface CalibrationStanding {
	/** The draw being labelled now. */
	open?: CalibrationSet;
	/** Per criterion, the newest finished draw that holds it. */
	byCriterion: Map<string, CalibrationSet>;
	skipped?: CalibrationSkipRecord;
	/** The newest record, a draw or a skip. */
	newest?: CalibrationRecord;
}

export function standingOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): CalibrationStanding {
	const all = context.records.calibrations.of(experiment.id);
	const sets = all.filter(isCalibrationSet);
	const byCriterion = new Map<string, CalibrationSet>();
	for (const set of sets.filter(isLabelled))
		for (const criterion of set.criteria) byCriterion.set(criterion, set);
	const open = sets.findLast((set) => !isLabelled(set));
	const newest = all.at(-1);
	return {
		...(open ? { open } : {}),
		byCriterion,
		...(newest?.kind === "skip" ? { skipped: newest } : {}),
		...(newest ? { newest } : {}),
	};
}

/** A criterion's trust under the rubric in force: what `criterionEvidence` is given (criterion-verdicts#D4). */
export function trustOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
	criterion: string,
): Trust {
	const { byCriterion } = standingOf(context, experiment);
	const set = byCriterion.get(criterion);
	const now = basisOf(rubric, undefined).criteria[criterion];
	if (!set || set.basis.criteria[criterion] !== now) return "not calibrated";
	return (
		agreement(context, { ...set, criteria: [criterion] })[0]?.trust ??
		"not calibrated"
	);
}

/**
 * Why the calibration is due again: the rubric, the judge model or the brief changed since the newest draw or skip
 * (criterion-verdicts#D8); undefined when it holds, or none was made.
 */
export function needsRecalibration(
	context: ExperimentContext,
	rubric: Rubric,
	judgeModel?: string,
): string | undefined {
	const experiment = context.records.experiments.current();
	if (!experiment) return undefined;
	const { newest, byCriterion } = standingOf(context, experiment);
	if (!newest) return undefined;
	const now = basisOf(rubric, judgeModel);
	const then = newest.basis;
	if (judgeModel && then.judgeModel && judgeModel !== then.judgeModel)
		return `the judge model changed (${then.judgeModel} → ${judgeModel})`;
	if ((then.judgeBrief ?? "") !== (now.judgeBrief ?? ""))
		return `the judge brief changed (${then.judgeBrief ?? "none"} → ${now.judgeBrief ?? "none"})`;
	// a criterion whose newest labels were under other words: a fix verified on it holds
	const changed = rubric.criteria
		.map(({ name }) => name)
		.filter((name) => {
			const held =
				newest.kind === "skip" ? newest.basis : byCriterion.get(name)?.basis;
			return held?.criteria[name] !== now.criteria[name];
		});
	if (changed.length && (newest.kind === "skip" || byCriterion.size))
		return `the rubric changed on ${changed.join(", ")}`;
	return undefined;
}

/**
 * `gbench calibrate` when it is the next step: the self-check of the rubric in force held and the person has neither
 * labelled nor skipped, a draw waits for their labels, or a change asks for it again (criterion-verdicts#D8).
 */
export function calibrationNext(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string | undefined {
	const rubric = Experiment.rubrics(experiment).at(-1);
	if (!rubric || !Experiment.selfCheck(context, experiment)?.passed)
		return undefined;
	const { open, newest } = standingOf(context, experiment);
	const isDue =
		!newest ||
		open !== undefined ||
		(context.records.experiments.current()?.id === experiment.id &&
			needsRecalibration(context, rubric) !== undefined);
	return isDue ? "gbench calibrate" : undefined;
}

/** Where the calibration of the rubric in force stands, and each judged criterion's trust; undefined without one. */
export function calibrationSummaryOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): CalibrationSummary | undefined {
	const rubric = Experiment.rubrics(experiment).at(-1);
	if (!rubric) return undefined;
	const { open, skipped, byCriterion } = standingOf(context, experiment);
	const due =
		context.records.experiments.current()?.id === experiment.id
			? needsRecalibration(context, rubric)
			: undefined;
	const trust = Object.fromEntries(
		rubric.criteria.map(({ name }) => [
			name,
			trustOf(context, experiment, rubric, name),
		]),
	);
	return {
		state: open
			? "labelling"
			: skipped
				? "skipped"
				: byCriterion.size
					? "done"
					: "not calibrated",
		...(due ? { due } : {}),
		...(open
			? { labelled: { count: labelledCount(open), of: open.pairs.length } }
			: {}),
		trust,
	};
}

// ── the page ─────────────────────────────────────────────────────────────

/** Both replies of a set's pair, A first, with their translations; and its case's facts. */
function shownPair(
	context: ExperimentContext,
	pair: CalibrationSetPair,
): { facts: CaseFacts; replies: [BlindReply, BlindReply] } | undefined {
	const record = context.records.comparisons.get(pair.comparison);
	const held = context.records.comparisons
		.pairsOf(pair.comparison)
		.find((each) => each.n === pair.n);
	if (!record || !held) return undefined;
	const translated = translationsOf(record.setup, held);
	const replyOf = (side: Side): BlindReply => ({
		text: held[side].text,
		...(translated[side] ? { translation: translated[side] } : {}),
	});
	return {
		facts: record.setup.facts[held.case] ?? { messages: [] },
		replies: [replyOf(pair.first), replyOf(otherOf(pair.first))],
	};
}

/** The experiment and its rubric in force, by `exp:<n>` or `<n>`. */
function experimentRubricOf(context: ExperimentContext, id: string) {
	const experiment = context.records.experiments.get(
		Number(id.replace("exp:", "")),
	);
	const rubric = experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
	return experiment && rubric ? { experiment, rubric } : undefined;
}

/** `GET /api/experiments/:id/calibration`; undefined without an experiment or a judged rubric. */
export function calibrationView(
	context: ExperimentContext,
	id: string,
): CalibrationView | undefined {
	const held = experimentRubricOf(context, id);
	if (!held) return undefined;
	const { experiment, rubric } = held;
	const standing = standingOf(context, experiment);
	const isCurrent = context.records.experiments.current()?.id === experiment.id;
	const due = isCurrent ? needsRecalibration(context, rubric) : undefined;
	const shownSet =
		standing.open ??
		(standing.newest?.kind === "skip"
			? undefined
			: (standing.newest as CalibrationSet | undefined));
	const criteriaShown = (names: string[]): CalibrationCriterion[] =>
		rubric.criteria
			.filter(({ name }) => names.includes(name))
			.map(({ name, asks, scale, guardrail, own }) => ({
				name,
				asks,
				...(scale ? { scale } : {}),
				...(guardrail ? { guardrail } : {}),
				...(own ? { own } : {}),
			}));
	const set = shownSet && {
		n: shownSet.n,
		kind: shownSet.kind,
		at: shownSet.at,
		criteria: criteriaShown(shownSet.criteria),
		labelled: { count: labelledCount(shownSet), of: shownSet.pairs.length },
		pairs: standing.open
			? standing.open.pairs.flatMap(({ id: pairId, labels, ...pair }) => {
					const shown = shownPair(context, { id: pairId, labels, ...pair });
					return shown ? [{ id: pairId, labels, ...shown }] : [];
				})
			: [],
	};
	const rows = rubric.criteria.flatMap(({ name }) => {
		const labelledSet = standing.byCriterion.get(name);
		return labelledSet
			? agreement(context, { ...labelledSet, criteria: [name] })
			: [];
	});
	const disagreements = rows
		.filter(({ trust }) => trust === "not trusted")
		.map(({ criterion }) => ({
			criterion,
			pairs: disagreementsOf(
				context,
				standing.byCriterion.get(criterion) as CalibrationSet,
				criterion,
			).flatMap(({ pair, person, grader }) => {
				const shown = shownPair(context, pair);
				return shown
					? [{ id: pair.id, replies: shown.replies, person, grader }]
					: [];
			}),
		}));
	const state: CalibrationView["state"] = standing.open
		? "labelling"
		: standing.skipped
			? "skipped"
			: rows.length
				? "done"
				: "not calibrated";
	return {
		experiment: experiment.id,
		rubric: rubric.n,
		state,
		criteria: criteriaShown(rubric.criteria.map(({ name }) => name)),
		...(due ? { due } : {}),
		...(set ? { set } : {}),
		...(rows.length && !standing.open ? { agreement: rows } : {}),
		...(disagreements.length && !standing.open ? { disagreements } : {}),
		...(standing.skipped
			? { skipped: { words: standing.skipped.words, at: standing.skipped.at } }
			: {}),
	};
}

/** `POST /api/experiments/:id/calibration`: one label of the person's on the draw open now. */
export function calibrationLabelled(
	context: ExperimentContext,
	id: string,
	act: CalibrationLabelAct,
): CalibrationView | CalibrationRefused {
	const held = experimentRubricOf(context, id);
	if (!held) return { refused: `no experiment ${id} with a judged rubric` };
	const { open } = standingOf(context, held.experiment);
	if (act?.act !== "label" || !open)
		return { refused: "no draw is being labelled" };
	const now = open.pairs.find((pair) => pair.id === act.id)?.labels[
		act.criterion
	];
	if (now !== act.was)
		return { refused: "this label changed meanwhile, in another tab" };
	const refusal = label(context, open, act.id, act.criterion, act.pick);
	return refusal ?? (calibrationView(context, id) as CalibrationView);
}

// ── the correction of compare:N, until its readers move to the calibration above (criterion-verdicts#D9) ──

/** A rubric's correction: as many as a human reads with care in one sitting, a few of them clear calls. */
const PAIRS_ASKED = CORRECTION_PAIRS;
const CLEAR_ASKED = 4;

/** Mostly close calls, a few clear ones to check the rest by, by lot; never one they have opened, or one no judge had to read. */
export function drawn(
	pairs: readonly PairRecord[],
	opened: readonly number[],
): CalibrationPicks {
	const read = pairs.filter((pair) => pair.file !== undefined);
	const open = shuffled(read.filter((pair) => !opened.includes(pair.n)));
	const close = open.filter((pair) => isClose(pair, read));
	const clear = open.filter((pair) => !close.includes(pair));
	const clearTaken = Math.max(CLEAR_ASKED, PAIRS_ASKED - close.length);
	const taken = [
		...close.slice(0, PAIRS_ASKED - Math.min(CLEAR_ASKED, clear.length)),
		...clear.slice(0, clearTaken),
	].slice(0, PAIRS_ASKED);
	const isShort = open.length < Math.min(read.length, PAIRS_ASKED);
	return {
		...(isShort ? { unseen: open.length } : {}),
		pairs: shuffled(taken).map(({ n }) => ({
			n,
			id: randomBytes(6).toString("hex"),
			first: randomInt(2) ? "a" : "b",
		})),
	};
}

/** Both replies' translations, or none: one alone could tell them apart. */
export const translationsOf = (
	{ translations = {} }: ComparisonSetup,
	pair: PairRecord,
): Partial<Record<Side, string>> => {
	const [a, b] = [pair.a, pair.b].map((side) => translations[addressOf(side)]);
	return a && b ? { a, b } : {};
};

const leftIn = ({ pairs }: CalibrationPicks): number =>
	pairs.filter((pair) => !pair.better).length;

/** What they judge now; undefined when they do not. */
export function calibrationPairsOf(
	context: ExperimentContext,
	n: number,
): CalibrationPairs | undefined {
	const { comparisons } = context.records;
	const setup = comparisons.get(n)?.setup;
	if (!setup?.calibration || setup.calibration.finishedAt) return undefined;
	const pairs = new Map(comparisons.pairsOf(n).map((pair) => [pair.n, pair]));
	return {
		pairs: setup.calibration.pairs.map(({ n, first, ...asked }) => {
			const pair = pairs.get(n) as PairRecord;
			const translated = translationsOf(setup, pair);
			const replyOf = (side: Side) => ({
				text: pair[side].text,
				...(translated[side] ? { translation: translated[side] } : {}),
			});
			return {
				...asked,
				facts: setup.facts[pair.case] ?? { messages: [] },
				replies: [replyOf(first), replyOf(otherOf(first))],
			};
		}),
		left: leftIn(setup.calibration),
		...(setup.calibration.unseen ? { unseen: setup.calibration.unseen } : {}),
	};
}

/** One act of theirs, kept; or why it cannot be. */
export function blindActed(
	context: ExperimentContext,
	n: number,
	act: CalibrationAct,
): CalibrationPairs | { left: number } | CalibrationRefusal {
	const { comparisons } = context.records;
	const record = comparisons.get(n);
	if (
		!record?.ended ||
		record.setup.kind === "selfCheck" ||
		record.setup.imported
	)
		return { refused: `compare:${n} has no two versions judged yet` };
	const { calibration, ...setup } = record.setup;
	if (calibration?.finishedAt)
		return { refused: "they have finished: it stands" };
	// given up: their picks dropped, the whole draw open again; a pair seen while correcting is not one opened
	const kept = (now?: CalibrationPicks) => {
		comparisons.pick(n, [], {
			setup: { ...setup, ...(now ? { calibration: now } : {}) },
		});
		return { left: now ? leftIn(now) : 0 };
	};
	if (act.act === "start") {
		// taken up again: the same pairs, their picks kept
		const seen = [...(act.opened ?? []), ...(setup.calibrationSeen ?? [])];
		const now = calibration ?? drawn(comparisons.pairsOf(n), seen);
		if (now.pairs.length === 0)
			return { refused: "no pair is left that they have not seen" };
		if (!calibration) kept(now);
		return calibrationPairsOf(context, n) as CalibrationPairs;
	}
	if (!calibration)
		return { refused: "they are not correcting the judges on it" };
	if (act.act === "giveUp") return kept();
	if (act.act === "finish")
		return leftIn(calibration)
			? { refused: `${leftIn(calibration)} are left to pick` }
			: kept({ ...calibration, finishedAt: context.clock().toISOString() });
	const { id, better, why, was } = act;
	const asked = calibration.pairs.find((pair) => pair.id === id);
	if (!["1", "2", "tie"].includes(better) || !asked)
		return { refused: "a pick is 1, 2 or tie, on a pair they were shown" };
	if (asked.better !== was)
		return {
			refused: "this pair was picked meanwhile, in another tab",
			now: calibrationPairsOf(context, n) as CalibrationPairs,
		};
	return kept({
		...calibration,
		pairs: calibration.pairs.map((pair) => {
			if (pair.id !== id) return pair;
			const { why: _before, ...rest } = pair;
			return { ...rest, better, ...(why?.trim() ? { why: why.trim() } : {}) };
		}),
	});
}

/** How far they are, and what they found once they finished. */
export function calibrationOf(
	{ setup: { calibration } }: ComparisonRecord,
	pairs: readonly PairRecord[],
): Calibration | undefined {
	if (!calibration) return undefined;
	const of = calibration.pairs.length;
	const judged = { count: of - leftIn(calibration), of };
	if (!calibration.finishedAt) return { judged };
	const judges = new Map(pairs.map((pair) => [pair.n, pair.better]));
	const sides = calibration.pairs.map(sidePicked);
	const count = (better: Side | "tie") =>
		sides.filter((side) => side === better).length;
	const compared = calibration.pairs.filter((pair) => judges.get(pair.n));
	const judgeAgreement = compared.filter(
		(pair) => judges.get(pair.n) === sidePicked(pair),
	);
	return {
		judged,
		found: {
			a: count("a"),
			b: count("b"),
			ties: count("tie"),
			judgeAgreement: { count: judgeAgreement.length, of: compared.length },
			asJudges: { count: judgeAgreement.length, of: compared.length },
			at: calibration.finishedAt,
		},
	};
}

// ── what no page is told while they judge ────────────────────────────────

type Told = Record<string, unknown>;

/**
 * An answer for the page without what a comparison under the human's calibration found: its numbers, its pairs, every decision on it
 * and every mention of its finding. The agent's answers are not cut: it has judged nothing and may not say.
 */
export function withoutJudged<Answer>(
	context: ExperimentContext,
	answer: Answer,
): Answer {
	const now = context.records.comparisons.calibratingNow();
	if (now.length === 0) return answer;
	const isNow = (n: unknown) => now.includes(n as number);
	/** `{n, found}` of a basis, a confirmation or an earlier one; `{side, n}`, which says it chose one. */
	const says = (value: unknown): boolean => {
		const { n, found, side, by } = (value ?? {}) as Told;
		return (
			(isNow(n) && (typeof found === "string" || side !== undefined)) ||
			(Array.isArray(by) && by.some(says))
		);
	};
	const isCut = (each: unknown) => {
		const { basis, start, comparison, kind } = (each ?? {}) as Told;
		return (
			says(each) ||
			(!!kind && [basis, start].some(says)) ||
			(!!basis && isNow(comparison))
		);
	};
	const cut = (value: unknown): unknown => {
		if (Array.isArray(value))
			return value.filter((each) => !isCut(each)).map(cut);
		if (value === null || typeof value !== "object") return value;
		const isJudged = "judges" in value && isNow((value as Told).n);
		return Object.fromEntries(
			Object.entries(value).flatMap(([key, each]) => {
				const isNamed =
					(key === "comparison" || key === "fromStart") && isNow(each);
				const isFound = isJudged && (key === "numbers" || key === "corrected");
				if (says(each) || isNamed || isFound) return [];
				if (isJudged && key === "pairs") return [[key, []]];
				if (isJudged && key === "facts") return [[key, {}]];
				return [[key, cut(each)]];
			}),
		);
	};
	return cut(answer) as Answer;
}

/** A row of Activity that names one of them keeps its place and says nothing. */
export const withoutWords = (
	context: ExperimentContext,
	row: ActivityRow,
): ActivityRow => {
	const named = context.records.comparisons
		.calibratingNow()
		.find((n) =>
			new RegExp(`\\bcompare:${n}\\b`).test(`${row.command} ${row.text}`),
		);
	return named
		? {
				...row,
				command: undefined,
				text: `compare:${named}, while you correct the judges on it`,
			}
		: row;
};
