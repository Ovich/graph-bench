// What stands behind a result, for who points at it: the page shows the result alone (the evaluations design). How sure it
// is, whether its judge was checked, what it was compared on are in tooltips; the agent has all of it in its answers.
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	casesText,
	type JudgeStanding,
	judgeText,
	missingText,
	tooFewText,
	tooLongText,
} from "@graph-bench/contracts";
import { intervalWordsOf, resultOf } from "./verdict-figures";

/** What one result rests on: its cases, its interval, what could still hide, its judge, the version it was built on. */
export function resultDetailsOf(
	verdict: CriterionVerdict,
	judge?: JudgeStanding,
	beside?: ComparisonState["beside"],
	couldHide?: number,
): string[] {
	const { n, cases, countedBy, breaksFrom, guardrail, olderRules } = verdict;
	const { down } = verdict.moved;
	const few =
		verdict.standing === "too few cases" &&
		tooFewText(cases, n, verdict.needed, countedBy);
	const than = beside?.verdicts.find(
		(each) => each.reading === verdict.reading,
	);
	const interval = intervalWordsOf(verdict);
	const { count, of } = verdict.answered;
	return [
		`${
			couldHide === undefined
				? verdict.standing
				: `${down} of ${n} ${n === cases ? "cases" : "conversations"} down, up to ${couldHide} could hide`
		}${olderRules ? " by older rules" : ""}`,
		few || casesText(cases, n, countedBy),
		count < of && `${count} of ${of} answers in`,
		interval && `confidence interval ${interval}`,
		guardrail &&
			`must not get worse${breaksFrom ? `, ${breaksFrom} worse would say it did` : ""}`,
		judge && of > 0 && `its judge ${judgeText(judge)}`,
		than && `against ${beside?.version}: ${resultOf(than).word}`,
	].filter((line): line is string => Boolean(line));
}

/** What the whole comparison rests on: what was sent and what is missing, how many versions were tried, its rules. */
export function comparisonDetailsOf({
	comparison,
	sentWith,
}: ComparisonDetail): string[] {
	const sent =
		sentWith &&
		`sent with ${sentWith.model}${sentWith.effort ? ` · ${sentWith.effort}` : ""}`;
	if (!comparison) return sent ? [sent] : [];
	const { olderLeftOut = [], mixedCommits = [], tried } = comparison;
	return [
		sent,
		...(comparison.missing ?? []).map(
			(each) =>
				`${missingText(each)}: ${[...each.cases, ...each.short].join(", ")}${each.why ? ` (${each.why})` : ""}`,
		),
		...(comparison.tooLong ?? []).map(tooLongText),
		comparison.leftOut.length > 0 &&
			`${comparison.leftOut.length} left out: ${[...new Set(comparison.leftOut.map((each) => each.why))].join("; ")}`,
		tried !== undefined &&
			[
				`${tried} ${tried === 1 ? "version" : "versions"} tried`,
				comparison.triedSince && `${comparison.triedSince} since`,
				comparison.look && `look ${comparison.look} at the cases held back`,
				comparison.judging && `judging ${comparison.judging}`,
				comparison.byChance && `${comparison.byChance} by chance`,
				`${Number((100 * comparison.confidence).toFixed(2))} % ranges`,
			]
				.filter(Boolean)
				.join(" · "),
		comparison.olderRules &&
			`read by older rules, as it was shown then: ${comparison.olderRules}`,
		...olderLeftOut.map(
			(each) =>
				`${each.version}: ${each.samples} ${each.samples === 1 ? "replay" : "replays"} of an older commit (${each.commit}) left out`,
		),
		...mixedCommits.map(
			(each) => `${each.version} mixes commits ${each.commits.join(", ")}`,
		),
	].filter((line): line is string => Boolean(line));
}
