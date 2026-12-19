// `gbench compare <a> <b> [--targets c,..] [--checks-only] [--again] [--judge-anyway] [--reader <name>]` (node-replay §3 compare): two
// versions of the open experiment judged on the samples its rounds replayed. The first line draws the comparison and
// writes the judges' files; the same line again reads their answers and says the verdicts. A comparison whose judges
// answered is never drawn again (7fbceca): new samples are judged by `--again`, a new comparison beside it.
import { rmSync } from "node:fs";
import {
	EXIT,
	type Rubric,
	type RubricCriterion,
	tooFewText,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { gbenchLine, roundLineOf } from "../lib/command-lines";
import { checkoutOf } from "../lib/repository";
import { selfCommand } from "../lib/self-command";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import {
	type ComparisonRecord,
	type Records,
	type SampleRecord,
	scriptFolderLines,
} from "../records";
import { Versions } from "../versions";
import { judgesOf } from "./calibration";
import { checkError } from "./checks";
import { drawComparison } from "./comparison-draw";
import {
	comparisonLines,
	comparisonState,
	filesWaiting,
	judgesRead,
} from "./comparison-state";
import {
	holdsAnswers,
	isByJudge,
	judgesFolderOf,
	oversizedJudgeFileLines,
	takePicks,
	writeJudgeFile,
} from "./judge-files";
import { drawnPairs } from "./readings";
import { readerError } from "./sample-reading";
import { translationsAnswer } from "./translations";
import { rubricInForce, rubricOf, verdictBarOf } from "./verdict-bar";
import { tooFewOf } from "./verdicts";
import { type OlderCode, samplesAtCurrentCode } from "./version-codes";

/** The open experiment as compare judges it (experiment/'s `ExperimentState` is one). */
export interface JudgedExperiment {
	n: number;
	rubric?: Rubric;
	/** Every rubric that held, the one in force last. */
	rubrics?: readonly unknown[];
	versions?: { name: string; original?: boolean }[];
	/** Its cases by tag: compare reads the tuning ones, confirm the test ones. */
	cases?: { tuning: { tag: string }; test?: { tag: string } };
}

/** Which of the experiment's cases a comparison reads. */
export type CaseSet = "tuning" | "test" | "fresh";

/** What compare reads of experiment/ (node-replay T4/T5 seam): the open experiment and its samples on a version. */
export interface ExperimentReads {
	judged: (records: Records) => JudgedExperiment | undefined;
	samplesOf: (records: Records, n: number, version: string) => SampleRecord[];
}

type Context = VerbContext<Records>;

/** What the line asks, read and checked against the experiment. */
export interface Asked {
	set: CaseSet;
	experiment: JudgedExperiment;
	a: string;
	b: string;
	criteria: RubricCriterion[];
	judge?: Rubric["judge"];
	reader?: string;
	isChecksOnly: boolean;
	/** Its judges asked though its cases are too few for any verdict. */
	isJudgedAnyway: boolean;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
	/** Samples of an older commit of a version, left out: one comparison, one code a version (FIX8). */
	olderLeftOut: OlderCode[];
}

const refusedCompare = (context: Context, why: string, next: string[]) =>
	refused(context, "compare", why, next);

const textFlag = (value: string | boolean | undefined) =>
	typeof value === "string" && value ? value : undefined;

/** The criteria the line judges: `--targets`, or every one; `--checks-only` keeps the programmatic ones. */
function criteriaAsked(
	rubric: Rubric,
	request: VerbRequest,
): RubricCriterion[] | string {
	const targets = textFlag(request.flags.targets)
		?.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	const unknown = targets?.filter(
		(name) => !rubric.criteria.some((each) => each.name === name),
	);
	if (unknown?.length)
		return `--targets ${unknown.join(", ")}: not in the rubric; its criteria are ${rubric.criteria.map((each) => each.name).join(", ")}`;
	const named = rubric.criteria.filter(
		(each) => !targets || targets.includes(each.name),
	);
	const criteria =
		request.flags["checks-only"] === true
			? named.filter((each) => each.grader === "programmatic")
			: named;
	return criteria.length
		? criteria
		: "--checks-only: none of these criteria is programmatic";
}

/**
 * The reader a comparison reads by: the line's `--reader`, else the first one any comparison of the experiment was given,
 * kept as it is for every later compare and confirm.
 */
const keptReaderOf = (records: Records, experiment: number) =>
	records.comparisons.of(experiment).find(({ setup }) => setup.reader)?.setup
		.reader;

/**
 * The samples of a version on the set's cases, at its current commit (FIX8), and those of an older commit left out; an
 * experiment that names no cases reads them all.
 */
function samplesOn(
	context: Context,
	experiments: ExperimentReads,
	experiment: JudgedExperiment,
	version: string,
	set: CaseSet,
): { current: SampleRecord[]; older: OlderCode[] } {
	const { records } = context;
	const read =
		set === "fresh" ? records.comparisons.readSamples(experiment.n) : new Set();
	const samples = experiments
		.samplesOf(records, experiment.n, version)
		.filter(({ id }) => !read.has(id));
	const tag = experiment.cases?.[set === "fresh" ? "tuning" : set]?.tag;
	const onSet = experiment.cases
		? samples.filter(
				(sample) =>
					tag !== undefined &&
					context.records.cases.get(sample.caseName)?.tag === tag,
			)
		: samples;
	return samplesAtCurrentCode(context.records, version, onSet);
}

export function askedOf(
	context: Context,
	request: VerbRequest,
	experiments: ExperimentReads,
	set: CaseSet = "tuning",
): Asked | VerbAnswer {
	const [a, b] = request.args;
	if (!a || !b)
		return refusedCompare(context, "compare takes two versions", [
			"gbench compare original v2",
		]);
	const experiment = experiments.judged(context.records);
	if (!experiment)
		return refusedCompare(context, "no experiment is running", [
			"gbench experiment --help",
		]);
	const { rubric } = experiment;
	if (!rubric?.criteria.length)
		return refusedCompare(context, `exp:${experiment.n} has no rubric`, [
			"gbench experiment --help",
		]);
	const names = (experiment.versions ?? []).map((each) => each.name);
	const stranger = [a, b].find((name) => !names.includes(name));
	if (stranger)
		return refusedCompare(
			context,
			`${stranger} is not a version of exp:${experiment.n}; its versions are ${names.join(", ") || "none"}: one joins with its first round`,
			[roundLineOf(experiment.cases?.tuning.tag, stranger)],
		);
	const criteria = criteriaAsked(rubric, request);
	if (typeof criteria === "string")
		return refusedCompare(context, criteria, [gbenchLine("compare", a, b)]);
	const { recordsFolder } = context.records.project;
	const reader =
		textFlag(request.flags.reader) ??
		keptReaderOf(context.records, experiment.n);
	const wrong = [
		reader && readerError(recordsFolder, reader),
		...criteria.map(
			(each) =>
				each.grader === "programmatic" &&
				checkError(recordsFolder, each.check ?? ""),
		),
	].find((each): each is string => typeof each === "string");
	if (wrong)
		return refusedCompare(context, wrong, [gbenchLine("compare", a, b)]);
	const onA = samplesOn(context, experiments, experiment, a, set);
	const onB =
		a === b ? onA : samplesOn(context, experiments, experiment, b, set);
	const samples = { a: onA.current, b: onB.current };
	const olderLeftOut = a === b ? onA.older : [...onA.older, ...onB.older];
	const none = [a, b].find((name) => !samples[name === a ? "a" : "b"].length);
	if (none)
		return refusedCompare(
			context,
			`exp:${experiment.n} has no sample of ${none} on its ${set} cases at its current commit${olderLeftOut.some((each) => each.version === none) ? " (its samples of an older commit are left out: one comparison, one code a version)" : ""}`,
			[gbenchLine("resend", "--help")],
		);
	return {
		set,
		experiment,
		a,
		b,
		criteria,
		...(rubric.judge ? { judge: rubric.judge } : {}),
		...(reader ? { reader } : {}),
		isChecksOnly: request.flags["checks-only"] === true,
		isJudgedAnyway: request.flags["judge-anyway"] === true,
		samples,
		olderLeftOut,
	};
}

/** Whether the comparison was drawn as this line would draw it now: the same pairs, criteria and reader. */
function isAsDrawn(asked: Asked, open: ComparisonRecord): boolean {
	const pairs = drawnPairs(
		asked.samples.a,
		asked.samples.b,
		asked.a === asked.b,
	);
	return (
		!(asked.isJudgedAnyway && !open.setup.files.length) &&
		JSON.stringify(pairs) === JSON.stringify(open.setup.pairs) &&
		JSON.stringify(asked.criteria) === JSON.stringify(open.setup.criteria) &&
		asked.reader === open.setup.reader
	);
}

/** Its judges answered: a file holds answers, or one was recorded. A comparison so is never drawn again. */
const isAnswered = (records: Records, open: ComparisonRecord): boolean =>
	open.setup.files.some((file) => holdsAnswers(file.answers)) ||
	records.comparisons.judgements(open.n).some(isByJudge);

/** What each case the samples are of counts as; a case no longer there counts alone. */
function threadsOf(records: Records, { a, b }: Asked["samples"]) {
	const names = [...new Set([...a, ...b].map(({ caseName }) => caseName))];
	const keys = Cases.threadsOf(
		names.flatMap((name) => records.cases.get(name) ?? []),
	);
	return Object.fromEntries(
		names.map((name) => [name, keys.get(name) ?? name]),
	);
}

/** Each version's cases with no sample on the set, or fewer than its rounds asked for: a replay past the time limit, or not sent. */
function missingOf(
	records: Records,
	{ experiment, set, a, b, samples }: Asked,
): NonNullable<ComparisonRecord["setup"]["missing"]> {
	const tag = experiment.cases?.[set === "fresh" ? "tuning" : set]?.tag;
	const names = tag ? Cases.tagged(records, tag).map(({ name }) => name) : [];
	const { asked = {} } = records.experiments.get(experiment.n)?.setup ?? {};
	return (a === b ? (["b"] as const) : (["a", "b"] as const)).flatMap(
		(side) => {
			const held = Map.groupBy(samples[side], (each) => each.caseName);
			const countOf = (name: string) => held.get(name)?.length ?? 0;
			const version = side === "a" ? a : b;
			const most =
				asked[`${set === "fresh" ? set : tag}/${version}`] ??
				Math.max(0, ...names.map(countOf));
			const cases = names.filter((name) => !countOf(name));
			const short = names.filter(
				(name) => countOf(name) && countOf(name) < most,
			);
			return cases.length || short.length
				? [{ version, cases, short, of: names.length, n: most }]
				: [];
		},
	);
}

/** The replays of each version that ran past the time limit in the rounds on this set. */
function tooLongOf(
	records: Records,
	{ experiment, set, a, b }: Asked,
): NonNullable<ComparisonRecord["setup"]["tooLong"]> {
	const on = set === "fresh" ? set : experiment.cases?.[set]?.tag;
	const { tooLong = {} } = records.experiments.get(experiment.n)?.setup ?? {};
	return [...new Set([a, b])].flatMap((version) => {
		const replays = tooLong[`${on}/${version}`];
		return replays ? [{ version, replays }] : [];
	});
}

function drawnFor(context: Context, asked: Asked, n: number) {
	const threads = threadsOf(context.records, asked.samples);
	const drawn = drawComparison({
		...asked,
		experiment: asked.experiment.n,
		bar: verdictBarOf(
			context.records,
			{ ...asked, cases: Object.keys(threads) },
			n,
		),
		threads,
		missing: missingOf(context.records, asked),
		tooLong: tooLongOf(context.records, asked),
		folder: judgesFolderOf(context.records.project, n),
		scripts: {
			recordsFolder: context.records.project.recordsFolder,
			self: selfCommand(),
		},
	});
	// no judge is asked what no answer could settle
	if (!asked.isJudgedAnyway && tooFewOf(drawn.setup))
		return {
			...drawn,
			setup: { ...drawn.setup, files: [] },
			texts: new Map<string, string>(),
		};
	for (const [path, text] of drawn.texts) writeJudgeFile(path, text);
	return drawn;
}

/** A comparison drawn, and a line for each of its judge files too large to read at once. */
interface DrawnRecord {
	record: ComparisonRecord;
	oversized: string[];
}

function drawnNew(context: Context, asked: Asked): DrawnRecord {
	let judgements: ReturnType<typeof drawnFor>["judgements"] = [];
	let oversized: string[] = [];
	const record = context.records.comparisons.add(asked.experiment.n, (n) => {
		const drawn = drawnFor(context, asked, n);
		judgements = drawn.judgements;
		oversized = oversizedJudgeFileLines(drawn.texts);
		return drawn.setup;
	});
	context.records.comparisons.judged(record.n, judgements);
	return { record, oversized };
}

/** Drawn again in place: no judge answered it, and this line draws other pairs; its old files go. */
function drawnAgain(
	context: Context,
	asked: Asked,
	open: ComparisonRecord,
): DrawnRecord {
	for (const file of open.setup.files) rmSync(file.path, { force: true });
	const drawn = drawnFor(context, asked, open.n);
	context.records.comparisons.redraw(open.n, drawn.setup);
	context.records.comparisons.judged(open.n, drawn.judgements);
	return {
		record: context.records.comparisons.get(open.n) as ComparisonRecord,
		oversized: oversizedJudgeFileLines(drawn.texts),
	};
}

/** The version `b` was made from, in the experiment and not compared with it yet: its step beside the verdict on it. */
function parentToCompare(
	context: Context,
	{ setup }: ComparisonRecord,
): string | undefined {
	const { records } = context;
	const held = records.experiments.get(setup.experiment)?.setup.versions ?? [];
	const isVerdict = records.versions.get(setup.a)?.original && !setup.set;
	if (setup.selfCheck || !isVerdict || !checkoutOf(context.folder))
		return undefined;
	const parent = Versions.parentOf(Versions.at(context), setup.b);
	const isCompared = records.comparisons
		.of(setup.experiment)
		.some((each) => each.setup.a === parent && each.setup.b === setup.b);
	return parent && held.includes(parent) && !isCompared ? parent : undefined;
}

const isUnread = (records: Records, { n, setup }: ComparisonRecord) =>
	setup.files.length > 0 && !records.comparisons.judgements(n).some(isByJudge);

/** The round's line that fills what a comparison on tuning cases misses. */
export function missingLines(
	records: Records,
	{ setup }: ComparisonRecord,
): string[] {
	const tag = records.experiments.get(setup.experiment)?.setup.cases?.tuning;
	if (!setup.missing || setup.set || !tag) return [];
	return [
		gbenchLine(
			"resend",
			"--tag",
			tag,
			"--versions",
			setup.missing.map(({ version }) => version).join(","),
			"--n",
			String(Math.max(1, ...setup.missing.map(({ n }) => n))),
			"--missing",
		),
	];
}

/** More cases under a tag, from runs recorded since, of the node its cases are of. */
export function moreCasesLine(records: Records, tag: string | undefined) {
	const [first] = tag ? Cases.tagged(records, tag) : [];
	return first
		? gbenchLine(
				"lab",
				"--from-runs",
				first.graph,
				"--node",
				first.node,
				"--tag",
				first.tag,
			)
		: "gbench lab --from-runs <graph_id> --node <node> --tag <tag>";
}

/** What a comparison with too few cases for any verdict has, what it takes, and how it is judged all the same. */
function tooFewLines({ setup }: ComparisonRecord): string[] {
	const few = tooFewOf(setup);
	const isByLlm = setup.criteria.some((each) => each.grader !== "programmatic");
	if (!few) return [];
	const text = tooFewText(few.cases, few.n, few.needed);
	return [
		setup.files.length
			? `${text}; whatever its judges answer, no criterion has one`
			: `${text}${isByLlm ? "; no judge is asked, --judge-anyway asks them" : ""}`,
	];
}

export function answerFor(
	context: Context,
	record: ComparisonRecord,
	said: string[],
): VerbAnswer {
	judgesRead(context.records, record);
	const state = comparisonState(context.records, record);
	const { a, b, pairs } = record.setup;
	const isWaiting = filesWaiting(state).length > 0;
	const few = tooFewLines(record);
	const { tag } = context.records.cases.get(pairs[0]?.case ?? "") ?? {};
	const parent = isWaiting ? undefined : parentToCompare(context, record);
	return answerOf(
		context,
		"compare",
		[
			...said,
			...few,
			...comparisonLines(state, judgesOf(context.records, record)),
			...scriptFolderLines(context.records.project.recordsFolder),
		].join("\n"),
		[
			// what is missing is sent before any judge is asked: judged without it, it is judged again
			...(isUnread(context.records, record)
				? missingLines(context.records, record)
				: []),
			...(few.length ? [moreCasesLine(context.records, tag)] : []),
			...(isWaiting ? [gbenchLine("compare", a, b)] : []),
			...(parent ? [gbenchLine("compare", parent, b)] : []),
			gbenchLine("show", state.address),
		],
		EXIT.done,
		{ comparison: state },
	);
}

/** The newest comparison of the same versions, cases and kind as the line asks. */
const openComparisonOf = (records: Records, asked: Asked) =>
	records.comparisons.of(asked.experiment.n).findLast(
		({ setup }) =>
			setup.a === asked.a &&
			setup.b === asked.b &&
			(setup.set ?? "tuning") === asked.set &&
			// a keep is confirmed anew under the rubric in force
			(!setup.set || rubricOf(setup) === rubricInForce(asked.experiment)) &&
			Boolean(setup.checksOnly) === asked.isChecksOnly,
	);

/**
 * The comparison the line asks for: the open one of the same versions, cases and kind as it stands, drawn again while no
 * judge answered it, or a new one (`--again`, or none yet); refused when its judges answered and its samples changed.
 */
export function comparisonFor(
	context: Context,
	asked: Asked,
	isAgain: boolean,
): { record: ComparisonRecord; said: string[] } | VerbAnswer {
	const open = openComparisonOf(context.records, asked);
	if (isAgain || !open) {
		const { record, oversized } = drawnNew(context, asked);
		return {
			record,
			said: [
				...(open
					? [
							`compare:${open.n} stays as it was; judged again as a new comparison`,
						]
					: []),
				...oversized,
				...inputWithoutReader(asked),
			],
		};
	}
	const now = rubricInForce(asked.experiment);
	if (rubricOf(open.setup) !== now) {
		const was = `compare:${open.n} was drawn under rubric ${rubricOf(open.setup)}`;
		judgesRead(context.records, open);
		if (filesWaiting(comparisonState(context.records, open)).length)
			return { record: open, said: [`${was} and ends under it`] };
		return refusedCompare(
			context,
			`${was}, rubric ${now} is in force: judge the same samples under it, nothing is sent`,
			[gbenchLine("compare", asked.a, asked.b, "--again")],
		);
	}
	if (isAsDrawn(asked, open)) return { record: open, said: [] };
	if (isAnswered(context.records, open))
		return refusedCompare(
			context,
			`compare:${open.n} has answers from its judges: it is read as it is, never drawn again; the samples changed since, judge them with --again`,
			[
				gbenchLine("show", `compare:${open.n}`),
				gbenchLine("compare", asked.a, asked.b, "--again"),
			],
		);
	const { record, oversized } = drawnAgain(context, asked, open);
	return {
		record,
		said: [
			`compare:${open.n} drawn again: no judge had answered, and ${asked.isJudgedAnyway ? "they are asked now" : "its samples, criteria or reader changed"}`,
			...oversized,
			...inputWithoutReader(asked),
		],
	};
}

/** Words in a criterion that ask about what the node was given, which the default reader does not show the judges. */
const ABOUT_THE_INPUT =
	/\b(input|request|question|prompt|source|sources|asked)\b/i;

/**
 * SK-3: a criterion whose words are about the input, judged with no reader: the judges see the outputs alone. One
 * warning line naming the criteria; a reader naming those sources shows them.
 */
export function inputWithoutReader(
	asked: Pick<Asked, "reader" | "criteria">,
): string[] {
	if (asked.reader) return [];
	const named = asked.criteria
		.filter(
			(each) =>
				each.grader !== "programmatic" &&
				ABOUT_THE_INPUT.test(`${each.asks} ${each.brief ?? ""}`),
		)
		.map((each) => each.name);
	return named.length
		? [
				`warning: ${named.join(", ")} ${named.length === 1 ? "asks" : "ask"} about the input, but no reader is set: the judges see the outputs only; add a reader naming those sources (--reader <name>)`,
			]
		: [];
}

/**
 * `--picks <file|->` (node-replay FIX6 S-4): a judge's answer lines for the comparison of these versions as it stands,
 * never one drawn by this line; then read as the compare line reads it. A line set aside is named, the others kept (exit 1).
 */
function picksAnswer(context: Context, asked: Asked, text: string): VerbAnswer {
	const open = openComparisonOf(context.records, asked);
	if (!open)
		return refusedCompare(
			context,
			`no comparison of ${asked.a} and ${asked.b} to take answers for: draw it first`,
			[gbenchLine("compare", asked.a, asked.b)],
		);
	const taken = takePicks(open.setup.files, text);
	const answer = answerFor(context, open, [
		`compare:${open.n}: ${taken.kept} ${taken.kept === 1 ? "answer" : "answers"} taken${taken.setAside.length ? `, ${taken.setAside.length} set aside` : ""}`,
		...taken.setAside.map((why) => `  ${why}`),
	]);
	return taken.setAside.length
		? {
				...answer,
				exit: EXIT.failed,
				data: { ...(answer.data as object), picks: taken },
			}
		: { ...answer, data: { ...(answer.data as object), picks: taken } };
}

export function compareVerbOf(
	experiments: ExperimentReads,
): VerbHandler<Records> {
	return async (context, request) => {
		// `--translations <file|->`: for the person's eyes alone (translations.ts, node-replay T9)
		if (request.flags.translations !== undefined)
			return translationsAnswer(context, request);
		const asked = askedOf(context, request, experiments);
		if ("exit" in asked) return asked;
		if (request.flags.picks !== undefined)
			return picksAnswer(context, asked, request.inputText ?? "");
		const found = comparisonFor(context, asked, request.flags.again === true);
		return "exit" in found
			? found
			: answerFor(context, found.record, found.said);
	};
}
