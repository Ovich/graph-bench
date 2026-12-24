// What a version's comparisons say, as the agent reads it (the evaluations design): each question under its word
// (better, worse, can't tell, no loss seen, same), with what could still hide; how sure that is; the cases to look at; what it cost. No overall winner.
import {
	type ComparisonState,
	type CriterionVerdict,
	disagreedCountOf,
	disagreedCountWords,
	fewWordsOf,
	identicalOutputsWordsOf,
	judgeText,
	missingText,
	NOT_JUDGED,
	partlyReadTexts,
	type QuestionWord,
	questionWordOf,
	reasonInNames,
	replaysWentWords,
	SAME_BAND,
	type StandingWord,
	scoreRangeWordsOf,
	standingWordOf,
} from "@graph-bench/contracts";
import {
	answersByPair,
	Compare,
	judgesOf,
	pairRowsOf,
	shareOf,
} from "../compare";
import { spendingOf } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { referenceOf } from "./experiment-state";
import {
	type FinalUse,
	finalStepOf,
	finalUseLine,
	finalUseOf,
} from "./final-step";
import { isFirstAsked } from "./first-asked";
import { Halts, stopTextOf } from "./halts";
import { rubricsOf } from "./rubric-history";
import { comparisonOf } from "./standing-comparison";
import { casesAskedOf, pickedOf, wantedOf } from "./waves";
import { nextVersionOn } from "./work-folder";
import { hasNo, yesAnswersOf, yesWordsOf } from "./yes-answers";

interface QuestionSays {
	name: string;
	/** None under six conversations, where its replays say it (runs-cases-waves#D7). */
	says?: QuestionWord;
	/** `9 of 10 cases up, 0 down`, `8 replays better, 1 worse`; none while not judged yet. */
	text: string;
	/** The picked cases' replays, beside those counted: `8 replays better, 1 worse`. */
	picked?: string;
	/** Against another version it was judged beside too. */
	againstBeside?: StandingWord;
	/** Leaving out the disputed cases says otherwise. */
	withoutDisputed?: StandingWord;
	/** Asked at the step finally seen. */
	isFinal?: true;
	/** A yes or no question's: `yes: v1 11 of 21 · original 11 of 21` (runs-cases-waves#D30). */
	yes?: string;
	/** One of the version's replays is a no there. */
	hasNo?: true;
	/** No verdict: its reader or its check read nothing on a whole side; `text` says so. */
	isUnread?: true;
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
	experiment: number;
	version: string;
	/** Its last commit's subject. */
	what?: string;
	/** What it is judged against. */
	against: string;
	/** Its comparison with that. */
	comparison: number;
	/** What it was asked to run on: `8 cases, 3 replays`; none where it is what confirms it. */
	on?: string;
	/** The cases it was given by name, never counted. */
	picked?: string[];
	/** The cases it runs on that the version it is judged against does not, and the line that adds them there. */
	notShared?: { cases: number; line: string };
	/** Another version it was judged beside too, before it was judged against one alone, and that comparison. */
	beside?: string;
	besideComparison?: number;
	questions: QuestionSays[];
	lost: CaseLost[];
	/** How far the final step was seen using what is improved, while that is in doubt. */
	finalUse?: FinalUse;
	/** When to stop, in the file's words. */
	goodEnough?: string;
	/** On how many cases it gave the outputs of what it is judged against, in words. */
	identical: string[];
	/** What its replays cost. */
	cost: number;
}

/** The cases a version runs on that what it is judged against does not; the original is given them, never short. */
function casesNotShared(
	setup: ExperimentRecord["setup"],
	version: string,
	against: string,
): string[] {
	const there = new Set(casesAskedOf(setup, against));
	return casesAskedOf(setup, version).filter((name) => !there.has(name));
}

/** The line that has the other version run on those cases too. */
export function sharedLineOf(
	{ setup }: ExperimentRecord,
	version: string,
	against: string,
): string {
	const own = setup.asked?.[against]?.against;
	return gbenchLine(
		"try",
		against,
		"--cases",
		casesNotShared(setup, version, against).join(","),
		...(own ? ["--against", own] : []),
	);
}

