// A comparison as it stands (node-replay §3 compare): its judges' answers read in, its verdicts, the lines that say it.
// `compare`, `show compare:<n>[/<pair>]` and the instance's judge watcher all read it here.
import {
	type CaseInterval,
	CONFIDENCE,
	type ComparisonState,
	type CriterionVerdict,
	casesText,
	type JudgeStanding,
	missingText,
	type PairJudgement,
	tooLongText,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { plural } from "../lib/plural";
import type { ComparisonRecord, Records } from "../records";
import { answersIn, answersNameOf } from "./judge-files";
import { pairAnswersOf } from "./pair-answers";
import { byChanceOf, rubricOf } from "./verdict-bar";
import { verdictsOf } from "./verdicts";
import { codeLines, mixedCommitsOf } from "./version-codes";

/** The answers its judges wrote since the last read, recorded; how many were new. */
export function judgesRead(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	return records.comparisons.judged(
		comparison.n,
		comparison.setup.files.flatMap(answersIn),
	);
}

type ReadForState = Pick<
	Records,
	"cases" | "comparisons" | "samples" | "experiments" | "versions"
>;

/** The cases compared and the threads they come from: as the draw counted them, else as they are known now. */
function countsOf(
	records: Pick<Records, "cases">,
	{ pairs, threads }: ComparisonRecord["setup"],
): { cases: number; threads: number } {
	const names = [...new Set(pairs.map((pair) => pair.case))];
	const keys = threads
		? new Map(Object.entries(threads))
		: Cases.threadsOf(names.flatMap((name) => records.cases.get(name) ?? []));
	return {
		cases: names.length,
		threads: new Set(names.map((name) => keys.get(name) ?? name)).size,
	};
}

/** The same version against the one it was made from, the newest; only beside the verdict against the original. */
function besideOf(
	records: Pick<Records, "comparisons" | "versions">,
	{ experiment, a, b, set, rubric }: ComparisonRecord["setup"],
): ComparisonState["beside"] {
	const other =
		set || a === b || !records.versions.get(a)?.original
			? undefined
			: records.comparisons.of(experiment).findLast(
					({ setup }) =>
						setup.b === b &&
						setup.a !== a &&
						setup.a !== b &&
						!setup.set &&
						// figures of two rubrics are never side by side
						rubricOf(setup) === rubricOf({ rubric }),
				);
	return (
		other && {
			version: other.setup.a,
			n: other.n,
			verdicts: verdictsOf(
				other.setup,
				records.comparisons.judgements(other.n),
			),
		}
	);
}

/** The samples that count as failed, by version, of those compared; one on a single criterion names it. */
function failuresOf({
	a,
	b,
	pairs,
	failed = [],
}: ComparisonRecord["setup"]): NonNullable<ComparisonState["failures"]> {
	const versionOf = new Map(
		pairs.flatMap((pair): [string, string][] => [
			[pair.a, a],
			[pair.b, b],
		]),
	);
	return [...new Set([a, b])].flatMap((version) => {
		const its = failed.filter(
			({ sample }) => versionOf.get(sample) === version,
		);
		const of = [...versionOf.values()].filter(
			(each) => each === version,
		).length;
		return its.length
			? [
					{
						version,
						failed: new Set(its.map(({ sample }) => sample)).size,
						of,
						why: its.map(({ why, reading }) =>
							reading ? `${reading}: ${why}` : why,
						),
					},
				]
			: [];
	});
}

/** What the verdicts lack: a version's cases not replayed whole, and on a criterion those no pair of which could be read. */
function missingOf({
	pairs,
	leftOut,
	missing = [],
}: ComparisonRecord["setup"]): NonNullable<ComparisonState["missing"]> {
	const byCase = [...Map.groupBy(pairs, (pair) => pair.case)];
	return [
		...missing.map(({ version, n: _, ...each }) => ({ who: version, ...each })),
		...[...Map.groupBy(leftOut, (each) => each.reading)].flatMap(
			([who, held]) => {
				const out = new Set(held.map((each) => each.sample));
				const cases = byCase
					.filter(([, its]) =>
						its.every(({ a, b }) => out.has(a) || out.has(b)),
					)
					.map(([name]) => name);
				return cases.length
					? [
							{
								who,
								cases,
								short: [],
								of: byCase.length,
								why: held[0]?.why ?? "",
							},
						]
					: [];
			},
		),
	];
}

/** What the rules were when it was drawn, where they were otherwise: it stays as it was shown. */
const olderRulesOf = ({ winRateBy, runs }: ComparisonRecord["setup"]) =>
	runs
		? "cases of one run counted as one, those of one thread or input did not"
		: `${winRateBy ? "" : "win rates with a wider interval, "}a verdict from 5 cases, each counted alone`;

export function comparisonState(
	records: ReadForState,
	{ n, setup, at }: ComparisonRecord,
): ComparisonState {
	const judgements = records.comparisons.judgements(n);
	const missing = setup.threads ? missingOf(setup) : [];
	const { confidence = CONFIDENCE, tried, look } = setup;
	const { versions: held = [], rubrics } =
		records.experiments.get(setup.experiment)?.setup ?? {};
	const since = held.length - 1 - (tried ?? 0);
	const beside = besideOf(records, setup);
	const answered = new Set(
		judgements.map((each) => `${each.from}\n${each.item}`),
	);
	return {
		n,
		address: `compare:${n}`,
		experiment: setup.experiment,
		a: setup.a,
		b: setup.b,
		selfCheck: setup.selfCheck,
		at,
		pairs: setup.pairs.length,
		...countsOf(records, setup),
		files: setup.files.map((file) => ({
			path: file.path,
			answers: file.answers,
			reading: file.reading,
			items: file.items.length,
			answered: file.items.filter((item) =>
				answered.has(`${answersNameOf(file)}\n${item.id}`),
			).length,
		})),
		verdicts: verdictsOf(setup, judgements),
		confidence,
		...(setup.threads ? {} : { olderRules: olderRulesOf(setup) }),
		...(setup.judging ? { judging: setup.judging } : {}),
		rubric: rubricOf(setup),
		rubricNow: rubrics?.length ?? 1,
		...(tried === undefined || setup.selfCheck
			? {}
			: { tried, ...(since > 0 ? { triedSince: since } : {}) }),
		...(look === undefined
			? { byChance: byChanceOf(confidence, tried) }
			: { look, ...(setup.lookedIn ? { lookedIn: setup.lookedIn } : {}) }),
		...(setup.set === "fresh" ? { isFresh: true as const } : {}),
		...(beside ? { beside } : {}),
		...(missing.length ? { missing } : {}),
		...(setup.tooLong ? { tooLong: setup.tooLong } : {}),
		...(setup.failed ? { failures: failuresOf(setup) } : {}),
		leftOut: setup.leftOut,
		checksFailed: setup.checksFailed,
		...(setup.olderLeftOut?.length ? { olderLeftOut: setup.olderLeftOut } : {}),
		...codesMixedOf(records, setup),
	};
}

function codesMixedOf(
	records: Pick<Records, "samples">,
	setup: ComparisonRecord["setup"],
): Pick<ComparisonState, "mixedCommits"> {
	const mixed = mixedCommitsOf(records, setup);
	return mixed.length ? { mixedCommits: mixed } : {};
}

const percent = (share: number) => `${Math.round(share * 100)} %`;
const signed = (value: number, digits: number) =>
	`${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
const boundText = (value: number, digits: number) =>
	Number.isFinite(value) ? signed(value, digits) : "?";
const intervalText = ({ value, low, high }: CaseInterval, digits = 2) =>
	`${signed(value, digits)} [${boundText(low, digits)}, ${boundText(high, digits)}]`;

/** `97.5 %`. */
export const percentText = (share = CONFIDENCE) =>
	`${Number((100 * share).toFixed(2))} %`;

const DELTAS_SHOWN = 5;

/** `better`, `better by older rules`, or `too few cases (9 cases from 2 threads, 6 needed)`. */
export const standingText = ({
	standing,
	n,
	cases,
	needed,
	countedBy,
	olderRules,
}: CriterionVerdict) =>
	(standing === "too few cases"
		? `${standing} (${casesText(cases, n, countedBy)}, ${needed} needed)`
		: standing) + (olderRules ? " by older rules" : "");

/** `3 of 10 cases`. */
const ofCases = (count: number, { n }: CriterionVerdict) =>
	`${count} of ${plural(n, "case")}`;

/** Beside the standing: the cases lost under a "better", the change that a "no clear difference" could hide. */
function beyondText(verdict: CriterionVerdict): string {
	const { standing, winRate, difference, moved } = verdict;
	if (standing === "better") return `, ${ofCases(moved.down, verdict)} lost`;
	if (standing !== "no clear difference") return "";
	const range = winRate
		? `${percent(winRate.low)} to ${percent(winRate.high)}`
		: difference &&
			`${boundText(difference.low, 2)} to ${boundText(difference.high, 2)}`;
	return `: ${range} would look the same`;
}

/** What a guardrail's cases say, and what would breach it. */
function guardrailText(verdict: CriterionVerdict): string {
	const { guardrail, moved, breaksFrom, n } = verdict;
	const down = `${ofCases(moved.down, verdict)} down${moved.up ? `, ${moved.up} up` : ""}`;
	const would = breaksFrom ? `, ${breaksFrom} down would breach it` : "";
	switch (guardrail) {
		case "breached":
			return `guardrail breached: ${down}`;
		case "no drop seen":
			return `guardrail: no drop seen in ${plural(n, "case")}${would}`;
		case "drop not clear":
			return `guardrail: ${down}, not clear${would}`;
		case "cannot break":
			return `guardrail cannot break on ${plural(n, "case")}${moved.down ? `, ${moved.down} down` : ""}`;
		default:
			return "guardrail not checked";
	}
}

function verdictLines(
	state: ComparisonState,
	verdict: CriterionVerdict,
	judge: JudgeStanding | undefined,
): string[] {
	const { a, b } = state;
	const nodes = verdict.nodes === "*" ? "every node" : verdict.nodes.join(", ");
	const figures = [
		verdict.winRate &&
			`${b} wins ${percent(verdict.winRate.value)} [${percent(verdict.winRate.low)}, ${percent(verdict.winRate.high)}]`,
		verdict.difference &&
			`${b} − ${a} ${intervalText(verdict.difference)}${verdict.grader === "programmatic" ? " pass rate" : " points"}`,
		verdict.sides &&
			(verdict.grader === "programmatic"
				? `pass ${a} ${percent(verdict.sides.a)}, ${b} ${percent(verdict.sides.b)}`
				: `mean ${a} ${verdict.sides.a.toFixed(2)}, ${b} ${verdict.sides.b.toFixed(2)}`),
	].filter(Boolean);
	if (verdict.identical !== undefined)
		return [
			`  ${verdict.reading} (${verdict.grader}, ${nodes}): ${verdict.identical} pairs identical · tied`,
		];
	const said = [
		`  ${verdict.reading} (${verdict.grader}, ${nodes}): ${state.selfCheck ? "" : `${b} ${standingText(verdict)}${beyondText(verdict)}`}`,
		...figures,
		verdict.grader === "programmatic" || !verdict.answered.of
			? undefined
			: `${verdict.answered.count}/${verdict.answered.of} answered`,
		verdict.threshold &&
			`threshold ${a} ${verdict.threshold.a}, ${b} ${verdict.threshold.b}`,
		verdict.guardrail && guardrailText(verdict),
		verdict.selfCheck &&
			`${verdict.selfCheck.measure} ${verdict.selfCheck.agreement ? `${verdict.selfCheck.agreement.count}/${verdict.selfCheck.agreement.of} ` : ""}${verdict.selfCheck.state}`,
		judge && verdict.answered.of && `judge ${judge.standing}`,
	].filter(Boolean);
	const deltas = verdict.deltas
		.slice(0, DELTAS_SHOWN)
		.map(({ case: of, delta }) => `${of} ${signed(delta, 2)}`);
	return [
		said.join(" · ").replace(": · ", ": "),
		...(verdict.failsNow
			? [
					`    passed before, fails now on ${plural(verdict.failsNow.length, "case")}: ${verdict.failsNow.map((each) => `${each.case} ${each.before} → ${each.now}`).join(", ")}`,
				]
			: []),
		...(deltas.length
			? [
					`    per case, lowest first: ${deltas.join(", ")}${verdict.deltas.length > DELTAS_SHOWN ? ` … ${verdict.deltas.length - DELTAS_SHOWN} more (--json)` : ""}`,
				]
			: []),
	];
}

/** `look 3 at the test cases, exp:1 among them`; nothing on tuning cases. */
export const lookText = ({
	look,
	lookedIn = [],
}: Pick<ComparisonState, "look" | "lookedIn">): string | undefined =>
	look === undefined
		? undefined
		: `look ${look} at the test cases${lookedIn.length ? `, ${lookedIn.map((each) => `exp:${each}`).join(", ")} among them` : ""}`;

/** How sure it is: the versions tried, what chance alone gives over them, the look at the test cases; the parent beside. */
function triedLines({
	tried,
	triedSince,
	look,
	lookedIn,
	byChance,
	confidence,
	judging,
	isFresh,
	beside,
}: ComparisonState): string[] {
	if (tried === undefined) return [];
	const chance =
		lookText({ look, lookedIn }) ??
		(judging
			? isFresh
				? `try ${judging} at confirming it`
				: `judging ${judging} of the same samples`
			: `about ${byChance} reads better on a criterion by chance`);
	const fresh = isFresh ? " · fresh samples of the tuning cases" : "";
	const since = triedSince
		? ` · ${plural(triedSince, "version")} tried since`
		: "";
	const parent = beside?.verdicts.map(
		(each) => `${each.reading} ${standingText(each)}`,
	);
	return [
		`  ${plural(tried, "version")} tried · ${chance} · ${percentText(confidence)} intervals${confidence > CONFIDENCE ? ", worse at 95 %" : ""}${fresh}${since}`,
		...(parent
			? [
					`  beside ${beside?.version} (compare:${beside?.n}): ${parent.join(", ")}`,
				]
			: []),
	];
}

/** `27 pairs · 9 cases from 2 threads`; the pairs alone when every case is a thread of its own. */
export const pairsText = ({ pairs, cases, threads }: ComparisonState) =>
	`${pairs} pairs${threads < cases ? ` · ${casesText(cases, threads)}` : ""}`;

/** The judge files whose answers are not all in. */
export const filesWaiting = (state: ComparisonState) =>
	state.files.filter((file) => file.answered < file.items);

/** `judges`: how each criterion's judge stands against the person's labels. */
export function comparisonLines(
	state: ComparisonState,
	judges: Record<string, JudgeStanding> = {},
): string[] {
	const waiting = filesWaiting(state);
	return [
		[
			state.address,
			`exp:${state.experiment}`,
			state.selfCheck ? `self-check of ${state.a}` : `${state.a} vs ${state.b}`,
			`${state.rubricNow > 1 ? `rubric ${state.rubric} of ${state.rubricNow} · ` : ""}${pairsText(state)}`,
			state.files.length
				? `judges: ${state.files.length - waiting.length} of ${state.files.length} files in`
				: "no judge",
		].join(" · "),
		...state.verdicts.flatMap((verdict) =>
			verdictLines(state, verdict, judges[verdict.criterion]),
		),
		...(state.missing ?? []).map(
			(each) => `  ${missingText(each)}${each.why ? ` (${each.why})` : ""}`,
		),
		...(state.tooLong ?? []).map(
			(each) =>
				`  ${tooLongText(each)}: not counted, though later ones took their place`,
		),
		...(state.failures ?? []).map(
			(each) =>
				`  ${each.version} failed on ${each.failed} of ${plural(each.of, "sample")}, each the worst there is where the other side answered: ${[...Map.groupBy(each.why, (why) => why)].map(([why, held]) => `${why}${held.length > 1 ? ` (${held.length})` : ""}`).join("; ")}`,
		),
		...triedLines(state),
		...(state.olderRules
			? [`  drawn under older rules: ${state.olderRules}`]
			: []),
		...codeLines(state),
		...state.checksFailed.map((failed) => `  check failed: ${failed}`),
		...(state.leftOut.length
			? [
					`  left out: ${state.leftOut.length} (${[...new Set(state.leftOut.map((each) => each.why))].slice(0, 3).join("; ")})`,
				]
			: []),
		...(waiting.length
			? [
					"judge files waiting, each for a fresh judge (a subagent that wrote neither version) to read whole; it writes its answers beside the file, read as they come:",
					...waiting.map(
						(file) =>
							`  ${file.path}  (${file.answered}/${file.items} answered)`,
					),
				]
			: []),
	];
}

const sideWords = (each: PairJudgement): string => {
	if (each.settled) return "settled";
	if (each.failed && each.side === "pair") return "a failed sample";
	if (each.shownFirst) return `${each.shownFirst} shown first`;
	return each.side === "both" ? "a, b" : each.side;
};

/** One pair whole: its case, its samples, and per reading every answer on it. */
export function pairLines(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
	pairId: string,
): string[] | undefined {
	const { setup } = comparison;
	const pair = setup.pairs.find((each) => each.id === pairId);
	const answers = pairAnswersOf(records, comparison, pairId);
	if (!pair || !answers) return undefined;
	const picked = (value: number) =>
		value === 1 ? setup.a : value === 0 ? setup.b : "tie";
	return [
		`compare:${comparison.n}/${pair.id} · case ${pair.case} · ${setup.a} ${pair.a} · ${setup.b} ${pair.b}`,
		...answers.map(
			(each) =>
				`  ${each.reading} · ${sideWords(each)}: ${each.side === "pair" ? picked(each.value) : String(each.value)}${each.why ? ` · ${each.why}` : ""}`,
		),
	];
}
