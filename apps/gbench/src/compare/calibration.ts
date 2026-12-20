// The person's calibration of the LLM graders on node samples (node-replay#D14, ported from the tag's criterion-verdicts
// #D4–D8): pairs an experiment's comparisons judged, drawn blind (output A by lot) and shuffled, half where the judges
// split and half by lot, never from the test set; labelled A / tie / B one criterion per pass, each output read on the
// criterion's nodes through the comparison's reader; editable until confirmed. Then per criterion how far its grader agrees
// (Cohen's κ, its range by bootstrap), trusted from 0.6. Labels are keyed by the criterion's fingerprint: they carry across
// rubrics that left its words alone. Labels never reach a judge's file. Hides the draw, the κ range and the carry rules.
import { createHash, randomBytes } from "node:crypto";
import {
	CALIBRATION_PAIRS,
	CALIBRATION_TRUSTED_FROM,
	type CalibrationAct,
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
	reasonInNames,
} from "@graph-bench/contracts";
import type {
	CalibrationPairRecord,
	CalibrationSetRecord,
	ComparisonRecord,
	DrawnPair,
	JudgementRecord,
	Records,
} from "../records";
import { shuffled, sideByLot } from "./by-lot";
import { scriptsOf } from "./comparison-for";
import { answersNameOf } from "./judge-files";
import { type SampleText, samplesRead } from "./sample-reading";
import { pairSharesOf, type QuestionAnswers, sampleValues } from "./verdicts";

/** The experiment as calibration reads it (experiment/'s `ExperimentState` is one). */
export interface CalibratedExperiment {
	n: number;
	rubric: Pick<Rubric, "criteria">;
	/** The cases held back, by name: never asked. */
	heldBack?: readonly string[];
}

export interface CalibrationRefused {
	refused: string;
	next?: string[];
}

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const BOOTSTRAP_RESAMPLES = 1000;

type LlmCriterion = RubricCriterion & {
	grader: Exclude<CriterionGrader, "programmatic">;
};

const isLlmGraded = (criterion: RubricCriterion): criterion is LlmCriterion =>
	criterion.grader !== "programmatic";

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
const wordsNow = ({ rubric }: CalibratedExperiment): Record<string, string> =>
	Object.fromEntries(
		rubric.criteria
			.filter(isLlmGraded)
			.map((each) => [each.name, criterionFingerprint(each)]),
	);

// ── where it stands ──────────────────────────────────────────────────────

const isLabelledOn = (pair: CalibrationPairRecord, criterion: string) =>
	pair.labels[criterion] !== undefined;

/** Pairs with every criterion of the draw labelled. */
const labelledCount = (set: CalibrationSetRecord): number =>
	set.pairs.filter((pair) =>
		set.criteria.every((each) => isLabelledOn(pair, each)),
	).length;

export const isLabelled = (set: CalibrationSetRecord): boolean =>
	labelledCount(set) === set.pairs.length;

/** The draw still being labelled: the newest, while some label is missing. */
const openDrawOf = (
	records: Pick<Records, "calibrations">,
	experiment: number,
): CalibrationSetRecord | undefined => {
	const newest = records.calibrations.of(experiment).at(-1);
	return newest && !isLabelled(newest) ? newest : undefined;
};

const isTouched = ({ labels }: CalibrationPairRecord) =>
	Object.keys(labels).length > 0;

/** The pairs of a draw the person labelled, on one criterion at least. */
const touchedOf = (set: CalibrationSetRecord): CalibrationPairRecord[] =>
	set.pairs.filter(isTouched);

/** A criterion's labels under the questions in force: the newest finished draw given while its words were as now. */
export function carriedOf(
	records: Pick<Records, "calibrations">,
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
	records: Pick<Records, "calibrations" | "comparisons">,
	experiment: CalibratedExperiment,
): string[] {
	const names = experiment.rubric.criteria
		.filter(isLlmGraded)
		.map(({ name }) => name);
	const compared = records.comparisons
		.of(experiment.n)
		.findLast(({ setup }) => !setup.selfCheck && !setup.set);
	return names.filter((name) => {
		const held = carriedOf(records, experiment, name);
		// too few pairs to trust: asked again once another comparison brings more
		const isShort = held && held.pairs.length < LEAST_PAIRS;
		return !held || (isShort && compared && compared.at > held.at);
	});
}

// ── the grader's pick ────────────────────────────────────────────────────

const mean = (values: readonly number[]) =>
	values.reduce((sum, each) => sum + each, 0) / values.length;

