// The pairs offered to the person to label, drawn blind from what the judges read, and the person's labels taken.
import { randomBytes } from "node:crypto";
import {
	CALIBRATION_PAIRS,
	type CalibrationAct,
	type CalibrationLabel,
	type CalibrationView,
	LEAST_PAIRS,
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
import {
	type CalibratedExperiment,
	calibrationView,
	criterionFingerprint,
	dueCriteria,
	editableDrawOf,
	isLabelled,
	isLlmGraded,
	LABELS,
	type LlmCriterion,
	labelledCount,
	openDrawOf,
	touchedOf,
	wordsNow,
} from "./reading/calibration";
import { scriptsOf } from "./reading/experiment-scripts";
import { answersNameOf } from "./reading/judges-answers";
import { type SampleText, samplesRead } from "./reading/sample-reading";
import {
	pairSharesOf,
	type QuestionAnswers,
	sampleValues,
} from "./reading/verdicts";

export interface CalibrationRefused {
	refused: string;
	next?: string[];
}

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
			if (asked.has(key) || settled.has(pair.id)) return [];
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
