// `gbench compare <a> <b> [--targets c,..] [--checks-only] [--again] [--reader <name>]` (node-replay §3 compare): two
// versions of the open experiment judged on the samples its rounds replayed. The first line draws the comparison and
// writes the judges' files; the same line again reads their answers and says the verdicts. A comparison whose judges
// answered is never drawn again (7fbceca): new samples are judged by `--again`, a new comparison beside it.
import { rmSync } from "node:fs";
import {
	EXIT,
	type Rubric,
	type RubricCriterion,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { selfCommand } from "../lib/self-command";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { ComparisonRecord, Records, SampleRecord } from "../records";
import { checkError } from "./checks";
import { drawComparison } from "./comparison-draw";
import {
	comparisonLines,
	comparisonState,
	filesWaiting,
	judgesRead,
} from "./comparison-state";
import { holdsAnswers, judgesFolderOf, writeJudgeFile } from "./judge-files";
import { drawnPairs } from "./readings";
import { readerError } from "./sample-reading";

/** The open experiment as compare judges it (experiment/'s `ExperimentState` is one). */
export interface JudgedExperiment {
	n: number;
	rubric?: Rubric;
	versions?: { name: string }[];
}

/** What compare reads of experiment/ (node-replay T4/T5 seam): the open experiment and its samples on a version. */
export interface ExperimentReads {
	judged: (records: Records) => JudgedExperiment | undefined;
	samplesOf: (records: Records, n: number, version: string) => SampleRecord[];
}

type Context = VerbContext<Records>;

/** What the line asks, read and checked against the experiment. */
interface Asked {
	experiment: JudgedExperiment;
	a: string;
	b: string;
	criteria: RubricCriterion[];
	judge?: Rubric["judge"];
	reader?: string;
	isChecksOnly: boolean;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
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

function askedOf(
	context: Context,
	request: VerbRequest,
	experiments: ExperimentReads,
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
			`${stranger} is not a version of exp:${experiment.n}; its versions are ${names.join(", ") || "none"}`,
			[gbenchLine("compare", ...names.slice(0, 2))],
		);
	const criteria = criteriaAsked(rubric, request);
	if (typeof criteria === "string")
		return refusedCompare(context, criteria, [gbenchLine("compare", a, b)]);
	const { recordsFolder } = context.records.project;
	const reader = textFlag(request.flags.reader);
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
	const samples = {
		a: experiments.samplesOf(context.records, experiment.n, a),
		b: experiments.samplesOf(context.records, experiment.n, b),
	};
	const none = [a, b].find((name) => !samples[name === a ? "a" : "b"].length);
	if (none)
		return refusedCompare(
			context,
			`exp:${experiment.n} has no sample of ${none}`,
			[gbenchLine("resend", "--help")],
		);
	return {
		experiment,
		a,
		b,
		criteria,
		...(rubric.judge ? { judge: rubric.judge } : {}),
		...(reader ? { reader } : {}),
		isChecksOnly: request.flags["checks-only"] === true,
		samples,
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
		JSON.stringify(pairs) === JSON.stringify(open.setup.pairs) &&
		JSON.stringify(asked.criteria) === JSON.stringify(open.setup.criteria) &&
		asked.reader === open.setup.reader
	);
}

/** Its judges answered: a file holds answers, or one was recorded. A comparison so is never drawn again. */
const isAnswered = (records: Records, open: ComparisonRecord): boolean =>
	open.setup.files.some((file) => holdsAnswers(file.answers)) ||
	records.comparisons
		.judgements(open.n)
		.some((each) => each.from !== "checks" && each.from !== "settled");

function drawnFor(context: Context, asked: Asked, n: number) {
	const drawn = drawComparison({
		...asked,
		experiment: asked.experiment.n,
		folder: judgesFolderOf(context.records.project, n),
		scripts: {
			recordsFolder: context.records.project.recordsFolder,
			self: selfCommand(),
		},
	});
	for (const [path, text] of drawn.texts) writeJudgeFile(path, text);
	return drawn;
}

function drawnNew(context: Context, asked: Asked): ComparisonRecord {
	let judgements: ReturnType<typeof drawnFor>["judgements"] = [];
	const record = context.records.comparisons.add(asked.experiment.n, (n) => {
		const drawn = drawnFor(context, asked, n);
		judgements = drawn.judgements;
		return drawn.setup;
	});
	context.records.comparisons.judged(record.n, judgements);
	return record;
}

/** Drawn again in place: no judge answered it, and this line draws other pairs; its old files go. */
function drawnAgain(
	context: Context,
	asked: Asked,
	open: ComparisonRecord,
): ComparisonRecord {
	for (const file of open.setup.files) rmSync(file.path, { force: true });
	const drawn = drawnFor(context, asked, open.n);
	context.records.comparisons.redraw(open.n, drawn.setup);
	context.records.comparisons.judged(open.n, drawn.judgements);
	return context.records.comparisons.get(open.n) as ComparisonRecord;
}

function answerFor(
	context: Context,
	record: ComparisonRecord,
	said: string[],
): VerbAnswer {
	judgesRead(context.records, record);
	const state = comparisonState(context.records, record);
	const { a, b } = record.setup;
	const isWaiting = filesWaiting(state).length > 0;
	return answerOf(
		context,
		"compare",
		[...said, ...comparisonLines(state)].join("\n"),
		[
			...(isWaiting ? [gbenchLine("compare", a, b)] : []),
			gbenchLine("show", state.address),
		],
		EXIT.done,
		{ comparison: state },
	);
}

export function compareVerbOf(
	experiments: ExperimentReads,
): VerbHandler<Records> {
	return async (context, request) => {
		const asked = askedOf(context, request, experiments);
		if ("exit" in asked) return asked;
		const open = context.records.comparisons
			.of(asked.experiment.n)
			.findLast(
				({ setup }) =>
					setup.a === asked.a &&
					setup.b === asked.b &&
					Boolean(setup.checksOnly) === asked.isChecksOnly,
			);
		if (request.flags.again === true || !open)
			return answerFor(context, drawnNew(context, asked), [
				...(open
					? [
							`compare:${open.n} stays as it was; judged again as a new comparison`,
						]
					: []),
			]);
		if (isAsDrawn(asked, open)) return answerFor(context, open, []);
		if (isAnswered(context.records, open))
			return refusedCompare(
				context,
				`compare:${open.n} has answers from its judges: it is read as it is, never drawn again; the samples changed since, judge them with --again`,
				[
					gbenchLine("show", `compare:${open.n}`),
					gbenchLine("compare", asked.a, asked.b, "--again"),
				],
			);
		return answerFor(context, drawnAgain(context, asked, open), [
			`compare:${open.n} drawn again: no judge had answered, and its samples, criteria or reader changed`,
		]);
	};
}