/** What the grader said of one pair on one criterion, as the comparison's sides. */
interface GraderPick {
	pick: "a" | "b" | "tie";
	/** The judges' answers differ (NEW-5): the two orders picked differently, or the two grades differ by one; equal ones never. */
	split: boolean;
	why: (first: "a" | "b") => string | undefined;
}

function graderPickOf(
	comparison: ComparisonRecord,
	judgements: readonly JudgementRecord[],
	criterion: LlmCriterion,
	pair: DrawnPair,
): GraderPick | undefined {
	const { setup } = comparison;
	const { name } = criterion;
	const question = setup.criteria.find((each) => each.name === name);
	if (!question) return undefined;
	const input: QuestionAnswers = {
		setup,
		question,
		judgements: judgements.filter((each) => each.reading === name),
	};
	const whyOf = (from: string, item: string) =>
		input.judgements.find((each) => each.from === from && each.item === item)
			?.why;
	if (criterion.grader === "pairwise") {
		const shares = pairSharesOf(input).get(pair.id);
		if (!shares?.length) return undefined;
		const share = mean(shares);
		return {
			pick: share > 0.5 ? "a" : share < 0.5 ? "b" : "tie",
			split: shares.length === 2 && shares[0] !== shares[1],
			// the judge's own A / B are the person's when it read the pair in the same order
			why: (first) => {
				for (const file of setup.files)
					for (const item of file.items)
						if (
							file.reading === name &&
							"pair" in item &&
							item.pair === pair.id &&
							item.first === first
						)
							return whyOf(answersNameOf(file), item.id);
				return whyOf("settled", pair.id);
			},
		};
	}
	const grades = sampleValues(input, false);
	const [a, b] = [grades.get(pair.a), grades.get(pair.b)];
	if (a === undefined || b === undefined) return undefined;
	const gradeWhy = (sample: string) => {
		for (const file of setup.files)
			for (const item of file.items)
				if (
					file.reading === name &&
					"samples" in item &&
					!("again" in file && file.again) &&
					item.samples.includes(sample)
				)
					return whyOf(answersNameOf(file), item.id);
		return undefined;
	};
	return {
		pick: a === b ? "tie" : a > b ? "a" : "b",
		split: Math.abs(a - b) === 1,
		why: (first) => {
			const [shownA, shownB] =
				first === "a" ? [pair.a, pair.b] : [pair.b, pair.a];
			const gradeA = grades.get(shownA);
			const gradeB = grades.get(shownB);
			return `A ${gradeA}${gradeWhy(shownA) ? ` (${gradeWhy(shownA)})` : ""} · B ${gradeB}${gradeWhy(shownB) ? ` (${gradeWhy(shownB)})` : ""}`;
		},
	};
}

const labelOf = (
	pick: GraderPick["pick"],
	first: "a" | "b",
): CalibrationLabel => (pick === "tie" ? "tie" : pick === first ? "A" : "B");

// ── the draw ─────────────────────────────────────────────────────────────

/** A pair a comparison judged on every criterion of the draw, with the grader's picks. */
interface Candidate {
	comparison: ComparisonRecord;
	pair: DrawnPair;
	picks: Map<string, GraderPick>;
}

function candidatesOf(
	records: Records,
	experiment: CalibratedExperiment,
	criteria: readonly LlmCriterion[],
): Candidate[] {
	const now = wordsNow(experiment);
	const testCases = new Set(experiment.heldBack);
	const asked = new Set(
		records.calibrations
			.of(experiment.n)
			.flatMap(touchedOf)
			.map((pair) => `${pair.samples.a}\n${pair.samples.b}`),
	);
	const compared = records.comparisons.of(experiment.n);
	// a version against itself tells what noise looks like, not the versions: asked only while there is nothing else
	const versus = compared.filter(({ setup }) => !setup.selfCheck);
	return (versus.length ? versus : compared).flatMap((comparison) => {
		const { setup } = comparison;
		// judged under the same words as now, on every criterion asked
		const isSameWords = criteria.every(({ name }) => {
			const then = setup.criteria.find((each) => each.name === name);
			return then !== undefined && criterionFingerprint(then) === now[name];
		});
		if (!isSameWords) return [];
		const judgements = records.comparisons.judgements(comparison.n);
		// GP1 GUI-16: the same output on both sides (a settled tie) or a failed sample tells nothing of the grader: never drawn
		const failed = new Set(setup.failed?.map((each) => each.sample));
		const settled = new Set([
			...judgements
				.filter((each) => each.from === "settled")
				.map((each) => each.item),
			...setup.pairs
				.filter(({ a, b }) => failed.has(a) || failed.has(b))
				.map(({ id }) => id),
		]);
		return setup.pairs.flatMap((pair) => {
			// never asked before: the same two samples in any comparison
			const key = `${pair.a}\n${pair.b}`;
			if (testCases.has(pair.case) || asked.has(key) || settled.has(pair.id))
				return [];
			const picks = new Map<string, GraderPick>();
			for (const criterion of criteria) {
				const pick = graderPickOf(comparison, judgements, criterion, pair);
				if (!pick) return [];
				picks.set(criterion.name, pick);
			}
			asked.add(key);
			return [{ comparison, pair, picks }];
		});
	});
}

