// The person's calibration of the LLM graders on node samples (node-replay#D14, ported from the tag's criterion-verdicts
// #D4–D8): pairs an experiment's comparisons judged, drawn blind (output A by lot) and shuffled, half where the judges
// split and half by lot, never from the test set; labelled A / tie / B one criterion per pass, each output read on the
// criterion's nodes through the comparison's reader; editable until confirmed. Then per criterion how far its grader agrees
// (Cohen's κ, its range by bootstrap), trusted from 0.6. Labels are keyed by the criterion's fingerprint: they carry across
// rubrics that left its words alone. Labels never reach a judge's file. Hides the κ range and the carry
// rules; the draw and the labels taken are the machinery's (`calibration-draw.ts`).
import { createHash } from "node:crypto";
import {
	CALIBRATION_TRUSTED_FROM,
	type CalibrationCriterion,
	type CalibrationDisagreement,
	type CalibrationLabel,
	type CalibrationTrust,
	type CalibrationView,
	type CriterionAgreement,
	type CriterionGrader,
	type HalfAgreement,
	type JudgeStanding,
	LEAST_PAIRS,
	type Rubric,
	type RubricCriterion,
	reasonWithLetters,
} from "@graph-bench/contracts";
import type {
	CalibrationPairRecord,
	CalibrationSetRecord,
	ComparisonRecord,
	RecordsReader,
} from "../../records/reader";

/** The experiment as calibration reads it (experiment/'s `ExperimentState` is one). */
export interface CalibratedExperiment {
	n: number;
	rubric: Pick<Rubric, "criteria">;
}

export const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];

const BOOTSTRAP_RESAMPLES = 1000;

export type LlmCriterion = RubricCriterion & {
	grader: Exclude<CriterionGrader, "programmatic">;
};

export const isLlmGraded = (
	criterion: RubricCriterion,
): criterion is LlmCriterion => criterion.grader !== "programmatic";

const fingerprint = (value: unknown): string =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

/** What a criterion's graders are told of it: its question, anchors, grader and nodes. */
export const criterionFingerprint = ({
	asks,
	scale,
	grader,
	nodes,
}: RubricCriterion): string => fingerprint({ asks, scale, grader, nodes });

/** What the graders are told now, by criterion. */
export const wordsNow = ({
	rubric,
}: CalibratedExperiment): Record<string, string> =>
	Object.fromEntries(
		rubric.criteria
			.filter(isLlmGraded)
			.map((each) => [each.name, criterionFingerprint(each)]),
	);

const isLabelledOn = (pair: CalibrationPairRecord, criterion: string) =>
	pair.labels[criterion] !== undefined;

/** Pairs with every criterion of the draw labelled. */
export const labelledCount = (set: CalibrationSetRecord): number =>
	set.pairs.filter((pair) =>
		set.criteria.every((each) => isLabelledOn(pair, each)),
	).length;

export const isLabelled = (set: CalibrationSetRecord): boolean =>
	labelledCount(set) === set.pairs.length;

/** The draw still being labelled: the newest, while some label is missing. */
export const openDrawOf = (
	records: Pick<RecordsReader, "calibrations">,
	experiment: number,
): CalibrationSetRecord | undefined => {
	const newest = records.calibrations.of(experiment).at(-1);
	return newest && !isLabelled(newest) ? newest : undefined;
};

const isTouched = ({ labels }: CalibrationPairRecord) =>
	Object.keys(labels).length > 0;

/** The pairs of a draw the person labelled, on one criterion at least. */
export const touchedOf = (set: CalibrationSetRecord): CalibrationPairRecord[] =>
	set.pairs.filter(isTouched);

/** A criterion's labels under the questions in force: the newest finished draw given while its words were as now. */
export function carriedOf(
	records: Pick<RecordsReader, "calibrations">,
	experiment: CalibratedExperiment,
	criterion: string,
): CalibrationSetRecord | undefined {
	const now = wordsNow(experiment)[criterion];
	if (!now) return undefined;
	return records.calibrations
		.of(experiment.n)
		.filter(
			(set) =>
				isLabelled(set) &&
				set.criteria.includes(criterion) &&
				set.words[criterion] === now,
		)
		.at(-1);
}

/** The LLM-graded criteria a new draw asks: those no labels are carried of. */
export function dueCriteria(
	records: Pick<RecordsReader, "calibrations" | "comparisons">,
	experiment: CalibratedExperiment,
): string[] {
	const names = experiment.rubric.criteria
		.filter(isLlmGraded)
		.map(({ name }) => name);
	const compared = records.comparisons
		.of(experiment.n)
		.findLast(({ setup }) => !setup.selfCheck && !setup.isConfirming);
	return names.filter((name) => {
		const held = carriedOf(records, experiment, name);
		// too few pairs to trust: asked again once another comparison brings more
		const isShort = held && held.pairs.length < LEAST_PAIRS;
		return !held || (isShort && compared && compared.at > held.at);
	});
}

