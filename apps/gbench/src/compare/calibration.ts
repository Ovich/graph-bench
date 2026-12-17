// The person's calibration of the graders (criterion-verdicts#D4–D9): after the self-check, 30 baseline pairs, half by
// lot and half where the judges split, labelled A / tie / B per criterion with no overall pick; then per criterion how far
// its grader agrees (Cohen's κ, its range by bootstrap), trusted from 0.6. A fix is verified on 20 fresh pairs; a change of
// rubric, judge model or brief asks for it again. Hides the draw, the κ range and the reset rules. The labels live in
// their own records and never reach a judge's file (criterion-verdicts#D6).
import { createHash, randomBytes, randomInt } from "node:crypto";
import {
	type BlindReply,
	CALIBRATION_PAIRS,
	CALIBRATION_TRUSTED_FROM,
	type CalibrationBasis,
	type CalibrationConfirmAct,
	type CalibrationCriterion,
	type CalibrationDisagreement,
	type CalibrationHalf,
	type CalibrationLabel,
	type CalibrationLabelAct,
	type CalibrationSet,
	type CalibrationSetPair,
	type CalibrationSummary,
	type CalibrationView,
	type CaseFacts,
	type ComparisonDetail,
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
import { labsNamed } from "../experiment/experiment-setup";
import { openDrawOf } from "../experiment/experiment-waits";
import type {
	CalibrationRecord,
	CalibrationSkipRecord,
	ComparisonSetup,
	ExperimentRecord,
	PairRecord,
} from "../records";
import { addressOf, otherOf, shuffled } from "./compare-pairs";
import { goldenFiguresOf, goldenViewsOf } from "./golden";

/** The golden views worth serving: none when nothing was graded. */
const goldenOf = (
	recordsFolder: string,
	criteria: Rubric["criteria"],
): { golden?: ReturnType<typeof goldenViewsOf> } => {
	const golden = goldenViewsOf(recordsFolder, criteria);
	return golden.length ? { golden } : {};
};

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const BOOTSTRAP_RESAMPLES = 1000;

/** A pair a judge read under the rubric, with its comparison. */
interface BaselinePair {
	comparison: number;
	pair: PairRecord;
}

const isCalibrationSet = (
	record: CalibrationRecord,
): record is CalibrationSet => record.kind !== "skip";

const fingerprint = (value: unknown): string =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

/** What a criterion's graders are told: its question, anchors, brief, grader and examples; examples only when it has some. */
export const criterionFingerprint = ({
	asks,
	scale,
	brief,
	grader,
	examples,
}: Rubric["criteria"][number]): string =>
	fingerprint({
		asks,
		scale,
		brief,
		grader,
		...(examples ? { examples } : {}),
	});

/** What the graders are told now: a set drawn under another basis is due again. */
function basisOf(
	rubric: Rubric,
	judgeModel: string | undefined,
): CalibrationBasis {
	return {
		rubric: rubric.n,
		criteria: Object.fromEntries(
			rubric.criteria.map((criterion) => [
				criterion.name,
				criterionFingerprint(criterion),
			]),
		),
		...(rubric.judge ? { judgeBrief: rubric.judge } : {}),
		...(judgeModel ? { judgeModel } : {}),
	};
}

/**
 * A criterion's own calibration under the rubric in force: the newest labels given while its definition (question,
 * anchors, brief, grader) was the same as now; it carries across a rubric that changed only other criteria.
 */
export function carriedOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
	criterion: string,
): CalibrationSet | undefined {
	const now = basisOf(rubric, undefined).criteria[criterion];
	const sets = context.records.calibrations
		.of(experiment.id)
		.filter(isCalibrationSet)
		.filter(isLabelled);
	return sets
		.filter(
			(set) =>
				set.criteria.includes(criterion) &&
				set.basis.criteria[criterion] === now,
		)
		.at(-1);
}

