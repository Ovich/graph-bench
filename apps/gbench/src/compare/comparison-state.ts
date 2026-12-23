// A comparison as it stands (node-replay §3 compare): its judges' answers read in, its verdicts, the lines that say it.
// `show compare:<n>[/<pair>]`, the verdicts and the instance's judge watcher all read it here.
import {
	type CaseInterval,
	CONFIDENCE,
	type ComparisonState,
	type CriterionVerdict,
	casesText,
	insideSpreadWordsOf,
	type JudgeFileState,
	type JudgeStanding,
	missingText,
	type PairJudgement,
	partlyReadTexts,
	scoreOf,
	standingWordOf,
	tooLongText,
	type VerdictUnit,
} from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { ComparisonRecord, Records } from "../records";
import { answersIn, answersNameOf } from "./judge-files";
import { pairAnswersOf } from "./pair-answers";
import { handOutSmaller } from "./partly-read";
import { byChanceOf } from "./verdict-bar";
import { heldToSpread, judgedConversationsOf, verdictsOf } from "./verdicts";

/**
 * The answers its judges wrote since the last read, recorded, those read partly handed out again smaller (T49); how many
 * were new or moved.
 */
export function judgesRead(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	const added = records.comparisons.judged(
		comparison.n,
		comparison.setup.files.flatMap(answersIn),
	);
	return added + handOutSmaller(records, comparison);
}

/** The items handed out again smaller, each counted once however often (T49). */
const handedSmallerOf = ({ files }: ComparisonRecord["setup"]): number =>
	files
		.filter((file) => file.smaller === 1)
		.reduce((sum, file) => sum + file.items.length, 0);

type ReadForState = Pick<Records, "comparisons" | "experiments" | "versions">;

