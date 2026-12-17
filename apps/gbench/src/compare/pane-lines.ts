// A comparison opened, as the page's pane says it: what it found, what was decided on it and by whom, the peers' opinions,
// what was changed, both grades by criterion, the checks, how sure, then its pairs, the lost ones first.
import {
	type ComparedPair,
	type Comparison,
	type ComparisonDetail,
	type ComparisonNumbers,
	type Count,
	type CriterionStep,
	casesOutOf,
	checkWords,
	criteriaDiffering,
	DECISION_WORDS,
	type ExperimentComparisons,
	guardrailsWords,
	type MandateCheck,
	pairsByCase,
	sentRows,
	sharePercent,
	signedGrade,
	worseFirst,
} from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import { Lab, type LabReadContext } from "../lab";
import { plural } from "../lib/plural";
import type { ComparisonRecord } from "../records";
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail } from "./compare-reads";
import { correctionLines, untrustedWords } from "./corrections";
import { CAVEAT_WORDS, evidenceRows } from "./evidence-words";
import {
	CONFIRMATION_WORDS,
	decidedWords,
	labelOf,
	numberOf,
	verdictWords,
} from "./overview-lines";

const ofAll = ({ count, of }: Count) => `${sharePercent(count / of)} %`;

/** The evidence line, `Δ +0.8 · 7.9 vs 7.1 of 10`, a row per criterion, and what it needs said beside. */
function verdictLines(
	held: ExperimentComparisons,
	comparison: Comparison,
	numbers: ComparisonNumbers,
): string[] {
	const { grades, cases, caveat } = numbers;
	const inForce = held.rubrics.at(-1)?.n;
	const { calibration, leftOut, earlier = [] } = comparison;
	const isCalibrating = calibration !== undefined && !calibration.found;
	return [
		[
			// the agent is told what was found, as ever; the human is not, while they calibrate
			isCalibrating
				? `${comparison.kind === "look" ? "pilot, " : ""}${numbers.evidenceLine}`
				: verdictWords(comparison),
			!isCalibrating && untrustedWords(comparison),
			grades &&
				`Δ ${signedGrade(grades.value)} · ${grades.a.toFixed(1)} vs ${grades.b.toFixed(1)} of 10`,
			casesOutOf(comparison),
			inForce !== undefined &&
				comparison.rubric < inForce &&
				`under rubric ${comparison.rubric}`,
			grades &&
				grades.cases < cases &&
				`graded in ${grades.cases} of ${cases} cases`,
		]
			.filter(Boolean)
			.join("  "),
		...(comparison.imported
			? [
					`imported · judged outside the bench · ${comparison.imported.judge}${comparison.imported.blind ? "" : ", not blind"}${grades ? "" : " · picks only"}${numbers.consistency ? ` · consistency ${ofAll(numbers.consistency)}` : ""}`,
				]
			: []),
		...(comparison.again
			? [
					`the samples of compare:${comparison.again} by rubric ${comparison.rubric}: its grades are not set against these`,
				]
			: []),
		...evidenceRows(numbers.evidence),
		...(numbers.pickedTwice
			? [
					`${numbers.pickedTwice} pairs were picked twice, not the same: the first pick counts`,
				]
			: []),
		...(caveat ? [`read with care: ${CAVEAT_WORDS[caveat]}`] : []),
		...[
			guardrailsWords(numbers.guardrails, {
				a: labelOf(held, comparison.a),
				b: labelOf(held, comparison.b),
			}),
		].filter((line): line is string => line !== undefined),
		...(numbers.checks?.length
			? [
					`scripts: ${numbers.checks
						.map((step) =>
							checkWords(step, {
								a: labelOf(held, comparison.a),
								b: labelOf(held, comparison.b),
							}),
						)
						.join("; ")}`,
				]
			: []),
		...barLines(numbers, {
			a: labelOf(held, comparison.a),
			b: labelOf(held, comparison.b),
		}),
		...(leftOut
			? [
					`left out: ${leftOut.a} of ${labelOf(held, comparison.a)}, ${leftOut.b} of ${labelOf(held, comparison.b)}: ${leftOut.why.join("; ")}`,
				]
			: []),
		...(comparison.unpaired
			? [
					`no pick on: ${comparison.unpaired.map((each) => `${each.case} (${each.why.startsWith("left out") ? "left out" : each.why})`).join(", ")}`,
				]
			: []),
		...(earlier.length
			? [
					// evidence found at the third try says less
					`comparison ${earlier.length + 1} of these two: before it ${earlier.map(({ n }) => `compare:${n}`).join(", ")}`,
				]
			: []),
		...correctionLines(comparison, labelOf(held, comparison.a)),
	];
}

