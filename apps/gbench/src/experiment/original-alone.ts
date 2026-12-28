// The original run alone (runs-cases-waves, rule 8): what its cases open on while nothing is judged; once a question is
// asked, itself against itself: how far chance alone moves it, and how often each yes or no question holds.
import {
	type ComparisonState,
	type CriterionVerdict,
	gradeWords,
	hasResult,
	spreadWordsOf,
} from "@graph-bench/contracts";
import { Cases, firstMessageOf, inFewWords } from "../cases";
import { answeredBy, Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type {
	ComparisonRecord,
	ExperimentRecord,
	Records,
	RecordsReader,
} from "../records";
import { originalIn } from "./experiment-state";
import { Halts, stopTextOf } from "./halts";
import { comparisonOf, judgedAnewIn } from "./standing-comparison";
import { askedText, headOnCases, unreadTogether } from "./verdict";
import { casesAskedOf, wantedOf } from "./waves";
import { TAKES_TWO } from "./yes-answers";

/** The original against itself, under the questions in force or those last asked. */
export function itselfOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): ComparisonRecord | undefined {
	const original = originalIn(records, experiment);
	return comparisonOf(records, experiment, original, original);
}

/** The one its page reads: what its judges are at again on a changed rubric as they answer, as a version's page does. */
export function itselfReadOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): ComparisonRecord | undefined {
	const original = originalIn(records, experiment);
	return (
		judgedAnewIn(records, experiment, original, original) ??
		itselfOf(records, experiment)
	);
}

/** Whether what a version is asked to run on is for judges too: there is a question, and, of the original, a case with two replays (runs-cases-waves#D26). */
export function isForJudges(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
): boolean {
	const { setup } = experiment;
	if (!setup.rubric.criteria.length) return false;
	if (version !== originalIn(records, experiment)) return true;
	return [...wantedOf(setup, version).values()].some((replays) => replays > 1);
}

/** Cases listed a line each, up to here. */
const LISTED = 20;

/** `  r156  "I ran the kitchen of a…"`, a line a case, a long list by its first ones. */
export function openingLines(
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
): string[] {
	const asked = casesAskedOf(setup, version);
	const cases = Cases.named(records, n, asked.slice(0, LISTED));
	const widest = Math.max(0, ...cases.map(({ name }) => name.length));
	return [
		...cases.map(({ name, input }) => {
			const words = inFewWords(firstMessageOf(input));
			return `  ${name.padEnd(widest)}${words ? `  "${words}"` : ""}`.trimEnd();
		}),
		...(asked.length > LISTED ? [`  and ${asked.length - LISTED} more`] : []),
	];
}

/** `the original against itself −12 to +15 · yes in 72 of 80 judged`; of a graded one, its average first, `3.4 of 5`. */
const itselfText = (verdict: CriterionVerdict): string =>
	[
		verdict.noVerdict,
		verdict.grader === "single" &&
			verdict.sides &&
			`${gradeWords(verdict.sides.a)} of 5`,
		spreadWordsOf(verdict),
		verdict.yes && `yes in ${verdict.yes.count} of ${verdict.yes.of} judged`,
	]
		.filter(Boolean)
		.join(" · ") ||
	(hasResult(verdict)
		? `judged on ${plural(verdict.deltas.length, "case")}`
		: "not judged yet");

/** `  stopped · failed 3 in a row, TypeError`, until a later line of the version goes through. */
export const stoppedLines = (
	records: Records,
	{ n }: ExperimentRecord,
	version: string,
): string[] => {
	const stop = Halts.stopOf(records, n, version);
	return stop ? [`  ${stopTextOf(stop)}`] : [];
};

/** What the original alone came to, in lines. */
export function originalLines(
	records: Records,
	experiment: ExperimentRecord,
): string[] {
	const original = originalIn(records, experiment);
	const judged = itselfOf(records, experiment);
	if (!judged) return unjudgedLines(records, experiment, original);
	const { verdicts } = Compare.stateOf(records, judged.n) as ComparisonState;
	return [
		`${headOnCases(records, experiment, original)}, against itself`,
		...unreadTogether(
			verdicts.map((each) => ({
				name: each.reading,
				by: answeredBy(each),
				text: itselfText(each),
				...(each.noVerdict ? { isUnread: true as const } : {}),
			})),
		).map((each) => `  ${askedText(each)}: ${each.text}`),
		...stoppedLines(records, experiment, original),
	];
}

/** Replays no judge was asked of: why none was, and what each case opens on. */
export function unjudgedLines(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string[] {
	const { setup } = experiment;
	const isAsked = setup.rubric.criteria.length > 0;
	const wanted = [...wantedOf(setup, version).values()];
	const on = wanted.length
		? `on ${plural(wanted.length, "case")}, ${plural(Math.max(...wanted), "replay")}, `
		: "";
	return [
		`exp:${experiment.n} · ${version} · ${on}nothing judged: ${isAsked ? TAKES_TWO : "no rubric yet"}`,
		...stoppedLines(records, experiment, version),
		...openingLines(records, experiment, version),
	];
}

/** What to read first of replays not judged: what a version wrote otherwise; of the original, its first case whole. */
export function firstReadLine(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string {
	if (version !== originalIn(records, experiment))
		return gbenchLine("show", version, "--diff");
	const [first] = casesAskedOf(experiment.setup, version);
	return gbenchLine("show", first ? `${version}/${first}` : version);
}
