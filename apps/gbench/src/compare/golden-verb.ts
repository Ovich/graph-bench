// `gbench golden` and `gbench calibrate --golden` (golden-set): the agent stores samples with known grades and shows them
// to the person in the chat; the person's ok is recorded; then fresh blind judges grade them like real samples, and each
// criterion reads how close they came. gbench only alerts: "human needed" until the ok stands on the set as it is.
import { dirname } from "node:path";
import {
	type Criterion,
	EXIT,
	type GoldenSet,
	type Rubric,
} from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import type { LabContext } from "../lab";
import { runReader } from "../lib/check-scripts";
import { gbenchLine } from "../lib/command-lines";
import { selfCommand } from "../lib/self-command";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import {
	chatList,
	criteriaGraded,
	currentRunOf,
	figuresLine,
	GOLDEN_JUDGES,
	GOLDEN_ONE_JUDGE_FROM,
	goldenFolderOf,
	goldenResultOf,
	goldenRunWritten,
	goldenSetOf,
	isApproved,
	overlapsOf,
	SAMPLE_FORM,
	sampleDropped,
	samplesOn,
	samplesRead,
	samplesStored,
	setApproved,
} from "./golden";
import { judgesFolderOf } from "./judge-files";

const KIND = "golden";
const OK_LINE = "gbench golden --ok '<their words>'";
const RUN_LINE = gbenchLine("calibrate", "--golden");

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

const nowOf = () => new Date().toISOString();

/** The ask the person reads: the set waits for their ok in the chat. */
const askOf = (set: GoldenSet) =>
	gbenchLine(
		"human",
		`Show the person the ${set.samples.length} golden samples below in the chat; record their ok`,
	);

/** The set's state in a line: approved, or waiting for the person. */
const stateLine = (set: GoldenSet): string =>
	isApproved(set)
		? `${set.samples.length} golden samples, approved in their words: “${set.ok?.words}”`
		: `${set.samples.length} golden samples wait for the person's ok: show them the list below in the chat`;

export const goldenVerb: VerbHandler<Records> = async (context, request) => {
	const { recordsFolder } = context.records.project;
	const folderLine = `samples: ${goldenFolderOf(recordsFolder)}`;
	const ok = text(request.flags.ok);
	const dropped = text(request.flags.drop);
	const why = text(request.flags.why);
	if (ok !== undefined) {
		const set = goldenSetOf(recordsFolder);
		if (!set?.samples.length)
			return refused(context, KIND, "no golden samples to approve", [
				"gbench golden <file> --why '<why>'",
			]);
		if (!ok.trim())
			return refused(context, KIND, "--ok takes the person's words", [OK_LINE]);
		const approved = setApproved(recordsFolder, ok.trim(), nowOf());
		return answerOf(
			context,
			KIND,
			`${approved?.samples.length} golden samples approved in their words: “${ok.trim()}”`,
			[RUN_LINE],
			EXIT.done,
			{ approved: approved?.samples.length },
		);
	}
	if (dropped !== undefined) {
		const set = sampleDropped(recordsFolder, dropped, nowOf());
		if (!set)
			return refused(context, KIND, `no golden sample ${dropped}`, [
				"gbench golden",
			]);
		return answerOf(
			context,
			KIND,
			`${dropped} dropped: ${set.samples.length} golden samples left; the person's ok is asked again`,
			set.samples.length
				? [askOf(set), OK_LINE]
				: ["gbench golden <file> --why '<why>'"],
			set.samples.length ? EXIT.waitingOnHuman : EXIT.done,
		);
	}
	if (request.inputText !== undefined) {
		if (!why?.trim())
			return refused(context, KIND, "--why: why these samples, one line", [
				"gbench golden <file> --why '<why>'",
			]);
		const read = samplesRead(request.inputText);
		if ("wrong" in read)
			return refused(context, KIND, read.wrong, [
				"gbench golden <file> --why '<why>'",
			]);
		const set = samplesStored(recordsFolder, read, why.trim(), nowOf());
		const rubric = runningRubricOf(context);
		const overlaps = rubric ? overlapsOf(set, rubric.criteria) : [];
		const unknown = unknownCriteriaOf(set, rubric);
		return answerOf(
			context,
			KIND,
			[
				`${read.length} stored, ${set.samples.length} golden samples in all: show the person this list in the chat, then record their ok`,
				...(overlaps.length
					? [`not scored while it is a rubric example: ${overlaps.join("; ")}`]
					: []),
				...(unknown.length
					? [`not in the rubric in force, not scored: ${unknown.join(", ")}`]
					: []),
				"",
				chatList(set),
			].join("\n"),
			[askOf(set), OK_LINE],
			EXIT.waitingOnHuman,
			{ samples: set.samples.length },
		);
	}
	const set = goldenSetOf(recordsFolder);
	if (!set?.samples.length)
		return answerOf(
			context,
			KIND,
			[
				"no golden samples yet: write them to a file, each a reply with the grade it earns on a criterion",
				`form: ${SAMPLE_FORM}`,
				folderLine,
			].join("\n"),
			["gbench golden <file> --why '<why>'"],
			EXIT.done,
		);
	return answerOf(
		context,
		KIND,
		[stateLine(set), folderLine, "", chatList(set)].join("\n"),
		isApproved(set) ? [RUN_LINE] : [askOf(set), OK_LINE],
		isApproved(set) ? EXIT.done : EXIT.waitingOnHuman,
		{ samples: set.samples.length, approved: isApproved(set) },
	);
};