/** A criterion's labels given under rubric `n`, the newest; for `--rubric <n>`. */
export function labelledUnder(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	criterion: string,
	n: number,
): CalibrationSet | undefined {
	return context.records.calibrations
		.of(experiment.id)
		.filter(isCalibrationSet)
		.filter(isLabelled)
		.filter((set) => set.criteria.includes(criterion) && set.basis.rubric === n)
		.at(-1);
}

/** The criteria a new draw asks about: all when the judge's brief or model changed, else those not carried. */
export function dueCriteria(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
	judgeModel?: string,
): string[] {
	const names = rubric.criteria.map(({ name }) => name);
	const newest = context.records.calibrations
		.of(experiment.id)
		.filter(isCalibrationSet)
		.at(-1);
	const now = basisOf(rubric, judgeModel);
	const isJudgeChanged =
		newest !== undefined &&
		((judgeModel !== undefined &&
			newest.basis.judgeModel !== undefined &&
			judgeModel !== newest.basis.judgeModel) ||
			(newest.basis.judgeBrief ?? "") !== (now.judgeBrief ?? ""));
	if (isJudgeChanged) return names;
	return names.filter((name) => !carriedOf(context, experiment, rubric, name));
}

/** Their mean grade, by side; undefined where the judge gave none. */
const meanOf = (grades: Record<string, number> | undefined) => {
	const all = Object.values(grades ?? {});
	return all.length
		? all.reduce((sum, each) => sum + each, 0) / all.length
		: undefined;
};

/** A call the judges could have made otherwise: picked twice, ungraded, or graded within 1. */
function isClose(pair: PairRecord): boolean {
	const [a, b] = [meanOf(pair.grades?.a), meanOf(pair.grades?.b)];
	return (
		pair.twice || a === undefined || b === undefined || Math.abs(a - b) <= 1
	);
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
		pair.grades?.a[criterion] ?? pair.single?.a[criterion]?.grade,
		pair.grades?.b[criterion] ?? pair.single?.b[criterion]?.grade,
	];
	if (a === undefined || b === undefined) return undefined;
	return a === b ? "tie" : a > b ? "a" : "b";
}

const labelOf = (pick: CriterionPick, first: Side): CalibrationLabel =>
	pick === "tie" ? "tie" : pick === first ? "A" : "B";

/** The test set's cases: kept for the end, never drawn nor shown to the person (criterion-verdicts#D4). */
const testCasesOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): Set<string> =>
	new Set(
		labsNamed(context, experiment.mandate?.cases?.testOf).map(
			({ name }) => name,
		),
	);

/** The pairs judges read of the baseline's tuning cases under this rubric, none asked in an earlier draw. */
function baselinePairsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
): BaselinePair[] {
	const testCases = testCasesOf(context, experiment);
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
			return context.records.comparisons
				.pairsOf(id)
				.filter(
					(pair) =>
						pair.file !== undefined &&
						!testCases.has(pair.case) &&
						!asked.has(`${id}/${pair.n}`),
				)
				.map((pair) => ({ comparison: id, pair }));
		});
}

/** `count` pairs: half where the judges split, half by lot from the rest; fewer when fewer were read. */
function drawnPairs(
	open: readonly BaselinePair[],
	count: number,
): CalibrationSetPair[] {
	const split = shuffled(open.filter(({ pair }) => isClose(pair)));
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
	/** What makes it possible, when it is not the next calibrate: a fresh self-check draws new baseline pairs. */
	next?: string[];
}

/** The self-check run again on fresh answers: new baseline pairs a judge reads, to draw from. */
export const FRESH_SELF_CHECK = "gbench compare baseline baseline --fresh";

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
			next: [FRESH_SELF_CHECK],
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
		dueOrAll(context, rubric, judgeModel),
		CALIBRATION_PAIRS,
		judgeModel,
	);