interface Both {
	person: CalibrationLabel;
	grader: CalibrationLabel;
	half: CalibrationPairRecord["half"];
}

/** A seeded draw for the bootstrap: the same labels give the same range. */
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

/** Cohen's κ on A / tie / B. */
export function kappaOf(both: readonly Both[]): number {
	if (!both.length) return 0;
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
	if (!both.length) return [0, 0];
	const random = seeded(seed);
	const kappas = Array.from({ length: BOOTSTRAP_RESAMPLES }, () =>
		kappaOf(both.map(() => both[Math.floor(random() * both.length)] as Both)),
	).sort((one, other) => one - other);
	const at = (share: number) =>
		kappas[
			Math.min(kappas.length - 1, Math.floor(share * kappas.length))
		] as number;
	// the range as it would be with one more pair labelled otherwise: labels that all agree still leave room for one
	const apart: Both = { person: "A", grader: "B", half: "random" };
	return [Math.min(at(0.025), kappaOf([...both, apart])), at(0.975)];
}

const halfOf = (both: readonly Both[]): HalfAgreement => ({
	n: both.length,
	agreement: shareOf(
		both.filter(({ person, grader }) => person === grader).length,
		both.length,
	),
	kappa: kappaOf(both),
});

/** Why κ tells nothing: one side gave one label every time. */
function kappaNaOf(both: readonly Both[]): string | undefined {
	const only = (labels: CalibrationLabel[]) =>
		new Set(labels).size === 1 ? labels[0] : undefined;
	const grader = only(both.map(({ grader }) => grader));
	if (grader) return `the grader picked ${grader} every time`;
	const person = only(both.map(({ person }) => person));
	return person ? `the person labelled ${person} every time` : undefined;
}

const bothOf = (set: CalibrationSetRecord, criterion: string) =>
	set.pairs.flatMap((pair) => {
		const person = pair.labels[criterion];
		const grader = pair.grader[criterion]?.label;
		return person && grader ? [{ person, grader, half: pair.half, pair }] : [];
	});

/** Under so few pairs κ moves by half a point on one label: it trusts nothing, whatever it reads. */
const trustOf = (kappa: number, pairs: number): CalibrationTrust => {
	if (kappa < CALIBRATION_TRUSTED_FROM) return "not trusted";
	return pairs < LEAST_PAIRS ? "too few pairs" : "trusted";
};

/** How far one criterion's grader agrees with the person on a draw. */
export function agreementOn(
	set: CalibrationSetRecord,
	criterion: string,
): CriterionAgreement {
	const both = bothOf(set, criterion);
	const decided = both.filter(
		({ person, grader }) => person !== "tie" && grader !== "tie",
	);
	const kappa = kappaOf(both);
	const kappaNa = kappaNaOf(both);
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
		...(kappaNa ? { kappaNa } : {}),
		confusion: Object.fromEntries(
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
		) as CriterionAgreement["confusion"],
		half: {
			random: halfOf(both.filter(({ half }) => half === "random")),
			split: halfOf(both.filter(({ half }) => half === "split")),
		},
		trust: trustOf(kappa, both.length),
	};
}

/** Each LLM-graded criterion's agreement under the questions in force, where its labels carry. */
function agreementsOf(
	records: Pick<RecordsReader, "calibrations">,
	experiment: CalibratedExperiment,
): CriterionAgreement[] {
	return experiment.rubric.criteria.filter(isLlmGraded).flatMap(({ name }) => {
		const set = carriedOf(records, experiment, name);
		return set ? [agreementOn(set, name)] : [];
	});
}

/** Each LLM judge of a comparison against the person's labels, by criterion, as it was worded there. */
export function judgesOf(
	records: Pick<RecordsReader, "calibrations">,
	{ setup }: Pick<ComparisonRecord, "setup">,
): Record<string, JudgeStanding> {
	if (setup.selfCheck) return {};
	const { criteria } = setup;
	const agreed = new Map(
		agreementsOf(records, {
			n: setup.experiment,
			rubric: { criteria },
		}).map((each) => [each.criterion, each]),
	);
	return Object.fromEntries(
		criteria.filter(isLlmGraded).map(({ name }): [string, JudgeStanding] => {
			const { trust, n: of = 0, agreement = 0 } = agreed.get(name) ?? {};
			return trust === "trusted" || trust === "not trusted"
				? [
						name,
						{
							standing: trust === "trusted" ? "agrees" : "disagrees",
							same: Math.round(agreement * of),
							of,
						},
					]
				: [name, { standing: "unchecked" }];
		}),
	);
}

