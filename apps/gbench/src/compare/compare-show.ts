// `gbench show compare:<n>[/<pair>]`, and a line for each version in `show exp:<n>` (the compare spec §5).
import {
	type ComparedPair,
	type ComparisonDetail,
	DECISION_WORDS,
	EXIT,
	type ExperimentVersion,
	FINDING_WORDS,
	keepWords,
	NO_OTHER_JUDGE,
	recordedWords,
	type Side,
	signedGrade,
	type VerbAnswer,
} from "@graph-bench/contracts";
import {
	apartOf,
	basisWords,
	Experiment,
	type ExperimentContext,
} from "../experiment";
import { moneyText } from "../lib/money-text";
import { firstOf, plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { ExperimentRecord } from "../records";
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail, namesOf } from "./compare-reads";
import { comparisonAnswer, onCases } from "./compare-words";

const FIRST = ["lost", "won", "tied", "no pick"];
const gradesOf = ({ a, b }: ComparedPair): string =>
	a.grade === undefined ? "" : `  ${a.grade} against ${b.grade}`;

export function shownComparison(
	context: ExperimentContext & Parameters<typeof answerOf>[0],
	typed: string,
): VerbAnswer {
	const [, n, at] = /^compare:(\d+)(?:\/(\d+))?$/.exec(typed) ?? [];
	const record = context.records.comparisons.get(Number(n));
	const detail = record && comparisonDetail(context, record.id);
	if (!detail)
		return refused(context, "show", `no ${typed}`, ["gbench show '@exp'"]);
	const whole = comparisonAnswer(context, record);
	if (at !== undefined) {
		const pair = detail.pairs.find((each) => each.n === Number(at));
		return pair
			? {
					...answerOf(
						context,
						"compare",
						pairLines(detail, pair, {
							a: namesOf(context, record.experiment, record.a).label,
							b: namesOf(context, record.experiment, record.b).label,
						}).join("\n"),
						[`gbench show compare:${n}`],
						EXIT.done,
						pair,
					),
					address: `${whole.address}/${pair.n}`,
				}
			: refused(context, "show", `no ${typed}: it has no such pair yet`, [
					`gbench show compare:${n}`,
				]);
	}
	const pairs = [...detail.pairs].sort(
		(one, other) =>
			FIRST.indexOf(one.result ?? "") - FIRST.indexOf(other.result ?? ""),
	);
	return {
		...whole,
		text: [
			whole.text,
			...pairs.map(
				(pair) =>
					`  compare:${n}/${pair.n}  ${pair.case}  ${pair.result ?? "with its judges"}${gradesOf(pair)}${pair.why ? `  ${pair.why}` : ""}`,
			),
		].join("\n"),
		data: detail,
	};
}

/** Both replies whole, beside what they answer. */
function pairLines(
	detail: ComparisonDetail,
	pair: ComparedPair,
	labels: Record<Side, string>,
): string[] {
	const { messages = [], source } = detail.facts[pair.case] ?? {};
	const indented = (text: string) => text.replace(/^/gm, "    ");
	const reply = (side: Side) => [
		`${labels[side]} call ${pair[side].call}  ${pair[side].address}${pair[side].reused ? "  read by an earlier comparison" : ""}${pair.first === side ? "  shown first" : ""}${pair[side].grades ? `  ${JSON.stringify(pair[side].grades)}` : ""}`,
		indented(pair[side].text),
	];
	return [
		`compare:${detail.n}/${pair.n}  ${pair.case}, pair ${pair.nth} of ${pair.of}: ${pair.result ?? "with its judges"}${gradesOf(pair)}`,
		...(pair.why ? [`judge: ${pair.why}`] : []),
		...(pair.calibration
			? [
					`the human's calibration: ${pair.calibration.result}${pair.calibration.why ? `, ${pair.calibration.why}` : ""}`,
				]
			: []),
		...messages.flatMap(({ role, text }) => [`${role}:`, indented(text)]),
		...(source ? ["facts:", indented(source)] : []),
		...reply("a"),
		...reply("b"),
	];
}