/** The due criteria of the running experiment; every criterion when none is (a first draw, or one asked for anyway). */
function dueOrAll(
	context: ExperimentContext,
	rubric: Rubric,
	judgeModel?: string,
): string[] {
	const experiment = context.records.experiments.current();
	const due = experiment
		? dueCriteria(context, experiment, rubric, judgeModel)
		: [];
	return due.length ? due : rubric.criteria.map(({ name }) => name);
}

/** 20 pairs never asked before, on the criterion a rubric fix changed (criterion-verdicts#D5). */
export const verify = (
	context: ExperimentContext,
	rubric: Rubric,
	criterion: string,
): CalibrationSet | CalibrationRefused =>
	!rubric.criteria.some(({ name }) => name === criterion)
		? { refused: `${criterion} is no judged criterion of rubric ${rubric.n}` }
		: carriedFrom(context, rubric, criterion) !== undefined
			? {
					refused: `${criterion} is calibrated on rubric ${carriedFrom(context, rubric, criterion)} and not due: nothing to verify`,
				}
			: drawnSet(context, rubric, "verify", [criterion], VERIFY_PAIRS);

/** The rubric a criterion's calibration carries from, when its definition is unchanged since; for the running experiment. */
function carriedFrom(
	context: ExperimentContext,
	rubric: Rubric,
	criterion: string,
): number | undefined {
	const experiment = context.records.experiments.current();
	return experiment
		? carriedOf(context, experiment, rubric, criterion)?.basis.rubric
		: undefined;
}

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
	const experiment = context.records.experiments.get(set.experiment);
	const testCases = experiment
		? testCasesOf(context, experiment)
		: new Set<string>();
	return set.pairs.flatMap((pair) => {
		const person = pair.labels[criterion];
		const record = recordOf(pair.comparison, pair.n);
		if (!record || testCases.has(record.case)) return [];
		const pick = graderPickOf(record, criterion);
		return person && pick
			? [{ person, grader: labelOf(pick, pair.first), half: pair.half, pair }]
			: [];
	});
}

/** Why κ tells nothing: the grader or the person gave one label every time (criterion-verdicts#D4, v2-F9). */
export function kappaNaOf(both: readonly Both[]): string | undefined {
	const only = (labels: CalibrationLabel[]) =>
		new Set(labels).size === 1 ? labels[0] : undefined;
	const grader = only(both.map(({ grader }) => grader));
	if (grader === "tie") return "the grader gave no non-tie pick";
	if (grader) return `the grader picked ${grader} every time`;
	const person = only(both.map(({ person }) => person));
	return person ? `the person labelled ${person} every time` : undefined;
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
			...(kappaNaOf(both) ? { kappaNa: kappaNaOf(both) } : {}),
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
	const newest = all.at(-1);
	const open = openDrawOf(all);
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
	return (
		agreementOf(context, experiment, rubric, criterion)?.trust ??
		"not calibrated"
	);
}

/** A criterion's agreement with the person under the rubric in force; undefined when its labels were under other words. */
export function agreementOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
	criterion: string,
): CriterionAgreement | undefined {
	const set = carriedOf(context, experiment, rubric, criterion);
	if (!set) return undefined;
	const [row] = agreement(context, { ...set, criteria: [criterion] });
	return row && set.basis.rubric !== rubric.n
		? { ...row, fromRubric: set.basis.rubric }
		: row;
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
		return `${changed.join(", ")} not calibrated under rubric ${rubric.n}`;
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
	const agreed = rubric.criteria.flatMap(({ name }) => {
		const found = agreementOf(context, experiment, rubric, name);
		return found ? [[name, found] as const] : [];
	});
	const trust = Object.fromEntries(
		rubric.criteria.map(({ name }) => [
			name,
			agreed.find(([each]) => each === name)?.[1].trust ?? "not calibrated",
		]),
	);
	const golden = goldenFiguresOf(
		context.records.project.recordsFolder,
		rubric.criteria,
	);
	return {
		...(golden ? { golden } : {}),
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
		...(agreed.length
			? {
					agreement: Object.fromEntries(
						agreed.map(([name, { n, kappa, kappaCi, kappaNa, fromRubric }]) => [
							name,
							{
								n,
								kappa,
								kappaCi,
								...(kappaNa ? { kappaNa } : {}),
								...(fromRubric ? { fromRubric } : {}),
							},
						]),
					),
				}
			: {}),
	};
}