/** What was decided on it, by whom and why; the peers' opinions of its version. */
function decidedLines(
	held: ExperimentComparisons,
	comparison: Comparison,
): string[] {
	const decision = held.decisions.findLast(
		(each) => each.comparison === comparison.n,
	);
	const version = held.versions.find((each) => each.key === comparison.a);
	return [
		...(decision
			? [
					`decided: ${decidedWords(decision)}${decision.confirmation ? `, ${CONFIRMATION_WORDS[decision.confirmation.state]}` : ""}: "${decision.humanWords ?? decision.words}"${decision.humanWords ? `; the agent's reason: "${decision.words}"` : ""}`,
				]
			: []),
		...(version?.opinions ?? []).map(
			(opinion) =>
				`peer ${opinion.by}: ${DECISION_WORDS[opinion.kind]}, "${opinion.words}"`,
		),
	];
}

/** How a criterion was graded, after its name: ` (dedicated judge, 1-5, guardrail)`; nothing for the picking judge's 1 to 10. */
const criterionMark = ({
	own,
	top,
	guardrail,
}: Pick<
	ComparisonNumbers["criteria"][number],
	"own" | "top" | "guardrail"
>) => {
	const marks = [
		own && "single grader",
		top && `1-${top}`,
		guardrail && "guardrail",
	].filter(Boolean);
	return marks.length ? ` (${marks.join(", ")})` : "";
};

/** The rubric's criteria, both grades and the difference; then the checks that differ, the others in one line. */
function rubricTable(
	held: ExperimentComparisons,
	comparison: Comparison,
	numbers: ComparisonNumbers,
	scripts: MandateCheck[],
): string[] {
	const [a, b] = [numberOf(held, comparison.a), numberOf(held, comparison.b)];
	const checksOf = (key: string) =>
		held.versions.find((version) => version.key === key)?.checks ?? [];
	// every check of the rubric, graded or not yet: a program's pass or fail beside the judges' grades
	const names = [
		...new Set([
			...scripts.filter(({ by }) => by === "script").map(({ name }) => name),
			...checksOf(comparison.a).map(({ name }) => name),
		]),
	].filter((name) => !numbers.checks?.some((each) => each.name === name));
	const checks = names.map((name) => ({
		name,
		check: checksOf(comparison.a).find((each) => each.name === name),
		other: checksOf(comparison.b).find((each) => each.name === name),
	}));
	const countText = (count: Count | undefined) =>
		count ? `${count.count} of ${count.of}` : "not graded";
	const share = ({ count, of }: Count) => Math.round((100 * count) / of);
	const rule = (name: string) =>
		scripts.find((each) => each.name === name && each.by === "script")
			?.passesWhen;
	const rows = [
		[`rubric ${comparison.rubric}`, a, b, "Δ", ""],
		...numbers.criteria.map((step) => [
			`  ${step.name}${criterionMark(step)}`,
			step.a.toFixed(1),
			step.b.toFixed(1),
			`${signedGrade(step.value)}${step.clear ? "" : " n.s."}`,
			`99 % CI ${signedGrade(step.low)} to ${signedGrade(step.high)}${step.cases < numbers.cases ? `, ${step.cases} cases graded` : ""}`,
		]),
		// the bench's scripts on these very pairs
		...(numbers.checks ?? []).map((step) => [
			`  ${step.name} (script${step.guardrail ? ", guardrail" : ""})`,
			`${step.a.count} of ${step.a.of}`,
			`${step.b.count} of ${step.b.of}`,
			step.guardrail && step.worse
				? `worse for ${step.worse === "a" ? a : b}`
				: "",
			scripts.find((each) => each.name === step.name)?.script ?? "",
		]),
		// the checks are rows of the same table: a program's pass or fail beside the judges' grades
		...checks.map(({ name, check, other }) => [
			`  ${name} (check)`,
			countText(check),
			countText(other),
			!check || !other
				? ""
				: share(check) === share(other)
					? "equal"
					: `${share(other)} % → ${share(check)} %`,
			rule(name) ?? "",
		]),
	];
	const widths = [0, 1, 2, 3].map((at) =>
		Math.max(...rows.map((row) => (row[at] ?? "").length)),
	);
	return rows.map((row) =>
		row
			.map((cell, at) => (at < 4 ? cell.padEnd(widths[at] ?? 0) : cell))
			.join("  ")
			.trimEnd(),
	);
}