/** The versions judged or decided on, a line each, the reference first; none while there is nothing to say. */
function versionLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] {
	const read = comparisonsIn(context, experiment);
	const held = Experiment.versions(context, experiment).values();
	const apart = firstOf(apartOf(held));
	if (read.comparisons.length === 0) {
		// decisions of before had not to say what they rest on; the original is nobody's to judge
		const isOld = read.decisions.some(({ basis }) => basis.on === "recorded");
		const tried = read.versions.filter(({ number }) => number);
		const alone = tried.filter(
			({ judged: by }) =>
				!by || (by.on === "recorded" && by.judged === NO_OTHER_JUDGE),
		).length;
		const said = `${alone} of ${plural(tried.length, "version")}: ${recordedWords(NO_OTHER_JUDGE)}`;
		return [...(isOld && alone ? [said] : []), ...apart];
	}
	const foundOf = (n: number | undefined) => {
		const held = read.comparisons.find((each) => each.n === n);
		return held?.numbers
			? `${held.numbers.grades ? `Δ ${signedGrade(held.numbers.grades.value)} ` : ""}${FINDING_WORDS[held.numbers.found]}${onCases(held.numbers.cases, held.casesShared)}${held.leftOut ? `, ${held.leftOut.a + held.leftOut.b} left out` : ""}${held.imported ? `, imported · judged outside the bench · ${held.imported.judge}` : ""}`
			: "";
	};
	const labelOf = ({ number, name }: ExperimentVersion) =>
		number === undefined ? name : `v${number} "${name}"`;
	const lineOf = (version: ExperimentVersion) => {
		const decision = read.decisions.findLast(
			(each) => each.version === version.key,
		);
		const isReference = version.key === read.reference.version;
		const parts = [
			`${isReference ? "baseline: " : ""}${labelOf(version)}`,
			isReference
				? read.fromStart
					? `from the original: ${foundOf(read.fromStart)} (compare:${read.fromStart})`
					: ""
				: foundOf(version.comparison),
			decision
				? `${DECISION_WORDS[decision.kind]}${decision.waits ? ", waits for the human's yes" : ""}: ${decision.words} (${basisWords(decision.basis)}${decision.start ? `; ${basisWords({ on: "comparison", ...decision.start })}` : ""})`
				: version.comparison
					? `compare:${version.comparison}`
					: "",
			`${version.answersJudged} of ${version.answers} samples judged`,
			version.cost === null ? "cost unknown" : moneyText(version.cost),
		];
		return [
			`  ${parts.filter(Boolean).join("  ")}`,
			...(decision?.confirmation
				? [`    ${keepWords(labelOf(version), decision.confirmation)}`]
				: []),
		].join("\n");
	};
	const told = read.versions.filter(
		(version) =>
			version.key === read.reference.version ||
			version.comparison !== undefined ||
			read.decisions.some((each) => each.version === version.key),
	);
	const isFirst = (version: ExperimentVersion) =>
		Number(version.key !== read.reference.version);
	const decided = new Set(read.decisions.map((each) => each.version));
	const settled = told.filter(
		({ number, key, answersJudged }) =>
			number && (answersJudged || decided.has(key)),
	).length;
	return [
		`versions: ${read.versions.filter(({ number }) => number).length}, ${settled} judged or decided on`,
		...told.sort((one, other) => isFirst(one) - isFirst(other)).map(lineOf),
		...apart,
	];
}

/** The same, for the experiment an address names. */
export const linesOf = (
	context: ExperimentContext,
	typed: string,
): string[] => {
	const { experiments } = context.records;
	const experiment =
		typed === "@exp"
			? experiments.current()
			: experiments.get(Number(typed.slice("exp:".length)));
	return experiment ? versionLines(context, experiment) : [];
};
