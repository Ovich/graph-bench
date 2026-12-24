// A comparison as it stands (node-replay §3 compare): its judges' answers read in, its verdicts, the lines that say it.
// `show compare:<n>[/<pair>]`, the verdicts and the instance's judge watcher all read it here.
import {
	CONFIDENCE,
	type ComparisonState,
	type CriterionVerdict,
	casesText,
	fewWordsOf,
	type JudgeStanding,
	missingText,
	type PairJudgement,
	partlyReadTexts,
	type RubricCriterion,
	scoreRangeWordsOf,
	scoreSpanWordsOf,
	spreadWordsOf,
} from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import {
	type ComparisonRecord,
	Records,
	type RecordsReader,
	replayAddressOf,
} from "../records";
import { answersIn, answersNameOf } from "./judge-files";
import { filesToCome } from "./judge-turns";
import { pairAnswersOf } from "./pair-answers";
import { handOutSmaller } from "./partly-read";
import { byChanceOf } from "./verdict-bar";
import { besideSpread, countedApart, pairsACase, verdictsOf } from "./verdicts";

/**
 * The answers its judges wrote since the last read, recorded, those read partly handed out again smaller (T49); how many
 * were new or moved. A mere reader records none.
 */
export function judgesRead(
	records: RecordsReader,
	comparison: ComparisonRecord,
): number {
	if (!Records.canWrite(records)) return 0;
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

type ReadForState = Pick<
	RecordsReader,
	"comparisons" | "experiments" | "versions" | "meta"
>;

/** A comparison's verdicts on the answers there are; of some of its pairs alone, when said. */
export const verdictsRead = (
	records: Pick<RecordsReader, "comparisons" | "meta">,
	comparison: ComparisonRecord,
	setup = comparison.setup,
): CriterionVerdict[] =>
	verdictsOf(
		setup,
		records.comparisons.judgements(comparison.n),
		filesToCome(records, comparison),
	);

/** The cases compared and the threads they come from, as the draw counted them: those picked by name when alone. */
function countsOf(setup: ComparisonRecord["setup"]): {
	cases: number;
	threads: number;
} {
	const { pairs, threads } = setup;
	const { counted } = countedApart(setup, pairs);
	const names = [
		...new Set((counted.length ? counted : pairs).map((pair) => pair.case)),
	];
	return {
		cases: names.length,
		threads: new Set(names.map((name) => threads[name])).size,
	};
}

/** The same version against the one it was made from, the newest; only beside the verdict against the original. */
function besideOf(
	records: Pick<RecordsReader, "comparisons" | "versions" | "meta">,
	{ experiment, a, b, isConfirming, rubric }: ComparisonRecord["setup"],
): ComparisonState["beside"] {
	const other =
		isConfirming || a === b || !records.versions.get(a)?.original
			? undefined
			: records.comparisons.of(experiment).findLast(
					({ setup }) =>
						setup.b === b &&
						setup.a !== a &&
						setup.a !== b &&
						!setup.isConfirming &&
						// figures of two sets of questions are never side by side
						setup.rubric === rubric,
				);
	return (
		other && {
			version: other.setup.a,
			n: other.n,
			verdicts: verdictsRead(records, other),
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

/** How many replays a case one version of an experiment holds, on these cases. */
function replaysACase(
	records: Pick<RecordsReader, "experiments">,
	setup: ComparisonRecord["setup"],
): number {
	const { experiment, a, pairs } = setup;
	const cases = new Set(pairs.map((pair) => pair.case));
	const held = records.experiments
		.held(experiment)
		.filter((each) => each.version === a && cases.has(each.caseName));
	return Math.max(held.length / cases.size, pairsACase(setup));
}

/** The same question, whether or not it must not get worse: that asks its judges nothing else. */
const isSameQuestion = (
	{ guardrail: _, ...one }: RubricCriterion,
	{ guardrail: __, ...other }: RubricCriterion,
): boolean => Bun.deepEquals(one, other);

/**
 * T14: a version's verdicts beside the original's own spread, each read from the newest A/A comparison judged of the experiment (the
 * original against itself on the same cases) that asked its question as it is now, whatever the version is judged against; a
 * question added since leaves the others theirs. That one's beside its own.
 */
function spreadOf(
	records: Pick<RecordsReader, "comparisons" | "experiments" | "meta">,
	setup: ComparisonRecord["setup"],
	verdicts: CriterionVerdict[],
): CriterionVerdict[] {
	const { experiment, isConfirming, selfCheck } = setup;
	const cases = new Set(setup.pairs.map((pair) => pair.case));
	if (selfCheck)
		return besideSpread(
			verdicts,
			{ setup, verdicts },
			replaysACase(records, setup),
			cases,
		);
	const againstItself = records.comparisons
		.of(experiment)
		.filter(
			({ setup }) => setup.selfCheck && setup.isConfirming === isConfirming,
		);
	// one still being judged moves no band there is
	const judged = againstItself.filter(
		(each) => !filesWaiting({ files: judgeFilesOf(records, each) }).length,
	);
	const itselfOn = ({ reading }: CriterionVerdict) => {
		const question = setup.criteria.find(({ name }) => name === reading);
		const hasAsked = ({ setup: { criteria } }: ComparisonRecord) =>
			question !== undefined &&
			criteria.some((each) => isSameQuestion(each, question));
		return judged.findLast(hasAsked) ?? againstItself.findLast(hasAsked);
	};
	return [...Map.groupBy(verdicts, itselfOn)]
		.flatMap(([itself, its]) =>
			itself
				? besideSpread(
						its,
						{
							setup: itself.setup,
							verdicts: verdictsRead(records, itself),
						},
						pairsACase(setup),
						cases,
					)
				: its,
		)
		.sort((one, other) => placeIn(verdicts, one) - placeIn(verdicts, other));
}

const placeIn = (
	verdicts: readonly CriterionVerdict[],
	{ reading }: CriterionVerdict,
): number => verdicts.findIndex((each) => each.reading === reading);

/** Its judge files and how many of each one's items are answered. */
export function judgeFilesOf(
	records: Pick<RecordsReader, "comparisons">,
	{ n, setup }: ComparisonRecord,
): ComparisonState["files"] {
	const answered = new Set(
		records.comparisons
			.judgements(n)
			.map((each) => `${each.from}\n${each.item}`),
	);
	// T143: the items answered by identical hand-outs at the draw are no judge's work: never counted as files to judge
	return setup.files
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
}

export function comparisonState(
	records: ReadForState,
	comparison: ComparisonRecord,
): ComparisonState {
	const { n, setup, at } = comparison;
	const missing = missingOf(setup);
	const { confidence, tried, look } = setup;
	const { versions: held = [], rubrics } =
		records.experiments.get(setup.experiment)?.setup ?? {};
	const since = held.length - 1 - tried;
	const beside = besideOf(records, setup);
	const handedSmaller = handedSmallerOf(setup);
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
		...(setup.picked ? { picked: setup.picked } : {}),
		files: judgeFilesOf(records, comparison),
		verdicts: spreadOf(records, setup, verdictsRead(records, comparison)),
		confidence,
		...(setup.judging ? { judging: setup.judging } : {}),
		rubric: setup.rubric,
		rubricNow: rubrics?.length ?? 1,
		tried,
		...(since > 0 && !setup.selfCheck ? { triedSince: since } : {}),
		...(look === undefined
			? { byChance: byChanceOf(confidence, tried) }
			: { look, ...(setup.lookedIn ? { lookedIn: setup.lookedIn } : {}) }),
		...(beside ? { beside } : {}),
		...(missing.length ? { missing } : {}),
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
	};
}

const percent = (share: number) => `${Math.round(share * 100)} %`;
/** `+0.25`, `-0.50`; float noise and −0 read `0.00`, never `-0.00`. */
const signed = (value: number, digits: number) => {
	const shown = Number(value.toFixed(digits)) || 0;
	return `${shown > 0 ? "+" : ""}${shown.toFixed(digits)}`;
};

/** `97.5 %`. */
const percentText = (share = CONFIDENCE) =>
	`${Number((100 * share).toFixed(2))} %`;

const DELTAS_SHOWN = 5;

/** Under six conversations its replays are all there is to say: no score, no interval (runs-cases-waves#D5). */
const isFew = ({ standing }: CriterionVerdict) => standing === "too few cases";

/** `better`, or, under six conversations, `8 replays better, 1 worse`. */
const standingText = (verdict: CriterionVerdict) =>
	isFew(verdict) ? fewWordsOf(verdict) : verdict.standing;

/** `3 of 10 cases`. */
const ofCases = (count: number, { n }: CriterionVerdict) =>
	`${count} of ${plural(n, "case")}`;

/** Beside the standing: the cases lost under a "better", the change that a "no clear difference" could hide. */
function beyondText(verdict: CriterionVerdict): string {
	const { standing, winRate, difference, moved } = verdict;
	if (standing === "better") return `, ${ofCases(moved.down, verdict)} lost`;
	if (standing !== "no clear difference") return "";
	const interval = winRate ?? difference;
	// V6-2: in the one score unit
	return interval
		? `: ${scoreSpanWordsOf(verdict, interval)} would look the same`
		: "";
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
		// V6-2: in the one score unit show and the page say it in
		isFew(verdict) ? undefined : scoreRangeWordsOf(verdict),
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
		verdict.guardrail && !isFew(verdict) && guardrailText(verdict),
		spreadWordsOf(verdict),
		verdict.selfCheck &&
			`${verdict.selfCheck.measure} ${verdict.selfCheck.agreement ? `${verdict.selfCheck.agreement.count}/${verdict.selfCheck.agreement.of} ` : ""}${verdict.selfCheck.state}`,
		judge && verdict.answered.of && `judge ${judge.standing}`,
	].filter(Boolean);
	const deltas = verdict.deltas
		.slice(0, DELTAS_SHOWN)
		.map(({ case: of, delta }) => `${of} ${signed(delta, 2)}`);
	return [
		said.join(" · ").replace(":  · ", ": "),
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

/** `look 3 at the cases that confirm it, exp:1 among them`; nothing on those worked on. */
const lookText = ({
	look,
	lookedIn = [],
}: Pick<ComparisonState, "look" | "lookedIn">): string | undefined =>
	look === undefined
		? undefined
		: `look ${look} at the cases that confirm it${lookedIn.length ? `, ${lookedIn.map((each) => `exp:${each}`).join(", ")} among them` : ""}`;

/** How sure it is: the versions tried, what chance alone gives over them, the look at the cases that confirm it; the parent beside. */
function triedLines({
	tried,
	triedSince,
	look,
	lookedIn,
	byChance,
	confidence,
	judging,
	beside,
	selfCheck,
	verdicts,
}: ComparisonState): string[] {
	if (selfCheck) return [];
	const chance =
		lookText({ look, lookedIn }) ??
		(judging
			? `judging ${judging} of the same samples`
			: `about ${byChance} reads better on a criterion by chance`);
	const since = triedSince
		? ` · ${plural(triedSince, "version")} tried since`
		: "";
	const parent = beside?.verdicts.map(
		(each) => `${each.reading} ${standingText(each)}`,
	);
	return [
		`  ${plural(tried, "version")} tried · ${chance}${verdicts.every(isFew) ? "" : ` · ${percentText(confidence)} intervals${confidence > CONFIDENCE ? ", worse at 95 %" : ""}`}${since}`,
		...(parent
			? [
					`  beside ${beside?.version} (compare:${beside?.n}): ${parent.join(", ")}`,
				]
			: []),
	];
}

/** `27 pairs · 9 cases from 2 threads`; the pairs alone when every case is a thread of its own; `1 pair` at one (V9-3). */
export const pairsText = ({
	pairs,
	cases,
	threads,
}: Pick<ComparisonState, "pairs" | "cases" | "threads">) =>
	`${plural(pairs, "pair")}${threads < cases ? ` · ${casesText(cases, threads)}` : ""}`;

/** The judge files whose answers are not all in. */
export const filesWaiting = ({ files }: Pick<ComparisonState, "files">) =>
	files.filter((file) => file.answered < file.items);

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

/**
 * V8-3: a pair's two replays by the address `show` reads them by, in the comparison's experiment
 * (`exp:<n>/<version>/<case>/<k>`), a replay another experiment made included; a replay it no longer holds keeps its id.
 */
export function pairAddressesOf(
	records: Pick<RecordsReader, "experiments">,
	comparison: ComparisonRecord,
	pair: { a: string; b: string },
): { a: string; b: string } {
	const { experiment } = comparison.setup;
	const held = records.experiments.held(experiment);
	const addressOf = (sampleId: string) => {
		const found = held.find((each) => each.sampleId === sampleId);
		return found ? replayAddressOf(experiment, found) : sampleId;
	};
	return { a: addressOf(pair.a), b: addressOf(pair.b) };
}

/** One pair whole: its case, its samples, and per reading every answer on it. */
export function pairLines(
	records: Pick<RecordsReader, "comparisons" | "experiments">,
	comparison: ComparisonRecord,
	pairId: string,
): string[] | undefined {
	const { setup } = comparison;
	const pair = setup.pairs.find((each) => each.id === pairId);
	const answers = pairAnswersOf(records, comparison, pairId);
	if (!pair || !answers) return undefined;
	const picked = (value: number) =>
		value === 1 ? setup.a : value === 0 ? setup.b : "tie";
	const shown = pairAddressesOf(records, comparison, pair);
	return [
		`compare:${comparison.n}/${pair.id} · case ${pair.case} · ${setup.a} ${shown.a} · ${setup.b} ${shown.b}`,
		...answers.map(
			(each) =>
				`  ${each.reading} · ${sideWords(each)}: ${each.side === "pair" ? picked(each.value) : String(each.value)}${each.why ? ` · ${each.why}` : ""}`,
		),
	];
}
