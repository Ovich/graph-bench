// A comparison opened, as the page's pane says it: what it found, what was decided on it and by whom, the peers' opinions,
// what was changed, both grades by criterion, the checks, how sure, then its pairs, the lost ones first.
import {
	type ComparedPair,
	type Comparison,
	type ComparisonDetail,
	type ComparisonNumbers,
	type Count,
	DECISION_WORDS,
	type ExperimentComparisons,
	FINDING_WORDS,
	type MandateCheck,
	sharePercent,
	signedGrade,
} from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import {
	CONFIRMATION_WORDS,
	decidedWords,
	labelOf,
	numberOf,
	verdictWords,
} from "./overview-lines";

const ofAll = ({ count, of }: Count) => `${sharePercent(count / of)} %`;

/** `improved  Δ +0.8 · 7.9 vs 7.1 of 10 · 30 W · 8 L · 4 T`, and what it needs said beside. */
function verdictLines(
	held: ExperimentComparisons,
	comparison: Comparison,
	numbers: ComparisonNumbers,
): string[] {
	const { grades, pairs, cases, openFor } = numbers;
	const inForce = held.rubrics.at(-1)?.n;
	const { calibration, leftOut, earlier = [] } = comparison;
	const isCalibrating = calibration !== undefined && !calibration.found;
	return [
		[
			// the agent is told what was found, as ever; the human is not, while they calibrate
			isCalibrating ? FINDING_WORDS[numbers.found] : verdictWords(comparison),
			grades &&
				`Δ ${signedGrade(grades.value)} · ${grades.a.toFixed(1)} vs ${grades.b.toFixed(1)} of 10`,
			`${pairs.won} W · ${pairs.lost} L · ${pairs.tied} T`,
			cases < comparison.casesShared &&
				`${cases} of ${comparison.casesShared} cases`,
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
					`imported · judged outside the bench · ${comparison.imported.judge}${comparison.imported.blind ? "" : ", not blind"}${grades ? "" : " · picks only"}`,
				]
			: []),
		...(openFor ? [`inconclusive because ${OPEN_FOR[openFor]}`] : []),
		...(leftOut
			? [
					`left out: ${leftOut.a} of ${numberOf(held, comparison.a)}, ${leftOut.b} of ${numberOf(held, comparison.b)}: ${leftOut.why.join("; ")}`,
				]
			: []),
		...(earlier.length
			? [
					`${earlier.length === 1 ? "second comparison of these two" : "compared before"}; ${earlier.map(({ n, found }) => `compare:${n} was ${FINDING_WORDS[found]}`).join(", ")}`,
				]
			: []),
		...(isCalibrating
			? [
					`human calibration under way, ${calibration.judged.count} of ${calibration.judged.of} pairs so far: tell them nothing of what it found`,
				]
			: []),
		...(calibration?.found
			? [
					`human calibration: ${plural(calibration.judged.count, "pair")} · ${calibration.found.a} W · ${calibration.found.b} L · ${calibration.found.ties} T · judge agreement ${calibration.found.judgeAgreement.count}/${calibration.found.judgeAgreement.of}`,
				]
			: []),
	];
}
const OPEN_FOR = {
	"few cases": "fewer than 6 cases had a winner",
	"pairs without a pick": "too many pairs have no pick",
	"failed sends": "too many samples failed on one side",
	"samples left out": "too many samples of one side were left out",
} as const;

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
	const checks = checksOf(comparison.a).flatMap((check) => {
		const other = checksOf(comparison.b).find(
			({ name }) => name === check.name,
		);
		return other ? [{ check, other }] : [];
	});
	const share = ({ count, of }: Count) => Math.round((100 * count) / of);
	const differ = checks.filter(
		({ check, other }) => share(check) !== share(other),
	);
	const rows = [
		[`rubric ${comparison.rubric}`, a, b, ""],
		...numbers.criteria.map((step) => [
			`  ${step.name}`,
			step.a.toFixed(1),
			step.b.toFixed(1),
			`${signedGrade(step.value)}${step.clear ? "" : " n.s."}`,
		]),
		...differ.map(({ check, other }) => [
			`  ${check.name} (check${scripts.some((each) => each.name === check.name && each.by === "script") ? "" : ""})`,
			`${check.count} of ${check.of}`,
			`${other.count} of ${other.of}`,
			`${share(other)} % → ${share(check)} %`,
		]),
	];
	const widths = [0, 1, 2].map((at) =>
		Math.max(...rows.map((row) => (row[at] ?? "").length)),
	);
	const same = checks.filter((each) => !differ.includes(each));
	return [
		...rows.map((row) =>
			row
				.map((cell, at) => (at < 3 ? cell.padEnd(widths[at] ?? 0) : cell))
				.join("  ")
				.trimEnd(),
		),
		...(same.length
			? [`  checks equal: ${same.map(({ check }) => check.name).join(", ")}`]
			: []),
	];
}

