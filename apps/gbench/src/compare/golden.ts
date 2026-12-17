// The project's golden set (golden-set): replies whose grade on some criteria the person agreed to, graded blind by
// fresh judges exactly as real samples are, to see how close each criterion's judges come. The agent writes the samples
// and shows them in the chat; the person's ok is recorded; gbench stores, writes the judges' files and counts. A sample
// never reaches a judge as an example: a rubric's examples are its own, and a sample that is one is refused.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	CaseFacts,
	Criterion,
	GoldenCriterionView,
	GoldenFigures,
	GoldenMiss,
	GoldenSample,
	GoldenSet,
} from "@graph-bench/contracts";
import { Lab, type LabReadContext } from "../lab";
import {
	fingerprintOf,
	goldenSetOf,
	isApproved,
	readJson,
	runsPathOf,
	setPathOf,
	writeJson,
} from "../records/golden-records";

export {
	goldenFolderOf,
	goldenSetOf,
	isApproved,
} from "../records/golden-records";

import { criterionFingerprint } from "./calibration";
import { shuffled } from "./compare-pairs";
import {
	answersPathOf,
	idOf,
	type SingleGraderReply,
	singleGraderFileOf,
	slugOf,
} from "./single-graders";

/** Judges a sample is read by: three, or one once a criterion has this many samples. */
export const GOLDEN_JUDGES = 3;
export const GOLDEN_ONE_JUDGE_FROM = 10;
/** Grades apart at which a sample's judges split: a finding even when the mean hits. */
export const SPLIT_APART = 2;

// ── reading a samples file ───────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export const SAMPLE_FORM =
	'[{ "id": "split3", "title"?: "Three-way split", "text": "<the reply as judges read it>" (or "reply": "<raw answer, read by the experiment\'s reader>"), "case"?: "<lab>" or "heading"?: "<what it answers>", "sources"?: "<facts>", "expect": { "<criterion>": <grade> }, "why": "<one line>", "derived_from"?: "<note>" }]';

/** A samples file's samples, or what is wrong, naming the sample and the field. */
export function samplesRead(text: string): GoldenSample[] | { wrong: string } {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return { wrong: `not JSON: ${SAMPLE_FORM}` };
	}
	const list = Array.isArray(value)
		? value
		: isRecord(value) && Array.isArray(value.samples)
			? value.samples
			: undefined;
	if (!list?.length) return { wrong: `a list of samples: ${SAMPLE_FORM}` };
	const samples: GoldenSample[] = [];
	for (const [at, each] of list.entries()) {
		const named = isRecord(each) && typeof each.id === "string" ? each.id : "";
		const label = named ? `sample ${named}` : `sample ${at + 1}`;
		if (!isRecord(each))
			return { wrong: `${label}: an object: ${SAMPLE_FORM}` };
		if (!/^[\w-]+$/.test(named))
			return { wrong: `${label}: id: letters, digits, - or _` };
		const text = typeof each.text === "string" ? each.text.trim() : "";
		const reply = typeof each.reply === "string" ? each.reply : "";
		if (!text && !reply)
			return {
				wrong: `${label}: text, the reply as judges read it (or reply, a raw answer)`,
			};
		if (!isRecord(each.expect) || !Object.keys(each.expect).length)
			return {
				wrong: `${label}: expect: { "<criterion>": <grade> }, one criterion or more`,
			};
		const expect: Record<string, number> = {};
		for (const [criterion, grade] of Object.entries(each.expect)) {
			const value = isRecord(grade) ? grade.grade : grade;
			if (
				!Number.isInteger(value) ||
				(value as number) < 1 ||
				(value as number) > 10
			)
				return {
					wrong: `${label}: expect.${criterion}: a whole grade, 1 to 10`,
				};
			expect[criterion] = value as number;
		}
		const whyOf = (value: unknown) =>
			typeof value === "string" && value.trim() ? value.trim() : undefined;
		const why =
			whyOf(each.why) ??
			Object.values(each.expect)
				.map((grade) => (isRecord(grade) ? whyOf(grade.why) : undefined))
				.find(Boolean);
		if (!why)
			return { wrong: `${label}: why: one line, why it earns its grades` };
		const optional = (key: string) =>
			typeof each[key] === "string" && (each[key] as string).trim()
				? (each[key] as string).trim()
				: undefined;
		const derived = optional("derived_from") ?? optional("derivedFrom");
		samples.push({
			id: named,
			...(optional("title") ? { title: optional("title") } : {}),
			...(text ? { text } : { reply }),
			...(optional("case") ? { case: optional("case") } : {}),
			...(optional("heading") ? { heading: optional("heading") } : {}),
			...(optional("sources") ? { sources: optional("sources") } : {}),
			expect,
			why,
			...(derived ? { derivedFrom: derived } : {}),
		});
	}
	const ids = new Set(samples.map((each) => each.id));
	if (ids.size !== samples.length) return { wrong: "each sample its own id" };
	return samples;
}

