// What a version's comparisons say, as the agent reads it (the evaluations design): each question under its word
// (better, worse, can't tell, no loss seen, same), with what could still hide; how sure that is; the cases to look at; what it cost. No overall winner.
import {
	type ComparisonState,
	type CriterionVerdict,
	disagreedCountOf,
	disagreedCountWords,
	identicalOutputsWordsOf,
	judgeText,
	missingText,
	partlyReadTexts,
	type QuestionWord,
	questionWordOf,
	reasonInNames,
	SAME_BAND,
	type StandingWord,
	scoreRangeWordsOf,
	standingWordOf,
	TO_JUDGE,
	tooFewReasonOf,
	tooLongText,
} from "@graph-bench/contracts";
import {
	Compare,
	judgesOf,
	pairAnswersOf,
	pairRowsOf,
	shareOf,
} from "../compare";
import { spendingOf } from "../cost";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { originalIn } from "./experiment-state";
import {
	type FinalUse,
	finalStepOf,
	finalUseLine,
	finalUseOf,
} from "./final-step";
import { isFirstAsked } from "./first-asked";
import { rubricsOf } from "./rubric-history";
import { nextVersionOn } from "./work-folder";

interface QuestionSays {
	name: string;
	says: QuestionWord;
	/** `9 of 10 cases up, 0 down`; none while not judged yet. */
	text: string;
	/** Against the version it was built on. */
	againstParent?: StandingWord;
	/** Leaving out the disputed cases says otherwise. */
	withoutDisputed?: StandingWord;
	/** Asked at the step finally seen. */
	isFinal?: true;
}

/** A case the version loses on: on how many of its replays, on which question, in a judge's words. */
interface CaseLost {
	case: string;
	question: string;
	lost: number;
	of: number;
	why?: string;
}

export interface VersionVerdict {
	version: string;
	/** Its last commit's subject. */
	what?: string;
	parent?: string;
	/** Its comparison with the original, and with its parent. */
	comparison: number;
	parentComparison?: number;
	questions: QuestionSays[];
	lost: CaseLost[];
	/** How far the final step was seen using what is improved, while that is in doubt. */
	finalUse?: FinalUse;
	/** When to stop, in the file's words. */
	goodEnough?: string;
	/** What its replays cost. */
	cost: number;
}

/** The version's newest comparison with another, under the questions in force. */
export const comparisonOf = (
	records: Records,
	{ n, setup }: Pick<ExperimentRecord, "n" | "setup">,
	a: string,
	b: string,
): ComparisonRecord | undefined => {
	const its = records.comparisons
		.of(n)
		.filter(
			(each) => each.setup.a === a && each.setup.b === b && !each.setup.set,
		);
	// one set aside is read on the questions it was last judged on
	return (
		its.findLast((each) => each.setup.rubric === rubricsOf(setup).length) ??
		(setup.setAside?.includes(b) ? its.at(-1) : undefined)
	);
};

/** The version another was built on, as git shows it, when the experiment holds it. */
export function parentIn(
	at: VersionsAt,
	{ setup }: ExperimentRecord,
	version: string,
): string | undefined {
	const parent = Versions.parentOf(at, version, setup.original);
	return parent && parent !== version && setup.versions.includes(parent)
		? parent
		: undefined;
}

/** What a verdict counts in: conversations held back, or made anew to confirm, always (m11: as finish names them); else
 * cases where each conversation is one. */
const unitOf = (
	{ n, cases }: CriterionVerdict,
	{ look, isFresh }: Pick<ComparisonState, "look" | "isFresh">,
) => {
	const unit =
		n === cases && look === undefined && !isFresh ? "case" : "conversation";
	return n === 1 ? unit : `${unit}s`;
};

/** A question's verdict in show's words; C3-2-13: with how many cases the version gave the original's outputs on. */
function questionText(
	verdict: CriterionVerdict,
	state: ComparisonState,
): string {
	const { identical, identicalCases } = verdict;
	if (!identicalCases) return movedText(verdict, state);
	const sameOutputs = identicalOutputsWordsOf(identicalCases);
	return identical !== undefined
		? sameOutputs
		: `${movedText(verdict, state)} · ${sameOutputs}`;
}

