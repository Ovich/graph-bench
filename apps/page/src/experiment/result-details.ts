// What stands behind a result, for who points at it: the page shows the result alone (the evaluations design). How sure it
// is, whether its judge was checked, what it was compared on are in tooltips; the agent has all of it in its answers.
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	type JudgeStanding,
	judgeText,
	missingText,
	tooLongText,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import {
	casesWordsOf,
	intervalWordsOf,
	resultOf,
	standingTold,
} from "./verdict-figures";

/** What one result rests on: its cases, its interval, what could still hide, its judge, the version it was built on. */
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
		`${casesWordsOf(cases, n)}; a result needs ${verdict.needed}`;
	const than = beside?.verdicts.find(
		(each) => each.reading === verdict.reading,
	);
	const interval = intervalWordsOf(verdict);
	const { count, of } = verdict.answered;
	return [
		couldHide === undefined
			? standingTold(verdict)
			: `${down} of ${n} ${n === cases ? "cases" : "conversations"} got worse; on balance the real loss could reach ${couldHide} of ${n}`,
		few || casesWordsOf(cases, n),
		count < of && `${count} of ${of} answers in`,
		interval && `confidence interval ${interval}`,
		guardrail &&
			`must not get worse${breaksFrom ? `: ${breaksFrom} worse ${breaksFrom === 1 ? "case" : "cases"} would show that it did` : ""}`,
		judge && of > 0 && `its judge ${judgeText(judge)}`,
		than && `against ${beside?.version}: ${resultOf(than).word}`,
	].filter((line): line is string => Boolean(line));
}

/** What the whole comparison rests on: what was sent and what is missing, how many versions were tried. */
export function comparisonDetailsOf({
	comparison,
	sentWith,
}: ComparisonDetail): string[] {
	const sent =
		sentWith &&
		`replayed with ${sentWith.model}${sentWith.effort ? ` · ${sentWith.effort}` : ""}`;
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
			`${comparison.leftOut.length} left out: ${[...new Set(comparison.leftOut.map((each) => each.why))].join("; ")}`,
		!comparison.selfCheck &&
			[
				`${tried} ${tried === 1 ? "version" : "versions"} tried`,
				comparison.triedSince && `${comparison.triedSince} more since`,
			]
				.filter(Boolean)
				.join(", "),
		comparison.look &&
			`the cases held back were looked at ${countOf(comparison.look, "time")}`,
		comparison.judging && `judged ${countOf(comparison.judging, "time")}`,
		!comparison.selfCheck &&
			comparison.byChance &&
			`about ${comparison.byChance} would read better by chance alone`,
		!comparison.selfCheck &&
			`confidence intervals at ${Number((100 * comparison.confidence).toFixed(2))} %`,
	].filter((line): line is string => Boolean(line));
}