/** How far to trust it: the win rate, then what could make it doubtful. */
function howSureLines(
	held: ExperimentComparisons,
	comparison: Comparison,
	numbers: ComparisonNumbers,
): string[] {
	const { judges, failed, selfCheck, choseBy, messagesLeftOut } = comparison;
	const { share, words, longer, alike, second, pairs, answersEach } = numbers;
	const bias = second && second.count / second.of;
	const instructions = held.rubrics.find(
		(each) => each.n === comparison.rubric,
	)?.judge;
	const count = pairs.won + pairs.lost + pairs.tied;
	const lines = [
		`cases ${numbers.cases}${answersEach ? `, ${plural(answersEach, "sample")} each` : ""}: ${plural(count, "pair")}${pairs.noPick ? `, ${pairs.noPick} more with no pick` : ""}`,
		longer &&
			longer.count > 0.6 * longer.of &&
			`length bias ${ofAll(longer)}, 50 is none; ${Math.round(words.a)} words against ${Math.round(words.b)}${alike ? `; win rate at equal length ${sharePercent(alike.share)} % (${plural(alike.pairs, "pair")})` : "; no two are about as long"}`,
		second &&
			bias !== undefined &&
			(bias > 0.6 || bias < 0.4) &&
			`position bias ${ofAll(second)}, 50 is none`,
		failed.a + failed.b > 0 &&
			`failed: ${failed.a} of ${numberOf(held, comparison.a)}, ${failed.b} of ${numberOf(held, comparison.b)}: left out`,
		`judges ${judges.of}, blind${instructions ? `; instructions ${instructions}` : ""}${messagesLeftOut > 0 ? `; ${plural(messagesLeftOut, "message")} that differ kept from them` : ""}`,
		selfCheck &&
			`self-check compare:${selfCheck.n}: ${selfCheck.share === undefined ? "" : `win rate ${sharePercent(selfCheck.share)} %, `}consistency ${ofAll(selfCheck)}`,
		choseBy &&
			`chosen by them: ${numberOf(held, comparison[choseBy.side])} was kept for these samples, compare:${choseBy.n}`,
	];
	return [
		`how sure: win rate ${sharePercent(share.value)} %, 95 % CI ${sharePercent(share.low)}–${sharePercent(share.high)}; by case, a tie as half, 50 is even`,
		...lines.flatMap((line) => (line ? [`  ${line}`] : [])),
	];
}

const FIRST = ["lost", "won", "tied", "no pick"];
/** A pair a line, the lost ones first: its case, its lab, each sample's call and address, reused or not, the pick and why. */
export function pairRows(
	held: ExperimentComparisons,
	detail: ComparisonDetail,
	labOf: (address: string) => string | undefined,
): string[] {
	const pairs = [...detail.pairs].sort(
		(one, other) =>
			FIRST.indexOf(one.result ?? "") - FIRST.indexOf(other.result ?? ""),
	);
	const side = (pair: ComparedPair, of: "a" | "b") =>
		`${numberOf(held, detail[of])} call ${pair[of].call} ${pair[of].address}${pair[of].reused ? " reused" : ""}`;
	return [
		`pairs, ${plural(pairs.length, "pair")}, the lost first:`,
		...pairs.map((pair) => {
			const lab = labOf(pair.a.address);
			return `  compare:${detail.n}/${pair.n}  ${pair.case}${lab && lab !== pair.case ? ` (lab ${lab})` : ""}  ${pair.of > 1 ? `${pair.nth} of ${pair.of}  ` : ""}${pair.result ?? "judging"}${pair.a.grade === undefined ? "" : `  ${pair.a.grade} vs ${pair.b.grade}`}${pair.calibration ? `  human: ${pair.calibration.result}` : ""}  ${side(pair, "a")} · ${side(pair, "b")}${pair.why ? `  ${pair.why}` : ""}`;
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
	if (!numbers || kind === "selfCheck")
		return [
			head,
			verdictWords(comparison),
			...(kind === "selfCheck" ? [] : diff),
			...pairRows(held, detail, parts.labOf),
		];
	return [
		head,
		...verdictLines(held, comparison, numbers),
		...decidedLines(held, comparison),
		...diff,
		...rubricTable(held, comparison, numbers, parts.scripts),
		...howSureLines(held, comparison, numbers),
		...pairRows(held, detail, parts.labOf),
	];
}