/** How far a question's verdict moved, on how many, and what more would settle it. */
function movedText(verdict: CriterionVerdict, state: ComparisonState): string {
	const { confidence } = state;
	const { moved, n, standing, identical } = verdict;
	const unit = unitOf(verdict, state);
	if (identical !== undefined) return "the same output on every case";
	if (standing === "too few cases") return tooFewReasonOf(verdict, unit);
	if (standing === "not judged yet") return "";
	const down = `${moved.down} of ${n} down`;
	if (verdict.withinSpread && standingWordOf(verdict) !== "same")
		return `${moved.up} of ${n} ${unit} up, ${moved.down} down`;
	switch (standingWordOf(verdict)) {
		case "better": {
			// V6-2: its score and interval, as compare and the page say them
			const range = scoreRangeWordsOf(verdict);
			return `${moved.up} of ${n} ${unit} up, ${moved.down} down${range ? ` · ${range}` : ""}`;
		}
		case "same":
			return `${moved.up} of ${n} ${unit} up, ${moved.down} down · within ±${SAME_BAND} of no change`;
		case "worse":
			return `${moved.down} of ${n} ${unit} down${moved.up ? `, ${moved.up} up` : ""}`;
		default: {
			const { couldHide, more } = Compare.doubtOf(verdict, confidence);
			return [
				verdict.guardrail
					? `${down}, up to ${couldHide} could hide`
					: `${moved.up} of ${n} ${unit} up, ${moved.down} down`,
				...(more
					? [
							`${more} more ${more === 1 ? "conversation" : "conversations"} would settle it`,
						]
					: []),
			].join(" · ");
		}
	}
}

/** The comparison read without some of its cases: what is disputed there decides nothing. */
function withoutCases(
	records: Records,
	comparison: ComparisonRecord,
	cases: readonly string[],
): CriterionVerdict[] | undefined {
	const pairs = comparison.setup.pairs.filter(
		(pair) => !cases.includes(pair.case),
	);
	return pairs.length === comparison.setup.pairs.length
		? undefined
		: Compare.readOn(records, comparison, pairs);
}

/** The cases it loses on, those lost on the most questions first. */
function casesLost(records: Records, comparison: ComparisonRecord): CaseLost[] {
	const { a, b, pairs } = comparison.setup;
	const byCase = Map.groupBy(pairs, (pair) => pair.case);
	return [...byCase]
		.flatMap(([of, held]) => {
			const losses = new Map<string, { lost: number; why?: string }>();
			for (const pair of held) {
				const answers = (
					pairAnswersOf(records, comparison, pair.id) ?? []
				).filter(({ reading }) => !isFirstAsked(reading));
				for (const [reading, its] of Map.groupBy(
					answers,
					(each) => each.reading,
				)) {
					const sideOf = (side: "a" | "b") =>
						its.find((each) => each.side === side || each.side === "both")
							?.value;
					const picks = its.filter((each) => each.side === "pair");
					const share = picks.length
						? picks.reduce((sum, each) => sum + each.value, 0) / picks.length
						: undefined;
					const [before, now] = [sideOf("a"), sideOf("b")];
					const isLost =
						share === undefined
							? before !== undefined && now !== undefined && now < before
							: share > 0.5;
					if (!isLost) continue;
					const told = its.findLast(
						(each) =>
							each.why &&
							(each.side === "pair" ? each.value === 1 : each.side !== "a"),
					);
					const loss = losses.get(reading) ?? { lost: 0 };
					const why =
						loss.why ??
						(told?.why && reasonInNames(told.why, told.shownFirst, a, b));
					losses.set(reading, {
						lost: loss.lost + 1,
						...(why ? { why } : {}),
					});
				}
			}
			const [worst] = [...losses].sort(
				([, one], [, other]) => other.lost - one.lost,
			);
			return worst
				? [
						{
							case: of,
							question: worst[0],
							...worst[1],
							of: held.length,
							questions: losses.size,
						},
					]
				: [];
		})
		.sort(
			(one, other) =>
				other.questions - one.questions ||
				other.lost / other.of - one.lost / one.of,
		)
		.map(({ questions: _, ...each }) => each);
}