/** The cases compared and the threads they come from, as the draw counted them. */
function countsOf({ pairs, threads }: ComparisonRecord["setup"]): {
	cases: number;
	threads: number;
} {
	const names = [...new Set(pairs.map((pair) => pair.case))];
	return {
		cases: names.length,
		threads: new Set(names.map((name) => threads[name])).size,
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
						// figures of two sets of questions are never side by side
						setup.rubric === rubric,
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

/** The newest A/A comparison beside a comparison: its first version against itself, under the same questions (T14). */
export const originalItselfOf = (
	records: Pick<Records, "comparisons">,
	{ experiment, a, rubric }: ComparisonRecord["setup"],
): ComparisonRecord | undefined =>
	records.comparisons
		.of(experiment)
		.findLast(
			({ setup }) =>
				setup.selfCheck &&
				setup.a === a &&
				setup.b === a &&
				!setup.set &&
				setup.rubric === rubric,
		);

/**
 * T14: a version's verdicts held to the original's own spread, read from the newest A/A comparison of the experiment
 * (the original against itself, under the same questions); a self-check and one confirming on other cases as they are.
 */
function spreadOf(
	records: Pick<Records, "comparisons">,
	setup: ComparisonRecord["setup"],
	verdicts: CriterionVerdict[],
): CriterionVerdict[] {
	const { a, b, set, selfCheck } = setup;
	if (selfCheck || set || a === b) return verdicts;
	const itself = originalItselfOf(records, setup);
	return itself
		? heldToSpread(
				verdicts,
				verdictsOf(itself.setup, records.comparisons.judgements(itself.n)),
			)
		: verdicts;
}

/** What a verdict counts in: conversations held back for a look, or made anew to confirm, always (m11: as finish names
 * them); else cases, where each conversation is one. */
const unitOf = (
	{ n, cases }: Pick<CriterionVerdict, "n" | "cases">,
	{ look, set }: Pick<ComparisonRecord["setup"], "look" | "set">,
): VerdictUnit =>
	n === cases && look === undefined && set !== "fresh"
		? "case"
		: "conversation";

/** The judgments in, of those the files ask: none to ask when checks alone judge it. */
const judgmentsOf = (
	files: readonly JudgeFileState[],
): ComparisonState["judgments"] => ({
	done: files.reduce(
		(sum, file) => sum + Math.min(file.answered, file.items),
		0,
	),
	of: files.reduce((sum, file) => sum + file.items, 0),
});

export function comparisonState(
	records: ReadForState,
	{ n, setup, at }: ComparisonRecord,
): ComparisonState {
	const judgements = records.comparisons.judgements(n);
	const missing = missingOf(setup);
	const { confidence, tried, look } = setup;
	const { versions: held = [], rubrics } =
		records.experiments.get(setup.experiment)?.setup ?? {};
	const since = held.length - 1 - tried;
	const beside = besideOf(records, setup);
	const answered = new Set(
		judgements.map((each) => `${each.from}\n${each.item}`),
	);
	const handedSmaller = handedSmallerOf(setup);
	// T143: the items answered by identical hand-outs at the draw are no judge's work: never counted as files to judge
	const files = setup.files
		.filter((file) => !file.reused)
		.map((file) => ({
			path: file.path,
			answers: file.answers,
			reading: file.reading,
			items: file.items.length,
			answered: file.items.filter((item) =>
				answered.has(`${answersNameOf(file)}\n${item.id}`),
			).length,
		}));
	return {
		n,
		address: `compare:${n}`,
		experiment: setup.experiment,
		a: setup.a,
		b: setup.b,
		selfCheck: setup.selfCheck,
		at,
		pairs: setup.pairs.length,
		...countsOf(setup),
		files,
		judgments: judgmentsOf(files),
		verdicts: spreadOf(records, setup, verdictsOf(setup, judgements)).map(
			(verdict) => ({ ...verdict, unit: unitOf(verdict, setup) }),
		),
		confidence,
		...(setup.judging ? { judging: setup.judging } : {}),
		rubric: setup.rubric,
		rubricNow: rubrics?.length ?? 1,
		tried,
		...(since > 0 && !setup.selfCheck ? { triedSince: since } : {}),
		...(look === undefined
			? { byChance: byChanceOf(confidence, tried) }
			: { look, ...(setup.lookedIn ? { lookedIn: setup.lookedIn } : {}) }),
		...(setup.set === "fresh" ? { isFresh: true as const } : {}),
		...(beside ? { beside } : {}),
		...(missing.length ? { missing } : {}),
		...(setup.tooLong ? { tooLong: setup.tooLong } : {}),
		...(setup.failed ? { failures: failuresOf(setup) } : {}),
		...(handedSmaller ? { handedSmaller } : {}),
		...(setup.unreadWhole
			? {
					unreadWhole: setup.unreadWhole.map((each) => ({
						reading: each.reading,
						case: each.case,
					})),
				}
			: {}),
		leftOut: setup.leftOut,
		checksFailed: setup.checksFailed,
		...(setup.wave
			? {
					wave: {
						...setup.wave,
						counted: judgedConversationsOf(setup, judgements),
					},
				}
			: {}),
	};
}

const percent = (share: number) => `${Math.round(share * 100)} %`;
const signed = (value: number, digits: number) =>
	`${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
const boundText = (value: number, digits: number) =>
	Number.isFinite(value) ? signed(value, digits) : "?";
const intervalText = ({ value, low, high }: CaseInterval, digits = 2) =>
	`${signed(value, digits)} [${boundText(low, digits)}, ${boundText(high, digits)}]`;

/** `97.5 %`. */
const percentText = (share = CONFIDENCE) =>
	`${Number((100 * share).toFixed(2))} %`;

const DELTAS_SHOWN = 5;

/** `better`, or `too few cases (9 cases from 2 threads, 6 needed)`. */
const standingText = ({ standing, n, cases, needed }: CriterionVerdict) =>
	standing === "too few cases"
		? `${standing} (${casesText(cases, n)}, ${needed} needed)`
		: standing;

/** `3 of 10 cases`. */
const ofCases = (count: number, { n }: CriterionVerdict) =>
	`${count} of ${plural(n, "case")}`;

/** Beside the standing: the cases lost under a "better", the change that a "no clear difference" could hide. */
/** T14: `the original against itself −12 to +15`, in the one score unit; T51: a result inside it, `can't tell: +4 is inside the
 * −12 to +15 the original scores against itself`, the page's words (W-8, W-9). */
export function spreadText(verdict: CriterionVerdict): string | undefined {
	const { spread, grader, winRate, withinSpread } = verdict;
	if (!spread) return undefined;
	const bound = (value: number) => {
		const score = Math.round(scoreOf(grader, Boolean(winRate), value));
		return score > 0 ? `+${score}` : `${score}`;
	};
	const varies = `${bound(spread.low)} to ${bound(spread.high)}`;
	const inside =
		withinSpread &&
		standingWordOf(verdict) === "can't tell" &&
		insideSpreadWordsOf(verdict);
	return inside
		? `can't tell: ${inside}`
		: `the original against itself ${varies}${withinSpread ? ", this inside it" : ""}`;
}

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
	const nodes = verdict.nodes.join(", ");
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
		verdict.guardrail && guardrailText(verdict),
		spreadText(verdict),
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
const lookText = ({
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
	selfCheck,
}: ComparisonState): string[] {
	if (selfCheck) return [];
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
const pairsText = ({ pairs, cases, threads }: ComparisonState) =>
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
			verdictLines(state, verdict, judges[verdict.reading]),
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
		...state.checksFailed.map((failed) => `  check failed: ${failed}`),
		...partlyReadTexts(state).map((each) => `  ${each}`),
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