/** The pairs the person and the grader labelled otherwise on one criterion, as the person reads them. */
const disagreementsOn = (
	set: CalibrationSetRecord,
	criterion: string,
): CalibrationDisagreement[] =>
	bothOf(set, criterion)
		.filter(({ person, grader }) => person !== grader)
		.map(({ pair, person, grader }) => {
			const why = pair.grader[criterion]?.why;
			return {
				id: pair.id,
				case: pair.case,
				outputs: pair.outputs[criterion] as [string, string],
				person,
				grader,
				...(why ? { why } : {}),
			};
		});

/** A pair of a version the person and a judge chose otherwise on, in the versions' names. */
interface LabelledOtherwise {
	case: string;
	person: string;
	judge: string;
	why?: string;
}

/** Where the person's labels and a comparison's judges differ on the version it is of, by question. */
export function labelledOtherwise(
	records: Pick<RecordsReader, "calibrations" | "comparisons">,
	{ setup }: Pick<ComparisonRecord, "setup">,
): Record<string, LabelledOtherwise[]> {
	const { criteria, b: version } = setup;
	const experiment: CalibratedExperiment = {
		n: setup.experiment,
		rubric: { criteria },
	};
	return Object.fromEntries(
		criteria.filter(isLlmGraded).flatMap(({ name }) => {
			const set = carriedOf(records, experiment, name);
			const found = (set ? bothOf(set, name) : []).flatMap(
				({ pair, person, grader }) => {
					const shown = records.comparisons.get(pair.comparison)?.setup;
					if (person === grader || shown?.b !== version) return [];
					const [a, b] =
						pair.first === "a" ? [shown.a, shown.b] : [shown.b, shown.a];
					const chosen = { A: a, B: b, tie: "neither" };
					const why = pair.grader[name]?.why;
					return [
						{
							case: pair.case,
							person: chosen[person],
							judge: chosen[grader],
							...(why ? { why: reasonWithLetters(why, "a", a, b) } : {}),
						},
					];
				},
			);
			return found.length ? [[name, found]] : [];
		}),
	);
}

/** The draw a label goes to: the one being labelled, else the newest while unconfirmed and its words still hold. */
export function editableDrawOf(
	records: Pick<RecordsReader, "calibrations">,
	experiment: CalibratedExperiment,
): CalibrationSetRecord | undefined {
	const newest = records.calibrations.of(experiment.n).at(-1);
	if (!newest || newest.confirmed) return undefined;
	const now = wordsNow(experiment);
	return newest.criteria.every((name) => newest.words[name] === now[name])
		? newest
		: undefined;
}

const criterionShown = (criterion: LlmCriterion): CalibrationCriterion => ({
	name: criterion.name,
	asks: criterion.asks,
	grader: criterion.grader,
	nodes: criterion.nodes,
	...(criterion.scale ? { scale: criterion.scale } : {}),
	...(criterion.guardrail ? { guardrail: criterion.guardrail } : {}),
});

/** The case's recorded input, as the pair's first sample was replayed from it: for the person, never a judge. */
function caseInputOf(
	records: Pick<RecordsReader, "samples">,
	{ samples }: CalibrationPairRecord,
): { input?: unknown } {
	const sources = records.samples.get(samples.a)?.sources;
	return sources === undefined || sources === null ? {} : { input: sources };
}

/** `GET /api/experiments/:n/calibration`. While a draw is labelled no figure of the grader is shown. */
export function calibrationView(
	records: Pick<RecordsReader, "calibrations" | "comparisons" | "samples">,
	experiment: CalibratedExperiment,
): CalibrationView {
	const criteria = experiment.rubric.criteria.filter(isLlmGraded);
	const open = openDrawOf(records, experiment.n);
	const newest = records.calibrations.of(experiment.n).at(-1);
	const editable = editableDrawOf(records, experiment);
	const agreement = open ? [] : agreementsOf(records, experiment);
	const disagreements = agreement.flatMap(({ criterion }) => {
		const set = carriedOf(records, experiment, criterion);
		const pairs = set ? disagreementsOn(set, criterion) : [];
		return pairs.length ? [{ criterion, pairs }] : [];
	});
	const shown = open ?? newest;
	return {
		experiment: experiment.n,
		state: open ? "labelling" : agreement.length ? "done" : "not calibrated",
		criteria: criteria.map(criterionShown),
		...(shown
			? {
					set: {
						n: shown.n,
						at: shown.at,
						criteria: criteria
							.filter(({ name }) => shown.criteria.includes(name))
							.map(criterionShown),
						labelled: { count: labelledCount(shown), of: shown.pairs.length },
						...(shown.confirmed ? { confirmed: shown.confirmed } : {}),
						changes: shown.changes?.length ?? 0,
						pairs:
							editable?.n === shown.n
								? shown.pairs.map((pair) => ({
										id: pair.id,
										case: pair.case,
										outputs: pair.outputs,
										...caseInputOf(records, pair),
										labels: pair.labels,
									}))
								: [],
					},
				}
			: {}),
		...(agreement.length ? { agreement } : {}),
		...(disagreements.length ? { disagreements } : {}),
	};
}