/** The set with these samples in, a sample of the same id replaced: the person's ok is asked again. */
export function samplesStored(
	recordsFolder: string,
	added: readonly GoldenSample[],
	why: string,
	at: string,
): GoldenSet {
	const before = goldenSetOf(recordsFolder)?.samples ?? [];
	const ids = new Set(added.map((each) => each.id));
	const samples = [...before.filter((each) => !ids.has(each.id)), ...added];
	const set: GoldenSet = {
		samples,
		why,
		at,
		fingerprint: fingerprintOf(samples),
	};
	writeJson(setPathOf(recordsFolder), set);
	return set;
}

export function sampleDropped(
	recordsFolder: string,
	id: string,
	at: string,
): GoldenSet | undefined {
	const before = goldenSetOf(recordsFolder);
	if (!before?.samples.some((each) => each.id === id)) return undefined;
	const samples = before.samples.filter((each) => each.id !== id);
	const set: GoldenSet = {
		samples,
		...(before.why ? { why: before.why } : {}),
		at,
		fingerprint: fingerprintOf(samples),
	};
	writeJson(setPathOf(recordsFolder), set);
	return set;
}

export function setApproved(
	recordsFolder: string,
	words: string,
	at: string,
): GoldenSet | undefined {
	const set = goldenSetOf(recordsFolder);
	if (!set) return undefined;
	const approved = { ...set, ok: { words, at, fingerprint: set.fingerprint } };
	writeJson(setPathOf(recordsFolder), approved);
	return approved;
}

/** The set as the person reads it in the chat: each sample, its expected grades and why, its text. */
export function chatList(set: GoldenSet): string {
	return set.samples
		.map((sample, at) => {
			const expected = Object.entries(sample.expect)
				.map(([criterion, grade]) => `${criterion} ${grade}`)
				.join(", ");
			const body = (sample.text ?? sample.reply ?? "")
				.split("\n")
				.map((line) => `   ${line}`)
				.join("\n");
			return [
				`${at + 1}. ${sample.title ?? sample.id}, expected ${expected}${sample.derivedFrom ? ` (from ${sample.derivedFrom})` : ""}`,
				body,
				`   why: ${sample.why}`,
			].join("\n");
		})
		.join("\n\n");
}

// ── judging ──────────────────────────────────────────────────────────────

/** A judge file of a golden run, and the samples it holds by reply id. */
export interface GoldenRunCriterion {
	criterion: string;
	/** The criterion's definition when written: another one makes its figures stale. */
	fingerprint: string;
	files: string[];
	/** By reply id: the sample and its expected grade. */
	samples: Record<string, { sample: string; expected: number }>;
}

export interface GoldenRun {
	n: number;
	at: string;
	experiment: number;
	rubric: number;
	set: string;
	criteria: GoldenRunCriterion[];
}

export const goldenRunsOf = (recordsFolder: string): GoldenRun[] =>
	readJson<GoldenRun[]>(runsPathOf(recordsFolder)) ?? [];

/** The samples a criterion is graded on: those that expect a grade on it. */
export const samplesOn = (set: GoldenSet, criterion: string): GoldenSample[] =>
	set.samples.filter((each) => each.expect[criterion] !== undefined);

/** A sample that is also one of the criterion's examples: its judges would have seen it. */
export function overlapsOf(
	set: GoldenSet,
	criteria: readonly Criterion[],
): string[] {
	return criteria.flatMap(({ name, examples }) =>
		samplesOn(set, name)
			.filter((sample) =>
				(examples ?? []).some(
					(example) => example.text.trim() === (sample.text ?? "").trim(),
				),
			)
			.map((sample) => `${sample.id} is an example of ${name}`),
	);
}

