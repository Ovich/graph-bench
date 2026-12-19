// What stands behind a result, for who asks: the page shows the result alone (the evaluations design), and how sure it is,
// whether its judge was checked, what it was compared on are read in a tooltip or once unfolded. The agent has all of it in
// its answers.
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
import { verdictRangeOf } from "./overview-figures";
import { resultOf } from "./verdict-parts";

/** What one result rests on: its cases, how many lost, its interval, what could still hide, its judge, the parent's. */
export function verdictDetailsOf(
	verdict: CriterionVerdict,
	judge?: JudgeStanding,
	beside?: ComparisonState["beside"],
): string[] {
	const { n, cases, countedBy, moved, breaksFrom, guardrail } = verdict;
	const few =
		verdict.standing === "too few cases" &&
		tooFewText(cases, n, verdict.needed, countedBy);
	const than = beside?.verdicts.find(
		(each) => each.reading === verdict.reading,
	);
	return [
		verdictRangeOf(verdict),
		few || casesText(cases, n, countedBy),
		`${moved.up} up, ${moved.down} down`,
		guardrail &&
			`must not worsen${breaksFrom ? `, ${breaksFrom} down would say it did` : ""}`,
		judge && verdict.answered.of > 0 && `its judge ${judgeText(judge)}`,
		than && `against ${beside?.version}: ${resultOf(than).word}`,
	].filter((line): line is string => Boolean(line));
}

/** What the whole comparison rests on: what was sent and what is missing, how many versions were tried, its rules. */
export function comparisonDetailsOf({
	comparison,
	sentWith,
}: ComparisonDetail): string[] {
	const { olderLeftOut = [], mixedCommits = [] } = comparison;
	const tried = comparison.tried;
	return [
		sentWith &&
			`sent with ${sentWith.model}${sentWith.effort ? ` · ${sentWith.effort}` : ""}`,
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
				comparison.look && `look ${comparison.look} at the test cases`,
				comparison.judging && `judging ${comparison.judging}`,
				comparison.isFresh && "fresh samples of the tuning cases",
				comparison.byChance && `${comparison.byChance} by chance`,
				`${Number((100 * comparison.confidence).toFixed(2))} % intervals`,
			]
				.filter(Boolean)
				.join(" · "),
		comparison.olderRules &&
			`read by older rules, as it was shown then: ${comparison.olderRules}`,
		...olderLeftOut.map(
			(each) =>
				`${each.version}: ${each.samples} ${each.samples === 1 ? "sample" : "samples"} of an older commit (${each.commit}) left out`,
		),
		...mixedCommits.map(
			(each) => `${each.version} mixes commits ${each.commits.join(", ")}`,
		),
	].filter((line): line is string => Boolean(line));
}