/** The reader a question's outputs were read through; none, the output as it is. */
const readerIn = ({ setup }: ComparisonRecord, question: string): string =>
	setup.criteria.find(({ name }) => name === question)?.reader ?? "";

/** Each pair's two outputs on each criterion's nodes, as its judges read them; a pair left out on one is dropped. */
function pairsShown(
	records: Records,
	candidates: readonly Candidate[],
	criteria: readonly LlmCriterion[],
): CalibrationPairRecord[] {
	const texts = new Map<string, SampleText>();
	for (const criterion of criteria)
		for (const [reader, held] of Map.groupBy(candidates, ({ comparison }) =>
			readerIn(comparison, criterion.name),
		)) {
			const samples = [
				...new Set(held.flatMap(({ pair }) => [pair.a, pair.b])),
			].flatMap((id) => records.samples.get(id) ?? []);
			for (const [id, text] of samplesRead(samples, criterion.nodes, {
				...scriptsOf(records, held[0]?.comparison.setup.experiment ?? 0),
				...(reader ? { name: reader } : {}),
			}))
				texts.set(`${reader}\n${criterion.name}\n${id}`, text);
		}
	return candidates.flatMap(({ comparison, pair, picks }) => {
		const isSplit = [...picks.values()].some(({ split }) => split);
		const first = sideByLot();
		const outputs: Record<string, [string, string]> = {};
		const grader: CalibrationPairRecord["grader"] = {};
		for (const criterion of criteria) {
			const reader = readerIn(comparison, criterion.name);
			const read = (id: string) =>
				texts.get(`${reader}\n${criterion.name}\n${id}`);
			const [a, b] = [read(pair.a), read(pair.b)];
			if (typeof a !== "string" || typeof b !== "string") return [];
			// the same output on both sides on this criterion's nodes: nothing to label (GP1 GUI-16)
			if (a.trim() === b.trim()) return [];
			outputs[criterion.name] = first === "a" ? [a, b] : [b, a];
			const pick = picks.get(criterion.name) as GraderPick;
			const why = pick.why(first);
			grader[criterion.name] = {
				label: labelOf(pick.pick, first),
				...(why ? { why } : {}),
			};
		}
		return [
			{
				id: randomBytes(4).toString("hex"),
				comparison: comparison.n,
				pair: pair.id,
				case: pair.case,
				samples: { a: pair.a, b: pair.b },
				first,
				half: isSplit ? ("split" as const) : ("random" as const),
				outputs,
				grader,
				labels: {},
			},
		];
	});
}

/** A pair's two texts on every criterion, whichever is shown first: the same question asked twice. */
const questionOf = (
	{ outputs }: Pick<CalibrationPairRecord, "outputs">,
	names = Object.keys(outputs),
): string =>
	JSON.stringify(
		[0, 1]
			.map((side) => names.toSorted().map((name) => outputs[name]?.[side]))
			.map((texts) => JSON.stringify(texts))
			.sort(),
	);

/** `count` of them, always from a case asked least so far, by lot among those. */
function spreadOverCases(
	from: readonly CalibrationPairRecord[],
	count: number,
	asked: Map<string, number>,
): CalibrationPairRecord[] {
	const left = shuffled(from);
	const timesOf = (pair: CalibrationPairRecord) => asked.get(pair.case) ?? 0;
	return Array.from({ length: Math.min(count, left.length) }, () => {
		const least = Math.min(...left.map(timesOf));
		const at = left.findIndex((pair) => timesOf(pair) === least);
		const [pair] = left.splice(at, 1) as [CalibrationPairRecord];
		asked.set(pair.case, least + 1);
		return pair;
	});
}

/**
 * Pairs on the criteria `wanted`, each question once and never one labelled before: half where the judges split, half by
 * lot from the rest, spread over the cases, shuffled; none when so few tell nothing. One no one labelled, its words no
 * longer asked, makes way.
 */
