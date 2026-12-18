// The project's golden set in the sample shape (node-replay §3 compare: golden set, as at the tag's golden-set): outputs
// the person agreed earn a grade on some criteria. `golden` stores them from a file or from a recorded sample, the
// person's ok approves the set as it is; `calibrate --golden [<criterion>]` has fresh judges grade them blind, read by
// the experiment's reader as real samples are, and counts how near each criterion's judges come.
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
	EXIT,
	GOLDEN_FORM,
	type GoldenGrade,
	type GoldenSample,
	type Rubric,
	type RubricCriterion,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { selfCommand } from "../lib/self-command";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { Records, SampleRecord } from "../records";
import {
	answersIn,
	answersPathOf,
	holdsAnswers,
	judgesHomeOf,
	singleFileOf,
	slugOf,
	writeJudgeFile,
} from "./judge-files";
import { readingsOf } from "./readings";
import { samplesRead } from "./sample-reading";

type Context = VerbContext<Records>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** What is wrong with one sample, naming it and the field; nothing when it is whole. */
function sampleWrong(value: unknown, at: number): string | undefined {
	if (!isRecord(value)) return `sample ${at + 1}: an object`;
	const name = typeof value.id === "string" ? value.id : `${at + 1}`;
	if (typeof value.id !== "string" || !/^[\w-]+$/.test(value.id))
		return `sample ${name}: id, words, letters, digits or -`;
	const nodes = value.nodes;
	if (
		!Array.isArray(nodes) ||
		!nodes.length ||
		nodes.some((each) => !isRecord(each) || typeof each.node !== "string")
	)
		return `sample ${name}: nodes, [{ "node": "<name>", "output": … }], one or more`;
	const expect = value.expect;
	if (
		!isRecord(expect) ||
		!Object.keys(expect).length ||
		Object.values(expect).some(
			(grade) =>
				!Number.isInteger(grade) || Number(grade) < 1 || Number(grade) > 5,
		)
	)
		return `sample ${name}: expect, { "<criterion>": 1-5 }`;
	if (typeof value.why !== "string" || !value.why.trim())
		return `sample ${name}: why, one line`;
	return undefined;
}

/** A samples file's samples, or what is wrong with it. */
export function goldenRead(text: string): GoldenSample[] | { wrong: string } {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		return { wrong: `not JSON: ${(error as Error).message}` };
	}
	const samples = Array.isArray(value) ? value : [value];
	const wrong = samples.map(sampleWrong).find(Boolean);
	return wrong
		? { wrong }
		: samples.map((each) => {
				const {
					id,
					case: of,
					nodes,
					sources,
					expect,
					why,
				} = each as GoldenSample;
				return {
					id,
					...(of ? { case: of } : {}),
					nodes,
					...(sources === undefined ? {} : { sources }),
					expect,
					why,
				};
			});
}

/** A recorded sample as a golden one: its id made a name, its nodes and sources as they are. */
export const goldenOfSample = (
	sample: SampleRecord,
	expect: Record<string, number>,
	why: string,
): GoldenSample => ({
	id: slugOf(sample.id.replace(/[:/]/g, "-")),
	case: sample.caseName,
	nodes: sample.nodes,
	sources: sample.sources,
	expect,
	why,
});

/** The set's fingerprint: an ok holds for this set only. */
export const fingerprintOf = (samples: readonly GoldenSample[]): string =>
	createHash("sha256")
		.update(
			JSON.stringify(
				[...samples].sort((one, other) => one.id.localeCompare(other.id)),
			),
		)
		.digest("hex")
		.slice(0, 8);

function setLines(records: Records): string[] {
	const samples = records.golden.list().map((each) => each.sample);
	const ok = records.golden.approval();
	const isApproved = ok?.fingerprint === fingerprintOf(samples);
	return [
		`golden set: ${samples.length} samples · ${isApproved ? `approved: "${ok?.words}"` : "not approved: show it to the person, then golden --ok '<their words>'"}`,
		...samples.map(
			(each) =>
				`  ${each.id}${each.case ? ` (${each.case})` : ""}: ${Object.entries(
					each.expect,
				)
					.map(([criterion, grade]) => `${criterion} ${grade}`)
					.join(", ")} · ${each.why}`,
		),
	];
}