/** While a draw is labelled, a comparison of the baseline is shown without its pairs: the judges' picks would tell (D4, D6). */
export function withoutBaselinePicks<Detail extends ComparisonDetail>(
	context: ExperimentContext,
	detail: Detail,
): Detail {
	const experiment = context.records.experiments.get(
		Number(detail.experiment.replace("exp:", "")),
	);
	const isBaseline = detail.a === ORIGINAL || detail.b === ORIGINAL;
	if (!experiment || !isBaseline || !standingOf(context, experiment).open)
		return detail;
	return { ...detail, pairs: [] };
}

// ── the page ─────────────────────────────────────────────────────────────

/** A set's pair as the page shows it: its case and facts, both replies A first, the grader's reason by criterion. */
interface ShownPair {
	case: string;
	facts: CaseFacts;
	replies: [BlindReply, BlindReply];
	whyOf: (criterion: string) => string | undefined;
}

function shownPair(
	context: ExperimentContext,
	pair: CalibrationSetPair,
): ShownPair | undefined {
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
		case: held.case,
		facts: record.setup.facts[held.case] ?? { messages: [] },
		replies: [replyOf(pair.first), replyOf(otherOf(pair.first))],
		whyOf: (criterion) => {
			const why = graderWhyOf(held, criterion);
			return why && asShownSides(why, held.first === pair.first);
		},
	};
}

/** The pairs labelled otherwise on one criterion as the person reads them: case, both replies A first, the grader's why. */
export const disagreementRowsOf = (
	context: ExperimentContext,
	set: CalibrationSet,
	criterion: string,
): CalibrationDisagreement[] =>
	disagreementsOf(context, set, criterion).flatMap(
		({ pair, person, grader }) => {
			const shown = shownPair(context, pair);
			const why = shown?.whyOf(criterion);
			return shown
				? [
						{
							id: pair.id,
							case: shown.case,
							replies: shown.replies,
							person,
							grader,
							...(why ? { why } : {}),
						},
					]
				: [];
		},
	);

/** The grader's reason on a criterion: the pairwise judge's, else the single grader's flags. */
function graderWhyOf(pair: PairRecord, criterion: string): string | undefined {
	const said = pair.criteria?.[criterion]?.why;
	if (said) return said;
	const flags = (["a", "b"] as const).flatMap((side) =>
		(pair.single?.[side][criterion]?.flags ?? []).map(
			({ text, why }) => `${side === pair.first ? "1" : "2"}: “${text}” ${why}`,
		),
	);
	return flags.length ? flags.join("; ") : undefined;
}

/**
 * The judge's "1" / "2" (the reply it read first, second) as the person's A / B: the same when the judge's first is the
 * person's A (criterion-verdicts#D7). Only a digit standing for a side is renamed: `1:`, `reply 2`, `(1)`, `1 and 2`.
 */