/** Each bar of the rubric, each side met or below: read beside the verdict, never deciding it. */
export function barLines(
	numbers: Pick<ComparisonNumbers, "criteria" | "checks">,
	label: Record<"a" | "b", string>,
): string[] {
	const steps = [...numbers.criteria, ...(numbers.checks ?? [])].filter(
		(step) => step.bar,
	);
	if (!steps.length) return [];
	const side = (bar: NonNullable<CriterionStep["bar"]>, which: "a" | "b") =>
		`${label[which]} ${bar.met[which] ? "meets bar" : "below bar"} (${bar[which].count}/${bar[which].of})`;
	return [
		`bars: ${steps
			.map((step) => {
				const bar = step.bar as NonNullable<CriterionStep["bar"]>;
				const at = `${bar.threshold.min !== undefined ? `≥ ${bar.threshold.min} on ` : ""}${Math.round(bar.threshold.share * 100)} %`;
				return `${step.name} ${at}: ${side(bar, "a")} · ${side(bar, "b")}`;
			})
			.join("; ")}`,
	];
}

/** How far to trust it: the win rate, then what could make it doubtful. */
function howSureLines(
	held: ExperimentComparisons,
	comparison: Comparison,
	numbers: ComparisonNumbers,
): string[] {
	const { judges, failed, selfCheck, choseBy, messagesLeftOut, sourced } =
		comparison;
	const { words, longer, alike, second, pairs, answersEach, grades } = numbers;
	const bias = second && second.count / second.of;
	const instructions = held.rubrics.find(
		(each) => each.n === comparison.rubric,
	)?.judge;
	const count = numbers.cases;
	// an import's judge is no judge of the bench's: its biases are said whatever they are, as nobody else read its pairs
	const { imported } = comparison;
	const lines = [
		`cases ${numbers.cases}${answersEach ? `, ${plural(answersEach, "sample")} each` : ""}: ${plural(count, "case")} read${pairs.noPick ? `, ${pairs.noPick} pairs with no pick` : ""}`,
		longer &&
			(imported || longer.count > 0.6 * longer.of) &&
			`length bias ${ofAll(longer)}, 50 is none; ${Math.round(words.a)} words against ${Math.round(words.b)}${alike ? `; win rate at equal length ${sharePercent(alike.share)} % (${plural(alike.pairs, "pair")})` : "; no two are about as long"}`,
		second &&
			bias !== undefined &&
			(imported || bias > 0.6 || bias < 0.4) &&
			`position bias ${ofAll(second)}, 50 is none`,
		failed.a + failed.b > 0 &&
			`failed: ${failed.a} of ${numberOf(held, comparison.a)}, ${failed.b} of ${numberOf(held, comparison.b)}: left out`,
		`${imported ? `judge ${imported.judge}, outside the bench${imported.blind ? ", blind" : ", not blind"}` : `judges ${judges.of}, blind`}${instructions ? `; instructions ${instructions}` : ""}${comparison.replies ? `; the replies as their reader sees them, by ${comparison.replies}` : ""}${messagesLeftOut > 0 ? (sourced ? `; ${plural(messagesLeftOut, "message")} differ and were kept from the judges; your sources stand in on ${sourced.count} of ${sourced.of} cases` : `; ${plural(messagesLeftOut, "message")} that differ kept from them: a fact in them goes with --sources`) : ""}`,
		selfCheck &&
			`self-check compare:${selfCheck.n}: ${selfCheck.share === undefined ? "" : `win rate ${sharePercent(selfCheck.share)} %, `}consistency ${ofAll(selfCheck)}`,
		choseBy &&
			`the samples of ${labelOf(held, comparison[choseBy.side])} are those that chose it (compare:${choseBy.n}): its luck is in this`,
	];
	return [
		`how sure: per criterion, win rate on cases with its 95 % CI, a tie as half, 50 is even${grades ? `; Δ ${signedGrade(grades.value)}, 95 % CI ${signedGrade(grades.low)} to ${signedGrade(grades.high)}` : ""}`,
		...lines.flatMap((line) => (line ? [`  ${line}`] : [])),
	];
}