/** Each question's reason in show's words, after its word: how far it moved, the A/A line and, T146, how often a pair's
 * two judgments disagreed; one source for a version's verdict and two versions side by side. */
export function questionReasonsOf(
	records: Records,
	comparison: ComparisonRecord,
	state: ComparisonState,
): (verdict: CriterionVerdict) => string {
	const pairs = pairRowsOf(records, comparison);
	return (verdict) =>
		[
			questionText(verdict, state),
			Compare.spreadText(verdict),
			disagreedCountWords(disagreedCountOf(pairs, verdict.reading)),
		]
			.filter(Boolean)
			.join(" · ");
}

export function verdictOf(
	records: Records,
	at: VersionsAt,
	experiment: ExperimentRecord,
	version: string,
	/** Another comparison with the original than the one on the cases worked on: what confirms it. */
	confirming?: ComparisonRecord,
): VersionVerdict | undefined {
	const original = originalIn(records, experiment);
	const comparison =
		confirming ?? comparisonOf(records, experiment, original, version);
	if (!comparison) return undefined;
	// a confirmation is against the original alone
	const parent = confirming ? undefined : parentIn(at, experiment, version);
	const beside = parent
		? comparisonOf(records, experiment, parent, version)
		: undefined;
	const state = Compare.stateOf(records, comparison.n) as ComparisonState;
	const parentState = beside ? Compare.stateOf(records, beside.n) : undefined;
	const { disputed, goodEnough } = experiment.setup.file.read;
	const without = withoutCases(records, comparison, disputed);
	const finalStep = finalStepOf(experiment.setup.file.read);
	const use = finalUseOf(records, experiment);
	const cost = records.samples
		.headsNamed(
			records.experiments
				.held(experiment.n)
				.filter((each) => each.version === version)
				.map(({ sampleId }) => sampleId),
		)
		.reduce((sum, each) => sum + each.cost, 0);
	const what = records.versions.get(version)?.why;
	const reasonOf = questionReasonsOf(records, comparison, state);
	return {
		version,
		...(what ? { what } : {}),
		...(parent ? { parent } : {}),
		comparison: comparison.n,
		...(beside ? { parentComparison: beside.n } : {}),
		questions: state.verdicts.map((verdict) => {
			const says = questionWordOf(verdict);
			const than = parentState?.verdicts.find(
				(each) => each.reading === verdict.reading,
			);
			const other = without?.find((each) => each.reading === verdict.reading);
			return {
				name: verdict.reading,
				says,
				text: reasonOf(verdict),
				...(finalStep && verdict.nodes.includes(finalStep)
					? { isFinal: true as const }
					: {}),
				...(than ? { againstParent: standingWordOf(than) } : {}),
				...(other && standingWordOf(other) !== says
					? { withoutDisputed: standingWordOf(other) }
					: {}),
			};
		}),
		lost: casesLost(records, comparison),
		...(goodEnough ? { goodEnough } : {}),
		...(use?.doubt ? { finalUse: use } : {}),
		cost,
	};
}

const LABEL_WIDTH = 14;
export const line = (label: string, text: string) =>
	`  ${label.padEnd(LABEL_WIDTH)}${text}`;

/** Each in a line, the first one under its label. */
export const labelled = <T>(
	label: string,
	them: readonly T[],
	textOf: (each: T) => string,
): string[] => them.map((each, at) => line(at ? "" : label, textOf(each)));