function notSharedOf(
	experiment: ExperimentRecord,
	version: string,
): VersionVerdict["notShared"] {
	const against = experiment.setup.asked?.[version]?.against;
	if (!against) return undefined;
	const cases = casesNotShared(experiment.setup, version, against).length;
	return cases
		? { cases, line: sharedLineOf(experiment, version, against) }
		: undefined;
}

/** Cases named on their line, a long list by its first ones. */
const PICKED_NAMED = 6;
const pickedText = (picked: readonly string[]): string =>
	`${
		picked.length > PICKED_NAMED
			? `${picked.slice(0, PICKED_NAMED).join(", ")} and ${picked.length - PICKED_NAMED} more`
			: picked.join(", ")
	}, picked`;

/** `8 cases, 3 replays`: those a version's verdict counts; picked ones alone, by name: `r156, picked, 10 replays`. */
function runsOnText(
	setup: ExperimentRecord["setup"],
	version: string,
	picked: readonly string[],
): string {
	const wanted = wantedOf(setup, version);
	const counted = [...wanted.keys()].filter((name) => !picked.includes(name));
	const replays = (counted.length ? counted : picked).map(
		(name) => wanted.get(name) ?? 0,
	);
	const [fewest, most] = [Math.min(...replays), Math.max(...replays)];
	return `${counted.length ? plural(counted.length, "case") : pickedText(picked)}, ${fewest < most ? `${fewest} to ` : ""}${plural(most, "replay")}`;
}

/** `exp:7 · v1 · the day first · on 8 cases, 3 replays`. */
export const headOnCases = (
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
): string =>
	[
		`exp:${n}`,
		version,
		records.versions.get(version)?.original
			? undefined
			: records.versions.get(version)?.why,
		`on ${runsOnText(setup, version, pickedOf(setup, version))}`,
	]
		.filter(Boolean)
		.join(" · ");

/** What a verdict counts in: conversations where it confirms (m11: as finish names them); else cases where each conversation is one. */
const unitOf = (
	{ n, cases }: CriterionVerdict,
	{ look }: Pick<ComparisonState, "look">,
) => {
	const unit = n === cases && look === undefined ? "case" : "conversation";
	return n === 1 ? unit : `${unit}s`;
};

/** What a version is judged against, as a sentence names it. */
const referenceInWords = (records: Records, against: string) =>
	records.versions.get(against)?.original ? "the original" : against;

/** C3-2-13: on how many cases the version gave the outputs of what it is judged against, said once for all its questions;
 * where they do not read the same outputs, each count after its questions. */
export function identicalTexts(
	records: Records,
	verdicts: readonly CriterionVerdict[],
	against: string,
): string[] {
	const byWords = Map.groupBy(
		verdicts.filter(({ identicalCases }) => identicalCases),
		({ identicalCases }) =>
			identicalOutputsWordsOf(
				identicalCases as NonNullable<typeof identicalCases>,
				referenceInWords(records, against),
			),
	);
	return [...byWords].map(
		([words, its]) =>
			`${byWords.size > 1 ? `${its.map(({ reading }) => reading).join(", ")}: ` : ""}${words}`,
	);
}

/** Those with no verdict for one same reason told together, that reason once. */
export function unreadTogether<T extends { name: string; text: string }>(
	questions: readonly (T & Pick<QuestionSays, "isUnread">)[],
): T[] {
	return [
		...Map.groupBy(questions, ({ name, text, isUnread }) =>
			isUnread ? text : name,
		).values(),
	].map((its) => ({
		...(its[0] as T),
		name: its.map(({ name }) => name).join(", "),
	}));
}