function runningRubricOf(context: LabContext): Rubric | undefined {
	const experiment = context.records.experiments.current();
	return experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
}

const unknownCriteriaOf = (set: GoldenSet, rubric: Rubric | undefined) => {
	if (!rubric) return [];
	const known = new Set(rubric.criteria.map(({ name }) => name));
	return [
		...new Set(set.samples.flatMap((each) => Object.keys(each.expect))),
	].filter((name) => !known.has(name));
};

/** The samples' texts as judges read them: the text given, else the raw reply through the experiment's reader. */
function textsOf(
	context: LabContext,
	experiment: ExperimentRecord,
	set: GoldenSet,
): { texts: Map<string, string>; failed?: string } {
	const texts = new Map<string, string>();
	const raw = set.samples.filter((each) => each.text === undefined);
	for (const each of set.samples)
		if (each.text !== undefined) texts.set(each.id, each.text);
	const reader = experiment.mandate.given?.replies;
	if (!raw.length) return { texts };
	if (!reader) {
		for (const each of raw) texts.set(each.id, each.reply ?? "");
		return { texts };
	}
	const ran = runReader(
		context.records.project.recordsFolder,
		reader,
		raw.map((each) => ({ reply: each.reply ?? "", case: each.case ?? "" })),
		selfCommand(),
	);
	ran.texts.forEach((said, at) => {
		const id = raw[at]?.id as string;
		texts.set(id, typeof said === "string" ? said : "");
	});
	return { texts, ...(ran.failed ? { failed: ran.failed } : {}) };
}

/**
 * `calibrate --golden [<criterion>]`: the approved set graded by fresh blind judges, a criterion at a time; run again for
 * the figures. `--misses <criterion>` lists what its judges graded otherwise.
 */