/** `79 of 84 right · v2 75 · original 70`, for each check that answers by how many were right. */
export function rightLines(
	records: Records,
	verdict: VersionVerdict,
): string[] {
	const rightOn = (n: number, side: "a" | "b") => {
		const record = records.comparisons.get(n);
		if (!record) return new Map<string, { right: number; of: number }>();
		const its = new Set(record.setup.pairs.map((pair) => pair[side]));
		const sums = new Map<string, { right: number; of: number }>();
		for (const each of records.comparisons.judgements(n)) {
			const share =
				each.from === "checks" && its.has(each.item)
					? shareOf(each.why)
					: undefined;
			if (!share) continue;
			const sum = sums.get(each.reading) ?? { right: 0, of: 0 };
			sums.set(each.reading, {
				right: sum.right + share.right,
				of: sum.of + share.of,
			});
		}
		return sums;
	};
	const { comparison, parentComparison, parent } = verdict;
	const before = rightOn(comparison, "a");
	const between = parentComparison ? rightOn(parentComparison, "a") : undefined;
	// T72: a check as first asked is the "but" line's, never a row of its own
	const shown = [...rightOn(comparison, "b")].filter(
		([name]) => !isFirstAsked(name),
	);
	return labelled("right", shown, ([name, { right, of }]) =>
		[
			`${name}: ${right} of ${of}`,
			...(between?.get(name) ? [`${parent} ${between.get(name)?.right}`] : []),
			`original ${before.get(name)?.right ?? 0}`,
		].join(" · "),
	);
}

/** How far it can be trusted: chance, the judges against the person's labels, what is missing. */
export function sureLines(
	records: Records,
	comparison: ComparisonRecord,
	state: ComparisonState,
	isBetterSomewhere: boolean,
): string[] {
	const judges = Object.entries(judgesOf(records, comparison)).filter(
		([name]) => !isFirstAsked(name),
	);
	const unchecked = judges.flatMap(([name, { standing }]) =>
		standing === "unchecked" ? [name] : [],
	);
	const said = [
		...(state.byChance && isBetterSomewhere
			? [
					`${state.byChance.replace(/^(\d+) in (\d+)$/, "$1 version in $2")} that is no better would read like this`,
				]
			: []),
		...(state.judging
			? [`judged ${state.judging} times on these outputs`]
			: []),
		...(unchecked.length
			? [
					`judge${unchecked.length === 1 ? "" : "s"} not checked by the person: ${unchecked.join(", ")}`,
				]
			: []),
		...judges.flatMap(([name, judge]) =>
			judge.standing === "disagrees"
				? [
						`"${name}": its judge ${judgeText(judge).replaceAll("you", "the person")}`,
					]
				: [],
		),
		...(state.missing ?? []).map(missingText),
		...(state.tooLong ?? []).map(tooLongText),
		...(state.failures ?? []).map(
			(each, _, all) =>
				`${all.length === 1 ? `fails on ${each.version} only` : `${each.version} failed on`} (${each.failed} of ${plural(each.of, "replay")}): ${[...new Set(each.why)].slice(0, 2).join("; ")}`,
		),
		...state.checksFailed.map((each) => `check failed: ${each}`),
		...partlyReadTexts(state),
	];
	return said.length ? [line("how sure", said.join(" · "))] : [];
}

/** The case it loses most on, and one it loses on another question. */
const toLookAt = (lost: readonly CaseLost[]): CaseLost[] =>
	[
		lost[0],
		lost.find((each) => each.question !== lost[0]?.question) ?? lost[1],
	].filter((each) => each !== undefined);

const lostText = ({ case: of, question, lost, of: replays, why }: CaseLost) =>
	`${of} loses ${lost} of ${replays} on ${question}${why ? `: "${why}"` : ""}`;

/** `left $4.40`, of the project's budget. */
export function leftText(records: Records): string {
	const spending = spendingOf(records);
	if (!spending) return "no budget set";
	return `left ${moneyText(spending.left)}`;
}

/** `kind: 2 of 12 down, up to 4 could hide · against v2: worse`. */
export const questionLine = (
	each: QuestionSays,
	parent?: string,
	isSaid = each.isFinal,
): string =>
	[
		`${each.name}: ${[isSaid && each.says, each.text].filter(Boolean).join(" · ")}`,
		...(each.withoutDisputed
			? [`without the disputed cases: ${each.withoutDisputed}`]
			: []),
		...(each.againstParent ? [`against ${parent}: ${each.againstParent}`] : []),
	].join(" · ");