/** How far a question's verdict moved, on how many, and what more would settle it. */
function movedText(verdict: CriterionVerdict, state: ComparisonState): string {
	const { confidence } = state;
	const { moved, n, standing, identical, noVerdict } = verdict;
	const unit = unitOf(verdict, state);
	if (noVerdict) return noVerdict;
	if (identical !== undefined) return "the same output on every case";
	if (standing === "too few cases") return fewWordsOf(verdict);
	if (standing === "not judged yet") return "";
	const down = `${moved.down} of ${n} down`;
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
	const byPair = answersByPair(records, comparison);
	return [...byCase]
		.flatMap(([of, held]) => {
			const losses = new Map<string, { lost: number; why?: string }>();
			for (const pair of held) {
				const answers = (byPair.get(pair.id) ?? []).filter(
					({ reading }) => !isFirstAsked(reading),
				);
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

/** Each question's reason in show's words, after its word: how far it moved and, T146, how often a pair's
 * two judgments disagreed; one source for a version's verdict and two versions side by side. */
export function questionReasonsOf(
	records: Records,
	comparison: ComparisonRecord,
	state: ComparisonState,
): (verdict: CriterionVerdict) => string {
	const pairs = pairRowsOf(records, comparison);
	return (verdict) =>
		[
			movedText(verdict, state),
			disagreedCountWords(disagreedCountOf(pairs, verdict.reading)),
		]
			.filter(Boolean)
			.join(" · ");
}

export function verdictOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	/** Another comparison than the one on the cases worked on: what confirms it, against the original. */
	confirming?: ComparisonRecord,
): VersionVerdict | undefined {
	const comparison =
		confirming ??
		comparisonOf(
			records,
			experiment,
			referenceOf(records, experiment, version),
			version,
		);
	if (!comparison) return undefined;
	const state = Compare.stateOf(records, comparison.n) as ComparisonState;
	const { beside } = state;
	const notShared = confirming ? undefined : notSharedOf(experiment, version);
	const { setup } = experiment;
	const picked = pickedOf(setup, version);
	const isCounted = comparison.setup.pairs.some(
		(pair) => !comparison.setup.picked?.includes(pair.case),
	);
	const { disputed, goodEnough } = setup.file.read;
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
	const { a, b } = comparison.setup;
	const yesOf = new Map(
		yesAnswersOf(records, comparison).map((each) => [each.question, each]),
	);
	return {
		experiment: experiment.n,
		version,
		...(what ? { what } : {}),
		against: comparison.setup.a,
		comparison: comparison.n,
		...(confirming
			? {}
			: {
					on: runsOnText(setup, version, picked),
					...(picked.length ? { picked } : {}),
				}),
		...(notShared ? { notShared } : {}),
		...(beside ? { beside: beside.version, besideComparison: beside.n } : {}),
		questions: state.verdicts.map((verdict) => {
			const isFew = verdict.standing === "too few cases" && !verdict.noVerdict;
			const says = isFew ? undefined : questionWordOf(verdict);
			const than = beside?.verdicts.find(
				(each) => each.reading === verdict.reading,
			);
			const other = without?.find((each) => each.reading === verdict.reading);
			const answers = yesOf.get(verdict.reading);
			const yes = answers && yesWordsOf(answers, { a, b });
			return {
				name: verdict.reading,
				...(says ? { says } : {}),
				text: reasonOf(verdict),
				...(yes ? { yes } : {}),
				...(answers && hasNo(answers) ? { hasNo: true as const } : {}),
				...(verdict.noVerdict ? { isUnread: true as const } : {}),
				...(verdict.picked && isCounted
					? { picked: replaysWentWords(verdict.picked) }
					: {}),
				...(finalStep && verdict.nodes.includes(finalStep)
					? { isFinal: true as const }
					: {}),
				...(than ? { againstBeside: standingWordOf(than) } : {}),
				...(other && says && standingWordOf(other) !== says
					? { withoutDisputed: standingWordOf(other) }
					: {}),
			};
		}),
		identical: identicalTexts(records, state.verdicts, comparison.setup.a),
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

/** `79 of 84 right · v2 75 · original 70`, the last what it is judged against, for each check that answers by how many were right. */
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
	const { against, comparison, besideComparison, beside } = verdict;
	const before = rightOn(comparison, "a");
	const between = besideComparison ? rightOn(besideComparison, "a") : undefined;
	// T72: a check as first asked is the "but" line's, never a row of its own
	const shown = [...rightOn(comparison, "b")].filter(
		([name]) => !isFirstAsked(name),
	);
	return labelled("right", shown, ([name, { right, of }]) =>
		[
			`${name}: ${right} of ${of}`,
			...(between?.get(name) ? [`${beside} ${between.get(name)?.right}`] : []),
			`${against} ${before.get(name)?.right ?? 0}`,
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
	beside?: string,
	isSaid = each.isFinal,
): string =>
	[
		`${each.name}: ${[isSaid && each.says, each.text].filter(Boolean).join(" · ")}`,
		...(each.withoutDisputed
			? [`without the disputed cases: ${each.withoutDisputed}`]
			: []),
		...(each.againstBeside ? [`against ${beside}: ${each.againstBeside}`] : []),
	].join(" · ");

/** The questions under one label, each with what stands under it. */
const saidLines = (
	label: string,
	questions: readonly QuestionSays[],
	beside: string | undefined,
): string[] => {
	const its = unreadTogether(questions);
	return labelled(label, its, (each) => questionLine(each, beside)).flatMap(
		(text, at) => {
			const { yes } = its[at] ?? {};
			return [text, ...(yes ? [line("", `  ${yes}`)] : [])];
		},
	);
};

/** `exp:7 · v1 · the day first · on 8 cases, 3 replays, against the original`. */
function verdictHead(
	records: Records,
	{ experiment, version, what, on, against }: VersionVerdict,
): string {
	const than = referenceInWords(records, against);
	return [`exp:${experiment}`, version, what, on && `on ${on}, against ${than}`]
		.filter(Boolean)
		.join(" · ");
}

/** `cases  on the 5 both run on: gbench try v1 --cases r4,r9,r12 adds the other 3 there`. */
const notSharedLines = (
	{ setup }: ExperimentRecord,
	{ version, notShared }: VersionVerdict,
): string[] =>
	notShared
		? [
				line(
					"cases",
					`on the ${casesAskedOf(setup, version).length - notShared.cases} both run on: ${notShared.line} adds the other ${notShared.cases} there`,
				),
			]
		: [];

/** `r156, picked: 8 replays better, 1 worse`, beside what is counted; each question named once there are several. */
function pickedLines({ questions, picked = [] }: VersionVerdict): string[] {
	const its = questions.flatMap(({ name, picked: went }) =>
		went ? [questions.length > 1 ? `${name} ${went}` : went] : [],
	);
	return its.length ? [`  ${pickedText(picked)}: ${its.join(" · ")}`] : [];
}

/** Each question with its word, under the part of a finished version it was read on. */
export const askedLines = (
	label: string,
	{ questions, beside }: VersionVerdict,
	isFinal?: boolean,
) =>
	labelled(
		label,
		questions.filter(
			(each) => isFinal === undefined || Boolean(each.isFinal) === isFinal,
		),
		(each) => questionLine(each, beside, true),
	);

/** How far the final step uses what is improved, while in doubt, under the questions asked there. */
export const finalUseLines = (
	finalUse: FinalUse | undefined,
	questions: readonly QuestionSays[],
): string[] =>
	finalUse
		? [
				line(
					questions.some(({ isFinal }) => isFinal) ? "" : "final step",
					finalUseLine(finalUse),
				),
			]
		: [];

/** SH-8: under what confirms a version (`heldLines`), the questions on the cases worked on stand together, as `finish`
 * says them; else each under its word. */
export function verdictLines(
	records: Records,
	verdict: VersionVerdict,
	{ isUnderHeld = false } = {},
): string[] {
	const { beside, questions, lost, finalUse, goodEnough, cost } = verdict;
	const experiment = records.experiments.get(
		verdict.experiment,
	) as ExperimentRecord;
	const record = records.comparisons.get(
		verdict.comparison,
	) as ComparisonRecord;
	const state = Compare.stateOf(records, verdict.comparison) as ComparisonState;
	const under = (says: StandingWord) =>
		saidLines(
			says,
			questions.filter((each) => !each.isFinal && each.says === says),
			beside,
		);
	const byWord = () => [
		...saidLines(
			"final step",
			questions.filter(({ isFinal }) => isFinal),
			beside,
		),
		...finalUseLines(finalUse, questions),
		...questions
			.filter((each) => !each.isFinal && !each.says)
			.flatMap((each) => [
				`  ${questionLine(each, beside)}`,
				...(each.yes ? [`    ${each.yes}`] : []),
			]),
		...under("better"),
		...under("worse"),
		...under("can't tell"),
		...under("no loss seen"),
		...under("same"),
		// V6-1: the questions no judgment reached yet, named together, as the experiment's version line names them
		...labelled(
			NOT_JUDGED,
			[
				questions
					.filter((each) => !each.isFinal && each.says === NOT_JUDGED)
					.map(({ name }) => name),
			].filter((names) => names.length),
			(names) => names.join(", "),
		),
	];
	return [
		verdictHead(records, verdict),
		...notSharedLines(experiment, verdict),
		...(isUnderHeld ? askedLines("worked on", verdict) : byWord()),
		...pickedLines(verdict),
		...verdict.identical.map((each) => `  ${each}`),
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

/** A case of the original there, with all its replays, by the case's own name (F21). */
export const caseOfOriginalPageOf = (
	{ pageUrl }: Pick<VerbContext<Records>, "pageUrl">,
	experiment: number,
	original: string,
	caseName: string,
): { page?: string } =>
	pageUrl
		? { page: `${pageUrl}#exp:${experiment}/${original}/${caseName}` }
		: {};

/** What follows a verdict: where it lost, what it wrote otherwise (runs-cases-waves, section 3), else the next version, built on it. */
export function nextOfVerdict(
	context: VerbContext<Records>,
	{ version, lost }: VersionVerdict,
): { line: string; how?: string } {
	return lost.length
		? { line: gbenchLine("show", version, "--diff") }
		: nextVersionOn(context, version);
}

/** `v3 · the day first · better says when · worse kind · against v2`; under six conversations, each question's replays. */
export function versionLine(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string {
	const { n, setup } = experiment;
	const what = records.versions.get(version)?.why;
	const record = comparisonOf(
		records,
		experiment,
		referenceOf(records, experiment, version),
		version,
	);
	const verdicts =
		(record && Compare.stateOf(records, record.n)?.verdicts) ?? [];
	const isFew = ({ standing, noVerdict }: CriterionVerdict) =>
		standing === "too few cases" && !noVerdict;
	const byWord = Map.groupBy(
		verdicts.filter((each) => !isFew(each)),
		questionWordOf,
	);
	const says = (
		[
			"better",
			"worse",
			"can't tell",
			"no loss seen",
			"same",
			NOT_JUDGED,
		] as const
	).flatMap((word) => {
		const its = byWord.get(word);
		return its
			? [`${word} ${its.map(({ reading }) => reading).join(", ")}`]
			: [];
	});
	const asked = rubricsOf(setup).length;
	const against = setup.asked?.[version]?.against;
	const finished = records.decisions
		.of(n)
		.findLast((each) => each.version === version);
	const askedThen = finished?.comparison
		? records.comparisons.get(finished.comparison)?.setup.rubric
		: undefined;
	const stop = Halts.stopOf(records, n, version);
	const isEarlier = askedThen && askedThen !== asked;
	const outcome =
		finished && `${finished.kind}${isEarlier ? ` by rubric ${askedThen}` : ""}`;
	return `  ${[
		version,
		what,
		...verdicts
			.filter(isFew)
			.map((each) => `${each.reading}: ${fewWordsOf(each)}`),
		...says,
		record && record.setup.rubric < asked ? EARLIER_RUBRIC : undefined,
		against && `against ${against}`,
		stop && stopTextOf(stop),
		outcome,
	]
		.filter(Boolean)
		.join(" · ")}`;
}

/** What is said of a result the questions in force were not asked for (runs-cases-waves#D9). */
export const EARLIER_RUBRIC = "earlier rubric";
