// What stands behind a result, for who points at it: the page shows the result alone (the evaluations design). How sure it
// is, whether its judge was checked, what it was compared on are in tooltips; the agent has all of it in its answers.
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	type JudgeStanding,
	missingText,
	spreadWordsOf,
	tooLongText,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import {
	casesWordsOf,
	intervalWordsOf,
	resultOf,
	standingSentenceOf,
} from "./verdict-figures";

const JUDGE_TOLD: Record<JudgeStanding["standing"], string> = {
	agrees: "Its judge agrees with your labels",
	disagrees: "Its judge does not agree with your labels",
	unchecked: "Its judge is not checked against your labels yet",
};

/** `Its judge agrees with your labels on 26 of 30 pairs.` */
const judgeTold = ({ standing, same, of }: JudgeStanding) =>
	`${JUDGE_TOLD[standing]}${of ? ` on ${same} of ${of} pairs` : ""}.`;

/** D2-3: the original's own spread, in show's words, as a sentence of the tooltip. */
const spreadSentenceOf = (verdict: CriterionVerdict) => {
	const words = spreadWordsOf(verdict);
	return words && `${words[0]?.toUpperCase()}${words.slice(1)}.`;
};

/** What one result rests on: its cases, its interval and the original's own spread, what could still hide, its judge, another version it was judged beside. */
export function resultDetailsOf(
	verdict: CriterionVerdict,
	judge?: JudgeStanding,
	beside?: ComparisonState["beside"],
	couldHide?: number,
): string[] {
	const { n, cases, breaksFrom, guardrail } = verdict;
	const { down } = verdict.moved;
	const few =
		verdict.standing === "too few cases" &&
		n < verdict.needed &&
		`${casesWordsOf(cases, n)}; a result needs ${verdict.needed}.`;
	const than = beside?.verdicts.find(
		(each) => each.reading === verdict.reading,
	);
	const interval = intervalWordsOf(verdict);
	const { count, of } = verdict.answered;
	return [
		couldHide === undefined
			? standingSentenceOf(verdict)
			: `${down} of ${n} ${n === cases ? "cases" : "conversations"} got worse; the true loss could be up to ${couldHide} of ${n}.`,
		few || `On ${casesWordsOf(cases, n)}.`,
		count < of && `${count} of ${of} judge answers in.`,
		interval && `Confidence interval: ${interval}.`,
		spreadSentenceOf(verdict),
		guardrail &&
			`Must not get worse${breaksFrom ? `: ${breaksFrom} ${breaksFrom === 1 ? "case" : "cases"} worse would show that it did` : ""}.`,
		judge && of > 0 && judgeTold(judge),
		than && `Against ${beside?.version}: ${resultOf(than).word}.`,
	].filter((line): line is string => Boolean(line));
}

/** What the whole comparison rests on: what was sent and what is missing, how many versions were tried. */
export function comparisonDetailsOf({
	comparison,
	sentWith,
}: ComparisonDetail): string[] {
	const sent =
		sentWith &&
		`Replayed with ${sentWith.model}${sentWith.effort ? `, effort ${sentWith.effort}` : ""}.`;
	if (!comparison) return sent ? [sent] : [];
	const { tried } = comparison;
	return [
		sent,
		...(comparison.missing ?? []).map(
			(each) =>
				`${missingText(each)}: ${[...each.cases, ...each.short].join(", ")}${each.why ? ` (${each.why})` : ""}`,
		),
		...(comparison.tooLong ?? []).map(tooLongText),
		comparison.leftOut.length > 0 &&
			`${countOf(comparison.leftOut.length, "output")} not judged: ${[...new Set(comparison.leftOut.map((each) => each.why))].join("; ")}.`,
		!comparison.selfCheck &&
			`${countOf(tried, "version")} tried${comparison.triedSince ? `, ${comparison.triedSince} more since` : ""}.`,
		comparison.look &&
			`The cases that confirm it have been looked at ${countOf(comparison.look, "time")}.`,
		comparison.judging &&
			`These replays have been judged ${countOf(comparison.judging, "time")}.`,
		!comparison.selfCheck &&
			comparison.byChance &&
			`About ${comparison.byChance} criteria would read better by chance alone.`,
		!comparison.selfCheck &&
			`Confidence intervals at ${Number((100 * comparison.confidence).toFixed(2))} %.`,
	].filter((line): line is string => Boolean(line));
}