export const asShownSides = (why: string, isSameOrder: boolean): string =>
	why.replace(
		/(?<=^|[\s;(])(?:(?:reply|answer|response) )?[12](?=[:),.]|\s(?:and|or|is|was|has)\b|$)|(?<=\b(?:and|or) )[12]\b/gi,
		(named) =>
			named.replace(/[12]$/, (side) =>
				(side === "1") === isSameOrder ? "A" : "B",
			),
	);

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
			.map(({ name, asks, scale, guardrail, grader }) => ({
				name,
				asks,
				...(scale ? { scale } : {}),
				...(guardrail ? { guardrail } : {}),
				grader,
			}));
	const set = shownSet && {
		n: shownSet.n,
		kind: shownSet.kind,
		at: shownSet.at,
		criteria: criteriaShown(shownSet.criteria),
		labelled: { count: labelledCount(shownSet), of: shownSet.pairs.length },
		...(shownSet.confirmed ? { confirmed: shownSet.confirmed } : {}),
		changes: shownSet.changes?.length ?? 0,
		pairs: labelledSetOf(context, experiment, rubric)
			? shownSet.pairs.flatMap(({ id: pairId, labels, ...pair }) => {
					const shown = shownPair(context, { id: pairId, labels, ...pair });
					return shown
						? [
								{
									id: pairId,
									case: shown.case,
									facts: shown.facts,
									replies: shown.replies,
									labels,
								},
							]
						: [];
				})
			: [],
	};
	const rows = rubric.criteria.flatMap(({ name }) => {
		const found = agreementOf(context, experiment, rubric, name);
		return found ? [found] : [];
	});
	const disagreements = rows
		.map(({ criterion }) => ({
			criterion,
			pairs: disagreementRowsOf(
				context,
				carriedOf(context, experiment, rubric, criterion) as CalibrationSet,
				criterion,
			),
		}))
		.filter(({ pairs }) => pairs.length > 0);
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
		checks: (rubric.checks ?? []).map(({ name, guardrail }) => ({
			name,
			...(guardrail ? { guardrail } : {}),
		})),
		...(due ? { due } : {}),
		...(set ? { set } : {}),
		...(rows.length && !standing.open ? { agreement: rows } : {}),
		...(disagreements.length && !standing.open ? { disagreements } : {}),
		...goldenOf(context.records.project.recordsFolder, rubric.criteria),
		...(standing.skipped
			? { skipped: { words: standing.skipped.words, at: standing.skipped.at } }
			: {}),
	};
}

/**
 * The draw a label goes to: the one being labelled, or else the newest one labelled while its words still hold, so the
 * person can go back and change a label after finishing; the agreement is worked out again on each read.
 */
function labelledSetOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: Rubric,
): CalibrationSet | undefined {
	const { open, newest } = standingOf(context, experiment);
	if (open) return open;
	if (!newest || newest.kind === "skip") return undefined;
	const set = newest as CalibrationSet;
	if (set.confirmed) return undefined;
	const now = basisOf(rubric, undefined).criteria;
	return set.criteria.every((name) => set.basis.criteria[name] === now[name])
		? set
		: undefined;
}

/** `POST /api/experiments/:id/calibration`: one label of the person's on the draw open now. */
export function calibrationLabelled(
	context: ExperimentContext,
	id: string,
	act: CalibrationLabelAct | CalibrationConfirmAct,
): CalibrationView | CalibrationRefused {
	const held = experimentRubricOf(context, id);
	if (!held) return { refused: `no experiment ${id} with a judged rubric` };
	const target = labelledSetOf(context, held.experiment, held.rubric);
	if (act?.act === "confirm") {
		if (!target || target.n !== act.n)
			return { refused: "no draw to confirm: it was confirmed or replaced" };
		if (!isLabelled(target))
			return {
				refused: `${target.pairs.length - labelledCount(target)} pairs still to label`,
			};
		context.records.calibrations.confirm(target.n);
		return calibrationView(context, id) as CalibrationView;
	}
	if (act?.act !== "label" || !target)
		return { refused: "no draw is being labelled" };
	const now = target.pairs.find((pair) => pair.id === act.id)?.labels[
		act.criterion
	];
	if (now !== act.was)
		return { refused: "this label changed meanwhile, in another tab" };
	const refusal = label(context, target, act.id, act.criterion, act.pick);
	return refusal ?? (calibrationView(context, id) as CalibrationView);
}

/** Both replies' translations, or none: one alone could tell them apart. */
export const translationsOf = (
	{ translations = {} }: ComparisonSetup,
	pair: PairRecord,
): Partial<Record<Side, string>> => {
	const [a, b] = [pair.a, pair.b].map((side) => translations[addressOf(side)]);
	return a && b ? { a, b } : {};
};