function draw(
	records: Records,
	experiment: CalibratedExperiment,
	wanted: readonly string[],
	instead?: CalibrationSetRecord,
): void {
	const criteria = experiment.rubric.criteria
		.filter(isLlmGraded)
		.filter(({ name }) => wanted.includes(name));
	const names = criteria.map(({ name }) => name);
	const now = wordsNow(experiment);
	const asked = new Set(
		records.calibrations
			.of(experiment.n)
			.flatMap(touchedOf)
			.map((pair) => questionOf(pair, names)),
	);
	const open = candidatesOf(records, experiment, criteria);
	const distinct = pairsShown(records, shuffled(open), criteria).filter(
		(pair) => {
			const question = questionOf(pair, names);
			return !asked.has(question) && asked.add(question);
		},
	);
	if (distinct.length < LEAST_PAIRS) return;
	if (instead && !touchedOf(instead).length)
		records.calibrations.remove(instead.n);
	const cases = new Map<string, number>();
	const split = spreadOverCases(
		distinct.filter(({ half }) => half === "split"),
		Math.ceil(CALIBRATION_PAIRS / 2),
		cases,
	);
	const rest = spreadOverCases(
		distinct.filter((pair) => !split.includes(pair)),
		CALIBRATION_PAIRS - split.length,
		cases,
	).map((pair) => ({ ...pair, half: "random" as const }));
	records.calibrations.add(experiment.n, {
		criteria: names,
		words: Object.fromEntries(names.map((name) => [name, now[name] as string])),
		pairs: shuffled([...split, ...rest]),
	});
}

/**
 * The pairs the person may label, ready on the page once there are enough: drawn while a question's judge is not checked
 * under its words as they are now, one whose words changed drawn again. Nothing asks for them, and fewer than can tell are
 * not offered.
 */
export function offerPairs(
	records: Records,
	experiment: CalibratedExperiment,
): void {
	const open = openDrawOf(records, experiment.n);
	if (open && editableDrawOf(records, experiment)) return;
	const due = dueCriteria(records, experiment);
	if (due.length) draw(records, experiment, due, open);
}

// ── agreement ────────────────────────────────────────────────────────────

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
	records: Pick<Records, "calibrations">,
	experiment: CalibratedExperiment,
): CriterionAgreement[] {
	return experiment.rubric.criteria.filter(isLlmGraded).flatMap(({ name }) => {
		const set = carriedOf(records, experiment, name);
		return set ? [agreementOn(set, name)] : [];
	});
}

/** Each LLM judge of a comparison against the person's labels, by criterion, as it was worded there. */
export function judgesOf(
	records: Pick<Records, "calibrations">,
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
	records: Pick<Records, "calibrations" | "comparisons">,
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
							...(why ? { why: reasonInNames(why, "a", a, b) } : {}),
						},
					];
				},
			);
			return found.length ? [[name, found]] : [];
		}),
	);
}

// ── the page ─────────────────────────────────────────────────────────────

/** The draw a label goes to: the one being labelled, else the newest while unconfirmed and its words still hold. */
function editableDrawOf(
	records: Pick<Records, "calibrations">,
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
	records: Pick<Records, "samples">,
	{ samples }: CalibrationPairRecord,
): { input?: unknown } {
	const sources = records.samples.get(samples.a)?.sources;
	return sources === undefined || sources === null ? {} : { input: sources };
}

/** `GET /api/experiments/:n/calibration`. While a draw is labelled no figure of the grader is shown. */
export function calibrationView(
	records: Pick<Records, "calibrations" | "comparisons" | "samples">,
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

/** `POST /api/experiments/:n/calibration`: one label on the editable draw, or its confirm (only once wholly labelled). */
export function calibrationActed(
	records: Pick<Records, "calibrations" | "comparisons" | "samples">,
	experiment: CalibratedExperiment,
	act: CalibrationAct,
): CalibrationView | CalibrationRefused {
	const target = editableDrawOf(records, experiment);
	if (act.act === "confirm") {
		if (!target || target.n !== act.n)
			return { refused: "no draw to confirm: it was confirmed or replaced" };
		if (!isLabelled(target))
			return {
				refused: `${target.pairs.length - labelledCount(target)} pairs still to label`,
			};
		records.calibrations.confirm(target.n);
		return calibrationView(records, experiment);
	}
	if (!target)
		return {
			refused:
				"no draw is open to labels: the newest is confirmed or its words changed",
		};
	if (!LABELS.includes(act.pick)) return { refused: "a label is A, B or tie" };
	if (!target.criteria.includes(act.criterion))
		return { refused: `${act.criterion} is not labelled in this draw` };
	const pair = target.pairs.find((each) => each.id === act.id);
	if (!pair) return { refused: "no such pair in this draw" };
	if (pair.labels[act.criterion] !== act.was)
		return { refused: "this label changed meanwhile, in another tab" };
	records.calibrations.label(target.n, act.id, act.criterion, act.pick);
	return calibrationView(records, experiment);
}