const goldenAnswer = (context: Context, said: string[]): VerbAnswer =>
	answerOf(
		context,
		"golden",
		[...said, ...setLines(context.records)].join("\n"),
		["gbench calibrate --golden"],
		EXIT.done,
		{ golden: context.records.golden.list().map((each) => each.sample) },
	);

/** `golden <file|->`, `golden <sample-id> --expect '{…}'`, `golden --ok`, `golden --drop <id>`, `golden`. */
export const goldenVerb: VerbHandler<Records> = async (context, request) => {
	const { flags, args } = request;
	const why = typeof flags.why === "string" ? flags.why.trim() : "";
	const refusedGolden = (wrong: string) =>
		refused(context, "golden", wrong, [`gbench golden --help`]);
	if (typeof flags.ok === "string") {
		const samples = context.records.golden.list().map((each) => each.sample);
		if (!samples.length) return refusedGolden("no golden sample to approve");
		context.records.golden.approve(flags.ok, fingerprintOf(samples));
		return goldenAnswer(context, ["approved as it is"]);
	}
	if (typeof flags.drop === "string") {
		if (!why) return refusedGolden("--drop takes --why '<why>'");
		return context.records.golden.drop(flags.drop)
			? goldenAnswer(context, [`${flags.drop} dropped: ${why}`])
			: refusedGolden(`no golden sample ${flags.drop}`);
	}
	if (!args[0]) return goldenAnswer(context, []);
	if (!why) return refusedGolden("golden takes --why '<why these grades>'");
	const read =
		typeof flags.expect === "string"
			? fromSample(context.records, args[0], flags.expect, why)
			: goldenRead(request.inputText ?? "");
	if ("wrong" in read)
		return refusedGolden(`${read.wrong}; the form: ${GOLDEN_FORM}`);
	context.records.golden.store(read);
	return goldenAnswer(context, [`${read.length} stored`]);
};

function fromSample(
	records: Records,
	id: string,
	expected: string,
	why: string,
): GoldenSample[] | { wrong: string } {
	const sample = records.samples.get(id);
	if (!sample) return { wrong: `no sample ${id}` };
	let expect: unknown;
	try {
		expect = JSON.parse(expected);
	} catch {
		return { wrong: `--expect: JSON, { "<criterion>": 1-5 }` };
	}
	const golden = goldenOfSample(sample, expect as Record<string, number>, why);
	const wrong = sampleWrong(golden, 0);
	return wrong ? { wrong } : [golden];
}

// ── the golden check: fresh judges grade the set blind ─────────────────────

const replyIdOf = (criterion: string, id: string) =>
	`r-${createHash("sha256").update(`golden\n${criterion}\n${id}`).digest("hex").slice(0, 8)}`;

/** A golden sample as the readers read it: shaped as a recorded sample. */
const asSample = (golden: GoldenSample): SampleRecord => ({
	id: golden.id,
	caseName: golden.case ?? golden.id,
	version: "golden",
	commit: "",
	nodes: golden.nodes,
	sources: golden.sources ?? null,
	calls: [],
	cost: 0,
	cache: { read: 0, write: 0 },
	ms: 0,
	at: "",
});

/** One criterion's judge file for the golden set, written when missing; its answers read when there. */
function gradedOn(
	context: Context,
	criterion: RubricCriterion,
	samples: readonly GoldenSample[],
	folder: string,
	reader: string | undefined,
	judge: { text: string } | undefined,
): { path: string; grades: GoldenGrade[]; leftOut: string[] } {
	const [reading] = readingsOf([{ ...criterion, guardrail: undefined }]);
	const on = samples.filter(
		(each) => each.expect[criterion.name] !== undefined,
	);
	const texts = samplesRead(on.map(asSample), criterion.nodes, {
		recordsFolder: context.records.project.recordsFolder,
		self: selfCommand(),
		...(reader ? { name: reader } : {}),
	});
	const read = on.flatMap((each) => {
		const text = texts.get(each.id);
		return typeof text === "string" ? [{ sample: each, text }] : [];
	});
	const path = join(folder, `single-${slugOf(criterion.name)}-1.txt`);
	const answers = answersPathOf(path);
	const items = read.map(({ sample }) => ({
		id: replyIdOf(criterion.name, sample.id),
		samples: [sample.id],
	}));
	if (reading && !holdsAnswers(answers))
		writeJudgeFile(
			path,
			singleFileOf(
				reading,
				read.map(({ sample, text }) => ({
					name: sample.id,
					sources:
						typeof sample.sources === "string"
							? sample.sources
							: JSON.stringify(sample.sources ?? "", null, 2),
					replies: [
						{
							id: replyIdOf(criterion.name, sample.id),
							lines: [["output", text]],
						},
					],
				})),
				answers,
				judge,
			),
		);
	const graded = new Map(
		answersIn({
			grader: "single",
			path,
			answers,
			reading: criterion.name,
			items,
		}).map((each) => [each.item, each.value]),
	);
	return {
		path,
		grades: read.map(({ sample }) => {
			const expected = sample.expect[criterion.name] as number;
			const grade = graded.get(replyIdOf(criterion.name, sample.id));
			return {
				id: sample.id,
				criterion: criterion.name,
				expected,
				...(grade === undefined
					? {}
					: { graded: grade, passes: Math.abs(grade - expected) <= 1 }),
			};
		}),
		leftOut: on
			.filter((each) => typeof texts.get(each.id) !== "string")
			.map((each) => each.id),
	};
}