/** The criteria of the set the rubric grades: named in a sample's expect and judged by the rubric. */
export const criteriaGraded = (
	set: GoldenSet,
	criteria: readonly Criterion[],
): Criterion[] =>
	criteria.filter((criterion) => samplesOn(set, criterion.name).length);

/** The newest run of a criterion under its definition and the set as they are; none after either changed. */
export function currentRunOf(
	recordsFolder: string,
	set: GoldenSet,
	criterion: Criterion,
): GoldenRunCriterion | undefined {
	const fingerprint = criterionFingerprint(criterion);
	for (const run of goldenRunsOf(recordsFolder).toReversed()) {
		if (run.set !== set.fingerprint) continue;
		const held = run.criteria.find(
			(each) =>
				each.criterion === criterion.name && each.fingerprint === fingerprint,
		);
		if (held) return held;
	}
	return undefined;
}

/** What a sample answers, as a real case: its lab's messages, else its heading; its sources, else the folder's. */
function factsOf(
	context: LabReadContext,
	sample: GoldenSample,
	sourcesFolder: string | undefined,
): CaseFacts {
	const messages = sample.case
		? Lab.messages(context, sample.case)
		: sample.heading
			? [{ role: "user", text: sample.heading }]
			: [];
	const folderSource =
		!sample.sources && sample.case && sourcesFolder
			? join(sourcesFolder, `${sample.case}.txt`)
			: undefined;
	const source =
		sample.sources ??
		(folderSource && existsSync(folderSource)
			? readFileSync(folderSource, "utf8")
			: undefined);
	return { messages, ...(source ? { source } : {}) };
}

/**
 * A run's judge files written: per criterion, its samples, each judge one file of them all in its own order, shaped as a
 * real single grader's file. `texts` are the samples as judges read them (the reader's work done before).
 */
export function goldenRunWritten(
	context: LabReadContext & { records: { project: { recordsFolder: string } } },
	options: {
		set: GoldenSet;
		criteria: readonly Criterion[];
		texts: Map<string, string>;
		sourcesFolder?: string;
		experiment: number;
		rubric: number;
		folder: string;
		at: string;
	},
): GoldenRun {
	const { recordsFolder } = context.records.project;
	const runs = goldenRunsOf(recordsFolder);
	const n = (runs.at(-1)?.n ?? 0) + 1;
	const folder = join(options.folder, `batch-${n}`);
	mkdirSync(folder, { recursive: true });
	const criteria = options.criteria.map((criterion): GoldenRunCriterion => {
		const samples = samplesOn(options.set, criterion.name);
		const facts: Record<string, CaseFacts> = {};
		const replies: SingleGraderReply[] = samples.map((sample) => {
			const of = sample.case ?? `golden-${sample.id}`;
			facts[of] = factsOf(context, sample, options.sourcesFolder);
			const text = options.texts.get(sample.id) ?? "";
			return {
				id: idOf(criterion.name, of, `${sample.id}\n${text}`),
				case: of,
				text,
			};
		});
		const judges = samples.length >= GOLDEN_ONE_JUDGE_FROM ? 1 : GOLDEN_JUDGES;
		const files = Array.from({ length: judges }, (_, at) => {
			const path = join(
				folder,
				`single-${slugOf(criterion.name)}-${at + 1}.txt`,
			);
			writeFileSync(
				path,
				singleGraderFileOf(
					criterion,
					shuffled(replies),
					facts,
					answersPathOf(path),
				),
			);
			return path;
		});
		return {
			criterion: criterion.name,
			fingerprint: criterionFingerprint(criterion),
			files,
			samples: Object.fromEntries(
				replies.map((reply, at) => [
					reply.id,
					{
						sample: samples[at]?.id as string,
						expected: samples[at]?.expect[criterion.name] as number,
					},
				]),
			),
		};
	});
	const run: GoldenRun = {
		n,
		at: options.at,
		experiment: options.experiment,
		rubric: options.rubric,
		set: options.set.fingerprint,
		criteria,
	};
	writeJson(runsPathOf(recordsFolder), [...runs, run]);
	return run;
}

