// A yes or no question by its answers (runs-cases-waves#D30): how many of each side's replays are a yes, each counted
// once, and `gbench show <version> --no`: the cases behind each no, a replay beside the other side's.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { answersByPair } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	DrawnPair,
	ExperimentRecord,
	Records,
} from "../records";
import {
	charsAsked,
	maxRefused,
	openingWordsOf,
	type Part,
	partsWithin,
	widerLine,
} from "./answer-parts";
import { originalIn, referenceOf } from "./reading/experiment-state";
import { shortList } from "./reading/short-list";
import {
	comparisonOf,
	filesLeftOf,
	stillToJudge,
} from "./reading/standing-comparison";
import { wantedOf } from "./reading/waves";
import { WorkNow } from "./reading/work-now";
import { replaysOn } from "./show-case";

const SIDES = ["a", "b"] as const;
type Side = (typeof SIDES)[number];

/** What a replay was answered: once or more, always the same, else both ways. */
interface Answer {
	is: "yes" | "no" | "both ways";
	why?: string;
}

/** A question's answers on each side, by replay. A check's: a pass is its yes, anything less its no. */
interface YesAnswers {
	question: string;
	isCheck?: true;
	of: Record<Side, Map<string, Answer>>;
}

/** Each yes or no question of a comparison, its answers by replay: one in several pairs is there once, one that crashed or
 * was not judged is not. */
export function yesAnswersOf(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
	/** The checks too. */
	{ withChecks = false } = {},
): YesAnswers[] {
	const { criteria, pairs } = comparison.setup;
	const asked = criteria.filter(
		({ grader }) =>
			grader === "yes or no" || (withChecks && grader === "programmatic"),
	);
	if (!asked.length) return [];
	const byPair = answersByPair(records, comparison);
	return asked.map(({ name, grader }) => {
		const of: YesAnswers["of"] = { a: new Map(), b: new Map() };
		for (const pair of pairs)
			for (const each of byPair.get(pair.id) ?? []) {
				if (each.reading !== name || each.failed) continue;
				const is = each.value === 1 ? "yes" : "no";
				const { why } = each;
				for (const side of SIDES) {
					if (each.side !== side && each.side !== "both") continue;
					const before = of[side].get(pair[side]);
					of[side].set(
						pair[side],
						before && before.is !== is
							? { is: "both ways" }
							: { is, ...(why ? { why } : {}) },
					);
				}
			}
		return {
			question: name,
			...(grader === "programmatic" ? { isCheck: true as const } : {}),
			of,
		};
	});
}

/** How many of a side's replays were answered so, of those answered one way; those answered both ways said apart. */
function countWords(answers: Map<string, Answer>, is: "yes" | "no"): string {
	const all = [...answers.values()];
	const both = all.filter((each) => each.is === "both ways").length;
	return [
		`${all.filter((each) => each.is === is).length} of ${all.length - both}`,
		...(both ? [`${both} answered both ways`] : []),
	].join(", ");
}

/** `yes: v1 11 of 21 · original 11 of 21`; none before one is judged. */
export const yesWordsOf = (
	{ of }: YesAnswers,
	names: Record<Side, string>,
): string | undefined =>
	of.b.size
		? `yes: ${names.b} ${countWords(of.b, "yes")} · ${names.a} ${countWords(of.a, "yes")}`
		: undefined;

const isNo = (answer: Answer | undefined): boolean =>
	answer !== undefined && answer.is !== "yes";

const isBehindNo = (
	of: YesAnswers["of"],
	pair: Pick<DrawnPair, Side>,
): boolean => SIDES.some((side) => isNo(of[side].get(pair[side])));

/** Whether the version has one. */
export const hasNo = ({ of }: YesAnswers): boolean =>
	[...of.b.values()].some(isNo);

/** Why the original is not judged on a case. */
export const TAKES_TWO = "itself against itself takes 2 replays of a case";

/** Whether the original was asked one replay alone, of the case named or of each: no judge is asked of it. */
function isOnOneReplay(
	{ setup }: ExperimentRecord,
	original: string,
	name?: string,
): boolean {
	const wanted = wantedOf(setup, original);
	const most = name ? (wanted.get(name) ?? 1) : Math.max(...wanted.values());
	return setup.rubric.criteria.length > 0 && most < 2;
}