/** `calibrate --golden [<criterion>]` (w2's calibrate routes it here): the approved set graded blind, then counted. */
export function goldenCheckOf(experiments: {
	judged: (records: Records) => { n: number; rubric?: Rubric } | undefined;
}): VerbHandler<Records> {
	return async (context, request: VerbRequest) => {
		const refusedCheck = (wrong: string, next: string[]) =>
			refused(context, "calibrate", wrong, next);
		const experiment = experiments.judged(context.records);
		if (!experiment?.rubric)
			return refusedCheck("no experiment with a rubric is running", [
				"gbench experiment --help",
			]);
		const samples = context.records.golden.list().map((each) => each.sample);
		const ok = context.records.golden.approval();
		const fingerprint = fingerprintOf(samples);
		if (!samples.length || ok?.fingerprint !== fingerprint)
			return refusedCheck(
				samples.length
					? "the golden set is not approved as it is: show it to the person, then golden --ok '<their words>'"
					: "no golden set: gbench golden <file> --why '<why>'",
				["gbench golden"],
			);
		const named =
			typeof request.flags.golden === "string"
				? request.flags.golden
				: request.args[0];
		const criteria = experiment.rubric.criteria.filter(
			(each) =>
				each.grader !== "programmatic" &&
				(!named || each.name === named) &&
				samples.some((sample) => sample.expect[each.name] !== undefined),
		);
		if (!criteria.length)
			return refusedCheck(
				`no golden sample expects a grade on ${named ?? "a judged criterion of the rubric"}`,
				["gbench golden"],
			);
		const folder = join(
			judgesHomeOf(context.records.project),
			`golden-${fingerprint}`,
		);
		const reader = context.records.comparisons
			.of(experiment.n)
			.find(({ setup }) => setup.reader)?.setup.reader;
		const results = criteria.map((criterion) =>
			gradedOn(
				context,
				criterion,
				samples,
				folder,
				reader,
				experiment.rubric?.judge,
			),
		);
		const lines = results.flatMap(({ path, grades, leftOut }, at) => {
			const graded = grades.filter((each) => each.graded !== undefined);
			const matched = graded.filter(
				(each) => each.graded === each.expected,
			).length;
			const within = graded.filter((each) => each.passes).length;
			return [
				graded.length < grades.length
					? `  ${criteria[at]?.name}: ${graded.length}/${grades.length} graded · judge file ${path}`
					: `  ${criteria[at]?.name}: matched ${matched}/${grades.length} · within one ${within}/${grades.length}`,
				...graded
					.filter((each) => !each.passes)
					.map(
						(each) =>
							`    ${each.id} fails: graded ${each.graded}, earns ${each.expected}`,
					),
				...leftOut.map((id) => `    ${id} left out by the reader`),
			];
		});
		const isWaiting = results.some(({ grades }) =>
			grades.some((each) => each.graded === undefined),
		);
		return answerOf(
			context,
			"calibrate",
			[
				`golden check of ${samples.length} samples${isWaiting ? ": each file waiting for a fresh judge (a subagent that wrote no sample) to read whole; it writes its answers beside it" : ""}`,
				...lines,
			].join("\n"),
			isWaiting
				? [gbenchLine("calibrate", "--golden", ...(named ? [named] : []))]
				: ["gbench golden"],
			EXIT.done,
			{ golden: results.flatMap((each) => each.grades) },
		);
	};
}