/** One judge's answers: by reply id, its grade and why; a line that is no grade is as if not written. */
function answersOf(
	path: string,
	top: number,
): Map<string, { grade: number; why?: string }> {
	const read = new Map<string, { grade: number; why?: string }>();
	const answers = answersPathOf(path);
	if (!existsSync(answers)) return read;
	for (const line of readFileSync(answers, "utf8").split("\n")) {
		let said: { reply?: unknown; grade?: unknown; why?: unknown };
		try {
			said = JSON.parse(line);
		} catch {
			continue;
		}
		const id = String(said?.reply);
		const grade = Number(said?.grade);
		if (read.has(id) || !Number.isInteger(grade) || grade < 1 || grade > top)
			continue;
		read.set(id, {
			grade,
			...(typeof said.why === "string" ? { why: said.why } : {}),
		});
	}
	return read;
}

/** A criterion's figures and misses on a run: each judge's grade counts once. */
export function goldenResultOf(
	set: GoldenSet,
	criterion: Criterion,
	run: GoldenRunCriterion,
): GoldenCriterionView {
	const top = criterion.scale?.length ?? 10;
	const byJudge = run.files.map((path) => answersOf(path, top));
	const waiting = byJudge.filter(
		(answers) => answers.size < Object.keys(run.samples).length,
	).length;
	let n = 0;
	let matched = 0;
	let withinOne = 0;
	let split = 0;
	const misses: GoldenMiss[] = [];
	for (const [id, { sample, expected }] of Object.entries(run.samples)) {
		const given = byJudge.flatMap((answers) => answers.get(id) ?? []);
		const grades = given.map((each) => each.grade);
		n += grades.length;
		matched += grades.filter((grade) => grade === expected).length;
		withinOne += grades.filter(
			(grade) => Math.abs(grade - expected) <= 1,
		).length;
		const isSplit =
			grades.length > 1 &&
			Math.max(...grades) - Math.min(...grades) >= SPLIT_APART;
		if (isSplit) split += 1;
		if (grades.some((grade) => grade !== expected) || isSplit) {
			const held = set.samples.find((each) => each.id === sample);
			misses.push({
				sample,
				...(held?.title ? { title: held.title } : {}),
				text: held?.text ?? held?.reply ?? "",
				expected,
				grades,
				whys: given.flatMap((each) => (each.why ? [each.why] : [])),
			});
		}
	}
	const figures: GoldenFigures = {
		n,
		matched,
		withinOne,
		samples: Object.keys(run.samples).length,
		split,
		...(waiting ? { waiting } : {}),
	};
	return { criterion: criterion.name, figures, misses };
}

/** `matched 11 of 12 · within one 12 of 12 · 4 samples · 1 split`, a criterion's figures in a line. */
export const figuresLine = (figures: GoldenFigures): string =>
	[
		`matched ${figures.matched} of ${figures.n}`,
		`within one ${figures.withinOne} of ${figures.n}`,
		`${figures.samples} ${figures.samples === 1 ? "sample" : "samples"}`,
		...(figures.split ? [`${figures.split} split`] : []),
		...(figures.waiting
			? [
					`${figures.waiting} ${figures.waiting === 1 ? "judge" : "judges"} still out`,
				]
			: []),
	].join(" · ");

/** By criterion graded on the set as it is, its figures under its definition in force; stale ones are left out. */
export function goldenFiguresOf(
	recordsFolder: string,
	criteria: readonly Criterion[],
): Record<string, GoldenFigures> | undefined {
	const set = goldenSetOf(recordsFolder);
	if (!set || !isApproved(set)) return undefined;
	const rows = criteria.flatMap((criterion) => {
		const run = currentRunOf(recordsFolder, set, criterion);
		return run
			? [[criterion.name, goldenResultOf(set, criterion, run).figures] as const]
			: [];
	});
	return rows.length ? Object.fromEntries(rows) : undefined;
}

/** By criterion graded on the approved set as it is, its figures and misses; none for a stale or unapproved set. */
export function goldenViewsOf(
	recordsFolder: string,
	criteria: readonly Criterion[],
): GoldenCriterionView[] {
	const set = goldenSetOf(recordsFolder);
	if (!set || !isApproved(set)) return [];
	return criteria.flatMap((criterion) => {
		const run = currentRunOf(recordsFolder, set, criterion);
		return run ? [goldenResultOf(set, criterion, run)] : [];
	});
}