/**
 * Where the original's answers and their reasons are read: the first with a no, else the first answered, of its pairs
 * against itself, then of the replays left without one. Of these `questions` and of the case named, where said; undefined
 * before an answer.
 */
export function reasonsAddressOf(
	records: Records,
	itself: ComparisonRecord,
	{ questions, name }: { questions?: readonly string[]; name?: string } = {},
): string | undefined {
	const { n, setup } = itself;
	const { pairs, alone = [] } = setup;
	const byPair = answersByPair(records, itself);
	const answered = [
		...pairs,
		...alone.map((each) => ({ ...each, id: each.sample })),
	].flatMap((each) => {
		const answers = (byPair.get(each.id) ?? []).filter(
			({ failed, reading }) =>
				!failed && (!questions || questions.includes(reading)),
		);
		return answers.length && (!name || each.case === name)
			? [{ ...each, answers }]
			: [];
	});
	const read =
		answered.find(({ answers }) =>
			answers.some((each) => each.grader === "yes or no" && each.value !== 1),
		) ?? answered[0];
	if (!read || !("sample" in read)) return read && `compare:${n}/${read.id}`;
	const replays = replaysOn(
		records,
		{ n: setup.experiment },
		setup.a,
		read.case,
	);
	return `${setup.a}/${read.case}/${replays.findIndex(({ id }) => id === read.sample) + 1}`;
}

/** The line its judges go on by: a later line's are asked of its own files alone, so this version's come with its line. */
const goesOnLine = (
	records: Records,
	{ n, setup }: ComparisonRecord,
): string =>
	(WorkNow.judgedFor(records)?.includes(n) ?? true)
		? "gbench judge --panel"
		: gbenchLine("try", setup.b);

const CHECK_SAYS: Readonly<Record<string, string>> = {
	yes: "passes",
	no: "fails",
};