export function calibrateGolden(
	context: Parameters<VerbHandler<Records>>[0],
	experiment: ExperimentRecord,
	rubric: Rubric,
	asked: string | undefined,
	misses: string | undefined,
) {
	const { recordsFolder } = context.records.project;
	const set = goldenSetOf(recordsFolder);
	if (!set?.samples.length)
		return refused(context, "calibrate", "no golden samples to grade", [
			"gbench golden <file> --why '<why>'",
		]);
	if (!isApproved(set))
		return answerOf(
			context,
			"calibrate",
			`the golden set waits for the person's ok on it as it is (${set.samples.length} samples): show them the list, then record it`,
			["gbench golden", OK_LINE],
			EXIT.waitingOnHuman,
		);
	const named = misses ?? asked;
	const graded = criteriaGraded(set, rubric.criteria);
	const criteria: Criterion[] = named
		? graded.filter(({ name }) => name === named)
		: graded;
	if (!criteria.length)
		return refused(
			context,
			"calibrate",
			named
				? `${named}: no golden sample expects a grade on it, or the rubric in force does not judge it`
				: `no golden sample expects a grade on a criterion rubric ${rubric.n} judges`,
			["gbench golden"],
		);
	const overlaps = overlapsOf(set, criteria);
	if (overlaps.length)
		return refused(
			context,
			"calibrate",
			`a golden sample its judges are shown as an example is never scored: ${overlaps.join("; ")}`,
			[
				gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
				"gbench golden --drop <id> --why '<why>'",
			],
		);
	if (misses !== undefined) {
		const [criterion] = criteria as [Criterion];
		const run = currentRunOf(recordsFolder, set, criterion);
		if (!run)
			return refused(
				context,
				"calibrate",
				`${criterion.name} has no golden grades under its definition in force`,
				[gbenchLine("calibrate", "--golden", criterion.name)],
			);
		const result = goldenResultOf(set, criterion, run);
		const lines = result.misses.map(
			({ sample, title, text, expected, grades, whys }) =>
				[
					`${title ?? sample} · expected ${expected} · judges ${grades.join(" · ") || "none yet"}`,
					...text.split("\n").map((line) => `  ${line}`),
					...whys.map((why) => `  judge: ${why}`),
				].join("\n"),
		);
		return answerOf(
			context,
			"calibrate",
			[
				`${criterion.name}: ${figuresLine(result.figures)}`,
				...(lines.length
					? lines
					: ["no miss: every judge gave the grade expected, none split"]),
			].join("\n"),
			lines.length
				? [gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>")]
				: [gbenchLine("calibrate", "--golden")],
			EXIT.done,
			{ golden: result },
		);
	}
	const fresh = criteria.filter(
		(criterion) => !currentRunOf(recordsFolder, set, criterion),
	);
	if (fresh.length) {
		const { texts, failed } = textsOf(context, experiment, set);
		const run = goldenRunWritten(context, {
			set,
			criteria: fresh,
			texts,
			...(experiment.mandate.given?.sources
				? { sourcesFolder: experiment.mandate.given.sources }
				: {}),
			experiment: experiment.id,
			rubric: rubric.n,
			folder: dirname(judgesFolderOf(context.records.project, 0)),
			at: nowOf(),
		});
		const files = run.criteria.flatMap(({ files }) => files);
		return answerOf(
			context,
			"calibrate",
			[
				`golden ${run.n}: ${plural(files.length, "judge")} for ${fresh.map(({ name }) => name).join(", ")}, ${GOLDEN_JUDGES} a sample (1 from ${GOLDEN_ONE_JUDGE_FROM} samples), each reply alone, blind`,
				...(failed ? [failed] : []),
				"a fresh judge each file, never one that judged before; each told:",
				...files.map(
					(path) => `  Read ${path}, whole, and do exactly what it says.`,
				),
				"the line below reads their grades once all are in",
			].join("\n"),
			[gbenchLine("calibrate", "--golden", ...(named ? [named] : []))],
			EXIT.stillRunning,
			{ run: run.n, files },
		);
	}
	const rows = criteria.map((criterion) => {
		const run = currentRunOf(recordsFolder, set, criterion);
		return goldenResultOf(set, criterion, run as NonNullable<typeof run>);
	});
	const out = rows.filter(({ figures }) => figures.waiting);
	const missed = rows.filter(({ misses }) => misses.length);
	return answerOf(
		context,
		"calibrate",
		[
			`golden set on rubric ${rubric.n}: ${samplesCount(set, criteria)}`,
			...rows.map(
				({ criterion, figures }) => `${criterion}  ${figuresLine(figures)}`,
			),
		].join("\n"),
		out.length
			? [gbenchLine("calibrate", "--golden", ...(named ? [named] : []))]
			: missed.length
				? missed.map(({ criterion }) =>
						gbenchLine("calibrate", "--golden", "--misses", criterion),
					)
				: ["gbench show '@exp'"],
		out.length ? EXIT.stillRunning : EXIT.done,
		{ golden: rows },
	);
}

const plural = (count: number, word: string) =>
	`${count} ${count === 1 ? word : `${word}s`}`;

const samplesCount = (set: GoldenSet, criteria: readonly Criterion[]) =>
	criteria
		.map(({ name }) => `${name} ${samplesOn(set, name).length}`)
		.join(", ");