/** A criterion's pick for `a`, as a pair row says it. */
const PICK_WORDS = { a: "won", b: "lost", tie: "tied" } as const;

/** How many passages dedicated judges flagged on each side: `  flagged 3 vs 0`; nothing when none. */
const flagsCount = ({ a, b }: ComparedPair): string =>
	a.flags?.length || b.flags?.length
		? `  flagged ${a.flags?.length ?? 0} vs ${b.flags?.length ?? 0}`
		: "";

/** A case a line, the worse first, its pairs under it: each sample's call and address, reused or not, the pick and why. */
export function pairRows(
	held: ExperimentComparisons,
	detail: ComparisonDetail,
	labOf: (address: string) => string | undefined,
): string[] {
	const cases = pairsByCase(detail.pairs).sort(worseFirst);
	const side = (pair: ComparedPair, of: "a" | "b") =>
		`${numberOf(held, detail[of])} call ${pair[of].call} ${pair[of].address}${pair[of].reused ? " reused" : ""}`;
	return [
		`pairs, ${plural(detail.pairs.length, "pair")} on ${plural(cases.length, "case")}, the worse first:`,
		...cases.flatMap((each) => {
			const lab = each.pairs[0] && labOf(each.pairs[0].a.address);
			return [
				`  ${each.case}${lab && lab !== each.case ? ` (lab ${lab})` : ""}  ${each.won} W · ${each.lost} L · ${each.tied} T${each.apart === undefined ? "" : `  ${signedGrade(each.apart)}`}`,
				...each.pairs.map(
					(pair) =>
						`    compare:${detail.n}/${pair.n}  ${pair.of > 1 ? `${pair.nth} of ${pair.of}  ` : ""}${
							pair.criteria
								? Object.entries(pair.criteria)
										.map(([name, { pick }]) => `${name} ${PICK_WORDS[pick]}`)
										.join(", ")
								: (pair.result ?? "judging")
						}${pair.a.grade === undefined ? "" : `  ${pair.a.grade} vs ${pair.b.grade} (${criteriaDiffering(pair)?.words})`}${flagsCount(pair)}${pair.calibration ? `  human: ${pair.calibration.result}` : ""}  ${side(pair, "a")} · ${side(pair, "b")}${pair.why ? `  ${pair.why}` : ""}`,
				),
			];
		}),
	];
}