/** The verdict in lines; a state under which nothing stands is left out. */
export function verdictLines(
	records: Records,
	verdict: VersionVerdict,
): string[] {
	const { version, what, parent, questions, lost, finalUse, goodEnough, cost } =
		verdict;
	const record = records.comparisons.get(
		verdict.comparison,
	) as ComparisonRecord;
	const state = Compare.stateOf(records, verdict.comparison) as ComparisonState;
	const under = (says: StandingWord) =>
		labelled(
			says,
			questions.filter((each) => !each.isFinal && each.says === says),
			(each) => questionLine(each, parent),
		);
	return [
		[version, what, parent && `built on ${parent}`].filter(Boolean).join(" · "),
		...labelled(
			"final step",
			questions.filter(({ isFinal }) => isFinal),
			(each) => questionLine(each, parent),
		),
		...(finalUse
			? [
					line(
						questions.some(({ isFinal }) => isFinal) ? "" : "final step",
						finalUseLine(finalUse),
					),
				]
			: []),
		...under("better"),
		...under("worse"),
		...under("can't tell"),
		...under("no loss seen"),
		...under("same"),
		// V6-1: the questions no judgment reached yet, named together, as the experiment's version line names them
		...labelled(
			TO_JUDGE,
			[
				questions
					.filter((each) => !each.isFinal && each.says === TO_JUDGE)
					.map(({ name }) => name),
			].filter((names) => names.length),
			(names) => names.join(", "),
		),
		...rightLines(records, verdict),
		...sureLines(
			records,
			record,
			state,
			questions.some(({ says }) => says === "better"),
		),
		...(lost.length
			? [line("look at", toLookAt(lost).map(lostText).join(" · "))]
			: []),
		...(goodEnough ? [line("good enough", goodEnough)] : []),
		line("cost", `${moneyText(cost)} · ${leftText(records)}`),
	];
}

/** Where the person sees it on their page, as an answer carries it: a version's result, or one pair of outputs. */
export const pageOf = (
	{ pageUrl }: Pick<VerbContext<Records>, "pageUrl">,
	{ n, setup }: ComparisonRecord,
	pair?: string,
): { page?: string } =>
	pageUrl
		? {
				page: `${pageUrl}#exp:${setup.experiment}/compare:${n}${pair ? `/${pair}` : ""}`,
			}
		: {};

/** What follows a verdict: the case it loses most on, else the next version, built on it. */
export function nextOfVerdict(
	context: VerbContext<Records>,
	{ version, lost }: VersionVerdict,
): { line: string; how?: string; asks?: string } {
	const [first] = lost;
	return first
		? { line: `gbench show ${version}/${first.case}` }
		: nextVersionOn(context, version);
}

/** `v3 · the day first · better says when · worse kind · can't tell length`. */
export function versionLine(
	records: Records,
	n: number,
	original: string,
	version: string,
): string {
	const what = records.versions.get(version)?.why;
	const record = records.comparisons
		.of(n)
		.findLast(
			({ setup }) => setup.a === original && setup.b === version && !setup.set,
		);
	const verdicts = record && Compare.stateOf(records, record.n)?.verdicts;
	const byWord = Map.groupBy(verdicts ?? [], questionWordOf);
	const says = (
		["better", "worse", "can't tell", "no loss seen", "same", TO_JUDGE] as const
	).flatMap((word) => {
		const its = byWord.get(word);
		return its
			? [`${word} ${its.map(({ reading }) => reading).join(", ")}`]
			: [];
	});
	const finished = records.decisions
		.of(n)
		.findLast((each) => each.version === version);
	const setup = records.experiments.get(n)?.setup;
	const askedThen = finished?.comparison
		? records.comparisons.get(finished.comparison)?.setup.rubric
		: undefined;
	const isEarlier = setup && askedThen && askedThen !== rubricsOf(setup).length;
	const outcome =
		finished &&
		`${finished.kind}${isEarlier ? ` by questions ${askedThen}` : ""}`;
	return `  ${[version, what, ...says, outcome].filter(Boolean).join(" · ")}`;
}