/** `show <version>[/<case>] --no [<question>]`: the noes of its judges, and where a check fails. */
export function noAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	{
		name,
		question,
		max,
	}: {
		name?: string;
		/** `true`: every one of them. */
		question: string | true;
		max?: string | boolean | undefined;
	},
): VerbAnswer {
	const { records } = context;
	const asked = name ? `${version}/${name}` : version;
	const words = [
		"show",
		asked,
		"--no",
		...(question === true ? [] : [question]),
	];
	const chars = charsAsked(max);
	if (chars === undefined) return maxRefused(context, max, words);
	const isOriginal = version === originalIn(records, experiment);
	const isRunning = experiment.state === "running";
	const reference = referenceOf(records, experiment, version);
	const comparison = comparisonOf(records, experiment, reference, version);
	const singleRefused = () =>
		refused(context, "show", `${asked} is not judged: ${TAKES_TWO}`, [
			gbenchLine("show", asked),
		]);
	const isSingle = isOriginal && isOnOneReplay(experiment, version, name);
	if (!comparison)
		return isSingle
			? singleRefused()
			: refused(context, "show", `${version} is not judged yet`, [
					gbenchLine("show", version),
				]);
	const every = yesAnswersOf(records, comparison, {
		// the original's are read where its judges' reasons are
		withChecks: !isOriginal,
	});
	// a check that fails nowhere has nothing behind it: said where it is asked for, or stands alone
	const withNo = every.filter(
		(each) =>
			!each.isCheck ||
			SIDES.some((side) => [...each.of[side].values()].some(isNo)),
	);
	const its =
		question === true
			? withNo.length
				? withNo
				: every
			: every.filter((each) => each.question === question);
	const [first] = every;
	if (!first)
		return refused(
			context,
			"show",
			`${version} has no yes or no criterion${isOriginal ? "" : " and no check"}: --no reads those alone`,
			[gbenchLine("show", version)],
		);
	if (!its.length)
		return refused(
			context,
			"show",
			`"${question}" is no yes or no criterion${isOriginal ? "" : " or check"} of ${version}: they are ${every.map((each) => each.question).join(", ")}`,
			[gbenchLine("show", asked, "--no", first.question)],
		);
	if (isOriginal) {
		const address = reasonsAddressOf(records, comparison, {
			questions: its.map((each) => each.question),
			...(name ? { name } : {}),
		});
		const files = filesLeftOf(records, comparison);
		const goesOn = files && isRunning ? [goesOnLine(records, comparison)] : [];
		const { pairs: drawn, alone = [] } = comparison.setup;
		const isDrawn = [...drawn, ...alone].some(
			(each) => name === undefined || each.case === name,
		);
		if (isSingle && !isDrawn) return singleRefused();
		return refused(
			context,
			"show",
			[
				address
					? `the original is judged against itself, its reasons in ${address}: --no reads a version`
					: `${asked} is not ${isDrawn && !files ? "answered" : "judged yet"}`,
				...goesOn.map(
					(line) => `${plural(files, "judge file")} waiting: ${line}`,
				),
			].join("\n"),
			[gbenchLine("show", address ?? asked), ...goesOn],
		);
	}
	const pairs = comparison.setup.pairs.filter(
		(pair) => name === undefined || pair.case === name,
	);
	const versionOf = { a: reference, b: version };
	const addresses = new Map<string, string>();
	for (const each of new Set(pairs.map((pair) => pair.case)))
		for (const its of Object.values(versionOf))
			for (const [at, { id }] of replaysOn(
				records,
				experiment,
				its,
				each,
			).entries())
				addresses.set(id, `${its}/${each}/${at + 1}`);
	const toJudge = stillToJudge(records, comparison);
	const isGoingOn =
		isRunning &&
		pairs.some(({ id }) =>
			its.some(({ question: asks }) => toJudge.has(`${id}\n${asks}`)),
		);
	const noes: string[] = [];
	const parts = its.flatMap(({ question: asks, isCheck, of }): Part[] => {
		const here = (side: Side) =>
			new Map(
				pairs.flatMap((pair) => {
					const answer = of[side].get(pair[side]);
					return answer ? [[pair[side], answer] as const] : [];
				}),
			);
		const head = `${asks}: ${isCheck ? "fails" : "no"} on ${version} ${countWords(here("b"), "no")}, ${reference} ${countWords(here("a"), "no")}`;
		const sideWords = (side: Side, pair: DrawnPair) => {
			const id = pair[side];
			const none = toJudge.has(`${pair.id}\n${asks}`)
				? "not judged yet"
				: "not answered";
			const { is = none, why = "" } = of[side].get(id) ?? {};
			const says = isCheck ? (CHECK_SAYS[is] ?? is) : is;
			const behind = is === "no" && why && (isCheck ? why : `"${why}"`);
			return `${addresses.get(id) ?? versionOf[side]} ${says}${behind ? `: ${behind}` : ""}`;
		};
		const behind = pairs.filter((pair) => isBehindNo(of, pair));
		noes.push(
			...behind.flatMap(({ b }) =>
				isNo(of.b.get(b)) ? (addresses.get(b) ?? []) : [],
			),
		);
		const cases = [...Map.groupBy(behind, (pair) => pair.case)].map(
			([of, held]): Part => ({
				address: `${version}/${of}`,
				head: `${of}${openingWordsOf(records, comparison.setup.experiment, of)}`,
				lines: held.map(
					(pair) => `  ${sideWords("b", pair)}  |  ${sideWords("a", pair)}`,
				),
			}),
		);
		const [one = { address: asked, head: "", lines: [] }, ...others] = cases;
		return [
			{ ...one, head: [head, one.head].filter(Boolean).join("\n") },
			...others,
		];
	});
	const { lines, whole } = partsWithin(parts, chars);
	const left = [...new Set(parts.slice(whole).map(({ address }) => address))];
	const [firstNo] = noes;
	return {
		...answerOf(
			context,
			"show",
			[
				...lines,
				...(left.length ? [`… not whole here: ${shortList(left)}`] : []),
			].join("\n"),
			[
				...(isGoingOn ? [goesOnLine(records, comparison)] : []),
				...(left.length ? [widerLine(words, chars)] : []),
				firstNo
					? gbenchLine("show", firstNo, "--calls")
					: gbenchLine("show", version),
			],
			EXIT.done,
			{
				version,
				against: reference,
				questions: its.map(({ question: asks, isCheck, of }) => ({
					question: asks,
					by: isCheck ? "check" : "judge",
					noes: pairs
						.filter((pair) => !left.includes(`${version}/${pair.case}`))
						.filter((pair) => isBehindNo(of, pair))
						.map((pair) => ({
							case: pair.case,
							...Object.fromEntries(
								SIDES.map((side) => [
									side,
									{
										replay: addresses.get(pair[side]),
										...of[side].get(pair[side]),
									},
								]),
							),
						})),
				})),
				...(left.length ? { left } : {}),
			},
		),
		truncated: left.length > 0,
	};
}