/** The pane whole: its head, then what was found in the page's order; while judged, how far and its pairs. */
export function paneLines(
	held: ExperimentComparisons,
	comparison: Comparison,
	detail: ComparisonDetail,
	parts: {
		diff: string[];
		scripts: MandateCheck[];
		labOf: (address: string) => string | undefined;
	},
): string[] {
	const { numbers, kind } = comparison;
	const isBaseline = comparison.b === held.reference.version;
	const head = `compare:${comparison.n}  ${labelOf(held, comparison.a)} vs ${kind === "selfCheck" ? "itself" : `${labelOf(held, comparison.b)}${isBaseline ? " (baseline)" : ""}`}`;
	const diff = parts.diff.length
		? [
				`diff, ${numberOf(held, comparison.a)} against ${numberOf(held, comparison.b)}:`,
				...parts.diff.map((line) => `  ${line}`),
			]
		: [];
	// what both sides were sent with and who judged: the diff shows neither
	const sent = [
		"sent with:",
		...sentRows(detail, {
			a: numberOf(held, comparison.a),
			b: numberOf(held, comparison.b),
		}).map(
			({ label, words, differs }) =>
				`  ${label.padEnd(14)}${words}${differs ? "  differs" : ""}`,
		),
	];
	if (!numbers)
		return [
			head,
			verdictWords(comparison),
			...sent,
			...diff,
			...pairRows(held, detail, parts.labOf),
		];
	if (kind === "selfCheck")
		return [
			head,
			...selfCheckLines(comparison, numbers),
			...sent,
			...pairRows(held, detail, parts.labOf),
		];
	return [
		head,
		...verdictLines(held, comparison, numbers),
		...decidedLines(held, comparison),
		...diff,
		...rubricTable(held, comparison, numbers, parts.scripts),
		...howSureLines(held, comparison, numbers),
		...sent,
		...pairRows(held, detail, parts.labOf),
	];
}

/** A version against itself: each criterion near 50 when the judge favours no side, and its consistency. */
function selfCheckLines(
	comparison: Comparison,
	numbers: ComparisonNumbers,
): string[] {
	const { consistency, second, longer } = numbers;
	return [
		`self-check, a version against itself, per criterion near 50 is good${numbers.identicalCases ? ` (${numbers.identicalCases} identical cases, ties)` : ""}: ${numbers.evidenceLine}`,
		`consistency ${consistency ? `${ofAll(consistency)}, ${consistency.count} of ${consistency.of} picks` : "unknown"}: the same pick when a pair is shown both ways round, 70 to 90 % is usual`,
		...(second ? [`position bias ${ofAll(second)}, 50 is none`] : []),
		...(longer ? [`length bias ${ofAll(longer)}, 50 is none`] : []),
		`judges ${comparison.judges.of}, blind`,
	];
}

/** The pane of a comparison as the CLI prints it, in `show compare:<n>` and at the end of `compare`; none outside an experiment. */
export function paneOf(
	context: ExperimentContext & LabReadContext,
	record: ComparisonRecord,
): string[] | undefined {
	const experiment = context.records.experiments.get(record.experiment);
	const detail = comparisonDetail(context, record.id);
	if (!experiment || !detail) return undefined;
	const held = comparisonsIn(context, experiment);
	const shown = held.comparisons.find((each) => each.n === record.id);
	if (!shown) return undefined;
	// the diff on the case of its first pair: what the judges read
	const [first] = detail.pairs;
	const variantOf = (address: string) => /^v:([^/]+)/.exec(address)?.[1];
	const [mine, theirs] = [first?.a.address, first?.b.address].map(
		(address) => address && variantOf(address),
	);
	const diff =
		mine && theirs && shown.kind !== "selfCheck"
			? (Lab.requestDiff(context, theirs, mine) ?? [])
			: [];
	return paneLines(held, shown, detail, {
		diff,
		scripts: experiment.rubrics.at(-1)?.checks ?? [],
		labOf: (address) => {
			const variant = variantOf(address);
			return variant && context.records.variants.get(variant)?.lab;
		},
	});
}
